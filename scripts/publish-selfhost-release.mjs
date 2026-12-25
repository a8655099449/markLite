#!/usr/bin/env node
/**
 * Upload built desktop installers + latest.json + versions.json to the self-hosted
 * SFTP chroot server (https://releases.kkjss.top/<app>/) and prune versions older than 5.
 *
 * Supports decoupled Windows / macOS publishing and single-platform backfills:
 *  - Same-tag uploads merge assets & versions.json file lists instead of overwriting
 *  - Maintains per-platform `platforms.{windows,macos,linux}` latest metadata inside latest.json
 *  - Protects active platform files from pruning even if another platform races ahead > 5 versions
 *  - Skips redundant SCP upload for byte-identical shared files already present on the mirror
 *  - Also provides `--merge-sha256sums` helper for unifying GitHub Release SHA256SUMS.txt across jobs
 *
 * Zero external npm dependencies (uses Node.js built-ins + system scp/sftp).
 * Gracefully skips SFTP upload when ASSETS_SSH_HOST or ASSETS_SSH_KEY is not configured.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const MAX_KEEP_VERSIONS = 5;
const SKIP_EXTENSIONS = new Set(['.sig', '.blockmap', '.yml', '.yaml', '.json', '.html']);

function parseArgs(argv) {
  const args = {};
  for (const raw of argv) {
    if (!raw.startsWith('--')) continue;
    const eq = raw.indexOf('=');
    if (eq === -1) args[raw.slice(2)] = 'true';
    else args[raw.slice(2, eq)] = raw.slice(eq + 1);
  }
  return args;
}

export function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const data = fs.readFileSync(filePath);
  hash.update(data);
  return { sha256: hash.digest('hex'), size: data.byteLength };
}

function normalizePrivateKey(rawKey) {
  let clean = rawKey.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!clean.endsWith('\n')) clean += '\n';
  return clean;
}

export function normalizeVersion(raw) {
  return String(raw || '').trim().replace(/^[vV]/, '');
}

export function compareVersions(a, b) {
  const pa = normalizeVersion(a)
    .split('.')
    .map((part) => Number.parseInt(part, 10));
  const pb = normalizeVersion(b)
    .split('.')
    .map((part) => Number.parseInt(part, 10));
  if (pa.length < 3 || pb.length < 3 || pa.some(Number.isNaN) || pb.some(Number.isNaN)) {
    return normalizeVersion(a).localeCompare(normalizeVersion(b));
  }
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

export function classifyAssetPlatform(name) {
  const lower = String(name || '').toLowerCase();
  if (!lower || lower === 'sha256sums.txt' || lower.includes('pdf_runtime')) {
    return 'shared';
  }
  if (/\.(exe|msi)$/.test(lower) || lower.includes('win')) {
    return 'windows';
  }
  if (/\.(dmg|pkg)$/.test(lower) || lower.includes('mac') || lower.includes('darwin') || lower.includes('aarch64_lite')) {
    return 'macos';
  }
  if (/\.(appimage|deb|rpm)$/.test(lower) || lower.includes('linux')) {
    return 'linux';
  }
  return 'shared';
}

export function mergeAssetLists(existingAssets = [], incomingAssets = []) {
  const map = new Map();
  for (const asset of Array.isArray(existingAssets) ? existingAssets : []) {
    if (asset && typeof asset.name === 'string' && asset.name) {
      map.set(asset.name, asset);
    }
  }
  for (const asset of Array.isArray(incomingAssets) ? incomingAssets : []) {
    if (asset && typeof asset.name === 'string' && asset.name) {
      map.set(asset.name, asset);
    }
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function buildPlatformEntriesFromManifest(manifest) {
  const platforms = {};
  if (!manifest || typeof manifest !== 'object') return platforms;

  const existingPlatforms =
    manifest.platforms && typeof manifest.platforms === 'object' ? manifest.platforms : null;
  if (existingPlatforms) {
    for (const [key, entry] of Object.entries(existingPlatforms)) {
      if (
        entry &&
        typeof entry === 'object' &&
        typeof entry.version === 'string' &&
        Array.isArray(entry.assets) &&
        entry.assets.length > 0
      ) {
        platforms[key] = {
          tag_name: entry.tag_name || `v${normalizeVersion(entry.version)}`,
          version: normalizeVersion(entry.version),
          published_at: entry.published_at || manifest.published_at || '',
          release_url: entry.release_url || manifest.release_url || '',
          notes: typeof entry.notes === 'string' ? entry.notes : manifest.notes || '',
          assets: entry.assets,
        };
      }
    }
  }

  // Backfill platforms from legacy top-level assets when remote latest.json predates `platforms`
  const topVersion = normalizeVersion(manifest.version || manifest.tag_name);
  const topAssets = Array.isArray(manifest.assets) ? manifest.assets : [];
  if (topVersion && topAssets.length > 0) {
    const grouped = new Map();
    const shared = [];
    for (const asset of topAssets) {
      if (!asset || typeof asset.name !== 'string') continue;
      const p = classifyAssetPlatform(asset.name);
      if (p === 'shared') {
        shared.push(asset);
      } else {
        if (!grouped.has(p)) grouped.set(p, []);
        grouped.get(p).push(asset);
      }
    }
    for (const [p, list] of grouped.entries()) {
      if (!platforms[p]) {
        platforms[p] = {
          tag_name: manifest.tag_name || `v${topVersion}`,
          version: topVersion,
          published_at: manifest.published_at || '',
          release_url: manifest.release_url || '',
          notes: typeof manifest.notes === 'string' ? manifest.notes : '',
          assets: mergeAssetLists(list, shared),
        };
      }
    }
  }

  return platforms;
}

/**
 * Merges incoming platform release assets into the remote latest.json manifest:
 *  - Newer tag: advances top-level latest.json while preserving other platforms' latest metadata.
 *  - Same tag: merges assets & updates only the incoming platform(s) cleanly.
 *  - Older tag (backfill): keeps top-level latest.json at the newer tag, and updates
 *    `platforms[os]` only if the backfilled tag is >= that platform's recorded version.
 */
export function mergeLatestManifest(existingLatest, incoming) {
  const incomingVersion = normalizeVersion(incoming.version || incoming.tag_name);
  const incomingTag = incoming.tag_name || `v${incomingVersion}`;
  const incomingAssets = Array.isArray(incoming.assets) ? incoming.assets : [];
  const existingVersion = existingLatest
    ? normalizeVersion(existingLatest.version || existingLatest.tag_name)
    : '';

  const platforms = buildPlatformEntriesFromManifest(existingLatest);

  // Group incoming assets by OS platform + shared runtime files
  const incomingByPlatform = new Map();
  const incomingShared = [];
  for (const asset of incomingAssets) {
    const p = classifyAssetPlatform(asset.name);
    if (p === 'shared') {
      incomingShared.push(asset);
    } else {
      if (!incomingByPlatform.has(p)) incomingByPlatform.set(p, []);
      incomingByPlatform.get(p).push(asset);
    }
  }

  for (const [p, list] of incomingByPlatform.entries()) {
    const prevPlatform = platforms[p];
    const cmpPlatform = prevPlatform ? compareVersions(incomingVersion, prevPlatform.version) : 1;
    if (cmpPlatform > 0) {
      platforms[p] = {
        tag_name: incomingTag,
        version: incomingVersion,
        published_at: incoming.published_at,
        release_url: incoming.release_url,
        notes: incoming.notes || '',
        assets: mergeAssetLists(list, incomingShared),
      };
    } else if (cmpPlatform === 0) {
      platforms[p] = {
        tag_name: incomingTag,
        version: incomingVersion,
        published_at: incoming.published_at || prevPlatform.published_at,
        release_url: incoming.release_url || prevPlatform.release_url,
        notes: incoming.notes || prevPlatform.notes || '',
        assets: mergeAssetLists(prevPlatform.assets, [...list, ...incomingShared]),
      };
    }
  }

  const cmpTop = existingVersion ? compareVersions(incomingVersion, existingVersion) : 1;
  let mergedTop;

  if (cmpTop > 0) {
    mergedTop = {
      tag_name: incomingTag,
      version: incomingVersion,
      name: incoming.name,
      published_at: incoming.published_at,
      release_url: incoming.release_url,
      notes: incoming.notes || '',
      assets: mergeAssetLists([], incomingAssets),
      platforms,
    };
  } else if (cmpTop === 0) {
    mergedTop = {
      tag_name: existingLatest.tag_name || incomingTag,
      version: incomingVersion,
      name: incoming.name || existingLatest.name,
      published_at: incoming.published_at || existingLatest.published_at,
      release_url: incoming.release_url || existingLatest.release_url,
      notes: incoming.notes || existingLatest.notes || '',
      assets: mergeAssetLists(existingLatest.assets, incomingAssets),
      platforms,
    };
  } else {
    mergedTop = {
      ...existingLatest,
      platforms,
    };
  }

  return mergedTop;
}

/**
 * Merges uploaded files for `version` into versions.json without losing sibling platform files,
 * sorts by semver descending, keeps up to `maxKeep` versions, and ensures files still referenced
 * by `protectedFiles` (e.g. active per-platform downloads in latest.json) are never pruned.
 */
export function mergeVersionsManifest(
  existingVersions,
  { version, tag, publishedAt, files, maxKeep = MAX_KEEP_VERSIONS, protectedFiles = [] }
) {
  const normVersion = normalizeVersion(version || tag);
  const normTag = tag || `v${normVersion}`;
  const cleanExisting = Array.isArray(existingVersions) ? existingVersions : [];

  let existingForVersion = null;
  const others = [];
  for (const item of cleanExisting) {
    if (!item || typeof item !== 'object') continue;
    if (normalizeVersion(item.version || item.tag_name) === normVersion) {
      existingForVersion = item;
    } else {
      others.push(item);
    }
  }

  const mergedFiles = [
    ...new Set([
      ...(Array.isArray(existingForVersion?.files) ? existingForVersion.files : []),
      ...(Array.isArray(files) ? files : []),
    ]),
  ].sort((a, b) => a.localeCompare(b));

  const merged = [
    {
      version: normVersion,
      tag_name: normTag,
      published_at: publishedAt || existingForVersion?.published_at || new Date().toISOString(),
      files: mergedFiles,
    },
    ...others,
  ].sort((a, b) => compareVersions(b.version || b.tag_name, a.version || a.tag_name));

  const keptVersions = merged.slice(0, maxKeep);
  const prunedVersions = merged.slice(maxKeep);

  const keptFileSet = new Set([
    ...keptVersions.flatMap((v) => (Array.isArray(v.files) ? v.files : [])),
    ...protectedFiles,
  ]);

  const staleFiles = [
    ...new Set(
      prunedVersions
        .flatMap((v) => (Array.isArray(v.files) ? v.files : []))
        .filter((name) => typeof name === 'string' && name && !name.includes('/') && !keptFileSet.has(name))
    ),
  ].sort((a, b) => a.localeCompare(b));

  return { keptVersions, staleFiles };
}

export function parseSha256Sums(text) {
  const map = new Map();
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const match = rawLine.trim().match(/^([a-f0-9]{64})\s+\*?(.+)$/i);
    if (match) {
      map.set(match[2].trim(), match[1].toLowerCase());
    }
  }
  return map;
}

export function formatSha256Sums(map) {
  const lines = [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, hash]) => `${hash}  ${name}`);
  return lines.length > 0 ? `${lines.join('\n')}\n` : '';
}

export function mergeSha256SumsForDir(artifactsDir, existingSumsPath = '') {
  const combined =
    existingSumsPath && fs.existsSync(existingSumsPath)
      ? parseSha256Sums(fs.readFileSync(existingSumsPath, 'utf8'))
      : new Map();

  const entries = fs.readdirSync(artifactsDir, { withFileTypes: true });
  let localCount = 0;

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const lower = entry.name.toLowerCase();
    if (lower === 'sha256sums.txt' || lower === 'latest.json' || lower === 'versions.json') {
      continue;
    }
    const ext = path.extname(entry.name).toLowerCase();
    if (SKIP_EXTENSIONS.has(ext)) continue;

    const { sha256 } = sha256File(path.join(artifactsDir, entry.name));
    combined.set(entry.name, sha256);
    localCount += 1;
  }

  const outPath = path.join(artifactsDir, 'SHA256SUMS.txt');
  const content = formatSha256Sums(combined);
  if (content) {
    fs.writeFileSync(outPath, content, 'utf8');
  }
  return { outPath, localCount, totalEntries: combined.size };
}

async function fetchJsonSafe(url) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
      if (!res.ok) return null;
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

async function checkRemoteFileExists(url) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(url, { method: 'HEAD', signal: controller.signal });
      return res.ok;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return false;
  }
}

function runCmd(bin, args, label) {
  const res = spawnSync(bin, args, { encoding: 'utf8' });
  if (res.status !== 0) {
    const detail = (res.stderr || res.stdout || '').trim();
    throw new Error(`${label} failed (exit ${res.status}): ${detail}`);
  }
  return res.stdout || '';
}

function collectProtectedFiles(latestPayload) {
  const names = new Set();
  for (const asset of Array.isArray(latestPayload?.assets) ? latestPayload.assets : []) {
    if (asset?.name) names.add(asset.name);
  }
  if (latestPayload?.platforms && typeof latestPayload.platforms === 'object') {
    for (const entry of Object.values(latestPayload.platforms)) {
      for (const asset of Array.isArray(entry?.assets) ? entry.assets : []) {
        if (asset?.name) names.add(asset.name);
      }
    }
  }
  names.add('SHA256SUMS.txt');
  return [...names];
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const artifactsDir = path.resolve(args.dir || '');

  if (args['merge-sha256sums'] === 'true') {
    if (!artifactsDir || !fs.existsSync(artifactsDir)) {
      throw new Error(`Artifacts directory not found: ${artifactsDir}`);
    }
    const existingSumsPath = args.existing ? path.resolve(args.existing) : '';
    const res = mergeSha256SumsForDir(artifactsDir, existingSumsPath);
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  const appId = (args.app || '').trim().toLowerCase();
  const tag = (args.tag || '').trim();
  const repo = (args.repo || process.env.GITHUB_REPOSITORY || '').trim();
  const notesFile = args['notes-file'] ? path.resolve(args['notes-file']) : '';

  if (!appId || !/^[a-z0-9-]+$/.test(appId)) {
    throw new Error('Missing or invalid --app=<id>');
  }
  if (!tag) {
    throw new Error('Missing --tag=vX.Y.Z');
  }
  if (!artifactsDir || !fs.existsSync(artifactsDir)) {
    throw new Error(`Artifacts directory not found: ${artifactsDir}`);
  }

  const baseUrl = (process.env.RELEASES_BASE_URL || 'https://releases.kkjss.top').replace(/\/+$/, '');
  const sshHost = (process.env.ASSETS_SSH_HOST || '').trim();
  const sshUser = (process.env.ASSETS_SSH_USER || 'liteupload').trim();
  const sshKey = process.env.ASSETS_SSH_KEY || '';
  const remoteBase = (process.env.ASSETS_REMOTE_DIR || '/lite-releases').replace(/\/+$/, '');
  const version = normalizeVersion(tag);

  const entries = fs.readdirSync(artifactsDir, { withFileTypes: true });
  const uploadFiles = [];
  const assets = [];

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (SKIP_EXTENSIONS.has(ext)) continue;
    const fullPath = path.join(artifactsDir, entry.name);
    const { sha256, size } = sha256File(fullPath);
    uploadFiles.push({ name: entry.name, fullPath, sha256, size });
    if (entry.name.toLowerCase() !== 'sha256sums.txt') {
      assets.push({
        name: entry.name,
        download_url: `${baseUrl}/${appId}/${entry.name}`,
        size,
        sha256,
      });
    }
  }

  if (uploadFiles.length === 0) {
    console.log(`[selfhost] No installer files found in ${artifactsDir}, skipping.`);
    return;
  }

  const notes =
    notesFile && fs.existsSync(notesFile)
      ? fs.readFileSync(notesFile, 'utf8').slice(0, 8000)
      : '';

  const publishedAt = new Date().toISOString();

  // Fetch existing remote manifests so single-platform releases / backfills merge cleanly
  const [existingLatest, existingVersionsDoc] = await Promise.all([
    fetchJsonSafe(`${baseUrl}/${appId}/latest.json`),
    fetchJsonSafe(`${baseUrl}/${appId}/versions.json`),
  ]);

  const latestPayload = mergeLatestManifest(existingLatest, {
    tag_name: tag,
    version,
    name: `${appId} ${tag}`,
    published_at: publishedAt,
    release_url: repo ? `https://github.com/${repo}/releases/tag/${tag}` : `${baseUrl}/${appId}/latest.json`,
    notes,
    assets,
  });

  const latestPath = path.join(artifactsDir, 'latest.json');
  fs.writeFileSync(latestPath, JSON.stringify(latestPayload, null, 2), 'utf8');

  if (!sshHost || !sshKey.trim()) {
    console.log(
      `[selfhost] ASSETS_SSH_HOST or ASSETS_SSH_KEY not set — generated local ${latestPath} and skipped upload.`
    );
    return;
  }

  const existingVersions = Array.isArray(existingVersionsDoc?.versions)
    ? existingVersionsDoc.versions
    : [];
  const protectedFiles = collectProtectedFiles(latestPayload);
  const { keptVersions, staleFiles } = mergeVersionsManifest(existingVersions, {
    version,
    tag,
    publishedAt,
    files: uploadFiles.map((f) => f.name),
    maxKeep: MAX_KEEP_VERSIONS,
    protectedFiles,
  });

  const versionsPayload = {
    app: appId,
    max_keep: MAX_KEEP_VERSIONS,
    versions: keptVersions,
  };
  const versionsPath = path.join(artifactsDir, 'versions.json');
  fs.writeFileSync(versionsPath, JSON.stringify(versionsPayload, null, 2), 'utf8');

  // Skip redundant upload of unchanged shared files (e.g. MarkLite_pdf_runtime.zip)
  const existingAssetHashByName = new Map();
  for (const a of Array.isArray(existingLatest?.assets) ? existingLatest.assets : []) {
    if (a?.name && a?.sha256) {
      existingAssetHashByName.set(a.name, String(a.sha256).toLowerCase());
    }
  }
  const filesToUpload = [];
  for (const f of uploadFiles) {
    const isSharedUnchanged =
      classifyAssetPlatform(f.name) === 'shared' &&
      f.name.toLowerCase() !== 'sha256sums.txt' &&
      existingAssetHashByName.get(f.name) === f.sha256.toLowerCase();
    if (isSharedUnchanged) {
      const existsRemotely = await checkRemoteFileExists(`${baseUrl}/${appId}/${encodeURIComponent(f.name)}`);
      if (existsRemotely) {
        console.log(`[selfhost] Skipping unchanged shared file: ${f.name}`);
        continue;
      }
    }
    filesToUpload.push(f);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lite-release-ssh-'));
  const keyPath = path.join(tmpDir, 'id_ed25519');
  const batchPath = path.join(tmpDir, 'prune.sftp');
  const sshOpts = [
    '-i',
    keyPath,
    '-o',
    'BatchMode=yes',
    '-o',
    'StrictHostKeyChecking=accept-new',
  ];

  try {
    fs.writeFileSync(keyPath, normalizePrivateKey(sshKey), { mode: 0o600 });

    const remoteDir = `${remoteBase}/${appId}/`;
    const filePaths = filesToUpload.map((f) => f.fullPath);

    if (filePaths.length > 0) {
      console.log(`[selfhost] Uploading ${filePaths.length} artifact(s) to ${sshUser}@${sshHost}:${remoteDir}`);
      runCmd('scp', [...sshOpts, ...filePaths, `${sshUser}@${sshHost}:${remoteDir}`], 'scp installers');
    }

    // Upload versions.json then latest.json last so clients never see a dangling reference
    runCmd('scp', [...sshOpts, versionsPath, latestPath, `${sshUser}@${sshHost}:${remoteDir}`], 'scp manifests');

    if (staleFiles.length > 0) {
      const commands = staleFiles.map((f) => `-rm ${remoteDir}${f}`).join('\n') + '\n';
      fs.writeFileSync(batchPath, commands, 'utf8');
      console.log(`[selfhost] Pruning ${staleFiles.length} stale file(s) older than ${MAX_KEEP_VERSIONS} versions...`);
      runCmd('sftp', [...sshOpts, '-b', batchPath, `${sshUser}@${sshHost}`], 'sftp prune');
    }

    const platformSummary = Object.entries(latestPayload.platforms || {})
      .map(([k, v]) => `${k}=v${v.version}`)
      .join(', ');
    console.log(
      `[selfhost] Published ${baseUrl}/${appId}/latest.json (top=v${latestPayload.version}${platformSummary ? `, ${platformSummary}` : ''}, keeping ${keptVersions.length}/${MAX_KEEP_VERSIONS} versions)`
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  main().catch((err) => {
    console.error(`[selfhost] ERROR: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}

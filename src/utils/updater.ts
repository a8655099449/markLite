import type { EngineChannel } from '../types/editor';

export type OsPlatform = 'windows' | 'macos' | 'linux' | 'unknown';

export interface ParsedGitHubRepo {
  owner: string;
  repo: string;
  slug: string;
}

export interface GitHubReleaseAsset {
  name: string;
  size: number;
  browserDownloadUrl: string;
  sha256?: string;
  state?: string;
}

export interface ReleaseUpdateResult {
  status: 'update-available' | 'up-to-date' | 'no-release' | 'error';
  currentVersion: string;
  latestVersion?: string;
  releaseName?: string;
  publishedAt?: string;
  notes?: string;
  htmlUrl?: string;
  matchedAsset?: GitHubReleaseAsset | null;
  allAssets?: GitHubReleaseAsset[];
  message: string;
  checkedAt: number;
  fromCache?: boolean;
}

export type DesktopInstallerState =
  | { status: 'idle' }
  | {
      status: 'downloading';
      version: string;
      received: number;
      total: number;
      bytesPerSecond: number;
    }
  | { status: 'verifying'; version: string }
  | { status: 'ready'; version: string; signed: boolean }
  | { status: 'installing'; version: string }
  | { status: 'error'; message: string };

export const DESKTOP_UPDATE_CHECK_COOLDOWN_MS = 24 * 60 * 60_000;
export const SELF_HOSTED_MANIFEST_URL = 'https://releases.kkjss.top/marklite/latest.json';
const RELEASE_CACHE_TTL_MS = 5 * 60_000;
const VALID_SEGMENT_RE = /^[A-Za-z0-9_.-]{1,100}$/;
const SHA256_HEX_RE = /^[a-f0-9]{64}$/i;

interface ReleaseCheckCacheEntry {
  key: string;
  checkedAt: number;
  result: ReleaseUpdateResult;
}

let releaseCache: ReleaseCheckCacheEntry | null = null;
const inFlightChecks = new Map<string, Promise<ReleaseUpdateResult>>();

export function resetUpdateCheckCache(): void {
  releaseCache = null;
  inFlightChecks.clear();
}

/**
 * Parses either "owner/repo" or "https://github.com/owner/repo(/...)" into validated segments.
 * Prevents arbitrary URL / SSRF or path traversal.
 */
export function parseGitHubRepo(rawInput: string): ParsedGitHubRepo | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  let pathPart = trimmed;

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      if (url.hostname.toLowerCase() !== 'github.com') {
        return null;
      }
      pathPart = url.pathname.replace(/^\/+|\/+$/g, '');
    } catch {
      return null;
    }
  } else {
    pathPart = trimmed.replace(/^\/+|\/+$/g, '');
  }

  const parts = pathPart.split('/');
  if (parts.length < 2) return null;

  const owner = parts[0];
  const repo = parts[1].replace(/\.git$/i, '');

  if (
    !VALID_SEGMENT_RE.test(owner) ||
    !VALID_SEGMENT_RE.test(repo) ||
    owner === '.' ||
    owner === '..' ||
    repo === '.' ||
    repo === '..'
  ) {
    return null;
  }

  return {
    owner,
    repo,
    slug: `${owner}/${repo}`,
  };
}

/**
 * Validates that a URL returned by GitHub points strictly to official GitHub HTTPS origins.
 */
export function sanitizeGitHubHttpsUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'releases.kkjss.top' ||
      host === 'github.com' ||
      host.endsWith('.github.com') ||
      host.endsWith('.githubusercontent.com')
    ) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string | null;
}

function parseSemver(versionStr: string): ParsedSemver | null {
  const cleaned = versionStr.trim().replace(/^[vV]\s*/, '');
  const match = cleaned.match(
    /^(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/
  );
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2] ?? 0),
    patch: Number(match[3] ?? 0),
    prerelease: match[4] ?? null,
  };
}

/**
 * Returns >0 if a > b, <0 if a < b, 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) {
    return a.localeCompare(b);
  }
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  if (pa.patch !== pb.patch) return pa.patch - pb.patch;

  if (pa.prerelease === pb.prerelease) return 0;
  if (pa.prerelease === null) return 1;
  if (pb.prerelease === null) return -1;
  return pa.prerelease.localeCompare(pb.prerelease);
}

export function normalizeVersionDisplay(version: string): string {
  return version.trim().replace(/^[vV]/, '');
}

export function detectClientOs(): OsPlatform {
  if (typeof navigator === 'undefined') return 'unknown';
  const ua = `${navigator.userAgent} ${navigator.platform || ''}`.toLowerCase();
  if (ua.includes('win')) return 'windows';
  if (ua.includes('mac') || ua.includes('darwin')) return 'macos';
  if (ua.includes('linux')) return 'linux';
  return 'unknown';
}

function matchesOsAsset(nameLower: string, os: OsPlatform): boolean {
  if (os === 'windows') {
    return /\.(exe|msi)$/.test(nameLower) || nameLower.includes('win');
  }
  if (os === 'macos') {
    return /\.(dmg|pkg)$/.test(nameLower) || nameLower.includes('mac') || nameLower.includes('darwin');
  }
  if (os === 'linux') {
    return /\.(appimage|deb|rpm)$/.test(nameLower) || nameLower.includes('linux');
  }
  return true;
}

export function extractSha256Digest(rawDigest: unknown): string | undefined {
  if (typeof rawDigest !== 'string') return undefined;
  const match = rawDigest.trim().match(/^sha256:([a-f0-9]{64})$/i);
  if (match && SHA256_HEX_RE.test(match[1])) {
    return match[1].toLowerCase();
  }
  return undefined;
}

export function parseSha256SumsText(text: string): Record<string, string> {
  const map: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const match = line.trim().match(/^([a-f0-9]{64})\s+\*?(.+)$/i);
    if (match) {
      map[match[2].trim()] = match[1].toLowerCase();
    }
  }
  return map;
}

/**
 * Selects the best matching installer asset from a GitHub Release
 * according to the user's preferred engine ('lite' vs 'compat') and OS.
 * Prefers NSIS setup installers over portable executables for in-app upgrades.
 */
export function selectMatchingReleaseAsset(
  assets: GitHubReleaseAsset[],
  preferredEngine: EngineChannel,
  os: OsPlatform = detectClientOs()
): GitHubReleaseAsset | null {
  const installers = assets.filter(
    (a) =>
      !/\.(sig|sha256|txt|yml|yaml|json|blockmap|html)$/i.test(a.name) &&
      !/pdf_runtime/i.test(a.name) &&
      (!a.state || a.state === 'uploaded')
  );
  if (installers.length === 0) return null;

  // Never recommend another OS's installer when the client OS is known
  const osFiltered =
    os === 'unknown'
      ? installers
      : installers.filter((a) => matchesOsAsset(a.name.toLowerCase(), os));
  if (osFiltered.length === 0) return null;

  const isLiteTagged = (name: string) =>
    /lite|tauri|\.msi$/i.test(name) &&
    !/compat|electron/i.test(name) &&
    !/portable/i.test(name);
  const isCompatTagged = (name: string) => /compat|electron/i.test(name);

  const engineMatchFn =
    preferredEngine === 'lite' ? isLiteTagged : isCompatTagged;

  const sorted = [...osFiltered].sort((a, b) => {
    const score = (name: string) => {
      const lower = name.toLowerCase();
      if (os === 'windows') {
        if (/setup.*\.exe$/.test(lower)) return 0;
        if (lower.endsWith('.exe') && !lower.includes('portable')) return 1;
        if (lower.endsWith('.msi')) return 2;
        if (lower.includes('portable')) return 3;
      }
      if (os === 'macos' && lower.endsWith('.dmg')) return 0;
      if (os === 'linux' && (lower.endsWith('.deb') || lower.endsWith('.appimage'))) return 0;
      return 4;
    };
    return score(a.name) - score(b.name);
  });

  // 1. Exact Engine + OS match
  const exact = sorted.find(
    (a) => engineMatchFn(a.name) && matchesOsAsset(a.name.toLowerCase(), os)
  );
  if (exact) return exact;

  // 2. Engine match within the OS-filtered candidates
  const engineOnly = sorted.find((a) => engineMatchFn(a.name));
  if (engineOnly) return engineOnly;

  // 3. Fallback heuristic by size (< 15MB is almost certainly Lite Tauri; > 35MB is Compat Electron) + OS
  const sizeMatch = sorted.find((a) => {
    const fitsSize =
      preferredEngine === 'lite'
        ? a.size > 0 && a.size < 15 * 1024 * 1024
        : a.size >= 35 * 1024 * 1024;
    return fitsSize && matchesOsAsset(a.name.toLowerCase(), os);
  });
  if (sizeMatch) return sizeMatch;

  // 4. OS match fallback
  const osOnly = sorted.find((a) =>
    matchesOsAsset(a.name.toLowerCase(), os)
  );
  return osOnly || sorted[0];
}

export interface CheckReleaseOptions {
  fetchImpl?: typeof fetch;
  os?: OsPlatform;
  refresh?: boolean;
  now?: () => number;
  selfHostedUrl?: string;
}

interface SelfHostedAssetEntry {
  name?: unknown;
  download_url?: unknown;
  size?: unknown;
  sha256?: unknown;
}

interface SelfHostedPlatformEntry {
  tag_name?: unknown;
  version?: unknown;
  name?: unknown;
  published_at?: unknown;
  release_url?: unknown;
  notes?: unknown;
  assets?: SelfHostedAssetEntry[];
}

interface SelfHostedManifest extends SelfHostedPlatformEntry {
  platforms?: Partial<Record<Exclude<OsPlatform, 'unknown'>, SelfHostedPlatformEntry>>;
}

interface GitHubReleaseApiItem {
  tag_name?: unknown;
  name?: unknown;
  body?: unknown;
  draft?: unknown;
  prerelease?: unknown;
  published_at?: unknown;
  html_url?: unknown;
  assets?: Array<{
    name?: unknown;
    size?: unknown;
    state?: unknown;
    digest?: unknown;
    browser_download_url?: unknown;
  }>;
}

function parseSelfHostedAssets(rawAssets: unknown): GitHubReleaseAsset[] {
  const safeAssets: GitHubReleaseAsset[] = [];
  for (const item of Array.isArray(rawAssets) ? (rawAssets as SelfHostedAssetEntry[]) : []) {
    const name = typeof item?.name === 'string' ? item.name : '';
    const safeUrl = sanitizeGitHubHttpsUrl(item?.download_url);
    const size = typeof item?.size === 'number' && item.size >= 0 ? item.size : 0;
    const sha256 =
      typeof item?.sha256 === 'string' && SHA256_HEX_RE.test(item.sha256.trim())
        ? item.sha256.trim().toLowerCase()
        : undefined;
    if (name && safeUrl) {
      safeAssets.push({ name, size, browserDownloadUrl: safeUrl, sha256, state: 'uploaded' });
    }
  }
  return safeAssets;
}

function parseGitHubReleaseApiAssets(rawAssets: unknown): GitHubReleaseAsset[] {
  const safeAssets: GitHubReleaseAsset[] = [];
  for (const item of Array.isArray(rawAssets) ? rawAssets : []) {
    const name = typeof item?.name === 'string' ? item.name : '';
    const safeUrl = sanitizeGitHubHttpsUrl(item?.browser_download_url);
    const size = typeof item?.size === 'number' && item.size >= 0 ? item.size : 0;
    const state = typeof item?.state === 'string' ? item.state : undefined;
    const sha256 = extractSha256Digest(item?.digest);
    if (name && safeUrl) {
      safeAssets.push({
        name,
        size,
        browserDownloadUrl: safeUrl,
        sha256,
        state,
      });
    }
  }
  return safeAssets;
}

/**
 * Queries the self-hosted release manifest first (zero rate limit, fast in CN),
 * and falls back cleanly to GitHub's public Releases API if unreachable.
 */
export async function checkGitHubLatestRelease(
  repoInput: string,
  currentVersion: string,
  preferredEngine: EngineChannel,
  options?: CheckReleaseOptions
): Promise<ReleaseUpdateResult> {
  const nowFn = options?.now ?? Date.now;
  const startedAt = nowFn();
  const parsedRepo = parseGitHubRepo(repoInput);

  if (!parsedRepo) {
    return {
      status: 'error',
      currentVersion,
      message: '请先填写有效的 GitHub 公开仓库（格式：owner/repo）',
      checkedAt: startedAt,
    };
  }

  const os = options?.os ?? detectClientOs();
  const cacheKey = `${parsedRepo.slug}::${currentVersion}::${preferredEngine}::${os}`;
  const useCustomFetch = Boolean(options?.fetchImpl);

  if (
    !useCustomFetch &&
    !options?.refresh &&
    releaseCache &&
    releaseCache.key === cacheKey &&
    startedAt - releaseCache.checkedAt < RELEASE_CACHE_TTL_MS
  ) {
    return { ...releaseCache.result, fromCache: true };
  }

  if (!useCustomFetch) {
    const existing = inFlightChecks.get(cacheKey);
    if (existing) {
      return existing;
    }
  }

  const fetchFn = options?.fetchImpl || globalThis.fetch;
  const manifestUrl =
    options?.selfHostedUrl ??
    (!useCustomFetch && parsedRepo.slug.toLowerCase() === 'a8655099449/marklite'
      ? SELF_HOSTED_MANIFEST_URL
      : undefined);

  const task = (async (): Promise<ReleaseUpdateResult> => {
    const checkedAt = nowFn();

    // 1. Primary: self-hosted manifest on releases.kkjss.top (no GitHub API rate limit)
    if (manifestUrl) {
      try {
        const controller =
          typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timeoutId = controller
          ? setTimeout(() => controller.abort(), 5000)
          : null;
        let mRes: Response;
        try {
          const reqUrl =
            !useCustomFetch && options?.refresh
              ? `${manifestUrl}${manifestUrl.includes('?') ? '&' : '?'}t=${checkedAt}`
              : manifestUrl;
          mRes = await fetchFn(reqUrl, {
            method: 'GET',
            headers: { Accept: 'application/json' },
            ...(!useCustomFetch && options?.refresh ? { cache: 'no-store' as RequestCache } : {}),
            ...(controller ? { signal: controller.signal } : {}),
          });
        } finally {
          if (timeoutId !== null) clearTimeout(timeoutId);
        }

        if (mRes.ok) {
          const m = (await mRes.json()) as SelfHostedManifest;
          // Prefer per-platform manifest entry when available so a single-OS release never nags other OS users
          const platformEntry =
            os !== 'unknown' && m.platforms && typeof m.platforms === 'object'
              ? m.platforms[os]
              : undefined;
          const activeSource: SelfHostedPlatformEntry =
            platformEntry &&
            (typeof platformEntry.tag_name === 'string' || typeof platformEntry.version === 'string') &&
            Array.isArray(platformEntry.assets) &&
            platformEntry.assets.length > 0
              ? platformEntry
              : m;

          const rawTag =
            typeof activeSource.tag_name === 'string' && activeSource.tag_name.trim()
              ? activeSource.tag_name
              : typeof activeSource.version === 'string'
                ? activeSource.version
                : '';
          if (rawTag) {
            const safeAssets = parseSelfHostedAssets(activeSource.assets);
            const latestClean = normalizeVersionDisplay(rawTag);
            const currentClean = normalizeVersionDisplay(currentVersion);
            const cmp = compareSemver(latestClean, currentClean);
            const htmlUrl =
              sanitizeGitHubHttpsUrl(activeSource.release_url) ||
              sanitizeGitHubHttpsUrl(m.release_url) ||
              `https://github.com/${parsedRepo.slug}/releases/tag/${encodeURIComponent(rawTag)}`;
            const notes =
              typeof activeSource.notes === 'string' && activeSource.notes
                ? activeSource.notes.slice(0, 8000)
                : typeof m.notes === 'string'
                  ? m.notes.slice(0, 8000)
                  : '';
            const publishedAt =
              typeof activeSource.published_at === 'string'
                ? activeSource.published_at
                : typeof m.published_at === 'string'
                  ? m.published_at
                  : undefined;
            const releaseName =
              typeof activeSource.name === 'string' && activeSource.name.trim()
                ? activeSource.name
                : `MarkLite ${rawTag}`;
            const matchedAsset = selectMatchingReleaseAsset(safeAssets, preferredEngine, os);
            const hasInstallableUpdate = cmp > 0 && (os === 'unknown' || matchedAsset !== null);

            const result: ReleaseUpdateResult = hasInstallableUpdate
              ? {
                  status: 'update-available',
                  currentVersion,
                  latestVersion: latestClean,
                  releaseName,
                  publishedAt,
                  notes,
                  htmlUrl,
                  matchedAsset,
                  allAssets: safeAssets,
                  message: `发现新版本 v${latestClean}`,
                  checkedAt,
                }
              : {
                  status: 'up-to-date',
                  currentVersion,
                  latestVersion: os !== 'unknown' && matchedAsset === null ? currentClean : latestClean,
                  releaseName,
                  publishedAt,
                  htmlUrl,
                  message: `当前已是最新版本（v${currentClean}）`,
                  checkedAt,
                };
            if (!useCustomFetch) {
              releaseCache = { key: cacheKey, checkedAt, result };
            }
            return result;
          }
        }
      } catch {
        // Fall through silently to GitHub Releases API fallback
      }
    }

    // 2. Fallback: GitHub public Releases API
    const apiUrl = `https://api.github.com/repos/${parsedRepo.slug}/releases/latest`;

    try {
      const controller =
        typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timeoutId = controller
        ? setTimeout(() => controller.abort(), 6500)
        : null;

      let res: Response;
      try {
        res = await fetchFn(apiUrl, {
          method: 'GET',
          headers: {
            Accept: 'application/vnd.github+json',
          },
          ...(controller ? { signal: controller.signal } : {}),
        });
      } finally {
        if (timeoutId !== null) clearTimeout(timeoutId);
      }

      if (res.status === 404) {
        const result: ReleaseUpdateResult = {
          status: 'no-release',
          currentVersion,
          htmlUrl: `https://github.com/${parsedRepo.slug}/releases`,
          message: '该仓库暂未发布任何 GitHub Release',
          checkedAt,
        };
        if (!useCustomFetch) {
          releaseCache = { key: cacheKey, checkedAt, result };
        }
        return result;
      }

      if (!res.ok) {
        const rateRemaining = res.headers?.get?.('x-ratelimit-remaining');
        const message =
          res.status === 403 && rateRemaining === '0'
            ? 'GitHub API 请求频率受限，请稍后再试'
            : `GitHub API 返回状态 ${res.status}`;
        return {
          status: 'error',
          currentVersion,
          message,
          checkedAt,
        };
      }

      const data = (await res.json()) as GitHubReleaseApiItem;

      if (data.draft === true || data.prerelease === true) {
        const result: ReleaseUpdateResult = {
          status: 'no-release',
          currentVersion,
          htmlUrl: `https://github.com/${parsedRepo.slug}/releases`,
          message: '暂无可用的正式公开发行版本',
          checkedAt,
        };
        if (!useCustomFetch) {
          releaseCache = { key: cacheKey, checkedAt, result };
        }
        return result;
      }

      let activeRelease: GitHubReleaseApiItem = data;
      let tagName = typeof activeRelease.tag_name === 'string' ? activeRelease.tag_name : '';
      if (!tagName) {
        return {
          status: 'error',
          currentVersion,
          message: 'GitHub Release 数据缺少有效的版本号标签',
          checkedAt,
        };
      }

      let safeAssets = parseGitHubReleaseApiAssets(activeRelease.assets);
      let matchedAsset = selectMatchingReleaseAsset(safeAssets, preferredEngine, os);

      // If the latest release does not contain an installer for this OS (e.g. single-platform release),
      // scan recent published releases for the newest one that actually carries a matching OS binary.
      if (os !== 'unknown' && matchedAsset === null) {
        try {
          const listRes = await fetchFn(
            `https://api.github.com/repos/${parsedRepo.slug}/releases?per_page=8`,
            {
              method: 'GET',
              headers: { Accept: 'application/vnd.github+json' },
            }
          );
          if (listRes.ok) {
            const listData = (await listRes.json()) as unknown;
            if (Array.isArray(listData)) {
              for (const candidate of listData as GitHubReleaseApiItem[]) {
                if (!candidate || candidate.draft === true || candidate.prerelease === true) {
                  continue;
                }
                const candTag = typeof candidate.tag_name === 'string' ? candidate.tag_name : '';
                if (!candTag) continue;
                const candAssets = parseGitHubReleaseApiAssets(candidate.assets);
                const candMatch = selectMatchingReleaseAsset(candAssets, preferredEngine, os);
                if (candMatch) {
                  activeRelease = candidate;
                  tagName = candTag;
                  safeAssets = candAssets;
                  matchedAsset = candMatch;
                  break;
                }
              }
            }
          }
        } catch {
          // Best-effort scan; fall through cleanly
        }
      }

      const latestClean = normalizeVersionDisplay(tagName);
      const currentClean = normalizeVersionDisplay(currentVersion);
      const cmp = compareSemver(latestClean, currentClean);
      const htmlUrl =
        sanitizeGitHubHttpsUrl(activeRelease.html_url) ||
        `https://github.com/${parsedRepo.slug}/releases/tag/${encodeURIComponent(tagName)}`;
      const notes =
        typeof activeRelease.body === 'string' ? activeRelease.body.slice(0, 8000) : '';
      const publishedAt =
        typeof activeRelease.published_at === 'string' ? activeRelease.published_at : undefined;
      const releaseName =
        typeof activeRelease.name === 'string' && activeRelease.name.trim()
          ? activeRelease.name
          : tagName;

      const hasInstallableUpdate = cmp > 0 && (os === 'unknown' || matchedAsset !== null);

      // Fallback to SHA256SUMS.txt if GitHub asset.digest wasn't populated
      if (hasInstallableUpdate && matchedAsset && !matchedAsset.sha256) {
        const sumsAsset = safeAssets.find(
          (a) => /^SHA256SUMS\.txt$/i.test(a.name) && (!a.state || a.state === 'uploaded')
        );
        if (sumsAsset) {
          try {
            const sumsRes = await fetchFn(sumsAsset.browserDownloadUrl, {
              method: 'GET',
            });
            if (sumsRes.ok) {
              const sumsMap = parseSha256SumsText(await sumsRes.text());
              if (sumsMap[matchedAsset.name]) {
                matchedAsset.sha256 = sumsMap[matchedAsset.name];
              }
            }
          } catch {
            // Best-effort SHA256SUMS fallback; keep matchedAsset usable for manual download
          }
        }
      }

      const result: ReleaseUpdateResult = hasInstallableUpdate
        ? {
            status: 'update-available',
            currentVersion,
            latestVersion: latestClean,
            releaseName,
            publishedAt,
            notes,
            htmlUrl,
            matchedAsset,
            allAssets: safeAssets,
            message: `发现新版本 v${latestClean}`,
            checkedAt,
          }
        : {
            status: 'up-to-date',
            currentVersion,
            latestVersion: os !== 'unknown' && matchedAsset === null ? currentClean : latestClean,
            releaseName,
            publishedAt,
            htmlUrl,
            message: `当前已是最新版本（v${currentClean}）`,
            checkedAt,
          };

      if (!useCustomFetch) {
        releaseCache = { key: cacheKey, checkedAt, result };
      }
      return result;
    } catch (err) {
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      return {
        status: 'error',
        currentVersion,
        message: isTimeout
          ? '请求 GitHub Release 超时，请检查网络连接'
          : '暂时无法连接 GitHub Releases，请稍后重试',
        checkedAt,
      };
    }
  })();

  if (!useCustomFetch) {
    inFlightChecks.set(cacheKey, task);
    task.finally(() => {
      inFlightChecks.delete(cacheKey);
    });
  }

  return task;
}

export function formatByteSize(bytes: number): string {
  if (bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatTransferSpeed(bytesPerSecond: number): string {
  if (bytesPerSecond <= 0) return '';
  if (bytesPerSecond >= 1024 * 1024) {
    return `${(bytesPerSecond / (1024 * 1024)).toFixed(1)} MiB/s`;
  }
  return `${Math.max(1, Math.round(bytesPerSecond / 1024))} KiB/s`;
}

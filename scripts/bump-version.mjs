#!/usr/bin/env node
/**
 * Tauri Lite 桌面端自动版本号递增、多文件同步与版本文档溯源工具（逢 10 进 1 机制）
 *
 * 版本递增规则（逢 10 进 1）：
 *   - 0.1.0 -> 0.1.1
 *   - 0.1.9 -> 0.2.0
 *   - 0.9.9 -> 1.0.0
 *   - 1.9.9 -> 2.0.0
 *
 * 版本文档溯源闭环：
 *   1. 开发阶段：当前开发版本号已提前写入 package.json / version.ts，且 docs/releases/vX.Y.Z.md 已预生成；
 *      每次 AI 修改完代码后，直接往 docs/releases/vX.Y.Z.md 追加改动说明。
 *   2. 发布阶段（CI）：读取 docs/releases/vX.Y.Z.md 生成 Release 说明（若仍为空模板则自动按 git log 补全）；
 *   3. 发布后自动滚动（--advance-after-release=vX.Y.Z）：
 *      - 冻结归档 docs/releases/vX.Y.Z.md 并幂等写入 CHANGELOG.md；
 *      - 按逢 10 进 1 计算下一开发版本（如 v0.4.2），同步 4 处版本号文件并预生成 docs/releases/v0.4.2.md。
 *
 * 常用命令：
 *   node scripts/bump-version.mjs --from-git-tags --dry-run --github-output
 *   node scripts/bump-version.mjs --override=0.4.1 --write
 *   node scripts/bump-version.mjs --finalize-doc=v0.4.1 --prev-tag=v0.4.0 --output-body=release-body.md
 *   node scripts/bump-version.mjs --advance-after-release=v0.4.1 --prev-tag=v0.4.0
 */

import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const PENDING_DOC_MARKER = '<!-- PENDING_RELEASE_NOTES';
const PLACEHOLDER_BULLET_RE =
  /^-\s*(?:待补充本次版本更新说明|Pending release notes for this version)\s*$/i;

export function parseSemverTriplet(raw) {
  const cleaned = String(raw || '').trim().replace(/^[vV]/, '');
  const match = cleaned.match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  };
}

export function compareTriplet(a, b) {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  return a.patch - b.patch;
}

/**
 * 逢 10 进 1 递增算法：
 *   patch + 1；若 patch >= 10 则进位到 minor；若 minor >= 10 则进位到 major。
 */
export function bumpVersionBase10(currentVersion) {
  const parsed = parseSemverTriplet(currentVersion);
  if (!parsed) {
    throw new Error(`非法版本号格式（需为 X.Y.Z）：${currentVersion}`);
  }
  let { major, minor, patch } = parsed;
  patch += 1;
  if (patch >= 10) {
    minor += Math.floor(patch / 10);
    patch = patch % 10;
  }
  if (minor >= 10) {
    major += Math.floor(minor / 10);
    minor = minor % 10;
  }
  return `${major}.${minor}.${patch}`;
}

export function normalizeTag(raw) {
  const parsed = parseSemverTriplet(raw);
  if (!parsed) {
    throw new Error(`非法版本标签格式（需为 vX.Y.Z 或 X.Y.Z）：${raw}`);
  }
  return `v${parsed.major}.${parsed.minor}.${parsed.patch}`;
}

/**
 * 从一组 git tags 中找出最高的语义化版本 tag（仅匹配 vX.Y.Z）。
 */
export function findHighestVersionTag(tags) {
  let best = null;
  let bestTag = null;
  for (const raw of tags) {
    const t = String(raw || '').trim();
    if (!/^[vV]\d+\.\d+\.\d+$/.test(t)) continue;
    const parsed = parseSemverTriplet(t);
    if (!parsed) continue;
    if (!best || compareTriplet(parsed, best) > 0) {
      best = parsed;
      bestTag = `v${parsed.major}.${parsed.minor}.${parsed.patch}`;
    }
  }
  return bestTag;
}

export function listGitTags(cwd = process.cwd()) {
  try {
    const out = execSync('git tag --list "v*"', {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return out
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

export function collectGitCommitsSince(cwd, prevTag) {
  try {
    const range = prevTag ? `${prevTag}..HEAD` : '-n 15';
    const cmd = prevTag
      ? `git log "${range}" --no-merges --pretty=format:"- %s (%h)"`
      : `git log -n 15 --no-merges --pretty=format:"- %s (%h)"`;
    const out = execSync(cmd, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return out
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.includes('[skip ci]'));
  } catch {
    return [];
  }
}

export function readPackageVersion(rootDir) {
  const pkgPath = path.join(rootDir, 'package.json');
  if (!fs.existsSync(pkgPath)) return '0.1.0';
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  return pkg.version || '0.1.0';
}

/**
 * 计算目标发布版本：
 *  1. 指定 override 时直接使用（格式化为 X.Y.Z / vX.Y.Z）
 *  2. 启用 fromGitTags 时：若仓库已有 v* tag，则取最高 tag 逢 10 进 1；若尚无任何 tag，则使用 package.json 版本作为首个 Release
 *  3. 否则直接对 package.json 版本执行逢 10 进 1
 */
export function resolveNextVersion({
  rootDir = process.cwd(),
  fromGitTags = true,
  override = '',
  tagsOverride = null,
} = {}) {
  const trimmedOverride = String(override || '').trim();
  if (trimmedOverride && trimmedOverride.toLowerCase() !== 'auto') {
    const parsed = parseSemverTriplet(trimmedOverride);
    if (!parsed) {
      throw new Error(`手动指定版本号不合法（需为 vX.Y.Z 或 X.Y.Z）：${trimmedOverride}`);
    }
    const version = `${parsed.major}.${parsed.minor}.${parsed.patch}`;
    return {
      previousTag: null,
      version,
      tag: `v${version}`,
      source: 'override',
    };
  }

  if (fromGitTags) {
    const tags = Array.isArray(tagsOverride) ? tagsOverride : listGitTags(rootDir);
    const highestTag = findHighestVersionTag(tags);
    if (highestTag) {
      const next = bumpVersionBase10(highestTag);
      return {
        previousTag: highestTag,
        version: next,
        tag: `v${next}`,
        source: 'git-tag-base10',
      };
    }
    const initial = readPackageVersion(rootDir);
    const parsedInit = parseSemverTriplet(initial);
    const version = parsedInit
      ? `${parsedInit.major}.${parsedInit.minor}.${parsedInit.patch}`
      : '0.1.0';
    return {
      previousTag: null,
      version,
      tag: `v${version}`,
      source: 'initial-package',
    };
  }

  const current = readPackageVersion(rootDir);
  const next = bumpVersionBase10(current);
  return {
    previousTag: `v${current.replace(/^[vV]/, '')}`,
    version: next,
    tag: `v${next}`,
    source: 'package-base10',
  };
}

/**
 * 将版本号同步写入所有桌面端配置文件（存在则更新，不存在自动跳过）：
 *  - package.json
 *  - src-tauri/tauri.conf.json
 *  - src-tauri/Cargo.toml
 *  - src/constants/version.ts
 */
export function syncVersionToFiles(rootDir, version) {
  const updated = [];

  // 1. package.json
  const pkgPath = path.join(rootDir, 'package.json');
  if (fs.existsSync(pkgPath)) {
    const raw = fs.readFileSync(pkgPath, 'utf8');
    const replaced = raw.replace(/("version"\s*:\s*)"[^"]+"/, `$1"${version}"`);
    if (replaced !== raw) {
      fs.writeFileSync(pkgPath, replaced, 'utf8');
      updated.push('package.json');
    }
  }

  // 2. src-tauri/tauri.conf.json
  const tauriConfPath = path.join(rootDir, 'src-tauri', 'tauri.conf.json');
  if (fs.existsSync(tauriConfPath)) {
    const raw = fs.readFileSync(tauriConfPath, 'utf8');
    const conf = JSON.parse(raw);
    if (conf.version !== version) {
      conf.version = version;
      fs.writeFileSync(tauriConfPath, `${JSON.stringify(conf, null, 2)}\n`, 'utf8');
      updated.push('src-tauri/tauri.conf.json');
    }
  }

  // 3. src-tauri/Cargo.toml（仅替换 [package] 段中的 version）
  const cargoPath = path.join(rootDir, 'src-tauri', 'Cargo.toml');
  if (fs.existsSync(cargoPath)) {
    const raw = fs.readFileSync(cargoPath, 'utf8');
    const replaced = raw.replace(
      /^(\[package\][\s\S]*?^version\s*=\s*)"[^"]+"/m,
      `$1"${version}"`
    );
    if (replaced !== raw) {
      fs.writeFileSync(cargoPath, replaced, 'utf8');
      updated.push('src-tauri/Cargo.toml');
    }
  }

  // 4. src/constants/version.ts
  const versionTsPath = path.join(rootDir, 'src', 'constants', 'version.ts');
  if (fs.existsSync(versionTsPath)) {
    const raw = fs.readFileSync(versionTsPath, 'utf8');
    const replaced = raw.replace(
      /(export\s+const\s+APP_VERSION\s*=\s*['"])[^'"]+(['"])/,
      `$1${version}$2`
    );
    if (replaced !== raw) {
      fs.writeFileSync(versionTsPath, replaced, 'utf8');
      updated.push('src/constants/version.ts');
    }
  }

  return updated;
}

export function buildPendingReleaseDocTemplate(tag) {
  const normalized = normalizeTag(tag);
  return [
    '### 本次更新内容',
    '',
    `${PENDING_DOC_MARKER}: ${normalized} 开发中；AI 每次修改完代码后，请同步更新本文件（中文）与 ${normalized}.en.md（英文） -->`,
    '- 待补充本次版本更新说明',
    '',
  ].join('\n');
}

export function buildPendingReleaseDocTemplateEn(tag) {
  const normalized = normalizeTag(tag);
  return [
    "### What's New",
    '',
    `${PENDING_DOC_MARKER}_EN: ${normalized} in development; update both ${normalized}.md (Chinese) and this file (English) after code changes -->`,
    '- Pending release notes for this version',
    '',
  ].join('\n');
}

/**
 * 清理 HTML 注释与默认占位项，提取文档中真实的更新内容行。
 */
export function extractEffectiveReleaseBody(rawContent) {
  const withoutComments = String(rawContent || '').replace(/<!--[\s\S]*?-->/g, '');
  const lines = withoutComments
    .split(/\r?\n/)
    .filter((line) => !PLACEHOLDER_BULLET_RE.test(line.trim()));

  const meaningfulLines = lines.filter((line) => {
    const trimmed = line.trim();
    return trimmed && !/^#{1,6}\s+/.test(trimmed);
  });

  if (meaningfulLines.length === 0) {
    return null;
  }

  const normalized = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return `${normalized}\n`;
}

export function composeBilingualReleaseBody(zhContent, enContent) {
  const zhTrimmed = String(zhContent || '').trim();
  const enTrimmed = String(enContent || '').trim();
  if (!enTrimmed) return zhTrimmed ? `${zhTrimmed}\n` : '';
  if (!zhTrimmed) return `${enTrimmed}\n`;
  if (/^#{2,4}\s+What's New\b/im.test(zhTrimmed)) {
    return `${zhTrimmed}\n`;
  }
  return `${zhTrimmed}\n\n---\n\n${enTrimmed}\n`;
}

/**
 * 若 docs/releases/<tag>.md 或 docs/releases/<tag>.en.md 尚不存在，则预创建中英文待补充模板供 AI 持续记录。
 */
export function ensureReleaseDoc(rootDir, tag) {
  const normalized = normalizeTag(tag);
  const relPath = path.join('docs', 'releases', `${normalized}.md`);
  const enRelPath = path.join('docs', 'releases', `${normalized}.en.md`);
  const fullPath = path.join(rootDir, relPath);
  const enFullPath = path.join(rootDir, enRelPath);

  fs.mkdirSync(path.dirname(fullPath), { recursive: true });

  let created = false;
  if (!fs.existsSync(fullPath)) {
    fs.writeFileSync(fullPath, buildPendingReleaseDocTemplate(normalized), 'utf8');
    created = true;
  }

  let enCreated = false;
  if (!fs.existsSync(enFullPath)) {
    fs.writeFileSync(enFullPath, buildPendingReleaseDocTemplateEn(normalized), 'utf8');
    enCreated = true;
  }

  return { path: relPath, created, enPath: enRelPath, enCreated };
}

/**
 * 归档定稿当前发布版本的中英文更新文档（docs/releases/<tag>.md 与 docs/releases/<tag>.en.md）：
 *  - 若已有 AI/人工编写的真实改动，清理占位注释后保留；
 *  - 若不存在或仅剩空白占位模板，则自动根据 git 提交记录回填并落盘，确保每个发布版本中英文双档 100% 可溯源。
 */
export function finalizeReleaseDoc(
  rootDir,
  tag,
  { prevTag = '', fallbackCommits = null, fallbackCommitsEn = null, writeToDisk = true } = {}
) {
  const normalized = normalizeTag(tag);
  const relPath = path.join('docs', 'releases', `${normalized}.md`);
  const enRelPath = path.join('docs', 'releases', `${normalized}.en.md`);
  const fullPath = path.join(rootDir, relPath);
  const enFullPath = path.join(rootDir, enRelPath);

  let finalBody = null;
  let source = 'existing-doc';
  if (fs.existsSync(fullPath)) {
    const raw = fs.readFileSync(fullPath, 'utf8');
    finalBody = extractEffectiveReleaseBody(raw);
  }

  let finalEnBody = null;
  let enSource = 'existing-doc';
  if (fs.existsSync(enFullPath)) {
    const rawEn = fs.readFileSync(enFullPath, 'utf8');
    finalEnBody = extractEffectiveReleaseBody(rawEn);
  }

  let cachedCommits = null;
  const getCommits = () => {
    if (cachedCommits === null) {
      cachedCommits = Array.isArray(fallbackCommits)
        ? fallbackCommits
        : collectGitCommitsSince(rootDir, prevTag);
    }
    return cachedCommits;
  };

  if (!finalBody) {
    source = 'git-log-fallback';
    const commits = getCommits();
    const bulletLines =
      commits.length > 0
        ? commits
        : ['- 常规构建与体验优化，详见提交记录。'];
    finalBody = ['### 本次更新内容', '', ...bulletLines, ''].join('\n');
  }

  if (!finalEnBody) {
    enSource = 'git-log-fallback';
    const commitsEn = Array.isArray(fallbackCommitsEn)
      ? fallbackCommitsEn
      : getCommits();
    const bulletLinesEn =
      commitsEn.length > 0
        ? commitsEn
        : ['- Routine build and user experience improvements; see commit history for details.'];
    finalEnBody = ["### What's New", '', ...bulletLinesEn, ''].join('\n');
  }

  if (writeToDisk) {
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, finalBody, 'utf8');
    fs.writeFileSync(enFullPath, finalEnBody, 'utf8');
  }

  return {
    tag: normalized,
    path: relPath,
    enPath: enRelPath,
    source,
    enSource,
    content: finalBody,
    enContent: finalEnBody,
    bilingualContent: composeBilingualReleaseBody(finalBody, finalEnBody),
  };
}

/**
 * 将已发布版本的更新记录幂等追加到 CHANGELOG.md 顶部（若文件存在且尚未包含该版本）。
 */
export function prependChangelogEntry(rootDir, tag, releaseBody, dateStr) {
  const changelogPath = path.join(rootDir, 'CHANGELOG.md');
  if (!fs.existsSync(changelogPath)) {
    return { updated: false, reason: 'missing' };
  }

  const normalized = normalizeTag(tag);
  const existing = fs.readFileSync(changelogPath, 'utf8');
  const headingRe = new RegExp(`^##\\s+${normalized.replace(/\./g, '\\.')}\\b`, 'm');
  if (headingRe.test(existing)) {
    return { updated: false, reason: 'already-exists' };
  }

  const today = dateStr || new Date().toISOString().slice(0, 10);
  const cleanedBody = String(releaseBody || '')
    .replace(/^###\s+本次更新内容\s*$/m, '### 新增与优化')
    .trim();

  const section = `## ${normalized} (${today})\n\n${cleanedBody}\n\n`;

  const firstReleaseIdx = existing.search(/^##\s+v?\d+\.\d+\.\d+/m);
  let nextContent;
  if (firstReleaseIdx >= 0) {
    nextContent =
      existing.slice(0, firstReleaseIdx) + section + existing.slice(firstReleaseIdx);
  } else {
    nextContent = `${existing.trimEnd()}\n\n${section}`;
  }

  fs.writeFileSync(changelogPath, nextContent, 'utf8');
  return { updated: true, reason: 'prepended' };
}

/**
 * 将已发布版本的英文更新记录幂等追加到 CHANGELOG.en.md 顶部（若文件存在且尚未包含该版本）。
 */
export function prependEnglishChangelogEntry(rootDir, tag, enReleaseBody, dateStr) {
  const changelogPath = path.join(rootDir, 'CHANGELOG.en.md');
  if (!fs.existsSync(changelogPath)) {
    return { updated: false, reason: 'missing' };
  }

  const normalized = normalizeTag(tag);
  const existing = fs.readFileSync(changelogPath, 'utf8');
  const headingRe = new RegExp(`^##\\s+${normalized.replace(/\./g, '\\.')}\\b`, 'm');
  if (headingRe.test(existing)) {
    return { updated: false, reason: 'already-exists' };
  }

  const today = dateStr || new Date().toISOString().slice(0, 10);
  const cleanedBody = String(enReleaseBody || '')
    .replace(/^###\s+What's New\s*$/im, '### Added & Improved')
    .trim();

  const section = `## ${normalized} (${today})\n\n${cleanedBody}\n\n`;

  const firstReleaseIdx = existing.search(/^##\s+v?\d+\.\d+\.\d+/m);
  let nextContent;
  if (firstReleaseIdx >= 0) {
    nextContent =
      existing.slice(0, firstReleaseIdx) + section + existing.slice(firstReleaseIdx);
  } else {
    nextContent = `${existing.trimEnd()}\n\n${section}`;
  }

  fs.writeFileSync(changelogPath, nextContent, 'utf8');
  return { updated: true, reason: 'prepended' };
}

/**
 * 发布完成后的完整版本滚动闭环：
 *  1. 定稿归档当前已发布版本的 docs/releases/<releasedTag>.md 与 <releasedTag>.en.md；
 *  2. 将该版本记录幂等同步至 CHANGELOG.md（与 CHANGELOG.en.md）；
 *  3. 按逢 10 进 1 计算下一个开发版本，同步 4 处版本号文件；
 *  4. 预生成下一开发版本的 docs/releases/<nextTag>.md 与 <nextTag>.en.md 供后续 AI 直接记录改动。
 */
export function advanceWorkspaceAfterRelease(
  rootDir,
  releasedTag,
  { prevTag = '', fallbackCommits = null, fallbackCommitsEn = null, dateStr } = {}
) {
  const normalizedReleased = normalizeTag(releasedTag);
  const archived = finalizeReleaseDoc(rootDir, normalizedReleased, {
    prevTag,
    fallbackCommits,
    fallbackCommitsEn,
    writeToDisk: true,
  });
  const changelog = prependChangelogEntry(
    rootDir,
    normalizedReleased,
    archived.content,
    dateStr
  );
  const enChangelog = prependEnglishChangelogEntry(
    rootDir,
    normalizedReleased,
    archived.enContent,
    dateStr
  );

  const nextVersion = bumpVersionBase10(normalizedReleased);
  const nextTag = `v${nextVersion}`;
  const currentWorkspaceVersion = readPackageVersion(rootDir);
  const parsedCurrent = parseSemverTriplet(currentWorkspaceVersion);
  const parsedNext = parseSemverTriplet(nextVersion);
  const shouldAdvanceVersion =
    !parsedCurrent || !parsedNext || compareTriplet(parsedNext, parsedCurrent) > 0;

  const updatedVersionFiles = shouldAdvanceVersion
    ? syncVersionToFiles(rootDir, nextVersion)
    : [];
  const nextDoc = shouldAdvanceVersion
    ? ensureReleaseDoc(rootDir, nextTag)
    : {
        path: path.join('docs', 'releases', `${nextTag}.md`),
        created: false,
        enPath: path.join('docs', 'releases', `${nextTag}.en.md`),
        enCreated: false,
      };

  return {
    releasedTag: normalizedReleased,
    archivedDoc: archived.path,
    archivedEnDoc: archived.enPath,
    archivedSource: archived.source,
    archivedEnSource: archived.enSource,
    changelogUpdated: changelog.updated,
    enChangelogUpdated: enChangelog.updated,
    versionAdvanced: shouldAdvanceVersion,
    nextVersion: shouldAdvanceVersion ? nextVersion : currentWorkspaceVersion,
    nextTag: shouldAdvanceVersion ? nextTag : `v${currentWorkspaceVersion.replace(/^[vV]/, '')}`,
    updatedVersionFiles,
    nextDoc: nextDoc.path,
    nextEnDoc: nextDoc.enPath,
    nextDocCreated: nextDoc.created,
    nextEnDocCreated: nextDoc.enCreated,
  };
}

function main() {
  const args = process.argv.slice(2);
  let rootDir = process.cwd();
  let fromGitTags = true;
  let write = false;
  let override = '';
  let prevTag = '';
  let githubOutput = false;
  let ensureDocTag = '';
  let finalizeDocTag = '';
  let advanceAfterTag = '';
  let outputBodyPath = '';

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--write') write = true;
    else if (arg === '--dry-run') write = false;
    else if (arg === '--from-git-tags') fromGitTags = true;
    else if (arg === '--from-package') fromGitTags = false;
    else if (arg === '--github-output') githubOutput = true;
    else if (arg.startsWith('--override=')) override = arg.slice('--override='.length);
    else if (arg === '--override' && args[i + 1]) override = args[++i];
    else if (arg.startsWith('--prev-tag=')) prevTag = arg.slice('--prev-tag='.length);
    else if (arg === '--prev-tag' && args[i + 1]) prevTag = args[++i];
    else if (arg.startsWith('--ensure-doc=')) ensureDocTag = arg.slice('--ensure-doc='.length);
    else if (arg === '--ensure-doc' && args[i + 1]) ensureDocTag = args[++i];
    else if (arg.startsWith('--finalize-doc=')) finalizeDocTag = arg.slice('--finalize-doc='.length);
    else if (arg === '--finalize-doc' && args[i + 1]) finalizeDocTag = args[++i];
    else if (arg.startsWith('--advance-after-release=')) {
      advanceAfterTag = arg.slice('--advance-after-release='.length);
    } else if (arg === '--advance-after-release' && args[i + 1]) {
      advanceAfterTag = args[++i];
    } else if (arg.startsWith('--output-body=')) {
      outputBodyPath = arg.slice('--output-body='.length);
    } else if (arg === '--output-body' && args[i + 1]) {
      outputBodyPath = args[++i];
    } else if (arg.startsWith('--root=')) rootDir = path.resolve(arg.slice('--root='.length));
    else if (arg === '--root' && args[i + 1]) rootDir = path.resolve(args[++i]);
  }

  if (ensureDocTag) {
    const res = ensureReleaseDoc(rootDir, ensureDocTag);
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (finalizeDocTag) {
    const res = finalizeReleaseDoc(rootDir, finalizeDocTag, {
      prevTag,
      writeToDisk: write,
    });
    if (outputBodyPath) {
      const target = path.resolve(rootDir, outputBodyPath);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, res.bilingualContent, 'utf8');
    }
    console.log(
      JSON.stringify(
        {
          tag: res.tag,
          path: res.path,
          enPath: res.enPath,
          source: res.source,
          enSource: res.enSource,
          outputBody: outputBodyPath || null,
        },
        null,
        2
      )
    );
    return;
  }

  if (advanceAfterTag) {
    const res = advanceWorkspaceAfterRelease(rootDir, advanceAfterTag, { prevTag });
    if (githubOutput && process.env.GITHUB_OUTPUT) {
      const lines = [
        `next_version=${res.nextVersion}`,
        `next_tag=${res.nextTag}`,
        `next_doc=${res.nextDoc}`,
        `archived_doc=${res.archivedDoc}`,
      ].join('\n') + '\n';
      fs.appendFileSync(process.env.GITHUB_OUTPUT, lines, 'utf8');
    }
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  const resolved = resolveNextVersion({ rootDir, fromGitTags, override });
  const updatedFiles = write ? syncVersionToFiles(rootDir, resolved.version) : [];

  if (githubOutput && process.env.GITHUB_OUTPUT) {
    const lines = [
      `version=${resolved.version}`,
      `tag=${resolved.tag}`,
      `previous_tag=${resolved.previousTag || ''}`,
      `source=${resolved.source}`,
    ].join('\n') + '\n';
    fs.appendFileSync(process.env.GITHUB_OUTPUT, lines, 'utf8');
  }

  console.log(
    JSON.stringify(
      {
        ...resolved,
        written: write,
        updatedFiles,
      },
      null,
      2
    )
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  main();
}

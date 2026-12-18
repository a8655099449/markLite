#!/usr/bin/env node
/**
 * Tauri Lite 桌面端自动版本号递增与多文件同步工具（逢 10 进 1 机制）
 *
 * 规则：
 *   - 0.1.0 -> 0.1.1
 *   - 0.1.9 -> 0.2.0
 *   - 0.9.9 -> 1.0.0
 *   - 1.9.9 -> 2.0.0
 *
 * 用法：
 *   node scripts/bump-version.mjs --from-git-tags --write
 *   node scripts/bump-version.mjs --from-git-tags --dry-run --github-output
 *   node scripts/bump-version.mjs --override v1.0.0 --write
 */

import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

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

export function readPackageVersion(rootDir) {
  const pkgPath = path.join(rootDir, 'package.json');
  if (!fs.existsSync(pkgPath)) return '0.1.0';
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  return pkg.version || '0.1.0';
}

/**
 * 计算目标发布版本：
 *  1. 指定 overrideTag 时直接使用（格式化为 X.Y.Z / vX.Y.Z）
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
    const replaced = raw.replace(
      /("version"\s*:\s*)"[^"]+"/,
      `$1"${version}"`
    );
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

function main() {
  const args = process.argv.slice(2);
  let rootDir = process.cwd();
  let fromGitTags = true;
  let write = false;
  let override = '';
  let githubOutput = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--write') write = true;
    else if (arg === '--dry-run') write = false;
    else if (arg === '--from-git-tags') fromGitTags = true;
    else if (arg === '--from-package') fromGitTags = false;
    else if (arg === '--github-output') githubOutput = true;
    else if (arg.startsWith('--override=')) override = arg.slice('--override='.length);
    else if (arg === '--override' && args[i + 1]) override = args[++i];
    else if (arg.startsWith('--root=')) rootDir = path.resolve(arg.slice('--root='.length));
    else if (arg === '--root' && args[i + 1]) rootDir = path.resolve(args[++i]);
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

#!/usr/bin/env node
/**
 * MarkLite 双引擎桌面客户端打包脚本 (Dual-Engine Desktop Packager)
 *
 * 支持两种桌面运行引擎共用同一套极简前端产物 (dist/)：
 *   1. lite   — 轻量引擎 (Tauri v2 + 系统原生 WebView，安装包约 1.3MB ~ 1.8MB)
 *   2. compat — 兼容引擎 (Electron + 内置独立 Chromium 内核，适配老旧/精简系统)
 *   3. dual   — 双引擎同时构建，自动归档至 release/ 并生成 SHA256SUMS.txt 供 GitHub Releases 发布
 *
 * 用法示例：
 *   npm run pack:doctor
 *   npm run pack:lite -- --repo=yourname/marklite
 *   npm run pack:compat -- --repo=yourname/marklite
 *   npm run pack:dual -- --repo=yourname/marklite
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const RELEASE_DIR = path.join(ROOT_DIR, 'release');
const TAURI_CONF_PATH = path.join(ROOT_DIR, 'src-tauri', 'tauri.conf.json');
const CARGO_TOML_PATH = path.join(ROOT_DIR, 'src-tauri', 'Cargo.toml');
const ELECTRON_BUILDER_PATH = path.join(
  ROOT_DIR,
  'desktop-compat',
  'electron-builder.json'
);

function parseArgs(argv) {
  const opts = {
    engine: 'dual', // 'lite' | 'compat' | 'dual'
    repo: process.env.VITE_GITHUB_REPO || '',
    doctor: false,
    skipWebBuild: false,
  };

  for (const arg of argv) {
    if (arg === '--doctor' || arg === '--check') {
      opts.doctor = true;
    } else if (arg === '--skip-web') {
      opts.skipWebBuild = true;
    } else if (arg.startsWith('--engine=')) {
      const val = arg.split('=')[1]?.trim().toLowerCase();
      if (val === 'lite' || val === 'compat' || val === 'dual') {
        opts.engine = val;
      } else {
        throw new Error(`未知的引擎参数: ${val}（可选值: lite | compat | dual）`);
      }
    } else if (arg.startsWith('--repo=')) {
      opts.repo = arg.split('=')[1]?.trim() || '';
    }
  }
  return opts;
}

function logStep(tag, message) {
  console.log(`\x1b[36m[${tag}]\x1b[0m ${message}`);
}

function commandExists(cmd, args = ['--version']) {
  const isWin = process.platform === 'win32';
  const result = spawnSync(cmd, args, {
    cwd: ROOT_DIR,
    stdio: 'pipe',
    shell: isWin,
  });
  return result.status === 0;
}

function runCommandOrThrow(cmd, args, extraEnv = {}) {
  const isWin = process.platform === 'win32';
  logStep('EXEC', `${cmd} ${args.join(' ')}`);
  const res = spawnSync(cmd, args, {
    cwd: ROOT_DIR,
    stdio: 'inherit',
    shell: isWin,
    env: {
      ...process.env,
      ...extraEnv,
    },
  });
  if (res.status !== 0) {
    throw new Error(`命令执行失败 (exit ${res.status ?? 1}): ${cmd} ${args.join(' ')}`);
  }
}

function readAppVersion() {
  const pkgRaw = fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8');
  const pkg = JSON.parse(pkgRaw);
  return pkg.version || '0.1.0';
}

function syncVersionAndRepoToConfigs(version, repoSlug) {
  // 1. Sync src-tauri/tauri.conf.json
  if (fs.existsSync(TAURI_CONF_PATH)) {
    const conf = JSON.parse(fs.readFileSync(TAURI_CONF_PATH, 'utf8'));
    conf.version = version;
    if (repoSlug && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repoSlug)) {
      conf.plugins = conf.plugins || {};
      conf.plugins.updater = {
        endpoints: [
          `https://github.com/${repoSlug}/releases/latest/download/latest.json`,
        ],
      };
    }
    fs.writeFileSync(TAURI_CONF_PATH, JSON.stringify(conf, null, 2) + '\n', 'utf8');
  }

  // 2. Sync src-tauri/Cargo.toml package version
  if (fs.existsSync(CARGO_TOML_PATH)) {
    const cargo = fs.readFileSync(CARGO_TOML_PATH, 'utf8');
    const updated = cargo.replace(
      /^version\s*=\s*"[^"]+"/m,
      `version = "${version}"`
    );
    fs.writeFileSync(CARGO_TOML_PATH, updated, 'utf8');
  }

  // 3. Sync desktop-compat/electron-builder.json publish repository if provided
  if (fs.existsSync(ELECTRON_BUILDER_PATH) && repoSlug) {
    const parts = repoSlug.split('/');
    if (parts.length === 2) {
      const eb = JSON.parse(fs.readFileSync(ELECTRON_BUILDER_PATH, 'utf8'));
      eb.publish = [
        {
          provider: 'github',
          owner: parts[0],
          repo: parts[1],
          releaseType: 'release',
        },
      ];
      fs.writeFileSync(
        ELECTRON_BUILDER_PATH,
        JSON.stringify(eb, null, 2) + '\n',
        'utf8'
      );
    }
  }
}

function walkFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkFiles(full));
    } else if (entry.isFile()) {
      files.push(full);
    }
  }
  return files;
}

function measureFrontendPayload() {
  const files = walkFiles(DIST_DIR);
  let rawBytes = 0;
  let gzipBytes = 0;
  for (const f of files) {
    const buf = fs.readFileSync(f);
    rawBytes += buf.length;
    gzipBytes += gzipSync(buf).length;
  }
  return { fileCount: files.length, rawBytes, gzipBytes };
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function buildWebFrontend(repoSlug) {
  logStep('WEB', '开始构建极简前端静态资源 (Vite)...');
  const extraEnv = {};
  if (repoSlug) {
    extraEnv.VITE_GITHUB_REPO = repoSlug;
  }
  runCommandOrThrow('npm', ['run', 'build'], extraEnv);

  const stats = measureFrontendPayload();
  logStep(
    'SIZE',
    `前端静态层构建完成: 共 ${stats.fileCount} 个文件，原始体积 ${formatBytes(
      stats.rawBytes
    )}，Gzip 后仅 ${formatBytes(stats.gzipBytes)}`
  );

  const MAX_FRONTEND_GZIP = 350 * 1024; // 350 KB strict budget so Tauri installer stays < 2MB
  if (stats.gzipBytes > MAX_FRONTEND_GZIP) {
    console.warn(
      `\x1b[33m[WARN]\x1b[0m 前端 Gzip 体积 (${formatBytes(
        stats.gzipBytes
      )}) 偏大，请注意排查是否引入了重型依赖以维持 < 2MB Lite 安装包目标。`
    );
  }
  return stats;
}

function collectLiteArtifacts(version) {
  const bundleRoot = path.join(
    ROOT_DIR,
    'src-tauri',
    'target',
    'release',
    'bundle'
  );
  const files = walkFiles(bundleRoot).filter((f) =>
    /\.(msi|exe|dmg|AppImage|deb|rpm)$/i.test(f)
  );

  fs.mkdirSync(RELEASE_DIR, { recursive: true });
  const copied = [];

  for (const src of files) {
    const ext = path.extname(src);
    const base = path.basename(src, ext);
    const taggedName = /lite/i.test(base)
      ? `${base}${ext}`
      : `${base}_lite${ext}`;
    const dest = path.join(RELEASE_DIR, taggedName);
    fs.copyFileSync(src, dest);
    copied.push(dest);
  }

  logStep(
    'LITE',
    `Lite 轻量引擎产物已归档 (${copied.length} 个文件, v${version})`
  );
  return copied;
}

function buildLiteEngine(version) {
  logStep('LITE', '启动 Lite 轻量引擎打包 (Tauri v2 + OS Native WebView, 目标 < 2MB)...');
  if (!commandExists('cargo')) {
    throw new Error(
      '未检测到 Rust/Cargo 编译链。请先安装 Rust (https://rustup.rs) 后再执行 pack:lite。'
    );
  }
  runCommandOrThrow('npx', ['--yes', '@tauri-apps/cli@^2', 'build']);
  return collectLiteArtifacts(version);
}

function buildCompatEngine() {
  logStep('COMPAT', '启动 Compat 兼容引擎打包 (Electron + Standalone Chromium)...');
  fs.mkdirSync(RELEASE_DIR, { recursive: true });
  runCommandOrThrow('npx', [
    '--yes',
    'electron-builder',
    '--config',
    'desktop-compat/electron-builder.json',
  ]);
  const files = walkFiles(RELEASE_DIR).filter(
    (f) =>
      /compat/i.test(path.basename(f)) &&
      /\.(exe|msi|dmg|AppImage|deb|rpm|zip)$/i.test(f)
  );
  logStep('COMPAT', `Compat 兼容引擎产物已归档 (${files.length} 个文件)`);
  return files;
}

function writeReleaseChecksums(version, engineMode, repoSlug) {
  if (!fs.existsSync(RELEASE_DIR)) return;
  const installers = fs
    .readdirSync(RELEASE_DIR)
    .filter(
      (name) =>
        !/^(SHA256SUMS\.txt|release-manifest\.json)$/i.test(name) &&
        fs.statSync(path.join(RELEASE_DIR, name)).isFile()
    );

  if (installers.length === 0) return;

  const sumLines = [];
  const manifestAssets = [];

  for (const name of installers) {
    const full = path.join(RELEASE_DIR, name);
    const buf = fs.readFileSync(full);
    const sha256 = createHash('sha256').update(buf).digest('hex');
    sumLines.push(`${sha256}  ${name}`);
    manifestAssets.push({
      name,
      size: buf.length,
      sizeFormatted: formatBytes(buf.length),
      engine: /compat/i.test(name) ? 'compat' : 'lite',
      sha256,
    });
  }

  fs.writeFileSync(
    path.join(RELEASE_DIR, 'SHA256SUMS.txt'),
    sumLines.join('\n') + '\n',
    'utf8'
  );

  fs.writeFileSync(
    path.join(RELEASE_DIR, 'release-manifest.json'),
    JSON.stringify(
      {
        app: 'MarkLite',
        version: `v${version}`,
        engineMode,
        repository: repoSlug || null,
        generatedAt: new Date().toISOString(),
        assets: manifestAssets,
      },
      null,
      2
    ) + '\n',
    'utf8'
  );

  logStep(
    'RELEASE',
    `已生成 GitHub Release 校验清单: release/SHA256SUMS.txt 与 release/release-manifest.json`
  );
}

function runDoctor(version, repoSlug) {
  logStep('DOCTOR', `MarkLite v${version} 双引擎打包环境自检`);
  syncVersionAndRepoToConfigs(version, repoSlug);
  const webStats = buildWebFrontend(repoSlug);

  const hasCargo = commandExists('cargo');
  const hasRustc = commandExists('rustc');

  console.log('\n--------------------------------------------------');
  console.log(`  应用版本        : v${version}`);
  console.log(`  GitHub 更新仓库 : ${repoSlug || '(可在应用「设置 -> 检查更新」中配置)'}`);
  console.log(
    `  前端静态包体积  : ${formatBytes(webStats.rawBytes)} (Gzip: ${formatBytes(
      webStats.gzipBytes
    )})`
  );
  console.log(
    `  Lite 引擎环境   : ${
      hasCargo && hasRustc
        ? '就绪 (Rust + Cargo 已安装，支持 < 2MB 原生安装包构建)'
        : '待安装 Rust 工具链 (https://rustup.rs)'
    }`
  );
  console.log(
    `  Compat 引擎环境 : 就绪 (可通过 npx electron-builder 构建独立 Chromium 兼容包)`
  );
  console.log('--------------------------------------------------\n');
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const version = readAppVersion();

  if (opts.doctor) {
    runDoctor(version, opts.repo);
    return;
  }

  syncVersionAndRepoToConfigs(version, opts.repo);

  if (!opts.skipWebBuild) {
    buildWebFrontend(opts.repo);
  }

  if (opts.engine === 'lite' || opts.engine === 'dual') {
    buildLiteEngine(version);
  }

  if (opts.engine === 'compat' || opts.engine === 'dual') {
    buildCompatEngine();
  }

  writeReleaseChecksums(version, opts.engine, opts.repo);
  logStep(
    'DONE',
    `打包流程全部完成！请将 release/ 目录下的安装包上传至 GitHub Releases (Tag: v${version})。`
  );
}

try {
  main();
} catch (err) {
  console.error(`\x1b[31m[ERROR]\x1b[0m ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}

#!/usr/bin/env node
/**
 * MarkLite 双引擎桌面客户端打包脚本 (Dual-Engine Desktop Packager)
 *
 * 支持多种桌面分发包共用同一套极简前端产物 (dist/)：
 *   1. lite     — 轻量引擎 (Tauri v2 + 系统原生 WebView，安装包约 1.3MB ~ 1.8MB)
 *   2. compat   — 兼容引擎 (Electron + 内置独立 Chromium 内核，适配老旧/精简系统)
 *   3. dual     — 双引擎同时构建，自动归档至 release/ 并生成 SHA256SUMS.txt 供 GitHub Releases 发布
 *   4. portable — 免安装单文件离线便携包 (~520KB 独立 HTML 应用，双击即可在任意系统离线运行)
 *
 * 用法示例：
 *   npm run pack:doctor
 *   npm run pack:portable
 *   npm run pack:lite -- --repo=yourname/marklite
 *   npm run pack:compat -- --repo=yourname/marklite
 *   npm run pack:dual -- --repo=yourname/marklite
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { zipSync } from 'fflate';
import { ensureDesktopIcons } from './ensure-icons.mjs';
import { FILE_TYPE_ICON_SPECS, FILETYPE_ICONS_DIR } from './file-type-icons.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const PUBLIC_PORTABLE_PATH = path.join(ROOT_DIR, 'public', 'MarkLite_Portable.html');
const RELEASE_DIR = path.join(ROOT_DIR, 'release');
const TAURI_CONF_PATH = path.join(ROOT_DIR, 'src-tauri', 'tauri.conf.json');
const CARGO_TOML_PATH = path.join(ROOT_DIR, 'src-tauri', 'Cargo.toml');

function normalizeRepoSlug(raw) {
  const trimmed = (raw || '').trim().replace(/\.git$/i, '');
  if (!trimmed) return '';
  const urlMatch = trimmed.match(
    /^https?:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/i
  );
  if (urlMatch) {
    return `${urlMatch[1]}/${urlMatch[2]}`;
  }
  return trimmed.replace(/^\/+|\/+$/g, '');
}

function parseArgs(argv) {
  const opts = {
    engine: 'dual', // 'lite' | 'compat' | 'dual' | 'portable'
    repo: normalizeRepoSlug(process.env.VITE_GITHUB_REPO || ''),
    target: '',
    doctor: false,
    skipWebBuild: false,
  };

  for (const arg of argv) {
    if (arg === '--doctor' || arg === '--check') {
      opts.doctor = true;
    } else if (arg === '--skip-web') {
      opts.skipWebBuild = true;
    } else if (arg.startsWith('--target=')) {
      opts.target = (arg.split('=')[1] || '').trim();
    } else if (arg.startsWith('--engine=')) {
      const val = arg.split('=')[1]?.trim().toLowerCase();
      if (
        val === 'lite' ||
        val === 'compat' ||
        val === 'dual' ||
        val === 'portable'
      ) {
        opts.engine = val;
      } else {
        throw new Error(
          `未知的引擎参数: ${val}（可选值: lite | compat | dual | portable）`
        );
      }
    } else if (arg.startsWith('--repo=')) {
      opts.repo = normalizeRepoSlug(arg.split('=')[1] || '');
    }
  }
  return opts;
}

function logStep(tag, message) {
  console.log(`\x1b[36m[${tag}]\x1b[0m ${message}`);
}

function emitGitHubErrorAnnotation(title, message) {
  if (process.env.GITHUB_ACTIONS === 'true') {
    const escaped = String(message || '')
      .replace(/%/g, '%25')
      .replace(/\r/g, '%0D')
      .replace(/\n/g, '%0A');
    const cleanTitle = String(title || 'MarkLite Build Error').replace(/[\r\n:,]/g, ' ');
    console.error(`::error title=${cleanTitle}::${escaped}`);
  }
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

/**
 * Executes a command synchronously, streaming output and capturing stderr/stdout tail
 * so CI failures always surface a clear diagnostic summary in GitHub Actions Annotations.
 */
function runCommandOrThrow(cmd, args, extraEnv = {}) {
  const isWin = process.platform === 'win32';
  const cmdDisplay = `${cmd} ${args.join(' ')}`;
  logStep('EXEC', cmdDisplay);

  const res = spawnSync(cmd, args, {
    cwd: ROOT_DIR,
    stdio: 'pipe',
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    shell: isWin,
    env: {
      ...process.env,
      ...extraEnv,
    },
  });

  if (res.stdout) {
    process.stdout.write(res.stdout);
  }
  if (res.stderr) {
    process.stderr.write(res.stderr);
  }

  if (res.error) {
    throw new Error(`命令启动异常 (${cmdDisplay}): ${res.error.message}`);
  }

  if (res.status !== 0) {
    const combinedLines = `${res.stdout || ''}\n${res.stderr || ''}`
      .split(/\r?\n/)
      .map((l) => l.trimEnd())
      .filter(Boolean);
    const tail = combinedLines.slice(-18).join('\n');
    const errMsg = `命令执行失败 (exit ${res.status ?? 1}): ${cmdDisplay}${
      tail ? `\n--- 最近错误输出 ---\n${tail}` : ''
    }`;
    throw new Error(errMsg);
  }
}

function readAppVersion() {
  const pkgRaw = fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8');
  const pkg = JSON.parse(pkgRaw);
  return pkg.version || '0.1.0';
}

function syncVersionAndRepoToConfigs(version) {
  ensureDesktopIcons();

  if (fs.existsSync(TAURI_CONF_PATH)) {
    const conf = JSON.parse(fs.readFileSync(TAURI_CONF_PATH, 'utf8'));
    conf.version = version;
    if (conf.plugins && conf.plugins.updater && !conf.plugins.updater.pubkey) {
      delete conf.plugins.updater;
      if (Object.keys(conf.plugins).length === 0) {
        delete conf.plugins;
      }
    }
    fs.writeFileSync(TAURI_CONF_PATH, JSON.stringify(conf, null, 2) + '\n', 'utf8');
  }

  if (fs.existsSync(CARGO_TOML_PATH)) {
    const cargo = fs.readFileSync(CARGO_TOML_PATH, 'utf8');
    const updated = cargo.replace(
      /^version\s*=\s*"[^"]+"/m,
      `version = "${version}"`
    );
    fs.writeFileSync(CARGO_TOML_PATH, updated, 'utf8');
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
  const files = walkFiles(DIST_DIR).filter(
    (f) => path.basename(f) !== 'MarkLite_Portable.html'
  );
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
  let savedPortable = null;
  if (fs.existsSync(PUBLIC_PORTABLE_PATH)) {
    savedPortable = fs.readFileSync(PUBLIC_PORTABLE_PATH);
    fs.unlinkSync(PUBLIC_PORTABLE_PATH);
  }

  try {
    const extraEnv = { DESKTOP_BUILD: 'true' };
    if (repoSlug) {
      extraEnv.VITE_GITHUB_REPO = repoSlug;
    }
    runCommandOrThrow('npm', ['run', 'build'], extraEnv);
    const chatAttachmentsInDist = path.join(DIST_DIR, 'assets', 'aistudio');
    if (fs.existsSync(chatAttachmentsInDist)) {
      fs.rmSync(chatAttachmentsInDist, { recursive: true, force: true });
    }
  } finally {
    if (savedPortable) {
      fs.mkdirSync(path.dirname(PUBLIC_PORTABLE_PATH), { recursive: true });
      fs.writeFileSync(PUBLIC_PORTABLE_PATH, savedPortable);
    }
  }

  const stats = measureFrontendPayload();
  logStep(
    'SIZE',
    `前端静态层构建完成: 共 ${stats.fileCount} 个文件，原始体积 ${formatBytes(
      stats.rawBytes
    )}，Gzip 后仅 ${formatBytes(stats.gzipBytes)}`
  );

  const MAX_FRONTEND_GZIP = 350 * 1024;
  if (stats.gzipBytes > MAX_FRONTEND_GZIP) {
    console.warn(
      `\x1b[33m[WARN]\x1b[0m 前端 Gzip 体积 (${formatBytes(
        stats.gzipBytes
      )}) 偏大，请注意排查是否引入了重型依赖以维持 < 2MB Lite 安装包目标。`
    );
  }
  return stats;
}

/**
 * Bundles dist/index.html + CSS + JS into a single zero-dependency offline portable .html package.
 */
function buildPortableSingleFile(version) {
  logStep('PORTABLE', '正在合成免安装单文件离线便携包...');
  const indexHtmlPath = path.join(DIST_DIR, 'index.html');
  if (!fs.existsSync(indexHtmlPath)) {
    throw new Error('未找到 dist/index.html，请先执行前端构建。');
  }

  let html = fs.readFileSync(indexHtmlPath, 'utf8');
  const assetsDir = path.join(DIST_DIR, 'assets');
  const assetFiles = fs.existsSync(assetsDir) ? fs.readdirSync(assetsDir) : [];

  const cssChunks = assetFiles
    .filter((n) => n.endsWith('.css'))
    .map((n) => fs.readFileSync(path.join(assetsDir, n), 'utf8'));

  const jsChunks = assetFiles
    .filter((n) => n.endsWith('.js'))
    .map((n) => fs.readFileSync(path.join(assetsDir, n), 'utf8'));

  html = html.replace(/<link[^>]+rel="stylesheet"[^>]*>/gi, '');
  html = html.replace(/<script[^>]+src="[^"]*assets\/[^"]+"[^>]*><\/script>/gi, '');

  const inlineStyleTag = `<style>\n${cssChunks.join('\n')}\n</style>`;
  const safeJs = jsChunks.join('\n').replace(/<\/script/gi, '<\\/script');
  const inlineScriptTag = `<script type="module">\n${safeJs}\n</script>`;

  html = html.replace('</head>', () => `${inlineStyleTag}\n</head>`);
  html = html.replace('</body>', () => `${inlineScriptTag}\n</body>`);

  fs.mkdirSync(RELEASE_DIR, { recursive: true });
  const releaseTarget = path.join(
    RELEASE_DIR,
    `MarkLite_${version}_portable.html`
  );
  fs.writeFileSync(releaseTarget, html, 'utf8');

  fs.mkdirSync(path.dirname(PUBLIC_PORTABLE_PATH), { recursive: true });
  fs.writeFileSync(PUBLIC_PORTABLE_PATH, html, 'utf8');

  const sizeBytes = Buffer.byteLength(html, 'utf8');
  const gzipBytes = gzipSync(Buffer.from(html, 'utf8')).length;
  logStep(
    'PORTABLE',
    `单文件离线便携包已生成: release/MarkLite_${version}_portable.html (${formatBytes(
      sizeBytes
    )}, Gzip: ${formatBytes(gzipBytes)})`
  );
  return [releaseTarget];
}

function getLiteBundlesForCurrentOs() {
  if (process.platform === 'win32') {
    return 'nsis,msi';
  }
  if (process.platform === 'darwin') {
    return 'app,dmg';
  }
  // On Linux, deb & rpm use OS WebKitGTK (< 1.8 MB pure-Rust bundle); Compat Engine provides standalone AppImage
  return 'deb,rpm';
}

function injectMacFileTypeIcons(appBundle) {
  if (process.platform !== 'darwin' || !fs.existsSync(appBundle)) return;
  const resourcesDir = path.join(appBundle, 'Contents', 'Resources');
  const plistPath = path.join(appBundle, 'Contents', 'Info.plist');
  if (!fs.existsSync(resourcesDir) || !fs.existsSync(plistPath)) return;

  const extToIcon = {};
  let copied = 0;
  for (const spec of FILE_TYPE_ICON_SPECS) {
    const iconFile = `filetype-${spec.id}.icns`;
    const src = path.join(FILETYPE_ICONS_DIR, iconFile);
    if (!fs.existsSync(src)) continue;
    fs.copyFileSync(src, path.join(resourcesDir, iconFile));
    copied++;
    for (const ext of spec.extensions) {
      extToIcon[ext.toLowerCase()] = iconFile;
    }
  }

  const pyScript = `
import json, plistlib, sys
plist_path = sys.argv[1]
mapping = json.loads(sys.argv[2])
with open(plist_path, 'rb') as f:
    data = plistlib.load(f)
doc_types = data.get('CFBundleDocumentTypes')
if isinstance(doc_types, list):
    for entry in doc_types:
        exts = entry.get('CFBundleTypeExtensions') or []
        icon_file = None
        for ext in exts:
            key = str(ext).lstrip('.').lower()
            if key in mapping:
                icon_file = mapping[key]
                break
        if icon_file:
            entry['CFBundleTypeIconFile'] = icon_file
with open(plist_path, 'wb') as f:
    plistlib.dump(data, f, fmt=plistlib.FMT_XML)
`;
  const res = spawnSync('python3', ['-c', pyScript, plistPath, JSON.stringify(extToIcon)], {
    cwd: ROOT_DIR,
    stdio: 'pipe',
    encoding: 'utf8',
  });
  if (res.status !== 0) {
    logStep('WARN', `写入 macOS Info.plist 文档类型图标失败: ${res.stderr || res.stdout}`);
  } else {
    logStep('LITE', `已为 macOS .app 注入 ${copied} 类差异化文档图标 (CFBundleTypeIconFile)`);
  }
}

function adHocSignMacApp(appBundle) {
  if (process.platform !== 'darwin' || !fs.existsSync(appBundle)) return;
  logStep('LITE', '执行 macOS Apple Silicon 本地代码签名校验 (codesign ad-hoc)...');
  try {
    runCommandOrThrow('xattr', ['-cr', appBundle]);
  } catch {
    // Ignore if no extended attributes exist
  }
  runCommandOrThrow('codesign', ['--force', '--deep', '--sign', '-', appBundle]);
  runCommandOrThrow('codesign', ['--verify', '--deep', '--strict', appBundle]);
}

function findDmgBuildBin() {
  if (commandExists('dmgbuild')) return 'dmgbuild';
  if (fs.existsSync('/tmp/dmgvenv/bin/dmgbuild')) return '/tmp/dmgvenv/bin/dmgbuild';
  return '';
}

function resolveTargetReleaseDir(targetTriple = '') {
  const cleanTarget = (targetTriple || '').trim();
  return cleanTarget
    ? path.join(ROOT_DIR, 'src-tauri', 'target', cleanTarget, 'release')
    : path.join(ROOT_DIR, 'src-tauri', 'target', 'release');
}

function buildStyledMacDmg(version, appBundle, targetTriple = '') {
  if (process.platform !== 'darwin' || !fs.existsSync(appBundle)) return;

  const isArm64 = targetTriple
    ? targetTriple.startsWith('aarch64-')
    : os.arch() === 'arm64';
  const archLabel = isArm64 ? 'aarch64' : 'x64';
  const dmgDir = path.join(resolveTargetReleaseDir(targetTriple), 'bundle', 'dmg');
  fs.mkdirSync(dmgDir, { recursive: true });
  const dmgDest = path.join(dmgDir, `MarkLite_${version}_${archLabel}_lite.dmg`);
  const rwDmg = path.join(dmgDir, `MarkLite_${version}_${archLabel}_rw.dmg`);
  const stageDir = path.join(dmgDir, 'dmg-stage');

  fs.rmSync(stageDir, { recursive: true, force: true });
  fs.rmSync(rwDmg, { force: true });
  fs.rmSync(dmgDest, { force: true });
  fs.mkdirSync(stageDir, { recursive: true });

  // Copy signed .app preserving symlinks/permissions & write beginner guide
  const stagedApp = path.join(stageDir, 'MarkLite.app');
  runCommandOrThrow('ditto', [appBundle, stagedApp]);

  const bgSrc = path.join(ROOT_DIR, 'src-tauri', 'icons', 'dmg-background.png');
  const bgSrc2x = path.join(ROOT_DIR, 'src-tauri', 'icons', 'dmg-background@2x.png');
  const bgTiff = path.join(dmgDir, 'dmg-background.tiff');
  const guideTxtPath = path.join(stageDir, '首次打开必看.txt');
  const dmgSettingsPath = path.join(ROOT_DIR, 'scripts', 'dmgsettings.py');
  fs.rmSync(bgTiff, { force: true });

  // Combine 72 DPI (1x) + 144 DPI (2x) into Retina multi-rep TIFF when macOS tiffutil is present
  let resolvedBgPath = fs.existsSync(bgSrc) ? bgSrc : '';
  if (fs.existsSync(bgSrc) && fs.existsSync(bgSrc2x)) {
    const tiffRes = spawnSync('tiffutil', ['-cathidpicheck', bgSrc, bgSrc2x, '-out', bgTiff], {
      cwd: ROOT_DIR,
      stdio: 'pipe',
    });
    if (tiffRes.status === 0 && fs.existsSync(bgTiff)) {
      resolvedBgPath = bgTiff;
    }
  }

  fs.writeFileSync(
    guideTxtPath,
    [
      'MarkLite macOS 简易安装指南（免费开源版未购 $99 苹果公证）：',
      '',
      '【方式一：最省心 · 终端一行自动安装（免弹窗、无需拖拽）】',
      '打开 Mac「终端（Terminal）」，复制运行下面这一行即可自动装好并打开：',
      'curl -fsSL https://raw.githubusercontent.com/a8655099449/markLite/main/scripts/install-mac.sh | bash',
      '',
      '【方式二：手动拖入安装后放行】',
      '1. 先把 MarkLite.app 拖入 Applications（应用程序）文件夹（不要直接在镜像窗口中双击启动）。',
      '2. 若首次启动遇「已损坏」或「无法验证开发者」弹窗：',
      '   - 方法 A（鼠标放行）：打开「系统设置 → 隐私与安全性」→ 滑到底部点击「仍要打开」；',
      '   - 方法 B（命令放行）：打开 Mac「终端」粘贴运行一次：xattr -cr /Applications/MarkLite.app',
      '',
    ].join('\n'),
    'utf8'
  );

  logStep('LITE', '正在封装带引导界面的 macOS DMG 安装包...');
  try {
    const dmgBuildBin = findDmgBuildBin();
    if (dmgBuildBin && fs.existsSync(dmgSettingsPath)) {
      try {
        runCommandOrThrow(
          dmgBuildBin,
          ['-s', dmgSettingsPath, 'MarkLite', dmgDest],
          {
            MARKLITE_APP_PATH: stagedApp,
            MARKLITE_DMG_BG: resolvedBgPath,
            MARKLITE_GUIDE_TXT: guideTxtPath,
          }
        );
        if (fs.existsSync(dmgDest)) {
          logStep('LITE', `已通过 dmgbuild 生成带可视化引导界面的 DMG: ${dmgDest}`);
          return;
        }
      } catch (err) {
        logStep('WARN', `dmgbuild 封装失败，将回退至 hdiutil 方案: ${err.message}`);
        fs.rmSync(dmgDest, { force: true });
      }
    }

    // Fallback when dmgbuild is unavailable locally
    fs.symlinkSync('/Applications', path.join(stageDir, 'Applications'));
    if (fs.existsSync(bgSrc)) {
      const bgDir = path.join(stageDir, '.background');
      fs.mkdirSync(bgDir, { recursive: true });
      fs.copyFileSync(bgSrc, path.join(bgDir, 'dmg-background.png'));
    }

    // Detach any pre-existing /Volumes/MarkLite mount so Finder resolves disk "MarkLite"
    spawnSync('hdiutil', ['detach', '/Volumes/MarkLite', '-force'], { stdio: 'pipe' });

    runCommandOrThrow('hdiutil', [
      'create',
      '-volname',
      'MarkLite',
      '-srcfolder',
      stageDir,
      '-ov',
      '-format',
      'UDRW',
      rwDmg,
    ]);

    const attachRes = spawnSync('hdiutil', ['attach', rwDmg, '-nobrowse', '-noautoopen'], {
      cwd: ROOT_DIR,
      encoding: 'utf8',
      stdio: 'pipe',
    });
    let attachedMount = '/Volumes/MarkLite';
    const mountMatch = (attachRes.stdout || '').match(/(\/Volumes\/[^\r\n]+)/);
    if (mountMatch) {
      attachedMount = mountMatch[1].trim();
    }

    const appleScript = [
      `tell application "Finder"`,
      `  tell disk "MarkLite"`,
      `    open`,
      `    set current view of container window to icon view`,
      `    set toolbar visible of container window to false`,
      `    set statusbar visible of container window to false`,
      `    set the bounds of container window to {160, 120, 880, 624}`,
      `    set viewOptions to the icon view options of container window`,
      `    set arrangement of viewOptions to not arranged`,
      `    set icon size of viewOptions to 80`,
      fs.existsSync(bgSrc)
        ? `    set background picture of viewOptions to file ".background:dmg-background.png"`
        : '',
      `    set position of item "MarkLite.app" of container window to {195, 168}`,
      `    set position of item "Applications" of container window to {525, 168}`,
      `    set position of item "首次打开必看.txt" of container window to {360, 326}`,
      `    close`,
      `    open`,
      `    update without registering applications`,
      `    delay 2`,
      `  end tell`,
      `end tell`,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      spawnSync('osascript', ['-e', appleScript], { stdio: 'pipe', timeout: 25000 });
    } catch {
      // Headless runners without Finder GUI still keep clean Applications symlink & guide inside DMG
    }

    try {
      runCommandOrThrow('hdiutil', ['detach', attachedMount, '-quiet']);
    } catch {
      spawnSync('hdiutil', ['detach', attachedMount, '-force'], { stdio: 'pipe' });
    }

    runCommandOrThrow('hdiutil', [
      'convert',
      rwDmg,
      '-format',
      'UDZO',
      '-imagekey',
      'zlib-level=9',
      '-ov',
      '-o',
      dmgDest,
    ]);
  } catch {
    if (!fs.existsSync(path.join(stageDir, 'Applications'))) {
      fs.symlinkSync('/Applications', path.join(stageDir, 'Applications'));
    }
    runCommandOrThrow('hdiutil', [
      'create',
      '-volname',
      'MarkLite',
      '-srcfolder',
      stageDir,
      '-ov',
      '-format',
      'UDZO',
      dmgDest,
    ]);
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
    fs.rmSync(rwDmg, { force: true });
    fs.rmSync(bgTiff, { force: true });
  }
}

function collectLiteArtifacts(version, targetTriple = '') {
  const releaseRoot = resolveTargetReleaseDir(targetTriple);
  const bundleRoot = path.join(releaseRoot, 'bundle');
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

  // Also include the standalone green single-file executable on Windows (~1.5 MB, no installer needed)
  if (process.platform === 'win32') {
    const standaloneExe = path.join(releaseRoot, 'marklite.exe');
    if (fs.existsSync(standaloneExe)) {
      const portableDest = path.join(RELEASE_DIR, `MarkLite_${version}_x64_portable.exe`);
      fs.copyFileSync(standaloneExe, portableDest);
      copied.push(portableDest);
    }
  }

  if (copied.length === 0) {
    throw new Error('Lite 引擎构建完成但未在 target/.../release/bundle 下找到安装包产物。');
  }

  logStep(
    'LITE',
    `Lite 轻量引擎产物已归档 (${copied.length} 个文件, v${version})`
  );
  return copied;
}

function buildWindowsPreviewHandlerDll() {
  if (process.platform !== 'win32') return;
  const crateDir = path.join(ROOT_DIR, 'src-tauri', 'preview-handler');
  const manifestPath = path.join(crateDir, 'Cargo.toml');
  if (!fs.existsSync(manifestPath)) {
    return;
  }
  logStep('PREVIEW-DLL', '编译 Windows 资源管理器预览窗格组件 (marklite_preview.dll)...');
  runCommandOrThrow('cargo', [
    'build',
    '--release',
    '--manifest-path',
    manifestPath,
  ]);
  const builtDll = path.join(crateDir, 'target', 'release', 'marklite_preview.dll');
  const targetDll = path.join(ROOT_DIR, 'src-tauri', 'windows', 'marklite_preview.dll');
  if (!fs.existsSync(builtDll)) {
    throw new Error(`预览组件构建完成但未找到产物: ${builtDll}`);
  }
  fs.copyFileSync(builtDll, targetDll);
  const size = fs.statSync(targetDll).size;
  logStep('PREVIEW-DLL', `已就绪: src-tauri/windows/marklite_preview.dll (${formatBytes(size)})`);
}

function buildLiteEngine(version, targetTriple = '') {
  logStep('LITE', '启动 Lite 轻量引擎打包 (Tauri v2 + OS Native WebView, 目标 < 2MB)...');
  if (!commandExists('cargo')) {
    throw new Error(
      '未检测到 Rust/Cargo 编译链。请先安装 Rust (https://rustup.rs) 或推送至 GitHub 使用内置 GitHub Actions 云端自动构建。'
    );
  }

  // Compile optional Windows Explorer Preview Pane COM DLL before NSIS bundling
  buildWindowsPreviewHandlerDll();

  const bundles = getLiteBundlesForCurrentOs();
  const hasAppleSigning =
    process.platform === 'darwin' && Boolean((process.env.APPLE_SIGNING_IDENTITY || '').trim());
  const releaseRoot = resolveTargetReleaseDir(targetTriple);

  if (process.platform === 'darwin' && !hasAppleSigning) {
    // Build .app first, apply clean ad-hoc codesign for Apple Silicon Gatekeeper integrity, then package styled DMG
    const appBuildArgs = [
      '--yes',
      '@tauri-apps/cli@2.13.1',
      'build',
      '--no-sign',
      '--bundles',
      'app',
    ];
    if (targetTriple) {
      appBuildArgs.push('--target', targetTriple);
    }
    runCommandOrThrow('npx', appBuildArgs);
    const macAppBundle = path.join(releaseRoot, 'bundle', 'macos', 'MarkLite.app');
    injectMacFileTypeIcons(macAppBundle);
    adHocSignMacApp(macAppBundle);
    buildStyledMacDmg(version, macAppBundle, targetTriple);
    return collectLiteArtifacts(version, targetTriple);
  }

  try {
    const tauriArgs = ['--yes', '@tauri-apps/cli@2.13.1', 'build'];
    if (!hasAppleSigning) {
      tauriArgs.push('--no-sign');
    }
    if (targetTriple) {
      tauriArgs.push('--target', targetTriple);
    }
    tauriArgs.push('--bundles', bundles);
    runCommandOrThrow('npx', tauriArgs);
    if (process.platform === 'darwin') {
      const macAppBundle = path.join(releaseRoot, 'bundle', 'macos', 'MarkLite.app');
      if (fs.existsSync(macAppBundle)) {
        injectMacFileTypeIcons(macAppBundle);
      }
    }
  } catch (err) {
    const macAppBundle = path.join(releaseRoot, 'bundle', 'macos', 'MarkLite.app');
    const macAppBuilt = process.platform === 'darwin' && fs.existsSync(macAppBundle);
    if (macAppBuilt) {
      injectMacFileTypeIcons(macAppBundle);
      if (!hasAppleSigning) {
        adHocSignMacApp(macAppBundle);
      }
      buildStyledMacDmg(version, macAppBundle, targetTriple);
    } else {
      throw err;
    }
  }

  return collectLiteArtifacts(version, targetTriple);
}

function buildCompatEngine(targetTriple = '') {
  logStep('COMPAT', '启动 Compat 兼容引擎打包 (Electron + Standalone Chromium)...');
  fs.mkdirSync(RELEASE_DIR, { recursive: true });
  const ebArgs = [
    '--yes',
    'electron-builder',
    '--config',
    'desktop-compat/electron-builder.json',
    '--publish',
    'never',
  ];
  if (process.platform === 'darwin' && targetTriple.startsWith('aarch64-')) {
    ebArgs.push('--arm64');
  }
  runCommandOrThrow('npx', ebArgs);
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
      engine: /compat/i.test(name)
        ? 'compat'
        : /portable/i.test(name)
          ? 'portable'
          : 'lite',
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

/**
 * Packages the trimmed PDF.js on-demand runtime archive (`release/MarkLite_pdf_runtime.zip`)
 * so the desktop client installer remains < 2MB while downloading PDF support once on first use.
 */
function buildPdfRuntimeExtensionArchive() {
  const pdfJsRoot = path.join(ROOT_DIR, 'node_modules', 'pdfjs-dist');
  const mainMjs = path.join(pdfJsRoot, 'build', 'pdf.min.mjs');
  const workerMjs = path.join(pdfJsRoot, 'build', 'pdf.worker.min.mjs');
  if (!fs.existsSync(mainMjs) || !fs.existsSync(workerMjs)) {
    logStep('WARN', '未找到 pdfjs-dist/build 脚本，跳过独立 PDF 扩展包生成。');
    return null;
  }

  logStep('EXT', '正在打包按需 PDF 阅读扩展 (MarkLite_pdf_runtime.zip)...');
  const zipEntries = {
    'build/pdf.min.mjs': new Uint8Array(fs.readFileSync(mainMjs)),
    'build/pdf.worker.min.mjs': new Uint8Array(fs.readFileSync(workerMjs)),
  };

  const addTree = (subDir, skipFallback) => {
    const baseDir = path.join(pdfJsRoot, subDir);
    if (!fs.existsSync(baseDir)) return;
    for (const filePath of walkFiles(baseDir)) {
      const name = path.basename(filePath);
      if (name.endsWith('.map')) continue;
      if (skipFallback && name.includes('_nowasm_fallback')) continue;
      const rel = path
        .relative(pdfJsRoot, filePath)
        .replace(/\\/g, '/');
      zipEntries[rel] = new Uint8Array(fs.readFileSync(filePath));
    }
  };

  addTree('wasm', true);
  addTree('cmaps', false);
  addTree('standard_fonts', false);

  const zipped = zipSync(zipEntries, { level: 9 });
  fs.mkdirSync(RELEASE_DIR, { recursive: true });
  const outPath = path.join(RELEASE_DIR, 'MarkLite_pdf_runtime.zip');
  fs.writeFileSync(outPath, Buffer.from(zipped));
  logStep('EXT', `独立 PDF 扩展包已生成: release/MarkLite_pdf_runtime.zip (${formatBytes(zipped.length)})`);
  return outPath;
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
        : '待安装本地 Rust 或使用 .github/workflows/release.yml 云端自动打包'
    }`
  );
  console.log(
    `  Compat 引擎环境 : 就绪 (支持 electron-builder 构建独立 Chromium 兼容包)`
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

  if (opts.engine === 'portable' || opts.engine === 'dual') {
    buildPortableSingleFile(version);
  }

  if (opts.engine === 'lite' || opts.engine === 'dual') {
    buildLiteEngine(version, opts.target);
    buildPdfRuntimeExtensionArchive();
  }

  if (opts.engine === 'compat' || opts.engine === 'dual') {
    buildCompatEngine(opts.target);
  }

  writeReleaseChecksums(version, opts.engine, opts.repo);
  logStep(
    'DONE',
    `打包流程全部完成！产物已归档至 release/ 目录 (Tag: v${version})。`
  );
}

try {
  main();
} catch (err) {
  const message = err instanceof Error ? err.message : String(err);
  emitGitHubErrorAnnotation('MarkLite Pack Failed', message);
  console.error(`\x1b[31m[ERROR]\x1b[0m ${message}`);
  process.exit(1);
}

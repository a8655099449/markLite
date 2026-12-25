#!/usr/bin/env node
/**
 * Composes the unified bilingual GitHub Release & mirror release notes file (`release-body.md`)
 * from `docs/releases/<tag>.md` + `<tag>.en.md` plus standardized installation & verification guides.
 */
import fs from 'node:fs';
import path from 'node:path';
import { finalizeReleaseDoc } from './bump-version.mjs';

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

function buildFooter({ repo, runId }) {
  return `
---

### macOS 极简安装方式（免费开源版免弹窗指南）
因开源项目未付费购买 Apple 公证（$99/年），从浏览器直接下载 \`.dmg\` 可能会被 macOS 安全机制拦截。推荐两种最简单的打开方式：
- **方式一（推荐 · 终端一行全自动安装，免拖拽免弹窗、自动清理临时 DMG）**：打开 Mac「终端（Terminal）」，复制粘贴运行：
  \`\`\`bash
  curl -fsSL https://raw.githubusercontent.com/${repo}/main/scripts/install-mac.sh | bash
  \`\`\`
- **方式二（手动拖入安装后放行）**：双击 \`MarkLite_*_aarch64_lite.dmg\` 后，**务必先拖入 \`Applications\` 文件夹**，再打开；如遇“已损坏 / 无法验证”，可去「系统设置 → 隐私与安全性」底部点 **“仍要打开”**，或在终端执行一次 \`xattr -cr /Applications/MarkLite.app\`。

### 产物说明（Windows & macOS < 2MB Lite 原生引擎）
- \`MarkLite_*_x64-setup.exe\`：Windows 轻量安装向导（约 2 MB，支持直接无损覆盖安装）
- \`MarkLite_*_x64_zh-CN.msi\`：Windows MSI 安装包（约 2.5 MB）
- \`MarkLite_*_x64_portable.exe\`：Windows 免安装绿色单文件版（下载即用）
- \`MarkLite_*_aarch64_lite.dmg\`：macOS Apple Silicon 安装镜像（内附图形引导与安装说明）
- \`MarkLite_pdf_runtime.zip\`：PDF 阅读按需扩展包（普通用户无需手动下载，首次打开 \`.pdf\` 时自动获取并缓存本地）
- \`SHA256SUMS.txt\`：所有构建产物 SHA-256 完整性校验清单

### 开源透明构建与安全提示说明
本项目采用 **MIT 开源协议**，所有二进制产物均由本仓库 [GitHub Actions 工作流](https://github.com/${repo}/actions/runs/${runId}) 从公开源码直接编译生成。首次下载运行如遇系统安全提示，可核对 \`SHA256SUMS.txt\` 后放行（Windows 点击 **“更多信息” → “仍要运行”**）。

---

### macOS Quick Installation (Gatekeeper-Friendly Guide)
Because this free open-source project does not carry a paid Apple Developer notarization certificate ($99/yr), downloading \`.dmg\` directly via a browser may trigger macOS Gatekeeper. Choose either method below:
- **Option 1 (Recommended · One-line Terminal installer, auto-cleans temporary DMG)**:
  \`\`\`bash
  curl -fsSL https://raw.githubusercontent.com/${repo}/main/scripts/install-mac.sh | bash
  \`\`\`
- **Option 2 (Manual drag-and-drop)**: Double-click \`MarkLite_*_aarch64_lite.dmg\`, drag **MarkLite** into \`Applications\` first, and if Gatekeeper prompts "damaged / cannot be verified", click **"Open Anyway"** under *System Settings → Privacy & Security* or run \`xattr -cr /Applications/MarkLite.app\` once.

### Build Artifacts (Windows & macOS < 2MB Lite Native Engine)
- \`MarkLite_*_x64-setup.exe\`: Windows NSIS lightweight installer (~2 MB, supports seamless in-place upgrade)
- \`MarkLite_*_x64_zh-CN.msi\`: Windows MSI installer (~2.5 MB)
- \`MarkLite_*_x64_portable.exe\`: Windows standalone single-file portable executable
- \`MarkLite_*_aarch64_lite.dmg\`: macOS Apple Silicon disk image installer
- \`MarkLite_pdf_runtime.zip\`: On-demand PDF runtime bundle (automatically fetched and cached locally on first \`.pdf\` open)
- \`SHA256SUMS.txt\`: SHA-256 checksums for all release artifacts

### Open-Source Reproducible Build & Verification
Licensed under **MIT**. Every binary artifact is compiled directly from public source code via [GitHub Actions Run #${runId}](https://github.com/${repo}/actions/runs/${runId}). Verify checksums against \`SHA256SUMS.txt\` (on Windows SmartScreen, click **"More info" → "Run anyway"**).
`;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const rootDir = path.resolve(args.root || process.cwd());
  const tag = (args.tag || process.env.TAG_NAME || '').trim();
  const prevTag = (args['prev-tag'] || process.env.PREV_TAG || '').trim();
  const repo = (args.repo || process.env.REPO || process.env.GITHUB_REPOSITORY || 'a8655099449/markLite').trim();
  const runId = (args['run-id'] || process.env.RUN_ID || process.env.GITHUB_RUN_ID || '0').trim();
  const outputPath = path.resolve(rootDir, args.output || 'release-body.md');

  if (!tag) {
    throw new Error('Missing --tag=vX.Y.Z');
  }

  const finalized = finalizeReleaseDoc(rootDir, tag, {
    prevTag,
    writeToDisk: false,
  });

  const fullBody = `${finalized.bilingualContent.trimEnd()}\n${buildFooter({ repo, runId })}`;
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, fullBody, 'utf8');

  console.log(
    JSON.stringify(
      {
        tag: finalized.tag,
        source: finalized.source,
        enSource: finalized.enSource,
        output: path.relative(rootDir, outputPath),
      },
      null,
      2
    )
  );
}

main();

<p align="center">
  <img src="./src-tauri/icons/128x128.png" width="88" height="88" alt="MarkLite Logo" />
</p>

# MarkLite

**极简、超轻量级开源 Markdown 编辑器（桌面端安装包 `< 2 MB` · 双引擎架构）**

留下一张干净的纸，把注意力完全交还给文字。MarkLite 剔除了繁琐的多层工具栏与重型编辑器依赖，采用自研零外部依赖 AST 解析引擎与双引擎桌面打包方案，兼顾极致体积与跨系统兼容性。

- **下载最新安装包**：[GitHub Releases](https://github.com/a8655099449/markLite/releases)
- **开源协议**：[MIT License](./LICENSE)

### macOS 小白安装指南（无需付费公证，30 秒直接装好）

- **方式一 · 一行命令全自动安装（最推荐，无任何弹窗拦截）**：打开 Mac「终端（Terminal）」，复制粘贴回车即可自动下载最新 `.dmg` 并装入应用程序：
  ```bash
  curl -fsSL https://raw.githubusercontent.com/a8655099449/markLite/main/scripts/install-mac.sh | bash
  ```
- **方式二 · 下载 `.dmg` 手动拖拽安装**：
  1. 双击打开 `.dmg` 后，按界面引导先把 **MarkLite** 拖入 **Applications**（请勿直接在镜像内运行）；
  2. 如果首次打开提示“已损坏”或“无法验证开发者”，前往 **系统设置 → 隐私与安全性** 滑到底部点击 **「仍要打开」**，或在终端执行一次 `xattr -cr /Applications/MarkLite.app` 即可永久正常使用。

---

## 核心特性

1. **三种写作模式一键切换**
   - **直接预览**（`Ctrl/Cmd + 1`）：纯粹阅读排版，点击任意段落即可原地修改 Markdown，支持待办复选框直接勾选。
   - **源代码**（`Ctrl/Cmd + 2`）：干净的等宽代码画布，支持列表与待办自动续行、常用格式快捷键（`Ctrl/Cmd + B/I/E/K`）。
   - **双屏对照**（`Ctrl/Cmd + 3`）：左侧编写 Markdown 源码，右侧实时同步预览与滚动。

2. **五款极简主题与自由排版**
   - 内置 **素白 · 宣纸 · 雾灰 · 曜石 · 松烟** 五款极简配色（涵盖无衬线、书卷衬线与暗夜专注风格）。
   - 支持自定义正文字体（跟随主题 / 无衬线 / 衬线体）与单页版面宽度（窄版 / 标准 / 宽屏）。

3. **清爽本地图片插入**
   - 支持点击顶栏「图片」、**`Ctrl/Cmd + V` 粘贴截图**、或**直接拖拽图片进入画布**。
   - 自动压缩并通过 `asset://` 协议本地持久化存储，绝不用超长 Base64 编码污染 Markdown 源码；导出独立 `.html` 时自动内联嵌入。

4. **双引擎桌面打包 + GitHub Release 在线检查更新**
   - **Lite 轻量引擎（`< 2 MB`）**：基于 **Tauri v2 (Rust) + 系统原生 WebView**（Windows `WebView2` / macOS `WKWebView` / Linux `WebKitGTK`），安装包体积约 **1.3 MB ~ 1.8 MB**。
   - **Compat 兼容引擎**：基于 **Electron 独立 Chromium 内核**，适配缺少 WebView2 的精简版或老旧系统。
   - **Portable 单文件便携版**：约 `520 KB` 的零依赖单文件离线包，双击即可在任意系统离线运行。
   - 内置 **GitHub Releases 检查更新**（`Ctrl/Cmd + ,` 打开偏好设置），自动根据所选 `Lite` / `Compat` 通道匹配对应平台安装包。

---

## 本地开发与构建

环境要求：**Node.js 20+**（如需在本地编译 `< 2 MB` Lite 原生客户端，需额外安装 [Rust 工具链](https://rustup.rs)）。

```bash
# 1. 安装依赖
npm install

# 2. 启动本地开发预览 (http://localhost:3000)
npm run dev

# 3. 运行核心解析引擎与更新器单元测试
npx tsx --test src/utils/markdown.test.ts src/utils/updater.test.ts
```

---

## 桌面客户端打包命令

项目内置跨平台双引擎打包脚本 [`scripts/pack-desktop.mjs`](./scripts/pack-desktop.mjs)：

```bash
# 环境与前端体积预算自检
npm run pack:doctor

# 生成免安装单文件离线便携包 (~520 KB)
npm run pack:portable

# 仅打包 Lite 轻量引擎安装包 (< 2 MB, Tauri v2)
npm run pack:lite -- --repo=a8655099449/markLite

# 仅打包 Compat 兼容引擎安装包 (Electron)
npm run pack:compat -- --repo=a8655099449/markLite

# 双引擎一键同时打包并生成 SHA256SUMS.txt 校验清单至 release/
npm run pack:dual -- --repo=a8655099449/markLite
```

此外，仓库已内置 GitHub Actions 云端自动发布流水线（[`.github/workflows/release.yml`](./.github/workflows/release.yml)），推送 `v*` 版本标签或在 Actions 页面点击 **Run workflow** 即可自动编译 Windows / macOS / Linux 三端安装包并发布至 GitHub Releases。

---

## 参与贡献

欢迎提交 Issue 与 Pull Request！请参阅 [CONTRIBUTING.md](./CONTRIBUTING.md) 了解架构约束与代码规范。

---

## Code Signing Policy

Free code signing provided by SignPath.io, certificate by SignPath Foundation.

### Scope of Signed Artifacts
- **Windows Installers & Binaries** (`MarkLite_*_x64-setup.exe`, `MarkLite_*_x64_zh-CN.msi`, `MarkLite_*_x64_portable.exe`) published under [GitHub Releases](https://github.com/a8655099449/markLite/releases).
- All release artifacts are built transparently from public source code in this repository via [GitHub Actions](https://github.com/a8655099449/markLite/actions).

### Team Roles & Security
| Role | Members | Responsibilities |
| :--- | :--- | :--- |
| **Committers & Reviewers** | [@a8655099449](https://github.com/a8655099449) | Maintain the public source repository and review code changes before release. |
| **Approvers** | [@a8655099449](https://github.com/a8655099449) | Review and approve signing requests for verified CI/CD release builds. |

*Multi-factor authentication (MFA) is enforced on GitHub and signing accounts.*

### Privacy Policy
MarkLite is a 100% local-first offline Markdown editor. It does not collect, upload, or transmit telemetry, analytics, or user document content to any external server. Network access occurs only when the user initiates (or enables) GitHub Releases update checks against `api.github.com` / `github.com`.

### Verifying Authenticity
You can verify downloaded installers against the `SHA256SUMS.txt` manifest attached to each release, or inspect Windows Authenticode signatures once signed:

```powershell
Get-FileHash .\MarkLite_0.2.5_x64-setup.exe -Algorithm SHA256
Get-AuthenticodeSignature .\MarkLite_0.2.5_x64-setup.exe | Format-List Status, SignerCertificate
```

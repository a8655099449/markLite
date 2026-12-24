<p align="center">
  <img src="./src-tauri/icons/128x128.png" width="92" height="92" alt="MarkLite Logo" />
</p>

<h1 align="center">MarkLite</h1>

<p align="center">
  <strong>开源免费的 Typora 级所见即所得 Markdown 编辑器 · 轻量本地全能效率工作台</strong>
</p>

<p align="center">
  基于 <strong>Tauri v2 (Rust)</strong> 构建 · Windows 安装包仅 <strong>~2 MB</strong> · macOS 仅 <strong>~3 MB</strong> · <strong>100% 本地离线</strong> · <strong>MIT 永久免费开源</strong>
</p>

<p align="center">
  简体中文 &nbsp;|&nbsp; <a href="./README.en.md">English</a> &nbsp;|&nbsp;
  <a href="https://a8655099449.github.io/markLite/">🌐 官网与国内高速下载</a> &nbsp;|&nbsp;
  <a href="https://a8655099449.github.io/markLite/app/">⚡ 免安装在线试用</a> &nbsp;|&nbsp;
  <a href="https://github.com/a8655099449/markLite/releases">📦 GitHub Releases</a>
</p>

<p align="center">
  <a href="https://github.com/a8655099449/markLite/releases"><img src="https://img.shields.io/github/v/release/a8655099449/markLite?style=flat-square&color=2563eb&label=Latest%20Release" alt="Latest Release" /></a>
  <a href="https://github.com/a8655099449/markLite/blob/main/LICENSE"><img src="https://img.shields.io/github/license/a8655099449/markLite?style=flat-square&color=16a34a" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS-0f172a?style=flat-square" alt="Platform" />
  <img src="https://img.shields.io/badge/Engine-Tauri%20v2%20%2B%20Rust-f97316?style=flat-square" alt="Tauri v2 + Rust" />
  <img src="https://img.shields.io/badge/Installer-~2%20MB-7c3aed?style=flat-square" alt="Installer Size" />
</p>

---

> **留下一张干净的纸，把注意力完全交还给文字。**
>
> **MarkLite** 是一款面向开发者、写作者与效率控的开源本地桌面工作台。它用不到 **2 MB** 的轻巧体量，融合了 **Typora 风格的真·所见即所得 Markdown 写作**、**104 款视觉风格主题**、**Word / Excel / PDF / EPUB / CAD (DXF) / 图片 / APK / HAR 全格式秒开预览**，以及 **待办看板、个人日记本、全局超级启动器与剪贴板历史**。
>
> 无账号强绑、无云端追踪、无广告弹窗、秒开即用。

<p align="center">
  <img src="./docs/screenshots/hero-wysiwyg.png" width="900" alt="MarkLite 双屏对照与实时预览写作界面" />
</p>

<details>
<summary>点击查看「无边框直接预览（真·所见即所得）」模式截图</summary>
<p align="center">
  <img src="./docs/screenshots/feature-direct-preview.png" width="900" alt="MarkLite 无边框直接预览（真·所见即所得）模式" />
</p>
</details>

---

## 为什么选择 MarkLite？

| 维度 | 传统 Electron 编辑器 | MarkLite (Tauri v2 + Rust) |
| :--- | :--- | :--- |
| **安装包体积** | 80 MB ~ 200+ MB | **Windows ~2 MB / macOS ~3 MB** |
| **编辑体验** | 纯源码分屏或需付费订阅 | **免费开源 · 无边框真·所见即所得 + 源码 + 双屏三模式** |
| **启动与内存** | 冷启动慢、常驻内存高 | **系统托盘常驻秒开 · 内置实时内存监控与缓存清理** |
| **格式兼容** | 仅限 Markdown / 纯文本 | **一站秒开 `.md` `.docx` `.xlsx` `.pdf` `.epub` `.dxf` `.har` `.apk/.ipa` 与主流图片** |
| **隐私与开源** | 闭源付费或强制登录云同步 | **100% 本地优先零遥测 · MIT 开源 · 可选 GitHub / Git / WebDAV 同步** |

---

## 核心亮点

### 1. 真·所见即所得 Markdown 写作（零割裂体验）
- **三种模式一键切换**：**直接预览（原位所见即所得）**（`Ctrl/Cmd + 1`）、**源代码**（`Ctrl/Cmd + 2`）、**双屏对照**（`Ctrl/Cmd + 3`）。
- **无边框原位直接编辑**：点击标题、正文、列表、待办、代码块、公式或表格单元格即可原位落光标修改，支持 **划词浮动格式栏**、**实时 Markdown 语法触发** 与 **`/` 斜杠快捷指令**。
- **工程级图表与表格**：自研零依赖 **Mermaid 图表引擎**（支持 `subgraph`、多行换行、拖拽缩放与全屏高清预览）、**离线 LaTeX 数学公式**、**智能列宽表格**（支持拖拽调列宽与 `Tab/Enter` 跳格）。
- **写作生产力增强**：多光标编辑（`Alt + 点击` / `Ctrl+D`）、一键格式整理与中文表格对齐（`Shift + Alt + F`）、本地历史快照 **LCS 行级 Diff 对比回滚**、**一键复制微信公众号排版**、**`[[WikiLink]]` 双向链接**、禅模式（`Alt + Z`）与右侧大纲目录。
- **清爽本地图片管理**：支持 `Ctrl/Cmd + V` 粘贴截图、拖拽入文或对接 PicGo/自定义图床，不污染 Markdown 源码，导出独立 `.html` 时自动内联嵌入。

### 2. 全格式本地文件秒开工作台
- **办公与电子书**：内置轻量 **Word (`.docx`) 双向读写编辑**、**Excel/表格 (`.xlsx`/`.csv`/`.tsv`) 多表编辑**（自动识别 GB18030/UTF-8 中文编码）、按需离线缓存的 **PDF 阅读器** 与 **EPUB 电子书阅读器**。
- **工程师专属查看器**：
  - **2D CAD 图纸 (`.dxf`)**：零重型依赖高清矢量 `<canvas>` 看图器，支持图层开关、4 种工程底色、端点/圆心捕捉测距与导出 PNG。
  - **网络与移动端排查**：支持 **`.har` 抓包分析**、Markdown 粘贴 **cURL 自动渲染卡片**、大体积 **`.apk` / `.ipa` 安装包按需流式解析**，以及 `.json`/`.yaml`/`.toml`/`.ini`/`.log` 高亮与流式安全读取。
- **独立轻量看图与图片编辑工作台**：双击系统图片直接唤起独立暖窗口秒开，内置 Rust `oxipng` 无损压缩、WebP 转换、裁剪/旋转/翻转与去水印；支持注册 **Windows 资源管理器预览窗格** 与文件关联。

### 3. 个人效率套件与全局工具
- **待办清单 (`.todo`)**：支持纵向大纲分栏折叠、跨分栏拖拽任务树与清爽双栏看板视图，纯本地文件存储。
- **个人日记本 (`.diary`)**：内置交互式月历、时间轴目录、连续记录统计、天气/心情/地点/`#标签` 与行内插图，支持整本导出 Markdown。
- **全局超级启动器 & 剪贴板历史**：支持自定义系统级全局热键，拼音搜索快速启动本机应用、全盘索引与全文内容检索，并内置系统级剪贴板与图片历史记录。
- **百款视觉风格与自适应图标**：内置 **104 款视觉主题**（含素白/宣纸/雾灰/曜石等极简经典，以及像素电玩、东方风雅、赛博未来、工程蓝图等创意风格，全部通过 WCAG AA 对比度校验）+ **8 款免网络系统公用字体** + 全应用自适应 SVG 图标系统。
- **自由同步与备份**：支持 **GitHub 同步 / Git 快捷集成**、**WebDAV 云备份** 与 `.zip` 知识库整包导入导出。

<!--
📸 可在此处补充多图展示（放入 docs/screenshots/ 后取消注释）：
| 所见即所得与 Mermaid 图表 | 104 款视觉风格画廊 |
| :---: | :---: |
| ![WYSIWYG](./docs/screenshots/feature-mermaid-table.png) | ![Themes](./docs/screenshots/feature-themes.png) |

| 待办看板与个人日记本 | 多格式秒开 (DXF / PDF / DOCX) |
| :---: | :---: |
| ![Todo & Diary](./docs/screenshots/feature-todo-diary.png) | ![Multi Format](./docs/screenshots/feature-multiformat.png) |
-->

> 完整版本演进记录请查看 [CHANGELOG.md](./CHANGELOG.md)。截图替换指南见 [docs/screenshots/README.md](./docs/screenshots/README.md)。

---

## 快速下载与安装

> **免下载先体验**：打开 **[MarkLite 官网](https://a8655099449.github.io/markLite/)** 可自动匹配你的操作系统并提供 **国内高速直连下载**，也可以直接点 **[在线试用 Web 版](https://a8655099449.github.io/markLite/app/)** 体验核心写作功能。

### Windows 用户（推荐）
- **国内高速直连 / 自动匹配最新版**：访问 [MarkLite 官网下载页](https://a8655099449.github.io/markLite/#download)
- **GitHub Releases 下载**：前往 [GitHub Releases](https://github.com/a8655099449/markLite/releases/latest) 选择：
  - `MarkLite_*_x64-setup.exe`：轻量安装向导（**~2 MB**，支持无损覆盖升级，最推荐）
  - `MarkLite_*_x64_portable.exe`：免安装绿色单文件便携版（下载即用）
  - `MarkLite_*_x64_zh-CN.msi`：标准 MSI 安装包

### macOS 用户（Apple Silicon · 30 秒免弹窗装好）
因免费开源项目未购买付费 Apple 公证（$99/年），直接下载 `.dmg` 可能触发系统 Gatekeeper 拦截，推荐以下任一方式：

- **方式一 · 一行命令全自动安装（最推荐，自动安装并放行）**：打开「终端（Terminal）」粘贴回车：
  ```bash
  curl -fsSL https://raw.githubusercontent.com/a8655099449/markLite/main/scripts/install-mac.sh | bash
  ```
- **方式二 · 手动下载 `.dmg` 拖拽安装**：
  1. 下载 `MarkLite_*_aarch64_lite.dmg`（**~3.1 MB**），双击后先将 **MarkLite** 拖入 `Applications`；
  2. 若首次打开提示“已损坏”或“无法验证开发者”，前往 **系统设置 → 隐私与安全性** 底部点击 **「仍要打开」**，或在终端执行一次：
     ```bash
     xattr -cr /Applications/MarkLite.app
     ```

### 应用内高速自动更新
安装后可在 **偏好设置（`Ctrl/Cmd + ,`）** 中一键检查更新；客户端默认优先从国内自建镜像源（`releases.kkjss.top`）高速拉取并校验 `SHA-256`，不可达时自动回退 GitHub Releases。

---

## 本地开发与构建

环境要求：**Node.js 20+**（本地编译原生 Tauri Lite 客户端需额外安装 [Rust 工具链](https://rustup.rs)）。

```bash
# 1. 安装依赖
npm install

# 2. 启动本地开发预览 (http://localhost:3000)
npm run dev

# 3. 类型检查与核心单元测试
npm run lint
npx tsx --test src/utils/markdown.test.ts src/utils/updater.test.ts
```

### 桌面客户端打包命令

项目内置跨平台双引擎打包脚本 [`scripts/pack-desktop.mjs`](./scripts/pack-desktop.mjs)：

```bash
# 环境与前端体积预算自检
npm run pack:doctor

# 生成免安装单文件离线便携包
npm run pack:portable

# 仅打包 Lite 轻量引擎安装包 (Tauri v2)
npm run pack:lite -- --repo=a8655099449/markLite

# 仅打包 Compat 兼容引擎安装包 (Electron)
npm run pack:compat -- --repo=a8655099449/markLite

# 双引擎同时打包并生成 SHA256SUMS.txt 校验清单至 release/
npm run pack:dual -- --repo=a8655099449/markLite
```

仓库内置 GitHub Actions 云端自动发布流水线（[`.github/workflows/release.yml`](./.github/workflows/release.yml)）与 GitHub Pages 官网自动部署流水线（[`.github/workflows/pages.yml`](./.github/workflows/pages.yml)）。

---

## 参与贡献

欢迎提交 Issue、功能建议与 Pull Request！如果 MarkLite 对你有帮助，欢迎点亮右上角的 **Star** 支持开源维护。请参阅 [CONTRIBUTING.md](./CONTRIBUTING.md) 了解架构约束与代码规范。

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
MarkLite is a 100% local-first offline Markdown editor. It does not collect, upload, or transmit telemetry, analytics, or user document content to any external server. Network access occurs only when the user initiates (or enables) update checks, optional GitHub/WebDAV sync, or on-demand PDF runtime caching.

### Verifying Authenticity
You can verify downloaded installers against the `SHA256SUMS.txt` manifest attached to each release, or inspect Windows Authenticode signatures once signed:

```powershell
Get-FileHash .\MarkLite_0.7.0_x64-setup.exe -Algorithm SHA256
Get-AuthenticodeSignature .\MarkLite_0.7.0_x64-setup.exe | Format-List Status, SignerCertificate
```

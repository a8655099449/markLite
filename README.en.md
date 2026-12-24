<p align="center">
  <img src="./src-tauri/icons/128x128.png" width="92" height="92" alt="MarkLite Logo" />
</p>

<h1 align="center">MarkLite</h1>

<p align="center">
  <strong>Open-Source, Local-First WYSIWYG Markdown Editor & Ultra-Light All-in-One Workspace</strong>
</p>

<p align="center">
  Built with <strong>Tauri v2 (Rust)</strong> · Windows installer <strong>~2 MB</strong> · macOS <strong>~3 MB</strong> · <strong>100% Offline</strong> · <strong>MIT Licensed</strong>
</p>

<p align="center">
  <a href="./README.md">简体中文</a> &nbsp;|&nbsp; English &nbsp;|&nbsp;
  <a href="https://a8655099449.github.io/markLite/">🌐 Website & Download</a> &nbsp;|&nbsp;
  <a href="https://a8655099449.github.io/markLite/app/">⚡ Try Online (Web Demo)</a> &nbsp;|&nbsp;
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

> **Leave a clean sheet of paper and give your full focus back to writing.**
>
> **MarkLite** is a free, open-source alternative to Typora built on **Tauri v2 + Rust**. In a tiny **~2 MB** installer, it delivers borderless **true WYSIWYG Markdown editing**, **104 curated visual themes**, an **instant multi-format file viewer** (`.docx`, `.xlsx`, `.pdf`, `.epub`, `.dxf` CAD, `.har`, `.apk`/`.ipa`, images), plus built-in **Todo Kanban**, **Personal Diary**, **Global Quick Launcher**, and **Clipboard History**.
>
> No accounts. No cloud lock-in. No telemetry. Instant startup.

<p align="center">
  <img src="./docs/screenshots/hero-wysiwyg.png" width="900" alt="MarkLite Split View & Live Preview" />
</p>

<details>
<summary>Click to view Borderless Direct Preview (True WYSIWYG) Mode</summary>
<p align="center">
  <img src="./docs/screenshots/feature-direct-preview.png" width="900" alt="MarkLite Borderless Direct Preview (WYSIWYG) Mode" />
</p>
</details>

---

## Why MarkLite?

| Aspect | Typical Electron Editors | MarkLite (Tauri v2 + Rust) |
| :--- | :--- | :--- |
| **Installer Size** | 80 MB – 200+ MB | **Windows ~2 MB / macOS ~3 MB** |
| **Editing Experience** | Split-only or paid proprietary | **Free MIT · Borderless True WYSIWYG + Source + Split** |
| **Performance** | Slow cold start, high RAM | **System tray instant wake · Built-in memory monitor** |
| **File Formats** | Markdown / plain text only | **Opens `.md`, `.docx`, `.xlsx`, `.pdf`, `.epub`, `.dxf`, `.har`, `.apk/.ipa`, and images** |
| **Privacy & Sync** | Closed-source or forced cloud | **100% local-first, zero telemetry · Optional GitHub / Git / WebDAV sync** |

---

## Key Features

### 1. True Borderless WYSIWYG Markdown Editing
- **Three Seamless Modes**: **Direct Preview (Inline WYSIWYG)** (`Ctrl/Cmd + 1`), **Source Code** (`Ctrl/Cmd + 2`), and **Split View** (`Ctrl/Cmd + 3`).
- **Write Directly in Rendered Prose**: Edit headings, paragraphs, lists, tasks, code blocks, math, and table cells in place—complete with a floating selection toolbar, live Markdown syntax triggers, and `/` slash commands.
- **Zero-Dependency Diagrams, Math & Tables**: Built-in **Mermaid diagram engine** (with `subgraph`, pan/zoom, and fullscreen viewer), **offline LaTeX math**, and **smart resizable Markdown tables** with `Tab/Enter` cell navigation.
- **Power Writer Tools**: Multi-cursor editing (`Alt + Click` / `Ctrl+D`), one-click formatting & CJK-aware table alignment (`Shift + Alt + F`), local snapshot history with **LCS line-level diff**, **`[[WikiLink]]` backlinks**, Zen Mode (`Alt + Z`), and outline panel.
- **Clean Local Image Handling**: Paste screenshots (`Ctrl/Cmd + V`) or drag images directly; stored locally via `asset://` without bloating Markdown with Base64, with optional PicGo / custom image host integration.

### 2. Instant All-in-One Local File Viewer
- **Office & E-Books**: Lightweight **Word (`.docx`) read/write editor**, **Spreadsheet (`.xlsx`/`.csv`/`.tsv`) viewer & editor** with automatic encoding detection, on-demand cached **PDF reader**, and **EPUB reader**.
- **Built for Engineers**:
  - **2D CAD Viewer (`.dxf`)**: High-DPI `<canvas>` vector renderer supporting layers, 4 blueprint/theme backgrounds, snap distance measurement, and PNG export.
  - **Dev & Mobile Diagnostics**: **`.har` HTTP archive inspector**, automatic **cURL card rendering**, streaming **`.apk` / `.ipa` package inspector**, and structured syntax highlighting for `.json`, `.yaml`, `.toml`, `.ini`, and `.log`.
- **Standalone Fast Image Viewer & Editor**: Double-click any image to launch a lightweight warm viewer window with Rust `oxipng` lossless compression, WebP conversion, crop/rotate/flip, and watermark removal. Supports **Windows Explorer Preview Pane** integration.

### 3. Built-in Personal Productivity Suite
- **Todo Workspace (`.todo`)**: Collapsible outline splits, drag-and-drop task trees, and a clean two-column Kanban board saved as portable local files.
- **Personal Diary (`.diary`)**: Interactive monthly calendar, timeline sidebar, streak stats, weather/mood/location/`#tags`, inline images, and one-click Markdown export.
- **Global Quick Launcher & Clipboard History**: Customizable system-wide hotkeys to search apps, full-disk file indexing, full-text search, and system clipboard/image history.
- **104 Visual Themes & Adaptive Icons**: From minimalist paper & dark modes to pixel art, retro terminal, blueprint, and editorial palettes—all WCAG AA contrast checked, paired with adaptive SVG icons.
- **Flexible Sync & Backup**: Optional **GitHub / Git sync**, **WebDAV cloud backup**, and `.zip` knowledge bundle export/import.

> Full release history is available in [CHANGELOG.en.md](./CHANGELOG.en.md).

---

## Download & Installation

> **Try before downloading**: Visit the **[MarkLite Website](https://a8655099449.github.io/markLite/)** for automatic OS detection and direct downloads, or open the **[Online Web Demo](https://a8655099449.github.io/markLite/app/)** right in your browser.

### Windows
Download from [GitHub Releases](https://github.com/a8655099449/markLite/releases/latest) or the [Website](https://a8655099449.github.io/markLite/#download):
- `MarkLite_*_x64-setup.exe` — Lightweight NSIS installer (**~2 MB**, seamless in-place upgrade, recommended)
- `MarkLite_*_x64_portable.exe` — Standalone portable executable (zero installation)
- `MarkLite_*_x64_zh-CN.msi` — Standard MSI package

### macOS (Apple Silicon)
Because this free open-source project does not carry a paid Apple Developer notarization certificate ($99/yr), macOS Gatekeeper may warn on browser-downloaded `.dmg` files.

- **Option 1 · One-line Terminal installer (Recommended, bypasses quarantine cleanly)**:
  ```bash
  curl -fsSL https://raw.githubusercontent.com/a8655099449/markLite/main/scripts/install-mac.sh | bash
  ```
- **Option 2 · Manual `.dmg` install**:
  1. Download `MarkLite_*_aarch64_lite.dmg` (**~3.1 MB**) and drag **MarkLite** into `Applications`.
  2. If Gatekeeper says "damaged" or "cannot be verified", click **Open Anyway** in *System Settings → Privacy & Security*, or run:
     ```bash
     xattr -cr /Applications/MarkLite.app
     ```

---

## Development & Building

Requirements: **Node.js 20+** (and [Rust](https://rustup.rs) for building native Tauri v2 desktop installers).

```bash
# Install dependencies
npm install

# Start local dev server (http://localhost:3000)
npm run dev

# Type check & unit tests
npm run lint
npx tsx --test src/utils/markdown.test.ts src/utils/updater.test.ts

# Build Lite desktop package (Tauri v2)
npm run pack:lite -- --repo=a8655099449/markLite
```

---

## Contributing

Issues, feature ideas, and Pull Requests are welcome! Please read [CONTRIBUTING.md](./CONTRIBUTING.md) before submitting PRs. If you find MarkLite useful, consider giving it a **Star** on GitHub.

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
Verify downloaded installers against `SHA256SUMS.txt` on each release, or inspect Windows Authenticode signatures:

```powershell
Get-FileHash .\MarkLite_0.7.0_x64-setup.exe -Algorithm SHA256
Get-AuthenticodeSignature .\MarkLite_0.7.0_x64-setup.exe | Format-List Status, SignerCertificate
```

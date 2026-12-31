# Changelog

Key feature iterations, performance optimizations, and bug fixes across MarkLite Desktop and Web releases.

## v0.8.9 (2026-12-31)

### Added & Improved
- perf(image-viewer,svgz): [L2] 优化超大 .svgz 流式解压、内嵌超大图降采样与画布展开预览 (53217b6)

## v0.8.8 (2026-12-30)

### Added & Improved
- feat(editor,viewer): [L2] 支持多页签滚动记忆、关闭页签保留文件置顶及 .svgz 查看 (a056511)

## v0.8.7 (2026-12-30)

### Added & Improved
- **Remote Git branch fetch, checkout, and pull in Launch Board (`.launch`)**:
  - Added **Local / Remote** tabs and live search in the branch switcher modal, along with a one-click **Fetch Remotes** action (`git fetch --all --prune`).
  - Clicking an un-checked-out remote branch automatically creates and switches to a tracking local branch (`git checkout --track -b`), or switches directly if a local branch with the same name already exists. Added a safe **Pull Updates** (`git pull --ff-only`) button for the current branch.
- **Fixed missing error stack traces in Launch Board service logs**:
  - Replaced monotonic tail filtering with sequence-aware deduplication and sorting (`mergeLaunchLogs`) so interleaved `stdout` / `stderr` batches never drop delayed error stack lines.
  - Added a brief drain wait for `stdout` / `stderr` reader threads before emitting the process-exit log line, keeping full error traces intact and ordered before exit status.

## v0.8.6 (2026-12-29)

### Added & Improved
- feat(markdown): [L2] 支持 ::: info / tip / warning / danger / details 容器提示块渲染与 WYSIWYG 无损回写 (ea44db9)

## v0.8.5 (2026-12-29)

### Added & Improved
- feat(markdown): [L2] 支持 ::: info / tip / warning / danger / details 容器提示块渲染与 WYSIWYG 无损回写 (ea44db9)
- feat(installer,shell): [L2] NSIS 安装向导新增组件选择页，并支持文件夹右键在 MarkLite 中打开工作区 (b2eed41)

## v0.8.4 (2026-12-29)

### Added & Improved
- feat(launcher,sync): [L2] 超级面板支持 Windows 商店应用搜索与启动，云同步仓库名支持一键打开网页 (8f4cc97)

## v0.8.3 (2026-12-29)

### Added & Improved
- feat(sync,preview): [L2] 升级智能 Git 冲突保护同步、重构云同步极简 UI 并新增 carousel 轮播块预览 (b60d719)

## v0.8.2 (2026-12-28)

### Added & Improved
- feat(daily,launch): [L3] 新增 .daily 工作日报三视图总面板，并为 .launch 启动台新增 Git 分支展示与安全切换 (a624f99)

## v0.8.1 (2026-12-28)

### Added & Improved
- feat(launch): [L3] 增强项目启动台快捷动作、目录自动扫描、依赖场景、多环境切换与超级面板直达 (34748c4)

## v0.8.0 (2026-12-28)

### Added & Improved
- fix(launch): [L2] 修复项目启动台主题变量缺失并重构为网格卡片布局 (c3d528a)

## v0.7.9 (2026-12-28)

### Added & Improved
- feat(launch): [L3] 新增 .launch 项目启动台支持前后端服务可视化启停与实时日志 (40c0f56)

## v0.7.8 (2026-12-28)

### Added & Improved
- **Ultra-Fast Super Panel Summon Pipeline (Instant & Fluid)**:
  - **Rust App Cache & True Silent Pre-Warm**: Added `InstalledAppsCache` with idle background scanning and a strictly hidden warm window (1.8s after boot). Dual guards (`__MARKLITE_PREWARMED__` on the frontend and `win.is_visible()` in `focus_quick_launcher_window`) guarantee the Super Panel **never pops up on startup**, while making the very first `Alt+Space` / `Alt+Shift+V` summon near-instant.
  - **Zero-Jitter Foreground Activation on Windows**: Eliminated redundant `win.center()` repositioning on warm re-shows and added `AttachThreadInput + BringWindowToTop + SetForegroundWindow` for immediate keyboard focus from any foreground app.
  - **Lean Hot Path & Progressive Icon Loading**: Stopped re-fetching full clipboard thumbnail lists, disk index status, and redundant focus IPCs on every warm summon; skipped CSS variable rewrites when the theme hasn't changed; and split OS app icon extraction into a fast 12-tile above-the-fold batch followed by next-frame hydration.
- **Auto-Clear Super Panel Search Input on Close**: Closing or hiding the Super Panel via `Esc`, clicking outside, toggling the hotkey, or activating any app/file/clipboard action now immediately clears the search input and transient results so the next summon opens cleanly with zero stale text flash.

## v0.7.7 (2026-12-28)

### Added & Improved
- **Fixed Super Panel Auto-Launching on App Startup**:
  - Removed automatic hidden pre-warming of the Super Panel window 900ms after app startup so it only launches on demand via global hotkeys (`Alt+Space` / `Alt+Shift+V`) or the tray menu, also reducing startup WebView memory overhead.
  - Added a visibility guard in `focus_quick_launcher_window` so hidden windows can never be unintentionally shown during mount.

## v0.7.6 (2026-12-28)

### Added & Improved
- **Fixed Mermaid Bidirectional Labeled Edges & Architecture Diagram Readability**:
  - Fixed flowchart arrow parsing for bidirectional labeled links (`<-->|label|`, `<-.->|label|`, `<==>|label|`, and `<-- label -->`) that previously swallowed labels into phantom nodes and detached target subgraphs.
  - Switched flat multi-node subgraphs from ultra-wide 6-column strips to a balanced **3-column grid**, raised the minimum readable auto-fit floor, and routed cross-subgraph detour lines through clean inter-layer channels for crisp legibility.
- **Refined `.todo` & Split Pane Visual Hierarchy**:
  - Added subtle grouping between the header view switcher and utility icons, removed the overly loud default blue highlight on the badge toggle, and unified the filter-bar actions (`Collapse`, `New Split`, `Copy`) into clean borderless ghost controls.
  - Softened active Split card borders and streamlined per-split secondary actions (priority, description, copy, archive, close) into compact hover-reveal icon buttons, keeping every feature accessible while drastically reducing visual clutter.
- **Auto-Scroll Active Document Tab into View**:
  - Selecting or opening a document from the sidebar, global search, quick launcher, or shortcuts now smoothly scrolls the top tab bar horizontally so the active tab is always clearly visible.

## v0.7.5 (2026-12-26)

### Added & Improved
- **Typora-Style Image Directory Templates**:
  - Upgraded **Settings → Local Image Save Directory** with an editable template input, one-click presets (`Sibling /images`, `Same-name ./${filename}`, `Typora ./${filename}.assets`), and a live path preview (`aaa.md → ./aaa/image.png`).
  - Supports `${filename}` and `${dirname}` variables plus custom relative paths (e.g. `./assets/${filename}`, `../images/${filename}`) across image paste, first-time draft materialization, and cross-directory relative Markdown links, while keeping fixed absolute paths and unsaved drafts fully compatible.
- **Full Official Mermaid Diagram Coverage (23 Diagram Types, Zero External Dependencies)**:
  - Added native SVG parsers and renderers for all 12 remaining official Mermaid diagram families: `quadrantChart`, `xychart-beta`, `sankey-beta`, `requirementDiagram`, `C4Context` / `C4Container` / `C4Component` / `C4Dynamic` / `C4Deployment`, `block-beta`, `kanban`, `architecture-beta`, `packet-beta`, `radar-beta`, `treemap-beta`, and `zenuml`.
  - Automatically adapts to all light/dark themes while adding only **+11.6 KB** to the desktop bundle.

## v0.7.4 (2026-12-25)

### Added & Improved
- **Cross-Platform Installer Size Optimization (Back Well Under 2 MB)**:
  - **Re-encoded 14 Per-File-Type System Icons**: Added a pure-Node high-fidelity 8-bit indexed RGBA PNG encoder (Median-Cut + Lloyd k-means refinement + adaptive scanline filtering, preserving full 8-bit alpha antialiasing) and upgraded all 16/32/48/256px Windows `.ico` frames to native PNG. Total `.ico` payload shrank from 315.7 KB to 62.8 KB (−80.1%) and macOS `.icns` from 378.1 KB to 131.0 KB (−65.4%).
  - **Lossless-Looking Installer Artwork Compression**: Optimized macOS 1x/2x DMG background images while preserving 72/144 DPI `pHYs` Retina metadata (492.4 KB → 49.1 KB, −90.0%) and converted Windows NSIS sidebar/header bitmaps to 8-bit indexed BMP (176.1 KB → 60.8 KB).
  - **Desktop Bundle Consolidation & NSIS Solid LZMA Tuning**: Consolidated main-editor and secondary viewer chunks into shared Brotli dictionaries on desktop builds while keeping standalone Image Viewer & Quick Launcher windows isolated (−30.1 KB Brotli across all platforms), and configured NSIS `/SOLID lzma` with a 32 MB dictionary for smaller Windows installers.

## v0.7.3 (2026-12-25)

### Added & Improved
- **Single-File Embedded Markdown Comments**: Stores inline anchors (`selected text`) and thread metadata (``) using standard HTML comments inside the `.md` file itself — completely hidden in GitHub, Typora, and VS Code, and cleanly excluded from word stats, HTML/WeChat exports, and printing.
- **Full Inline Review Workflow**: Select any prose text in Preview or Split Preview and click **Comment** in the floating bubble to create a highlight anchor and thread. Manage threads in the right-side **Comments** panel with status filters (All / Open / Resolved), click-to-jump highlight navigation, threaded replies, resolve/reopen, delete with anchor cleanup, one-click Markdown review checklist export, and an unread badge in the top bar.
- **Mermaid Flowchart Compound Subgraph & Orthogonal Elbow Layout Overhaul**: Upgraded `subgraph` containers into atomic compound layout units with tinted header bars, true hierarchical layering, and subgraph-targeted edge preservation. Replaced crossing Bezier arcs with rounded orthogonal elbow routing, distributed ports, sibling-obstacle avoidance, collision-free label pills, widow-free CJK line wrapping, and full-width auto-fit scaling for wide multi-layer architecture diagrams.

## v0.7.2 (2026-12-25)

### Added & Improved
- **Expanded Zero-Dependency Mermaid Diagram Engine**: Added native offline SVG rendering for **Class Diagrams (`classDiagram`)**, **Pie Charts (`pie`)**, **Gantt Charts (`gantt`)**, **User Journey Diagrams (`journey`)**, **Entity Relationship Diagrams (`erDiagram`)**, **Mindmaps (`mindmap`)**, **Timelines (`timeline`)**, and **Git Graphs (`gitGraph`)** alongside flowcharts, sequence diagrams, and state diagrams—complete with zoom, drag-to-pan, and fullscreen preview while keeping the ultra-light footprint.
- **Fixed Nested Blockquotes Rendering & WYSIWYG Round-Trip Editing**: Enabled recursive parsing of two-level and multi-level nested blockquotes (`> >`, `>>`) as well as nested headings, lists, code blocks, and callouts inside quotes; updated the WYSIWYG codec, Direct Preview, HTML/WeChat exports, and nested blockquote visual hierarchy for lossless inline editing.

## v0.7.1 (2026-12-25)

### Added & Improved
- **True Frameless WYSIWYG Direct Editing in Markdown Preview Mode**: Eliminated raw-Markdown `<textarea>` popups and bordered input boxes in Direct Preview. Clicking anywhere on headings, paragraphs, bullet/numbered/task lists, blockquotes, code blocks, math formulas, or table cells places a native text caret directly inside the rendered typography while keeping inline `code`, **bold**, *italic*, ==highlight==, and links live as formatted elements; supports multi-paragraph selection, a floating selection formatting toolbar, live Markdown input rules (`# `, `- [ ] `, `` `code` ``, `**bold**`), `/` slash commands, and rich HTML/image/cURL paste.
- **Overhauled Mermaid Diagram Layout & Reading Experience**: Rebuilt the flowchart, sequence, and state diagram parser and layout engine with clean quote stripping, `<br/>` multi-line node wrapping, `subgraph` container frames, diverse node shapes, collision-free variable-size positioning, and smooth cubic Bezier connectors; added a readable minimum zoom floor, pointer drag-to-pan, inline zoom controls (`- / % / +`), and a **Fullscreen Diagram Inspector** with scroll-wheel zoom.
- **Smart Markdown Table Column Sizing & Zero-Jump In-Cell WYSIWYG Editing**: Eliminated mid-word character wrapping on technical identifiers, field types, and inline code tokens (such as `` `projectId` ``, `` `faceRecognition` ``, and `` `Long / String` ``); clicking any table header or cell edits directly in place with zero vertical layout jump and zero `<textarea>` swapping, complete with `Tab / Shift+Tab` navigation, `Enter` / `Shift+Enter` handling, draggable column dividers, and an out-of-flow floating table toolbar.
- **Decoupled Cross-Platform Releases & Platform-Aware Auto-Updater**: Separated Windows and macOS release publishing with automatic same-tag asset/checksum merging and per-platform mirror metadata (`platforms.{windows,macos}`), preventing runner queue timeouts on one OS from blocking the other; hardened the desktop updater, website download cards, and macOS one-line installer to strictly match the latest available package for each OS.

## v0.7.0 (2026-12-23)

### Added & Improved
- feat(sync): add GitHub synchronization and Git integration features (3a5693d)
- feat(clipboard): add global clipboard hotkey and auto-paste support (4f82afb)

## v0.6.9 (2026-12-23)

### Added & Improved
- fix(quick-launcher): improve window focus and foreground activation behavior (2d9ad1d)

## v0.6.8 (2026-12-23)

### Added & Improved
- feat(desktop): add file type icon support and update document types (cb5bdc9)

## v0.6.7 (2026-12-23)

### Added & Improved
- **Todo Checklist (`.todo`) Outline Split Upgrades**:
  - **Single-Column Vertical Split Stack**: Multiple splits in Outline view now stack cleanly in a single vertical column instead of a 2-column grid, improving readability and editing flow for long checklists.
  - **Collapsible Splits & Bulk Collapse/Expand**: Every split header now supports individual collapse/expand (persisted inside the `.todo` file), paired with a top-bar "Collapse Splits / Expand Splits" toggle.
  - **Cross-Split Task Dragging & Split Reordering**: In Outline view, drag any task row (along with its nested subtask tree) across splits—including dropping onto empty or collapsed splits—and drag split header handles to reorder splits vertically.
- **Streamlined Two-State Task Workflow**:
  - Simplified task statuses strictly to **To Do (`todo`)** and **Done (`done`)**, upgrading Board view to a clean two-column Kanban board while automatically normalizing legacy `doing` items to `To Do`.
- **New Personal Diary / Journal File Type (`.diary`)**:
  - Added end-to-end `.diary` file creation, editing, saving, sidebar filtering, side-by-side split view, cross-document search indexing, and native desktop file dialogs.
  - Features an interactive Monday-first month calendar (click any date to jump to or create an entry), chronological entry list, streak & word-count statistics, weather / mood / location / `#tag` metadata, Write & Read modes, inline pasted/dragged image attachments with lightbox preview, and single-entry or full-journal Markdown export.

## v0.6.5 (2026-12-22)

### Added & Improved
- Added an in-app **Memory Monitor** and one-click idle cache cleanup panel in Settings (`f5a244c`).

## v0.6.4 (2026-12-22)

### Added & Improved
- Switched macOS CI runner for reliable Apple Silicon `arm64` cross-compilation (`7724337`).
- Fixed external link opening and update checks; migrated Todo Board images to local directory storage with Kanban card drag-and-drop, word wrapping, and one-click Markdown export (`bf946a6`).

## v0.6.3 (2026-12-22)

### Added & Improved
- Added system-wide image clipboard history capture and fixed sidebar folder row click hit-targets (`f896d66`).

## v0.6.2 (2026-12-22)

### Added & Improved
- Added interactive cURL cards pasted inside Markdown and built-in `.har` network archive viewer; refined Super Launcher recent apps, shortcut-arrow-free app icons, hotkey recorder, and tray Settings entry (`a4c7ed7`).

## v0.6.1 (2026-12-22)

### Added & Improved
- Upgraded Super Launcher with default tiled app grid search (Pinyin initials, frequency pinning, native OS icons) and silent launch-at-login option (`d613bf7`).

## v0.6.0 (2026-12-22)

### Added & Improved
- Implemented on-demand streaming ZIP parsing for multi-GB APK/IPA packages, customizable OS-wide global hotkeys, and native external file drag-and-drop opening (`2542eff`).

## v0.5.9 (2026-12-22)

### Added & Improved
- Optimized GitHub Actions cross-compilation workflow and introduced Super Launcher (`Alt+Space`), developer toolbox utilities, port/process manager, clipboard history, and bilingual `zh-CN` / `en-US` UI support (`f934f2a`, `bb1d8e6`).

## v0.5.8 (2026-12-21)

### Added & Improved
- Cleaned up unused view-mode controls from the DXF viewer toolbar (`86df00f`).

## v0.5.7 (2026-12-21)

### Added & Improved
- **Lightweight 2D DXF CAD Viewer (`.dxf`)**: Zero-heavy-dependency vector `<canvas>` CAD engine supporting ASCII/Binary DXF, UTF-8/GB18030 Chinese layers, `LINE`/`LWPOLYLINE` (bulge arcs)/`CIRCLE`/`ARC`/`ELLIPSE`/`SPLINE`/`SOLID`/`TEXT`/`MTEXT`/`INSERT`/`DIMENSION`, layer toggles, 4 CAD background presets, endpoint/center/midpoint snap measurement, PNG export, and Markdown summary extraction.
- **Sidebar Folder State & Collapsible Type Filter**: Persisted exact expanded folder paths across restarts, upgraded multi-select file type filter with live counts and file icons, and added per-project allowed file-type settings.

## v0.5.6 (2026-12-21)

### Added & Improved
- Added configurable Markdown image path styles and smoother editor-preview scroll sync (`1a5ed56`).
- Added full-disk file indexing and workspace content search (`5a6f16a`).
- Added Kanban/List Todo Board (`.todo`) file format support (`4d249ea`).

## v0.5.5 (2026-12-20)

### Added & Improved
- Added local mobile app package inspector for `.apk` and `.ipa` archives (`1fa8285`).

## v0.5.4 (2026-12-20)

### Added & Improved
- Upgraded theme-adaptive icon engine and file-type icons with multi-color linear SVG rendering (`2921e8f`).

## v0.5.3 (2026-12-20)

### Added & Improved
- Standardized UI icons onto crisp, understated linear SVGs (`3491611`).

## v0.5.2 (2026-12-20)

### Added & Improved
- **Self-Hosted High-Speed Release Mirror**: Prioritized `https://releases.kkjss.top/marklite/latest.json` for zero-rate-limit update checks with seamless fallback to GitHub Releases API, keeping the latest 5 versions automatically synced via CI.

## v0.5.1 (2026-12-20)

### Added & Improved
- Enhanced Markdown image paste/storage handling and editor context menu actions (`3581853`).

## v0.5.0 (2026-12-20)

### Added & Improved
- Added Windows File Explorer Preview Pane handler registration support (`70a2958`).

## v0.4.9 (2026-12-19)

### Added & Improved
- Fixed startup crash introduced in `v0.4.8` by restoring dynamic main-window creation, system tray lifecycle handlers, and warm standalone image viewer reuse while preserving all `v0.4.7`–`v0.4.8` features.

## v0.4.8 (2026-12-19)

### Added & Improved
- Added rich editor context menu and expanded workspace directory scan limits (`90fba75`).

## v0.4.7 (2026-12-19)

### Added & Improved
- **System Tray Residency & Instant Wake**: Added Tauri system tray integration, close-to-tray preference, and reusable hidden warm window (`img-viewer-1`) for instant image previews.
- **Cold-Start Acceleration & 8 Curated System Fonts**: Removed render-blocking external Google Fonts requests, added pre-paint theme background injection to eliminate white flashes, enabled `asset://` image streaming, and added 8 cross-platform system typography presets.

## v0.4.6 (2026-12-19)

### Added & Improved
- **Standalone Lightweight Image Viewer Window**: Opening images from OS file associations launches a dedicated lightweight `StandaloneImageViewer` window without initializing the full editor, plus 24-hour cooldown throttling for automatic update checks.

## v0.4.5 (2026-12-19)

### Added & Improved
- **Stability, Streaming File Reads & Split-View WikiLinks**: Added isolated React `ErrorBoundary` recovery, 2 MB streaming caps for huge `.log`/text files, 8-level workspace scanning, zero-dependency LCS line diffing for history snapshots, resizable side-by-side split pane (`SecondarySplitPane`), and cross-format `[[File#Anchor]]` deep links.

## v0.4.4 (2026-12-19)

### Added & Improved
- **Zero-Dependency Markdown Formatter (`Shift + Alt + F`)**: Added CJK double-width-aware GFM table alignment, list normalization, optional CJK-Latin Pangu spacing, and automatic pre-format history snapshots while protecting code fences, math blocks, frontmatter, and URLs.

## v0.4.3 (2026-12-18)

### Added & Improved
- Enhanced multi-format document viewers with integrated in-document search (`c711472`).

## v0.4.2 (2026-12-18)

### Added & Improved
- **104 Visual Styles & Searchable Theme Gallery**: Expanded WCAG AA-verified themes to 104 styles across 8 design families with live search, light/dark filtering, and 14-archetype adaptive SVG icons and Markdown typography.

## v0.4.1 (2026-12-18)

### Added & Improved
- Introduced zero-dependency theme-adaptive SVG icon system, archetype-tailored Markdown blocks, and automated dual-platform GitHub Actions release & base-10 version progression pipeline.

## v0.4.0 (2026-12-18)

### Added & Improved
- Added multi-sheet `.xlsx`/`.csv`/`.tsv` spreadsheet editor (with GB18030/GBK/UTF-16/UTF-8 auto-detection), built-in `.epub` e-book reader, structured `.json`/`.yaml`/`.toml`/`.ini`/`.log` highlighting, `[[WikiLink]]` backlinks, `.zip` archive import/export, and Git/WebDAV backup.

## v0.3.1 (2026-12-18)

### Size Optimization & On-Demand Runtime
- Extracted the 4.4 MB PDF engine (`pdfjs-dist`, CMap, WASM) into an on-demand `MarkLite_pdf_runtime.zip` bundle cached locally after first `.pdf` open, shrinking core frontend assets to 743 KB (211 KB gzipped).

## v0.3.0 (2026-12-18)

### Added & Improved
- Added built-in Image Studio (`oxipng`/JPEG lossless compression, WebP conversion, crop/rotate/flip, watermark & blemish removal), Command Palette (`Ctrl/Cmd+Shift+P`), Outline panel, Zen mode, local history snapshots, WeChat HTML copy, PicGo image hosting, and workspace full-text search.

## v0.2.5 ~ v0.2.6 (2026-12-18)

### Added & Improved
- Added lightweight two-way Word (`.docx`) editor, built-in read-only `.pdf` viewer, color-coded file icons, Retina `@2x` macOS DMG background, and fixed `rename_local_file` binary payload fields.

## v0.2.0 ~ v0.2.4 (2026-12-18)

### Added & Improved
- Added multi-cursor editing, `/` slash insert menu, integrated Find & Replace (`Ctrl/Cmd+F/H`), persistent workspace folder trees, offline LaTeX math & zero-dependency SVG Mermaid diagrams, GFM Callouts, resizable sidebar, and one-line macOS `install-mac.sh` installer.

## v0.1.1 ~ v0.1.10 (2026-12-18)

### Initial Releases
- Built `< 2MB` Tauri v2 Lite native desktop architecture for Windows (NSIS, MSI, Portable) and macOS (`.dmg`), multi-tab local `.md` editing with automatic `/images` asset storage, custom frameless titlebar, OS file associations, and SHA-256 verified in-app updater.

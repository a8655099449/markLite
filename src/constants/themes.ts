import type { MarkdownDocument, ThemeConfig } from '../types/editor';

export const MINIMALIST_THEMES: ThemeConfig[] = [
  {
    id: 'pure',
    name: '素白',
    subtitle: '纯净白纸 · 无衬线',
    isDark: false,
    defaultFont: 'sans',
  },
  {
    id: 'paper',
    name: '宣纸',
    subtitle: '温润书卷 · 衬线体',
    isDark: false,
    defaultFont: 'serif',
  },
  {
    id: 'mist',
    name: '雾灰',
    subtitle: '柔和天光 · 低对比',
    isDark: false,
    defaultFont: 'sans',
  },
  {
    id: 'obsidian',
    name: '曜石',
    subtitle: '极简碳黑 · 暗夜专注',
    isDark: true,
    defaultFont: 'sans',
  },
  {
    id: 'pine',
    name: '松烟',
    subtitle: '静谧松墨 · 夜间长文',
    isDark: true,
    defaultFont: 'serif',
  },
];

export const INITIAL_DOCUMENTS: MarkdownDocument[] = [
  {
    id: 'doc-welcome',
    title: '极简写作',
    updatedAt: 1765958400000,
    content: `# 极简写作

留下一张干净的纸，把注意力完全交还给文字。

## 三种模式

- **直接预览**：纯粹阅读排版，点击任意段落即可原地修改
- **源代码**：干净的等宽源码画布，支持列表自动续行
- **双屏**：左侧写 Markdown，右侧实时同步预览

## 待办示例

- [x] 零冗余工具栏，只保留最核心的写作体验
- [x] 五款极简主题（素白 · 宣纸 · 雾灰 · 曜石 · 松烟）一键切换
- [ ] 封装为 2MB 以内的原生桌面客户端

> 少即是多。当界面退隐，思考才会浮现。
`,
  },
  {
    id: 'doc-tauri-arch',
    title: '2MB 轻量客户端方案',
    updatedAt: 1765954800000,
    content: `# 2MB 轻量客户端打包方案

依托系统原生 WebView 与零重型依赖的自研解析器，最终安装包体积可稳定控制在 **1.3 MB ~ 1.8 MB**。

| 模块 | 选型 | 体积预估 |
| :--- | :--- | :---: |
| 原生宿主 | Tauri v2 (Rust) | ~1.1 MB |
| 视图与主题 | 极简前端壳 + CSS 变量 | ~48 KB |
| 解析引擎 | 自研 \`markdown.ts\` | ~4.2 KB |

\`\`\`toml
[profile.release]
opt-level = "z"
lto = true
codegen-units = 1
strip = true
\`\`\`
`,
  },
];

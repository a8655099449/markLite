export type EditorMode = 'preview' | 'source' | 'split';

export type DocKind = 'markdown' | 'docx' | 'pdf' | 'image' | 'sheet' | 'epub' | 'app' | 'todo' | 'diary' | 'daily' | 'launch' | 'dxf' | 'har';

export type TextFileEncoding =
  | 'UTF-8'
  | 'UTF-8 BOM'
  | 'GB18030'
  | 'UTF-16LE'
  | 'UTF-16BE';

export type ThemeCategory =
  | 'core'
  | 'pixel'
  | 'playful'
  | 'scifi'
  | 'retro'
  | 'paperart'
  | 'oriental'
  | 'nature'
  | 'avant';

export type ThemeArchetype =
  | 'minimal'
  | 'pixel'
  | 'cartoon'
  | 'toy'
  | 'clay'
  | 'candy'
  | 'cyber'
  | 'synthwave'
  | 'win98'
  | 'terminal'
  | 'notebook'
  | 'blueprint'
  | 'editorial'
  | 'glass';

export type CoreThemeId = 'pure' | 'paper' | 'mist' | 'obsidian';

export type BuiltinExtendedThemeId =
  | 'pixel'
  | 'cartoon'
  | 'toy'
  | 'clay'
  | 'candy'
  | 'cyberpunk'
  | 'synthwave'
  | 'mecha'
  | 'matrix'
  | 'hologram'
  | 'win98'
  | 'gameboy'
  | 'crt'
  | 'brutalist'
  | 'typewriter'
  | 'notebook'
  | 'blueprint'
  | 'manga'
  | 'newspaper'
  | 'scroll';

export type ExtendedThemeId = BuiltinExtendedThemeId | (string & {});

export type ThemeId = CoreThemeId | ExtendedThemeId;

export type ProseFontMode =
  | 'auto'
  | 'sans'
  | 'hei'
  | 'serif'
  | 'kai'
  | 'fangsong'
  | 'georgia'
  | 'mono';

export type CanvasWidthMode = 'narrow' | 'standard' | 'wide';

export type EngineChannel = 'lite' | 'compat';

export type SaveMode = 'auto' | 'blur' | 'manual';

export type DiskSearchScope = 'all-drives' | 'user-home' | 'custom';

export type ImagePathStyle = 'absolute' | 'relative';

export type AppLanguage = 'zh-CN' | 'en-US';

export interface EditorSettings {
  language?: AppLanguage;
  proseFont: ProseFontMode;
  canvasWidth: CanvasWidthMode;
  showWordCount: boolean;
  typewriterScroll?: boolean;
  showLineNumbers?: boolean;
  enableRichDiagrams?: boolean;
  focusMode?: boolean;
  outlineOpen?: boolean;
  formatAlignTables?: boolean;
  formatPanguSpacing?: boolean;
  saveMode?: SaveMode;
  defaultDocDir?: string;
  preferredEngine: EngineChannel;
  githubRepo: string;
  autoCheckUpdates: boolean;
  closeToTray?: boolean;
  quickLauncherHotkey?: string;
  quickLauncherHotkeyEnabled?: boolean;
  clipboardHotkey?: string;
  clipboardHotkeyEnabled?: boolean;
  clipboardAutoPaste?: boolean;
  customImageDir: string;
  imagePathStyle?: ImagePathStyle;
  imageHostEnabled?: boolean;
  imageHostMode?: 'picgo' | 'custom';
  imageHostEndpoint?: string;
  imageHostToken?: string;
  imageHostFieldName?: string;
  imageHostResponsePath?: string;
  webdavEndpoint?: string;
  webdavUsername?: string;
  webdavPassword?: string;
  webdavRemoteDir?: string;
  diskSearchEnabled?: boolean;
  diskSearchScope?: DiskSearchScope;
  diskSearchCustomDirs?: string[];
  diskSearchIncludeAllFiles?: boolean;
}

export interface RecentFileEntry {
  title: string;
  filePath: string;
  openedAt: number;
}

export interface PinnedFileEntry {
  title: string;
  filePath: string;
  docKind?: DocKind;
  pinnedAt: number;
}

export interface ThemePalette {
  canvas: string;
  surface: string;
  subtle: string;
  hover: string;
  ink: string;
  inkSecondary: string;
  inkMuted: string;
  hairline: string;
  strong: string;
  accent: string;
  accentFg: string;
  codeBg: string;
  codeBorder: string;
  kw: string;
  prop: string;
  str: string;
  num: string;
}

export interface ThemeStyleSpec {
  archetype: ThemeArchetype;
  styleBadge: string;
  radiusScale: 'none' | 'crisp' | 'standard' | 'bubbly' | 'pill';
  chamfer?: boolean;
  borderWidth: string;
  borderStyle?: 'solid' | 'dashed' | 'dotted' | 'double';
  controlShadow: string;
  cardShadow: string;
  canvasPattern?: string;
  canvasPatternSize?: string;
}

export interface ThemeConfig {
  id: ThemeId;
  name: string;
  subtitle: string;
  category: ThemeCategory;
  isDark: boolean;
  defaultFont: 'sans' | 'serif' | 'mono';
  palette: ThemePalette;
  style: ThemeStyleSpec;
}

export interface MarkdownDocument {
  id: string;
  title: string;
  docKind?: DocKind;
  content: string;
  updatedAt: number;
  filePath?: string;
  isDirty?: boolean;
  isPinned?: boolean;
  readOnly?: boolean;
  encoding?: TextFileEncoding;
  truncatedBytes?: number;
}

export interface HeadingItem {
  id: string;
  level: number;
  text: string;
  line: number;
}

export type InlineToken =
  | { type: 'text'; value: string }
  | { type: 'bold'; children: InlineToken[] }
  | { type: 'italic'; children: InlineToken[] }
  | { type: 'strike'; children: InlineToken[] }
  | { type: 'highlight'; children: InlineToken[] }
  | { type: 'code'; value: string }
  | { type: 'math'; value: string }
  | { type: 'footnoteRef'; id: string }
  | { type: 'commentMark'; id: string; children: InlineToken[] }
  | { type: 'link'; label: InlineToken[]; href: string }
  | { type: 'image'; alt: string; src: string };

export interface CodeToken {
  type:
    | 'plain'
    | 'keyword'
    | 'string'
    | 'comment'
    | 'number'
    | 'property'
    | 'punctuation';
  value: string;
}

export interface ListItemNode {
  lineIndex: number;
  indent: number;
  ordered: boolean;
  orderNumber?: number;
  isTask: boolean;
  checked?: boolean;
  tokens: InlineToken[];
}

export type TableAlign = 'left' | 'center' | 'right';

export type CalloutVariant = 'note' | 'tip' | 'important' | 'warning' | 'caution';

export interface FrontmatterEntry {
  key: string;
  value: string;
}

export type ParsedBlock =
  | {
      id: string;
      type: 'frontmatter';
      entries: FrontmatterEntry[];
      raw: string;
      startLine: number;
      endLine: number;
    }
  | {
      id: string;
      type: 'heading';
      level: 1 | 2 | 3 | 4 | 5 | 6;
      headingId: string;
      text: string;
      tokens: InlineToken[];
      raw: string;
      startLine: number;
      endLine: number;
    }
  | {
      id: string;
      type: 'code';
      language: string;
      code: string;
      codeTokens: CodeToken[];
      raw: string;
      startLine: number;
      endLine: number;
    }
  | {
      id: string;
      type: 'callout';
      variant: CalloutVariant;
      title: string;
      paragraphs: InlineToken[][];
      syntax?: 'gfm' | 'container';
      containerKind?: string;
      raw: string;
      startLine: number;
      endLine: number;
    }
  | {
      id: string;
      type: 'details';
      summary: string;
      body: string;
      paragraphs: InlineToken[][];
      raw: string;
      startLine: number;
      endLine: number;
    }
  | {
      id: string;
      type: 'math';
      formula: string;
      raw: string;
      startLine: number;
      endLine: number;
    }
  | {
      id: string;
      type: 'footnoteDef';
      footnoteId: string;
      tokens: InlineToken[];
      raw: string;
      startLine: number;
      endLine: number;
    }
  | {
      id: string;
      type: 'blockquote';
      paragraphs: InlineToken[][];
      children?: ParsedBlock[];
      raw: string;
      startLine: number;
      endLine: number;
    }
  | {
      id: string;
      type: 'list';
      ordered: boolean;
      items: ListItemNode[];
      raw: string;
      startLine: number;
      endLine: number;
    }
  | {
      id: string;
      type: 'table';
      headers: InlineToken[][];
      alignments: TableAlign[];
      rows: InlineToken[][][];
      raw: string;
      startLine: number;
      endLine: number;
    }
  | {
      id: string;
      type: 'commentStore';
      raw: string;
      startLine: number;
      endLine: number;
    }
  | {
      id: string;
      type: 'hr';
      raw: string;
      startLine: number;
      endLine: number;
    }
  | {
      id: string;
      type: 'paragraph';
      lines: InlineToken[][];
      raw: string;
      startLine: number;
      endLine: number;
    };

export interface DocumentStats {
  cjkChars: number;
  latinWords: number;
  totalUnits: number;
  charCount: number;
  lineCount: number;
  readingMinutes: number;
  byteSize: number;
  taskTotal: number;
  taskDone: number;
}

export type FormatActionType =
  | 'h1'
  | 'h2'
  | 'h3'
  | 'bold'
  | 'italic'
  | 'strike'
  | 'code'
  | 'codeblock'
  | 'quote'
  | 'ul'
  | 'ol'
  | 'task'
  | 'link'
  | 'table'
  | 'hr'
  | 'image'
  | 'pagebreak';

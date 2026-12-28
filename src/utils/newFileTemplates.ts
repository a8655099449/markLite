import { isEnglishLanguage, type AppLanguage } from '../i18n';
import type { DocKind } from '../types/editor';
import { createBlankDocxHtml } from './docxCodec';
import { createInitialDiaryDocument, serializeDiaryDocument } from './diaryCodec';
import { createEmptyDailyDocument, serializeDailyDocument } from './dailyCodec';
import { createEmptyLaunchConfig, serializeLaunchConfig } from './launchCodec';
import { createBlankWorkbook, serializeWorkbookState } from './sheetCodec';
import { createInitialTodoBoard, serializeTodoBoard } from './todoCodec';

export type CreatableFileTypeId =
  | 'md'
  | 'todo'
  | 'diary'
  | 'daily'
  | 'launch'
  | 'docx'
  | 'xlsx'
  | 'txt'
  | 'json'
  | 'yaml';

export interface CreatableFileTypeOption {
  id: CreatableFileTypeId;
  label: string;
  labelEn: string;
  shortLabel: string;
  shortLabelEn: string;
  chipLabel: string;
  chipLabelEn: string;
  ext: string;
  docKind: DocKind;
  sampleFileName: string;
  defaultStem: string;
  defaultStemEn: string;
  description: string;
  descriptionEn: string;
  isBinaryOnDisk: boolean;
  mimeType: string;
  shortcut?: string;
}

export const CREATABLE_FILE_TYPES: readonly CreatableFileTypeOption[] = [
  {
    id: 'md',
    label: 'Markdown 文稿',
    labelEn: 'Markdown Note',
    shortLabel: 'Markdown',
    shortLabelEn: 'Markdown',
    chipLabel: '文稿',
    chipLabelEn: 'Note',
    ext: '.md',
    docKind: 'markdown',
    sampleFileName: 'untitled.md',
    defaultStem: '新文稿',
    defaultStemEn: 'New Note',
    description: '标准 Markdown 笔记与文档',
    descriptionEn: 'Standard Markdown note & document',
    isBinaryOnDisk: false,
    mimeType: 'text/markdown;charset=utf-8',
    shortcut: 'Ctrl+N',
  },
  {
    id: 'todo',
    label: '待办清单',
    labelEn: 'Todo List',
    shortLabel: '待办清单',
    shortLabelEn: 'Todo',
    chipLabel: '待办',
    chipLabelEn: 'Todo',
    ext: '.todo',
    docKind: 'todo',
    sampleFileName: 'tasks.todo',
    defaultStem: '待办清单',
    defaultStemEn: 'Todo List',
    description: '大纲速记与双栏看板双模式待办，支持折叠分栏与贴图',
    descriptionEn: 'Dual-mode Outline & 2-column Kanban todo with collapsible splits',
    isBinaryOnDisk: false,
    mimeType: 'application/json;charset=utf-8',
  },
  {
    id: 'diary',
    label: '日记本',
    labelEn: 'Diary Journal',
    shortLabel: '日记本',
    shortLabelEn: 'Diary',
    chipLabel: '日记',
    chipLabelEn: 'Diary',
    ext: '.diary',
    docKind: 'diary',
    sampleFileName: 'journal.diary',
    defaultStem: '日记本',
    defaultStemEn: 'Journal',
    description: '按日历与时间轴归档的个人日记本，支持心情天气与附图',
    descriptionEn: 'Personal journal with month calendar, mood, weather & photos',
    isBinaryOnDisk: false,
    mimeType: 'application/json;charset=utf-8',
  },
  {
    id: 'daily',
    label: '工作日报',
    labelEn: 'Daily Worklog',
    shortLabel: '工作日报',
    shortLabelEn: 'Worklog',
    chipLabel: '日报',
    chipLabelEn: 'Daily',
    ext: '.daily',
    docKind: 'daily',
    sampleFileName: '2026-worklog.daily',
    defaultStem: `${new Date().getFullYear()}工作日报`,
    defaultStemEn: `${new Date().getFullYear()} Worklog`,
    description: '支持周/月/列表三视图与月份总面板的工作日报与工时统计',
    descriptionEn: 'Daily worklog with Week/Month/List views, hours & weekly report export',
    isBinaryOnDisk: false,
    mimeType: 'application/json;charset=utf-8',
  },
  {
    id: 'launch',
    label: '项目启动台',
    labelEn: 'Project Launcher',
    shortLabel: '启动台',
    shortLabelEn: 'Launcher',
    chipLabel: '启动',
    chipLabelEn: 'Launch',
    ext: '.launch',
    docKind: 'launch',
    sampleFileName: 'workspace.launch',
    defaultStem: '项目启动台',
    defaultStemEn: 'Project Launcher',
    description: '配置本地前后端服务，可视化一键启停、端口检测与实时日志',
    descriptionEn: 'Visual launcher for local dev services with live logs & port detection',
    isBinaryOnDisk: false,
    mimeType: 'application/json;charset=utf-8',
  },
  {
    id: 'docx',
    label: 'Word 文档',
    labelEn: 'Word Document',
    shortLabel: 'Word',
    shortLabelEn: 'Word',
    chipLabel: 'Word',
    chipLabelEn: 'Word',
    ext: '.docx',
    docKind: 'docx',
    sampleFileName: 'document.docx',
    defaultStem: '新 Word 文档',
    defaultStemEn: 'New Word Doc',
    description: '富文本排版与图文混排',
    descriptionEn: 'Rich text & page layout',
    isBinaryOnDisk: true,
    mimeType:
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  {
    id: 'xlsx',
    label: '数据表格',
    labelEn: 'Spreadsheet',
    shortLabel: '表格',
    shortLabelEn: 'Sheet',
    chipLabel: '表格',
    chipLabelEn: 'Sheet',
    ext: '.xlsx',
    docKind: 'sheet',
    sampleFileName: 'sheet.xlsx',
    defaultStem: '新数据表格',
    defaultStemEn: 'New Spreadsheet',
    description: '多工作表与公式计算',
    descriptionEn: 'Multi-sheet workbook & formulas',
    isBinaryOnDisk: true,
    mimeType:
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
  {
    id: 'txt',
    label: '纯文本',
    labelEn: 'Plain Text',
    shortLabel: '纯文本',
    shortLabelEn: 'Text',
    chipLabel: '纯文本',
    chipLabelEn: 'Text',
    ext: '.txt',
    docKind: 'markdown',
    sampleFileName: 'notes.txt',
    defaultStem: '新文本',
    defaultStemEn: 'New Text',
    description: '无格式轻量记事',
    descriptionEn: 'Unformatted plain text',
    isBinaryOnDisk: false,
    mimeType: 'text/plain;charset=utf-8',
  },
  {
    id: 'json',
    label: 'JSON 配置',
    labelEn: 'JSON Config',
    shortLabel: 'JSON',
    shortLabelEn: 'JSON',
    chipLabel: 'JSON',
    chipLabelEn: 'JSON',
    ext: '.json',
    docKind: 'markdown',
    sampleFileName: 'config.json',
    defaultStem: 'config',
    defaultStemEn: 'config',
    description: '带语法高亮与校验的结构化数据',
    descriptionEn: 'Structured JSON with validation',
    isBinaryOnDisk: false,
    mimeType: 'application/json;charset=utf-8',
  },
  {
    id: 'yaml',
    label: 'YAML 配置',
    labelEn: 'YAML Config',
    shortLabel: 'YAML',
    shortLabelEn: 'YAML',
    chipLabel: 'YAML',
    chipLabelEn: 'YAML',
    ext: '.yaml',
    docKind: 'markdown',
    sampleFileName: 'config.yaml',
    defaultStem: 'config',
    defaultStemEn: 'config',
    description: '简洁的配置清单文件',
    descriptionEn: 'Concise YAML configuration',
    isBinaryOnDisk: false,
    mimeType: 'text/yaml;charset=utf-8',
  },
] as const;

export function getOptionDefaultStem(
  opt: CreatableFileTypeOption,
  lang?: AppLanguage
): string {
  return isEnglishLanguage(lang) ? opt.defaultStemEn : opt.defaultStem;
}

export function localizeCreatableFileType(
  opt: CreatableFileTypeOption,
  lang?: AppLanguage
): {
  label: string;
  shortLabel: string;
  chipLabel: string;
  description: string;
  defaultStem: string;
} {
  if (isEnglishLanguage(lang)) {
    return {
      label: opt.labelEn,
      shortLabel: opt.shortLabelEn,
      chipLabel: opt.chipLabelEn,
      description: opt.descriptionEn,
      defaultStem: opt.defaultStemEn,
    };
  }
  return {
    label: opt.label,
    shortLabel: opt.shortLabel,
    chipLabel: opt.chipLabel,
    description: opt.description,
    defaultStem: opt.defaultStem,
  };
}

const CREATABLE_EXT_MAP: Record<string, CreatableFileTypeId> = {
  '.md': 'md',
  '.markdown': 'md',
  '.todo': 'todo',
  '.diary': 'diary',
  '.daily': 'daily',
  '.launch': 'launch',
  '.docx': 'docx',
  '.xlsx': 'xlsx',
  '.csv': 'xlsx',
  '.tsv': 'xlsx',
  '.txt': 'txt',
  '.json': 'json',
  '.yaml': 'yaml',
  '.yml': 'yaml',
};

const KNOWN_TEXT_OR_DOC_EXT_RE =
  /\.(md|markdown|todo|diary|daily|launch|docx|xlsx|csv|tsv|txt|json|ya?ml|toml|ini|log)$/i;

export function getCreatableFileTypeOption(
  typeId: CreatableFileTypeId
): CreatableFileTypeOption {
  return (
    CREATABLE_FILE_TYPES.find((item) => item.id === typeId) ||
    CREATABLE_FILE_TYPES[0]
  );
}

/**
 * Picks an intelligent default creatable file type for a project folder.
 * Prefers the project's explicit `defaultFileType` when configured, otherwise
 * respects per-project `allowedFileTypes` so newly created files aren't immediately hidden!
 */
export function resolveDefaultCreatableTypeForFolder(
  allowedFileTypes?: readonly string[],
  explicitDefaultType?: CreatableFileTypeId | null
): CreatableFileTypeId {
  if (
    explicitDefaultType &&
    CREATABLE_FILE_TYPES.some((item) => item.id === explicitDefaultType)
  ) {
    return explicitDefaultType;
  }
  if (!allowedFileTypes || allowedFileTypes.length === 0) {
    return 'md';
  }
  const set = new Set(allowedFileTypes);
  if (set.has('markdown') || set.has('md')) return 'md';
  if (set.has('docx')) return 'docx';
  if (set.has('todo')) return 'todo';
  if (set.has('diary')) return 'diary';
  if (set.has('daily')) return 'daily';
  if (set.has('launch')) return 'launch';
  if (set.has('sheet')) return 'xlsx';
  if (set.has('txt')) return 'txt';
  if (set.has('config')) return 'json';
  return 'md';
}

/**
 * Detects whether the user explicitly typed a recognized extension at the end of `rawInput`.
 */
export function detectExplicitCreatableType(
  rawInput: string
): { typeId: CreatableFileTypeId; ext: string } | null {
  const trimmed = rawInput.trim();
  if (!trimmed || /[\\/]$/.test(trimmed)) return null;
  const leaf = trimmed.split(/[\\/]+/).pop() || '';
  const match = leaf.match(KNOWN_TEXT_OR_DOC_EXT_RE);
  if (!match) return null;
  const extLower = `.${match[1].toLowerCase()}`;
  const mapped = CREATABLE_EXT_MAP[extLower] || 'txt';
  return { typeId: mapped, ext: extLower };
}

/**
 * When the user clicks a format chip after typing an explicit extension (e.g. `plan.md` -> click `Word`),
 * replaces that trailing extension cleanly (`plan.docx`). Leaves bare stems (`plan`) untouched.
 */
export function replaceTypedExtensionForType(
  rawInput: string,
  nextType: CreatableFileTypeId
): string {
  const trimmedEnd = rawInput.replace(/\s+$/, '');
  if (!trimmedEnd) return rawInput;
  // Strip trailing slashes if switching from folder input back to file mode
  const withoutTrailingSlash = trimmedEnd.replace(/[\\/]+$/, '');
  const match = withoutTrailingSlash.match(KNOWN_TEXT_OR_DOC_EXT_RE);
  if (!match) {
    return withoutTrailingSlash;
  }
  const nextOpt = getCreatableFileTypeOption(nextType);
  const prefix = withoutTrailingSlash.slice(
    0,
    withoutTrailingSlash.length - match[0].length
  );
  return `${prefix}${nextOpt.ext}`;
}

/**
 * Splits a user-entered path (supporting `/` or `\` for nested folder creation like `docs/spec`)
 * into safe sanitized directory segments and leaf name.
 */
export function splitSafeRelativeCreationPath(rawInput: string): {
  dirSegments: string[];
  leafRaw: string;
  endsWithSlash: boolean;
} {
  const trimmed = rawInput.trim();
  const endsWithSlash = /[\\/]$/.test(trimmed);
  const rawParts = trimmed
    .split(/[\\/]+/)
    .map((seg) => seg.trim().replace(/[:*?"<>|]/g, '_'))
    .filter((seg) => seg.length > 0 && seg !== '.' && seg !== '..');

  if (rawParts.length === 0) {
    return { dirSegments: [], leafRaw: '', endsWithSlash };
  }
  if (endsWithSlash) {
    return {
      dirSegments: rawParts.slice(0, -1),
      leafRaw: rawParts[rawParts.length - 1],
      endsWithSlash: true,
    };
  }
  return {
    dirSegments: rawParts.slice(0, -1),
    leafRaw: rawParts[rawParts.length - 1],
    endsWithSlash: false,
  };
}

/**
 * Picks a non-colliding default stem (`新文稿`, `新文稿 2`, `新文稿 3`, ...) against existing sibling names.
 */
export function pickUniqueDefaultName(
  baseStem: string,
  ext: string,
  existingSiblingNamesLower?: ReadonlySet<string>
): string {
  if (!existingSiblingNamesLower || existingSiblingNamesLower.size === 0) {
    return baseStem;
  }
  const firstCandidate = `${baseStem}${ext}`.toLowerCase();
  if (!existingSiblingNamesLower.has(firstCandidate)) {
    return baseStem;
  }
  for (let i = 2; i <= 999; i++) {
    const stem = `${baseStem} ${i}`;
    if (!existingSiblingNamesLower.has(`${stem}${ext}`.toLowerCase())) {
      return stem;
    }
  }
  return `${baseStem} ${Date.now()}`;
}

/**
 * Resolves final filename, stem, optional nested `subDir`, and effective file type
 * when creating a file inside a workspace folder.
 */
export function resolveNewWorkspaceFileTarget(
  rawInput: string,
  selectedType: CreatableFileTypeId = 'md',
  existingSiblingNames?: Iterable<string>
): {
  fileName: string;
  stem: string;
  ext: string;
  subDir: string;
  relativePath: string;
  typeId: CreatableFileTypeId;
  docKind: DocKind;
} {
  const option = getCreatableFileTypeOption(selectedType);
  const { dirSegments, leafRaw } = splitSafeRelativeCreationPath(rawInput);
  const subDir = dirSegments.join('/');
  const existingSet =
    existingSiblingNames && dirSegments.length === 0
      ? new Set(Array.from(existingSiblingNames, (n) => n.toLowerCase()))
      : undefined;

  const baseInput =
    leafRaw ||
    pickUniqueDefaultName(
      getOptionDefaultStem(option),
      option.ext,
      existingSet
    );

  const matchedExt = baseInput.match(KNOWN_TEXT_OR_DOC_EXT_RE);
  if (matchedExt) {
    const extLower = `.${matchedExt[1].toLowerCase()}`;
    const mappedType = CREATABLE_EXT_MAP[extLower] || selectedType;
    const mappedOpt = getCreatableFileTypeOption(mappedType);
    const rawStem = baseInput.slice(0, baseInput.length - matchedExt[0].length);
    const stem =
      rawStem ||
      pickUniqueDefaultName(
        getOptionDefaultStem(mappedOpt),
        extLower,
        existingSet
      );
    const fileName = `${stem}${extLower}`;
    return {
      fileName,
      stem,
      ext: extLower,
      subDir,
      relativePath: subDir ? `${subDir}/${fileName}` : fileName,
      typeId: mappedType,
      docKind:
        extLower === '.csv' || extLower === '.tsv'
          ? 'sheet'
          : mappedOpt.docKind,
    };
  }

  const fileName = `${baseInput}${option.ext}`;
  return {
    fileName,
    stem: baseInput,
    ext: option.ext,
    subDir,
    relativePath: subDir ? `${subDir}/${fileName}` : fileName,
    typeId: option.id,
    docKind: option.docKind,
  };
}

export interface WorkspaceCreationPreview {
  effectiveMode: 'file' | 'dir';
  effectiveTypeId: CreatableFileTypeId;
  docKind: DocKind;
  subDir: string;
  finalLeafName: string;
  displayPath: string;
  submitRawName: string;
  hasExplicitExt: boolean;
  extBadge: string;
  defaultPlaceholderStem: string;
  isDuplicate: boolean;
}

/**
 * Live UI state preview for the inline sidebar file/folder creator.
 */
export function previewWorkspaceCreationTarget(params: {
  rawInput: string;
  mode: 'file' | 'dir';
  selectedType: CreatableFileTypeId;
  existingSiblingNames?: Iterable<string>;
}): WorkspaceCreationPreview {
  const { rawInput, mode, selectedType, existingSiblingNames } = params;
  const siblingLower = new Set(
    existingSiblingNames
      ? Array.from(existingSiblingNames, (n) => n.toLowerCase())
      : []
  );
  const split = splitSafeRelativeCreationPath(rawInput);
  const effectiveMode: 'file' | 'dir' =
    mode === 'dir' || (split.endsWithSlash && split.leafRaw.length > 0)
      ? 'dir'
      : 'file';

  if (effectiveMode === 'dir') {
    const defaultFolderName = pickUniqueDefaultName(
      isEnglishLanguage() ? 'New Folder' : '新建文件夹',
      '',
      split.dirSegments.length === 0 ? siblingLower : undefined
    );
    const leafFolder = split.leafRaw || defaultFolderName;
    const subDir = split.dirSegments.join('/');
    const fullRel = subDir ? `${subDir}/${leafFolder}` : leafFolder;
    const isDuplicate =
      Boolean(split.leafRaw) &&
      split.dirSegments.length === 0 &&
      siblingLower.has(leafFolder.toLowerCase());
    return {
      effectiveMode: 'dir',
      effectiveTypeId: selectedType,
      docKind: 'markdown',
      subDir,
      finalLeafName: leafFolder,
      displayPath: `${fullRel}/`,
      submitRawName: fullRel,
      hasExplicitExt: false,
      extBadge: '/',
      defaultPlaceholderStem: defaultFolderName,
      isDuplicate,
    };
  }

  const explicit = detectExplicitCreatableType(rawInput);
  const resolved = resolveNewWorkspaceFileTarget(
    rawInput,
    selectedType,
    existingSiblingNames
  );
  const typeOpt = getCreatableFileTypeOption(resolved.typeId);
  const defaultPlaceholderStem = pickUniqueDefaultName(
    getOptionDefaultStem(typeOpt),
    typeOpt.ext,
    siblingLower
  );
  const isDuplicate =
    Boolean(split.leafRaw) &&
    split.dirSegments.length === 0 &&
    siblingLower.has(resolved.fileName.toLowerCase());

  return {
    effectiveMode: 'file',
    effectiveTypeId: resolved.typeId,
    docKind: resolved.docKind,
    subDir: resolved.subDir,
    finalLeafName: resolved.fileName,
    displayPath: resolved.relativePath,
    submitRawName: resolved.relativePath,
    hasExplicitExt: Boolean(explicit),
    extBadge: resolved.ext,
    defaultPlaceholderStem,
    isDuplicate,
  };
}

/**
 * Generates clean initial editor content for a newly created file type.
 */
export function buildInitialContentForFileType(
  typeId: CreatableFileTypeId,
  stem: string,
  lang?: AppLanguage
): string {
  const cleanStem =
    stem.trim() || getOptionDefaultStem(getCreatableFileTypeOption(typeId), lang);
  switch (typeId) {
    case 'todo':
      return serializeTodoBoard(createInitialTodoBoard(cleanStem));
    case 'diary':
      return serializeDiaryDocument(createInitialDiaryDocument(cleanStem));
    case 'daily':
      return serializeDailyDocument(createEmptyDailyDocument(cleanStem));
    case 'launch':
      return serializeLaunchConfig(createEmptyLaunchConfig(cleanStem));
    case 'docx':
      return createBlankDocxHtml(cleanStem);
    case 'xlsx':
      return serializeWorkbookState(createBlankWorkbook('Sheet1'));
    case 'json':
      return '{\n  "name": "' + cleanStem.replace(/"/g, '\\"') + '"\n}\n';
    case 'yaml':
      return `# ${cleanStem}\nname: ${cleanStem}\n`;
    case 'txt':
      return '';
    case 'md':
    default:
      return `# ${cleanStem}\n\n`;
  }
}

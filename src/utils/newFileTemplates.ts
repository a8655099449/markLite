import type { DocKind } from '../types/editor';
import { createBlankDocxHtml } from './docxCodec';
import { createBlankWorkbook, serializeWorkbookState } from './sheetCodec';
import { createInitialTodoBoard, serializeTodoBoard } from './todoCodec';

export type CreatableFileTypeId =
  | 'md'
  | 'todo'
  | 'docx'
  | 'xlsx'
  | 'txt'
  | 'json'
  | 'yaml';

export interface CreatableFileTypeOption {
  id: CreatableFileTypeId;
  label: string;
  shortLabel: string;
  ext: string;
  docKind: DocKind;
  sampleFileName: string;
  defaultStem: string;
  description: string;
  isBinaryOnDisk: boolean;
  mimeType: string;
  shortcut?: string;
}

export const CREATABLE_FILE_TYPES: readonly CreatableFileTypeOption[] = [
  {
    id: 'md',
    label: 'Markdown 文稿',
    shortLabel: 'Markdown',
    ext: '.md',
    docKind: 'markdown',
    sampleFileName: 'untitled.md',
    defaultStem: '新文稿',
    description: '标准 Markdown 笔记与文档',
    isBinaryOnDisk: false,
    mimeType: 'text/markdown;charset=utf-8',
    shortcut: 'Ctrl+N',
  },
  {
    id: 'todo',
    label: '待办卡片',
    shortLabel: '待办卡片',
    ext: '.todo',
    docKind: 'todo',
    sampleFileName: 'tasks.todo',
    defaultStem: '待办清单',
    description: '可视化看板任务与图片卡片',
    isBinaryOnDisk: false,
    mimeType: 'application/json;charset=utf-8',
  },
  {
    id: 'docx',
    label: 'Word 文档',
    shortLabel: 'Word',
    ext: '.docx',
    docKind: 'docx',
    sampleFileName: 'document.docx',
    defaultStem: '新 Word 文档',
    description: '富文本排版与图文混排',
    isBinaryOnDisk: true,
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  {
    id: 'xlsx',
    label: '数据表格',
    shortLabel: '表格',
    ext: '.xlsx',
    docKind: 'sheet',
    sampleFileName: 'sheet.xlsx',
    defaultStem: '新数据表格',
    description: '多工作表与公式计算',
    isBinaryOnDisk: true,
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
  {
    id: 'txt',
    label: '纯文本',
    shortLabel: '纯文本',
    ext: '.txt',
    docKind: 'markdown',
    sampleFileName: 'notes.txt',
    defaultStem: '新文本',
    description: '无格式轻量记事',
    isBinaryOnDisk: false,
    mimeType: 'text/plain;charset=utf-8',
  },
  {
    id: 'json',
    label: 'JSON 配置',
    shortLabel: 'JSON',
    ext: '.json',
    docKind: 'markdown',
    sampleFileName: 'config.json',
    defaultStem: 'config',
    description: '带语法高亮与校验的结构化数据',
    isBinaryOnDisk: false,
    mimeType: 'application/json;charset=utf-8',
  },
  {
    id: 'yaml',
    label: 'YAML 配置',
    shortLabel: 'YAML',
    ext: '.yaml',
    docKind: 'markdown',
    sampleFileName: 'config.yaml',
    defaultStem: 'config',
    description: '简洁的配置清单文件',
    isBinaryOnDisk: false,
    mimeType: 'text/yaml;charset=utf-8',
  },
] as const;

const CREATABLE_EXT_MAP: Record<string, CreatableFileTypeId> = {
  '.md': 'md',
  '.markdown': 'md',
  '.todo': 'todo',
  '.docx': 'docx',
  '.xlsx': 'xlsx',
  '.txt': 'txt',
  '.json': 'json',
  '.yaml': 'yaml',
  '.yml': 'yaml',
};

const KNOWN_TEXT_OR_DOC_EXT_RE =
  /\.(md|markdown|todo|docx|xlsx|csv|tsv|txt|json|ya?ml|toml|ini|log)$/i;

export function getCreatableFileTypeOption(
  typeId: CreatableFileTypeId
): CreatableFileTypeOption {
  return (
    CREATABLE_FILE_TYPES.find((item) => item.id === typeId) ||
    CREATABLE_FILE_TYPES[0]
  );
}

/**
 * Resolves final filename, stem, and effective file type when creating a file
 * inside a workspace folder. If the user explicitly typed a supported extension
 * (e.g. `notes.todo` or `data.json`), that extension wins over `selectedType`.
 */
export function resolveNewWorkspaceFileTarget(
  rawInput: string,
  selectedType: CreatableFileTypeId = 'md'
): {
  fileName: string;
  stem: string;
  ext: string;
  typeId: CreatableFileTypeId;
  docKind: DocKind;
} {
  const option = getCreatableFileTypeOption(selectedType);
  const cleaned = rawInput.trim().replace(/[\\/:*?"<>|]/g, '_');
  const baseInput = cleaned || option.defaultStem;

  const matchedExt = baseInput.match(KNOWN_TEXT_OR_DOC_EXT_RE);
  if (matchedExt) {
    const extLower = `.${matchedExt[1].toLowerCase()}`;
    const mappedType = CREATABLE_EXT_MAP[extLower] || selectedType;
    const mappedOpt = getCreatableFileTypeOption(mappedType);
    const stem = baseInput.slice(0, baseInput.length - matchedExt[0].length) || mappedOpt.defaultStem;
    return {
      fileName: `${stem}${extLower}`,
      stem,
      ext: extLower,
      typeId: mappedType,
      docKind:
        extLower === '.csv' || extLower === '.tsv'
          ? 'sheet'
          : mappedOpt.docKind,
    };
  }

  return {
    fileName: `${baseInput}${option.ext}`,
    stem: baseInput,
    ext: option.ext,
    typeId: option.id,
    docKind: option.docKind,
  };
}

/**
 * Generates clean initial editor content for a newly created file type.
 */
export function buildInitialContentForFileType(
  typeId: CreatableFileTypeId,
  stem: string
): string {
  const cleanStem = stem.trim() || getCreatableFileTypeOption(typeId).defaultStem;
  switch (typeId) {
    case 'todo':
      return serializeTodoBoard(createInitialTodoBoard(cleanStem));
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

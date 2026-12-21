export type ProjectFileTypeId =
  | 'markdown'
  | 'txt'
  | 'docx'
  | 'sheet'
  | 'pdf'
  | 'epub'
  | 'config'
  | 'log'
  | 'todo'
  | 'dxf'
  | 'image'
  | 'app';

export type SidebarFilterCategoryId =
  | 'markdown'
  | 'docx'
  | 'sheet'
  | 'books'
  | 'config'
  | 'todo'
  | 'cad'
  | 'image'
  | 'app';

export interface ProjectFileTypeOption {
  id: ProjectFileTypeId;
  label: string;
  extensionsLabel: string;
  sampleFileName: string;
  quickCategory: SidebarFilterCategoryId;
}

export interface SidebarFilterCategoryOption {
  id: SidebarFilterCategoryId;
  label: string;
  shortLabel: string;
  extensionsLabel: string;
  sampleFileName: string;
}

export const PROJECT_FILE_TYPES: readonly ProjectFileTypeOption[] = [
  {
    id: 'markdown',
    label: 'Markdown 笔记',
    extensionsLabel: '.md · .markdown',
    sampleFileName: 'note.md',
    quickCategory: 'markdown',
  },
  {
    id: 'txt',
    label: '纯文本文档',
    extensionsLabel: '.txt',
    sampleFileName: 'readme.txt',
    quickCategory: 'markdown',
  },
  {
    id: 'docx',
    label: 'Word 文档',
    extensionsLabel: '.docx',
    sampleFileName: 'report.docx',
    quickCategory: 'docx',
  },
  {
    id: 'sheet',
    label: '表格数据',
    extensionsLabel: '.xlsx · .csv · .tsv',
    sampleFileName: 'budget.xlsx',
    quickCategory: 'sheet',
  },
  {
    id: 'pdf',
    label: 'PDF 文档',
    extensionsLabel: '.pdf',
    sampleFileName: 'paper.pdf',
    quickCategory: 'books',
  },
  {
    id: 'epub',
    label: 'EPUB 电子书',
    extensionsLabel: '.epub',
    sampleFileName: 'book.epub',
    quickCategory: 'books',
  },
  {
    id: 'config',
    label: '配置与结构化数据',
    extensionsLabel: '.json · .yaml · .toml · .ini',
    sampleFileName: 'config.json',
    quickCategory: 'config',
  },
  {
    id: 'log',
    label: '日志文件',
    extensionsLabel: '.log',
    sampleFileName: 'runtime.log',
    quickCategory: 'config',
  },
  {
    id: 'todo',
    label: '待办看板',
    extensionsLabel: '.todo',
    sampleFileName: 'roadmap.todo',
    quickCategory: 'todo',
  },
  {
    id: 'dxf',
    label: 'CAD 工程图纸',
    extensionsLabel: '.dxf',
    sampleFileName: 'flange.dxf',
    quickCategory: 'cad',
  },
  {
    id: 'image',
    label: '图片素材',
    extensionsLabel: '.png · .jpg · .webp · .svg · .gif',
    sampleFileName: 'diagram.png',
    quickCategory: 'image',
  },
  {
    id: 'app',
    label: '应用安装包',
    extensionsLabel: '.apk · .ipa',
    sampleFileName: 'release.apk',
    quickCategory: 'app',
  },
] as const;

export const ALL_PROJECT_FILE_TYPE_IDS: readonly ProjectFileTypeId[] =
  PROJECT_FILE_TYPES.map((item) => item.id);

const VALID_PROJECT_TYPE_SET = new Set<string>(ALL_PROJECT_FILE_TYPE_IDS);

export interface ProjectTypePreset {
  id: string;
  label: string;
  types: readonly ProjectFileTypeId[];
}

export const PROJECT_TYPE_PRESETS: readonly ProjectTypePreset[] = [
  {
    id: 'all',
    label: '全部类型',
    types: ALL_PROJECT_FILE_TYPE_IDS,
  },
  {
    id: 'markdown-only',
    label: '仅 Markdown',
    types: ['markdown'],
  },
  {
    id: 'writing',
    label: '写作与阅读',
    types: ['markdown', 'txt', 'docx', 'pdf', 'epub', 'todo'],
  },
  {
    id: 'office',
    label: '办公与表格',
    types: ['markdown', 'docx', 'sheet', 'pdf'],
  },
  {
    id: 'dev',
    label: '开发与工程',
    types: ['markdown', 'txt', 'config', 'log', 'dxf', 'app'],
  },
] as const;

export const SIDEBAR_FILTER_CATEGORIES: readonly SidebarFilterCategoryOption[] = [
  {
    id: 'markdown',
    label: 'Markdown / 文本',
    shortLabel: 'Markdown',
    extensionsLabel: '.md · .txt',
    sampleFileName: 'note.md',
  },
  {
    id: 'docx',
    label: 'Word 文档',
    shortLabel: 'Word',
    extensionsLabel: '.docx',
    sampleFileName: 'report.docx',
  },
  {
    id: 'sheet',
    label: '表格数据',
    shortLabel: '表格',
    extensionsLabel: '.xlsx · .csv',
    sampleFileName: 'budget.xlsx',
  },
  {
    id: 'books',
    label: 'PDF / 电子书',
    shortLabel: 'PDF/书籍',
    extensionsLabel: '.pdf · .epub',
    sampleFileName: 'paper.pdf',
  },
  {
    id: 'config',
    label: '配置 / 日志',
    shortLabel: '配置/日志',
    extensionsLabel: '.json · .yaml · .log',
    sampleFileName: 'config.json',
  },
  {
    id: 'todo',
    label: '待办看板',
    shortLabel: '待办',
    extensionsLabel: '.todo',
    sampleFileName: 'roadmap.todo',
  },
  {
    id: 'cad',
    label: 'CAD 图纸',
    shortLabel: 'CAD',
    extensionsLabel: '.dxf',
    sampleFileName: 'flange.dxf',
  },
  {
    id: 'image',
    label: '图片素材',
    shortLabel: '图片',
    extensionsLabel: '.png · .jpg · .svg',
    sampleFileName: 'diagram.png',
  },
  {
    id: 'app',
    label: '应用安装包',
    shortLabel: '安装包',
    extensionsLabel: '.apk · .ipa',
    sampleFileName: 'release.apk',
  },
] as const;

const PROJECT_TYPE_TO_QUICK_CATEGORY: Record<ProjectFileTypeId, SidebarFilterCategoryId> = {
  markdown: 'markdown',
  txt: 'markdown',
  docx: 'docx',
  sheet: 'sheet',
  pdf: 'books',
  epub: 'books',
  config: 'config',
  log: 'config',
  todo: 'todo',
  dxf: 'cad',
  image: 'image',
  app: 'app',
};

/**
 * Classifies a file name or path into one of the 12 fine-grained MarkLite project file types.
 */
export function detectProjectFileType(nameOrPath?: string): ProjectFileTypeId | null {
  if (!nameOrPath) return null;
  const lower = nameOrPath.trim().toLowerCase();
  if (/\.(md|markdown)$/.test(lower)) return 'markdown';
  if (/\.txt$/.test(lower)) return 'txt';
  if (/\.docx$/.test(lower)) return 'docx';
  if (/\.(xlsx|csv|tsv)$/.test(lower)) return 'sheet';
  if (/\.pdf$/.test(lower)) return 'pdf';
  if (/\.epub$/.test(lower)) return 'epub';
  if (/\.(json|ya?ml|toml|ini)$/.test(lower)) return 'config';
  if (/\.log$/.test(lower)) return 'log';
  if (/\.todo$/.test(lower)) return 'todo';
  if (/\.dxf$/.test(lower)) return 'dxf';
  if (/\.(png|jpe?g|webp|gif|bmp|svg|ico|avif)$/.test(lower)) return 'image';
  if (/\.(apk|ipa)$/.test(lower)) return 'app';
  return null;
}

/**
 * Classifies a file name or path into one of the 8 sidebar quick-filter categories.
 */
export function detectSidebarFilterCategory(
  nameOrPath?: string
): SidebarFilterCategoryId | null {
  const fineType = detectProjectFileType(nameOrPath);
  return fineType ? PROJECT_TYPE_TO_QUICK_CATEGORY[fineType] : null;
}

/**
 * Normalizes a project's allowed file type whitelist.
 * Returns `undefined` when unrestricted (all 11 types allowed or unset).
 */
export function normalizeAllowedFileTypes(
  types?: readonly string[] | null
): ProjectFileTypeId[] | undefined {
  if (!types) return undefined;
  const picked = new Set<ProjectFileTypeId>();
  for (const raw of types) {
    if (VALID_PROJECT_TYPE_SET.has(raw)) {
      picked.add(raw as ProjectFileTypeId);
    }
  }
  if (picked.size >= ALL_PROJECT_FILE_TYPE_IDS.length) {
    return undefined;
  }
  return ALL_PROJECT_FILE_TYPE_IDS.filter((id) => picked.has(id));
}

export function isProjectTypeRestricted(
  allowedTypes?: readonly ProjectFileTypeId[] | null
): boolean {
  const normalized = normalizeAllowedFileTypes(allowedTypes);
  return Array.isArray(normalized) && normalized.length < ALL_PROJECT_FILE_TYPE_IDS.length;
}

export interface FilterableTreeNode {
  name: string;
  relativePath: string;
  isDir: boolean;
  children?: FilterableTreeNode[];
}

export function createEmptyProjectTypeCounts(): Record<ProjectFileTypeId, number> {
  return {
    markdown: 0,
    txt: 0,
    docx: 0,
    sheet: 0,
    pdf: 0,
    epub: 0,
    config: 0,
    log: 0,
    todo: 0,
    dxf: 0,
    image: 0,
    app: 0,
  };
}

export function countTreeFilesByProjectType(
  entries: readonly FilterableTreeNode[]
): {
  total: number;
  byType: Record<ProjectFileTypeId, number>;
} {
  const byType = createEmptyProjectTypeCounts();
  let total = 0;

  const walk = (nodes: readonly FilterableTreeNode[]) => {
    for (const node of nodes) {
      if (node.isDir) {
        if (node.children && node.children.length > 0) {
          walk(node.children);
        }
      } else {
        const ft = detectProjectFileType(node.name);
        if (ft) {
          byType[ft] += 1;
          total += 1;
        }
      }
    }
  };

  walk(entries);
  return { total, byType };
}

export function countTreeFilesBySidebarCategory(
  entriesList: readonly (readonly FilterableTreeNode[])[]
): {
  total: number;
  byCategory: Record<SidebarFilterCategoryId, number>;
} {
  const byCategory: Record<SidebarFilterCategoryId, number> = {
    markdown: 0,
    docx: 0,
    sheet: 0,
    books: 0,
    config: 0,
    todo: 0,
    cad: 0,
    image: 0,
    app: 0,
  };
  let total = 0;

  const walk = (nodes: readonly FilterableTreeNode[]) => {
    for (const node of nodes) {
      if (node.isDir) {
        if (node.children && node.children.length > 0) {
          walk(node.children);
        }
      } else {
        const cat = detectSidebarFilterCategory(node.name);
        if (cat) {
          byCategory[cat] += 1;
          total += 1;
        }
      }
    }
  };

  for (const entries of entriesList) {
    walk(entries);
  }
  return { total, byCategory };
}

/**
 * Filters a project's directory tree by its configured `allowedFileTypes`.
 * - Unrestricted (`allowedTypes === undefined`): returns `entries` directly without cloning.
 * - Subdirectories that originally had files where all files were excluded are pruned.
 * - Subdirectories that are genuinely empty on disk (`children.length === 0`) are preserved
 *   so newly created empty subfolders remain visible.
 */
export function filterTreeByProjectAllowedTypes<T extends FilterableTreeNode>(
  entries: T[],
  allowedTypes?: readonly ProjectFileTypeId[] | null
): T[] {
  const normalized = normalizeAllowedFileTypes(allowedTypes);
  if (!normalized) return entries;
  const allowedSet = new Set<ProjectFileTypeId>(normalized);

  const walk = (nodes: T[]): T[] => {
    const out: T[] = [];
    for (const node of nodes) {
      if (node.isDir) {
        const rawChildren = (node.children as T[] | undefined) || [];
        if (rawChildren.length === 0) {
          out.push(node);
        } else {
          const nextChildren = walk(rawChildren);
          if (nextChildren.length > 0) {
            out.push({
              ...node,
              children: nextChildren,
            });
          }
        }
      } else {
        const ft = detectProjectFileType(node.name);
        if (ft && allowedSet.has(ft)) {
          out.push(node);
        }
      }
    }
    return out;
  };

  return walk(entries);
}

/**
 * Filters a project's visible entries by the sidebar quick search query and selected categories.
 */
export function filterTreeByQuickCriteria<T extends FilterableTreeNode>(
  entries: T[],
  query: string,
  selectedCategories: readonly SidebarFilterCategoryId[]
): { entries: T[]; matchedFileCount: number } {
  const q = query.trim().toLowerCase();
  const hasCatFilter = selectedCategories.length > 0;
  if (!q && !hasCatFilter) {
    let total = 0;
    const countAll = (nodes: readonly FilterableTreeNode[]) => {
      for (const n of nodes) {
        if (n.isDir) {
          if (n.children) countAll(n.children);
        } else {
          total += 1;
        }
      }
    };
    countAll(entries);
    return { entries, matchedFileCount: total };
  }

  const catSet = hasCatFilter ? new Set<SidebarFilterCategoryId>(selectedCategories) : null;
  let matchedFileCount = 0;

  const walk = (nodes: T[]): T[] => {
    const out: T[] = [];
    for (const node of nodes) {
      if (node.isDir) {
        const rawChildren = (node.children as T[] | undefined) || [];
        const filteredChildren = rawChildren.length > 0 ? walk(rawChildren) : [];
        const dirNameMatches =
          Boolean(q) && !hasCatFilter && node.name.toLowerCase().includes(q);
        if (filteredChildren.length > 0 || dirNameMatches) {
          out.push({
            ...node,
            children: filteredChildren,
          });
        }
      } else {
        const cat = detectSidebarFilterCategory(node.name);
        const catOk = !catSet || (cat !== null && catSet.has(cat));
        const queryOk =
          !q ||
          node.name.toLowerCase().includes(q) ||
          node.relativePath.toLowerCase().includes(q);
        if (catOk && queryOk) {
          matchedFileCount += 1;
          out.push(node);
        }
      }
    }
    return out;
  };

  return {
    entries: walk(entries),
    matchedFileCount,
  };
}

/* ============================================================================
 * Persisted Folder Expansion State & Per-Project Settings Keys
 * ============================================================================ */

export const SIDEBAR_TREE_STATE_STORAGE_KEY = 'marklite_sidebar_tree_state_v1';
export const PROJECT_SETTINGS_STORAGE_KEY = 'marklite_project_settings_v1';

export interface SidebarTreeExpansionState {
  expandedFolders: Record<string, boolean>;
  expandedSubDirs: Record<string, boolean>;
}

export function getWorkspaceFolderPersistKey(folder: {
  id: string;
  folderName: string;
  rootPath?: string;
}): string {
  if (folder.rootPath && folder.rootPath.trim()) {
    const norm = folder.rootPath
      .trim()
      .replace(/\\/g, '/')
      .replace(/\/+$/, '')
      .toLowerCase();
    return `path:${norm}`;
  }
  const cleanName = folder.folderName.trim().toLowerCase();
  if (cleanName) {
    return `name:${cleanName}`;
  }
  return `id:${folder.id}`;
}

export function getSubDirPersistKey(folderPersistKey: string, relativePath: string): string {
  const cleanRel = relativePath
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .toLowerCase();
  return `${folderPersistKey}::${cleanRel}`;
}

export function parseSidebarTreeState(raw: string | null | undefined): SidebarTreeExpansionState {
  if (!raw) {
    return { expandedFolders: {}, expandedSubDirs: {} };
  }
  try {
    const parsed = JSON.parse(raw) as {
      folders?: unknown;
      subDirs?: unknown;
    };
    const expandedFolders: Record<string, boolean> = {};
    const expandedSubDirs: Record<string, boolean> = {};
    if (Array.isArray(parsed?.folders)) {
      for (const key of parsed.folders) {
        if (typeof key === 'string' && key) {
          expandedFolders[key] = true;
        }
      }
    }
    if (Array.isArray(parsed?.subDirs)) {
      for (const key of parsed.subDirs) {
        if (typeof key === 'string' && key) {
          expandedSubDirs[key] = true;
        }
      }
    }
    return { expandedFolders, expandedSubDirs };
  } catch {
    return { expandedFolders: {}, expandedSubDirs: {} };
  }
}

export function serializeSidebarTreeState(state: SidebarTreeExpansionState): string {
  const folders = Object.keys(state.expandedFolders).filter(
    (k) => Boolean(state.expandedFolders[k])
  );
  const subDirs = Object.keys(state.expandedSubDirs).filter(
    (k) => Boolean(state.expandedSubDirs[k])
  );
  return JSON.stringify({ folders, subDirs });
}

/**
 * Resolves whether a root project folder or subdirectory should currently be expanded.
 * - Normal mode (`!isFiltering`): strictly uses `persistedExpanded[key]` (defaults to `false`,
 *   so folders are NEVER force-expanded on startup unless they were left expanded last time).
 * - Filtering mode (`isFiltering`): respects manual collapse/expand toggles made during the
 *   active filter (`filterOverrides[key]`), falling back to `hasFilterMatches`.
 */
export function resolveFolderExpanded(params: {
  key: string;
  persistedExpanded: Record<string, boolean>;
  isFiltering: boolean;
  hasFilterMatches: boolean;
  filterOverrides: Record<string, boolean>;
}): boolean {
  const { key, persistedExpanded, isFiltering, hasFilterMatches, filterOverrides } = params;
  if (isFiltering) {
    if (Object.prototype.hasOwnProperty.call(filterOverrides, key)) {
      return Boolean(filterOverrides[key]);
    }
    return hasFilterMatches;
  }
  return Boolean(persistedExpanded[key]);
}

export type ProjectSettingsMap = Record<
  string,
  {
    allowedFileTypes?: ProjectFileTypeId[];
  }
>;

export function parseProjectSettingsMap(raw: string | null | undefined): ProjectSettingsMap {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, { allowedFileTypes?: unknown }>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const result: ProjectSettingsMap = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (!key || !val || typeof val !== 'object') continue;
      if (Array.isArray(val.allowedFileTypes)) {
        const norm = normalizeAllowedFileTypes(
          val.allowedFileTypes.filter((x): x is string => typeof x === 'string')
        );
        if (norm) {
          result[key] = { allowedFileTypes: norm };
        }
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function serializeProjectSettingsMap(map: ProjectSettingsMap): string {
  const compact: ProjectSettingsMap = {};
  for (const [key, val] of Object.entries(map)) {
    const norm = normalizeAllowedFileTypes(val?.allowedFileTypes);
    if (norm) {
      compact[key] = { allowedFileTypes: norm };
    }
  }
  return JSON.stringify(compact);
}

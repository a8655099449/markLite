import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Command,
  FileText,
  FolderOpen,
  Search,
  SlidersHorizontal,
  Terminal,
  X,
} from './ThemedIcons';
import type { MarkdownDocument } from '../types/editor';
import {
  isTauriNativeClient,
  searchDiskIndexContentNative,
  searchDiskIndexFilesNative,
  type WorkspaceTreeEntry,
} from '../utils/localFileBridge';
import {
  extractMatchedSnippetWindow,
  formatMemoryBytes,
  normalizePathForDedup,
  scoreEverythingPathMatch,
  type DiskContentSearchHit,
  type DiskFileSearchHit,
  type DiskIndexStatus,
} from '../utils/diskSearch';
import {
  searchOpenDocumentClean,
  type UnifiedDocSearchHit,
} from '../utils/multiFormatUtils';
import type { WorkspaceFolderState } from './Sidebar';
import { FileTypeIcon } from './FileTypeIcon';

export interface PaletteCommandItem {
  id: string;
  label: string;
  description?: string;
  shortcut?: string;
  keywords?: string[];
  run: () => void;
}

type SearchScopeFilter = 'all' | 'filename' | 'content';

interface CommandPaletteModalProps {
  open: boolean;
  initialMode: 'files' | 'commands';
  documents: MarkdownDocument[];
  activeDocId: string;
  workspaceFolders: WorkspaceFolderState[];
  workspaceRootPaths?: string[];
  diskSearchEnabled?: boolean;
  diskIndexStatus?: DiskIndexStatus | null;
  commands: PaletteCommandItem[];
  onClose: () => void;
  onSelectDoc: (docId: string) => void;
  onSelectDocAtMatch?: (hit: UnifiedDocSearchHit) => void;
  onOpenWorkspaceEntry: (entry: WorkspaceTreeEntry) => void;
  onOpenDiskFile?: (filePath: string, jumpToLine?: number) => void;
  onOpenDiskSearchSettings?: () => void;
}

type FlatPaletteItem =
  | {
      kind: 'command';
      key: string;
      item: PaletteCommandItem;
    }
  | {
      kind: 'open-doc';
      key: string;
      doc: MarkdownDocument;
    }
  | {
      kind: 'workspace-file';
      key: string;
      folderName: string;
      entry: WorkspaceTreeEntry;
    }
  | {
      kind: 'disk-file';
      key: string;
      hit: DiskFileSearchHit;
    }
  | {
      kind: 'open-content';
      key: string;
      doc: MarkdownDocument;
      hit: UnifiedDocSearchHit;
    }
  | {
      kind: 'disk-content';
      key: string;
      hit: DiskContentSearchHit;
    };

function flattenWorkspaceFiles(
  entries: WorkspaceTreeEntry[],
  folderName: string,
  out: Array<{ folderName: string; entry: WorkspaceTreeEntry }>
): void {
  for (const e of entries) {
    if (e.isDir) {
      if (e.children) flattenWorkspaceFiles(e.children, folderName, out);
    } else {
      out.push({ folderName, entry: e });
    }
  }
}

function fuzzyScore(text: string, query: string): number {
  const t = text.toLowerCase();
  const q = query.toLowerCase();
  if (!q) return 1;
  const exactIdx = t.indexOf(q);
  if (exactIdx !== -1) {
    return exactIdx === 0 ? 100 : 75 - Math.min(40, exactIdx);
  }
  let qi = 0;
  let score = 0;
  let streak = 0;
  for (let i = 0; i < t.length && qi < q.length; i++) {
    if (t[i] === q[qi]) {
      qi++;
      streak++;
      score += 4 + streak * 2;
    } else {
      streak = 0;
    }
  }
  return qi === q.length ? score : 0;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  open,
  initialMode,
  documents,
  activeDocId,
  workspaceFolders,
  workspaceRootPaths = [],
  diskSearchEnabled = true,
  diskIndexStatus = null,
  commands,
  onClose,
  onSelectDoc,
  onSelectDocAtMatch,
  onOpenWorkspaceEntry,
  onOpenDiskFile,
  onOpenDiskSearchSettings,
}) => {
  const [rawInput, setRawInput] = useState('');
  const [filterMode, setFilterMode] = useState<SearchScopeFilter>('all');
  const [activeIdx, setActiveIdx] = useState(0);
  const [diskFileHits, setDiskFileHits] = useState<DiskFileSearchHit[]>([]);
  const [diskContentHits, setDiskContentHits] = useState<DiskContentSearchHit[]>([]);
  const [diskFilesLoading, setDiskFilesLoading] = useState(false);
  const [diskContentLoading, setDiskContentLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const isNative = isTauriNativeClient();

  useEffect(() => {
    if (!open) return;
    setRawInput(initialMode === 'commands' ? '>' : '');
    setFilterMode('all');
    setActiveIdx(0);
    setDiskFileHits([]);
    setDiskContentHits([]);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      const len = el.value.length;
      el.setSelectionRange(len, len);
    });
  }, [initialMode, open]);

  const isCommandMode = rawInput.trimStart().startsWith('>');
  const query = (isCommandMode ? rawInput.trimStart().slice(1) : rawInput).trim();

  // Everything-style full-disk filename search (fast, 50ms debounce)
  useEffect(() => {
    if (
      !open ||
      isCommandMode ||
      !query ||
      filterMode === 'content' ||
      !isNative ||
      !diskSearchEnabled
    ) {
      setDiskFileHits([]);
      setDiskFilesLoading(false);
      return;
    }
    let cancelled = false;
    setDiskFilesLoading(true);
    const timer = window.setTimeout(() => {
      void searchDiskIndexFilesNative(query, 35).then((hits) => {
        if (cancelled) return;
        setDiskFileHits(hits);
        setDiskFilesLoading(false);
      });
    }, 55);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [diskSearchEnabled, filterMode, isCommandMode, isNative, open, query]);

  // Full-disk + workspace file content search (debounced 160ms, auto-cancelled in Rust)
  useEffect(() => {
    if (
      !open ||
      isCommandMode ||
      query.length < 1 ||
      filterMode === 'filename' ||
      !isNative ||
      (!diskSearchEnabled && workspaceRootPaths.length === 0)
    ) {
      setDiskContentHits([]);
      setDiskContentLoading(false);
      return;
    }
    let cancelled = false;
    setDiskContentLoading(true);
    const timer = window.setTimeout(() => {
      void searchDiskIndexContentNative({
        query,
        caseSensitive: false,
        limit: 28,
        extraRoots: workspaceRootPaths,
      }).then((hits) => {
        if (cancelled) return;
        setDiskContentHits(hits);
        setDiskContentLoading(false);
      });
    }, 160);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    diskSearchEnabled,
    filterMode,
    isCommandMode,
    isNative,
    open,
    query,
    workspaceRootPaths,
  ]);

  const items = useMemo<FlatPaletteItem[]>(() => {
    if (isCommandMode) {
      return commands
        .map((cmd) => {
          const haystack = `${cmd.label} ${cmd.description || ''} ${(cmd.keywords || []).join(' ')}`;
          const score = query ? fuzzyScore(haystack, query) : 10;
          return { cmd, score };
        })
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 30)
        .map(({ cmd }) => ({
          kind: 'command' as const,
          key: `cmd:${cmd.id}`,
          item: cmd,
        }));
    }

    const openPathSet = new Set<string>();
    const workspacePathSet = new Set<string>();
    for (const doc of documents) {
      if (doc.filePath) {
        openPathSet.add(normalizePathForDedup(doc.filePath));
      }
    }

    const filenameResults: Array<{ score: number; item: FlatPaletteItem }> = [];
    const contentResults: FlatPaletteItem[] = [];

    // 1. Filename matches (Open docs + Workspace + Full-disk Everything index)
    if (filterMode === 'all' || filterMode === 'filename') {
      for (const doc of documents) {
        const title = doc.title || '无标题';
        const fullPath = doc.filePath || title;
        const score = query
          ? Math.max(
              scoreEverythingPathMatch(title, fullPath, query),
              fuzzyScore(`${title} ${doc.filePath || ''}`, query)
            )
          : doc.id === activeDocId
            ? 8
            : 22;
        if (score > 0) {
          filenameResults.push({
            score: score + 18,
            item: { kind: 'open-doc', key: `doc:${doc.id}`, doc },
          });
        }
      }

      const wsFiles: Array<{ folderName: string; entry: WorkspaceTreeEntry }> = [];
      for (const folder of workspaceFolders) {
        flattenWorkspaceFiles(folder.entries, folder.folderName, wsFiles);
      }

      for (const { folderName, entry } of wsFiles) {
        const norm = normalizePathForDedup(entry.fullPath || entry.relativePath);
        if (openPathSet.has(norm)) continue;
        workspacePathSet.add(norm);
        const score = query
          ? Math.max(
              scoreEverythingPathMatch(
                entry.name,
                entry.fullPath || `${folderName}/${entry.relativePath}`,
                query
              ),
              fuzzyScore(`${entry.name} ${entry.relativePath} ${folderName}`, query)
            )
          : 10;
        if (score > 0) {
          filenameResults.push({
            score: score + 6,
            item: {
              kind: 'workspace-file',
              key: `ws:${entry.fullPath || `${folderName}/${entry.relativePath}`}`,
              folderName,
              entry,
            },
          });
        }
      }

      if (query) {
        for (const dh of diskFileHits) {
          const norm = normalizePathForDedup(dh.filePath);
          if (openPathSet.has(norm) || workspacePathSet.has(norm)) continue;
          filenameResults.push({
            score: dh.score,
            item: {
              kind: 'disk-file',
              key: `disk-file:${dh.filePath}`,
              hit: dh,
            },
          });
        }
      }

      filenameResults.sort((a, b) => b.score - a.score);
    }

    // 2. File content matches (Open docs instant + Full-disk Rust content search)
    if (query && (filterMode === 'all' || filterMode === 'content')) {
      const maxOpenContent = filterMode === 'content' ? 24 : 10;
      let openContentCount = 0;
      for (const doc of documents) {
        if (openContentCount >= maxOpenContent) break;
        const { hits } = searchOpenDocumentClean(
          doc,
          query,
          { caseSensitive: false, wholeWord: false, useRegex: false },
          filterMode === 'content' ? 4 : 2
        );
        for (const h of hits) {
          if (openContentCount >= maxOpenContent) break;
          contentResults.push({
            kind: 'open-content',
            key: `open-content:${doc.id}:${h.line}:${h.start}`,
            doc,
            hit: h,
          });
          openContentCount += 1;
        }
      }

      const maxDiskContent = filterMode === 'content' ? 28 : 14;
      let diskContentCount = 0;
      for (const dh of diskContentHits) {
        if (diskContentCount >= maxDiskContent) break;
        const norm = normalizePathForDedup(dh.filePath);
        if (openPathSet.has(norm)) continue;
        contentResults.push({
          kind: 'disk-content',
          key: `disk-content:${dh.filePath}:${dh.line}:${dh.colStart}`,
          hit: dh,
        });
        diskContentCount += 1;
      }
    }

    const maxFilename = filterMode === 'filename' ? 48 : query ? 24 : 36;
    return [
      ...filenameResults.slice(0, maxFilename).map((x) => x.item),
      ...contentResults,
    ];
  }, [
    activeDocId,
    commands,
    diskContentHits,
    diskFileHits,
    documents,
    filterMode,
    isCommandMode,
    query,
    workspaceFolders,
  ]);

  useEffect(() => {
    setActiveIdx(0);
  }, [rawInput, filterMode]);

  if (!open) return null;

  const safeIdx = items.length > 0 ? Math.min(activeIdx, items.length - 1) : 0;

  const activateItem = (item: FlatPaletteItem) => {
    onClose();
    if (item.kind === 'command') {
      item.item.run();
    } else if (item.kind === 'open-doc') {
      onSelectDoc(item.doc.id);
    } else if (item.kind === 'workspace-file') {
      onOpenWorkspaceEntry(item.entry);
    } else if (item.kind === 'disk-file') {
      onOpenDiskFile?.(item.hit.filePath);
    } else if (item.kind === 'open-content') {
      if (onSelectDocAtMatch) {
        onSelectDocAtMatch(item.hit);
      } else {
        onSelectDoc(item.doc.id);
      }
    } else if (item.kind === 'disk-content') {
      onOpenDiskFile?.(item.hit.filePath, item.hit.line);
    }
  };

  const firstContentIdx = items.findIndex(
    (item) => item.kind === 'open-content' || item.kind === 'disk-content'
  );
  const hasFilenameItems = items.some(
    (item) =>
      item.kind === 'open-doc' ||
      item.kind === 'workspace-file' ||
      item.kind === 'disk-file'
  );
  const isSearchingDisk = diskFilesLoading || diskContentLoading;

  const footerStatusText = (() => {
    if (!isNative) {
      return '浏览器模式 · 已打开文稿与工作区';
    }
    if (!diskSearchEnabled) {
      return '全盘索引已关闭 · 仅搜索工作区与已打开文稿';
    }
    if (diskIndexStatus?.state === 'scanning') {
      return `全盘索引扫描中 · 已索引 ${diskIndexStatus.indexedFiles.toLocaleString()} 文件`;
    }
    if (diskIndexStatus?.state === 'ready') {
      return `全盘索引 ${diskIndexStatus.indexedFiles.toLocaleString()} 文件 · ${formatMemoryBytes(diskIndexStatus.approxMemoryBytes)}`;
    }
    return '全盘搜索已启用 · 支持 ext:md 与内容匹配';
  })();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isCommandMode ? '命令面板' : '全局搜索文件与内容'}
      onClick={onClose}
      className="no-print fixed inset-0 z-50 bg-black/35 backdrop-blur-[1px] flex items-start justify-center pt-[9vh] px-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl rounded-2xl border border-hairline bg-surface shadow-2xl overflow-hidden flex flex-col max-h-[76vh]"
      >
        {/* Top search input row */}
        <div className="flex items-center gap-2 px-3.5 py-2.5 border-b border-hairline">
          {isCommandMode ? (
            <Terminal className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
          ) : (
            <Search className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
          )}
          <input
            ref={inputRef}
            type="text"
            value={rawInput}
            onChange={(e) => setRawInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'ArrowDown' && items.length > 0) {
                e.preventDefault();
                setActiveIdx((i) => (i + 1) % items.length);
              } else if (e.key === 'ArrowUp' && items.length > 0) {
                e.preventDefault();
                setActiveIdx((i) => (i - 1 + items.length) % items.length);
              } else if (e.key === 'Enter' && items[safeIdx]) {
                e.preventDefault();
                activateItem(items[safeIdx]);
              }
            }}
            placeholder={
              isNative && diskSearchEnabled
                ? '搜索全盘文件名、路径或文件内容（支持 ext:md），输入 > 唤起命令...'
                : '搜索文件名或文件内容，输入 > 唤起命令面板...'
            }
            className="flex-1 min-w-0 bg-transparent text-sm text-ink placeholder:text-ink-muted/60 focus:outline-none"
          />
          <button
            type="button"
            onClick={() =>
              setRawInput((prev) =>
                prev.trimStart().startsWith('>')
                  ? prev.replace(/^\s*>/, '')
                  : `>${prev}`
              )
            }
            title={isCommandMode ? '切换到文件与内容搜索' : '切换到命令模式 (>)'}
            className={`px-1.5 py-0.5 rounded text-[11px] border transition-colors cursor-pointer shrink-0 ${
              isCommandMode
                ? 'border-accent/40 bg-accent/10 text-accent font-medium'
                : 'border-hairline text-ink-muted hover:text-ink hover:bg-subtle'
            }`}
          >
            &gt; 命令
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭面板"
            className="w-6 h-6 rounded-md flex items-center justify-center text-ink-muted hover:text-ink hover:bg-subtle cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Sub-bar: scope segmented selector in file search mode */}
        {!isCommandMode && (
          <div className="px-3.5 py-1.5 border-b border-hairline/70 bg-canvas/35 flex items-center justify-between gap-2 text-[11px]">
            <div
              role="tablist"
              aria-label="搜索范围"
              className="inline-flex items-center gap-0.5 rounded-lg bg-subtle/70 p-0.5"
            >
              {(
                [
                  { id: 'all', label: '全部（文件名 + 内容）' },
                  { id: 'filename', label: '仅文件名' },
                  { id: 'content', label: '仅文件内容' },
                ] as const
              ).map((tab) => {
                const active = filterMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setFilterMode(tab.id)}
                    className={`px-2 py-0.5 rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-surface text-ink font-medium shadow-xs'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
            <span className="text-ink-muted truncate tabular-nums">
              {isSearchingDisk
                ? '正在检索磁盘...'
                : query
                  ? `${items.length} 条结果`
                  : '支持多关键词空格与 ext: 后缀过滤'}
            </span>
          </div>
        )}

        {/* Results list */}
        <div className="flex-1 overflow-y-auto p-1.5">
          {items.length === 0 ? (
            <div className="py-10 text-center text-xs text-ink-muted">
              {isCommandMode
                ? '未找到匹配命令'
                : isSearchingDisk
                  ? '正在检索全盘索引与文件内容...'
                  : query
                    ? `未找到与 “${query}” 匹配的文件或内容`
                    : '输入关键词即可快速搜索全盘文件名与文档内容'}
            </div>
          ) : (
            <div className="space-y-0.5">
              {items.map((entry, idx) => {
                const isSelected = idx === safeIdx;
                const showContentDivider =
                  !isCommandMode &&
                  filterMode === 'all' &&
                  hasFilenameItems &&
                  idx === firstContentIdx;

                const dividerEl = showContentDivider ? (
                  <div
                    key="divider-content"
                    className="px-3 pt-2.5 pb-1 mt-1 border-t border-hairline/70 text-[10px] font-medium text-ink-muted flex items-center justify-between"
                  >
                    <span>文件内容匹配</span>
                    {diskContentLoading && <span>扫描磁盘内容中...</span>}
                  </div>
                ) : null;

                if (entry.kind === 'command') {
                  return (
                    <button
                      key={entry.key}
                      type="button"
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={() => activateItem(entry)}
                      className={`w-full px-3 py-2 rounded-lg text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-subtle text-ink'
                          : 'text-ink-secondary hover:bg-subtle/60'
                      }`}
                    >
                      <div className="min-w-0 flex items-center gap-2.5">
                        <Command
                          className="w-3.5 h-3.5 text-ink-muted shrink-0"
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-ink truncate">
                            {entry.item.label}
                          </div>
                          {entry.item.description && (
                            <div className="text-[11px] text-ink-muted truncate">
                              {entry.item.description}
                            </div>
                          )}
                        </div>
                      </div>
                      {entry.item.shortcut && (
                        <kbd className="shrink-0 px-1.5 py-0.5 rounded border border-hairline bg-canvas text-[10px] font-code text-ink-muted">
                          {entry.item.shortcut}
                        </kbd>
                      )}
                    </button>
                  );
                }

                if (entry.kind === 'open-doc') {
                  const isActive = entry.doc.id === activeDocId;
                  return (
                    <button
                      key={entry.key}
                      type="button"
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={() => activateItem(entry)}
                      className={`w-full px-3 py-2 rounded-lg text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-subtle text-ink'
                          : 'text-ink-secondary hover:bg-subtle/60'
                      }`}
                    >
                      <div className="min-w-0 flex items-center gap-2.5">
                        <FileTypeIcon
                          kind={entry.doc.docKind}
                          fileName={entry.doc.filePath || entry.doc.title}
                          className="w-3.5 h-3.5 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-ink truncate flex items-center gap-1.5">
                            <span className="truncate">
                              {entry.doc.title || '无标题'}
                            </span>
                            {isActive && (
                              <span className="text-[10px] text-accent shrink-0">
                                · 当前
                              </span>
                            )}
                          </div>
                          {entry.doc.filePath && (
                            <div className="text-[11px] text-ink-muted truncate">
                              {entry.doc.filePath}
                            </div>
                          )}
                        </div>
                      </div>
                      <span className="text-[10px] text-ink-muted shrink-0 inline-flex items-center gap-1">
                        <FileText className="w-3 h-3" aria-hidden="true" />
                        <span>已打开</span>
                      </span>
                    </button>
                  );
                }

                if (entry.kind === 'workspace-file') {
                  return (
                    <button
                      key={entry.key}
                      type="button"
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={() => activateItem(entry)}
                      className={`w-full px-3 py-2 rounded-lg text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-subtle text-ink'
                          : 'text-ink-secondary hover:bg-subtle/60'
                      }`}
                    >
                      <div className="min-w-0 flex items-center gap-2.5">
                        <FileTypeIcon
                          fileName={entry.entry.name}
                          className="w-3.5 h-3.5 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-ink truncate">
                            {entry.entry.name}
                          </div>
                          <div className="text-[11px] text-ink-muted truncate">
                            {entry.folderName} / {entry.entry.relativePath}
                          </div>
                        </div>
                      </div>
                      <span className="text-[10px] text-ink-muted shrink-0 inline-flex items-center gap-1">
                        <FolderOpen className="w-3 h-3" aria-hidden="true" />
                        <span>工作区</span>
                      </span>
                    </button>
                  );
                }

                if (entry.kind === 'disk-file') {
                  return (
                    <button
                      key={entry.key}
                      type="button"
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={() => activateItem(entry)}
                      className={`w-full px-3 py-2 rounded-lg text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-subtle text-ink'
                          : 'text-ink-secondary hover:bg-subtle/60'
                      }`}
                    >
                      <div className="min-w-0 flex items-center gap-2.5">
                        <FileTypeIcon
                          fileName={entry.hit.fileName}
                          className="w-3.5 h-3.5 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-ink truncate">
                            {entry.hit.fileName}
                          </div>
                          <div className="text-[11px] text-ink-muted truncate">
                            {entry.hit.dirPath}
                          </div>
                        </div>
                      </div>
                      <span className="text-[10px] text-ink-muted shrink-0">
                        全盘
                      </span>
                    </button>
                  );
                }

                if (entry.kind === 'open-content') {
                  const snippet = extractMatchedSnippetWindow(
                    entry.hit.lineText,
                    entry.hit.colStart,
                    entry.hit.colEnd
                  );
                  return (
                    <React.Fragment key={entry.key}>
                      {dividerEl}
                      <button
                        type="button"
                        onMouseEnter={() => setActiveIdx(idx)}
                        onClick={() => activateItem(entry)}
                        className={`w-full px-3 py-2 rounded-lg text-left flex items-start justify-between gap-3 transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-subtle text-ink'
                            : 'text-ink-secondary hover:bg-subtle/60'
                        }`}
                      >
                        <div className="min-w-0 flex items-start gap-2.5 flex-1">
                          <FileTypeIcon
                            kind={entry.doc.docKind}
                            fileName={entry.doc.filePath || entry.doc.title}
                            className="w-3.5 h-3.5 shrink-0 mt-0.5"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-medium text-ink truncate flex items-center gap-1.5">
                              <span className="truncate">
                                {entry.doc.title || '无标题'}
                              </span>
                              <span className="font-code text-[10px] text-ink-muted tabular-nums shrink-0">
                                {entry.hit.locationLabel || `L${entry.hit.line}`}
                              </span>
                            </div>
                            <div className="text-[11px] font-code text-ink-secondary truncate mt-0.5">
                              {snippet.before}
                              <mark className="rounded px-0.5 bg-amber-300/45 text-ink">
                                {snippet.match}
                              </mark>
                              {snippet.after}
                            </div>
                          </div>
                        </div>
                        <span className="text-[10px] text-ink-muted shrink-0 mt-0.5">
                          已打开内容
                        </span>
                      </button>
                    </React.Fragment>
                  );
                }

                // disk-content
                const snippet = extractMatchedSnippetWindow(
                  entry.hit.lineText,
                  entry.hit.colStart,
                  entry.hit.colEnd
                );
                return (
                  <React.Fragment key={entry.key}>
                    {dividerEl}
                    <button
                      type="button"
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={() => activateItem(entry)}
                      className={`w-full px-3 py-2 rounded-lg text-left flex items-start justify-between gap-3 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-subtle text-ink'
                          : 'text-ink-secondary hover:bg-subtle/60'
                      }`}
                    >
                      <div className="min-w-0 flex items-start gap-2.5 flex-1">
                        <FileTypeIcon
                          fileName={entry.hit.fileName}
                          className="w-3.5 h-3.5 shrink-0 mt-0.5"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-medium text-ink truncate flex items-center gap-1.5">
                            <span className="truncate">{entry.hit.fileName}</span>
                            <span className="font-code text-[10px] text-ink-muted tabular-nums shrink-0">
                              L{entry.hit.line}
                            </span>
                            <span className="text-[10px] text-ink-muted/75 truncate">
                              {entry.hit.dirPath}
                            </span>
                          </div>
                          <div className="text-[11px] font-code text-ink-secondary truncate mt-0.5">
                            {snippet.before}
                            <mark className="rounded px-0.5 bg-amber-300/45 text-ink">
                              {snippet.match}
                            </mark>
                            {snippet.after}
                          </div>
                        </div>
                      </div>
                      <span className="text-[10px] text-ink-muted shrink-0 mt-0.5">
                        全盘内容
                      </span>
                    </button>
                  </React.Fragment>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-3.5 py-2 border-t border-hairline bg-canvas/50 flex items-center justify-between gap-3 text-[11px] text-ink-muted">
          <span className="truncate tabular-nums">
            {isCommandMode
              ? '↑↓ 移动 · Enter 执行 · Esc 关闭'
              : footerStatusText}
          </span>
          <div className="flex items-center gap-2.5 shrink-0">
            {!isCommandMode && onOpenDiskSearchSettings && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenDiskSearchSettings();
                }}
                className="inline-flex items-center gap-1 text-ink-secondary hover:text-accent transition-colors cursor-pointer"
              >
                <SlidersHorizontal className="w-3 h-3" aria-hidden="true" />
                <span>索引设置</span>
              </button>
            )}
            <span className="hidden sm:inline">↑↓ · Enter · Ctrl+Shift+F</span>
          </div>
        </div>
      </div>
    </div>
  );
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CaseSensitive,
  FolderOpen,
  Replace,
  Search,
  SlidersHorizontal,
  X,
} from './ThemedIcons';
import type { DocKind, MarkdownDocument } from '../types/editor';
import { getDocumentKind } from '../utils/docType';
import {
  isTauriNativeClient,
  searchDiskIndexContentNative,
  searchDiskIndexFilesNative,
  searchWorkspaceDiskFiles,
  type DiskWorkspaceSearchHit,
  type WorkspaceTreeEntry,
} from '../utils/localFileBridge';
import {
  extractMatchedSnippetWindow,
  formatMemoryBytes,
  normalizePathForDedup,
  scoreEverythingPathMatch,
  type DiskFileSearchHit,
  type DiskIndexStatus,
} from '../utils/diskSearch';
import {
  validateSearchRegex,
  type FindTextOptions,
} from '../utils/markdown';
import { searchOpenDocumentClean } from '../utils/multiFormatUtils';
import type { WorkspaceFolderState } from './Sidebar';
import { FileTypeIcon } from './FileTypeIcon';

export interface GlobalSearchHit {
  source: 'open' | 'disk';
  isFilenameMatch?: boolean;
  docId?: string;
  docKind?: DocKind;
  filePath?: string;
  docTitle: string;
  relativePath?: string;
  line: number;
  start: number;
  end: number;
  lineText: string;
  colStart: number;
  colEnd: number;
  locationLabel?: string;
  pageNumber?: number;
  chapterIndex?: number;
  sheetIndex?: number;
  sheetRow?: number;
  sheetCol?: number;
}

interface GlobalSearchModalProps {
  open: boolean;
  initialQuery?: string;
  documents: MarkdownDocument[];
  activeDocId: string;
  workspaceFolders?: WorkspaceFolderState[];
  workspaceRootPaths?: string[];
  diskSearchEnabled?: boolean;
  diskIndexStatus?: DiskIndexStatus | null;
  onClose: () => void;
  onSelectHit: (hit: GlobalSearchHit) => void;
  onBatchReplaceOpenDocs?: (
    query: string,
    replacement: string,
    options: FindTextOptions
  ) => void;
  onOpenDiskSearchSettings?: () => void;
}

function flattenWorkspaceEntries(
  entries: WorkspaceTreeEntry[],
  folderName: string,
  out: Array<{ folderName: string; entry: WorkspaceTreeEntry }>
): void {
  for (const e of entries) {
    if (e.isDir) {
      if (e.children) flattenWorkspaceEntries(e.children, folderName, out);
    } else {
      out.push({ folderName, entry: e });
    }
  }
}

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  open,
  initialQuery,
  documents,
  activeDocId,
  workspaceFolders = [],
  workspaceRootPaths = [],
  diskSearchEnabled = true,
  diskIndexStatus = null,
  onClose,
  onSelectHit,
  onBatchReplaceOpenDocs,
  onOpenDiskSearchSettings,
}) => {
  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const [showReplace, setShowReplace] = useState(false);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [useRegex, setUseRegex] = useState(false);
  const [scope, setScope] = useState<'disk' | 'workspace'>(() =>
    isTauriNativeClient() && diskSearchEnabled ? 'disk' : 'workspace'
  );
  const [activeIdx, setActiveIdx] = useState(0);
  const [diskContentHits, setDiskContentHits] = useState<DiskWorkspaceSearchHit[]>([]);
  const [diskFileHits, setDiskFileHits] = useState<DiskFileSearchHit[]>([]);
  const [diskLoading, setDiskLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const isNative = isTauriNativeClient();
  const useFullDisk = isNative && diskSearchEnabled && scope === 'disk';

  useEffect(() => {
    if (!open) return;
    if (typeof initialQuery === 'string' && initialQuery.length > 0) {
      setQuery(initialQuery);
    }
    setScope(isNative && diskSearchEnabled ? 'disk' : 'workspace');
    setActiveIdx(0);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
  }, [diskSearchEnabled, initialQuery, isNative, open]);

  const regexError = useMemo(
    () => validateSearchRegex(query, useRegex),
    [query, useRegex]
  );

  // Full-disk filename search (fast, Everything-style)
  useEffect(() => {
    if (!open || !query.trim() || !useFullDisk) {
      setDiskFileHits([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void searchDiskIndexFilesNative(query.trim(), 24).then((res) => {
        if (cancelled) return;
        setDiskFileHits(res);
      });
    }, 60);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, query, useFullDisk]);

  // Disk-level content search (full-disk index OR workspace-only)
  useEffect(() => {
    if (
      !open ||
      !query.trim() ||
      useRegex ||
      wholeWord ||
      (!useFullDisk && workspaceRootPaths.length === 0)
    ) {
      setDiskContentHits([]);
      setDiskLoading(false);
      return;
    }
    let cancelled = false;
    setDiskLoading(true);
    const timer = window.setTimeout(() => {
      if (useFullDisk) {
        void searchDiskIndexContentNative({
          query,
          caseSensitive,
          limit: 90,
          extraRoots: workspaceRootPaths,
        }).then((res) => {
          if (cancelled) return;
          setDiskContentHits(
            res.map((r) => ({
              filePath: r.filePath,
              fileName: r.fileName,
              relativePath: r.dirPath,
              line: r.line,
              lineText: r.lineText,
              colStart: r.colStart,
              colEnd: r.colEnd,
            }))
          );
          setDiskLoading(false);
        });
      } else {
        void searchWorkspaceDiskFiles(workspaceRootPaths, query, caseSensitive).then(
          (res) => {
            if (cancelled) return;
            setDiskContentHits(res);
            setDiskLoading(false);
          }
        );
      }
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    caseSensitive,
    open,
    query,
    useFullDisk,
    useRegex,
    wholeWord,
    workspaceRootPaths,
  ]);

  const { filenameHits, openGroups, diskGroups, flatHits, totalCount } = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed || regexError) {
      return {
        filenameHits: [] as GlobalSearchHit[],
        openGroups: [] as Array<{ doc: MarkdownDocument; hits: GlobalSearchHit[] }>,
        diskGroups: [] as Array<{
          filePath: string;
          fileName: string;
          relativePath: string;
          hits: GlobalSearchHit[];
        }>,
        flatHits: [] as GlobalSearchHit[],
        totalCount: 0,
      };
    }

    const openPathSet = new Set<string>();
    for (const doc of documents) {
      if (doc.filePath) {
        openPathSet.add(normalizePathForDedup(doc.filePath));
      }
    }

    // 1. Filename matches (open docs + workspace files + full-disk index)
    const scoredFilenameHits: Array<{ score: number; hit: GlobalSearchHit }> = [];
    const seenFilenamePaths = new Set<string>();

    for (const doc of documents) {
      const title = doc.title || '无标题';
      const fullPath = doc.filePath || title;
      const score = scoreEverythingPathMatch(title, fullPath, trimmed);
      if (score > 0) {
        if (doc.filePath) {
          seenFilenamePaths.add(normalizePathForDedup(doc.filePath));
        }
        scoredFilenameHits.push({
          score: score + 20,
          hit: {
            source: 'open',
            isFilenameMatch: true,
            docId: doc.id,
            docKind: doc.docKind,
            filePath: doc.filePath,
            docTitle: title,
            relativePath: doc.filePath || '已打开文稿',
            line: 0,
            start: 0,
            end: 0,
            lineText: '',
            colStart: 0,
            colEnd: 0,
          },
        });
      }
    }

    const wsEntries: Array<{ folderName: string; entry: WorkspaceTreeEntry }> = [];
    for (const folder of workspaceFolders) {
      flattenWorkspaceEntries(folder.entries, folder.folderName, wsEntries);
    }
    for (const { folderName, entry } of wsEntries) {
      if (!entry.fullPath) continue;
      const norm = normalizePathForDedup(entry.fullPath);
      if (openPathSet.has(norm) || seenFilenamePaths.has(norm)) continue;
      const score = scoreEverythingPathMatch(
        entry.name,
        entry.fullPath,
        trimmed
      );
      if (score > 0) {
        seenFilenamePaths.add(norm);
        scoredFilenameHits.push({
          score: score + 8,
          hit: {
            source: 'disk',
            isFilenameMatch: true,
            filePath: entry.fullPath,
            docTitle: entry.name,
            relativePath: `${folderName} / ${entry.relativePath}`,
            line: 0,
            start: 0,
            end: 0,
            lineText: '',
            colStart: 0,
            colEnd: 0,
          },
        });
      }
    }

    for (const df of diskFileHits) {
      const norm = normalizePathForDedup(df.filePath);
      if (openPathSet.has(norm) || seenFilenamePaths.has(norm)) continue;
      seenFilenamePaths.add(norm);
      scoredFilenameHits.push({
        score: df.score,
        hit: {
          source: 'disk',
          isFilenameMatch: true,
          filePath: df.filePath,
          docTitle: df.fileName,
          relativePath: df.dirPath,
          line: 0,
          start: 0,
          end: 0,
          lineText: '',
          colStart: 0,
          colEnd: 0,
        },
      });
    }

    scoredFilenameHits.sort((a, b) => b.score - a.score);
    const fnHits = scoredFilenameHits.slice(0, 16).map((x) => x.hit);

    // 2. Content matches (open docs + disk content)
    const groupedOpen: Array<{ doc: MarkdownDocument; hits: GlobalSearchHit[] }> = [];
    const flat: GlobalSearchHit[] = [...fnHits];
    let total = fnHits.length;
    const MAX_PER_DOC = 20;
    const MAX_TOTAL = 140;

    for (const doc of documents) {
      const remaining = Math.max(0, MAX_TOTAL - flat.length);
      if (remaining === 0) break;
      const { totalMatches, hits: cleanHits } = searchOpenDocumentClean(
        doc,
        query,
        {
          caseSensitive,
          wholeWord,
          useRegex,
        },
        Math.min(MAX_PER_DOC, remaining)
      );
      if (totalMatches === 0 || cleanHits.length === 0) continue;
      total += totalMatches;
      const docHits: GlobalSearchHit[] = [];
      for (const ch of cleanHits) {
        const hit: GlobalSearchHit = {
          source: 'open',
          docId: ch.docId,
          docKind: ch.docKind,
          filePath: ch.filePath,
          docTitle: ch.docTitle,
          line: ch.line,
          start: ch.start,
          end: ch.end,
          lineText: ch.lineText,
          colStart: ch.colStart,
          colEnd: ch.colEnd,
          locationLabel: ch.locationLabel,
          pageNumber: ch.pageNumber,
          chapterIndex: ch.chapterIndex,
          sheetIndex: ch.sheetIndex,
          sheetRow: ch.sheetRow,
          sheetCol: ch.sheetCol,
        };
        docHits.push(hit);
        flat.push(hit);
      }
      if (docHits.length > 0) {
        groupedOpen.push({ doc, hits: docHits });
      }
    }

    const diskMap = new Map<
      string,
      {
        filePath: string;
        fileName: string;
        relativePath: string;
        hits: GlobalSearchHit[];
      }
    >();
    for (const dh of diskContentHits) {
      if (flat.length >= MAX_TOTAL) break;
      const norm = normalizePathForDedup(dh.filePath);
      if (openPathSet.has(norm)) continue;
      let grp = diskMap.get(norm);
      if (!grp) {
        grp = {
          filePath: dh.filePath,
          fileName: dh.fileName,
          relativePath: dh.relativePath,
          hits: [],
        };
        diskMap.set(norm, grp);
      }
      const hit: GlobalSearchHit = {
        source: 'disk',
        filePath: dh.filePath,
        docTitle: dh.fileName,
        relativePath: dh.relativePath,
        line: dh.line,
        start: 0,
        end: 0,
        lineText: dh.lineText,
        colStart: dh.colStart,
        colEnd: dh.colEnd,
      };
      grp.hits.push(hit);
      flat.push(hit);
      total += 1;
    }

    return {
      filenameHits: fnHits,
      openGroups: groupedOpen,
      diskGroups: Array.from(diskMap.values()),
      flatHits: flat,
      totalCount: total,
    };
  }, [
    caseSensitive,
    diskContentHits,
    diskFileHits,
    documents,
    query,
    regexError,
    useRegex,
    wholeWord,
    workspaceFolders,
  ]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query, caseSensitive, wholeWord, useRegex, scope]);

  if (!open) return null;

  const openMarkdownCount = openGroups.filter(
    (g) => getDocumentKind(g.doc) === 'markdown'
  ).length;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (flatHits.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => (i + 1) % flatHits.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => (i - 1 + flatHits.length) % flatHits.length);
    } else if (e.key === 'Enter' && document.activeElement === inputRef.current) {
      e.preventDefault();
      const target = flatHits[Math.min(activeIdx, flatHits.length - 1)];
      if (target) {
        onSelectHit(target);
      }
    }
  };

  let runningFlatIndex = -1;

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-black/35 flex items-start justify-center pt-[9vh] px-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="跨文稿与全盘全局搜索"
        onKeyDown={handleKeyDown}
        className="w-full max-w-2xl max-h-[78vh] rounded-2xl bg-surface border border-hairline text-ink flex flex-col overflow-hidden shadow-xl"
      >
        <div className="px-4 py-3 border-b border-hairline space-y-2">
          <div className="flex items-center gap-1.5">
            <Search className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                useFullDisk
                  ? '全盘检索文件名与文件内容（Everything 索引加速）...'
                  : workspaceRootPaths.length > 0
                    ? `检索已打开文稿及 ${workspaceRootPaths.length} 个工作区的文件名与内容...`
                    : `检索全部 ${documents.length} 篇已打开文稿的文件名与内容...`
              }
              className="flex-1 min-w-0 bg-transparent text-sm text-ink placeholder:text-ink-muted/60 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setCaseSensitive((p) => !p)}
              aria-pressed={caseSensitive}
              title="区分大小写"
              className={`p-1.5 rounded-md border text-xs transition-colors cursor-pointer ${
                caseSensitive
                  ? 'border-accent/40 bg-subtle text-accent'
                  : 'border-transparent text-ink-muted hover:text-ink hover:bg-hover'
              }`}
            >
              <CaseSensitive className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setWholeWord((p) => !p)}
              aria-pressed={wholeWord}
              title="全词匹配"
              className={`px-1.5 py-1 rounded-md border text-[11px] font-semibold transition-colors cursor-pointer ${
                wholeWord
                  ? 'border-accent/40 bg-subtle text-accent'
                  : 'border-transparent text-ink-muted hover:text-ink hover:bg-hover'
              }`}
            >
              \b
            </button>
            <button
              type="button"
              onClick={() => setUseRegex((p) => !p)}
              aria-pressed={useRegex}
              title="使用正则表达式"
              className={`px-1.5 py-1 rounded-md border text-[11px] font-code font-semibold transition-colors cursor-pointer ${
                useRegex
                  ? 'border-accent/40 bg-subtle text-accent'
                  : 'border-transparent text-ink-muted hover:text-ink hover:bg-hover'
              }`}
            >
              .*
            </button>
            {onBatchReplaceOpenDocs && (
              <button
                type="button"
                onClick={() => setShowReplace((p) => !p)}
                aria-pressed={showReplace}
                title="跨文稿批量替换（已打开 Markdown）"
                className={`p-1.5 rounded-md border text-xs transition-colors cursor-pointer ${
                  showReplace
                    ? 'border-accent/40 bg-subtle text-accent'
                    : 'border-transparent text-ink-muted hover:text-ink hover:bg-hover'
                }`}
              >
                <Replace className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭全局搜索"
              className="p-1.5 rounded-md text-ink-muted hover:text-ink hover:bg-hover cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Scope switcher row on desktop */}
          {isNative && (
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <div className="inline-flex items-center gap-0.5 rounded-lg bg-subtle/70 p-0.5">
                <button
                  type="button"
                  disabled={!diskSearchEnabled}
                  onClick={() => setScope('disk')}
                  className={`px-2 py-0.5 rounded-md transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                    useFullDisk
                      ? 'bg-surface text-ink font-medium shadow-xs'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  全盘索引
                </button>
                <button
                  type="button"
                  onClick={() => setScope('workspace')}
                  className={`px-2 py-0.5 rounded-md transition-colors cursor-pointer ${
                    !useFullDisk
                      ? 'bg-surface text-ink font-medium shadow-xs'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  仅当前工作区
                </button>
              </div>
              <div className="flex items-center gap-2 text-ink-muted truncate">
                {useFullDisk && diskIndexStatus?.state === 'ready' && (
                  <span className="tabular-nums truncate">
                    {diskIndexStatus.indexedFiles.toLocaleString()} 文件 ·{' '}
                    {formatMemoryBytes(diskIndexStatus.approxMemoryBytes)}
                  </span>
                )}
                {useFullDisk && diskIndexStatus?.state === 'scanning' && (
                  <span className="tabular-nums">
                    索引扫描中 ({diskIndexStatus.indexedFiles.toLocaleString()})...
                  </span>
                )}
                {onOpenDiskSearchSettings && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenDiskSearchSettings();
                    }}
                    className="inline-flex items-center gap-1 text-ink-secondary hover:text-accent transition-colors cursor-pointer shrink-0"
                  >
                    <SlidersHorizontal className="w-3 h-3" aria-hidden="true" />
                    <span>索引设置</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {regexError && (
            <div className="text-[11px] text-rose-600 dark:text-rose-400">
              正则语法错误：{regexError}
            </div>
          )}

          {showReplace && onBatchReplaceOpenDocs && (
            <div className="flex items-center gap-2 pt-1">
              <input
                type="text"
                value={replacement}
                onChange={(e) => setReplacement(e.target.value)}
                placeholder="批量替换为（作用于已打开的 Markdown 文稿）..."
                className="flex-1 min-w-0 h-8 rounded-lg border border-hairline bg-canvas px-2.5 text-xs text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent/60"
              />
              <button
                type="button"
                disabled={!query.trim() || Boolean(regexError) || openMarkdownCount === 0}
                onClick={() =>
                  onBatchReplaceOpenDocs(query, replacement, {
                    caseSensitive,
                    wholeWord,
                    useRegex,
                  })
                }
                className="h-8 px-3 rounded-lg bg-accent text-white text-xs font-medium hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition-opacity cursor-pointer shrink-0"
              >
                替换 {openMarkdownCount} 篇已打开文稿
              </button>
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-3 text-xs">
          {!query.trim() ? (
            <p className="py-10 text-center text-ink-muted">
              输入关键词，同时匹配文件名与文档内容；支持全盘索引、工作区检索、区分大小写、全词与正则
            </p>
          ) : flatHits.length === 0 ? (
            <p className="py-10 text-center text-ink-muted">
              {diskLoading
                ? '正在扫描磁盘文件内容...'
                : `未找到与 “${query}” 匹配的文件名或内容`}
            </p>
          ) : (
            <>
              {/* 1. Filename matches section */}
              {filenameHits.length > 0 && (
                <div className="space-y-1">
                  <div className="px-2 py-1 flex items-center justify-between text-[11px] text-ink-muted">
                    <span className="font-medium text-ink-secondary">
                      文件名匹配
                    </span>
                    <span className="tabular-nums">{filenameHits.length} 个文件</span>
                  </div>
                  <div className="space-y-0.5">
                    {filenameHits.map((hit, idx) => {
                      runningFlatIndex += 1;
                      const myIdx = runningFlatIndex;
                      const active = myIdx === activeIdx;
                      return (
                        <button
                          key={`fn-${hit.filePath || hit.docId}-${idx}`}
                          type="button"
                          onMouseEnter={() => setActiveIdx(myIdx)}
                          onClick={() => onSelectHit(hit)}
                          className={`w-full px-2.5 py-1.5 rounded-lg text-left flex items-center justify-between gap-2.5 transition-colors cursor-pointer ${
                            active
                              ? 'bg-subtle text-ink'
                              : 'text-ink-secondary hover:bg-hover/60'
                          }`}
                        >
                          <div className="min-w-0 flex items-center gap-2">
                            <FileTypeIcon
                              kind={hit.docKind}
                              fileName={hit.filePath || hit.docTitle}
                              className="w-3.5 h-3.5 shrink-0"
                            />
                            <span className="text-xs font-medium text-ink truncate">
                              {hit.docTitle}
                            </span>
                            {hit.relativePath && (
                              <span className="text-[10px] text-ink-muted truncate">
                                {hit.relativePath}
                              </span>
                            )}
                          </div>
                          <span className="text-[10px] text-ink-muted shrink-0">
                            {hit.source === 'open' ? '已打开' : '文件'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 2. Open document content matches */}
              {openGroups.map(({ doc, hits }) => (
                <div
                  key={doc.id}
                  className={`space-y-1 ${
                    filenameHits.length > 0 ? 'pt-2 border-t border-hairline/70' : ''
                  }`}
                >
                  <div className="px-2 py-1 flex items-center justify-between text-[11px] text-ink-muted">
                    <span className="inline-flex items-center gap-1.5 font-medium text-ink-secondary truncate">
                      <FileTypeIcon
                        kind={doc.docKind}
                        fileName={doc.filePath || doc.title}
                        className="w-3.5 h-3.5 shrink-0"
                      />
                      <span className="truncate">{doc.title || '无标题'}</span>
                      {doc.id === activeDocId && (
                        <span className="text-[10px] text-accent">· 当前</span>
                      )}
                    </span>
                    <span className="tabular-nums shrink-0">{hits.length} 处</span>
                  </div>
                  <div className="space-y-0.5">
                    {hits.map((hit, idx) => {
                      runningFlatIndex += 1;
                      const myIdx = runningFlatIndex;
                      const active = myIdx === activeIdx;
                      const snippet = extractMatchedSnippetWindow(
                        hit.lineText,
                        hit.colStart,
                        hit.colEnd
                      );
                      return (
                        <button
                          key={`${hit.docId}-${hit.start}-${idx}`}
                          type="button"
                          onMouseEnter={() => setActiveIdx(myIdx)}
                          onClick={() => onSelectHit(hit)}
                          className={`w-full px-2.5 py-1.5 rounded-lg text-left flex items-baseline gap-2.5 transition-colors cursor-pointer ${
                            active
                              ? 'bg-subtle text-ink'
                              : 'text-ink-secondary hover:bg-hover/60'
                          }`}
                        >
                          <span
                            title={hit.locationLabel || `L${hit.line}`}
                            className="font-code text-[10px] text-ink-muted tabular-nums shrink-0 min-w-[44px] max-w-[110px] truncate"
                          >
                            {hit.locationLabel || `L${hit.line}`}
                          </span>
                          <span className="font-code text-xs truncate">
                            {snippet.before}
                            <mark className="rounded px-0.5 bg-amber-300/45 text-ink">
                              {snippet.match}
                            </mark>
                            {snippet.after}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

              {/* 3. Disk file content matches */}
              {diskGroups.length > 0 && (
                <div className="pt-2 border-t border-hairline/80 space-y-2">
                  <div className="px-2 text-[10px] font-medium text-ink-muted inline-flex items-center gap-1">
                    <FolderOpen className="w-3 h-3" aria-hidden="true" />
                    <span>
                      {useFullDisk ? '全盘索引文件内容匹配' : '磁盘工作区未打开文件'}
                    </span>
                  </div>
                  {diskGroups.map((grp) => (
                    <div key={grp.filePath} className="space-y-1">
                      <div className="px-2 py-1 flex items-center justify-between text-[11px] text-ink-muted">
                        <span className="inline-flex items-center gap-1.5 font-medium text-ink-secondary truncate">
                          <FileTypeIcon
                            fileName={grp.filePath}
                            className="w-3.5 h-3.5 shrink-0"
                          />
                          <span className="truncate">{grp.fileName}</span>
                          <span className="text-[10px] text-ink-muted/75 truncate">
                            {grp.relativePath}
                          </span>
                        </span>
                        <span className="tabular-nums shrink-0">
                          {grp.hits.length} 处
                        </span>
                      </div>
                      <div className="space-y-0.5">
                        {grp.hits.map((hit, idx) => {
                          runningFlatIndex += 1;
                          const myIdx = runningFlatIndex;
                          const active = myIdx === activeIdx;
                          const snippet = extractMatchedSnippetWindow(
                            hit.lineText,
                            hit.colStart,
                            hit.colEnd
                          );
                          return (
                            <button
                              key={`${grp.filePath}-${hit.line}-${idx}`}
                              type="button"
                              onMouseEnter={() => setActiveIdx(myIdx)}
                              onClick={() => onSelectHit(hit)}
                              className={`w-full px-2.5 py-1.5 rounded-lg text-left flex items-baseline gap-2.5 transition-colors cursor-pointer ${
                                active
                                  ? 'bg-subtle text-ink'
                                  : 'text-ink-secondary hover:bg-hover/60'
                              }`}
                            >
                              <span className="font-code text-[10px] text-ink-muted tabular-nums shrink-0 w-9">
                                L{hit.line}
                              </span>
                              <span className="font-code text-xs truncate">
                                {snippet.before}
                                <mark className="rounded px-0.5 bg-amber-300/45 text-ink">
                                  {snippet.match}
                                </mark>
                                {snippet.after}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        {query.trim() && (flatHits.length > 0 || diskLoading) && (
          <div className="px-4 py-2 border-t border-hairline flex items-center justify-between text-[11px] text-ink-muted select-none">
            <span className="tabular-nums">
              共匹配 {totalCount} 处（{filenameHits.length} 个文件名 ·{' '}
              {openGroups.length + diskGroups.length} 个内容文件）
              {diskLoading ? ' · 扫描磁盘中...' : ''}
            </span>
            <span>↑↓ 选择 · Enter 跳转 · Esc 关闭</span>
          </div>
        )}
      </div>
    </div>
  );
};

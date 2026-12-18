import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CaseSensitive, FolderOpen, Replace, Search, X } from './ThemedIcons';
import type { DocKind, MarkdownDocument } from '../types/editor';
import { getDocumentKind } from '../utils/docType';
import {
  searchWorkspaceDiskFiles,
  type DiskWorkspaceSearchHit,
} from '../utils/localFileBridge';
import {
  validateSearchRegex,
  type FindTextOptions,
} from '../utils/markdown';
import { searchOpenDocumentClean } from '../utils/multiFormatUtils';
import { FileTypeIcon } from './FileTypeIcon';

export interface GlobalSearchHit {
  source: 'open' | 'disk';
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
  workspaceRootPaths?: string[];
  onClose: () => void;
  onSelectHit: (hit: GlobalSearchHit) => void;
  onBatchReplaceOpenDocs?: (
    query: string,
    replacement: string,
    options: FindTextOptions
  ) => void;
}

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  open,
  initialQuery,
  documents,
  activeDocId,
  workspaceRootPaths = [],
  onClose,
  onSelectHit,
  onBatchReplaceOpenDocs,
}) => {
  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const [showReplace, setShowReplace] = useState(false);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [useRegex, setUseRegex] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const [diskHits, setDiskHits] = useState<DiskWorkspaceSearchHit[]>([]);
  const [diskLoading, setDiskLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    if (typeof initialQuery === 'string' && initialQuery.length > 0) {
      setQuery(initialQuery);
    }
    setActiveIdx(0);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
  }, [initialQuery, open]);

  const regexError = useMemo(
    () => validateSearchRegex(query, useRegex),
    [query, useRegex]
  );

  // Disk-level workspace search in desktop client (debounced)
  useEffect(() => {
    if (!open || !query.trim() || workspaceRootPaths.length === 0 || useRegex || wholeWord) {
      setDiskHits([]);
      setDiskLoading(false);
      return;
    }
    let cancelled = false;
    setDiskLoading(true);
    const timer = window.setTimeout(() => {
      void searchWorkspaceDiskFiles(workspaceRootPaths, query, caseSensitive).then(
        (res) => {
          if (cancelled) return;
          setDiskHits(res);
          setDiskLoading(false);
        }
      );
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [caseSensitive, open, query, useRegex, wholeWord, workspaceRootPaths]);

  const { openGroups, diskGroups, flatHits, totalCount } = useMemo(() => {
    if (!query.trim() || regexError) {
      return {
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

    const groupedOpen: Array<{ doc: MarkdownDocument; hits: GlobalSearchHit[] }> = [];
    const flat: GlobalSearchHit[] = [];
    const openPathSet = new Set<string>();
    let total = 0;
    const MAX_PER_DOC = 20;
    const MAX_TOTAL = 120;

    for (const doc of documents) {
      if (doc.filePath) {
        openPathSet.add(doc.filePath.replace(/\\/g, '/').toLowerCase());
      }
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

    // Merge un-opened disk workspace hits
    const diskMap = new Map<
      string,
      {
        filePath: string;
        fileName: string;
        relativePath: string;
        hits: GlobalSearchHit[];
      }
    >();
    for (const dh of diskHits) {
      if (flat.length >= MAX_TOTAL) break;
      const norm = dh.filePath.replace(/\\/g, '/').toLowerCase();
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
      openGroups: groupedOpen,
      diskGroups: Array.from(diskMap.values()),
      flatHits: flat,
      totalCount: total,
    };
  }, [caseSensitive, diskHits, documents, query, regexError, useRegex, wholeWord]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query, caseSensitive, wholeWord, useRegex]);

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
      className="no-print fixed inset-0 z-50 bg-black/35 flex items-start justify-center pt-[10vh] px-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="跨文稿与工作区全局搜索"
        onKeyDown={handleKeyDown}
        className="w-full max-w-2xl max-h-[75vh] rounded-2xl bg-surface border border-hairline text-ink flex flex-col overflow-hidden shadow-xl"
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
                workspaceRootPaths.length > 0
                  ? `搜索已打开文稿及 ${workspaceRootPaths.length} 个磁盘工作区...`
                  : `搜索全部 ${documents.length} 篇已打开文稿...`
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
              输入关键词，支持跨标签页与本地磁盘工作区全库检索，支持区分大小写、全词与正则
            </p>
          ) : flatHits.length === 0 ? (
            <p className="py-10 text-center text-ink-muted">
              {diskLoading
                ? '正在扫描工作区磁盘文件...'
                : `未找到与 “${query}” 匹配的内容`}
            </p>
          ) : (
            <>
              {openGroups.map(({ doc, hits }) => (
                <div key={doc.id} className="space-y-1">
                  <div className="px-2 py-1 flex items-center justify-between text-[11px] text-ink-muted">
                    <span className="inline-flex items-center gap-1.5 font-medium text-ink-secondary truncate">
                      <FileTypeIcon
                        kind={doc.docKind}
                        fileName={doc.filePath || doc.title}
                        className="w-3.5 h-3.5 shrink-0"
                      />
                      <span className="truncate">{doc.title || '无标题'}</span>
                      {doc.id === activeDocId && (
                        <span className="px-1.5 py-0.2 rounded bg-subtle text-[10px]">
                          当前
                        </span>
                      )}
                    </span>
                    <span className="tabular-nums shrink-0">{hits.length} 处</span>
                  </div>
                  <div className="space-y-0.5">
                    {hits.map((hit, idx) => {
                      runningFlatIndex += 1;
                      const myIdx = runningFlatIndex;
                      const active = myIdx === activeIdx;
                      const before = hit.lineText.slice(0, hit.colStart);
                      const matchText = hit.lineText.slice(hit.colStart, hit.colEnd);
                      const after = hit.lineText.slice(hit.colEnd);
                      const clippedBefore =
                        before.length > 28 ? `...${before.slice(-26)}` : before;
                      return (
                        <button
                          key={`${hit.docId}-${hit.start}-${idx}`}
                          type="button"
                          onMouseEnter={() => setActiveIdx(myIdx)}
                          onClick={() => onSelectHit(hit)}
                          className={`w-full px-2.5 py-1.5 rounded-lg text-left flex items-baseline gap-2.5 transition-colors cursor-pointer ${
                            active ? 'bg-subtle text-ink' : 'text-ink-secondary hover:bg-hover/60'
                          }`}
                        >
                          <span
                            title={hit.locationLabel || `L${hit.line}`}
                            className="font-code text-[10px] text-ink-muted tabular-nums shrink-0 min-w-[44px] max-w-[110px] truncate"
                          >
                            {hit.locationLabel || `L${hit.line}`}
                          </span>
                          <span className="font-code text-xs truncate">
                            {clippedBefore}
                            <mark className="rounded px-0.5 bg-amber-300/45 text-ink">
                              {matchText}
                            </mark>
                            {after}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

              {diskGroups.length > 0 && (
                <div className="pt-2 border-t border-hairline/80 space-y-2">
                  <div className="px-2 text-[10px] font-medium text-ink-muted inline-flex items-center gap-1">
                    <FolderOpen className="w-3 h-3" aria-hidden="true" />
                    <span>磁盘工作区未打开文件</span>
                  </div>
                  {diskGroups.map((grp) => (
                    <div key={grp.filePath} className="space-y-1">
                      <div className="px-2 py-1 flex items-center justify-between text-[11px] text-ink-muted">
                        <span className="inline-flex items-center gap-1.5 font-medium text-ink-secondary truncate">
                          <FileTypeIcon fileName={grp.filePath} className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{grp.fileName}</span>
                          <span className="text-[10px] text-ink-muted/75 truncate">
                            {grp.relativePath}
                          </span>
                        </span>
                        <span className="tabular-nums shrink-0">{grp.hits.length} 处</span>
                      </div>
                      <div className="space-y-0.5">
                        {grp.hits.map((hit, idx) => {
                          runningFlatIndex += 1;
                          const myIdx = runningFlatIndex;
                          const active = myIdx === activeIdx;
                          const before = hit.lineText.slice(0, hit.colStart);
                          const matchText = hit.lineText.slice(hit.colStart, hit.colEnd);
                          const after = hit.lineText.slice(hit.colEnd);
                          const clippedBefore =
                            before.length > 28 ? `...${before.slice(-26)}` : before;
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
                                {clippedBefore}
                                <mark className="rounded px-0.5 bg-amber-300/45 text-ink">
                                  {matchText}
                                </mark>
                                {after}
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
            <span>
              共匹配 {totalCount} 处（{openGroups.length + diskGroups.length} 个文件）
              {diskLoading ? ' · 扫描工作区中...' : ''}
            </span>
            <span>↑↓ 选择 · Enter 跳转 · Esc 关闭</span>
          </div>
        )}
      </div>
    </div>
  );
};

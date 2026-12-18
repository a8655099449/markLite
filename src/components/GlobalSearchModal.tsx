import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CaseSensitive, Search, X } from 'lucide-react';
import type { MarkdownDocument } from '../types/editor';
import { findTextMatches } from '../utils/markdown';
import { FileTypeIcon } from './FileTypeIcon';

export interface GlobalSearchHit {
  docId: string;
  docTitle: string;
  line: number;
  start: number;
  end: number;
  lineText: string;
  colStart: number;
  colEnd: number;
}

interface GlobalSearchModalProps {
  open: boolean;
  documents: MarkdownDocument[];
  activeDocId: string;
  onClose: () => void;
  onSelectHit: (hit: GlobalSearchHit) => void;
}

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  open,
  documents,
  activeDocId,
  onClose,
  onSelectHit,
}) => {
  const [query, setQuery] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setActiveIdx(0);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
  }, [open]);

  const { groups, flatHits, totalCount } = useMemo(() => {
    if (!query.trim()) {
      return {
        groups: [] as Array<{ doc: MarkdownDocument; hits: GlobalSearchHit[] }>,
        flatHits: [] as GlobalSearchHit[],
        totalCount: 0,
      };
    }

    const grouped: Array<{ doc: MarkdownDocument; hits: GlobalSearchHit[] }> = [];
    const flat: GlobalSearchHit[] = [];
    let total = 0;
    const MAX_PER_DOC = 20;
    const MAX_TOTAL = 80;

    for (const doc of documents) {
      const matches = findTextMatches(doc.content, query, { caseSensitive });
      if (matches.length === 0) continue;
      total += matches.length;
      const docHits: GlobalSearchHit[] = [];
      for (const m of matches.slice(0, MAX_PER_DOC)) {
        if (flat.length >= MAX_TOTAL) break;
        const lineStart = doc.content.lastIndexOf('\n', Math.max(0, m.start - 1)) + 1;
        const nextNl = doc.content.indexOf('\n', m.start);
        const lineEnd = nextNl === -1 ? doc.content.length : nextNl;
        const lineNum = doc.content.slice(0, lineStart).split('\n').length;
        const hit: GlobalSearchHit = {
          docId: doc.id,
          docTitle: doc.title || '无标题',
          line: lineNum,
          start: m.start,
          end: m.end,
          lineText: doc.content.slice(lineStart, lineEnd),
          colStart: m.start - lineStart,
          colEnd: Math.min(lineEnd - lineStart, m.end - lineStart),
        };
        docHits.push(hit);
        flat.push(hit);
      }
      if (docHits.length > 0) {
        grouped.push({ doc, hits: docHits });
      }
    }

    return { groups: grouped, flatHits: flat, totalCount: total };
  }, [caseSensitive, documents, query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query, caseSensitive]);

  if (!open) return null;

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
    } else if (e.key === 'Enter') {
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
      className="no-print fixed inset-0 z-50 bg-black/35 flex items-start justify-center pt-[11vh] px-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="跨文稿全局搜索"
        onKeyDown={handleKeyDown}
        className="w-full max-w-xl max-h-[72vh] rounded-2xl bg-surface border border-hairline text-ink flex flex-col overflow-hidden shadow-xl"
      >
        <div className="px-4 py-3 border-b border-hairline flex items-center gap-2.5">
          <Search className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`搜索全部 ${documents.length} 篇已打开文稿...`}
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
            onClick={onClose}
            aria-label="关闭全局搜索"
            className="p-1.5 rounded-md text-ink-muted hover:text-ink hover:bg-hover cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-3 text-xs">
          {!query.trim() ? (
            <p className="py-10 text-center text-ink-muted">
              输入关键词，支持在当前打开的所有标签文稿中快速定位跳转
            </p>
          ) : flatHits.length === 0 ? (
            <p className="py-10 text-center text-ink-muted">
              未在已打开的 {documents.length} 篇文稿中找到 “{query}”
            </p>
          ) : (
            groups.map(({ doc, hits }) => (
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
            ))
          )}
        </div>

        {query.trim() && flatHits.length > 0 && (
          <div className="px-4 py-2 border-t border-hairline flex items-center justify-between text-[11px] text-ink-muted select-none">
            <span>
              共匹配 {totalCount} 处（{groups.length} 篇文稿）
            </span>
            <span>↑↓ 选择 · Enter 跳转 · Esc 关闭</span>
          </div>
        )}
      </div>
    </div>
  );
};

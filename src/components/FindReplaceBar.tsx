import React, { useEffect, useRef } from 'react';
import { ArrowDown, ArrowUp, Search, X } from './ThemedIcons';
import type { EditorMode } from '../types/editor';

interface FindReplaceBarProps {
  open: boolean;
  mode: EditorMode;
  query: string;
  replacement: string;
  caseSensitive: boolean;
  wholeWord?: boolean;
  useRegex?: boolean;
  regexError?: string | null;
  matchCount: number;
  activeMatchIndex: number;
  focusTarget: 'find' | 'replace';
  focusTrigger: number;
  onQueryChange: (next: string) => void;
  onReplacementChange: (next: string) => void;
  onToggleCaseSensitive: () => void;
  onToggleWholeWord?: () => void;
  onToggleRegex?: () => void;
  onFindPrev: () => void;
  onFindNext: () => void;
  onReplaceOne: () => void;
  onReplaceAll: () => void;
  onClose: () => void;
}

const MODE_SCOPE_LABELS: Record<EditorMode, string> = {
  source: '源码查找与替换',
  split: '双屏 · 仅搜索源码',
  preview: '预览 · 仅查找内容',
};

export const FindReplaceBar: React.FC<FindReplaceBarProps> = ({
  open,
  mode,
  query,
  replacement,
  caseSensitive,
  wholeWord = false,
  useRegex = false,
  regexError = null,
  matchCount,
  activeMatchIndex,
  focusTarget,
  focusTrigger,
  onQueryChange,
  onReplacementChange,
  onToggleCaseSensitive,
  onToggleWholeWord,
  onToggleRegex,
  onFindPrev,
  onFindNext,
  onReplaceOne,
  onReplaceAll,
  onClose,
}) => {
  const findInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    requestAnimationFrame(() => {
      const target =
        focusTarget === 'replace' && mode !== 'preview'
          ? replaceInputRef.current
          : findInputRef.current;
      target?.focus();
      target?.select();
    });
  }, [open, focusTarget, focusTrigger, mode]);

  if (!open) return null;

  const canReplace = mode !== 'preview';
  const counterText = !query
    ? ''
    : matchCount === 0
      ? '无匹配'
      : `${activeMatchIndex + 1} / ${matchCount}`;

  return (
    <div
      role="region"
      aria-label="文档内查找与替换"
      className="no-print absolute top-3 right-5 z-30 w-[396px] max-w-[calc(100%-24px)] rounded-xl border border-hairline bg-surface shadow-lg p-2.5 space-y-2 text-xs text-ink"
    >
      {/* Scope Header */}
      <div className="flex items-center justify-between px-0.5 text-[10px] text-ink-muted select-none">
        <span className="inline-flex items-center gap-1 font-medium">
          <Search className="w-3 h-3" aria-hidden="true" />
          <span>{MODE_SCOPE_LABELS[mode]}</span>
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭查找替换栏"
          title="关闭 (Esc)"
          className="w-5 h-5 rounded flex items-center justify-center text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Find Row */}
      <div className="flex items-center gap-1">
        <div className="flex-1 min-w-0 flex items-center gap-1 rounded-lg border border-hairline bg-canvas px-2 h-7 focus-within:border-accent/60">
          <input
            ref={findInputRef}
            type="text"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Enter') {
                e.preventDefault();
                if (e.shiftKey) {
                  onFindPrev();
                } else {
                  onFindNext();
                }
              } else if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              }
            }}
            placeholder="查找内容..."
            aria-label="查找文本"
            className="flex-1 min-w-0 bg-transparent text-xs text-ink placeholder:text-ink-muted/60 focus:outline-none"
          />
          {counterText && (
            <span
              className={`text-[11px] tabular-nums shrink-0 select-none ${
                matchCount === 0 ? 'text-red-500/80' : 'text-ink-muted'
              }`}
            >
              {counterText}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleCaseSensitive}
          aria-pressed={caseSensitive}
          aria-label="区分大小写"
          title="区分大小写"
          className={`w-7 h-7 rounded-md text-[11px] font-semibold flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
            caseSensitive
              ? 'bg-accent/15 text-accent border border-accent/40'
              : 'text-ink-muted hover:text-ink hover:bg-subtle'
          }`}
        >
          Aa
        </button>

        {onToggleWholeWord && (
          <button
            type="button"
            onClick={onToggleWholeWord}
            aria-pressed={wholeWord}
            aria-label="全词匹配"
            title="全词匹配"
            className={`w-7 h-7 rounded-md text-[11px] font-semibold flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
              wholeWord
                ? 'bg-accent/15 text-accent border border-accent/40'
                : 'text-ink-muted hover:text-ink hover:bg-subtle'
            }`}
          >
            \b
          </button>
        )}

        {onToggleRegex && (
          <button
            type="button"
            onClick={onToggleRegex}
            aria-pressed={useRegex}
            aria-label="正则表达式"
            title="使用正则表达式"
            className={`w-7 h-7 rounded-md text-[11px] font-code font-semibold flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
              useRegex
                ? 'bg-accent/15 text-accent border border-accent/40'
                : 'text-ink-muted hover:text-ink hover:bg-subtle'
            }`}
          >
            .*
          </button>
        )}

        <button
          type="button"
          onClick={onFindPrev}
          disabled={matchCount === 0}
          aria-label="上一个匹配"
          title="上一个 (Shift+Enter)"
          className="w-6 h-7 rounded-md flex items-center justify-center text-ink-muted hover:text-ink hover:bg-subtle disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer shrink-0"
        >
          <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onFindNext}
          disabled={matchCount === 0}
          aria-label="下一个匹配"
          title="下一个 (Enter)"
          className="w-6 h-7 rounded-md flex items-center justify-center text-ink-muted hover:text-ink hover:bg-subtle disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer shrink-0"
        >
          <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {regexError && (
        <div className="px-1 text-[10px] text-rose-600 dark:text-rose-400 truncate" title={regexError}>
          正则语法错误：{regexError}
        </div>
      )}

      {/* Unified Replace Row */}
      <div className="flex items-center gap-1">
        <input
          ref={replaceInputRef}
          type="text"
          disabled={!canReplace}
          value={replacement}
          onChange={(e) => onReplacementChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Enter' && canReplace) {
              e.preventDefault();
              onReplaceOne();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              onClose();
            }
          }}
          placeholder={canReplace ? '替换为...' : '切换源码/双屏模式可替换'}
          aria-label="替换为"
          className="flex-1 min-w-0 h-7 rounded-lg border border-hairline bg-canvas px-2 text-xs text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent/60 disabled:opacity-50 disabled:cursor-not-allowed"
        />

        <button
          type="button"
          onClick={onReplaceOne}
          disabled={!canReplace || matchCount === 0}
          className="h-7 px-2 rounded-md border border-hairline text-ink-secondary hover:text-ink hover:bg-subtle disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          替换
        </button>

        <button
          type="button"
          onClick={onReplaceAll}
          disabled={!canReplace || matchCount === 0}
          className="h-7 px-2 rounded-md border border-hairline text-ink-secondary hover:text-ink hover:bg-subtle disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          全部
        </button>
      </div>
    </div>
  );
};

import React, { Suspense, lazy, useMemo, useState } from 'react';
import { Eye, GitBranch, Pencil, RefreshCw, X } from './ThemedIcons';
import type { InlineToken, MarkdownDocument } from '../types/editor';
import { getDocumentKind } from '../utils/docType';
import { computeLineDiff } from '../utils/diffAndLinks';
import { parseMarkdownBlocks } from '../utils/markdown';
import { FileTypeIcon } from './FileTypeIcon';

function inlineTokensToPlainText(tokens: InlineToken[]): string {
  return tokens
    .map((t) => {
      switch (t.type) {
        case 'text':
        case 'code':
        case 'math':
          return t.value;
        case 'footnoteRef':
          return `[^${t.id}]`;
        case 'image':
          return t.alt || '';
        case 'link':
          return inlineTokensToPlainText(t.label);
        case 'bold':
        case 'italic':
        case 'strike':
        case 'highlight':
          return inlineTokensToPlainText(t.children);
      }
    })
    .join('');
}

const LazyWordEditor = lazy(() => import('./WordEditor'));
const LazyPdfViewer = lazy(() => import('./PdfViewer'));
const LazyImageViewer = lazy(() => import('./ImageViewer'));
const LazySpreadsheetViewer = lazy(() => import('./SpreadsheetViewer'));
const LazyEpubViewer = lazy(() => import('./EpubViewer'));

interface SecondarySplitPaneProps {
  documents: MarkdownDocument[];
  primaryDoc: MarkdownDocument;
  secondaryDoc: MarkdownDocument;
  proseFontClass: string;
  widthPercent?: number;
  onSelectSecondaryDoc: (docId: string) => void;
  onSwapWithPrimary: () => void;
  onClose: () => void;
  onUpdateSecondaryContent: (docId: string, nextContent: string) => void;
  onSaveDoc: (docId: string) => void;
  onExportCsv: (doc: MarkdownDocument, csvText: string, sheetName: string) => void;
  onConvertToMarkdown: (markdown: string, suggestedTitle: string) => void;
  onConvertToWord: (wordHtml: string, suggestedTitle: string) => void;
  onInsertExcerptToNote: (markdownExcerpt: string) => void;
  onInsertImageIntoDoc?: (file: File) => void;
  onOpenWikiLink?: (target: string) => void;
  onNotify: (msg: string) => void;
}

type SecondaryTextMode = 'edit' | 'preview' | 'diff';

const PaneFallback: React.FC = () => (
  <div className="flex-1 flex items-center justify-center bg-canvas text-xs text-ink-muted">
    正在按需加载文档视图...
  </div>
);

/**
 * Lightweight, zero-dangerouslySetInnerHTML Markdown preview for the companion pane.
 */
const CompactMarkdownPreview: React.FC<{
  markdown: string;
  proseFontClass: string;
  onOpenWikiLink?: (target: string) => void;
}> = ({ markdown, proseFontClass, onOpenWikiLink }) => {
  const blocks = useMemo(() => parseMarkdownBlocks(markdown), [markdown]);

  const renderInline = (text: string) => {
    const parts = text.split(/(\[\[[^\]]+\]\]|\*\*[^*]+\*\*|`[^`]+`)/g);
    return parts.map((part, idx) => {
      if (part.startsWith('[[') && part.endsWith(']]')) {
        const rawTarget = part.slice(2, -2);
        const display = rawTarget.includes('|')
          ? rawTarget.split('|')[1]?.trim() || rawTarget
          : rawTarget;
        return (
          <button
            key={idx}
            type="button"
            onClick={() => onOpenWikiLink?.(rawTarget)}
            className="text-accent underline underline-offset-2 hover:opacity-80 cursor-pointer font-medium"
          >
            {display}
          </button>
        );
      }
      if (part.startsWith('**') && part.endsWith('**')) {
        return <strong key={idx}>{part.slice(2, -2)}</strong>;
      }
      if (part.startsWith('`') && part.endsWith('`')) {
        return (
          <code
            key={idx}
            className="px-1 py-0.5 rounded bg-subtle font-mono text-[0.88em] text-ink"
          >
            {part.slice(1, -1)}
          </code>
        );
      }
      return <React.Fragment key={idx}>{part}</React.Fragment>;
    });
  };

  return (
    <article
      className={`flex-1 min-w-0 overflow-y-auto px-6 py-5 text-sm leading-relaxed text-ink space-y-3 ${proseFontClass}`}
    >
      {blocks.length === 0 ? (
        <p className="text-xs text-ink-muted">暂无内容，点击顶部「编辑」开始书写...</p>
      ) : (
        blocks.map((block, idx) => {
          if (block.type === 'heading') {
            const cls =
              block.level === 1
                ? 'text-xl font-bold mt-2'
                : block.level === 2
                  ? 'text-lg font-semibold mt-2'
                  : 'text-base font-semibold mt-1.5';
            return (
              <div key={idx} className={cls}>
                {renderInline(block.text)}
              </div>
            );
          }
          if (block.type === 'blockquote') {
            return (
              <blockquote
                key={idx}
                className="border-l-2 border-accent/60 pl-3 py-0.5 text-ink-secondary bg-subtle/40 rounded-r space-y-1"
              >
                {block.paragraphs.map((p, pIdx) => (
                  <p key={pIdx}>{renderInline(inlineTokensToPlainText(p))}</p>
                ))}
              </blockquote>
            );
          }
          if (block.type === 'code') {
            return (
              <pre
                key={idx}
                className="rounded-lg bg-subtle border border-hairline p-3 font-mono text-xs overflow-x-auto"
              >
                <code>{block.code}</code>
              </pre>
            );
          }
          if (block.type === 'list') {
            return (
              <ul key={idx} className="list-disc pl-5 space-y-1">
                {block.items.map((item, i) => (
                  <li key={i}>{renderInline(inlineTokensToPlainText(item.tokens))}</li>
                ))}
              </ul>
            );
          }
          if (block.type === 'hr') {
            return <hr key={idx} className="border-hairline my-3" />;
          }
          if (block.type === 'table') {
            return (
              <div key={idx} className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="bg-subtle">
                      {block.headers.map((h, i) => (
                        <th
                          key={i}
                          className="border border-hairline px-2 py-1 text-left font-medium"
                        >
                          {renderInline(inlineTokensToPlainText(h))}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((r, rIdx) => (
                      <tr key={rIdx}>
                        {r.map((cell, cIdx) => (
                          <td key={cIdx} className="border border-hairline px-2 py-1">
                            {renderInline(inlineTokensToPlainText(cell))}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          }
          return (
            <p key={idx} className="whitespace-pre-wrap">
              {renderInline(block.raw)}
            </p>
          );
        })
      )}
    </article>
  );
};

export const SecondarySplitPane: React.FC<SecondarySplitPaneProps> = ({
  documents,
  primaryDoc,
  secondaryDoc,
  proseFontClass,
  widthPercent,
  onSelectSecondaryDoc,
  onSwapWithPrimary,
  onClose,
  onUpdateSecondaryContent,
  onSaveDoc,
  onExportCsv,
  onConvertToMarkdown,
  onConvertToWord,
  onInsertExcerptToNote,
  onInsertImageIntoDoc,
  onOpenWikiLink,
  onNotify,
}) => {
  const kind = getDocumentKind(secondaryDoc);
  const primaryKind = getDocumentKind(primaryDoc);
  const canDiff = kind === 'markdown' && primaryKind === 'markdown';
  const [textMode, setTextMode] = useState<SecondaryTextMode>('edit');

  const effectiveTextMode: SecondaryTextMode =
    textMode === 'diff' && !canDiff ? 'edit' : textMode;

  const diffResult = useMemo(() => {
    if (effectiveTextMode !== 'diff' || !canDiff) return null;
    return computeLineDiff(primaryDoc.content, secondaryDoc.content);
  }, [canDiff, effectiveTextMode, primaryDoc.content, secondaryDoc.content]);

  return (
    <section
      aria-label={`对照分栏：${secondaryDoc.title || '无标题'}`}
      style={
        widthPercent !== undefined
          ? { flexBasis: `${widthPercent}%`, maxWidth: `${widthPercent}%` }
          : undefined
      }
      className="no-print flex-1 min-w-[260px] min-h-0 flex flex-col border-l border-hairline bg-canvas overflow-hidden"
    >
      {/* Compact Dual-Doc Control Header */}
      <div className="h-9 px-3 border-b border-hairline bg-surface flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <FileTypeIcon
            kind={kind}
            fileName={secondaryDoc.filePath || secondaryDoc.title}
            className="w-3.5 h-3.5 shrink-0"
          />
          <select
            aria-label="选择对照分栏文档"
            value={secondaryDoc.id}
            onChange={(e) => onSelectSecondaryDoc(e.target.value)}
            className="h-6 max-w-[180px] min-w-0 flex-1 px-1.5 rounded border border-hairline bg-canvas text-xs text-ink font-medium focus:outline-none focus:border-accent cursor-pointer truncate"
          >
            {documents.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title || '无标题'}
                {d.id === primaryDoc.id ? '（主栏）' : ''}
              </option>
            ))}
          </select>

          {kind === 'markdown' && (
            <div
              role="tablist"
              aria-label="对照分栏视图模式"
              className="inline-flex items-center rounded border border-hairline bg-canvas p-0.5 text-[10px] shrink-0"
            >
              <button
                type="button"
                role="tab"
                aria-selected={effectiveTextMode === 'edit'}
                onClick={() => setTextMode('edit')}
                title="编辑文本"
                className={`px-1.5 py-0.5 rounded inline-flex items-center gap-0.5 transition-colors cursor-pointer ${
                  effectiveTextMode === 'edit'
                    ? 'bg-subtle text-ink font-medium'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Pencil className="w-2.5 h-2.5" aria-hidden="true" />
                <span>编辑</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={effectiveTextMode === 'preview'}
                onClick={() => setTextMode('preview')}
                title="预览排版"
                className={`px-1.5 py-0.5 rounded inline-flex items-center gap-0.5 transition-colors cursor-pointer ${
                  effectiveTextMode === 'preview'
                    ? 'bg-subtle text-ink font-medium'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Eye className="w-2.5 h-2.5" aria-hidden="true" />
                <span>预览</span>
              </button>
              {canDiff && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={effectiveTextMode === 'diff'}
                  onClick={() => setTextMode('diff')}
                  title="对比主栏与对照栏的行级差异"
                  className={`px-1.5 py-0.5 rounded inline-flex items-center gap-0.5 transition-colors cursor-pointer ${
                    effectiveTextMode === 'diff'
                      ? 'bg-subtle text-accent font-medium'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  <GitBranch className="w-2.5 h-2.5" aria-hidden="true" />
                  <span>对比差异</span>
                </button>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onSwapWithPrimary}
            title="交换左右主副文档"
            aria-label="交换左右文档"
            className="h-6 w-6 rounded hover:bg-subtle text-ink-muted hover:text-ink inline-flex items-center justify-center transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="关闭对照分栏"
            aria-label="关闭对照分栏"
            className="h-6 w-6 rounded hover:bg-subtle text-ink-muted hover:text-ink inline-flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Document Body */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
        {kind === 'markdown' && effectiveTextMode === 'edit' && (
          <textarea
            aria-label={`对照分栏编辑 ${secondaryDoc.title || '无标题'}`}
            value={secondaryDoc.content}
            onChange={(e) =>
              onUpdateSecondaryContent(secondaryDoc.id, e.target.value)
            }
            placeholder="在此对照记录笔记，支持任意类型文档左右同屏对照..."
            className={`flex-1 w-full h-full resize-none bg-canvas text-ink p-6 text-sm leading-relaxed focus:outline-none ${proseFontClass}`}
          />
        )}

        {kind === 'markdown' && effectiveTextMode === 'preview' && (
          <CompactMarkdownPreview
            markdown={secondaryDoc.content}
            proseFontClass={proseFontClass}
            onOpenWikiLink={onOpenWikiLink}
          />
        )}

        {kind === 'markdown' && effectiveTextMode === 'diff' && diffResult && (
          <div className="flex-1 min-w-0 flex flex-col overflow-hidden bg-canvas">
            <div className="px-4 py-1.5 border-b border-hairline bg-surface/60 text-[11px] text-ink-secondary flex items-center justify-between gap-2 shrink-0">
              <span className="truncate">
                主栏「{primaryDoc.title || '无标题'}」 → 对照栏「
                {secondaryDoc.title || '无标题'}」
              </span>
              <span className="flex items-center gap-2 font-mono shrink-0 tabular-nums">
                <span className="text-emerald-600 dark:text-emerald-400">
                  +{diffResult.addedCount}
                </span>
                <span className="text-rose-600 dark:text-rose-400">
                  -{diffResult.removedCount}
                </span>
              </span>
            </div>
            <div className="flex-1 overflow-y-auto p-3 font-mono text-xs leading-relaxed">
              {diffResult.lines.slice(0, 1500).map((line, idx) => (
                <div
                  key={idx}
                  className={`flex items-start gap-2 px-2 py-0.5 rounded-[3px] whitespace-pre-wrap break-all ${
                    line.kind === 'add'
                      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                      : line.kind === 'remove'
                        ? 'bg-rose-500/12 text-rose-700 dark:text-rose-300'
                        : 'text-ink-secondary'
                  }`}
                >
                  <span className="w-6 text-right text-[10px] opacity-45 select-none shrink-0 tabular-nums">
                    {line.oldLineNumber ?? ''}
                  </span>
                  <span className="w-6 text-right text-[10px] opacity-45 select-none shrink-0 tabular-nums">
                    {line.newLineNumber ?? ''}
                  </span>
                  <span className="w-3 select-none opacity-70 shrink-0">
                    {line.kind === 'add' ? '+' : line.kind === 'remove' ? '-' : ' '}
                  </span>
                  <span className="flex-1 min-w-0">{line.text || ' '}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {kind === 'docx' && (
          <Suspense fallback={<PaneFallback />}>
            <LazyWordEditor
              docId={secondaryDoc.id}
              html={secondaryDoc.content}
              onChange={(next) => onUpdateSecondaryContent(secondaryDoc.id, next)}
              onNotify={onNotify}
            />
          </Suspense>
        )}

        {kind === 'pdf' && (
          <Suspense fallback={<PaneFallback />}>
            <LazyPdfViewer
              docId={secondaryDoc.id}
              title={secondaryDoc.title}
              filePath={secondaryDoc.filePath}
              onConvertToMarkdown={onConvertToMarkdown}
              onConvertToWord={onConvertToWord}
              onInsertExcerptToNote={onInsertExcerptToNote}
              onNotify={onNotify}
            />
          </Suspense>
        )}

        {kind === 'epub' && (
          <Suspense fallback={<PaneFallback />}>
            <LazyEpubViewer
              docId={secondaryDoc.id}
              title={secondaryDoc.title}
              filePath={secondaryDoc.filePath}
              proseFontClass={proseFontClass}
              onConvertToMarkdown={onConvertToMarkdown}
              onInsertExcerptToNote={onInsertExcerptToNote}
              onNotify={onNotify}
            />
          </Suspense>
        )}

        {kind === 'sheet' && (
          <Suspense fallback={<PaneFallback />}>
            <LazySpreadsheetViewer
              docId={secondaryDoc.id}
              title={secondaryDoc.title}
              serializedContent={secondaryDoc.content}
              onChange={(next) => onUpdateSecondaryContent(secondaryDoc.id, next)}
              onSaveSheet={() => onSaveDoc(secondaryDoc.id)}
              onExportCsv={(csv, name) => onExportCsv(secondaryDoc, csv, name)}
              onConvertToMarkdown={onConvertToMarkdown}
              onNotify={onNotify}
            />
          </Suspense>
        )}

        {kind === 'image' && (
          <Suspense fallback={<PaneFallback />}>
            <LazyImageViewer
              docId={secondaryDoc.id}
              title={secondaryDoc.title}
              filePath={secondaryDoc.filePath}
              onInsertIntoDocument={onInsertImageIntoDoc}
              onNotify={onNotify}
            />
          </Suspense>
        )}
      </div>
    </section>
  );
};

export default SecondarySplitPane;

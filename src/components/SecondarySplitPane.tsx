import React, { Suspense, lazy } from 'react';
import { RefreshCw, X } from './ThemedIcons';
import type { MarkdownDocument } from '../types/editor';
import { getDocumentKind } from '../utils/docType';
import { FileTypeIcon } from './FileTypeIcon';

const LazyWordEditor = lazy(() => import('./WordEditor'));
const LazyPdfViewer = lazy(() => import('./PdfViewer'));
const LazyImageViewer = lazy(() => import('./ImageViewer'));
const LazySpreadsheetViewer = lazy(() => import('./SpreadsheetViewer'));
const LazyEpubViewer = lazy(() => import('./EpubViewer'));

interface SecondarySplitPaneProps {
  documents: MarkdownDocument[];
  primaryDocId: string;
  secondaryDoc: MarkdownDocument;
  proseFontClass: string;
  onSelectSecondaryDoc: (docId: string) => void;
  onSwapWithPrimary: () => void;
  onClose: () => void;
  onUpdateSecondaryContent: (docId: string, nextContent: string) => void;
  onSaveDoc: (docId: string) => void;
  onExportCsv: (doc: MarkdownDocument, csvText: string, sheetName: string) => void;
  onConvertToMarkdown: (markdown: string, suggestedTitle: string) => void;
  onConvertToWord: (wordHtml: string, suggestedTitle: string) => void;
  onInsertExcerptToNote: (markdownExcerpt: string) => void;
  onNotify: (msg: string) => void;
}

const PaneFallback: React.FC = () => (
  <div className="flex-1 flex items-center justify-center bg-canvas text-xs text-ink-muted">
    正在按需加载文档视图...
  </div>
);

export const SecondarySplitPane: React.FC<SecondarySplitPaneProps> = ({
  documents,
  primaryDocId,
  secondaryDoc,
  proseFontClass,
  onSelectSecondaryDoc,
  onSwapWithPrimary,
  onClose,
  onUpdateSecondaryContent,
  onSaveDoc,
  onExportCsv,
  onConvertToMarkdown,
  onConvertToWord,
  onInsertExcerptToNote,
  onNotify,
}) => {
  const kind = getDocumentKind(secondaryDoc);

  return (
    <section
      aria-label={`对照分栏：${secondaryDoc.title || '无标题'}`}
      className="no-print flex-1 min-w-[280px] min-h-0 flex flex-col border-l border-hairline bg-canvas"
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
            className="h-6 max-w-[220px] min-w-0 flex-1 px-1.5 rounded border border-hairline bg-canvas text-xs text-ink font-medium focus:outline-none focus:border-accent cursor-pointer truncate"
          >
            {documents.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title || '无标题'}
                {d.id === primaryDocId ? '（主栏）' : ''}
              </option>
            ))}
          </select>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-subtle text-ink-muted whitespace-nowrap shrink-0">
            对照分栏
          </span>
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
      <div className="flex-1 min-w-0 min-h-0 flex">
        {kind === 'markdown' && (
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
              onNotify={onNotify}
            />
          </Suspense>
        )}
      </div>
    </section>
  );
};

export default SecondarySplitPane;

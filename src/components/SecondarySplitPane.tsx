import React, { Suspense, lazy, useState } from 'react';
import { Code2, Eye, Plus, RefreshCw, X } from './ThemedIcons';
import type { MarkdownDocument } from '../types/editor';
import { getDocumentKind } from '../utils/docType';
import { FileTypeIcon } from './FileTypeIcon';
import { DirectPreview } from './DirectPreview';

const LazyWordEditor = lazy(() => import('./WordEditor'));
const LazyPdfViewer = lazy(() => import('./PdfViewer'));
const LazyImageViewer = lazy(() => import('./ImageViewer'));
const LazySpreadsheetViewer = lazy(() => import('./SpreadsheetViewer'));
const LazyEpubViewer = lazy(() => import('./EpubViewer'));
const LazyAppPackageViewer = lazy(() =>
  import('./AppPackageViewer').then((m) => ({ default: m.AppPackageViewer }))
);
const LazyTodoBoardViewer = lazy(() => import('./TodoBoardViewer'));
const LazyDxfViewer = lazy(() => import('./DxfViewer'));

interface SecondarySplitPaneProps {
  documents: MarkdownDocument[];
  primaryDocId: string;
  secondaryDoc: MarkdownDocument;
  proseFontClass: string;
  widthPercent?: number;
  imageAssets?: Record<string, string>;
  onSelectSecondaryDoc: (docId: string) => void;
  onSwapWithPrimary: () => void;
  onClose: () => void;
  onUpdateSecondaryContent: (docId: string, nextContent: string) => void;
  onSaveDoc: (docId: string) => void;
  onExportCsv: (doc: MarkdownDocument, csvText: string, sheetName: string) => void;
  onConvertToMarkdown: (markdown: string, suggestedTitle: string) => void;
  onConvertToWord: (wordHtml: string, suggestedTitle: string) => void;
  onInsertExcerptToNote: (markdownExcerpt: string) => void;
  onOpenRelativeDoc?: (href: string) => void;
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
  widthPercent,
  imageAssets = {},
  onSelectSecondaryDoc,
  onSwapWithPrimary,
  onClose,
  onUpdateSecondaryContent,
  onSaveDoc,
  onExportCsv,
  onConvertToMarkdown,
  onConvertToWord,
  onInsertExcerptToNote,
  onOpenRelativeDoc,
  onNotify,
}) => {
  const kind = getDocumentKind(secondaryDoc);
  const [mdViewMode, setMdViewMode] = useState<'preview' | 'edit'>('preview');
  const [appViewMode, setAppViewMode] = useState<'preview' | 'source'>('preview');
  const [todoViewMode, setTodoViewMode] = useState<'preview' | 'source'>('preview');
  const [dxfViewMode, setDxfViewMode] = useState<'preview' | 'source'>('preview');

  const widthStyle: React.CSSProperties =
    typeof widthPercent === 'number'
      ? { width: `${widthPercent}%`, flex: '0 0 auto' }
      : { flex: '1 1 50%' };

  return (
    <section
      aria-label={`对照分栏：${secondaryDoc.title || '无标题'}`}
      style={widthStyle}
      className="no-print min-w-[260px] max-w-[75%] min-h-0 flex flex-col border-l border-hairline bg-canvas"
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
            className="h-6 max-w-[200px] min-w-0 flex-1 px-1.5 rounded border border-hairline bg-canvas text-xs text-ink font-medium focus:outline-none focus:border-accent cursor-pointer truncate"
          >
            {documents.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title || '无标题'}
                {d.id === primaryDocId ? '（主栏）' : ''}
              </option>
            ))}
          </select>
          <span className="hidden sm:inline-block text-[10px] px-1.5 py-0.5 rounded bg-subtle text-ink-muted whitespace-nowrap shrink-0">
            对照分栏
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {kind === 'markdown' && (
            <div
              role="group"
              aria-label="对照分栏显示模式"
              className="flex items-center p-0.5 rounded bg-subtle border border-hairline"
            >
              <button
                type="button"
                aria-pressed={mdViewMode === 'preview'}
                onClick={() => setMdViewMode('preview')}
                title="预览模式"
                className={`h-5 px-1.5 rounded inline-flex items-center justify-center transition-colors cursor-pointer ${
                  mdViewMode === 'preview'
                    ? 'bg-surface text-ink'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Eye className="w-3 h-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-pressed={mdViewMode === 'edit'}
                onClick={() => setMdViewMode('edit')}
                title="编辑源码"
                className={`h-5 px-1.5 rounded inline-flex items-center justify-center transition-colors cursor-pointer ${
                  mdViewMode === 'edit'
                    ? 'bg-surface text-ink'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Code2 className="w-3 h-3" aria-hidden="true" />
              </button>
            </div>
          )}

          {kind === 'dxf' && (
            <div
              role="group"
              aria-label="DXF 图纸查看模式"
              className="flex items-center p-0.5 rounded bg-subtle border border-hairline"
            >
              <button
                type="button"
                aria-pressed={dxfViewMode === 'preview'}
                onClick={() => setDxfViewMode('preview')}
                title="2D 图纸视图"
                className={`h-5 px-1.5 rounded inline-flex items-center justify-center transition-colors cursor-pointer ${
                  dxfViewMode === 'preview'
                    ? 'bg-surface text-ink'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Eye className="w-3 h-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-pressed={dxfViewMode === 'source'}
                onClick={() => setDxfViewMode('source')}
                title="DXF 源码"
                className={`h-5 px-1.5 rounded inline-flex items-center justify-center transition-colors cursor-pointer ${
                  dxfViewMode === 'source'
                    ? 'bg-surface text-ink'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Code2 className="w-3 h-3" aria-hidden="true" />
              </button>
            </div>
          )}

          {kind === 'app' && (
            <div
              role="group"
              aria-label="安装包查看模式"
              className="flex items-center p-0.5 rounded bg-subtle border border-hairline"
            >
              <button
                type="button"
                aria-pressed={appViewMode === 'preview'}
                onClick={() => setAppViewMode('preview')}
                title="概览模式"
                className={`h-5 px-1.5 rounded inline-flex items-center justify-center transition-colors cursor-pointer ${
                  appViewMode === 'preview'
                    ? 'bg-surface text-ink'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Eye className="w-3 h-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-pressed={appViewMode === 'source'}
                onClick={() => setAppViewMode('source')}
                title="源码模式"
                className={`h-5 px-1.5 rounded inline-flex items-center justify-center transition-colors cursor-pointer ${
                  appViewMode === 'source'
                    ? 'bg-surface text-ink'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Code2 className="w-3 h-3" aria-hidden="true" />
              </button>
            </div>
          )}

          {kind === 'todo' && (
            <div
              role="group"
              aria-label="待办卡片查看模式"
              className="flex items-center p-0.5 rounded bg-subtle border border-hairline"
            >
              <button
                type="button"
                aria-pressed={todoViewMode === 'preview'}
                onClick={() => setTodoViewMode('preview')}
                title="卡片视图"
                className={`h-5 px-1.5 rounded inline-flex items-center justify-center transition-colors cursor-pointer ${
                  todoViewMode === 'preview'
                    ? 'bg-surface text-ink'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Eye className="w-3 h-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-pressed={todoViewMode === 'source'}
                onClick={() => setTodoViewMode('source')}
                title="JSON 源码"
                className={`h-5 px-1.5 rounded inline-flex items-center justify-center transition-colors cursor-pointer ${
                  todoViewMode === 'source'
                    ? 'bg-surface text-ink'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Code2 className="w-3 h-3" aria-hidden="true" />
              </button>
            </div>
          )}

          {kind === 'image' && (
            <button
              type="button"
              onClick={() => {
                const refTarget = secondaryDoc.filePath || secondaryDoc.title || 'image';
                onInsertExcerptToNote(`![${secondaryDoc.title || '图片'}](${refTarget})`);
                onNotify('已插入图片引用到主文档');
              }}
              title="将图片引用插入左侧主文档"
              className="h-6 px-2 rounded bg-subtle hover:bg-hover text-[11px] text-ink inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3 h-3" aria-hidden="true" />
              <span>插图</span>
            </button>
          )}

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
        {kind === 'markdown' &&
          (mdViewMode === 'preview' ? (
            <div className="flex-1 min-w-0 overflow-y-auto px-6 py-5 bg-canvas">
              <DirectPreview
                markdown={secondaryDoc.content}
                onChange={(next) =>
                  onUpdateSecondaryContent(secondaryDoc.id, next)
                }
                onOpenRelativeDoc={onOpenRelativeDoc}
                interactive={!secondaryDoc.readOnly}
                proseFontClass={proseFontClass}
                canvasWidth="wide"
                isSplitPane
                imageAssets={imageAssets}
                docFilePath={secondaryDoc.filePath}
              />
            </div>
          ) : (
            <textarea
              aria-label={`对照分栏编辑 ${secondaryDoc.title || '无标题'}`}
              value={secondaryDoc.content}
              onChange={(e) =>
                onUpdateSecondaryContent(secondaryDoc.id, e.target.value)
              }
              placeholder="在此对照记录笔记，支持任意类型文档左右同屏对照..."
              className={`flex-1 w-full h-full resize-none bg-canvas text-ink p-6 text-sm leading-relaxed focus:outline-none ${proseFontClass}`}
            />
          ))}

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

        {kind === 'app' && (
          <Suspense fallback={<PaneFallback />}>
            <LazyAppPackageViewer
              docId={secondaryDoc.id}
              title={secondaryDoc.title}
              filePath={secondaryDoc.filePath}
              viewMode={appViewMode}
              onViewModeChange={setAppViewMode}
              onConvertToMarkdown={onConvertToMarkdown}
              onNotify={onNotify}
            />
          </Suspense>
        )}

        {kind === 'dxf' && (
          <Suspense fallback={<PaneFallback />}>
            <LazyDxfViewer
              docId={secondaryDoc.id}
              title={secondaryDoc.title}
              filePath={secondaryDoc.filePath}
              fallbackText={secondaryDoc.content}
              viewMode={dxfViewMode}
              onViewModeChange={setDxfViewMode}
              onConvertToMarkdown={onConvertToMarkdown}
              onNotify={onNotify}
            />
          </Suspense>
        )}

        {kind === 'todo' &&
          (todoViewMode === 'preview' ? (
            <Suspense fallback={<PaneFallback />}>
              <LazyTodoBoardViewer
                docId={secondaryDoc.id}
                title={secondaryDoc.title}
                content={secondaryDoc.content}
                readOnly={secondaryDoc.readOnly}
                onChange={(next) => onUpdateSecondaryContent(secondaryDoc.id, next)}
                onSwitchToSource={() => setTodoViewMode('source')}
                onConvertToMarkdown={onConvertToMarkdown}
                onNotify={onNotify}
              />
            </Suspense>
          ) : (
            <textarea
              aria-label={`编辑待办 JSON ${secondaryDoc.title || '无标题'}`}
              value={secondaryDoc.content}
              readOnly={secondaryDoc.readOnly}
              onChange={(e) =>
                onUpdateSecondaryContent(secondaryDoc.id, e.target.value)
              }
              spellCheck={false}
              className="flex-1 w-full h-full resize-none bg-canvas text-ink p-5 text-xs font-mono leading-relaxed focus:outline-none"
            />
          ))}
      </div>
    </section>
  );
};

export default SecondarySplitPane;

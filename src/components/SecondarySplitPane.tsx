import React, { Suspense, lazy, useState } from 'react';
import { Code2, Eye, ListTree, Plus, RefreshCw, StretchHorizontal, X } from './ThemedIcons';
import { useI18n } from '../i18n';
import type { MarkdownDocument } from '../types/editor';
import { getDocumentKind } from '../utils/docType';
import {
  extractSidebarDragPayload,
  hasSidebarOpenDrag,
  setActiveSidebarDragPayload,
  useSidebarPointerDragState,
  type SidebarDragOpenPayload,
} from '../utils/workspaceDragDrop';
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
const LazyDiaryViewer = lazy(() => import('./DiaryViewer'));
const LazyDailyReportViewer = lazy(() => import('./DailyReportViewer'));
const LazyLaunchBoardViewer = lazy(() => import('./LaunchBoardViewer'));
const LazyDxfViewer = lazy(() => import('./DxfViewer'));
const LazyHarViewer = lazy(() => import('./HarViewer'));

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
  onDropSidebarPayload?: (payload: SidebarDragOpenPayload) => void;
  onPersistImagesForDoc?: (
    doc: MarkdownDocument,
    files: File[]
  ) => Promise<Array<{ altText: string; markdownSrc: string }>>;
  onNotify: (msg: string) => void;
}

const PaneFallback: React.FC = () => {
  const { tr } = useI18n();
  return (
    <div className="flex-1 flex items-center justify-center bg-canvas text-xs text-ink-muted">
      {tr('正在按需加载文档视图...', 'Loading document view...')}
    </div>
  );
};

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
  onDropSidebarPayload,
  onPersistImagesForDoc,
  onNotify,
}) => {
  const { tr } = useI18n();
  const kind = getDocumentKind(secondaryDoc);
  const [mdViewMode, setMdViewMode] = useState<'preview' | 'edit'>('preview');
  const [appViewMode, setAppViewMode] = useState<'preview' | 'source'>('preview');
  const [todoViewMode, setTodoViewMode] = useState<'outline' | 'board'>('outline');
  const [dxfViewMode, setDxfViewMode] = useState<'preview' | 'source'>('preview');
  const [isDropActive, setIsDropActive] = useState(false);
  const pointerDrag = useSidebarPointerDragState();
  const isPointerDropActive = Boolean(
    onDropSidebarPayload && pointerDrag?.hitTarget?.kind === 'secondary-pane'
  );
  const showDropOverlay = isDropActive || isPointerDropActive;

  const widthStyle: React.CSSProperties =
    typeof widthPercent === 'number'
      ? { width: `${widthPercent}%`, flex: '0 0 auto' }
      : { flex: '1 1 50%' };

  return (
    <section
      data-sidebar-drop-target={onDropSidebarPayload ? 'secondary-pane' : undefined}
      aria-label={tr(
        `对照分栏：${secondaryDoc.title || '无标题'}`,
        `Reference Split: ${secondaryDoc.title || 'Untitled'}`
      )}
      style={widthStyle}
      onDragOver={(e) => {
        if (!onDropSidebarPayload || !hasSidebarOpenDrag(e.dataTransfer)) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'copy';
        if (!isDropActive) setIsDropActive(true);
      }}
      onDragLeave={(e) => {
        if (
          !e.relatedTarget ||
          !e.currentTarget.contains(e.relatedTarget as Node)
        ) {
          setIsDropActive(false);
        }
      }}
      onDrop={(e) => {
        if (!onDropSidebarPayload || !hasSidebarOpenDrag(e.dataTransfer)) return;
        const payload = extractSidebarDragPayload(e.dataTransfer);
        setIsDropActive(false);
        setActiveSidebarDragPayload(null);
        if (payload) {
          e.preventDefault();
          e.stopPropagation();
          onDropSidebarPayload(payload);
        }
      }}
      className="no-print min-w-[260px] max-w-[75%] min-h-0 flex flex-col border-l border-hairline bg-canvas relative"
    >
      {showDropOverlay && (
        <div className="pointer-events-none absolute inset-2 z-40 rounded-xl border-2 border-dashed border-accent bg-canvas/80 flex items-center justify-center">
          <span className="px-3 py-1.5 rounded-lg border border-hairline bg-surface text-xs font-medium text-ink shadow-sm">
            {tr('松开在此对照分栏打开', 'Drop to open in reference split')}
          </span>
        </div>
      )}
      {/* Compact Dual-Doc Control Header */}
      <div className="h-9 px-3 border-b border-hairline bg-surface flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <FileTypeIcon
            kind={kind}
            fileName={secondaryDoc.filePath || secondaryDoc.title}
            className="w-3.5 h-3.5 shrink-0"
          />
          <select
            aria-label={tr('选择对照分栏文档', 'Select reference split document')}
            value={secondaryDoc.id}
            onChange={(e) => onSelectSecondaryDoc(e.target.value)}
            className="h-6 max-w-[200px] min-w-0 flex-1 px-1.5 rounded border border-hairline bg-canvas text-xs text-ink font-medium focus:outline-none focus:border-accent cursor-pointer truncate"
          >
            {documents.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title || tr('无标题', 'Untitled')}
                {d.id === primaryDocId ? tr('（主栏）', ' (Primary)') : ''}
              </option>
            ))}
          </select>
          <span className="hidden sm:inline-block text-[10px] text-ink-muted whitespace-nowrap shrink-0">
            {tr('对照分栏', 'Reference')}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {kind === 'markdown' && (
            <div
              role="group"
              aria-label={tr('对照分栏显示模式', 'Reference split view mode')}
              className="flex items-center p-0.5 rounded bg-subtle border border-hairline"
            >
              <button
                type="button"
                aria-pressed={mdViewMode === 'preview'}
                onClick={() => setMdViewMode('preview')}
                title={tr('预览模式', 'Preview')}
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
                title={tr('编辑源码', 'Edit Source')}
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
              aria-label={tr('DXF 图纸查看模式', 'DXF view mode')}
              className="flex items-center p-0.5 rounded bg-subtle border border-hairline"
            >
              <button
                type="button"
                aria-pressed={dxfViewMode === 'preview'}
                onClick={() => setDxfViewMode('preview')}
                title={tr('2D 图纸视图', '2D Drawing')}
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
                title={tr('DXF 源码', 'DXF Source')}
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
              aria-label={tr('安装包查看模式', 'App package view mode')}
              className="flex items-center p-0.5 rounded bg-subtle border border-hairline"
            >
              <button
                type="button"
                aria-pressed={appViewMode === 'preview'}
                onClick={() => setAppViewMode('preview')}
                title={tr('概览模式', 'Overview')}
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
                title={tr('源码模式', 'Source')}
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
              aria-label={tr('待办查看模式', 'Todo view mode')}
              className="flex items-center p-0.5 rounded bg-subtle border border-hairline"
            >
              <button
                type="button"
                aria-pressed={todoViewMode === 'outline'}
                onClick={() => setTodoViewMode('outline')}
                title={tr('大纲视图', 'Outline view')}
                className={`h-5 px-1.5 rounded inline-flex items-center justify-center transition-colors cursor-pointer ${
                  todoViewMode === 'outline'
                    ? 'bg-surface text-ink'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <ListTree className="w-3 h-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-pressed={todoViewMode === 'board'}
                onClick={() => setTodoViewMode('board')}
                title={tr('看板视图', 'Board view')}
                className={`h-5 px-1.5 rounded inline-flex items-center justify-center transition-colors cursor-pointer ${
                  todoViewMode === 'board'
                    ? 'bg-surface text-ink'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <StretchHorizontal className="w-3 h-3" aria-hidden="true" />
              </button>
            </div>
          )}

          {kind === 'image' && (
            <button
              type="button"
              onClick={() => {
                const refTarget = secondaryDoc.filePath || secondaryDoc.title || 'image';
                onInsertExcerptToNote(
                  `![${secondaryDoc.title || tr('图片', 'image')}](${refTarget})`
                );
                onNotify(tr('已插入图片引用到主文档', 'Inserted image reference into primary document'));
              }}
              title={tr('将图片引用插入左侧主文档', 'Insert image reference into primary document')}
              className="h-6 px-2 rounded bg-subtle hover:bg-hover text-[11px] text-ink inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3 h-3" aria-hidden="true" />
              <span>{tr('插图', 'Insert')}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onSwapWithPrimary}
            title={tr('交换左右主副文档', 'Swap primary and reference documents')}
            aria-label={tr('交换左右文档', 'Swap documents')}
            className="h-6 w-6 rounded hover:bg-subtle text-ink-muted hover:text-ink inline-flex items-center justify-center transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title={tr('关闭对照分栏', 'Close reference split')}
            aria-label={tr('关闭对照分栏', 'Close reference split')}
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
              aria-label={tr(
                `对照分栏编辑 ${secondaryDoc.title || '无标题'}`,
                `Edit reference ${secondaryDoc.title || 'Untitled'}`
              )}
              value={secondaryDoc.content}
              onChange={(e) =>
                onUpdateSecondaryContent(secondaryDoc.id, e.target.value)
              }
              placeholder={tr(
                '在此对照记录笔记，支持任意类型文档左右同屏对照...',
                'Take side-by-side notes alongside any document format...'
              )}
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

        {kind === 'todo' && (
          <Suspense fallback={<PaneFallback />}>
            <LazyTodoBoardViewer
              docId={secondaryDoc.id}
              title={secondaryDoc.title}
              content={secondaryDoc.content}
              docFilePath={secondaryDoc.filePath}
              imageAssets={imageAssets}
              readOnly={secondaryDoc.readOnly}
              viewMode={todoViewMode}
              onViewModeChange={setTodoViewMode}
              onChange={(next) => onUpdateSecondaryContent(secondaryDoc.id, next)}
              onPersistImages={
                onPersistImagesForDoc
                  ? (files) => onPersistImagesForDoc(secondaryDoc, files)
                  : undefined
              }
              onConvertToMarkdown={onConvertToMarkdown}
              onNotify={onNotify}
            />
          </Suspense>
        )}

        {kind === 'diary' && (
          <Suspense fallback={<PaneFallback />}>
            <LazyDiaryViewer
              docId={secondaryDoc.id}
              title={secondaryDoc.title}
              content={secondaryDoc.content}
              docFilePath={secondaryDoc.filePath}
              imageAssets={imageAssets}
              readOnly={secondaryDoc.readOnly}
              onChange={(next) => onUpdateSecondaryContent(secondaryDoc.id, next)}
              onPersistImages={
                onPersistImagesForDoc
                  ? (files) => onPersistImagesForDoc(secondaryDoc, files)
                  : undefined
              }
              onConvertToMarkdown={onConvertToMarkdown}
              onNotify={onNotify}
            />
          </Suspense>
        )}

        {kind === 'daily' && (
          <Suspense fallback={<PaneFallback />}>
            <LazyDailyReportViewer
              docId={secondaryDoc.id}
              title={secondaryDoc.title}
              content={secondaryDoc.content}
              readOnly={secondaryDoc.readOnly}
              onChange={(next) => onUpdateSecondaryContent(secondaryDoc.id, next)}
              onConvertToMarkdown={onConvertToMarkdown}
              onNotify={onNotify}
            />
          </Suspense>
        )}

        {kind === 'launch' && (
          <Suspense fallback={<PaneFallback />}>
            <LazyLaunchBoardViewer
              docId={secondaryDoc.id}
              title={secondaryDoc.title}
              content={secondaryDoc.content}
              docFilePath={secondaryDoc.filePath}
              readOnly={secondaryDoc.readOnly}
              onChange={(next) => onUpdateSecondaryContent(secondaryDoc.id, next)}
              onNotify={onNotify}
            />
          </Suspense>
        )}

        {kind === 'har' && (
          <Suspense fallback={<PaneFallback />}>
            <LazyHarViewer
              docId={secondaryDoc.id}
              title={secondaryDoc.title}
              content={secondaryDoc.content}
              onConvertToMarkdown={onConvertToMarkdown}
              onNotify={onNotify}
            />
          </Suspense>
        )}
      </div>
    </section>
  );
};

export default SecondarySplitPane;

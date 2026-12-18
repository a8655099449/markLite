import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FileOutput,
  FileText,
  Lock,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { loadPdfBytesForDoc } from '../utils/docBinaryStore';
import {
  extractPdfContent,
  getPdfJs,
  openPdfDocument,
  type PdfDocumentProxy,
} from '../utils/pdfReader';
import { FileTypeIcon } from './FileTypeIcon';

interface PdfViewerProps {
  docId: string;
  title: string;
  onConvertToMarkdown: (markdown: string, title: string) => void;
  onConvertToWord: (wordHtml: string, title: string) => void;
  onNotify: (msg: string) => void;
}

interface PdfPageCanvasProps {
  pdf: PdfDocumentProxy;
  pageNumber: number;
  scale: number;
  onVisible?: (pageNumber: number) => void;
}

const PdfPageCanvas: React.FC<PdfPageCanvasProps> = ({
  pdf,
  pageNumber,
  scale,
  onVisible,
}) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(pageNumber <= 2);
  const [pageSize, setPageSize] = useState<{ width: number; height: number }>({
    width: Math.round(595 * scale),
    height: Math.round(842 * scale),
  });

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setInView(true);
            if (entry.intersectionRatio >= 0.35) {
              onVisible?.(pageNumber);
            }
          }
        }
      },
      { rootMargin: '320px 0px', threshold: [0.05, 0.35] }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [onVisible, pageNumber]);

  useEffect(() => {
    if (!inView) return;
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;
    let textLayerInstance: { cancel: () => void } | null = null;

    const renderPage = async () => {
      try {
        const page = await pdf.getPage(pageNumber);
        if (cancelled) return;
        const viewport = page.getViewport({ scale });
        setPageSize({
          width: Math.ceil(viewport.width),
          height: Math.ceil(viewport.height),
        });

        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, viewport.width, viewport.height);

        renderTask = page.render({
          canvasContext: ctx,
          viewport,
          canvas,
        }) as unknown as { cancel: () => void; promise: Promise<void> };
        await renderTask.promise;
        if (cancelled) return;

        const textHost = textLayerRef.current;
        if (textHost) {
          textHost.innerHTML = '';
          textHost.style.setProperty('--scale-factor', String(scale));
          const pdfjs = await getPdfJs();
          if (cancelled) return;
          const textContent = await page.getTextContent();
          if (cancelled) return;
          const layer = new pdfjs.TextLayer({
            textContentSource: textContent,
            container: textHost,
            viewport,
          });
          textLayerInstance = layer;
          await layer.render();
        }
      } catch {
        // Ignore cancelled renders on zoom/unmount
      }
    };

    void renderPage();

    return () => {
      cancelled = true;
      try {
        renderTask?.cancel();
      } catch {
        // Ignore
      }
      try {
        textLayerInstance?.cancel();
      } catch {
        // Ignore
      }
    };
  }, [inView, pageNumber, pdf, scale]);

  return (
    <div
      ref={hostRef}
      data-pdf-page={pageNumber}
      style={{ width: pageSize.width, minHeight: pageSize.height }}
      className="relative mx-auto bg-white shadow-md border border-hairline/80 rounded-sm overflow-hidden shrink-0"
    >
      <canvas ref={canvasRef} className="block" />
      <div ref={textLayerRef} className="pdf-text-layer" />
      <span className="no-print absolute bottom-2 right-2.5 px-1.5 py-0.5 rounded bg-black/45 text-white text-[10px] tabular-nums pointer-events-none">
        {pageNumber}
      </span>
    </div>
  );
};

export const PdfViewer: React.FC<PdfViewerProps> = ({
  docId,
  title,
  onConvertToMarkdown,
  onConvertToWord,
  onNotify,
}) => {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [pdfDoc, setPdfDoc] = useState<PdfDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [scale, setScale] = useState(1.25);
  const [loading, setLoading] = useState(true);
  const [extracting, setExtracting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let disposed = false;
    let loadedDoc: PdfDocumentProxy | null = null;

    setLoading(true);
    setErrorMsg(null);
    setPdfDoc(null);
    setNumPages(0);
    setCurrentPage(1);

    const load = async () => {
      try {
        const bytes = await loadPdfBytesForDoc(docId);
        if (!bytes) {
          throw new Error('未在当前会话缓存中找到 PDF 原始数据，请重新从本地打开该 PDF 文件');
        }
        const doc = await openPdfDocument(bytes);
        if (disposed) {
          await doc.loadingTask.destroy();
          return;
        }
        loadedDoc = doc;
        setPdfDoc(doc);
        setNumPages(doc.numPages);
      } catch (err) {
        if (!disposed) {
          setErrorMsg(err instanceof Error ? err.message : 'PDF 加载失败（可能已加密或损坏）');
        }
      } finally {
        if (!disposed) setLoading(false);
      }
    };

    void load();

    return () => {
      disposed = true;
      if (loadedDoc) {
        void loadedDoc.loadingTask.destroy();
      }
    };
  }, [docId]);

  const jumpToPage = useCallback(
    (targetPage: number) => {
      const clamped = Math.max(1, Math.min(numPages || 1, targetPage));
      setCurrentPage(clamped);
      const container = scrollContainerRef.current;
      const el = container?.querySelector(`[data-pdf-page="${clamped}"]`) as HTMLElement | null;
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    },
    [numPages]
  );

  const handleExtract = async (target: 'markdown' | 'docx') => {
    setExtracting(true);
    try {
      const bytes = await loadPdfBytesForDoc(docId);
      if (!bytes) {
        onNotify('未找到 PDF 二进制数据，请重新打开文件');
        return;
      }
      const extracted = await extractPdfContent(bytes, title || 'PDF 文档');
      if (target === 'markdown') {
        onConvertToMarkdown(extracted.markdown, `${title || 'PDF 文档'} (提取)`);
      } else {
        onConvertToWord(extracted.wordHtml, `${title || 'PDF 文档'} (转换)`);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '提取 PDF 内容失败');
    } finally {
      setExtracting(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-canvas">
      {/* Compact Read-Only PDF Toolbar */}
      <div className="no-print h-10 px-3 border-b border-hairline bg-surface flex items-center justify-between gap-2 text-xs shrink-0 overflow-x-auto">
        <div className="flex items-center gap-2 shrink-0">
          <FileTypeIcon kind="pdf" className="w-4 h-4 shrink-0" />
          <span className="font-medium text-ink truncate max-w-[180px]">{title || 'PDF 文档'}</span>
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[11px] font-medium">
            <Lock className="w-3 h-3" aria-hidden="true" />
            只读预览
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={currentPage <= 1 || numPages === 0}
            onClick={() => jumpToPage(currentPage - 1)}
            title="上一页"
            className="p-1 rounded-md text-ink-secondary hover:text-ink hover:bg-subtle disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <span className="text-xs text-ink-secondary tabular-nums px-1">
            {numPages > 0 ? `${currentPage} / ${numPages}` : '- / -'}
          </span>
          <button
            type="button"
            disabled={currentPage >= numPages || numPages === 0}
            onClick={() => jumpToPage(currentPage + 1)}
            title="下一页"
            className="p-1 rounded-md text-ink-secondary hover:text-ink hover:bg-subtle disabled:opacity-40 cursor-pointer"
          >
            <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <div className="w-px h-4 bg-hairline mx-1" aria-hidden="true" />

          <button
            type="button"
            onClick={() => setScale((s) => Math.max(0.6, Math.round((s - 0.15) * 100) / 100))}
            title="缩小"
            className="p-1 rounded-md text-ink-secondary hover:text-ink hover:bg-subtle cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <span className="text-xs text-ink-secondary tabular-nums w-11 text-center">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setScale((s) => Math.min(2.4, Math.round((s + 0.15) * 100) / 100))}
            title="放大"
            className="p-1 rounded-md text-ink-secondary hover:text-ink hover:bg-subtle cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={extracting || !pdfDoc}
            onClick={() => void handleExtract('markdown')}
            title="将 PDF 文本提取到新的 Markdown 标签页"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-hairline bg-canvas text-ink-secondary hover:text-ink hover:bg-subtle disabled:opacity-40 cursor-pointer"
          >
            <FileText className="w-3 h-3" aria-hidden="true" />
            <span>提取 Markdown</span>
          </button>
          <button
            type="button"
            disabled={extracting || !pdfDoc}
            onClick={() => void handleExtract('docx')}
            title="将 PDF 内容转换为可编辑的 Word (.docx) 副本"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 cursor-pointer"
          >
            <FileOutput className="w-3 h-3" aria-hidden="true" />
            <span>转为 Word 编辑</span>
          </button>
        </div>
      </div>

      {/* Scrollable Page Canvas */}
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-auto p-6 space-y-5 bg-subtle/60"
      >
        {loading && (
          <div className="py-20 text-center text-xs text-ink-muted">
            正在解析 PDF 页面...
          </div>
        )}
        {!loading && errorMsg && (
          <div className="max-w-md mx-auto my-16 p-5 rounded-xl border border-hairline bg-surface text-center space-y-2">
            <p className="text-sm font-medium text-ink">无法读取该 PDF 文档</p>
            <p className="text-xs text-ink-muted leading-relaxed">{errorMsg}</p>
          </div>
        )}
        {!loading &&
          !errorMsg &&
          pdfDoc &&
          Array.from({ length: numPages }, (_, idx) => idx + 1).map((pageNum) => (
            <PdfPageCanvas
              key={`${docId}-p${pageNum}`}
              pdf={pdfDoc}
              pageNumber={pageNum}
              scale={scale}
              onVisible={setCurrentPage}
            />
          ))}
      </div>
    </div>
  );
};

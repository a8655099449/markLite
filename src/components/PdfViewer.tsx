import React, {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  FileOutput,
  FileText,
  Lock,
  Maximize2,
  Printer,
  Quote,
  RotateCw,
  Search,
  StretchHorizontal,
  X,
  ZoomIn,
  ZoomOut,
} from './ThemedIcons';
import {
  loadPdfBytesForDoc,
  loadReadingProgress,
  savePdfBytesForDoc,
  saveReadingProgress,
} from '../utils/docBinaryStore';
import { setDocumentSearchTextCache } from '../utils/multiFormatUtils';
import { readLocalBinaryFile } from '../utils/localFileBridge';
import {
  extractPdfContent,
  getPdfJs,
  openPdfDocument,
  subscribePdfRuntimeState,
  type PdfDocumentProxy,
} from '../utils/pdfReader';
import { FileTypeIcon } from './FileTypeIcon';
import type { OutlineNodeItem } from './OutlinePanel';

export interface PdfViewerHandle {
  jumpToPage: (pageNumber: number) => void;
  openSearch: () => void;
}

interface PdfViewerProps {
  docId: string;
  title: string;
  filePath?: string;
  onConvertToMarkdown: (markdown: string, title: string) => void;
  onConvertToWord: (wordHtml: string, title: string) => void;
  onInsertExcerptToNote?: (markdownExcerpt: string) => void;
  onOutlineChange?: (items: OutlineNodeItem[]) => void;
  onNotify: (msg: string) => void;
}

interface PdfPageCanvasProps {
  pdf: PdfDocumentProxy;
  pageNumber: number;
  currentPage: number;
  scale: number;
  rotation: number;
  searchQuery?: string;
  isActiveSearchPage?: boolean;
  onVisible?: (pageNumber: number) => void;
}

interface PdfSearchHit {
  pageNumber: number;
  matchIndexInPage: number;
}

function applyTextLayerHighlights(
  textHost: HTMLElement,
  query: string,
  isActivePage: boolean
): void {
  const spans = Array.from(textHost.querySelectorAll<HTMLElement>('span'));
  const needle = query.trim().toLowerCase();
  for (const span of spans) {
    span.style.backgroundColor = '';
    span.style.borderRadius = '';
    if (!needle) continue;
    const text = (span.textContent || '').toLowerCase();
    if (text.includes(needle)) {
      span.style.backgroundColor = isActivePage
        ? 'rgba(245, 158, 11, 0.48)'
        : 'rgba(251, 191, 36, 0.28)';
      span.style.borderRadius = '2px';
    }
  }
}

const PDF_CANVAS_WINDOW_RADIUS = 4;

const PdfPageCanvas: React.FC<PdfPageCanvasProps> = ({
  pdf,
  pageNumber,
  currentPage,
  scale,
  rotation,
  searchQuery = '',
  isActiveSearchPage = false,
  onVisible,
}) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(pageNumber <= 2);
  const [pageError, setPageError] = useState<string | null>(null);
  const [pageSize, setPageSize] = useState<{ width: number; height: number }>({
    width: Math.round(595 * scale),
    height: Math.round(842 * scale),
  });

  // Recycle off-screen canvases beyond ±4 pages to keep large PDFs lean in RAM
  const withinMemoryWindow = Math.abs(pageNumber - currentPage) <= PDF_CANVAS_WINDOW_RADIUS;
  const shouldRender = inView && withinMemoryWindow;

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
    if (!shouldRender) {
      // Release GPU/bitmap backing store when scrolled far away
      const canvas = canvasRef.current;
      if (canvas && (canvas.width > 0 || canvas.height > 0)) {
        canvas.width = 0;
        canvas.height = 0;
      }
      if (textLayerRef.current && textLayerRef.current.childElementCount > 0) {
        textLayerRef.current.innerHTML = '';
      }
      return;
    }
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;
    let textLayerInstance: { cancel: () => void } | null = null;

    const renderPage = async () => {
      try {
        const page = await pdf.getPage(pageNumber);
        if (cancelled) return;
        const viewport = page.getViewport({ scale, rotation });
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
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        setPageError(null);
        renderTask = page.render({
          canvasContext: ctx,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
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
          if (!cancelled && searchQuery.trim()) {
            applyTextLayerHighlights(textHost, searchQuery, isActiveSearchPage);
          }
        }
      } catch (err) {
        if (cancelled) return;
        const name = (err as { name?: string })?.name || '';
        if (name === 'RenderingCancelledException') return;
        setPageError(
          err instanceof Error ? err.message : '当前页面渲染失败'
        );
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
  }, [pageNumber, pdf, rotation, scale, shouldRender]);

  useEffect(() => {
    const textHost = textLayerRef.current;
    if (!textHost) return;
    applyTextLayerHighlights(textHost, searchQuery, isActiveSearchPage);
  }, [isActiveSearchPage, searchQuery]);

  return (
    <div
      ref={hostRef}
      data-pdf-page={pageNumber}
      style={{ width: pageSize.width, minHeight: pageSize.height }}
      className="relative mx-auto bg-white shadow-md border border-hairline/80 rounded-sm overflow-hidden shrink-0"
    >
      <canvas ref={canvasRef} className="block" />
      <div ref={textLayerRef} className="pdf-text-layer" />
      {pageError && (
        <div className="absolute inset-0 flex items-center justify-center bg-surface/90 p-4 text-center text-xs text-rose-600 dark:text-rose-400">
          第 {pageNumber} 页渲染异常：{pageError}
        </div>
      )}
      <span className="no-print absolute bottom-2 right-2.5 px-1.5 py-0.5 rounded bg-black/45 text-white text-[10px] tabular-nums pointer-events-none">
        {pageNumber}
      </span>
    </div>
  );
};

async function resolvePdfOutline(pdf: PdfDocumentProxy): Promise<OutlineNodeItem[]> {
  try {
    const rawOutline = await pdf.getOutline();
    if (!rawOutline || rawOutline.length === 0) return [];
    const results: OutlineNodeItem[] = [];
    let counter = 0;

    const walk = async (
      nodes: Array<{ title?: string; dest?: unknown; items?: unknown[] }>,
      level: number
    ) => {
      for (const node of nodes) {
        if (results.length >= 200) return;
        const label = (node.title || '').trim();
        let pageNumber: number | undefined;
        try {
          let dest = node.dest;
          if (typeof dest === 'string') {
            dest = await pdf.getDestination(dest);
          }
          if (Array.isArray(dest) && dest[0]) {
            const ref = dest[0];
            if (typeof ref === 'number') {
              pageNumber = ref + 1;
            } else {
              const pageIdx = await pdf.getPageIndex(ref as never);
              pageNumber = pageIdx + 1;
            }
          }
        } catch {
          // Skip unresolvable destination
        }
        if (label) {
          results.push({
            id: `pdf-outline-${counter++}`,
            level: Math.min(6, Math.max(1, level)),
            text: label,
            pageNumber,
          });
        }
        if (Array.isArray(node.items) && node.items.length > 0) {
          await walk(
            node.items as Array<{ title?: string; dest?: unknown; items?: unknown[] }>,
            level + 1
          );
        }
      }
    };

    await walk(
      rawOutline as Array<{ title?: string; dest?: unknown; items?: unknown[] }>,
      1
    );
    return results;
  } catch {
    return [];
  }
}

export const PdfViewer = React.forwardRef<PdfViewerHandle, PdfViewerProps>(
  (
    {
      docId,
      title,
      filePath,
      onConvertToMarkdown,
      onConvertToWord,
      onInsertExcerptToNote,
      onOutlineChange,
      onNotify,
    },
    ref
  ) => {
    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const searchInputRef = useRef<HTMLInputElement>(null);
    const [pdfDoc, setPdfDoc] = useState<PdfDocumentProxy | null>(null);
    const [numPages, setNumPages] = useState(0);
    const [currentPage, setCurrentPage] = useState(1);
    const [scale, setScale] = useState(1.25);
    const [rotation, setRotation] = useState(0);
    const [loading, setLoading] = useState(true);
    const [runtimeStatusMsg, setRuntimeStatusMsg] = useState<string | null>(null);
    const [reloadSeed, setReloadSeed] = useState(0);
    const [extracting, setExtracting] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    const [searchOpen, setSearchOpen] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [pageTexts, setPageTexts] = useState<string[]>([]);
    const [selectedExcerpt, setSelectedExcerpt] = useState<string>('');
    const [indexingText, setIndexingText] = useState(false);
    const [activeHitIdx, setActiveHitIdx] = useState(0);

    const basePageSizeRef = useRef<{ width: number; height: number }>({
      width: 595,
      height: 842,
    });

    useEffect(() => {
      return subscribePdfRuntimeState(setRuntimeStatusMsg);
    }, []);

    useEffect(() => {
      let disposed = false;
      let loadedDoc: PdfDocumentProxy | null = null;

      setLoading(true);
      setErrorMsg(null);
      setPdfDoc(null);
      setNumPages(0);
      setCurrentPage(1);
      setRotation(0);
      setPageTexts([]);
      setSearchOpen(false);
      setSearchQuery('');
      onOutlineChange?.([]);

      const load = async () => {
        try {
          let bytes = await loadPdfBytesForDoc(docId);
          if (!bytes && filePath) {
            const diskBytes = await readLocalBinaryFile(filePath);
            if (diskBytes) {
              bytes = diskBytes;
              await savePdfBytesForDoc(docId, diskBytes);
            }
          }
          if (!bytes) {
            throw new Error(
              '未在当前会话缓存中找到 PDF 原始数据，请重新从本地打开该 PDF 文件'
            );
          }
          const doc = await openPdfDocument(bytes);
          if (disposed) {
            await doc.loadingTask.destroy();
            return;
          }
          loadedDoc = doc;
          setPdfDoc(doc);
          setNumPages(doc.numPages);

          try {
            const firstPage = await doc.getPage(1);
            if (!disposed) {
              const vp = firstPage.getViewport({ scale: 1 });
              basePageSizeRef.current = { width: vp.width, height: vp.height };
            }
          } catch {
            // Keep default A4 ratio
          }

          const outlineItems = await resolvePdfOutline(doc);
          if (!disposed) {
            onOutlineChange?.(outlineItems);
          }

          // Restore saved reading progress (page / zoom / rotation)
          const progressKey = `pdf:${filePath || docId}`;
          const savedProgress = await loadReadingProgress(progressKey);
          if (!disposed && savedProgress) {
            if (typeof savedProgress.scale === 'number') {
              setScale(Math.max(0.5, Math.min(2.6, savedProgress.scale)));
            }
            if (typeof savedProgress.rotation === 'number') {
              setRotation(savedProgress.rotation % 360);
            }
            if (
              typeof savedProgress.page === 'number' &&
              savedProgress.page > 1 &&
              savedProgress.page <= doc.numPages
            ) {
              const targetPage = savedProgress.page;
              setCurrentPage(targetPage);
              window.setTimeout(() => {
                const container = scrollContainerRef.current;
                const el = container?.querySelector(
                  `[data-pdf-page="${targetPage}"]`
                ) as HTMLElement | null;
                el?.scrollIntoView({ behavior: 'auto', block: 'start' });
              }, 120);
            }
          }
        } catch (err) {
          if (!disposed) {
            setErrorMsg(
              err instanceof Error ? err.message : 'PDF 加载失败（可能已加密或损坏）'
            );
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
    }, [docId, reloadSeed]);

    // Persist reading progress debounced when page / zoom / rotation changes
    useEffect(() => {
      if (!pdfDoc || numPages === 0) return;
      const progressKey = `pdf:${filePath || docId}`;
      const timer = window.setTimeout(() => {
        void saveReadingProgress(progressKey, {
          page: currentPage,
          scale,
          rotation,
        });
      }, 450);
      return () => window.clearTimeout(timer);
    }, [currentPage, docId, filePath, numPages, pdfDoc, rotation, scale]);

    // Index PDF page texts in the background (or immediately when searching) so both in-PDF & Global Search work
    useEffect(() => {
      if (!pdfDoc || pageTexts.length > 0 || indexingText) return;
      let cancelled = false;
      const startIndex = () => {
        setIndexingText(true);
        const run = async () => {
          const texts: string[] = [];
          try {
            const maxPagesToAutoIndex = searchOpen ? pdfDoc.numPages : Math.min(pdfDoc.numPages, 60);
            for (let p = 1; p <= maxPagesToAutoIndex; p++) {
              if (cancelled) return;
              const page = await pdfDoc.getPage(p);
              const tc = await page.getTextContent();
              const joined = tc.items
                .map((item) => ('str' in item ? (item as { str: string }).str : ''))
                .join(' ');
              texts.push(joined);
            }
            if (!cancelled) {
              setPageTexts(texts);
              setDocumentSearchTextCache(
                docId,
                texts.map((text, idx) => ({
                  label: `第 ${idx + 1} 页`,
                  text,
                  pageNumber: idx + 1,
                }))
              );
            }
          } finally {
            if (!cancelled) setIndexingText(false);
          }
        };
        void run();
      };
      if (searchOpen) {
        startIndex();
        return () => {
          cancelled = true;
        };
      }
      const timer = window.setTimeout(startIndex, 600);
      return () => {
        cancelled = true;
        window.clearTimeout(timer);
      };
    }, [docId, indexingText, pageTexts.length, pdfDoc, searchOpen]);

    const searchHits = useMemo<PdfSearchHit[]>(() => {
      const needle = searchQuery.trim().toLowerCase();
      if (!needle || pageTexts.length === 0) return [];
      const hits: PdfSearchHit[] = [];
      for (let i = 0; i < pageTexts.length; i++) {
        const hay = pageTexts[i].toLowerCase();
        let pos = 0;
        let idxInPage = 0;
        while ((pos = hay.indexOf(needle, pos)) !== -1) {
          hits.push({ pageNumber: i + 1, matchIndexInPage: idxInPage++ });
          pos += Math.max(1, needle.length);
          if (hits.length >= 400) break;
        }
        if (hits.length >= 400) break;
      }
      return hits;
    }, [pageTexts, searchQuery]);

    useEffect(() => {
      setActiveHitIdx(0);
    }, [searchQuery]);

    const jumpToPage = useCallback(
      (targetPage: number) => {
        const clamped = Math.max(1, Math.min(numPages || 1, targetPage));
        setCurrentPage(clamped);
        const container = scrollContainerRef.current;
        const el = container?.querySelector(
          `[data-pdf-page="${clamped}"]`
        ) as HTMLElement | null;
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      },
      [numPages]
    );

    const openSearch = useCallback(() => {
      setSearchOpen(true);
      requestAnimationFrame(() => {
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      });
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        jumpToPage,
        openSearch,
      }),
      [jumpToPage, openSearch]
    );

    useEffect(() => {
      if (!searchOpen || searchHits.length === 0) return;
      const safe = Math.min(activeHitIdx, searchHits.length - 1);
      const hit = searchHits[safe];
      if (hit) {
        jumpToPage(hit.pageNumber);
      }
    }, [activeHitIdx, jumpToPage, searchHits, searchOpen]);

    const handleFitWidth = () => {
      const container = scrollContainerRef.current;
      if (!container) return;
      const availW = Math.max(320, container.clientWidth - 64);
      const isRotated = rotation % 180 !== 0;
      const pageW = isRotated
        ? basePageSizeRef.current.height
        : basePageSizeRef.current.width;
      const next = Math.max(0.5, Math.min(2.6, Math.round((availW / pageW) * 100) / 100));
      setScale(next);
    };

    const handleFitPage = () => {
      const container = scrollContainerRef.current;
      if (!container) return;
      const availW = Math.max(320, container.clientWidth - 64);
      const availH = Math.max(320, container.clientHeight - 64);
      const isRotated = rotation % 180 !== 0;
      const pageW = isRotated
        ? basePageSizeRef.current.height
        : basePageSizeRef.current.width;
      const pageH = isRotated
        ? basePageSizeRef.current.width
        : basePageSizeRef.current.height;
      const ratio = Math.min(availW / pageW, availH / pageH);
      const next = Math.max(0.5, Math.min(2.6, Math.round(ratio * 100) / 100));
      setScale(next);
    };

    const handlePrintOriginalPdf = async () => {
      try {
        const bytes = await loadPdfBytesForDoc(docId);
        if (!bytes) {
          window.print();
          return;
        }
        const blob = new Blob([bytes.slice().buffer], { type: 'application/pdf' });
        const url = URL.createObjectURL(blob);
        const iframe = document.createElement('iframe');
        iframe.style.position = 'fixed';
        iframe.style.right = '0';
        iframe.style.bottom = '0';
        iframe.style.width = '0';
        iframe.style.height = '0';
        iframe.style.border = '0';
        iframe.src = url;
        document.body.appendChild(iframe);
        iframe.onload = () => {
          try {
            iframe.contentWindow?.focus();
            iframe.contentWindow?.print();
          } catch {
            window.print();
          }
          window.setTimeout(() => {
            URL.revokeObjectURL(url);
            iframe.remove();
          }, 60_000);
        };
      } catch {
        window.print();
      }
    };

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

    const activeSearchPage =
      searchOpen && searchHits.length > 0
        ? searchHits[Math.min(activeHitIdx, searchHits.length - 1)]?.pageNumber
        : undefined;

    return (
      <div className="relative flex-1 flex flex-col min-w-0 min-h-0 bg-canvas">
        {/* Compact Read-Only PDF Toolbar */}
        <div className="no-print h-10 px-3 border-b border-hairline bg-surface flex items-center justify-between gap-2 text-xs shrink-0 overflow-x-auto">
          <div className="flex items-center gap-2 shrink-0">
            <FileTypeIcon kind="pdf" className="w-4 h-4 shrink-0" />
            <span className="font-medium text-ink truncate max-w-[160px]">
              {title || 'PDF 文档'}
            </span>
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[11px] font-medium">
              <Lock className="w-3 h-3" aria-hidden="true" />
              只读
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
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
              onClick={() =>
                setScale((s) => Math.max(0.5, Math.round((s - 0.15) * 100) / 100))
              }
              title="缩小"
              className="p-1 rounded-md text-ink-secondary hover:text-ink hover:bg-subtle cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <span className="text-xs text-ink-secondary tabular-nums w-10 text-center">
              {Math.round(scale * 100)}%
            </span>
            <button
              type="button"
              onClick={() =>
                setScale((s) => Math.min(2.6, Math.round((s + 0.15) * 100) / 100))
              }
              title="放大"
              className="p-1 rounded-md text-ink-secondary hover:text-ink hover:bg-subtle cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleFitWidth}
              title="适应页宽"
              className="p-1 rounded-md text-ink-secondary hover:text-ink hover:bg-subtle cursor-pointer"
            >
              <StretchHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleFitPage}
              title="适应整页"
              className="p-1 rounded-md text-ink-secondary hover:text-ink hover:bg-subtle cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setRotation((r) => (r + 90) % 360)}
              title="顺时针旋转 90°"
              className="p-1 rounded-md text-ink-secondary hover:text-ink hover:bg-subtle cursor-pointer"
            >
              <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
            </button>

            <div className="w-px h-4 bg-hairline mx-1" aria-hidden="true" />

            <button
              type="button"
              onClick={() => (searchOpen ? setSearchOpen(false) : openSearch())}
              title="PDF 文内查找 (Ctrl+F)"
              aria-pressed={searchOpen}
              className={`p-1 rounded-md cursor-pointer ${
                searchOpen
                  ? 'bg-subtle text-accent'
                  : 'text-ink-secondary hover:text-ink hover:bg-subtle'
              }`}
            >
              <Search className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => void handlePrintOriginalPdf()}
              title="打印原版 PDF"
              className="p-1 rounded-md text-ink-secondary hover:text-ink hover:bg-subtle cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onInsertExcerptToNote && (
              <button
                type="button"
                disabled={!pdfDoc}
                onClick={() => {
                  const selected = window.getSelection()?.toString().trim() || '';
                  const docName = (title || 'PDF 文档').replace(/\.pdf$/i, '');
                  const snippet = selected
                    ? `> ${selected.replace(/\n+/g, '\n> ')}\n>\n> — 摘录自 [[${docName}.pdf#page=${currentPage}]]（第 ${currentPage} 页）\n`
                    : `> 引用出处：[[${docName}.pdf#page=${currentPage}]]（第 ${currentPage} 页）\n`;
                  onInsertExcerptToNote(snippet);
                }}
                title="将选中的 PDF 文本（或当前页引用）一键摘录到 Markdown 笔记"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-hairline bg-canvas text-ink-secondary hover:text-ink hover:bg-subtle disabled:opacity-40 cursor-pointer"
              >
                <Quote className="w-3 h-3" aria-hidden="true" />
                <span>摘录到笔记</span>
              </button>
            )}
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

        {/* Floating In-PDF Search Bar */}
        {searchOpen && (
          <div className="no-print absolute top-12 right-5 z-30 w-72 rounded-xl border border-hairline bg-surface shadow-lg p-2 flex items-center gap-1.5 text-xs">
            <Search className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setSearchOpen(false);
                } else if (e.key === 'Enter' && searchHits.length > 0) {
                  e.preventDefault();
                  if (e.shiftKey) {
                    setActiveHitIdx(
                      (i) => (i - 1 + searchHits.length) % searchHits.length
                    );
                  } else {
                    setActiveHitIdx((i) => (i + 1) % searchHits.length);
                  }
                }
              }}
              placeholder={indexingText ? '正在索引全文...' : '在 PDF 中查找...'}
              className="flex-1 min-w-0 bg-transparent text-ink placeholder:text-ink-muted/60 focus:outline-none"
            />
            {searchQuery.trim() && (
              <span className="text-[11px] tabular-nums text-ink-muted shrink-0">
                {indexingText
                  ? '...'
                  : searchHits.length === 0
                    ? '0/0'
                    : `${Math.min(activeHitIdx, searchHits.length - 1) + 1}/${searchHits.length}`}
              </span>
            )}
            <button
              type="button"
              disabled={searchHits.length === 0}
              onClick={() =>
                setActiveHitIdx((i) => (i - 1 + searchHits.length) % searchHits.length)
              }
              title="上一个"
              className="p-1 rounded text-ink-muted hover:text-ink hover:bg-subtle disabled:opacity-35 cursor-pointer"
            >
              <ArrowUp className="w-3 h-3" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={searchHits.length === 0}
              onClick={() => setActiveHitIdx((i) => (i + 1) % searchHits.length)}
              title="下一个"
              className="p-1 rounded text-ink-muted hover:text-ink hover:bg-subtle disabled:opacity-35 cursor-pointer"
            >
              <ArrowDown className="w-3 h-3" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setSearchOpen(false)}
              title="关闭"
              className="p-1 rounded text-ink-muted hover:text-ink hover:bg-subtle cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Floating Selected-Text Excerpt Pill */}
        {onInsertExcerptToNote && selectedExcerpt && (
          <div className="no-print absolute bottom-5 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3 py-1.5 rounded-full border border-accent/40 bg-surface shadow-lg text-xs">
            <span className="text-ink-muted max-w-[200px] truncate">
              已选中 {selectedExcerpt.length} 字
            </span>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                const docName = (title || 'PDF 文档').replace(/\.pdf$/i, '');
                const snippet = `> ${selectedExcerpt.replace(/\n+/g, '\n> ')}\n>\n> — 摘录自 [[${docName}.pdf#page=${currentPage}]]（第 ${currentPage} 页）\n`;
                onInsertExcerptToNote(snippet);
                setSelectedExcerpt('');
                window.getSelection()?.removeAllRanges();
              }}
              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-accent text-white font-medium hover:opacity-90 transition-opacity cursor-pointer"
            >
              <Quote className="w-3 h-3" aria-hidden="true" />
              <span>摘录到笔记</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedExcerpt('')}
              aria-label="关闭选中摘录提示"
              className="text-ink-muted hover:text-ink cursor-pointer"
            >
              <X className="w-3 h-3" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Scrollable Page Canvas */}
        <div
          ref={scrollContainerRef}
          onMouseUp={() => {
            const text = window.getSelection()?.toString().trim() || '';
            setSelectedExcerpt(text.length >= 2 ? text : '');
          }}
          className="flex-1 overflow-auto p-6 space-y-5 bg-subtle/60"
        >
          {loading && (
            <div className="py-20 text-center text-xs text-ink-muted">
              {runtimeStatusMsg || '正在解析 PDF 页面...'}
            </div>
          )}
          {!loading && errorMsg && (
            <div className="max-w-md mx-auto my-16 p-5 rounded-xl border border-hairline bg-surface text-center space-y-3">
              <p className="text-sm font-medium text-ink">无法读取该 PDF 文档</p>
              <p className="text-xs text-ink-muted leading-relaxed">{errorMsg}</p>
              <p className="text-[11px] text-ink-muted leading-relaxed">
                若处于离线/内网环境，可确认网络连接后重试，或在桌面端一次联网缓存 PDF 运行时即可长期离线使用。
              </p>
              <button
                type="button"
                onClick={() => setReloadSeed((s) => s + 1)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent text-accent-fg text-xs font-medium hover:opacity-90 transition-opacity cursor-pointer"
              >
                重试加载
              </button>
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
                currentPage={currentPage}
                scale={scale}
                rotation={rotation}
                searchQuery={searchOpen ? searchQuery : ''}
                isActiveSearchPage={activeSearchPage === pageNum}
                onVisible={setCurrentPage}
              />
            ))}
        </div>
      </div>
    );
  }
);

PdfViewer.displayName = 'PdfViewer';
export default PdfViewer;

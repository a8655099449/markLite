import React, {
  forwardRef,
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
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FileText,
  Quote,
  Search,
  X,
} from './ThemedIcons';
import type { OutlineNodeItem } from './OutlinePanel';
import {
  loadEpubBytesForDoc,
  loadReadingProgress,
  saveEpubBytesForDoc,
  saveReadingProgress,
} from '../utils/docBinaryStore';
import {
  epubBookToMarkdown,
  parseEpubBytes,
  type ParsedEpubBook,
} from '../utils/epubCodec';
import { extractPlainTextFromHtml } from '../utils/docxCodec';
import { readLocalBinaryFile } from '../utils/localFileBridge';
import { setDocumentSearchTextCache } from '../utils/multiFormatUtils';

export interface EpubViewerHandle {
  jumpToChapter: (chapterIndex: number) => void;
  openSearch: () => void;
}

interface EpubViewerProps {
  docId: string;
  title: string;
  filePath?: string;
  proseFontClass?: string;
  onConvertToMarkdown: (markdown: string, suggestedTitle: string) => void;
  onInsertExcerptToNote?: (markdownExcerpt: string) => void;
  onOutlineChange?: (items: OutlineNodeItem[]) => void;
  onActiveChapterChange?: (outlineId: string) => void;
  onNotify?: (msg: string) => void;
}

interface EpubSearchHit {
  chapterIndex: number;
  chapterTitle: string;
  snippet: string;
}

function highlightHtmlQuery(html: string, rawQuery: string): string {
  const q = rawQuery.trim();
  if (!q || q.length < 1) return html;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'gi');
  // Only replace text outside HTML tags
  return html.replace(/(<[^>]+>)|([^<]+)/g, (match, tag, text) => {
    if (tag) return tag;
    return String(text).replace(
      regex,
      '<mark class="rounded px-0.5 bg-amber-300/50 text-ink">$1</mark>'
    );
  });
}

export const EpubViewer = forwardRef<EpubViewerHandle, EpubViewerProps>(
  (
    {
      docId,
      title,
      filePath,
      proseFontClass = 'font-prose-serif',
      onConvertToMarkdown,
      onInsertExcerptToNote,
      onOutlineChange,
      onActiveChapterChange,
      onNotify,
    },
    ref
  ) => {
    const [book, setBook] = useState<ParsedEpubBook | null>(null);
    const [chapterIdx, setChapterIdx] = useState<number>(0);
    const [fontSize, setFontSize] = useState<number>(15);
    const [twoColumn, setTwoColumn] = useState<boolean>(false);
    const [loading, setLoading] = useState<boolean>(true);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    const [searchOpen, setSearchOpen] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [activeHitIdx, setActiveHitIdx] = useState(0);

    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const searchInputRef = useRef<HTMLInputElement>(null);
    const chapterPlainTextsRef = useRef<string[]>([]);

    const selectChapter = useCallback(
      (nextIdx: number, targetBook: ParsedEpubBook | null = book) => {
        if (!targetBook) return;
        const clamped = Math.min(
          Math.max(0, nextIdx),
          Math.max(0, targetBook.chapters.length - 1)
        );
        setChapterIdx(clamped);
        const ch = targetBook.chapters[clamped];
        if (ch && onActiveChapterChange) {
          onActiveChapterChange(ch.id);
        }
        if (scrollContainerRef.current) {
          scrollContainerRef.current.scrollTop = 0;
        }
      },
      [book, onActiveChapterChange]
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
        jumpToChapter: (idx: number) => {
          selectChapter(idx);
        },
        openSearch,
      }),
      [openSearch, selectChapter]
    );

    useEffect(() => {
      let cancelled = false;
      setLoading(true);
      setErrorMsg(null);
      setSearchOpen(false);
      setSearchQuery('');

      const loadBook = async () => {
        try {
          let bytes = await loadEpubBytesForDoc(docId);
          if (!bytes && filePath) {
            bytes = await readLocalBinaryFile(filePath);
            if (bytes) {
              await saveEpubBytesForDoc(docId, bytes);
            }
          }
          if (!bytes) {
            throw new Error(
              '当前会话未找到该 EPUB 二进制缓存，请重新从菜单「打开文件」载入 .epub 电子书'
            );
          }
          const parsed = parseEpubBytes(bytes, title);
          if (cancelled) return;
          setBook(parsed);

          // Pre-extract plain texts for instant in-book & Global Search
          const plainTexts = parsed.chapters.map((ch) =>
            extractPlainTextFromHtml(ch.html)
          );
          chapterPlainTextsRef.current = plainTexts;
          setDocumentSearchTextCache(
            docId,
            parsed.chapters.map((ch, idx) => ({
              label: `第 ${idx + 1} 章`,
              text: `${ch.title}\n${plainTexts[idx] || ''}`,
              chapterIndex: idx,
            }))
          );

          if (onOutlineChange) {
            onOutlineChange(
              parsed.chapters.map((ch, idx) => ({
                id: ch.id,
                level: 1,
                text: ch.title,
                chapterIndex: idx,
              }))
            );
          }

          // Restore saved reading progress (chapter, scroll ratio, font size, layout)
          const progressKey = `epub:${filePath || docId}`;
          const saved = await loadReadingProgress(progressKey);
          const restoredChapter =
            saved &&
            typeof saved.chapterIndex === 'number' &&
            saved.chapterIndex >= 0 &&
            saved.chapterIndex < parsed.chapters.length
              ? saved.chapterIndex
              : 0;
          setChapterIdx(restoredChapter);
          if (saved?.fontSize) {
            setFontSize(Math.max(13, Math.min(22, saved.fontSize)));
          }
          if (typeof saved?.twoColumn === 'boolean') {
            setTwoColumn(saved.twoColumn);
          }
          if (parsed.chapters[restoredChapter] && onActiveChapterChange) {
            onActiveChapterChange(parsed.chapters[restoredChapter].id);
          }
          if (saved && typeof saved.scrollRatio === 'number' && saved.scrollRatio > 0.02) {
            window.setTimeout(() => {
              const sc = scrollContainerRef.current;
              if (sc) {
                sc.scrollTop = Math.round(
                  (sc.scrollHeight - sc.clientHeight) * saved.scrollRatio!
                );
              }
            }, 100);
          }
        } catch (err) {
          if (cancelled) return;
          const msg = err instanceof Error ? err.message : '解析 EPUB 电子书失败';
          setErrorMsg(msg);
          onNotify?.(msg);
        } finally {
          if (!cancelled) {
            setLoading(false);
          }
        }
      };

      void loadBook();
      return () => {
        cancelled = true;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [docId, filePath]);

    // Persist reading progress debounced on chapter / fontSize / layout / scroll change
    const persistProgressRef = useRef<number | null>(null);
    const scheduleSaveProgress = useCallback(() => {
      if (!book) return;
      if (persistProgressRef.current !== null) {
        window.clearTimeout(persistProgressRef.current);
      }
      const progressKey = `epub:${filePath || docId}`;
      persistProgressRef.current = window.setTimeout(() => {
        const sc = scrollContainerRef.current;
        const maxScroll = sc ? Math.max(1, sc.scrollHeight - sc.clientHeight) : 1;
        const scrollRatio = sc ? Math.max(0, Math.min(1, sc.scrollTop / maxScroll)) : 0;
        void saveReadingProgress(progressKey, {
          chapterIndex: chapterIdx,
          scrollRatio,
          fontSize,
          twoColumn,
        });
      }, 350);
    }, [book, chapterIdx, docId, filePath, fontSize, twoColumn]);

    useEffect(() => {
      scheduleSaveProgress();
      return () => {
        if (persistProgressRef.current !== null) {
          window.clearTimeout(persistProgressRef.current);
        }
      };
    }, [scheduleSaveProgress]);

    // Full-book keyword search
    const searchHits = useMemo<EpubSearchHit[]>(() => {
      const needle = searchQuery.trim().toLowerCase();
      if (!needle || !book) return [];
      const hits: EpubSearchHit[] = [];
      for (let i = 0; i < book.chapters.length; i++) {
        const text = chapterPlainTextsRef.current[i] || '';
        const lower = text.toLowerCase();
        let pos = 0;
        while ((pos = lower.indexOf(needle, pos)) !== -1) {
          const start = Math.max(0, pos - 20);
          const end = Math.min(text.length, pos + needle.length + 30);
          hits.push({
            chapterIndex: i,
            chapterTitle: book.chapters[i].title,
            snippet: text.slice(start, end).replace(/\s+/g, ' '),
          });
          pos += Math.max(1, needle.length);
          if (hits.length >= 200) break;
        }
        if (hits.length >= 200) break;
      }
      return hits;
    }, [book, searchQuery]);

    useEffect(() => {
      setActiveHitIdx(0);
    }, [searchQuery]);

    useEffect(() => {
      if (!searchOpen || searchHits.length === 0) return;
      const hit = searchHits[Math.min(activeHitIdx, searchHits.length - 1)];
      if (hit && hit.chapterIndex !== chapterIdx) {
        selectChapter(hit.chapterIndex);
      }
    }, [activeHitIdx, chapterIdx, searchHits, searchOpen, selectChapter]);

    if (loading) {
      return (
        <div className="flex-1 min-w-0 min-h-0 flex items-center justify-center bg-canvas text-ink-muted text-xs">
          正在加载电子书章节...
        </div>
      );
    }

    if (errorMsg || !book) {
      return (
        <div className="flex-1 min-w-0 min-h-0 flex items-center justify-center bg-canvas p-8">
          <div className="max-w-md text-center space-y-2">
            <BookOpen className="w-7 h-7 text-ink-muted mx-auto" aria-hidden="true" />
            <p className="text-sm font-medium text-ink">无法打开 EPUB 电子书</p>
            <p className="text-xs text-ink-muted leading-relaxed">
              {errorMsg || '未找到可渲染的章节内容'}
            </p>
          </div>
        </div>
      );
    }

    const totalChapters = book.chapters.length;
    const safeIdx = Math.min(Math.max(0, chapterIdx), totalChapters - 1);
    const activeChapter = book.chapters[safeIdx];
    const renderedChapterHtml =
      searchOpen && searchQuery.trim()
        ? highlightHtmlQuery(activeChapter.html, searchQuery)
        : activeChapter.html;

    return (
      <div className="relative flex-1 min-w-0 min-h-0 flex flex-col bg-canvas text-ink">
        {/* Clean Editorial Reader Toolbar */}
        <div className="no-print px-4 py-2 border-b border-hairline bg-surface flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2 min-w-0 text-xs text-ink-muted">
            <span className="font-medium text-ink truncate max-w-[200px]">
              {book.title}
            </span>
            <span aria-hidden="true">·</span>
            <span className="truncate max-w-[120px] hidden sm:inline">{book.author}</span>
            <span aria-hidden="true" className="hidden sm:inline">·</span>
            <span className="tabular-nums whitespace-nowrap shrink-0">
              第 {safeIdx + 1} / {totalChapters} 章
            </span>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap shrink-0">
            <button
              type="button"
              disabled={safeIdx <= 0}
              onClick={() => selectChapter(safeIdx - 1)}
              aria-label="上一章"
              className="h-7 px-2 rounded-md border border-hairline bg-canvas hover:bg-subtle disabled:opacity-40 text-xs text-ink-secondary hover:text-ink inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>上一章</span>
            </button>

            <select
              aria-label="跳转章节"
              value={safeIdx}
              onChange={(e) => selectChapter(Number(e.target.value))}
              className="h-7 max-w-[180px] px-2 rounded-md border border-hairline bg-canvas text-xs text-ink focus:outline-none focus:border-accent cursor-pointer"
            >
              {book.chapters.map((ch, idx) => (
                <option key={ch.id} value={idx}>
                  {idx + 1}. {ch.title}
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={safeIdx >= totalChapters - 1}
              onClick={() => selectChapter(safeIdx + 1)}
              aria-label="下一章"
              className="h-7 px-2 rounded-md border border-hairline bg-canvas hover:bg-subtle disabled:opacity-40 text-xs text-ink-secondary hover:text-ink inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>下一章</span>
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>

            <div className="h-4 w-px bg-hairline mx-0.5" aria-hidden="true" />

            {/* Typography Controls: Font Size + Single/Two Column */}
            <div className="inline-flex items-center rounded-md border border-hairline bg-canvas overflow-hidden">
              <button
                type="button"
                onClick={() => setFontSize((s) => Math.max(13, s - 1))}
                title="缩小阅读字号"
                aria-label="缩小字号"
                className="h-7 px-2 text-xs text-ink-secondary hover:text-ink hover:bg-subtle cursor-pointer"
              >
                A-
              </button>
              <span className="px-1.5 text-[11px] tabular-nums text-ink-muted border-x border-hairline">
                {fontSize}
              </span>
              <button
                type="button"
                onClick={() => setFontSize((s) => Math.min(22, s + 1))}
                title="放大阅读字号"
                aria-label="放大字号"
                className="h-7 px-2 text-xs text-ink-secondary hover:text-ink hover:bg-subtle cursor-pointer"
              >
                A+
              </button>
            </div>

            <button
              type="button"
              onClick={() => setTwoColumn((p) => !p)}
              aria-pressed={twoColumn}
              title="切换单栏滚动 / 仿真双栏排版"
              className={`h-7 px-2 rounded-md border text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                twoColumn
                  ? 'border-accent/40 bg-accent/10 text-accent font-medium'
                  : 'border-hairline bg-canvas hover:bg-subtle text-ink-secondary hover:text-ink'
              }`}
            >
              {twoColumn ? '双栏' : '单栏'}
            </button>

            <button
              type="button"
              onClick={() => (searchOpen ? setSearchOpen(false) : openSearch())}
              aria-pressed={searchOpen}
              title="全书关键词搜索 (Ctrl+F)"
              aria-label="全书搜索"
              className={`h-7 w-7 rounded-md border inline-flex items-center justify-center transition-colors cursor-pointer ${
                searchOpen
                  ? 'border-accent/40 bg-accent/10 text-accent'
                  : 'border-hairline bg-canvas hover:bg-subtle text-ink-secondary hover:text-ink'
              }`}
            >
              <Search className="w-3.5 h-3.5" aria-hidden="true" />
            </button>

            <div className="h-4 w-px bg-hairline mx-0.5" aria-hidden="true" />

            {onInsertExcerptToNote && (
              <button
                type="button"
                onClick={() => {
                  const selected = window.getSelection()?.toString().trim() || '';
                  const snippet = selected
                    ? `> ${selected.replace(/\n+/g, '\n> ')}\n>\n> — 摘录自《${book.title}》· ${activeChapter.title}\n`
                    : `> 阅读摘记：《${book.title}》· ${activeChapter.title}（第 ${safeIdx + 1}/${totalChapters} 章）\n`;
                  onInsertExcerptToNote(snippet);
                }}
                title="将选中段落（或当前章节出处）一键摘录到 Markdown 笔记"
                className="h-7 px-2 rounded-md border border-hairline bg-canvas hover:bg-subtle text-xs text-ink-secondary hover:text-ink inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Quote className="w-3 h-3" aria-hidden="true" />
                <span>摘录</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                const md = epubBookToMarkdown(book, safeIdx);
                onConvertToMarkdown(md, `${book.title} - ${activeChapter.title}`);
              }}
              title="将当前章节提取为可编辑的 Markdown 文稿"
              className="h-7 px-2.5 rounded-md border border-hairline bg-canvas hover:bg-subtle text-xs text-ink inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
              <span>提取本章</span>
            </button>

            {totalChapters > 1 && (
              <button
                type="button"
                onClick={() => {
                  const md = epubBookToMarkdown(book);
                  onConvertToMarkdown(md, `${book.title} (全书)`);
                }}
                title="将整本电子书全部章节合并提取为 Markdown"
                className="h-7 px-2.5 rounded-md border border-hairline bg-canvas hover:bg-subtle text-xs text-ink-secondary hover:text-ink inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>全书转 MD</span>
              </button>
            )}
          </div>
        </div>

        {/* Floating Full-Book Search Bar */}
        {searchOpen && (
          <div className="no-print absolute top-12 right-5 z-30 w-80 rounded-xl border border-hairline bg-surface shadow-lg p-2 flex items-center gap-1.5 text-xs">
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
                  setActiveHitIdx((i) =>
                    e.shiftKey
                      ? (i - 1 + searchHits.length) % searchHits.length
                      : (i + 1) % searchHits.length
                  );
                }
              }}
              placeholder="全书检索关键词..."
              className="flex-1 min-w-0 bg-transparent text-ink placeholder:text-ink-muted/60 focus:outline-none"
            />
            {searchQuery.trim() && (
              <span className="text-[11px] tabular-nums text-ink-muted shrink-0">
                {searchHits.length === 0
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
              title="上一处"
              className="p-1 rounded text-ink-muted hover:text-ink hover:bg-subtle disabled:opacity-35 cursor-pointer"
            >
              <ArrowUp className="w-3 h-3" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={searchHits.length === 0}
              onClick={() => setActiveHitIdx((i) => (i + 1) % searchHits.length)}
              title="下一处"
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

        {/* Monograph Chapter Reading Canvas */}
        <div
          ref={scrollContainerRef}
          onScroll={scheduleSaveProgress}
          className="flex-1 overflow-y-auto px-6 sm:px-12 py-10"
        >
          <article
            className={`${
              twoColumn ? 'max-w-5xl' : 'max-w-3xl'
            } mx-auto ${proseFontClass} text-ink leading-relaxed space-y-6 transition-all`}
          >
            <header className="pb-3 border-b border-hairline/70 space-y-1">
              <div className="text-xs text-ink-muted tabular-nums">
                {book.title} · 第 {safeIdx + 1} / {totalChapters} 章
              </div>
              {!/^\s*<h[12]\b/i.test(activeChapter.html) && (
                <h1 className="text-2xl font-semibold tracking-tight text-ink">
                  {activeChapter.title}
                </h1>
              )}
            </header>

            <div
              style={{
                fontSize: `${fontSize}px`,
                columnCount: twoColumn ? 2 : 1,
                columnGap: twoColumn ? '2.75rem' : undefined,
              }}
              className="marklite-epub-prose leading-[1.82] text-ink space-y-4 [&_h1]:text-xl [&_h1]:font-semibold [&_h1]:mt-6 [&_h1]:mb-3 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:mt-5 [&_h2]:mb-2.5 [&_h3]:text-base [&_h3]:font-semibold [&_h3]:mt-4 [&_p]:my-3 [&_blockquote]:px-4 [&_blockquote]:py-1 [&_blockquote]:bg-subtle/60 [&_blockquote]:rounded-lg [&_blockquote]:text-ink-secondary [&_pre]:p-3.5 [&_pre]:rounded-xl [&_pre]:bg-subtle [&_pre]:border [&_pre]:border-hairline [&_pre]:overflow-x-auto [&_pre]:font-code [&_pre]:text-xs [&_code]:font-code [&_code]:text-[0.9em] [&_code]:px-1 [&_code]:py-0.5 [&_code]:rounded [&_code]:bg-subtle [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_table]:w-full [&_table]:border-collapse [&_th]:border [&_th]:border-hairline [&_th]:bg-subtle [&_th]:px-3 [&_th]:py-1.5 [&_th]:text-left [&_td]:border [&_td]:border-hairline [&_td]:px-3 [&_td]:py-1.5 [&_img]:max-w-full [&_img]:h-auto [&_img]:rounded-lg [&_img]:my-4 [&_a]:text-accent [&_a]:underline"
              dangerouslySetInnerHTML={{ __html: renderedChapterHtml }}
            />

            {/* Bottom Chapter Pager */}
            <footer className="pt-8 mt-10 border-t border-hairline flex items-center justify-between gap-4 text-xs">
              <button
                type="button"
                disabled={safeIdx <= 0}
                onClick={() => selectChapter(safeIdx - 1)}
                className="px-3 py-2 rounded-lg border border-hairline bg-surface hover:bg-subtle disabled:opacity-35 text-ink-secondary hover:text-ink inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {safeIdx > 0 ? book.chapters[safeIdx - 1].title : '已是第一章'}
                </span>
              </button>

              <button
                type="button"
                disabled={safeIdx >= totalChapters - 1}
                onClick={() => selectChapter(safeIdx + 1)}
                className="px-3 py-2 rounded-lg border border-hairline bg-surface hover:bg-subtle disabled:opacity-35 text-ink-secondary hover:text-ink inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <span>
                  {safeIdx < totalChapters - 1
                    ? book.chapters[safeIdx + 1].title
                    : '已读完全书'}
                </span>
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </footer>
          </article>
        </div>
      </div>
    );
  }
);

EpubViewer.displayName = 'EpubViewer';
export default EpubViewer;

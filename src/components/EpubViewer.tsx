import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { BookOpen, ChevronLeft, ChevronRight, FileText } from './ThemedIcons';
import type { OutlineNodeItem } from './OutlinePanel';
import { loadEpubBytesForDoc, saveEpubBytesForDoc } from '../utils/docBinaryStore';
import {
  epubBookToMarkdown,
  parseEpubBytes,
  type ParsedEpubBook,
} from '../utils/epubCodec';
import { readLocalBinaryFile } from '../utils/localFileBridge';

export interface EpubViewerHandle {
  jumpToChapter: (chapterIndex: number) => void;
}

interface EpubViewerProps {
  docId: string;
  title: string;
  filePath?: string;
  proseFontClass?: string;
  onConvertToMarkdown: (markdown: string, suggestedTitle: string) => void;
  onOutlineChange?: (items: OutlineNodeItem[]) => void;
  onActiveChapterChange?: (outlineId: string) => void;
  onNotify?: (msg: string) => void;
}

export const EpubViewer = forwardRef<EpubViewerHandle, EpubViewerProps>(
  (
    {
      docId,
      title,
      filePath,
      proseFontClass = 'font-prose-serif',
      onConvertToMarkdown,
      onOutlineChange,
      onActiveChapterChange,
      onNotify,
    },
    ref
  ) => {
    const [book, setBook] = useState<ParsedEpubBook | null>(null);
    const [chapterIdx, setChapterIdx] = useState<number>(0);
    const [loading, setLoading] = useState<boolean>(true);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const scrollContainerRef = useRef<HTMLDivElement>(null);

    const selectChapter = (nextIdx: number, targetBook: ParsedEpubBook | null = book) => {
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
    };

    useImperativeHandle(ref, () => ({
      jumpToChapter: (idx: number) => {
        selectChapter(idx);
      },
    }));

    useEffect(() => {
      let cancelled = false;
      setLoading(true);
      setErrorMsg(null);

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
          setChapterIdx(0);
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
          if (parsed.chapters[0] && onActiveChapterChange) {
            onActiveChapterChange(parsed.chapters[0].id);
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

    return (
      <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-canvas text-ink">
        {/* Clean Editorial Reader Toolbar */}
        <div className="no-print px-4 py-2 border-b border-hairline bg-surface flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0 text-xs text-ink-muted">
            <span className="font-medium text-ink truncate max-w-[240px]">
              {book.title}
            </span>
            <span aria-hidden="true">·</span>
            <span className="truncate max-w-[140px]">{book.author}</span>
            <span aria-hidden="true">·</span>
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
              className="h-7 max-w-[200px] px-2 rounded-md border border-hairline bg-canvas text-xs text-ink focus:outline-none focus:border-accent cursor-pointer"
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
              <span>提取本章为 Markdown</span>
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
                <span>全书转 Markdown</span>
              </button>
            )}
          </div>
        </div>

        {/* Monograph Chapter Reading Canvas */}
        <div
          ref={scrollContainerRef}
          className="flex-1 overflow-y-auto px-6 sm:px-12 py-10"
        >
          <article
            className={`max-w-3xl mx-auto ${proseFontClass} text-ink leading-relaxed space-y-6`}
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
              className="marklite-epub-prose text-[15px] leading-[1.8] text-ink space-y-4 [&_h1]:text-xl [&_h1]:font-semibold [&_h1]:mt-6 [&_h1]:mb-3 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:mt-5 [&_h2]:mb-2.5 [&_h3]:text-base [&_h3]:font-semibold [&_h3]:mt-4 [&_p]:my-3 [&_blockquote]:px-4 [&_blockquote]:py-1 [&_blockquote]:bg-subtle/60 [&_blockquote]:rounded-lg [&_blockquote]:text-ink-secondary [&_pre]:p-3.5 [&_pre]:rounded-xl [&_pre]:bg-subtle [&_pre]:border [&_pre]:border-hairline [&_pre]:overflow-x-auto [&_pre]:font-code [&_pre]:text-xs [&_code]:font-code [&_code]:text-[0.9em] [&_code]:px-1 [&_code]:py-0.5 [&_code]:rounded [&_code]:bg-subtle [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_table]:w-full [&_table]:border-collapse [&_th]:border [&_th]:border-hairline [&_th]:bg-subtle [&_th]:px-3 [&_th]:py-1.5 [&_th]:text-left [&_td]:border [&_td]:border-hairline [&_td]:px-3 [&_td]:py-1.5 [&_img]:max-w-full [&_img]:h-auto [&_img]:rounded-lg [&_img]:my-4 [&_a]:text-accent [&_a]:underline"
              dangerouslySetInnerHTML={{ __html: activeChapter.html }}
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

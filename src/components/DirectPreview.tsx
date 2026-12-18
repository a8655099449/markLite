import React, {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  ImageOff,
  Maximize2,
  Plus,
  X,
} from 'lucide-react';
import type {
  CanvasWidthMode,
  InlineToken,
  ParsedBlock,
  TableAlign,
} from '../types/editor';
import {
  appendTableColumn,
  appendTableRow,
  applyFormatAction,
  buildListTree,
  insertImageMarkdown,
  isRelativeMarkdownHref,
  parseMarkdownBlocks,
  replaceBlockLines,
  resolveImageSrc,
  toggleTaskAtLine,
  type ListTreeGroup,
} from '../utils/markdown';
import {
  detectSlashTrigger,
  filterSlashCommands,
  type SlashCommandItem,
} from '../utils/multiCursor';
import { SlashMenuPopup } from './SlashMenuPopup';

export interface PastedImageMarkdownItem {
  altText: string;
  markdownSrc: string;
}

export interface DirectPreviewHandle {
  scrollToLineSilent: (lineOneBased: number) => void;
  getTopVisibleLine: () => number;
}

interface DirectPreviewProps {
  markdown: string;
  onChange: (nextMarkdown: string) => void;
  onPasteImages?: (files: File[]) => Promise<PastedImageMarkdownItem[]>;
  onEditorBlur?: () => void;
  onOpenRelativeDoc?: (href: string) => void;
  onScrollLine?: (lineOneBased: number) => void;
  imageAssets?: Record<string, string>;
  docFilePath?: string;
  interactive: boolean;
  proseFontClass: string;
  canvasWidth?: CanvasWidthMode;
  isSplitPane?: boolean;
  scrollRatio?: number;
  searchQuery?: string;
  searchCaseSensitive?: boolean;
  activeSearchBlockId?: string | null;
}

function alignClass(align?: TableAlign): string {
  if (align === 'center') return 'text-center';
  if (align === 'right') return 'text-right';
  return 'text-left';
}

const HighlightedText: React.FC<{
  text: string;
  query?: string;
  caseSensitive?: boolean;
  isActiveBlock?: boolean;
}> = ({ text, query, caseSensitive, isActiveBlock }) => {
  if (!query) {
    return <>{text}</>;
  }
  const haystack = caseSensitive ? text : text.toLowerCase();
  const needle = caseSensitive ? query : query.toLowerCase();
  if (!needle) {
    return <>{text}</>;
  }

  const parts: React.ReactNode[] = [];
  let fromIndex = 0;
  let keyIdx = 0;
  while (fromIndex <= haystack.length - needle.length) {
    const idx = haystack.indexOf(needle, fromIndex);
    if (idx === -1) break;
    if (idx > fromIndex) {
      parts.push(
        <React.Fragment key={keyIdx++}>
          {text.slice(fromIndex, idx)}
        </React.Fragment>
      );
    }
    parts.push(
      <mark
        key={keyIdx++}
        className={
          isActiveBlock
            ? 'rounded px-0.5 bg-amber-400/55 text-ink ring-1 ring-amber-500/70'
            : 'rounded px-0.5 bg-amber-300/35 text-ink'
        }
      >
        {text.slice(idx, idx + needle.length)}
      </mark>
    );
    fromIndex = idx + Math.max(1, needle.length);
  }
  if (parts.length === 0) {
    return <>{text}</>;
  }
  if (fromIndex < text.length) {
    parts.push(
      <React.Fragment key={keyIdx++}>{text.slice(fromIndex)}</React.Fragment>
    );
  }
  return <>{parts}</>;
};

const SafeMarkdownImage: React.FC<{
  src: string;
  alt: string;
  imageAssets?: Record<string, string>;
  docFilePath?: string;
  onZoom?: (resolvedSrc: string, alt: string) => void;
}> = ({ src, alt, imageAssets, docFilePath, onZoom }) => {
  const resolvedSrc = resolveImageSrc(src, imageAssets, docFilePath);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [resolvedSrc]);

  if (failed || !resolvedSrc || resolvedSrc === '#') {
    return (
      <span className="inline-flex items-center gap-2 px-3.5 py-2.5 my-2 rounded-lg border bg-subtle border-hairline text-ink-muted text-xs">
        <ImageOff className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>图片：{alt || '未提供描述'}</span>
      </span>
    );
  }

  return (
    <span className="group/img relative inline-block my-3 max-w-full">
      <img
        src={resolvedSrc}
        alt={alt || 'Markdown 插图'}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        onClick={(e) => {
          if (onZoom) {
            e.stopPropagation();
            onZoom(resolvedSrc, alt || 'Markdown 插图');
          }
        }}
        className={`max-w-full rounded-xl border border-hairline block ${
          onZoom ? 'cursor-zoom-in' : ''
        }`}
      />
      {onZoom && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onZoom(resolvedSrc, alt || 'Markdown 插图');
          }}
          aria-label="放大查看图片"
          title="点击放大查看"
          className="no-print opacity-0 group-hover/img:opacity-100 focus:opacity-100 absolute right-2.5 bottom-2.5 w-7 h-7 rounded-lg bg-surface/90 border border-hairline text-ink-secondary hover:text-ink flex items-center justify-center shadow-sm transition-opacity cursor-pointer"
        >
          <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      )}
    </span>
  );
};

const InlineTokensView: React.FC<{
  tokens: InlineToken[];
  imageAssets?: Record<string, string>;
  docFilePath?: string;
  searchQuery?: string;
  searchCaseSensitive?: boolean;
  isActiveSearchBlock?: boolean;
  onZoomImage?: (resolvedSrc: string, alt: string) => void;
  onOpenRelativeDoc?: (href: string) => void;
}> = ({
  tokens,
  imageAssets,
  docFilePath,
  searchQuery,
  searchCaseSensitive,
  isActiveSearchBlock,
  onZoomImage,
  onOpenRelativeDoc,
}) => {
  return (
    <>
      {tokens.map((tok, idx) => {
        switch (tok.type) {
          case 'text':
            return (
              <HighlightedText
                key={idx}
                text={tok.value}
                query={searchQuery}
                caseSensitive={searchCaseSensitive}
                isActiveBlock={isActiveSearchBlock}
              />
            );
          case 'code':
            return (
              <code key={idx}>
                <HighlightedText
                  text={tok.value}
                  query={searchQuery}
                  caseSensitive={searchCaseSensitive}
                  isActiveBlock={isActiveSearchBlock}
                />
              </code>
            );
          case 'bold':
            return (
              <strong key={idx}>
                <InlineTokensView
                  tokens={tok.children}
                  imageAssets={imageAssets}
                  docFilePath={docFilePath}
                  searchQuery={searchQuery}
                  searchCaseSensitive={searchCaseSensitive}
                  isActiveSearchBlock={isActiveSearchBlock}
                  onZoomImage={onZoomImage}
                  onOpenRelativeDoc={onOpenRelativeDoc}
                />
              </strong>
            );
          case 'italic':
            return (
              <em key={idx}>
                <InlineTokensView
                  tokens={tok.children}
                  imageAssets={imageAssets}
                  docFilePath={docFilePath}
                  searchQuery={searchQuery}
                  searchCaseSensitive={searchCaseSensitive}
                  isActiveSearchBlock={isActiveSearchBlock}
                  onZoomImage={onZoomImage}
                  onOpenRelativeDoc={onOpenRelativeDoc}
                />
              </em>
            );
          case 'strike':
            return (
              <del key={idx}>
                <InlineTokensView
                  tokens={tok.children}
                  imageAssets={imageAssets}
                  docFilePath={docFilePath}
                  searchQuery={searchQuery}
                  searchCaseSensitive={searchCaseSensitive}
                  isActiveSearchBlock={isActiveSearchBlock}
                  onZoomImage={onZoomImage}
                  onOpenRelativeDoc={onOpenRelativeDoc}
                />
              </del>
            );
          case 'highlight':
            return (
              <mark key={idx}>
                <InlineTokensView
                  tokens={tok.children}
                  imageAssets={imageAssets}
                  docFilePath={docFilePath}
                  searchQuery={searchQuery}
                  searchCaseSensitive={searchCaseSensitive}
                  isActiveSearchBlock={isActiveSearchBlock}
                  onZoomImage={onZoomImage}
                  onOpenRelativeDoc={onOpenRelativeDoc}
                />
              </mark>
            );
          case 'link': {
            const isAnchor = tok.href.startsWith('#');
            const isLocalMd = isRelativeMarkdownHref(tok.href);
            return (
              <a
                key={idx}
                href={tok.href}
                target={isAnchor || isLocalMd ? undefined : '_blank'}
                rel={isAnchor || isLocalMd ? undefined : 'noopener noreferrer'}
                onClick={(e) => {
                  e.stopPropagation();
                  if (isAnchor) {
                    e.preventDefault();
                    const rawId = decodeURIComponent(tok.href.slice(1));
                    if (!rawId) return;
                    const exact = document.getElementById(rawId);
                    if (exact) {
                      exact.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      return;
                    }
                    const lower = rawId.toLowerCase();
                    const headings = document.querySelectorAll('.md-prose [id^="h-"]');
                    for (const el of Array.from(headings)) {
                      if (
                        el.id.toLowerCase().includes(lower) ||
                        (el.textContent || '').trim().toLowerCase() === lower
                      ) {
                        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        break;
                      }
                    }
                    return;
                  }
                  if (isLocalMd && onOpenRelativeDoc) {
                    e.preventDefault();
                    onOpenRelativeDoc(tok.href);
                  }
                }}
              >
                <InlineTokensView
                  tokens={tok.label}
                  imageAssets={imageAssets}
                  docFilePath={docFilePath}
                  searchQuery={searchQuery}
                  searchCaseSensitive={searchCaseSensitive}
                  isActiveSearchBlock={isActiveSearchBlock}
                  onZoomImage={onZoomImage}
                  onOpenRelativeDoc={onOpenRelativeDoc}
                />
              </a>
            );
          }
          case 'image':
            return (
              <SafeMarkdownImage
                key={idx}
                src={tok.src}
                alt={tok.alt}
                imageAssets={imageAssets}
                docFilePath={docFilePath}
                onZoom={onZoomImage}
              />
            );
        }
      })}
    </>
  );
};

const NestedListGroups: React.FC<{
  groups: ListTreeGroup[];
  onToggleTask: (lineIndex: number) => void;
  imageAssets?: Record<string, string>;
  docFilePath?: string;
  searchQuery?: string;
  searchCaseSensitive?: boolean;
  isActiveSearchBlock?: boolean;
  onZoomImage?: (resolvedSrc: string, alt: string) => void;
  onOpenRelativeDoc?: (href: string) => void;
  nested?: boolean;
}> = ({
  groups,
  onToggleTask,
  imageAssets,
  docFilePath,
  searchQuery,
  searchCaseSensitive,
  isActiveSearchBlock,
  onZoomImage,
  onOpenRelativeDoc,
  nested = false,
}) => {
  return (
    <>
      {groups.map((group, gIdx) => {
        const ListTag = group.ordered ? 'ol' : 'ul';
        return (
          <ListTag
            key={gIdx}
            className={nested ? 'my-1' : undefined}
          >
            {group.nodes.map((node) => {
              const item = node.item;
              const childView =
                node.children.length > 0 ? (
                  <NestedListGroups
                    groups={node.children}
                    onToggleTask={onToggleTask}
                    imageAssets={imageAssets}
                    docFilePath={docFilePath}
                    searchQuery={searchQuery}
                    searchCaseSensitive={searchCaseSensitive}
                    isActiveSearchBlock={isActiveSearchBlock}
                    onZoomImage={onZoomImage}
                    onOpenRelativeDoc={onOpenRelativeDoc}
                    nested={true}
                  />
                ) : null;

              if (item.isTask) {
                return (
                  <li key={item.lineIndex} className="md-task-item">
                    <input
                      type="checkbox"
                      checked={Boolean(item.checked)}
                      onChange={() => onToggleTask(item.lineIndex)}
                      onClick={(e) => e.stopPropagation()}
                      aria-label={`待办项（第 ${item.lineIndex + 1} 行）`}
                      className="mt-1.5 w-4 h-4 rounded cursor-pointer shrink-0 accent-accent"
                    />
                    <div className="min-w-0 flex-1">
                      <span
                        className={
                          item.checked ? 'line-through text-ink-muted' : 'text-ink'
                        }
                      >
                        <InlineTokensView
                          tokens={item.tokens}
                          imageAssets={imageAssets}
                          docFilePath={docFilePath}
                          searchQuery={searchQuery}
                          searchCaseSensitive={searchCaseSensitive}
                          isActiveSearchBlock={isActiveSearchBlock}
                          onZoomImage={onZoomImage}
                          onOpenRelativeDoc={onOpenRelativeDoc}
                        />
                      </span>
                      {childView}
                    </div>
                  </li>
                );
              }

              return (
                <li key={item.lineIndex}>
                  <InlineTokensView
                    tokens={item.tokens}
                    imageAssets={imageAssets}
                    docFilePath={docFilePath}
                    searchQuery={searchQuery}
                    searchCaseSensitive={searchCaseSensitive}
                    isActiveSearchBlock={isActiveSearchBlock}
                    onZoomImage={onZoomImage}
                    onOpenRelativeDoc={onOpenRelativeDoc}
                  />
                  {childView}
                </li>
              );
            })}
          </ListTag>
        );
      })}
    </>
  );
};

const FrontmatterCard: React.FC<{
  block: Extract<ParsedBlock, { type: 'frontmatter' }>;
  searchQuery?: string;
  searchCaseSensitive?: boolean;
  isActiveSearchBlock?: boolean;
}> = ({ block, searchQuery, searchCaseSensitive, isActiveSearchBlock }) => {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="my-2 mb-5 rounded-xl border border-hairline bg-subtle/50 text-xs overflow-hidden">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setExpanded((prev) => !prev);
        }}
        className="w-full px-3 py-2 flex items-center justify-between text-ink-secondary hover:text-ink transition-colors cursor-pointer select-none"
      >
        <span className="inline-flex items-center gap-1.5 font-medium">
          {expanded ? (
            <ChevronDown className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
          )}
          <span>文档属性（YAML Frontmatter）</span>
        </span>
        <span className="text-[11px] text-ink-muted tabular-nums">
          {block.entries.length} 项
        </span>
      </button>
      {expanded && (
        <div className="px-3 pb-2.5 pt-1 border-t border-hairline/70 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
          {block.entries.map((entry, idx) => (
            <React.Fragment key={idx}>
              <span className="font-code text-[11px] text-ink-muted">
                <HighlightedText
                  text={entry.key}
                  query={searchQuery}
                  caseSensitive={searchCaseSensitive}
                  isActiveBlock={isActiveSearchBlock}
                />
              </span>
              <span className="text-ink break-words">
                <HighlightedText
                  text={entry.value || '—'}
                  query={searchQuery}
                  caseSensitive={searchCaseSensitive}
                  isActiveBlock={isActiveSearchBlock}
                />
              </span>
            </React.Fragment>
          ))}
        </div>
      )}
    </div>
  );
};

const CodeBlockCard: React.FC<{
  block: Extract<ParsedBlock, { type: 'code' }>;
  searchQuery?: string;
  searchCaseSensitive?: boolean;
  isActiveSearchBlock?: boolean;
}> = ({ block, searchQuery, searchCaseSensitive, isActiveSearchBlock }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(block.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="group/code relative my-4 rounded-xl border bg-code-bg border-code-border overflow-hidden">
      {block.language && (
        <span className="absolute left-3 top-2 text-[10px] font-code uppercase tracking-wider text-ink-muted/70 select-none pointer-events-none">
          {block.language}
        </span>
      )}
      <button
        type="button"
        onClick={handleCopy}
        aria-label="复制代码"
        className="no-print opacity-0 group-hover/code:opacity-100 focus:opacity-100 absolute right-2.5 top-2 inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-ui bg-surface border border-hairline text-ink-secondary hover:text-ink transition-opacity cursor-pointer"
      >
        {copied ? (
          <>
            <Check className="w-3 h-3" aria-hidden="true" />
            <span>已复制</span>
          </>
        ) : (
          <>
            <Copy className="w-3 h-3" aria-hidden="true" />
            <span>复制</span>
          </>
        )}
      </button>
      <pre className={`!my-0 !border-0 !rounded-none ${block.language ? '!pt-7' : ''}`}>
        <code>
          {block.codeTokens.map((tok, i) => {
            const cls =
              tok.type === 'keyword'
                ? 'tok-kw'
                : tok.type === 'string'
                  ? 'tok-str'
                  : tok.type === 'comment'
                    ? 'tok-cmt'
                    : tok.type === 'number'
                      ? 'tok-num'
                      : '';
            const content = searchQuery ? (
              <HighlightedText
                text={tok.value}
                query={searchQuery}
                caseSensitive={searchCaseSensitive}
                isActiveBlock={isActiveSearchBlock}
              />
            ) : (
              tok.value
            );
            return cls ? (
              <span key={i} className={cls}>
                {content}
              </span>
            ) : (
              <React.Fragment key={i}>{content}</React.Fragment>
            );
          })}
        </code>
      </pre>
    </div>
  );
};

export const DirectPreview = React.forwardRef<DirectPreviewHandle, DirectPreviewProps>(
  (
    {
      markdown,
      onChange,
      onPasteImages,
      onEditorBlur,
      onOpenRelativeDoc,
      onScrollLine,
      imageAssets,
      docFilePath,
      interactive,
      proseFontClass,
      canvasWidth = 'standard',
      isSplitPane = false,
      scrollRatio,
      searchQuery,
      searchCaseSensitive,
      activeSearchBlockId,
    },
    ref
  ) => {
    const blocks = useMemo(() => parseMarkdownBlocks(markdown), [markdown]);
    const [editingBlockId, setEditingBlockId] = useState<string | null>(null);
    const [draftRaw, setDraftRaw] = useState('');
    const [appendingNew, setAppendingNew] = useState(false);
    const [newParagraphDraft, setNewParagraphDraft] = useState('');
    const [slashCursor, setSlashCursor] = useState<number>(0);
    const [slashActiveIdx, setSlashActiveIdx] = useState<number>(0);
    const [slashDismissed, setSlashDismissed] = useState<boolean>(false);
    const [lightboxImage, setLightboxImage] = useState<{ src: string; alt: string } | null>(
      null
    );
    const [lightboxActualSize, setLightboxActualSize] = useState(false);

    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const blockTextareaRef = useRef<HTMLTextAreaElement>(null);
    const appendTextareaRef = useRef<HTMLTextAreaElement>(null);
    const skipNextBlurRef = useRef(false);
    const pendingCursorRef = useRef<'start' | 'end' | null>(null);

    useImperativeHandle(ref, () => ({
      scrollToLineSilent: (lineOneBased: number) => {
        const container = scrollContainerRef.current;
        if (!container) return;
        const blockEls = Array.from(
          container.querySelectorAll<HTMLElement>('[data-start-line]')
        );
        if (blockEls.length === 0) return;

        let targetEl = blockEls[0];
        for (const el of blockEls) {
          const s = Number(el.dataset.startLine || '1');
          const e = Number(el.dataset.endLine || String(s));
          if (lineOneBased >= s && lineOneBased <= e) {
            targetEl = el;
            break;
          }
          if (s <= lineOneBased) {
            targetEl = el;
          }
        }
        const containerRect = container.getBoundingClientRect();
        const elRect = targetEl.getBoundingClientRect();
        container.scrollTop = Math.max(
          0,
          elRect.top - containerRect.top + container.scrollTop - 24
        );
      },
      getTopVisibleLine: () => {
        const container = scrollContainerRef.current;
        if (!container) return 1;
        const containerRect = container.getBoundingClientRect();
        const blockEls = container.querySelectorAll<HTMLElement>('[data-start-line]');
        for (const el of Array.from(blockEls)) {
          const rect = el.getBoundingClientRect();
          if (rect.bottom > containerRect.top + 16) {
            return Number(el.dataset.startLine || '1');
          }
        }
        return 1;
      },
    }));

    useEffect(() => {
      if (scrollRatio === undefined || !scrollContainerRef.current) return;
      const el = scrollContainerRef.current;
      const maxScroll = el.scrollHeight - el.clientHeight;
      if (maxScroll > 0) {
        el.scrollTop = scrollRatio * maxScroll;
      }
    }, [scrollRatio]);

    useEffect(() => {
      if (!activeSearchBlockId || !scrollContainerRef.current) return;
      const target = scrollContainerRef.current.querySelector(
        `[data-block-id="${activeSearchBlockId}"]`
      );
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, [activeSearchBlockId]);

    useEffect(() => {
      if (!lightboxImage) return;
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          setLightboxImage(null);
        }
      };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
    }, [lightboxImage]);

    useEffect(() => {
      if (!editingBlockId || !pendingCursorRef.current) return;
      const mode = pendingCursorRef.current;
      pendingCursorRef.current = null;
      requestAnimationFrame(() => {
        const ta = blockTextareaRef.current;
        if (!ta) return;
        ta.focus();
        const pos = mode === 'end' ? ta.value.length : 0;
        ta.setSelectionRange(pos, pos);
      });
    }, [editingBlockId]);

    const startEditBlock = (
      block: ParsedBlock,
      cursorTarget?: 'start' | 'end'
    ) => {
      if (!interactive) return;
      if (!cursorTarget) {
        const selection = window.getSelection();
        if (selection && selection.toString().length > 0) {
          return;
        }
      }
      skipNextBlurRef.current = false;
      pendingCursorRef.current = cursorTarget || null;
      setAppendingNew(false);
      setEditingBlockId(block.id);
      setDraftRaw(block.raw);
      setSlashDismissed(false);
    };

    const commitBlockEdit = (block: ParsedBlock, nextText: string = draftRaw) => {
      if (skipNextBlurRef.current) {
        skipNextBlurRef.current = false;
        return;
      }
      const next = replaceBlockLines(
        markdown,
        block.startLine,
        block.endLine,
        nextText
      );
      onChange(next);
      setEditingBlockId(null);
      setSlashDismissed(false);
      onEditorBlur?.();
    };

    const cancelBlockEdit = () => {
      skipNextBlurRef.current = true;
      setEditingBlockId(null);
      setDraftRaw('');
      setSlashDismissed(false);
    };

    const commitNewParagraph = () => {
      if (skipNextBlurRef.current) {
        skipNextBlurRef.current = false;
        return;
      }
      const trimmed = newParagraphDraft.trim();
      if (trimmed) {
        const separator =
          markdown.trim() === '' ? '' : markdown.endsWith('\n\n') ? '' : '\n\n';
        onChange(`${markdown}${separator}${newParagraphDraft}`);
      }
      setNewParagraphDraft('');
      setAppendingNew(false);
      setSlashDismissed(false);
      onEditorBlur?.();
    };

    const cancelNewParagraph = () => {
      skipNextBlurRef.current = true;
      setNewParagraphDraft('');
      setAppendingNew(false);
      setSlashDismissed(false);
    };

    const activeDraftText = editingBlockId
      ? draftRaw
      : appendingNew
        ? newParagraphDraft
        : '';
    const activeSlashTrigger = useMemo(() => {
      if ((!editingBlockId && !appendingNew) || slashDismissed) return null;
      return detectSlashTrigger(activeDraftText, slashCursor);
    }, [activeDraftText, appendingNew, editingBlockId, slashCursor, slashDismissed]);

    const activeSlashItems = useMemo(() => {
      if (!activeSlashTrigger) return [];
      return filterSlashCommands(activeSlashTrigger.query);
    }, [activeSlashTrigger]);

    const applyPreviewSlashCommand = (item: SlashCommandItem) => {
      if (!activeSlashTrigger) return;
      const cleaned =
        activeDraftText.slice(0, activeSlashTrigger.triggerStart) +
        activeDraftText.slice(activeSlashTrigger.triggerEnd);
      const res = applyFormatAction(
        cleaned,
        activeSlashTrigger.triggerStart,
        activeSlashTrigger.triggerStart,
        item.action
      );
      setSlashDismissed(false);
      if (editingBlockId) {
        setDraftRaw(res.value);
        setSlashCursor(res.selectionEnd);
        requestAnimationFrame(() => {
          blockTextareaRef.current?.focus();
          blockTextareaRef.current?.setSelectionRange(
            res.selectionStart,
            res.selectionEnd
          );
        });
      } else if (appendingNew) {
        setNewParagraphDraft(res.value);
        setSlashCursor(res.selectionEnd);
        requestAnimationFrame(() => {
          appendTextareaRef.current?.focus();
          appendTextareaRef.current?.setSelectionRange(
            res.selectionStart,
            res.selectionEnd
          );
        });
      }
    };

    const handleTextareaImagePaste = async (
      e: React.ClipboardEvent<HTMLTextAreaElement>,
      target: 'block' | 'append'
    ) => {
      if (!onPasteImages) return;
      const items = Array.from(e.clipboardData?.files || []).filter((f) =>
        f.type.startsWith('image/')
      );
      if (items.length === 0) return;
      e.preventDefault();
      e.stopPropagation();

      const el = e.currentTarget;
      const selStart = el.selectionStart;
      const selEnd = el.selectionEnd;
      const uploaded = await onPasteImages(items);
      if (uploaded.length === 0) return;

      const applyTo = (prev: string) => {
        let current = prev;
        let cursorStart = selStart;
        let cursorEnd = selEnd;
        for (const item of uploaded) {
          const res = insertImageMarkdown(
            current,
            cursorStart,
            cursorEnd,
            item.altText,
            item.markdownSrc
          );
          current = res.value;
          cursorStart = res.selectionStart;
          cursorEnd = res.selectionEnd;
        }
        return { value: current, cursor: cursorEnd };
      };

      if (target === 'block') {
        let nextCursor = selStart;
        setDraftRaw((prev) => {
          const res = applyTo(prev);
          nextCursor = res.cursor;
          return res.value;
        });
        requestAnimationFrame(() => {
          if (blockTextareaRef.current) {
            blockTextareaRef.current.focus();
            blockTextareaRef.current.setSelectionRange(nextCursor, nextCursor);
          }
        });
      } else {
        let nextCursor = selStart;
        setNewParagraphDraft((prev) => {
          const res = applyTo(prev);
          nextCursor = res.cursor;
          return res.value;
        });
        requestAnimationFrame(() => {
          if (appendTextareaRef.current) {
            appendTextareaRef.current.focus();
            appendTextareaRef.current.setSelectionRange(nextCursor, nextCursor);
          }
        });
      }
    };

    const handleTaskToggle = (lineIndex: number) => {
      onChange(toggleTaskAtLine(markdown, lineIndex));
    };

    const maxWidthClass = isSplitPane
      ? 'max-w-none'
      : canvasWidth === 'narrow'
        ? 'max-w-[620px]'
        : canvasWidth === 'wide'
          ? 'max-w-[920px]'
          : 'max-w-[740px]';

    const handleZoomImage = (src: string, alt: string) => {
      setLightboxActualSize(false);
      setLightboxImage({ src, alt });
    };

    const renderBlockContent = (block: ParsedBlock) => {
      const isActiveSearchBlock = Boolean(
        activeSearchBlockId && activeSearchBlockId === block.id
      );
      switch (block.type) {
        case 'frontmatter':
          return (
            <FrontmatterCard
              block={block}
              searchQuery={searchQuery}
              searchCaseSensitive={searchCaseSensitive}
              isActiveSearchBlock={isActiveSearchBlock}
            />
          );

        case 'heading': {
          const HeadingTag = `h${block.level}` as
            | 'h1'
            | 'h2'
            | 'h3'
            | 'h4'
            | 'h5'
            | 'h6';
          return (
            <HeadingTag id={block.headingId}>
              {block.tokens.length > 0 ? (
                <InlineTokensView
                  tokens={block.tokens}
                  imageAssets={imageAssets}
                  docFilePath={docFilePath}
                  searchQuery={searchQuery}
                  searchCaseSensitive={searchCaseSensitive}
                  isActiveSearchBlock={isActiveSearchBlock}
                  onZoomImage={handleZoomImage}
                  onOpenRelativeDoc={onOpenRelativeDoc}
                />
              ) : (
                <span className="text-ink-muted/40 font-normal select-none">
                  标题
                </span>
              )}
            </HeadingTag>
          );
        }

        case 'paragraph':
          return (
            <p>
              {block.lines.map((lineTokens, idx) => (
                <React.Fragment key={idx}>
                  {idx > 0 && <br />}
                  <InlineTokensView
                    tokens={lineTokens}
                    imageAssets={imageAssets}
                    docFilePath={docFilePath}
                    searchQuery={searchQuery}
                    searchCaseSensitive={searchCaseSensitive}
                    isActiveSearchBlock={isActiveSearchBlock}
                    onZoomImage={handleZoomImage}
                    onOpenRelativeDoc={onOpenRelativeDoc}
                  />
                </React.Fragment>
              ))}
            </p>
          );

        case 'code':
          return (
            <CodeBlockCard
              block={block}
              searchQuery={searchQuery}
              searchCaseSensitive={searchCaseSensitive}
              isActiveSearchBlock={isActiveSearchBlock}
            />
          );

        case 'blockquote':
          return (
            <blockquote>
              {block.paragraphs.map((p, idx) => (
                <p key={idx}>
                  <InlineTokensView
                    tokens={p}
                    imageAssets={imageAssets}
                    docFilePath={docFilePath}
                    searchQuery={searchQuery}
                    searchCaseSensitive={searchCaseSensitive}
                    isActiveSearchBlock={isActiveSearchBlock}
                    onZoomImage={handleZoomImage}
                    onOpenRelativeDoc={onOpenRelativeDoc}
                  />
                </p>
              ))}
            </blockquote>
          );

        case 'hr':
          return <hr />;

        case 'list':
          return (
            <NestedListGroups
              groups={buildListTree(block.items)}
              onToggleTask={handleTaskToggle}
              imageAssets={imageAssets}
              docFilePath={docFilePath}
              searchQuery={searchQuery}
              searchCaseSensitive={searchCaseSensitive}
              isActiveSearchBlock={isActiveSearchBlock}
              onZoomImage={handleZoomImage}
              onOpenRelativeDoc={onOpenRelativeDoc}
            />
          );

        case 'table':
          return (
            <div className="group/tbl relative my-4">
              <div className="overflow-x-auto">
                <table>
                  <thead>
                    <tr>
                      {block.headers.map((headerTokens, idx) => (
                        <th key={idx} className={alignClass(block.alignments[idx])}>
                          <InlineTokensView
                            tokens={headerTokens}
                            imageAssets={imageAssets}
                            docFilePath={docFilePath}
                            searchQuery={searchQuery}
                            searchCaseSensitive={searchCaseSensitive}
                            isActiveSearchBlock={isActiveSearchBlock}
                            onZoomImage={handleZoomImage}
                            onOpenRelativeDoc={onOpenRelativeDoc}
                          />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, rIdx) => (
                      <tr key={rIdx}>
                        {row.map((cellTokens, cIdx) => (
                          <td
                            key={cIdx}
                            className={alignClass(block.alignments[cIdx])}
                          >
                            <InlineTokensView
                              tokens={cellTokens}
                              imageAssets={imageAssets}
                              docFilePath={docFilePath}
                              searchQuery={searchQuery}
                              searchCaseSensitive={searchCaseSensitive}
                              isActiveSearchBlock={isActiveSearchBlock}
                              onZoomImage={handleZoomImage}
                              onOpenRelativeDoc={onOpenRelativeDoc}
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {interactive && (
                <div className="no-print opacity-0 group-hover/tbl:opacity-100 focus-within:opacity-100 mt-1.5 flex items-center justify-end gap-1.5 transition-opacity">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onChange(
                        appendTableRow(markdown, block.startLine, block.endLine)
                      );
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-hairline bg-surface text-[11px] text-ink-secondary hover:text-ink hover:bg-subtle cursor-pointer"
                  >
                    <Plus className="w-3 h-3" aria-hidden="true" />
                    <span>行</span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onChange(
                        appendTableColumn(markdown, block.startLine, block.endLine)
                      );
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-hairline bg-surface text-[11px] text-ink-secondary hover:text-ink hover:bg-subtle cursor-pointer"
                  >
                    <Plus className="w-3 h-3" aria-hidden="true" />
                    <span>列</span>
                  </button>
                </div>
              )}
            </div>
          );
      }
    };

    return (
      <>
        <div
          ref={scrollContainerRef}
          onScroll={() => {
            if (!onScrollLine || !scrollContainerRef.current) return;
            const container = scrollContainerRef.current;
            const containerRect = container.getBoundingClientRect();
            const blockEls = container.querySelectorAll<HTMLElement>('[data-start-line]');
            for (const el of Array.from(blockEls)) {
              const rect = el.getBoundingClientRect();
              if (rect.bottom > containerRect.top + 16) {
                onScrollLine(Number(el.dataset.startLine || '1'));
                break;
              }
            }
          }}
          className="print-canvas h-full min-h-0 min-w-0 bg-canvas overflow-y-auto flex justify-center"
        >
          <article
            className={`w-full ${maxWidthClass} px-6 sm:px-10 md:px-12 pt-10 md:pt-12 pb-[38vh] md-prose ${proseFontClass}`}
          >
            {blocks.map((block, blockIdx) => {
              const isEditing = interactive && editingBlockId === block.id;

              if (isEditing) {
                const rowCount = Math.max(1, draftRaw.split('\n').length);
                return (
                  <div
                    key={block.id}
                    data-block-id={block.id}
                    data-start-line={block.startLine + 1}
                    data-end-line={block.endLine + 1}
                    className="relative my-2 -mx-3 px-3 py-2 rounded-lg bg-subtle/70 border border-hairline"
                  >
                    <textarea
                      ref={blockTextareaRef}
                      data-md-image-paste="true"
                      aria-label={`编辑第 ${block.startLine + 1} 行 Markdown`}
                      autoFocus
                      rows={rowCount}
                      value={draftRaw}
                      onChange={(e) => {
                        setSlashDismissed(false);
                        setSlashActiveIdx(0);
                        setSlashCursor(e.currentTarget.selectionStart);
                        setDraftRaw(e.target.value);
                      }}
                      onSelect={(e) => setSlashCursor(e.currentTarget.selectionStart)}
                      onPaste={(e) => void handleTextareaImagePaste(e, 'block')}
                      onBlur={() => commitBlockEdit(block)}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing) return;
                        if (activeSlashTrigger && activeSlashItems.length > 0) {
                          if (e.key === 'ArrowDown') {
                            e.preventDefault();
                            setSlashActiveIdx(
                              (idx) => (idx + 1) % activeSlashItems.length
                            );
                            return;
                          }
                          if (e.key === 'ArrowUp') {
                            e.preventDefault();
                            setSlashActiveIdx(
                              (idx) =>
                                (idx - 1 + activeSlashItems.length) %
                                activeSlashItems.length
                            );
                            return;
                          }
                          if (e.key === 'Enter' || e.key === 'Tab') {
                            e.preventDefault();
                            applyPreviewSlashCommand(
                              activeSlashItems[slashActiveIdx] || activeSlashItems[0]
                            );
                            return;
                          }
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            setSlashDismissed(true);
                            return;
                          }
                        }

                        const ta = e.currentTarget;
                        if (
                          e.key === 'ArrowUp' &&
                          ta.selectionStart === ta.selectionEnd &&
                          !draftRaw.slice(0, ta.selectionStart).includes('\n') &&
                          blockIdx > 0
                        ) {
                          e.preventDefault();
                          const prevBlock = blocks[blockIdx - 1];
                          skipNextBlurRef.current = true;
                          const nextDoc = replaceBlockLines(
                            markdown,
                            block.startLine,
                            block.endLine,
                            draftRaw
                          );
                          onChange(nextDoc);
                          startEditBlock(prevBlock, 'end');
                          return;
                        }

                        if (
                          e.key === 'ArrowDown' &&
                          ta.selectionStart === ta.selectionEnd &&
                          !draftRaw.slice(ta.selectionEnd).includes('\n') &&
                          blockIdx < blocks.length - 1
                        ) {
                          e.preventDefault();
                          const nextBlock = blocks[blockIdx + 1];
                          skipNextBlurRef.current = true;
                          const nextDoc = replaceBlockLines(
                            markdown,
                            block.startLine,
                            block.endLine,
                            draftRaw
                          );
                          onChange(nextDoc);
                          startEditBlock(nextBlock, 'start');
                          return;
                        }

                        if (
                          e.key === 'Backspace' &&
                          draftRaw === '' &&
                          blockIdx > 0
                        ) {
                          e.preventDefault();
                          const prevBlock = blocks[blockIdx - 1];
                          skipNextBlurRef.current = true;
                          const nextDoc = replaceBlockLines(
                            markdown,
                            block.startLine,
                            block.endLine,
                            ''
                          );
                          onChange(nextDoc);
                          startEditBlock(prevBlock, 'end');
                          return;
                        }

                        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                          e.preventDefault();
                          commitBlockEdit(block);
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          cancelBlockEdit();
                        }
                      }}
                      className="w-full resize-none bg-transparent text-ink caret-accent font-code text-[14.5px] leading-[1.75] focus:outline-none"
                    />
                    <div className="mt-1 flex items-center justify-end text-[10px] text-ink-muted/70 select-none">
                      / 插入 · ↑↓ 切块 · Ctrl+Enter 保存 · Esc 取消
                    </div>
                    {activeSlashTrigger && activeSlashItems.length > 0 && (
                      <SlashMenuPopup
                        items={activeSlashItems}
                        activeIndex={slashActiveIdx}
                        position={{ left: 12, top: Math.max(48, rowCount * 25 + 16) }}
                        onSelect={applyPreviewSlashCommand}
                        onHover={setSlashActiveIdx}
                      />
                    )}
                  </div>
                );
              }

              if (!interactive) {
                return (
                  <div
                    key={block.id}
                    data-block-id={block.id}
                    data-start-line={block.startLine + 1}
                    data-end-line={block.endLine + 1}
                  >
                    {renderBlockContent(block)}
                  </div>
                );
              }

              return (
                <div
                  key={block.id}
                  data-block-id={block.id}
                  data-start-line={block.startLine + 1}
                  data-end-line={block.endLine + 1}
                  role="button"
                  tabIndex={0}
                  aria-label={`点击编辑第 ${block.startLine + 1} 行内容`}
                  onClick={() => startEditBlock(block)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && e.target === e.currentTarget) {
                      e.preventDefault();
                      startEditBlock(block);
                    }
                  }}
                  className="rounded-md -mx-2 px-2 transition-colors hover:bg-subtle/40 cursor-text focus-visible:outline-1 focus-visible:outline-hairline"
                >
                  {renderBlockContent(block)}
                </div>
              );
            })}

            {/* Quiet Click-to-Append Area at Bottom of Direct Preview */}
            {interactive && (
              <div className="mt-2">
                {appendingNew ? (
                  <div className="relative my-2 -mx-3 px-3 py-2 rounded-lg bg-subtle/70 border border-hairline">
                    <textarea
                      ref={appendTextareaRef}
                      data-md-image-paste="true"
                      aria-label="继续输入新段落"
                      autoFocus
                      rows={Math.max(2, newParagraphDraft.split('\n').length)}
                      value={newParagraphDraft}
                      onChange={(e) => {
                        setSlashDismissed(false);
                        setSlashActiveIdx(0);
                        setSlashCursor(e.currentTarget.selectionStart);
                        setNewParagraphDraft(e.target.value);
                      }}
                      onSelect={(e) => setSlashCursor(e.currentTarget.selectionStart)}
                      onPaste={(e) => void handleTextareaImagePaste(e, 'append')}
                      onBlur={commitNewParagraph}
                      placeholder="输入 Markdown 或 / 插入语法块..."
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing) return;
                        if (activeSlashTrigger && activeSlashItems.length > 0) {
                          if (e.key === 'ArrowDown') {
                            e.preventDefault();
                            setSlashActiveIdx(
                              (idx) => (idx + 1) % activeSlashItems.length
                            );
                            return;
                          }
                          if (e.key === 'ArrowUp') {
                            e.preventDefault();
                            setSlashActiveIdx(
                              (idx) =>
                                (idx - 1 + activeSlashItems.length) %
                                activeSlashItems.length
                            );
                            return;
                          }
                          if (e.key === 'Enter' || e.key === 'Tab') {
                            e.preventDefault();
                            applyPreviewSlashCommand(
                              activeSlashItems[slashActiveIdx] || activeSlashItems[0]
                            );
                            return;
                          }
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            setSlashDismissed(true);
                            return;
                          }
                        }

                        const ta = e.currentTarget;
                        if (
                          e.key === 'ArrowUp' &&
                          ta.selectionStart === ta.selectionEnd &&
                          !newParagraphDraft.slice(0, ta.selectionStart).includes('\n') &&
                          blocks.length > 0
                        ) {
                          e.preventDefault();
                          const lastBlock = blocks[blocks.length - 1];
                          skipNextBlurRef.current = true;
                          if (newParagraphDraft.trim()) {
                            const sep =
                              markdown.trim() === ''
                                ? ''
                                : markdown.endsWith('\n\n')
                                  ? ''
                                  : '\n\n';
                            onChange(`${markdown}${sep}${newParagraphDraft}`);
                          }
                          setNewParagraphDraft('');
                          startEditBlock(lastBlock, 'end');
                          return;
                        }

                        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                          e.preventDefault();
                          commitNewParagraph();
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          cancelNewParagraph();
                        }
                      }}
                      className="w-full resize-none bg-transparent text-ink caret-accent font-code text-[14.5px] leading-[1.75] focus:outline-none"
                    />
                    <div className="mt-1 flex items-center justify-end text-[10px] text-ink-muted/70 select-none">
                      / 插入 · ↑ 返回上块 · Ctrl+Enter 保存 · Esc 取消
                    </div>
                    {activeSlashTrigger && activeSlashItems.length > 0 && (
                      <SlashMenuPopup
                        items={activeSlashItems}
                        activeIndex={slashActiveIdx}
                        position={{
                          left: 12,
                          top: Math.max(
                            60,
                            newParagraphDraft.split('\n').length * 25 + 16
                          ),
                        }}
                        onSelect={applyPreviewSlashCommand}
                        onHover={setSlashActiveIdx}
                      />
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    aria-label="继续输入新段落"
                    onClick={() => {
                      skipNextBlurRef.current = false;
                      setAppendingNew(true);
                    }}
                    className="w-full min-h-[120px] text-left text-sm text-ink-muted/40 hover:text-ink-muted/70 transition-colors cursor-text focus:outline-none pt-2"
                  >
                    {blocks.length === 0 ? '点击此处开始输入 Markdown...' : ''}
                  </button>
                )}
              </div>
            )}
          </article>
        </div>

        {/* Image Lightbox Preview */}
        {lightboxImage && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="图片放大预览"
            onClick={() => setLightboxImage(null)}
            className="no-print fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex flex-col items-center justify-center p-6 select-none"
          >
            <div className="absolute top-4 right-4 flex items-center gap-2">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxActualSize((prev) => !prev);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-surface/90 border border-hairline text-xs text-ink hover:bg-surface cursor-pointer"
              >
                {lightboxActualSize ? '适应屏幕' : '实际大小'}
              </button>
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                aria-label="关闭大图预览"
                className="w-8 h-8 rounded-lg bg-surface/90 border border-hairline text-ink hover:bg-surface flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div
              onClick={(e) => e.stopPropagation()}
              className="max-w-full max-h-[85vh] overflow-auto rounded-xl"
            >
              <img
                src={lightboxImage.src}
                alt={lightboxImage.alt}
                className={
                  lightboxActualSize
                    ? 'max-w-none rounded-xl shadow-2xl'
                    : 'max-w-[90vw] max-h-[82vh] object-contain rounded-xl shadow-2xl'
                }
              />
            </div>
            {lightboxImage.alt && (
              <p className="mt-3 text-xs text-white/80 max-w-lg truncate">
                {lightboxImage.alt}
              </p>
            )}
          </div>
        )}
      </>
    );
  }
);

DirectPreview.displayName = 'DirectPreview';

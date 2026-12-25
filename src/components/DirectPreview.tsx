import React, {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  ImageOff,
  Info,
  Lightbulb,
  Maximize2,
  MessageSquarePlus,
  OctagonAlert,
  Send,
  X,
} from './ThemedIcons';
import { CurlCardBlock } from './CurlCardBlock';
import { ImageLightbox, type LightboxImageTarget } from './ImageLightbox';
import { InteractiveMarkdownTable } from './InteractiveMarkdownTable';
import { MermaidDiagramCard } from './MermaidDiagramCard';
import { WysiwygProseSegment } from './WysiwygProseSegment';
import { useI18n } from '../i18n';
import type {
  CalloutVariant,
  CanvasWidthMode,
  InlineToken,
  ParsedBlock,
} from '../types/editor';
import { parseCurlCommand } from '../utils/curlParser';
import {
  computeInterpolatedBlockScrollTop,
  shouldEmitUserScrollSync,
} from '../utils/editorHistory';
import {
  buildListTree,
  isRelativeMarkdownHref,
  parseInlineTokens,
  parseMarkdownBlocks,
  replaceBlockLines,
  resolveImageSrc,
  toggleTaskAtLine,
  type ListTreeGroup,
} from '../utils/markdown';
import { parseLatexToMathAst, type MathAstNode } from '../utils/mathRender';
import { placeCaretAtEnd } from '../utils/wysiwygDomActions';
import {
  groupBlocksForWysiwyg,
  isProseEditableBlock,
} from '../utils/wysiwygMarkdownCodec';

export interface PastedImageMarkdownItem {
  altText: string;
  markdownSrc: string;
}

export interface DirectPreviewHandle {
  scrollToLineSilent: (lineOneBased: number) => void;
  getTopVisibleLine: () => number;
  selectAll: () => void;
}

interface DirectPreviewProps {
  markdown: string;
  onChange: (nextMarkdown: string) => void;
  onPasteImages?: (files: File[]) => Promise<PastedImageMarkdownItem[]>;
  onEditorBlur?: () => void;
  onOpenRelativeDoc?: (href: string) => void;
  onScrollLine?: (lineOneBased: number) => void;
  onContextMenu?: (e: React.MouseEvent<HTMLDivElement>) => void;
  imageAssets?: Record<string, string>;
  docFilePath?: string;
  interactive: boolean;
  tableInteractive?: boolean;
  proseFontClass: string;
  canvasWidth?: CanvasWidthMode;
  enableRichDiagrams?: boolean;
  focusMode?: boolean;
  isSplitPane?: boolean;
  scrollRatio?: number;
  searchQuery?: string;
  searchCaseSensitive?: boolean;
  activeSearchBlockId?: string | null;
  commentStatusMap?: Record<string, 'open' | 'resolved'>;
  activeCommentId?: string | null;
  nextCommentId?: string;
  onCreateComment?: (payload: {
    quote: string;
    content: string;
    commentId: string;
    patchedMarkdown?: string;
  }) => void;
  onSelectComment?: (commentId: string) => void;
}

const HighlightedLineSegment: React.FC<{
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

const HighlightedText: React.FC<{
  text: string;
  query?: string;
  caseSensitive?: boolean;
  isActiveBlock?: boolean;
}> = ({ text, query, caseSensitive, isActiveBlock }) => {
  if (!text.includes('\n')) {
    return (
      <HighlightedLineSegment
        text={text}
        query={query}
        caseSensitive={caseSensitive}
        isActiveBlock={isActiveBlock}
      />
    );
  }
  const lines = text.split('\n');
  return (
    <>
      {lines.map((segment, idx) => (
        <React.Fragment key={idx}>
          {idx > 0 && <br />}
          <HighlightedLineSegment
            text={segment}
            query={query}
            caseSensitive={caseSensitive}
            isActiveBlock={isActiveBlock}
          />
        </React.Fragment>
      ))}
    </>
  );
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
      <span
        data-md-image-src={src}
        data-md-image-alt={alt || ''}
        className="inline-flex items-center gap-2 px-3.5 py-2.5 my-2 rounded-lg border bg-subtle border-hairline text-ink-muted text-xs"
      >
        <ImageOff className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>图片：{alt || '未提供描述'}</span>
      </span>
    );
  }

  return (
    <span
      data-md-image-src={src}
      data-md-image-alt={alt || ''}
      className="group/img relative inline-block my-3 max-w-full"
    >
      <img
        src={resolvedSrc}
        alt={alt || 'Markdown 插图'}
        data-md-image-src={src}
        data-md-image-alt={alt || ''}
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
  enableRichDiagrams?: boolean;
  searchQuery?: string;
  searchCaseSensitive?: boolean;
  isActiveSearchBlock?: boolean;
  commentStatusMap?: Record<string, 'open' | 'resolved'>;
  activeCommentId?: string | null;
  onSelectComment?: (commentId: string) => void;
  onZoomImage?: (resolvedSrc: string, alt: string) => void;
  onOpenRelativeDoc?: (href: string) => void;
}> = ({
  tokens,
  imageAssets,
  docFilePath,
  enableRichDiagrams = true,
  searchQuery,
  searchCaseSensitive,
  isActiveSearchBlock,
  commentStatusMap,
  activeCommentId,
  onSelectComment,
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
          case 'math':
            return enableRichDiagrams ? (
              <MathFormulaView key={idx} formula={tok.value} display={false} />
            ) : (
              <code key={idx}>${tok.value}$</code>
            );
          case 'footnoteRef':
            return (
              <sup key={idx} className="ml-0.5">
                <a
                  href={`#fn-${tok.id}`}
                  id={`fnref-${tok.id}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    document
                      .getElementById(`fn-${tok.id}`)
                      ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  }}
                  className="text-accent hover:underline font-medium no-underline"
                >
                  [{tok.id}]
                </a>
              </sup>
            );
          case 'bold':
            return (
              <strong key={idx}>
                <InlineTokensView
                  tokens={tok.children}
                  imageAssets={imageAssets}
                  docFilePath={docFilePath}
                  enableRichDiagrams={enableRichDiagrams}
                  searchQuery={searchQuery}
                  searchCaseSensitive={searchCaseSensitive}
                  isActiveSearchBlock={isActiveSearchBlock}
                  commentStatusMap={commentStatusMap}
                  activeCommentId={activeCommentId}
                  onSelectComment={onSelectComment}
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
                  enableRichDiagrams={enableRichDiagrams}
                  searchQuery={searchQuery}
                  searchCaseSensitive={searchCaseSensitive}
                  isActiveSearchBlock={isActiveSearchBlock}
                  commentStatusMap={commentStatusMap}
                  activeCommentId={activeCommentId}
                  onSelectComment={onSelectComment}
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
                  enableRichDiagrams={enableRichDiagrams}
                  searchQuery={searchQuery}
                  searchCaseSensitive={searchCaseSensitive}
                  isActiveSearchBlock={isActiveSearchBlock}
                  commentStatusMap={commentStatusMap}
                  activeCommentId={activeCommentId}
                  onSelectComment={onSelectComment}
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
                  enableRichDiagrams={enableRichDiagrams}
                  searchQuery={searchQuery}
                  searchCaseSensitive={searchCaseSensitive}
                  isActiveSearchBlock={isActiveSearchBlock}
                  commentStatusMap={commentStatusMap}
                  activeCommentId={activeCommentId}
                  onSelectComment={onSelectComment}
                  onZoomImage={onZoomImage}
                  onOpenRelativeDoc={onOpenRelativeDoc}
                />
              </mark>
            );
          case 'commentMark': {
            const isResolved = commentStatusMap?.[tok.id] === 'resolved';
            const isActive = Boolean(activeCommentId && activeCommentId === tok.id);
            return (
              <span
                key={idx}
                className="ml-comment-mark"
                data-md-comment-id={tok.id}
                data-comment-resolved={isResolved ? 'true' : undefined}
                data-comment-active={isActive ? 'true' : undefined}
                onClick={(e) => {
                  const sel = window.getSelection();
                  if (sel && !sel.isCollapsed) return;
                  e.stopPropagation();
                  onSelectComment?.(tok.id);
                }}
              >
                <InlineTokensView
                  tokens={tok.children}
                  imageAssets={imageAssets}
                  docFilePath={docFilePath}
                  enableRichDiagrams={enableRichDiagrams}
                  searchQuery={searchQuery}
                  searchCaseSensitive={searchCaseSensitive}
                  isActiveSearchBlock={isActiveSearchBlock}
                  commentStatusMap={commentStatusMap}
                  activeCommentId={activeCommentId}
                  onSelectComment={onSelectComment}
                  onZoomImage={onZoomImage}
                  onOpenRelativeDoc={onOpenRelativeDoc}
                />
              </span>
            );
          }
          case 'link': {
            const isWikiLink = tok.href.startsWith('#wikilink:');
            const isAnchor = !isWikiLink && tok.href.startsWith('#');
            const isLocalMd = isRelativeMarkdownHref(tok.href);
            return (
              <a
                key={idx}
                href={tok.href}
                target={
                  isWikiLink || isAnchor || isLocalMd ? undefined : '_blank'
                }
                rel={
                  isWikiLink || isAnchor || isLocalMd
                    ? undefined
                    : 'noopener noreferrer'
                }
                className={
                  isWikiLink
                    ? 'text-accent underline decoration-dashed underline-offset-4 hover:decoration-solid'
                    : undefined
                }
                title={
                  isWikiLink
                    ? `双链文档：${decodeURIComponent(
                        tok.href.slice('#wikilink:'.length)
                      )}`
                    : undefined
                }
                onClick={(e) => {
                  e.stopPropagation();
                  if (isWikiLink && onOpenRelativeDoc) {
                    e.preventDefault();
                    onOpenRelativeDoc(tok.href);
                    return;
                  }
                  if (isAnchor) {
                    e.preventDefault();
                    const rawId = decodeURIComponent(tok.href.slice(1));
                    if (!rawId) return;
                    const exact = document.getElementById(rawId);
                    if (exact) {
                      exact.scrollIntoView({
                        behavior: 'smooth',
                        block: 'start',
                      });
                      return;
                    }
                    const lower = rawId.toLowerCase();
                    const headings =
                      document.querySelectorAll('.md-prose [id^="h-"]');
                    for (const el of Array.from(headings)) {
                      if (
                        el.id.toLowerCase().includes(lower) ||
                        (el.textContent || '').trim().toLowerCase() === lower
                      ) {
                        el.scrollIntoView({
                          behavior: 'smooth',
                          block: 'start',
                        });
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
                  enableRichDiagrams={enableRichDiagrams}
                  searchQuery={searchQuery}
                  searchCaseSensitive={searchCaseSensitive}
                  isActiveSearchBlock={isActiveSearchBlock}
                  commentStatusMap={commentStatusMap}
                  activeCommentId={activeCommentId}
                  onSelectComment={onSelectComment}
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

const MathNodeView: React.FC<{ node: MathAstNode }> = ({ node }) => {
  switch (node.kind) {
    case 'mi':
    case 'mn':
    case 'mo':
    case 'mtext':
      return React.createElement(node.kind, null, node.text);
    case 'mrow':
      return React.createElement(
        'mrow',
        null,
        ...node.children.map((ch, idx) =>
          React.createElement(MathNodeView, { key: idx, node: ch })
        )
      );
    case 'mfrac':
      return React.createElement(
        'mfrac',
        null,
        React.createElement(MathNodeView, { node: node.num }),
        React.createElement(MathNodeView, { node: node.den })
      );
    case 'msqrt':
      return React.createElement(
        'msqrt',
        null,
        React.createElement(MathNodeView, { node: node.inner })
      );
    case 'msup':
      return React.createElement(
        'msup',
        null,
        React.createElement(MathNodeView, { node: node.base }),
        React.createElement(MathNodeView, { node: node.sup })
      );
    case 'msub':
      return React.createElement(
        'msub',
        null,
        React.createElement(MathNodeView, { node: node.base }),
        React.createElement(MathNodeView, { node: node.sub })
      );
    case 'msubsup':
      return React.createElement(
        'msubsup',
        null,
        React.createElement(MathNodeView, { node: node.base }),
        React.createElement(MathNodeView, { node: node.sub }),
        React.createElement(MathNodeView, { node: node.sup })
      );
  }
};

const MathFormulaView: React.FC<{
  formula: string;
  display: boolean;
  editable?: boolean;
  onCommitFormula?: (nextFormula: string) => void;
  onEditorBlur?: () => void;
}> = ({ formula, display, editable = false, onCommitFormula, onEditorBlur }) => {
  const [editing, setEditing] = useState(false);
  const editRef = useRef<HTMLDivElement>(null);
  const ast = useMemo(() => parseLatexToMathAst(formula), [formula]);

  useLayoutEffect(() => {
    if (!editing || !editRef.current) return;
    editRef.current.textContent = formula;
    editRef.current.focus({ preventScroll: true });
    placeCaretAtEnd(editRef.current);
  }, [editing]);

  const mathEl = React.createElement(
    'math',
    {
      display: display ? 'block' : 'inline',
      className: display ? 'text-[16px] leading-relaxed' : 'text-[1.02em]',
    },
    React.createElement(MathNodeView, { node: ast })
  );

  if (!display) {
    return (
      <span className="inline-block align-middle mx-0.5 px-1 rounded bg-subtle/40 text-ink">
        {mathEl}
      </span>
    );
  }

  if (editable && editing) {
    return (
      <div className="my-4 py-3 px-4 rounded-xl border border-hairline bg-subtle/30 text-ink">
        <div
          ref={editRef}
          contentEditable
          suppressContentEditableWarning
          spellCheck={false}
          role="textbox"
          aria-label="编辑数学公式"
          onInput={() => {
            const next = (editRef.current?.textContent || '').trim();
            onCommitFormula?.(next);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) {
              e.preventDefault();
              editRef.current?.blur();
            }
          }}
          onBlur={() => {
            setEditing(false);
            onEditorBlur?.();
          }}
          className="font-code text-sm text-center outline-none caret-accent whitespace-pre-wrap"
        />
      </div>
    );
  }

  return (
    <div
      onClick={editable ? () => setEditing(true) : undefined}
      className={`my-4 py-3 px-4 rounded-xl border border-hairline bg-subtle/30 overflow-x-auto flex justify-center text-ink ${
        editable ? 'cursor-text hover:bg-subtle/45 transition-colors' : ''
      }`}
    >
      {mathEl}
    </div>
  );
};

const CALLOUT_STYLES: Record<
  CalloutVariant,
  { borderBg: string; titleCls: string; Icon: React.FC<{ className?: string }> }
> = {
  note: {
    borderBg: 'border-blue-500/35 bg-blue-500/[0.06]',
    titleCls: 'text-blue-600 dark:text-blue-400',
    Icon: Info,
  },
  tip: {
    borderBg: 'border-emerald-500/35 bg-emerald-500/[0.06]',
    titleCls: 'text-emerald-600 dark:text-emerald-400',
    Icon: Lightbulb,
  },
  important: {
    borderBg: 'border-violet-500/35 bg-violet-500/[0.06]',
    titleCls: 'text-violet-600 dark:text-violet-400',
    Icon: AlertCircle,
  },
  warning: {
    borderBg: 'border-amber-500/35 bg-amber-500/[0.06]',
    titleCls: 'text-amber-600 dark:text-amber-400',
    Icon: AlertTriangle,
  },
  caution: {
    borderBg: 'border-rose-500/35 bg-rose-500/[0.06]',
    titleCls: 'text-rose-600 dark:text-rose-400',
    Icon: OctagonAlert,
  },
};

const NestedListGroups: React.FC<{
  groups: ListTreeGroup[];
  onToggleTask: (lineIndex: number) => void;
  imageAssets?: Record<string, string>;
  docFilePath?: string;
  enableRichDiagrams?: boolean;
  searchQuery?: string;
  searchCaseSensitive?: boolean;
  isActiveSearchBlock?: boolean;
  commentStatusMap?: Record<string, 'open' | 'resolved'>;
  activeCommentId?: string | null;
  onSelectComment?: (commentId: string) => void;
  onZoomImage?: (resolvedSrc: string, alt: string) => void;
  onOpenRelativeDoc?: (href: string) => void;
  nested?: boolean;
}> = ({
  groups,
  onToggleTask,
  imageAssets,
  docFilePath,
  enableRichDiagrams = true,
  searchQuery,
  searchCaseSensitive,
  isActiveSearchBlock,
  commentStatusMap,
  activeCommentId,
  onSelectComment,
  onZoomImage,
  onOpenRelativeDoc,
  nested = false,
}) => {
  return (
    <>
      {groups.map((group, gIdx) => {
        const ListTag = group.ordered ? 'ol' : 'ul';
        return (
          <ListTag key={gIdx} className={nested ? 'my-1' : undefined}>
            {group.nodes.map((node) => {
              const item = node.item;
              const childView =
                node.children.length > 0 ? (
                  <NestedListGroups
                    groups={node.children}
                    onToggleTask={onToggleTask}
                    imageAssets={imageAssets}
                    docFilePath={docFilePath}
                    enableRichDiagrams={enableRichDiagrams}
                    searchQuery={searchQuery}
                    searchCaseSensitive={searchCaseSensitive}
                    isActiveSearchBlock={isActiveSearchBlock}
                    commentStatusMap={commentStatusMap}
                    activeCommentId={activeCommentId}
                    onSelectComment={onSelectComment}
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
                          item.checked
                            ? 'line-through text-ink-muted'
                            : 'text-ink'
                        }
                      >
                        <InlineTokensView
                          tokens={item.tokens}
                          imageAssets={imageAssets}
                          docFilePath={docFilePath}
                          enableRichDiagrams={enableRichDiagrams}
                          searchQuery={searchQuery}
                          searchCaseSensitive={searchCaseSensitive}
                          isActiveSearchBlock={isActiveSearchBlock}
                          commentStatusMap={commentStatusMap}
                          activeCommentId={activeCommentId}
                          onSelectComment={onSelectComment}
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
                  <span>
                    <InlineTokensView
                      tokens={item.tokens}
                      imageAssets={imageAssets}
                      docFilePath={docFilePath}
                      enableRichDiagrams={enableRichDiagrams}
                      searchQuery={searchQuery}
                      searchCaseSensitive={searchCaseSensitive}
                      isActiveSearchBlock={isActiveSearchBlock}
                      commentStatusMap={commentStatusMap}
                      activeCommentId={activeCommentId}
                      onSelectComment={onSelectComment}
                      onZoomImage={onZoomImage}
                      onOpenRelativeDoc={onOpenRelativeDoc}
                    />
                  </span>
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
    <div
      contentEditable={false}
      className="my-2 mb-5 rounded-xl border border-hairline bg-subtle/50 text-xs overflow-hidden"
    >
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
            <ChevronDown
              className="w-3.5 h-3.5 text-ink-muted"
              aria-hidden="true"
            />
          ) : (
            <ChevronRight
              className="w-3.5 h-3.5 text-ink-muted"
              aria-hidden="true"
            />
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

/**
 * CodeBlockCard with direct frameless in-place `<pre><code contentEditable>` editing when `editable` is true.
 * Zero `<textarea>`, zero triple-backtick fences, zero height/box shift!
 */
const CodeBlockCard: React.FC<{
  block: Extract<ParsedBlock, { type: 'code' }>;
  editable?: boolean;
  onCommitCodeBlock?: (nextLang: string, nextCode: string) => void;
  onEditorBlur?: () => void;
  onExitRawCard?: () => void;
  searchQuery?: string;
  searchCaseSensitive?: boolean;
  isActiveSearchBlock?: boolean;
}> = ({
  block,
  editable = false,
  onCommitCodeBlock,
  onEditorBlur,
  onExitRawCard,
  searchQuery,
  searchCaseSensitive,
  isActiveSearchBlock,
}) => {
  const { tr } = useI18n();
  const [copied, setCopied] = useState(false);
  const [editingCode, setEditingCode] = useState(false);
  const [langDraft, setLangDraft] = useState(block.language);
  const codeEditRef = useRef<HTMLElement>(null);
  const latestCodeRef = useRef(block.code);

  useEffect(() => {
    setLangDraft(block.language);
  }, [block.language]);

  useEffect(() => {
    if (!editingCode) {
      latestCodeRef.current = block.code;
    }
  }, [block.code, editingCode]);

  useLayoutEffect(() => {
    if (!editingCode || !codeEditRef.current) return;
    codeEditRef.current.textContent = latestCodeRef.current;
    codeEditRef.current.focus({ preventScroll: true });
    placeCaretAtEnd(codeEditRef.current);
  }, [editingCode]);

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(latestCodeRef.current);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  const hasHeaderBar = Boolean(editable || block.language || onExitRawCard);

  return (
    <div
      contentEditable={false}
      className="ml-code-card group/code relative my-4 rounded-xl border bg-code-bg border-code-border overflow-hidden"
    >
      {editable ? (
        <input
          type="text"
          value={langDraft}
          placeholder="text"
          aria-label={tr('代码块语言', 'Code block language')}
          onChange={(e) => {
            const nextLang = e.target.value.replace(/\s+/g, '');
            setLangDraft(nextLang);
            onCommitCodeBlock?.(nextLang, latestCodeRef.current);
          }}
          className="ml-code-lang absolute left-3 top-2 w-28 bg-transparent text-[10px] font-code uppercase tracking-wider text-ink-muted/75 focus:text-ink focus:outline-none"
        />
      ) : block.language ? (
        <span className="ml-code-lang absolute left-3 top-2 text-[10px] font-code uppercase tracking-wider text-ink-muted/70 select-none pointer-events-none">
          {block.language}
        </span>
      ) : null}

      <div className="ml-code-copy no-print opacity-0 group-hover/code:opacity-100 focus-within:opacity-100 absolute right-2.5 top-2 inline-flex items-center gap-1.5 transition-opacity">
        {onExitRawCard && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onExitRawCard();
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-ui bg-surface border border-hairline text-ink-secondary hover:text-ink cursor-pointer"
          >
            {tr('卡片视图', 'Card View')}
          </button>
        )}
        <button
          type="button"
          onClick={handleCopy}
          aria-label={tr('复制代码', 'Copy code')}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-ui bg-surface border border-hairline text-ink-secondary hover:text-ink cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3" aria-hidden="true" />
              <span>{tr('已复制', 'Copied')}</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" aria-hidden="true" />
              <span>{tr('复制', 'Copy')}</span>
            </>
          )}
        </button>
      </div>

      <pre
        onClick={() => {
          if (editable && !searchQuery && !editingCode) {
            setEditingCode(true);
          }
        }}
        className={`!my-0 !border-0 !rounded-none !shadow-none ${
          hasHeaderBar ? '!pt-8' : ''
        } ${editable && !searchQuery ? 'cursor-text' : ''}`}
      >
        {editable && !searchQuery && editingCode ? (
          <code
            ref={codeEditRef}
            contentEditable
            suppressContentEditableWarning
            spellCheck={false}
            role="textbox"
            aria-multiline="true"
            aria-label={tr('直接编辑代码块', 'Edit code block directly')}
            onInput={() => {
              const nextCode = (codeEditRef.current?.textContent || '').replace(
                /\r\n/g,
                '\n'
              );
              latestCodeRef.current = nextCode;
              onCommitCodeBlock?.(langDraft, nextCode);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Tab') {
                e.preventDefault();
                document.execCommand('insertText', false, '  ');
                return;
              }
              if (e.key === 'Enter') {
                e.preventDefault();
                document.execCommand('insertText', false, '\n');
                return;
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                codeEditRef.current?.blur();
              }
            }}
            onPaste={(e) => {
              e.preventDefault();
              const plain = e.clipboardData?.getData('text/plain') || '';
              if (plain) {
                document.execCommand('insertText', false, plain);
              }
            }}
            onBlur={() => {
              setEditingCode(false);
              onEditorBlur?.();
            }}
            className="block min-h-[1.5em] outline-none caret-accent whitespace-pre"
          />
        ) : (
          <code>
            {block.codeTokens.map((tok, i) => {
              const cls =
                tok.type === 'keyword'
                  ? 'tok-kw'
                  : tok.type === 'property'
                    ? 'tok-prop'
                    : tok.type === 'string'
                      ? 'tok-str'
                      : tok.type === 'comment'
                        ? 'tok-cmt'
                        : tok.type === 'number'
                          ? 'tok-num'
                          : tok.type === 'punctuation'
                            ? 'tok-punc'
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
        )}
      </pre>
    </div>
  );
};

interface MemoPreviewBlockProps {
  block: ParsedBlock;
  editableWidgets: boolean;
  tableInteractive: boolean;
  enableRichDiagrams: boolean;
  rawCurlCardOpen?: boolean;
  onToggleCurlRaw?: (blockId: string) => void;
  imageAssets?: Record<string, string>;
  docFilePath?: string;
  searchQuery?: string;
  searchCaseSensitive?: boolean;
  isActiveSearchBlock: boolean;
  commentStatusMap?: Record<string, 'open' | 'resolved'>;
  activeCommentId?: string | null;
  onSelectComment?: (commentId: string) => void;
  onToggleTask: (lineIndex: number) => void;
  onZoomImage: (resolvedSrc: string, alt: string) => void;
  onOpenRelativeDoc?: (href: string) => void;
  onReplaceBlockLines: (
    startLine: number,
    endLine: number,
    nextBlockRaw: string
  ) => void;
  onEditorBlur?: () => void;
}

const MemoPreviewBlock = React.memo<MemoPreviewBlockProps>(
  ({
    block,
    editableWidgets,
    tableInteractive,
    enableRichDiagrams,
    rawCurlCardOpen = false,
    onToggleCurlRaw,
    imageAssets,
    docFilePath,
    searchQuery,
    searchCaseSensitive,
    isActiveSearchBlock,
    commentStatusMap,
    activeCommentId,
    onSelectComment,
    onToggleTask,
    onZoomImage,
    onOpenRelativeDoc,
    onReplaceBlockLines,
    onEditorBlur,
  }) => {
    const commitCodeBlock = useCallback(
      (nextLang: string, nextCode: string) => {
        const fence = nextCode.includes('```') ? '~~~~' : '```';
        const nextRaw = `${fence}${nextLang}\n${nextCode}\n${fence}`;
        onReplaceBlockLines(block.startLine, block.endLine, nextRaw);
      },
      [block.endLine, block.startLine, onReplaceBlockLines]
    );

    const inlineCommonProps = {
      imageAssets,
      docFilePath,
      enableRichDiagrams,
      searchQuery,
      searchCaseSensitive,
      isActiveSearchBlock,
      commentStatusMap,
      activeCommentId,
      onSelectComment,
      onZoomImage,
      onOpenRelativeDoc,
    };

    if (block.type === 'commentStore') {
      return null;
    }

    const renderBody = () => {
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
                <InlineTokensView tokens={block.tokens} {...inlineCommonProps} />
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
                  <InlineTokensView tokens={lineTokens} {...inlineCommonProps} />
                </React.Fragment>
              ))}
            </p>
          );
        case 'code': {
          const langLower = block.language.trim().toLowerCase();
          if (enableRichDiagrams && langLower === 'mermaid') {
            return (
              <MermaidDiagramCard
                block={block}
                interactive={editableWidgets}
                renderCodeFallback={() => (
                  <CodeBlockCard
                    block={block}
                    editable={editableWidgets}
                    onCommitCodeBlock={commitCodeBlock}
                    onEditorBlur={onEditorBlur}
                    searchQuery={searchQuery}
                    searchCaseSensitive={searchCaseSensitive}
                    isActiveSearchBlock={isActiveSearchBlock}
                  />
                )}
              />
            );
          }
          if (
            !rawCurlCardOpen &&
            (langLower === 'curl' ||
              langLower === 'http' ||
              langLower === 'bash' ||
              langLower === 'sh' ||
              langLower === 'shell' ||
              langLower === 'cmd' ||
              langLower === '') &&
            parseCurlCommand(block.code)
          ) {
            return (
              <CurlCardBlock
                code={block.code}
                onEditRaw={
                  editableWidgets && onToggleCurlRaw
                    ? () => onToggleCurlRaw(block.id)
                    : undefined
                }
              />
            );
          }
          return (
            <CodeBlockCard
              block={block}
              editable={editableWidgets}
              onCommitCodeBlock={commitCodeBlock}
              onEditorBlur={onEditorBlur}
              onExitRawCard={
                rawCurlCardOpen && onToggleCurlRaw
                  ? () => onToggleCurlRaw(block.id)
                  : undefined
              }
              searchQuery={searchQuery}
              searchCaseSensitive={searchCaseSensitive}
              isActiveSearchBlock={isActiveSearchBlock}
            />
          );
        }
        case 'math':
          return enableRichDiagrams ? (
            <MathFormulaView
              formula={block.formula}
              display={true}
              editable={editableWidgets}
              onEditorBlur={onEditorBlur}
              onCommitFormula={(nextFormula) => {
                onReplaceBlockLines(
                  block.startLine,
                  block.endLine,
                  `$$\n${nextFormula}\n$$`
                );
              }}
            />
          ) : (
            <pre>
              <code>{block.formula}</code>
            </pre>
          );
        case 'blockquote': {
          const renderQuotedBlock = (
            qBlk: ParsedBlock,
            key: string
          ): React.ReactNode => {
            switch (qBlk.type) {
              case 'paragraph':
                return (
                  <p key={key}>
                    {qBlk.lines.map((lineTokens, lIdx) => (
                      <React.Fragment key={lIdx}>
                        {lIdx > 0 && <br />}
                        <InlineTokensView tokens={lineTokens} {...inlineCommonProps} />
                      </React.Fragment>
                    ))}
                  </p>
                );
              case 'blockquote':
                return (
                  <blockquote key={key}>
                    {qBlk.children && qBlk.children.length > 0
                      ? qBlk.children.map((sub, sIdx) =>
                          renderQuotedBlock(sub, `${key}-${sIdx}`)
                        )
                      : qBlk.paragraphs.map((p, pIdx) => (
                          <p key={pIdx}>
                            <InlineTokensView tokens={p} {...inlineCommonProps} />
                          </p>
                        ))}
                  </blockquote>
                );
              case 'heading': {
                const Tag = `h${qBlk.level}` as
                  | 'h1'
                  | 'h2'
                  | 'h3'
                  | 'h4'
                  | 'h5'
                  | 'h6';
                return (
                  <Tag key={key}>
                    <InlineTokensView tokens={qBlk.tokens} {...inlineCommonProps} />
                  </Tag>
                );
              }
              case 'list': {
                const ListTag = qBlk.ordered ? 'ol' : 'ul';
                return (
                  <ListTag key={key}>
                    {qBlk.items.map((item, iIdx) => (
                      <li key={iIdx}>
                        <InlineTokensView tokens={item.tokens} {...inlineCommonProps} />
                      </li>
                    ))}
                  </ListTag>
                );
              }
              case 'callout': {
                const cfg = CALLOUT_STYLES[qBlk.variant];
                const CalloutIcon = cfg.Icon;
                return (
                  <div
                    key={key}
                    className={`ml-callout my-3 rounded-xl border px-4 py-3 ${cfg.borderBg}`}
                  >
                    <div
                      className={`flex items-center gap-1.5 text-xs font-semibold mb-1.5 ${cfg.titleCls}`}
                    >
                      <CalloutIcon className="w-3.5 h-3.5 shrink-0" />
                      <span>{qBlk.title}</span>
                    </div>
                    <div className="space-y-1.5 text-[14px] text-ink">
                      {qBlk.paragraphs.map((p, pIdx) => (
                        <p key={pIdx} className="!my-0">
                          <InlineTokensView tokens={p} {...inlineCommonProps} />
                        </p>
                      ))}
                    </div>
                  </div>
                );
              }
              case 'code':
                return (
                  <pre key={key}>
                    <code>{qBlk.code}</code>
                  </pre>
                );
              case 'hr':
                return <hr key={key} />;
              default:
                return null;
            }
          };

          return (
            <blockquote>
              {block.children && block.children.length > 0
                ? block.children.map((child, idx) =>
                    renderQuotedBlock(child, `bq-${idx}`)
                  )
                : block.paragraphs.map((p, idx) => (
                    <p key={idx}>
                      <InlineTokensView tokens={p} {...inlineCommonProps} />
                    </p>
                  ))}
            </blockquote>
          );
        }
        case 'callout': {
          const cfg = CALLOUT_STYLES[block.variant];
          const CalloutIcon = cfg.Icon;
          return (
            <div
              className={`ml-callout my-4 rounded-xl border px-4 py-3 ${cfg.borderBg}`}
            >
              <div
                className={`flex items-center gap-1.5 text-xs font-semibold mb-1.5 ${cfg.titleCls}`}
              >
                <CalloutIcon className="w-3.5 h-3.5 shrink-0" />
                <span>
                  <HighlightedText
                    text={block.title}
                    query={searchQuery}
                    caseSensitive={searchCaseSensitive}
                    isActiveBlock={isActiveSearchBlock}
                  />
                </span>
              </div>
              <div className="space-y-1.5 text-[14px] text-ink">
                {block.paragraphs.map((p, idx) => (
                  <p key={idx} className="!my-0">
                    <InlineTokensView tokens={p} {...inlineCommonProps} />
                  </p>
                ))}
              </div>
            </div>
          );
        }
        case 'details':
          return (
            <details className="ml-details group/det relative my-3 rounded-xl border border-hairline bg-surface/60 px-4 py-2.5">
              <summary
                onClick={(e) => e.stopPropagation()}
                className="cursor-pointer font-medium text-sm text-ink select-none flex items-center justify-between"
              >
                <span>
                  <HighlightedText
                    text={block.summary}
                    query={searchQuery}
                    caseSensitive={searchCaseSensitive}
                    isActiveBlock={isActiveSearchBlock}
                  />
                </span>
              </summary>
              <div className="mt-2 pt-2 border-t border-hairline/60 space-y-1.5 text-sm text-ink-secondary">
                {block.paragraphs.map((p, idx) => (
                  <p key={idx} className="!my-0">
                    <InlineTokensView tokens={p} {...inlineCommonProps} />
                  </p>
                ))}
              </div>
            </details>
          );
        case 'footnoteDef':
          return (
            <div
              id={`fn-${block.footnoteId}`}
              className="my-2 flex items-baseline gap-2 text-xs text-ink-secondary border-l-2 border-hairline pl-3"
            >
              <span className="font-code text-accent shrink-0">
                [{block.footnoteId}]
              </span>
              <div className="min-w-0 flex-1">
                <InlineTokensView tokens={block.tokens} {...inlineCommonProps} />
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  document
                    .getElementById(`fnref-${block.footnoteId}`)
                    ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }}
                title="返回正文引用处"
                className="no-print text-[11px] text-ink-muted hover:text-ink cursor-pointer px-1"
              >
                ↩
              </button>
            </div>
          );
        case 'hr':
          return <hr />;
        case 'list':
          return (
            <NestedListGroups
              groups={buildListTree(block.items)}
              onToggleTask={onToggleTask}
              imageAssets={imageAssets}
              docFilePath={docFilePath}
              enableRichDiagrams={enableRichDiagrams}
              searchQuery={searchQuery}
              searchCaseSensitive={searchCaseSensitive}
              isActiveSearchBlock={isActiveSearchBlock}
              commentStatusMap={commentStatusMap}
              activeCommentId={activeCommentId}
              onSelectComment={onSelectComment}
              onZoomImage={onZoomImage}
              onOpenRelativeDoc={onOpenRelativeDoc}
            />
          );
        case 'table':
          return (
            <InteractiveMarkdownTable
              raw={block.raw}
              editable={Boolean(editableWidgets || tableInteractive)}
              imageAssets={imageAssets}
              docFilePath={docFilePath}
              onEditorBlur={onEditorBlur}
              onCommitTableRaw={(nextTableRaw) =>
                onReplaceBlockLines(
                  block.startLine,
                  block.endLine,
                  nextTableRaw
                )
              }
              renderCellTokens={(cellMarkdown) => (
                <InlineTokensView
                  tokens={parseInlineTokens(cellMarkdown)}
                  {...inlineCommonProps}
                />
              )}
            />
          );
      }
    };

    return (
      <div
        data-block-id={block.id}
        data-start-line={block.startLine + 1}
        data-end-line={block.endLine + 1}
      >
        {renderBody()}
      </div>
    );
  },
  (prev, next) =>
    prev.block.id === next.block.id &&
    prev.block.raw === next.block.raw &&
    prev.editableWidgets === next.editableWidgets &&
    prev.tableInteractive === next.tableInteractive &&
    prev.enableRichDiagrams === next.enableRichDiagrams &&
    prev.rawCurlCardOpen === next.rawCurlCardOpen &&
    prev.docFilePath === next.docFilePath &&
    prev.imageAssets === next.imageAssets &&
    prev.searchQuery === next.searchQuery &&
    prev.searchCaseSensitive === next.searchCaseSensitive &&
    prev.isActiveSearchBlock === next.isActiveSearchBlock &&
    prev.commentStatusMap === next.commentStatusMap &&
    prev.activeCommentId === next.activeCommentId
);

MemoPreviewBlock.displayName = 'MemoPreviewBlock';

export const DirectPreview = React.forwardRef<
  DirectPreviewHandle,
  DirectPreviewProps
>(
  (
    {
      markdown,
      onChange,
      onPasteImages,
      onEditorBlur,
      onOpenRelativeDoc,
      onScrollLine,
      onContextMenu,
      imageAssets,
      docFilePath,
      interactive,
      tableInteractive = false,
      proseFontClass,
      canvasWidth = 'standard',
      enableRichDiagrams = true,
      isSplitPane = false,
      scrollRatio,
      searchQuery,
      searchCaseSensitive,
      activeSearchBlockId,
      commentStatusMap,
      activeCommentId,
      nextCommentId,
      onCreateComment,
      onSelectComment,
    },
    ref
  ) => {
    const { tr } = useI18n();
    const blocks = useMemo(() => parseMarkdownBlocks(markdown), [markdown]);
    const visibleBlocks = useMemo(
      () => blocks.filter((b) => b.type !== 'commentStore'),
      [blocks]
    );
    const [lightboxImage, setLightboxImage] =
      useState<LightboxImageTarget | null>(null);
    const [rawCurlIds, setRawCurlIds] = useState<Record<string, boolean>>({});
    const [visibleBlockLimit, setVisibleBlockLimit] = useState<number>(120);
    const [readonlyCommentBubble, setReadonlyCommentBubble] = useState<{
      left: number;
      top: number;
      quote: string;
      composing: boolean;
      draft: string;
    } | null>(null);
    const readonlyBubbleRef = useRef<HTMLDivElement>(null);
    const readonlyCommentInputRef = useRef<HTMLInputElement>(null);

    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const articleRef = useRef<HTMLElement>(null);
    const lazySentinelRef = useRef<HTMLDivElement>(null);
    const markdownRef = useRef(markdown);
    markdownRef.current = markdown;
    const onChangeRef = useRef(onChange);
    onChangeRef.current = onChange;

    const programmaticScrollUntilRef = useRef<number>(0);
    const lastUserScrollAtRef = useRef<number>(0);

    // Progressive lazy reveal for very long read-only documents (> 120 blocks)
    useEffect(() => {
      if (blocks.length <= 120) {
        setVisibleBlockLimit(120);
        return;
      }
      if (searchQuery || activeSearchBlockId) {
        setVisibleBlockLimit(blocks.length);
      }
    }, [activeSearchBlockId, blocks.length, searchQuery]);

    useEffect(() => {
      if (interactive || blocks.length <= visibleBlockLimit) return;
      const sentinel = lazySentinelRef.current;
      if (!sentinel || typeof IntersectionObserver === 'undefined') return;
      const observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            setVisibleBlockLimit((prev) => Math.min(blocks.length, prev + 80));
          }
        },
        { root: scrollContainerRef.current, rootMargin: '600px 0px' }
      );
      observer.observe(sentinel);
      return () => observer.disconnect();
    }, [blocks.length, interactive, visibleBlockLimit]);

    useImperativeHandle(ref, () => ({
      scrollToLineSilent: (lineOneBased: number) => {
        const doScroll = () => {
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
          const blockOffsetTop =
            elRect.top - containerRect.top + container.scrollTop;
          const blockStartLine = Number(targetEl.dataset.startLine || '1');
          const blockEndLine = Number(
            targetEl.dataset.endLine || String(blockStartLine)
          );
          const maxScroll = Math.max(
            0,
            container.scrollHeight - container.clientHeight
          );
          const targetTop = Math.min(
            maxScroll,
            computeInterpolatedBlockScrollTop({
              lineOneBased,
              blockStartLine,
              blockEndLine,
              blockOffsetTop,
              blockHeight: elRect.height,
              topPadding: 24,
            })
          );
          if (Math.abs(container.scrollTop - targetTop) < 2) return;
          programmaticScrollUntilRef.current = performance.now() + 220;
          container.scrollTop = targetTop;
        };

        const targetIdx = blocks.findIndex(
          (b) =>
            lineOneBased >= b.startLine + 1 && lineOneBased <= b.endLine + 1
        );
        if (!interactive && targetIdx >= visibleBlockLimit) {
          setVisibleBlockLimit(Math.min(blocks.length, targetIdx + 40));
          requestAnimationFrame(() => requestAnimationFrame(doScroll));
        } else {
          doScroll();
        }
      },
      getTopVisibleLine: () => {
        const container = scrollContainerRef.current;
        if (!container) return 1;
        const containerRect = container.getBoundingClientRect();
        const blockEls =
          container.querySelectorAll<HTMLElement>('[data-start-line]');
        for (const el of Array.from(blockEls)) {
          const rect = el.getBoundingClientRect();
          if (rect.bottom > containerRect.top + 16) {
            return Number(el.dataset.startLine || '1');
          }
        }
        return 1;
      },
      selectAll: () => {
        const activeEl = document.activeElement;
        if (
          activeEl instanceof HTMLInputElement ||
          activeEl instanceof HTMLTextAreaElement
        ) {
          activeEl.select();
          return;
        }
        if (activeEl instanceof HTMLElement && activeEl.isContentEditable) {
          const sel = window.getSelection();
          if (sel) {
            const range = document.createRange();
            range.selectNodeContents(activeEl);
            sel.removeAllRanges();
            sel.addRange(range);
          }
          return;
        }
        const article = articleRef.current;
        if (!article) return;
        const selection = window.getSelection();
        if (!selection) return;
        const range = document.createRange();
        range.selectNodeContents(article);
        selection.removeAllRanges();
        selection.addRange(range);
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

    const handleTaskToggle = useCallback((lineIndex: number) => {
      const next = toggleTaskAtLine(markdownRef.current, lineIndex);
      if (next !== markdownRef.current) {
        markdownRef.current = next;
        onChangeRef.current(next);
      }
    }, []);

    const handleReplaceBlockLines = useCallback(
      (startLine: number, endLine: number, nextBlockRaw: string) => {
        const next = replaceBlockLines(
          markdownRef.current,
          startLine,
          endLine,
          nextBlockRaw
        );
        if (next !== markdownRef.current) {
          markdownRef.current = next;
          onChangeRef.current(next);
        }
      },
      []
    );

    const patchProseSegmentMarkdown = useCallback(
      (
        currentMdRaw: string,
        startLine: number,
        endLine: number,
        nextSegmentMarkdown: string,
        isTrailingEmpty: boolean
      ): string => {
        const currentMd = currentMdRaw.replace(/\r\n/g, '\n');
        if (isTrailingEmpty) {
          if (!nextSegmentMarkdown.trim()) return currentMd;
          if (!currentMd.trim()) {
            return nextSegmentMarkdown;
          }
          if (visibleBlocks.length === 0) {
            return `${nextSegmentMarkdown}\n\n${currentMd}`;
          }
          const baseLines = currentMd.split('\n');
          const trimmedEndIdx = Math.min(endLine, baseLines.length - 1);
          const prefix = baseLines.slice(0, trimmedEndIdx + 1).join('\n');
          const suffixLines = baseLines.slice(trimmedEndIdx + 1);
          const suffix = suffixLines.join('\n').replace(/^\n+/, '');
          return suffix
            ? `${prefix}\n\n${nextSegmentMarkdown}\n\n${suffix}`
            : `${prefix}\n\n${nextSegmentMarkdown}`;
        }
        return replaceBlockLines(
          currentMd,
          startLine,
          endLine,
          nextSegmentMarkdown
        );
      },
      [visibleBlocks.length]
    );

    const handleCommitProseSegment = useCallback(
      (
        startLine: number,
        endLine: number,
        nextSegmentMarkdown: string,
        isTrailingEmpty: boolean
      ) => {
        const nextDoc = patchProseSegmentMarkdown(
          markdownRef.current,
          startLine,
          endLine,
          nextSegmentMarkdown,
          isTrailingEmpty
        );
        if (nextDoc !== markdownRef.current) {
          markdownRef.current = nextDoc;
          onChangeRef.current(nextDoc);
        }
      },
      [patchProseSegmentMarkdown]
    );

    const handleCreateWysiwygComment = useCallback(
      (payload: {
        startLine: number;
        endLine: number;
        nextSegmentMarkdown: string;
        isTrailingEmpty: boolean;
        commentId: string;
        quote: string;
        content: string;
      }) => {
        if (!onCreateComment) return;
        const patchedDoc = patchProseSegmentMarkdown(
          markdownRef.current,
          payload.startLine,
          payload.endLine,
          payload.nextSegmentMarkdown,
          payload.isTrailingEmpty
        );
        onCreateComment({
          quote: payload.quote,
          content: payload.content,
          commentId: payload.commentId,
          patchedMarkdown: patchedDoc,
        });
      },
      [onCreateComment, patchProseSegmentMarkdown]
    );

    // Dismiss read-only / split preview selection comment bubble when clicking outside
    useEffect(() => {
      if (!readonlyCommentBubble) return;
      const onPointerDown = (e: PointerEvent) => {
        if (readonlyBubbleRef.current?.contains(e.target as Node)) return;
        setReadonlyCommentBubble(null);
      };
      window.addEventListener('pointerdown', onPointerDown);
      return () => window.removeEventListener('pointerdown', onPointerDown);
    }, [readonlyCommentBubble]);

    const handleArticleMouseUp = useCallback(() => {
      if (interactive && !searchQuery) return;
      if (!onCreateComment) return;
      const article = articleRef.current;
      const sel = window.getSelection();
      if (!article || !sel || sel.rangeCount === 0 || sel.isCollapsed) {
        setReadonlyCommentBubble((prev) => (prev?.composing ? prev : null));
        return;
      }
      const range = sel.getRangeAt(0);
      if (!article.contains(range.commonAncestorContainer)) return;
      const quote = range.toString().trim();
      if (!quote) return;
      const rect = range.getBoundingClientRect();
      if (rect.width <= 0 && rect.height <= 0) return;
      const left = Math.max(
        110,
        Math.min(window.innerWidth - 110, rect.left + rect.width / 2)
      );
      const top =
        rect.top < 84
          ? Math.min(window.innerHeight - 52, rect.bottom + 8)
          : Math.max(46, rect.top - 42);
      setReadonlyCommentBubble({
        left,
        top,
        quote,
        composing: false,
        draft: '',
      });
    }, [interactive, onCreateComment, searchQuery]);

    const handleToggleCurlRaw = useCallback((blockId: string) => {
      setRawCurlIds((prev) => ({ ...prev, [blockId]: !prev[blockId] }));
    }, []);

    const handleZoomImage = useCallback((src: string, alt: string) => {
      setLightboxImage({ src, alt });
    }, []);

    const maxWidthClass = isSplitPane
      ? 'max-w-none'
      : canvasWidth === 'narrow'
        ? 'max-w-[620px]'
        : canvasWidth === 'wide'
          ? 'max-w-[920px]'
          : 'max-w-[740px]';

    // True frameless WYSIWYG canvas active when `interactive` is true and no search highlight overlay is active
    const useWysiwygCanvas = Boolean(interactive && !searchQuery);

    const wysiwygSegments = useMemo(
      () =>
        useWysiwygCanvas ? groupBlocksForWysiwyg(markdown, blocks) : [],
      [blocks, markdown, useWysiwygCanvas]
    );

    const needsTrailingProseCanvas = useMemo(() => {
      if (!useWysiwygCanvas) return false;
      if (visibleBlocks.length === 0) return true;
      return !isProseEditableBlock(visibleBlocks[visibleBlocks.length - 1]);
    }, [useWysiwygCanvas, visibleBlocks]);

    const trailingAnchorEndLine =
      visibleBlocks.length > 0
        ? visibleBlocks[visibleBlocks.length - 1].endLine
        : 0;
    const trailingSegmentKey =
      visibleBlocks.length === 0
        ? 'seg-prose-0'
        : `seg-prose-${trailingAnchorEndLine + 2}`;

    return (
      <>
        <div
          ref={scrollContainerRef}
          onContextMenu={onContextMenu}
          onWheel={() => {
            lastUserScrollAtRef.current = performance.now();
          }}
          onPointerDown={() => {
            lastUserScrollAtRef.current = performance.now();
          }}
          onTouchStart={() => {
            lastUserScrollAtRef.current = performance.now();
          }}
          onScroll={() => {
            if (!onScrollLine || !scrollContainerRef.current) return;
            const now = performance.now();
            if (
              !shouldEmitUserScrollSync({
                now,
                programmaticUntil: programmaticScrollUntilRef.current,
                lastUserInteractAt: lastUserScrollAtRef.current,
              })
            ) {
              return;
            }
            lastUserScrollAtRef.current = now;
            const container = scrollContainerRef.current;
            const containerRect = container.getBoundingClientRect();
            const blockEls =
              container.querySelectorAll<HTMLElement>('[data-start-line]');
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
            ref={articleRef}
            onMouseUp={handleArticleMouseUp}
            className={`w-full ${maxWidthClass} px-6 sm:px-10 md:px-12 pt-10 md:pt-12 pb-[38vh] md-prose ${proseFontClass}`}
          >
            {useWysiwygCanvas ? (
              <>
                {wysiwygSegments.map((seg) => {
                  if (seg.kind === 'prose') {
                    return (
                      <WysiwygProseSegment
                        key={seg.id}
                        segmentId={seg.id}
                        startLine={seg.startLine}
                        endLine={seg.endLine}
                        blocks={seg.blocks}
                        raw={seg.raw}
                        hasOtherSegments={wysiwygSegments.length > 1}
                        ariaLabel={tr(
                          'Markdown 所见即所得正文编辑区',
                          'Markdown WYSIWYG document editor'
                        )}
                        imageAssets={imageAssets}
                        docFilePath={docFilePath}
                        onPasteImages={onPasteImages}
                        onOpenRelativeDoc={onOpenRelativeDoc}
                        onZoomImage={handleZoomImage}
                        onCommitSegment={handleCommitProseSegment}
                        commentStatusMap={commentStatusMap}
                        activeCommentId={activeCommentId}
                        nextCommentId={nextCommentId}
                        onCreateComment={
                          onCreateComment ? handleCreateWysiwygComment : undefined
                        }
                        onSelectComment={onSelectComment}
                        onEditorBlur={onEditorBlur}
                      />
                    );
                  }

                  return (
                    <MemoPreviewBlock
                      key={seg.block.id}
                      block={seg.block}
                      editableWidgets={true}
                      tableInteractive={true}
                      enableRichDiagrams={enableRichDiagrams}
                      rawCurlCardOpen={Boolean(rawCurlIds[seg.block.id])}
                      onToggleCurlRaw={handleToggleCurlRaw}
                      imageAssets={imageAssets}
                      docFilePath={docFilePath}
                      searchQuery={undefined}
                      searchCaseSensitive={searchCaseSensitive}
                      isActiveSearchBlock={false}
                      commentStatusMap={commentStatusMap}
                      activeCommentId={activeCommentId}
                      onSelectComment={onSelectComment}
                      onToggleTask={handleTaskToggle}
                      onZoomImage={handleZoomImage}
                      onOpenRelativeDoc={onOpenRelativeDoc}
                      onReplaceBlockLines={handleReplaceBlockLines}
                      onEditorBlur={onEditorBlur}
                    />
                  );
                })}

                {needsTrailingProseCanvas && (
                  <WysiwygProseSegment
                    key={trailingSegmentKey}
                    segmentId={trailingSegmentKey}
                    startLine={
                      visibleBlocks.length === 0 ? 0 : trailingAnchorEndLine + 2
                    }
                    endLine={trailingAnchorEndLine}
                    blocks={[]}
                    raw=""
                    isTrailingEmpty={true}
                    isEmptyDocument={visibleBlocks.length === 0}
                    placeholder={
                      visibleBlocks.length === 0
                        ? tr(
                            '直接在此输入正文，或输入 / 插入标题、表格、代码块…',
                            'Start typing directly, or type / to insert headings, tables, code...'
                          )
                        : ''
                    }
                    ariaLabel={
                      visibleBlocks.length === 0
                        ? tr(
                            'Markdown 所见即所得正文编辑区',
                            'Markdown WYSIWYG document editor'
                          )
                        : tr('继续输入正文', 'Continue typing document')
                    }
                    imageAssets={imageAssets}
                    docFilePath={docFilePath}
                    onPasteImages={onPasteImages}
                    onOpenRelativeDoc={onOpenRelativeDoc}
                    onZoomImage={handleZoomImage}
                    onCommitSegment={handleCommitProseSegment}
                    commentStatusMap={commentStatusMap}
                    activeCommentId={activeCommentId}
                    nextCommentId={nextCommentId}
                    onCreateComment={
                      onCreateComment ? handleCreateWysiwygComment : undefined
                    }
                    onSelectComment={onSelectComment}
                    onEditorBlur={onEditorBlur}
                  />
                )}
              </>
            ) : (
              <>
                {blocks.slice(0, visibleBlockLimit).map((block) => (
                  <MemoPreviewBlock
                    key={block.id}
                    block={block}
                    editableWidgets={false}
                    tableInteractive={tableInteractive}
                    enableRichDiagrams={enableRichDiagrams}
                    rawCurlCardOpen={Boolean(rawCurlIds[block.id])}
                    onToggleCurlRaw={handleToggleCurlRaw}
                    imageAssets={imageAssets}
                    docFilePath={docFilePath}
                    searchQuery={searchQuery}
                    searchCaseSensitive={searchCaseSensitive}
                    isActiveSearchBlock={Boolean(
                      activeSearchBlockId && activeSearchBlockId === block.id
                    )}
                    commentStatusMap={commentStatusMap}
                    activeCommentId={activeCommentId}
                    onSelectComment={onSelectComment}
                    onToggleTask={handleTaskToggle}
                    onZoomImage={handleZoomImage}
                    onOpenRelativeDoc={onOpenRelativeDoc}
                    onReplaceBlockLines={handleReplaceBlockLines}
                    onEditorBlur={onEditorBlur}
                  />
                ))}

                {blocks.length > visibleBlockLimit && (
                  <div
                    ref={lazySentinelRef}
                    className="no-print py-4 text-center text-xs text-ink-muted"
                  >
                    {tr(
                      `正在按屏加载后续内容（已渲染 ${visibleBlockLimit} / ${blocks.length} 块）...`,
                      `Loading remaining sections (${visibleBlockLimit} / ${blocks.length} blocks)...`
                    )}
                  </div>
                )}
              </>
            )}
          </article>
        </div>

        {/* Floating selection comment bubble for Split / Read-only Preview */}
        {readonlyCommentBubble && onCreateComment && (
          <div
            ref={readonlyBubbleRef}
            role="toolbar"
            aria-label={tr('选中文字添加批注', 'Add comment on selected text')}
            style={{
              left: `${readonlyCommentBubble.left}px`,
              top: `${readonlyCommentBubble.top}px`,
              transform: 'translateX(-50%)',
            }}
            onMouseDown={(e) => {
              if (!(e.target instanceof HTMLInputElement)) {
                e.preventDefault();
              }
            }}
            className="no-print fixed z-40 inline-flex items-center gap-1 rounded-xl border border-hairline bg-surface/95 backdrop-blur-xs px-1.5 py-1 shadow-lg text-ink-secondary"
          >
            {readonlyCommentBubble.composing ? (
              <>
                <input
                  ref={readonlyCommentInputRef}
                  type="text"
                  value={readonlyCommentBubble.draft}
                  onChange={(e) =>
                    setReadonlyCommentBubble((prev) =>
                      prev ? { ...prev, draft: e.target.value } : null
                    )
                  }
                  placeholder={tr('输入批注内容，Enter 提交…', 'Add a comment, press Enter...')}
                  aria-label={tr('批注内容', 'Comment text')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      const text = readonlyCommentBubble.draft.trim();
                      if (text) {
                        onCreateComment({
                          quote: readonlyCommentBubble.quote,
                          content: text,
                          commentId: nextCommentId || `c${Date.now()}`,
                        });
                        window.getSelection()?.removeAllRanges();
                      }
                      setReadonlyCommentBubble(null);
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setReadonlyCommentBubble(null);
                    }
                  }}
                  className="w-56 h-6 px-2 rounded-md border border-hairline bg-canvas text-xs text-ink focus:outline-none focus:border-amber-500"
                />
                <button
                  type="button"
                  disabled={!readonlyCommentBubble.draft.trim()}
                  onClick={() => {
                    const text = readonlyCommentBubble.draft.trim();
                    if (text) {
                      onCreateComment({
                        quote: readonlyCommentBubble.quote,
                        content: text,
                        commentId: nextCommentId || `c${Date.now()}`,
                      });
                      window.getSelection()?.removeAllRanges();
                    }
                    setReadonlyCommentBubble(null);
                  }}
                  aria-label={tr('提交批注', 'Submit comment')}
                  className="w-6 h-6 rounded-md flex items-center justify-center bg-amber-500 text-white disabled:opacity-40 cursor-pointer"
                >
                  <Send className="w-3 h-3" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setReadonlyCommentBubble(null)}
                  aria-label={tr('取消批注', 'Cancel comment')}
                  className="w-6 h-6 rounded-md flex items-center justify-center text-ink-muted hover:text-ink hover:bg-subtle cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setReadonlyCommentBubble((prev) =>
                    prev ? { ...prev, composing: true } : null
                  );
                  requestAnimationFrame(() => {
                    readonlyCommentInputRef.current?.focus();
                  });
                }}
                className="h-6 px-2 rounded-md inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-400 hover:bg-amber-500/15 transition-colors cursor-pointer whitespace-nowrap"
              >
                <MessageSquarePlus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{tr('添加评论', 'Comment')}</span>
              </button>
            )}
          </div>
        )}

        {/* Image Lightbox Preview */}
        <ImageLightbox
          image={lightboxImage}
          onClose={() => setLightboxImage(null)}
        />
      </>
    );
  }
);

DirectPreview.displayName = 'DirectPreview';

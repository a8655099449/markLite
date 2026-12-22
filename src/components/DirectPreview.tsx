import React, {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Bold,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Highlighter,
  ImageOff,
  Info,
  Italic,
  Lightbulb,
  Link2,
  Maximize2,
  OctagonAlert,
  Pencil,
  Plus,
  Strikethrough,
} from './ThemedIcons';
import { ImageLightbox, type LightboxImageTarget } from './ImageLightbox';
import { useI18n } from '../i18n';
import type {
  CalloutVariant,
  CanvasWidthMode,
  InlineToken,
  ParsedBlock,
  TableAlign,
} from '../types/editor';
import { convertClipboardHtmlToMarkdown } from '../utils/richPasteToMarkdown';
import {
  isCurlCommandText,
  parseCurlCommand,
  wrapCurlAsMarkdownBlock,
} from '../utils/curlParser';
import { CurlCardBlock } from './CurlCardBlock';
import {
  computeInterpolatedBlockScrollTop,
  shouldEmitUserScrollSync,
} from '../utils/editorHistory';
import {
  appendTableColumn,
  appendTableRow,
  applyFormatAction,
  buildListTree,
  handleSmartEnter,
  indentLines,
  insertImageMarkdown,
  isRelativeMarkdownHref,
  navigateTableCell,
  parseMarkdownBlocks,
  replaceBlockLines,
  resolveImageSrc,
  toggleTaskAtLine,
  type ListTreeGroup,
  type TextEditResult,
} from '../utils/markdown';
import {
  detectSlashTrigger,
  filterSlashCommands,
  handlePairBackspace,
  handlePairKey,
  type SlashCommandItem,
} from '../utils/multiCursor';
import { parseLatexToMathAst, type MathAstNode } from '../utils/mathRender';
import { parseMermaidLight } from '../utils/mermaidLight';
import { SlashMenuPopup } from './SlashMenuPopup';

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
  proseFontClass: string;
  canvasWidth?: CanvasWidthMode;
  enableRichDiagrams?: boolean;
  focusMode?: boolean;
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
                  onZoomImage={onZoomImage}
                  onOpenRelativeDoc={onOpenRelativeDoc}
                />
              </mark>
            );
          case 'link': {
            const isWikiLink = tok.href.startsWith('#wikilink:');
            const isAnchor = !isWikiLink && tok.href.startsWith('#');
            const isLocalMd = isRelativeMarkdownHref(tok.href);
            return (
              <a
                key={idx}
                href={tok.href}
                target={isWikiLink || isAnchor || isLocalMd ? undefined : '_blank'}
                rel={isWikiLink || isAnchor || isLocalMd ? undefined : 'noopener noreferrer'}
                className={
                  isWikiLink
                    ? 'text-accent underline decoration-dashed underline-offset-4 hover:decoration-solid'
                    : undefined
                }
                title={
                  isWikiLink
                    ? `双链文档：${decodeURIComponent(tok.href.slice('#wikilink:'.length))}`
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
                  enableRichDiagrams={enableRichDiagrams}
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

const MathFormulaView: React.FC<{ formula: string; display: boolean }> = ({
  formula,
  display,
}) => {
  const ast = useMemo(() => parseLatexToMathAst(formula), [formula]);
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
  return (
    <div className="my-4 py-3 px-4 rounded-xl border border-hairline bg-subtle/30 overflow-x-auto flex justify-center text-ink">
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
  interactive?: boolean;
  editingLineIndex?: number | null;
  onStartEditLine?: (lineIndex: number) => void;
  renderInlineLineEditor?: (lineIndex: number) => React.ReactNode;
  imageAssets?: Record<string, string>;
  docFilePath?: string;
  enableRichDiagrams?: boolean;
  searchQuery?: string;
  searchCaseSensitive?: boolean;
  isActiveSearchBlock?: boolean;
  onZoomImage?: (resolvedSrc: string, alt: string) => void;
  onOpenRelativeDoc?: (href: string) => void;
  nested?: boolean;
}> = ({
  groups,
  onToggleTask,
  interactive = false,
  editingLineIndex = null,
  onStartEditLine,
  renderInlineLineEditor,
  imageAssets,
  docFilePath,
  enableRichDiagrams = true,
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
              const isEditingThisLine =
                interactive && editingLineIndex === item.lineIndex && renderInlineLineEditor;
              const childView =
                node.children.length > 0 ? (
                  <NestedListGroups
                    groups={node.children}
                    onToggleTask={onToggleTask}
                    interactive={interactive}
                    editingLineIndex={editingLineIndex}
                    onStartEditLine={onStartEditLine}
                    renderInlineLineEditor={renderInlineLineEditor}
                    imageAssets={imageAssets}
                    docFilePath={docFilePath}
                    enableRichDiagrams={enableRichDiagrams}
                    searchQuery={searchQuery}
                    searchCaseSensitive={searchCaseSensitive}
                    isActiveSearchBlock={isActiveSearchBlock}
                    onZoomImage={onZoomImage}
                    onOpenRelativeDoc={onOpenRelativeDoc}
                    nested={true}
                  />
                ) : null;

              if (isEditingThisLine) {
                return (
                  <li key={item.lineIndex} className="list-none -mx-2 px-2 py-0.5">
                    {renderInlineLineEditor(item.lineIndex)}
                    {childView}
                  </li>
                );
              }

              const handleLineClick = (e: React.MouseEvent) => {
                if (!interactive || !onStartEditLine) return;
                const selection = window.getSelection();
                if (selection && selection.toString().length > 0) return;
                e.stopPropagation();
                onStartEditLine(item.lineIndex);
              };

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
                        onClick={handleLineClick}
                        className={`${
                          item.checked ? 'line-through text-ink-muted' : 'text-ink'
                        } ${interactive ? 'cursor-text rounded hover:bg-subtle/60 px-0.5 -mx-0.5' : ''}`}
                      >
                        <InlineTokensView
                          tokens={item.tokens}
                          imageAssets={imageAssets}
                          docFilePath={docFilePath}
                          enableRichDiagrams={enableRichDiagrams}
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
                  <span
                    onClick={handleLineClick}
                    className={
                      interactive ? 'cursor-text rounded hover:bg-subtle/60 px-0.5 -mx-0.5' : undefined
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
    <div className="ml-code-card group/code relative my-4 rounded-xl border bg-code-bg border-code-border overflow-hidden">
      {block.language && (
        <span className="ml-code-lang absolute left-3 top-2 text-[10px] font-code uppercase tracking-wider text-ink-muted/70 select-none pointer-events-none">
          {block.language}
        </span>
      )}
      <button
        type="button"
        onClick={handleCopy}
        aria-label="复制代码"
        className="ml-code-copy no-print opacity-0 group-hover/code:opacity-100 focus:opacity-100 absolute right-2.5 top-2 inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-ui bg-surface border border-hairline text-ink-secondary hover:text-ink transition-opacity cursor-pointer"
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
      <pre className={`!my-0 !border-0 !rounded-none !shadow-none ${block.language ? '!pt-8' : ''}`}>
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
      </pre>
    </div>
  );
};

const MermaidDiagramCard: React.FC<{
  block: Extract<ParsedBlock, { type: 'code' }>;
  searchQuery?: string;
  searchCaseSensitive?: boolean;
  isActiveSearchBlock?: boolean;
}> = ({ block, searchQuery, searchCaseSensitive, isActiveSearchBlock }) => {
  const [showSource, setShowSource] = useState(false);
  const model = useMemo(() => parseMermaidLight(block.code), [block.code]);

  if (!model || showSource) {
    return (
      <div className="relative">
        {model && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setShowSource(false);
            }}
            className="no-print absolute right-16 top-2 z-10 inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] bg-surface border border-hairline text-ink-secondary hover:text-ink cursor-pointer"
          >
            图表预览
          </button>
        )}
        <CodeBlockCard
          block={block}
          searchQuery={searchQuery}
          searchCaseSensitive={searchCaseSensitive}
          isActiveSearchBlock={isActiveSearchBlock}
        />
      </div>
    );
  }

  return (
    <div className="group/mermaid relative my-4 rounded-xl border border-hairline bg-surface/60 p-4 overflow-x-auto">
      <div className="flex items-center justify-between mb-2">
        <span className="text-[10px] font-code uppercase tracking-wider text-ink-muted">
          mermaid · {model.kind === 'flowchart' ? '流程图' : '时序图'}
        </span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setShowSource(true);
          }}
          className="no-print opacity-70 group-hover/mermaid:opacity-100 inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-hairline bg-surface text-[11px] text-ink-secondary hover:text-ink cursor-pointer"
        >
          <Code2 className="w-3 h-3" aria-hidden="true" />
          <span>源码</span>
        </button>
      </div>
      <svg
        viewBox={`0 0 ${model.width} ${model.height}`}
        className="w-full max-w-full h-auto mx-auto block text-ink"
        style={{ minWidth: Math.min(model.width, 320), maxHeight: 480 }}
      >
        <defs>
          <marker
            id={`arrow-${block.id}`}
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--text-secondary)" />
          </marker>
        </defs>

        {model.kind === 'flowchart' && (
          <>
            {model.edges.map((edge, idx) => {
              const fromNode = model.nodes.find((n) => n.id === edge.from);
              const toNode = model.nodes.find((n) => n.id === edge.to);
              if (!fromNode || !toNode) return null;
              let x1 = fromNode.x + fromNode.width / 2;
              let y1 = fromNode.y + fromNode.height / 2;
              let x2 = toNode.x + toNode.width / 2;
              let y2 = toNode.y + toNode.height / 2;
              if (model.direction === 'LR') {
                x1 = fromNode.x + fromNode.width;
                x2 = toNode.x;
              } else {
                y1 = fromNode.y + fromNode.height;
                y2 = toNode.y;
              }
              const mx = (x1 + x2) / 2;
              const my = (y1 + y2) / 2;
              return (
                <g key={`e-${idx}`}>
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke="var(--text-secondary)"
                    strokeWidth={1.4}
                    strokeDasharray={edge.dashed ? '4 4' : undefined}
                    markerEnd={`url(#arrow-${block.id})`}
                  />
                  {edge.label && (
                    <g>
                      <rect
                        x={mx - Math.min(60, edge.label.length * 6 + 8)}
                        y={my - 10}
                        width={Math.min(120, edge.label.length * 12 + 16)}
                        height={18}
                        rx={4}
                        fill="var(--bg-canvas)"
                      />
                      <text
                        x={mx}
                        y={my + 3}
                        textAnchor="middle"
                        fontSize={11}
                        fill="var(--text-secondary)"
                      >
                        {edge.label}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}

            {model.nodes.map((node) => {
              const cx = node.x + node.width / 2;
              const cy = node.y + node.height / 2;
              return (
                <g key={node.id}>
                  {node.shape === 'diamond' ? (
                    <polygon
                      points={`${cx},${node.y} ${node.x + node.width},${cy} ${cx},${node.y + node.height} ${node.x},${cy}`}
                      fill="var(--bg-surface)"
                      stroke="var(--text-secondary)"
                      strokeWidth={1.4}
                    />
                  ) : node.shape === 'circle' ? (
                    <ellipse
                      cx={cx}
                      cy={cy}
                      rx={node.width / 2}
                      ry={node.height / 2}
                      fill="var(--bg-surface)"
                      stroke="var(--text-secondary)"
                      strokeWidth={1.4}
                    />
                  ) : (
                    <rect
                      x={node.x}
                      y={node.y}
                      width={node.width}
                      height={node.height}
                      rx={node.shape === 'round' ? 18 : 8}
                      fill="var(--bg-surface)"
                      stroke="var(--text-secondary)"
                      strokeWidth={1.4}
                    />
                  )}
                  <text
                    x={cx}
                    y={cy + 4}
                    textAnchor="middle"
                    fontSize={12.5}
                    fontWeight={500}
                    fill="var(--text-primary)"
                  >
                    {node.label}
                  </text>
                </g>
              );
            })}
          </>
        )}

        {model.kind === 'sequence' && (
          <>
            {model.actors.map((actor) => (
              <g key={actor.id}>
                <line
                  x1={actor.x}
                  y1={50}
                  x2={actor.x}
                  y2={model.height - 46}
                  stroke="var(--border-hairline)"
                  strokeWidth={1.5}
                  strokeDasharray="4 4"
                />
                <rect
                  x={actor.x - 52}
                  y={16}
                  width={104}
                  height={32}
                  rx={6}
                  fill="var(--bg-surface)"
                  stroke="var(--text-secondary)"
                  strokeWidth={1.3}
                />
                <text
                  x={actor.x}
                  y={36}
                  textAnchor="middle"
                  fontSize={12}
                  fontWeight={500}
                  fill="var(--text-primary)"
                >
                  {actor.label}
                </text>
                <rect
                  x={actor.x - 52}
                  y={model.height - 44}
                  width={104}
                  height={28}
                  rx={6}
                  fill="var(--bg-surface)"
                  stroke="var(--border-hairline)"
                  strokeWidth={1.2}
                />
                <text
                  x={actor.x}
                  y={model.height - 26}
                  textAnchor="middle"
                  fontSize={11.5}
                  fill="var(--text-secondary)"
                >
                  {actor.label}
                </text>
              </g>
            ))}

            {model.messages.map((msg, idx) => {
              const fromActor = model.actors.find((a) => a.id === msg.from);
              const toActor = model.actors.find((a) => a.id === msg.to);
              if (!fromActor || !toActor) return null;
              const mx = (fromActor.x + toActor.x) / 2;
              return (
                <g key={`m-${idx}`}>
                  <line
                    x1={fromActor.x}
                    y1={msg.y}
                    x2={toActor.x}
                    y2={msg.y}
                    stroke="var(--text-secondary)"
                    strokeWidth={1.4}
                    strokeDasharray={msg.dashed ? '4 4' : undefined}
                    markerEnd={`url(#arrow-${block.id})`}
                  />
                  {msg.text && (
                    <text
                      x={mx}
                      y={msg.y - 7}
                      textAnchor="middle"
                      fontSize={11.5}
                      fill="var(--text-primary)"
                    >
                      {msg.text}
                    </text>
                  )}
                </g>
              );
            })}
          </>
        )}
      </svg>
    </div>
  );
};

interface MemoPreviewBlockProps {
  block: ParsedBlock;
  interactive: boolean;
  enableRichDiagrams: boolean;
  imageAssets?: Record<string, string>;
  docFilePath?: string;
  searchQuery?: string;
  searchCaseSensitive?: boolean;
  isActiveSearchBlock: boolean;
  dimmedByFocus?: boolean;
  editingLineIndex: number | null;
  onToggleTask: (lineIndex: number) => void;
  onStartEditLine: (lineIndex: number) => void;
  renderInlineLineEditor?: (lineIndex: number) => React.ReactNode;
  onZoomImage: (resolvedSrc: string, alt: string) => void;
  onOpenRelativeDoc?: (href: string) => void;
  onStartEditBlock: (block: ParsedBlock) => void;
  onAppendTableRow: (startLine: number, endLine: number) => void;
  onAppendTableCol: (startLine: number, endLine: number) => void;
}

const MemoPreviewBlock = React.memo<MemoPreviewBlockProps>(
  ({
    block,
    interactive,
    enableRichDiagrams,
    imageAssets,
    docFilePath,
    searchQuery,
    searchCaseSensitive,
    isActiveSearchBlock,
    dimmedByFocus = false,
    editingLineIndex,
    onToggleTask,
    onStartEditLine,
    renderInlineLineEditor,
    onZoomImage,
    onOpenRelativeDoc,
    onStartEditBlock,
    onAppendTableRow,
    onAppendTableCol,
  }) => {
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
                <InlineTokensView
                  tokens={block.tokens}
                  imageAssets={imageAssets}
                  docFilePath={docFilePath}
                  enableRichDiagrams={enableRichDiagrams}
                  searchQuery={searchQuery}
                  searchCaseSensitive={searchCaseSensitive}
                  isActiveSearchBlock={isActiveSearchBlock}
                  onZoomImage={onZoomImage}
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
                    enableRichDiagrams={enableRichDiagrams}
                    searchQuery={searchQuery}
                    searchCaseSensitive={searchCaseSensitive}
                    isActiveSearchBlock={isActiveSearchBlock}
                    onZoomImage={onZoomImage}
                    onOpenRelativeDoc={onOpenRelativeDoc}
                  />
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
                searchQuery={searchQuery}
                searchCaseSensitive={searchCaseSensitive}
                isActiveSearchBlock={isActiveSearchBlock}
              />
            );
          }
          if (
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
                  interactive ? () => onStartEditBlock(block) : undefined
                }
              />
            );
          }
          return (
            <CodeBlockCard
              block={block}
              searchQuery={searchQuery}
              searchCaseSensitive={searchCaseSensitive}
              isActiveSearchBlock={isActiveSearchBlock}
            />
          );
        }
        case 'math':
          return enableRichDiagrams ? (
            <MathFormulaView formula={block.formula} display={true} />
          ) : (
            <pre>
              <code>{block.formula}</code>
            </pre>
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
                    enableRichDiagrams={enableRichDiagrams}
                    searchQuery={searchQuery}
                    searchCaseSensitive={searchCaseSensitive}
                    isActiveSearchBlock={isActiveSearchBlock}
                    onZoomImage={onZoomImage}
                    onOpenRelativeDoc={onOpenRelativeDoc}
                  />
                </p>
              ))}
            </blockquote>
          );
        case 'callout': {
          const cfg = CALLOUT_STYLES[block.variant];
          const CalloutIcon = cfg.Icon;
          return (
            <div className={`ml-callout my-4 rounded-xl border px-4 py-3 ${cfg.borderBg}`}>
              <div className={`flex items-center gap-1.5 text-xs font-semibold mb-1.5 ${cfg.titleCls}`}>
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
                    <InlineTokensView
                      tokens={p}
                      imageAssets={imageAssets}
                      docFilePath={docFilePath}
                      enableRichDiagrams={enableRichDiagrams}
                      searchQuery={searchQuery}
                      searchCaseSensitive={searchCaseSensitive}
                      isActiveSearchBlock={isActiveSearchBlock}
                      onZoomImage={onZoomImage}
                      onOpenRelativeDoc={onOpenRelativeDoc}
                    />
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
                {interactive && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      e.preventDefault();
                      onStartEditBlock(block);
                    }}
                    title="编辑折叠块源码"
                    className="no-print opacity-0 group-hover/det:opacity-100 p-1 rounded text-ink-muted hover:text-ink cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" aria-hidden="true" />
                  </button>
                )}
              </summary>
              <div className="mt-2 pt-2 border-t border-hairline/60 space-y-1.5 text-sm text-ink-secondary">
                {block.paragraphs.map((p, idx) => (
                  <p key={idx} className="!my-0">
                    <InlineTokensView
                      tokens={p}
                      imageAssets={imageAssets}
                      docFilePath={docFilePath}
                      enableRichDiagrams={enableRichDiagrams}
                      searchQuery={searchQuery}
                      searchCaseSensitive={searchCaseSensitive}
                      isActiveSearchBlock={isActiveSearchBlock}
                      onZoomImage={onZoomImage}
                      onOpenRelativeDoc={onOpenRelativeDoc}
                    />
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
                <InlineTokensView
                  tokens={block.tokens}
                  imageAssets={imageAssets}
                  docFilePath={docFilePath}
                  enableRichDiagrams={enableRichDiagrams}
                  searchQuery={searchQuery}
                  searchCaseSensitive={searchCaseSensitive}
                  isActiveSearchBlock={isActiveSearchBlock}
                  onZoomImage={onZoomImage}
                  onOpenRelativeDoc={onOpenRelativeDoc}
                />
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
              interactive={interactive}
              editingLineIndex={editingLineIndex}
              onStartEditLine={onStartEditLine}
              renderInlineLineEditor={renderInlineLineEditor}
              imageAssets={imageAssets}
              docFilePath={docFilePath}
              enableRichDiagrams={enableRichDiagrams}
              searchQuery={searchQuery}
              searchCaseSensitive={searchCaseSensitive}
              isActiveSearchBlock={isActiveSearchBlock}
              onZoomImage={onZoomImage}
              onOpenRelativeDoc={onOpenRelativeDoc}
            />
          );
        case 'table':
          return (
            <div className="group/tbl relative my-4">
              <div className="ml-table-wrap overflow-x-auto">
                <table>
                  <thead>
                    <tr>
                      {block.headers.map((headerTokens, idx) => (
                        <th key={idx} className={alignClass(block.alignments[idx])}>
                          <InlineTokensView
                            tokens={headerTokens}
                            imageAssets={imageAssets}
                            docFilePath={docFilePath}
                            enableRichDiagrams={enableRichDiagrams}
                            searchQuery={searchQuery}
                            searchCaseSensitive={searchCaseSensitive}
                            isActiveSearchBlock={isActiveSearchBlock}
                            onZoomImage={onZoomImage}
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
                              enableRichDiagrams={enableRichDiagrams}
                              searchQuery={searchQuery}
                              searchCaseSensitive={searchCaseSensitive}
                              isActiveSearchBlock={isActiveSearchBlock}
                              onZoomImage={onZoomImage}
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
                      onAppendTableRow(block.startLine, block.endLine);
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
                      onAppendTableCol(block.startLine, block.endLine);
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

    if (!interactive) {
      return (
        <div
          data-block-id={block.id}
          data-start-line={block.startLine + 1}
          data-end-line={block.endLine + 1}
        >
          {renderBody()}
        </div>
      );
    }

    return (
      <div
        data-block-id={block.id}
        data-start-line={block.startLine + 1}
        data-end-line={block.endLine + 1}
        role="button"
        tabIndex={0}
        aria-label={`点击编辑第 ${block.startLine + 1} 行内容`}
        onClick={() => onStartEditBlock(block)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && e.target === e.currentTarget) {
            e.preventDefault();
            onStartEditBlock(block);
          }
        }}
        className={`rounded-md -mx-2 px-2 transition-all hover:bg-subtle/40 cursor-text focus-visible:outline-1 focus-visible:outline-hairline ${
          dimmedByFocus ? 'opacity-35 hover:opacity-80' : ''
        }`}
      >
        {renderBody()}
      </div>
    );
  },
  (prev, next) => {
    const prevContainsEditingLine =
      prev.editingLineIndex !== null &&
      prev.editingLineIndex >= prev.block.startLine &&
      prev.editingLineIndex <= prev.block.endLine;
    const nextContainsEditingLine =
      next.editingLineIndex !== null &&
      next.editingLineIndex >= next.block.startLine &&
      next.editingLineIndex <= next.block.endLine;
    if (prevContainsEditingLine || nextContainsEditingLine) return false;
    return (
      prev.block.id === next.block.id &&
      prev.block.raw === next.block.raw &&
      prev.interactive === next.interactive &&
      prev.enableRichDiagrams === next.enableRichDiagrams &&
      prev.docFilePath === next.docFilePath &&
      prev.imageAssets === next.imageAssets &&
      prev.searchQuery === next.searchQuery &&
      prev.searchCaseSensitive === next.searchCaseSensitive &&
      prev.isActiveSearchBlock === next.isActiveSearchBlock &&
      prev.dimmedByFocus === next.dimmedByFocus
    );
  }
);

MemoPreviewBlock.displayName = 'MemoPreviewBlock';

export const DirectPreview = React.forwardRef<DirectPreviewHandle, DirectPreviewProps>(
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
      proseFontClass,
      canvasWidth = 'standard',
      enableRichDiagrams = true,
      focusMode = false,
      isSplitPane = false,
      scrollRatio,
      searchQuery,
      searchCaseSensitive,
      activeSearchBlockId,
    },
    ref
  ) => {
    const { tr } = useI18n();
    const blocks = useMemo(() => parseMarkdownBlocks(markdown), [markdown]);
    const [editingBlockId, setEditingBlockId] = useState<string | null>(null);
    const [editingLineIndex, setEditingLineIndex] = useState<number | null>(null);
    const [draftRaw, setDraftRaw] = useState('');
    const [appendingNew, setAppendingNew] = useState(false);
    const [newParagraphDraft, setNewParagraphDraft] = useState('');
    const [slashCursor, setSlashCursor] = useState<number>(0);
    const [slashActiveIdx, setSlashActiveIdx] = useState<number>(0);
    const [slashDismissed, setSlashDismissed] = useState<boolean>(false);
    const [lightboxImage, setLightboxImage] = useState<LightboxImageTarget | null>(null);
    const [blockHasSelection, setBlockHasSelection] = useState(false);
    const [visibleBlockLimit, setVisibleBlockLimit] = useState<number>(120);
    const lazySentinelRef = useRef<HTMLDivElement>(null);

    // Progressive lazy reveal for very long documents (> 120 blocks)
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
      if (blocks.length <= visibleBlockLimit) return;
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
    }, [blocks.length, visibleBlockLimit]);

    const applyBlockInlineFormat = (
      action: 'bold' | 'italic' | 'code' | 'highlight' | 'strike' | 'link'
    ) => {
      const ta = blockTextareaRef.current;
      if (!ta) return;
      if (action === 'highlight') {
        const s = ta.selectionStart;
        const e = ta.selectionEnd;
        const selected = draftRaw.slice(s, e) || '高亮文本';
        const wrapped = `==${selected}==`;
        const nextVal = draftRaw.slice(0, s) + wrapped + draftRaw.slice(e);
        setDraftRaw(nextVal);
        requestAnimationFrame(() => {
          ta.focus();
          ta.setSelectionRange(s + 2, s + 2 + selected.length);
          setBlockHasSelection(true);
        });
        return;
      }
      const res = applyFormatAction(draftRaw, ta.selectionStart, ta.selectionEnd, action);
      setDraftRaw(res.value);
      requestAnimationFrame(() => {
        ta.focus();
        ta.setSelectionRange(res.selectionStart, res.selectionEnd);
        setBlockHasSelection(res.selectionStart !== res.selectionEnd);
      });
    };

    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const articleRef = useRef<HTMLElement>(null);
    const blockTextareaRef = useRef<HTMLTextAreaElement>(null);
    const appendTextareaRef = useRef<HTMLTextAreaElement>(null);
    const skipNextBlurRef = useRef(false);
    const pendingCursorRef = useRef<'start' | 'end' | null>(null);
    const markdownRef = useRef(markdown);
    markdownRef.current = markdown;
    const onChangeRef = useRef(onChange);
    onChangeRef.current = onChange;
    const blocksRef = useRef(blocks);
    blocksRef.current = blocks;
    const activeEditStateRef = useRef({
      editingBlockId,
      editingLineIndex,
      draftRaw,
      appendingNew,
      newParagraphDraft,
    });
    activeEditStateRef.current = {
      editingBlockId,
      editingLineIndex,
      draftRaw,
      appendingNew,
      newParagraphDraft,
    };

    useEffect(() => {
      return () => {
        if (skipNextBlurRef.current) return;
        const st = activeEditStateRef.current;
        const baseMd = markdownRef.current;
        if (st.editingBlockId) {
          const blk = blocksRef.current.find((b) => b.id === st.editingBlockId);
          if (blk) {
            const next = replaceBlockLines(baseMd, blk.startLine, blk.endLine, st.draftRaw);
            if (next !== baseMd) {
              onChangeRef.current(next);
            }
          }
        } else if (st.editingLineIndex !== null) {
          const next = replaceBlockLines(
            baseMd,
            st.editingLineIndex,
            st.editingLineIndex,
            st.draftRaw
          );
          if (next !== baseMd) {
            onChangeRef.current(next);
          }
        } else if (st.appendingNew && st.newParagraphDraft.trim()) {
          const sep =
            baseMd.trim() === '' ? '' : baseMd.endsWith('\n\n') ? '' : '\n\n';
          onChangeRef.current(`${baseMd}${sep}${st.newParagraphDraft}`);
        }
      };
    }, []);
    const programmaticScrollUntilRef = useRef<number>(0);
    const lastUserScrollAtRef = useRef<number>(0);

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
          const blockOffsetTop = elRect.top - containerRect.top + container.scrollTop;
          const blockStartLine = Number(targetEl.dataset.startLine || '1');
          const blockEndLine = Number(
            targetEl.dataset.endLine || String(blockStartLine)
          );
          const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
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
          (b) => lineOneBased >= b.startLine + 1 && lineOneBased <= b.endLine + 1
        );
        if (targetIdx >= visibleBlockLimit) {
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
        const blockEls = container.querySelectorAll<HTMLElement>('[data-start-line]');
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
          activeEl instanceof HTMLTextAreaElement ||
          activeEl instanceof HTMLInputElement
        ) {
          activeEl.select();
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

    useEffect(() => {
      if (editingBlockId || editingLineIndex !== null) {
        if (!pendingCursorRef.current) return;
        const mode = pendingCursorRef.current;
        pendingCursorRef.current = null;
        requestAnimationFrame(() => {
          const ta = blockTextareaRef.current;
          if (!ta) return;
          ta.focus({ preventScroll: true });
          const pos = mode === 'end' ? ta.value.length : 0;
          ta.setSelectionRange(pos, pos);
        });
      }
    }, [editingBlockId, editingLineIndex]);

    const startEditBlock = useCallback(
      (block: ParsedBlock, cursorTarget?: 'start' | 'end') => {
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
        setEditingLineIndex(null);
        setEditingBlockId(block.id);
        setDraftRaw(block.raw);
        setSlashDismissed(false);
      },
      [interactive]
    );

    const startEditLine = useCallback(
      (lineIndex: number) => {
        if (!interactive) return;
        const lines = markdownRef.current.replace(/\r\n/g, '\n').split('\n');
        if (lineIndex < 0 || lineIndex >= lines.length) return;
        skipNextBlurRef.current = false;
        pendingCursorRef.current = 'end';
        setAppendingNew(false);
        setEditingBlockId(null);
        setEditingLineIndex(lineIndex);
        setDraftRaw(lines[lineIndex]);
        setSlashDismissed(false);
      },
      [interactive]
    );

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
      if (next !== markdown) {
        onChange(next);
      }
      setEditingBlockId(null);
      setSlashDismissed(false);
      onEditorBlur?.();
    };

    const commitLineEdit = (lineIndex: number, nextText: string = draftRaw) => {
      if (skipNextBlurRef.current) {
        skipNextBlurRef.current = false;
        return;
      }
      const next = replaceBlockLines(markdown, lineIndex, lineIndex, nextText);
      if (next !== markdown) {
        onChange(next);
      }
      setEditingLineIndex(null);
      setSlashDismissed(false);
      onEditorBlur?.();
    };

    const cancelBlockEdit = () => {
      skipNextBlurRef.current = true;
      setEditingBlockId(null);
      setEditingLineIndex(null);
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
      const el = e.currentTarget;
      const selStart = el.selectionStart;
      const selEnd = el.selectionEnd;

      const items = Array.from(e.clipboardData?.files || []).filter((f) =>
        f.type.startsWith('image/')
      );
      if (items.length > 0 && onPasteImages) {
        e.preventDefault();
        e.stopPropagation();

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
        return;
      }

      // Auto-detect pasted cURL commands and wrap as ```curl card block
      const html = e.clipboardData?.getData('text/html') || '';
      const plain = e.clipboardData?.getData('text/plain') || '';
      if (isCurlCommandText(plain)) {
        const currentVal = target === 'block' ? draftRaw : newParagraphDraft;
        const alreadyFenced = currentVal.trimStart().startsWith('```');
        if (!alreadyFenced) {
          e.preventDefault();
          e.stopPropagation();
          const wrapped = wrapCurlAsMarkdownBlock(plain);
          if (target === 'append' && !currentVal.trim()) {
            const trimmedBase = markdownRef.current.replace(/\s+$/, '');
            const nextMd = trimmedBase
              ? `${trimmedBase}\n\n${wrapped}\n`
              : `${wrapped}\n`;
            onChangeRef.current(nextMd);
            setNewParagraphDraft('');
            setAppendingNew(false);
            return;
          }
          if (target === 'block') {
            const nextVal =
              currentVal.slice(0, selStart) +
              wrapped +
              currentVal.slice(selEnd);
            setDraftRaw(nextVal);
            const nextCursor = selStart + wrapped.length;
            requestAnimationFrame(() => {
              if (blockTextareaRef.current) {
                blockTextareaRef.current.focus();
                blockTextareaRef.current.setSelectionRange(nextCursor, nextCursor);
              }
            });
          } else {
            const nextVal =
              currentVal.slice(0, selStart) +
              wrapped +
              currentVal.slice(selEnd);
            setNewParagraphDraft(nextVal);
            const nextCursor = selStart + wrapped.length;
            requestAnimationFrame(() => {
              if (appendTextareaRef.current) {
                appendTextareaRef.current.focus();
                appendTextareaRef.current.setSelectionRange(nextCursor, nextCursor);
              }
            });
          }
          return;
        }
      }

      // Feishu Docs / DingTalk Docs / rich HTML clipboard conversion
      const converted = html ? convertClipboardHtmlToMarkdown(html, plain) : null;
      if (!converted) return;

      e.preventDefault();
      e.stopPropagation();

      const insertConverted = (prev: string) => {
        const nextVal = prev.slice(0, selStart) + converted + prev.slice(selEnd);
        return { value: nextVal, cursor: selStart + converted.length };
      };

      if (target === 'block') {
        let nextCursor = selStart + converted.length;
        setDraftRaw((prev) => {
          const res = insertConverted(prev);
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
        let nextCursor = selStart + converted.length;
        setNewParagraphDraft((prev) => {
          const res = insertConverted(prev);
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

    const handleTaskToggle = useCallback((lineIndex: number) => {
      onChangeRef.current(toggleTaskAtLine(markdownRef.current, lineIndex));
    }, []);

    const handleAppendTableRow = useCallback((startLine: number, endLine: number) => {
      onChangeRef.current(appendTableRow(markdownRef.current, startLine, endLine));
    }, []);

    const handleAppendTableCol = useCallback((startLine: number, endLine: number) => {
      onChangeRef.current(appendTableColumn(markdownRef.current, startLine, endLine));
    }, []);

    const handleSharedTextareaKeyDown = (
      e: React.KeyboardEvent<HTMLTextAreaElement>,
      currentText: string,
      setText: (next: string) => void
    ): boolean => {
      const ta = e.currentTarget;
      const isMod = e.metaKey || e.ctrlKey;

      const applyEditRes = (res: TextEditResult) => {
        setText(res.value);
        setSlashCursor(res.selectionEnd);
        requestAnimationFrame(() => {
          ta.focus();
          ta.setSelectionRange(res.selectionStart, res.selectionEnd);
        });
      };

      if (isMod && !e.altKey && !e.shiftKey) {
        const key = e.key.toLowerCase();
        const formatMap: Record<string, 'bold' | 'italic' | 'code' | 'link'> = {
          b: 'bold',
          i: 'italic',
          e: 'code',
          k: 'link',
        };
        const action = formatMap[key];
        if (action) {
          e.preventDefault();
          applyEditRes(
            applyFormatAction(currentText, ta.selectionStart, ta.selectionEnd, action)
          );
          return true;
        }
      }

      if (e.key === 'Tab') {
        e.preventDefault();
        const sStart = Math.min(ta.selectionStart, ta.selectionEnd);
        const sEnd = Math.max(ta.selectionStart, ta.selectionEnd);
        if (sStart === sEnd || !currentText.slice(sStart, sEnd).includes('\n')) {
          const cellJump = navigateTableCell(currentText, ta.selectionStart, e.shiftKey);
          if (cellJump) {
            ta.setSelectionRange(cellJump.selectionStart, cellJump.selectionEnd);
            return true;
          }
        }
        applyEditRes(indentLines(currentText, ta.selectionStart, ta.selectionEnd, e.shiftKey));
        return true;
      }

      if (e.key === 'Backspace' && !isMod && !e.altKey) {
        const pairBs = handlePairBackspace(
          currentText,
          [{ anchor: ta.selectionStart, focus: ta.selectionEnd }],
          0
        );
        if (pairBs) {
          e.preventDefault();
          const sel = pairBs.selections[0];
          applyEditRes({
            value: pairBs.value,
            selectionStart: sel.anchor,
            selectionEnd: sel.focus,
          });
          return true;
        }
      }

      if (!isMod && !e.altKey && e.key.length === 1) {
        const pairRes = handlePairKey(
          currentText,
          [{ anchor: ta.selectionStart, focus: ta.selectionEnd }],
          e.key,
          0
        );
        if (pairRes) {
          e.preventDefault();
          const sel = pairRes.selections[0];
          applyEditRes({
            value: pairRes.value,
            selectionStart: sel.anchor,
            selectionEnd: sel.focus,
          });
          return true;
        }
      }

      if (e.key === 'Enter' && !isMod && !e.shiftKey && ta.selectionStart === ta.selectionEnd) {
        const smart = handleSmartEnter(currentText, ta.selectionStart);
        if (smart) {
          e.preventDefault();
          applyEditRes(smart);
          return true;
        }
      }

      return false;
    };

    const renderInlineLineEditor = useCallback(
      (lineIndex: number) => (
        <div
          onClick={(e) => e.stopPropagation()}
          className="rounded-lg bg-subtle/70 border border-hairline px-2.5 py-1.5"
        >
          <textarea
            ref={blockTextareaRef}
            data-md-image-paste="true"
            aria-label={`编辑第 ${lineIndex + 1} 行列表项`}
            autoFocus
            rows={Math.max(1, draftRaw.split('\n').length)}
            value={draftRaw}
            onChange={(e) => setDraftRaw(e.target.value)}
            onPaste={(e) => void handleTextareaImagePaste(e, 'block')}
            onBlur={() => commitLineEdit(lineIndex)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (handleSharedTextareaKeyDown(e, draftRaw, setDraftRaw)) return;
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                commitLineEdit(lineIndex);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                cancelBlockEdit();
              }
            }}
            className="w-full resize-none bg-transparent text-ink caret-accent font-code text-[14.5px] leading-[1.65] focus:outline-none"
          />
          <div className="mt-0.5 text-[10px] text-ink-muted/70 text-right select-none">
            Tab 缩进 · Enter 续写 · Esc 取消
          </div>
        </div>
      ),
      [draftRaw, markdown]
    );

    const maxWidthClass = isSplitPane
      ? 'max-w-none'
      : canvasWidth === 'narrow'
        ? 'max-w-[620px]'
        : canvasWidth === 'wide'
          ? 'max-w-[920px]'
          : 'max-w-[740px]';

    const handleZoomImage = useCallback((src: string, alt: string) => {
      setLightboxImage({ src, alt });
    }, []);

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
            ref={articleRef}
            className={`w-full ${maxWidthClass} px-6 sm:px-10 md:px-12 pt-10 md:pt-12 pb-[38vh] md-prose ${proseFontClass}`}
          >
            {blocks.slice(0, visibleBlockLimit).map((block, blockIdx) => {
              const isEditing = interactive && editingBlockId === block.id;
              const isEditingAnything = Boolean(
                editingBlockId !== null || editingLineIndex !== null || appendingNew
              );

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
                    {blockHasSelection && (
                      <div
                        role="toolbar"
                        aria-label="选中文字快捷格式"
                        onMouseDown={(e) => e.preventDefault()}
                        className="no-print absolute -top-9 left-3 z-20 inline-flex items-center gap-0.5 rounded-lg border border-hairline bg-surface px-1 py-0.5 shadow-md text-ink-secondary"
                      >
                        <button
                          type="button"
                          onClick={() => applyBlockInlineFormat('bold')}
                          title="加粗 (Ctrl+B)"
                          className="w-6 h-6 rounded flex items-center justify-center hover:bg-subtle hover:text-ink cursor-pointer"
                        >
                          <Bold className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => applyBlockInlineFormat('italic')}
                          title="斜体 (Ctrl+I)"
                          className="w-6 h-6 rounded flex items-center justify-center hover:bg-subtle hover:text-ink cursor-pointer"
                        >
                          <Italic className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => applyBlockInlineFormat('strike')}
                          title="删除线"
                          className="w-6 h-6 rounded flex items-center justify-center hover:bg-subtle hover:text-ink cursor-pointer"
                        >
                          <Strikethrough className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => applyBlockInlineFormat('code')}
                          title="行内代码 (Ctrl+E)"
                          className="w-6 h-6 rounded flex items-center justify-center hover:bg-subtle hover:text-ink cursor-pointer"
                        >
                          <Code2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => applyBlockInlineFormat('highlight')}
                          title="高亮标注"
                          className="w-6 h-6 rounded flex items-center justify-center hover:bg-subtle hover:text-ink cursor-pointer"
                        >
                          <Highlighter className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => applyBlockInlineFormat('link')}
                          title="插入链接 (Ctrl+K)"
                          className="w-6 h-6 rounded flex items-center justify-center hover:bg-subtle hover:text-ink cursor-pointer"
                        >
                          <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    )}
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
                        setBlockHasSelection(
                          e.currentTarget.selectionStart !== e.currentTarget.selectionEnd
                        );
                        setDraftRaw(e.target.value);
                      }}
                      onSelect={(e) => {
                        setSlashCursor(e.currentTarget.selectionStart);
                        setBlockHasSelection(
                          e.currentTarget.selectionStart !== e.currentTarget.selectionEnd
                        );
                      }}
                      onPaste={(e) => void handleTextareaImagePaste(e, 'block')}
                      onBlur={() => {
                        setBlockHasSelection(false);
                        commitBlockEdit(block);
                      }}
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
                          ta.selectionStart === 0 &&
                          ta.selectionEnd === 0 &&
                          blockIdx > 0
                        ) {
                          const prevBlock = blocks[blockIdx - 1];
                          const canMergeText =
                            draftRaw.trim() !== '' &&
                            (prevBlock.type === 'paragraph' ||
                              prevBlock.type === 'heading' ||
                              prevBlock.type === 'blockquote') &&
                            (block.type === 'paragraph' || block.type === 'heading');
                          if (draftRaw === '' || canMergeText) {
                            e.preventDefault();
                            skipNextBlurRef.current = true;
                            const mergedRaw = canMergeText
                              ? `${prevBlock.raw}${draftRaw.replace(/^#{1,6}\s+/, '')}`
                              : prevBlock.raw;
                            const nextDoc = replaceBlockLines(
                              markdown,
                              prevBlock.startLine,
                              block.endLine,
                              mergedRaw
                            );
                            onChange(nextDoc);
                            startEditBlock(
                              {
                                ...prevBlock,
                                raw: mergedRaw,
                                endLine:
                                  prevBlock.startLine + mergedRaw.split('\n').length - 1,
                              },
                              'end'
                            );
                            return;
                          }
                        }

                        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                          e.preventDefault();
                          commitBlockEdit(block);
                          return;
                        }
                        if (e.key === 'Escape') {
                          e.preventDefault();
                          cancelBlockEdit();
                          return;
                        }
                        handleSharedTextareaKeyDown(e, draftRaw, setDraftRaw);
                      }}
                      className="w-full resize-none bg-transparent text-ink caret-accent font-code text-[14.5px] leading-[1.75] focus:outline-none"
                    />
                    <div className="mt-1 flex items-center justify-end text-[10px] text-ink-muted/70 select-none">
                      / 插入 · Ctrl+B/I/E/K · Tab 缩进/切格 · Ctrl+Enter 保存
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

              return (
                <MemoPreviewBlock
                  key={block.id}
                  block={block}
                  interactive={interactive}
                  enableRichDiagrams={enableRichDiagrams}
                  imageAssets={imageAssets}
                  docFilePath={docFilePath}
                  searchQuery={searchQuery}
                  searchCaseSensitive={searchCaseSensitive}
                  isActiveSearchBlock={Boolean(
                    activeSearchBlockId && activeSearchBlockId === block.id
                  )}
                  dimmedByFocus={Boolean(
                    focusMode &&
                      interactive &&
                      isEditingAnything &&
                      !(
                        editingLineIndex !== null &&
                        editingLineIndex >= block.startLine &&
                        editingLineIndex <= block.endLine
                      )
                  )}
                  editingLineIndex={editingLineIndex}
                  onToggleTask={handleTaskToggle}
                  onStartEditLine={startEditLine}
                  renderInlineLineEditor={renderInlineLineEditor}
                  onZoomImage={handleZoomImage}
                  onOpenRelativeDoc={onOpenRelativeDoc}
                  onStartEditBlock={startEditBlock}
                  onAppendTableRow={handleAppendTableRow}
                  onAppendTableCol={handleAppendTableCol}
                />
              );
            })}

            {blocks.length > visibleBlockLimit && (
              <div
                ref={lazySentinelRef}
                className="no-print py-4 text-center text-xs text-ink-muted"
              >
                正在按屏加载后续内容（已渲染 {visibleBlockLimit} / {blocks.length} 块）...
              </div>
            )}

            {/* Quiet Click-to-Append Area at Bottom of Direct Preview */}
            {interactive && (
              <div className="mt-2">
                {appendingNew ? (
                  <div className="relative my-2 -mx-3 px-3 py-2 rounded-lg bg-subtle/70 border border-hairline">
                    <textarea
                      ref={appendTextareaRef}
                      data-md-image-paste="true"
                      aria-label={tr('继续输入新段落', 'Append new paragraph')}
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
                      placeholder={tr(
                        '输入 Markdown 或 / 插入语法块...',
                        'Type Markdown or / to insert block...'
                      )}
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
                          return;
                        }
                        if (e.key === 'Escape') {
                          e.preventDefault();
                          cancelNewParagraph();
                          return;
                        }
                        handleSharedTextareaKeyDown(
                          e,
                          newParagraphDraft,
                          setNewParagraphDraft
                        );
                      }}
                      className="w-full resize-none bg-transparent text-ink caret-accent font-code text-[14.5px] leading-[1.75] focus:outline-none"
                    />
                    <div className="mt-1 flex items-center justify-end text-[10px] text-ink-muted/70 select-none">
                      {tr(
                        '/ 插入 · ↑ 返回上块 · Ctrl+Enter 保存 · Esc 取消',
                        '/ Insert · ↑ Prev block · Ctrl+Enter Save · Esc Cancel'
                      )}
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
                    aria-label={tr('继续输入新段落', 'Append new paragraph')}
                    onClick={() => {
                      skipNextBlurRef.current = false;
                      setAppendingNew(true);
                    }}
                    className="w-full min-h-[120px] text-left text-sm text-ink-muted/40 hover:text-ink-muted/70 transition-colors cursor-text focus:outline-none pt-2"
                  >
                    {blocks.length === 0
                      ? tr('点击此处开始输入 Markdown...', 'Click here to start typing Markdown...')
                      : ''}
                  </button>
                )}
              </div>
            )}
          </article>
        </div>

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

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, ImageOff } from 'lucide-react';
import type {
  CanvasWidthMode,
  InlineToken,
  ParsedBlock,
  TableAlign,
} from '../types/editor';
import {
  parseMarkdownBlocks,
  replaceBlockLines,
  resolveImageSrc,
  toggleTaskAtLine,
} from '../utils/markdown';

interface DirectPreviewProps {
  markdown: string;
  onChange: (nextMarkdown: string) => void;
  imageAssets?: Record<string, string>;
  docFilePath?: string;
  interactive: boolean;
  proseFontClass: string;
  canvasWidth?: CanvasWidthMode;
  isSplitPane?: boolean;
  scrollRatio?: number;
}

const LIST_INDENT_CLASSES = ['pl-0', 'pl-5', 'pl-10', 'pl-14'] as const;
const LIST_MARGIN_CLASSES = ['ml-0', 'ml-5', 'ml-10', 'ml-14'] as const;

function alignClass(align?: TableAlign): string {
  if (align === 'center') return 'text-center';
  if (align === 'right') return 'text-right';
  return 'text-left';
}

const SafeMarkdownImage: React.FC<{
  src: string;
  alt: string;
  imageAssets?: Record<string, string>;
  docFilePath?: string;
}> = ({ src, alt, imageAssets, docFilePath }) => {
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
    <img
      src={resolvedSrc}
      alt={alt || 'Markdown 插图'}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="max-w-full rounded-xl border border-hairline my-3"
    />
  );
};

const InlineTokensView: React.FC<{
  tokens: InlineToken[];
  imageAssets?: Record<string, string>;
  docFilePath?: string;
}> = ({ tokens, imageAssets, docFilePath }) => {
  return (
    <>
      {tokens.map((tok, idx) => {
        switch (tok.type) {
          case 'text':
            return <React.Fragment key={idx}>{tok.value}</React.Fragment>;
          case 'code':
            return <code key={idx}>{tok.value}</code>;
          case 'bold':
            return (
              <strong key={idx}>
                <InlineTokensView
                  tokens={tok.children}
                  imageAssets={imageAssets}
                  docFilePath={docFilePath}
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
                />
              </mark>
            );
          case 'link':
            return (
              <a
                key={idx}
                href={tok.href}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
              >
                <InlineTokensView
                  tokens={tok.label}
                  imageAssets={imageAssets}
                  docFilePath={docFilePath}
                />
              </a>
            );
          case 'image':
            return (
              <SafeMarkdownImage
                key={idx}
                src={tok.src}
                alt={tok.alt}
                imageAssets={imageAssets}
                docFilePath={docFilePath}
              />
            );
        }
      })}
    </>
  );
};

const CodeBlockCard: React.FC<{
  block: Extract<ParsedBlock, { type: 'code' }>;
}> = ({ block }) => {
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
      <button
        type="button"
        onClick={handleCopy}
        aria-label="复制代码"
        className="opacity-0 group-hover/code:opacity-100 focus:opacity-100 absolute right-2.5 top-2.5 inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-ui bg-surface border border-hairline text-ink-secondary hover:text-ink transition-opacity cursor-pointer"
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
      <pre className="!my-0 !border-0 !rounded-none">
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
            return cls ? (
              <span key={i} className={cls}>
                {tok.value}
              </span>
            ) : (
              <React.Fragment key={i}>{tok.value}</React.Fragment>
            );
          })}
        </code>
      </pre>
    </div>
  );
};

export const DirectPreview: React.FC<DirectPreviewProps> = ({
  markdown,
  onChange,
  imageAssets,
  docFilePath,
  interactive,
  proseFontClass,
  canvasWidth = 'standard',
  isSplitPane = false,
  scrollRatio,
}) => {
  const blocks = useMemo(() => parseMarkdownBlocks(markdown), [markdown]);
  const [editingBlockId, setEditingBlockId] = useState<string | null>(null);
  const [draftRaw, setDraftRaw] = useState('');
  const [appendingNew, setAppendingNew] = useState(false);
  const [newParagraphDraft, setNewParagraphDraft] = useState('');

  const scrollContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRatio === undefined || !scrollContainerRef.current) return;
    const el = scrollContainerRef.current;
    const maxScroll = el.scrollHeight - el.clientHeight;
    if (maxScroll > 0) {
      el.scrollTop = scrollRatio * maxScroll;
    }
  }, [scrollRatio]);

  const startEditBlock = (block: ParsedBlock) => {
    if (!interactive) return;
    const selection = window.getSelection();
    if (selection && selection.toString().length > 0) {
      return;
    }
    setAppendingNew(false);
    setEditingBlockId(block.id);
    setDraftRaw(block.raw);
  };

  const commitBlockEdit = (block: ParsedBlock) => {
    const next = replaceBlockLines(
      markdown,
      block.startLine,
      block.endLine,
      draftRaw
    );
    onChange(next);
    setEditingBlockId(null);
  };

  const commitNewParagraph = () => {
    const trimmed = newParagraphDraft.trim();
    if (trimmed) {
      const separator =
        markdown.trim() === '' ? '' : markdown.endsWith('\n\n') ? '' : '\n\n';
      onChange(`${markdown}${separator}${newParagraphDraft}`);
    }
    setNewParagraphDraft('');
    setAppendingNew(false);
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

  const renderBlockContent = (block: ParsedBlock) => {
    switch (block.type) {
      case 'heading': {
        const HeadingTag = `h${block.level}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
        return (
          <HeadingTag id={block.headingId}>
            {block.tokens.length > 0 ? (
              <InlineTokensView
                tokens={block.tokens}
                imageAssets={imageAssets}
                docFilePath={docFilePath}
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
                />
              </React.Fragment>
            ))}
          </p>
        );

      case 'code':
        return <CodeBlockCard block={block} />;

      case 'blockquote':
        return (
          <blockquote>
            {block.paragraphs.map((p, idx) => (
              <p key={idx}>
                <InlineTokensView
                  tokens={p}
                  imageAssets={imageAssets}
                  docFilePath={docFilePath}
                />
              </p>
            ))}
          </blockquote>
        );

      case 'hr':
        return <hr />;

      case 'list': {
        const ListTag = block.ordered ? 'ol' : 'ul';
        return (
          <ListTag>
            {block.items.map((item) => {
              if (item.isTask) {
                const padCls = LIST_INDENT_CLASSES[Math.min(item.indent, 3)];
                return (
                  <li key={item.lineIndex} className={`md-task-item ${padCls}`}>
                    <input
                      type="checkbox"
                      checked={Boolean(item.checked)}
                      onChange={() => handleTaskToggle(item.lineIndex)}
                      onClick={(e) => e.stopPropagation()}
                      aria-label={`待办项（第 ${item.lineIndex + 1} 行）`}
                      className="mt-1.5 w-4 h-4 rounded cursor-pointer shrink-0 accent-accent"
                    />
                    <span
                      className={
                        item.checked ? 'line-through text-ink-muted' : 'text-ink'
                      }
                    >
                      <InlineTokensView
                        tokens={item.tokens}
                        imageAssets={imageAssets}
                        docFilePath={docFilePath}
                      />
                    </span>
                  </li>
                );
              }

              const marginCls = LIST_MARGIN_CLASSES[Math.min(item.indent, 3)];
              return (
                <li key={item.lineIndex} className={marginCls}>
                  <InlineTokensView
                    tokens={item.tokens}
                    imageAssets={imageAssets}
                    docFilePath={docFilePath}
                  />
                </li>
              );
            })}
          </ListTag>
        );
      }

      case 'table':
        return (
          <div className="overflow-x-auto my-4">
            <table>
              <thead>
                <tr>
                  {block.headers.map((headerTokens, idx) => (
                    <th key={idx} className={alignClass(block.alignments[idx])}>
                      <InlineTokensView
                        tokens={headerTokens}
                        imageAssets={imageAssets}
                        docFilePath={docFilePath}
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
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
    }
  };

  return (
    <div
      ref={scrollContainerRef}
      className="h-full min-h-0 min-w-0 bg-canvas overflow-y-auto flex justify-center"
    >
      <article
        className={`w-full ${maxWidthClass} px-6 sm:px-10 md:px-12 py-10 md:py-12 md-prose ${proseFontClass}`}
      >
        {blocks.map((block) => {
          const isEditing = interactive && editingBlockId === block.id;

          if (isEditing) {
            const rowCount = Math.max(1, draftRaw.split('\n').length);
            return (
              <div
                key={block.id}
                className="my-2 -mx-3 px-3 py-2 rounded-lg bg-subtle/70 border border-hairline"
              >
                <textarea
                  aria-label={`编辑第 ${block.startLine + 1} 行 Markdown`}
                  autoFocus
                  rows={rowCount}
                  value={draftRaw}
                  onChange={(e) => setDraftRaw(e.target.value)}
                  onBlur={() => commitBlockEdit(block)}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                      e.preventDefault();
                      commitBlockEdit(block);
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      commitBlockEdit(block);
                    }
                  }}
                  className="w-full resize-none bg-transparent text-ink caret-accent font-code text-[14.5px] leading-[1.75] focus:outline-none"
                />
              </div>
            );
          }

          if (!interactive) {
            return <div key={block.id}>{renderBlockContent(block)}</div>;
          }

          return (
            <div
              key={block.id}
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
          <div className="mt-2 pb-20">
            {appendingNew ? (
              <div className="my-2 -mx-3 px-3 py-2 rounded-lg bg-subtle/70 border border-hairline">
                <textarea
                  aria-label="继续输入新段落"
                  autoFocus
                  rows={Math.max(2, newParagraphDraft.split('\n').length)}
                  value={newParagraphDraft}
                  onChange={(e) => setNewParagraphDraft(e.target.value)}
                  onBlur={commitNewParagraph}
                  placeholder="输入 Markdown..."
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                      e.preventDefault();
                      commitNewParagraph();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      commitNewParagraph();
                    }
                  }}
                  className="w-full resize-none bg-transparent text-ink caret-accent font-code text-[14.5px] leading-[1.75] focus:outline-none"
                />
              </div>
            ) : (
              <button
                type="button"
                aria-label="继续输入新段落"
                onClick={() => setAppendingNew(true)}
                className="w-full min-h-[120px] text-left text-sm text-ink-muted/40 hover:text-ink-muted/70 transition-colors cursor-text focus:outline-none pt-2"
              >
                {blocks.length === 0 ? '点击此处开始输入 Markdown...' : ''}
              </button>
            )}
          </div>
        )}
      </article>
    </div>
  );
};

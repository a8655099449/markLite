import React, { useMemo } from 'react';
import { useI18n } from '../i18n';
import type { InlineToken, ParsedBlock } from '../types/editor';
import { parseMarkdownBlocks, sanitizeUrl } from '../utils/markdown';

interface ReleaseNotesProps {
  notes?: string;
}

const InlineNoteTokens: React.FC<{ tokens: InlineToken[] }> = ({ tokens }) => {
  return (
    <>
      {tokens.map((tok, idx) => {
        switch (tok.type) {
          case 'text':
            return <React.Fragment key={idx}>{tok.value}</React.Fragment>;
          case 'code':
            return (
              <code
                key={idx}
                className="px-1 py-0.5 rounded bg-code-bg border border-code-border font-code text-[11px] text-ink"
              >
                {tok.value}
              </code>
            );
          case 'bold':
            return (
              <strong key={idx} className="font-semibold text-ink">
                <InlineNoteTokens tokens={tok.children} />
              </strong>
            );
          case 'italic':
            return (
              <em key={idx}>
                <InlineNoteTokens tokens={tok.children} />
              </em>
            );
          case 'strike':
            return (
              <del key={idx} className="text-ink-muted">
                <InlineNoteTokens tokens={tok.children} />
              </del>
            );
          case 'highlight':
            return (
              <mark key={idx} className="px-0.5 rounded bg-accent-soft text-ink">
                <InlineNoteTokens tokens={tok.children} />
              </mark>
            );
          case 'commentMark':
            return <InlineNoteTokens key={idx} tokens={tok.children} />;
          case 'link': {
            const href = sanitizeUrl(tok.href);
            const isHttps = href.startsWith('https://');
            if (!isHttps) {
              return <InlineNoteTokens key={idx} tokens={tok.label} />;
            }
            return (
              <a
                key={idx}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="text-accent hover:underline underline-offset-2 break-all"
              >
                <InlineNoteTokens tokens={tok.label} />
              </a>
            );
          }
          case 'image':
            return null;
        }
      })}
    </>
  );
};

export const ReleaseNotes: React.FC<ReleaseNotesProps> = ({ notes }) => {
  const { tr } = useI18n();
  const blocks = useMemo(
    () => parseMarkdownBlocks((notes || '').trim()),
    [notes]
  );

  if (!notes?.trim()) {
    return (
      <p className="text-xs text-ink-muted">
        {tr('该版本暂无更新说明。', 'No release notes available for this version.')}
      </p>
    );
  }

  return (
    <div className="space-y-2 text-xs text-ink-secondary leading-relaxed break-words">
      {blocks.map((block) => {
        switch (block.type) {
          case 'heading':
            return (
              <h4
                key={block.id}
                className="font-semibold text-ink pt-1 first:pt-0"
              >
                <InlineNoteTokens tokens={block.tokens} />
              </h4>
            );
          case 'paragraph':
            return (
              <p key={block.id}>
                {block.lines.map((line, i) => (
                  <React.Fragment key={i}>
                    {i > 0 && <br />}
                    <InlineNoteTokens tokens={line} />
                  </React.Fragment>
                ))}
              </p>
            );
          case 'list': {
            const ListTag = block.ordered ? 'ol' : 'ul';
            return (
              <ListTag
                key={block.id}
                className={`space-y-1 pl-4 ${
                  block.ordered ? 'list-decimal' : 'list-disc'
                }`}
              >
                {block.items.map((item) => (
                  <li key={item.lineIndex}>
                    <InlineNoteTokens tokens={item.tokens} />
                  </li>
                ))}
              </ListTag>
            );
          }
          case 'blockquote': {
            const renderQuoteChildren = (
              qBlk: Extract<ParsedBlock, { type: 'blockquote' }>,
              key: string
            ): React.ReactNode => (
              <blockquote
                key={key}
                className="border-l-2 border-hairline pl-2.5 text-ink-muted space-y-1"
              >
                {qBlk.children && qBlk.children.length > 0
                  ? qBlk.children.map((child, cIdx) => {
                      if (child.type === 'blockquote') {
                        return renderQuoteChildren(child, `${key}-${cIdx}`);
                      }
                      if (child.type === 'paragraph') {
                        return (
                          <p key={cIdx}>
                            {child.lines.map((ln, lIdx) => (
                              <React.Fragment key={lIdx}>
                                {lIdx > 0 && <br />}
                                <InlineNoteTokens tokens={ln} />
                              </React.Fragment>
                            ))}
                          </p>
                        );
                      }
                      return null;
                    })
                  : qBlk.paragraphs.map((p, idx) => (
                      <p key={idx}>
                        <InlineNoteTokens tokens={p} />
                      </p>
                    ))}
              </blockquote>
            );
            return renderQuoteChildren(block, block.id);
          }
          case 'code':
            return (
              <pre
                key={block.id}
                className="p-2.5 rounded-lg bg-code-bg border border-code-border font-code text-[11px] overflow-x-auto"
              >
                <code>{block.code}</code>
              </pre>
            );
          case 'hr':
            return <hr key={block.id} className="border-hairline" />;
          case 'table':
          case 'commentStore':
            return null;
        }
      })}
    </div>
  );
};

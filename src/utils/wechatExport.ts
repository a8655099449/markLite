import type { CalloutVariant, InlineToken, ParsedBlock } from '../types/editor';
import { parseMarkdownBlocks, resolveImageSrc, sanitizeUrl } from './markdown';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const CALLOUT_STYLES: Record<
  CalloutVariant,
  { border: string; bg: string; titleColor: string; label: string }
> = {
  note: { border: '#2563eb', bg: '#eff6ff', titleColor: '#1d4ed8', label: '笔记' },
  tip: { border: '#16a34a', bg: '#f0fdf4', titleColor: '#15803d', label: '提示' },
  important: { border: '#7c3aed', bg: '#f5f3ff', titleColor: '#6d28d9', label: '重要' },
  warning: { border: '#d97706', bg: '#fffbeb', titleColor: '#b45309', label: '注意' },
  caution: { border: '#dc2626', bg: '#fef2f2', titleColor: '#b91c1c', label: '警告' },
};

function renderWeChatInline(
  tokens: InlineToken[],
  imageAssets: Record<string, string>,
  docFilePath?: string
): string {
  return tokens
    .map((token) => {
      switch (token.type) {
        case 'text':
          return escapeHtml(token.value);
        case 'bold':
          return `<strong style="font-weight:700;color:#1c1917;">${renderWeChatInline(token.children, imageAssets, docFilePath)}</strong>`;
        case 'italic':
          return `<em style="font-style:italic;color:#44403c;">${renderWeChatInline(token.children, imageAssets, docFilePath)}</em>`;
        case 'strike':
          return `<del style="color:#78716c;text-decoration:line-through;">${renderWeChatInline(token.children, imageAssets, docFilePath)}</del>`;
        case 'highlight':
          return `<mark style="background:#fef3c7;color:#1c1917;padding:1px 4px;border-radius:3px;">${renderWeChatInline(token.children, imageAssets, docFilePath)}</mark>`;
        case 'commentMark':
          return renderWeChatInline(token.children, imageAssets, docFilePath);
        case 'code':
          return `<code style="font-family:Menlo,Consolas,monospace;font-size:13px;background:#f5f2eb;color:#b45309;padding:2px 5px;border-radius:4px;margin:0 2px;">${escapeHtml(token.value)}</code>`;
        case 'math':
          return `<code style="font-family:Cambria Math,Georgia,serif;font-size:14px;background:#f5f5f4;color:#292524;padding:1px 5px;border-radius:4px;">${escapeHtml(token.value)}</code>`;
        case 'footnoteRef':
          return `<sup style="font-size:11px;color:#b45309;font-weight:600;">[${escapeHtml(token.id)}]</sup>`;
        case 'link': {
          const safeHref = sanitizeUrl(token.href);
          const label = renderWeChatInline(token.label, imageAssets, docFilePath);
          return safeHref
            ? `<a href="${escapeHtml(safeHref)}" style="color:#b45309;text-decoration:underline;word-break:break-all;">${label}</a>`
            : label;
        }
        case 'image': {
          const resolved = resolveImageSrc(token.src, imageAssets, docFilePath);
          if (!resolved) {
            return `<span style="color:#78716c;font-size:13px;">[图片: ${escapeHtml(token.alt || token.src)}]</span>`;
          }
          return `<img src="${escapeHtml(resolved)}" alt="${escapeHtml(token.alt)}" style="display:block;max-width:100%;height:auto;margin:14px auto;border-radius:8px;" />`;
        }
        default:
          return '';
      }
    })
    .join('');
}

function renderWeChatBlock(
  block: ParsedBlock,
  imageAssets: Record<string, string>,
  docFilePath?: string
): string {
  switch (block.type) {
    case 'frontmatter':
    case 'commentStore':
      return '';
    case 'heading': {
      const sizes: Record<number, string> = {
        1: 'font-size:22px;margin:24px 0 14px;padding-bottom:8px;border-bottom:1px solid #e7e5e4;',
        2: 'font-size:18px;margin:22px 0 12px;padding-left:10px;border-left:4px solid #b45309;',
        3: 'font-size:16px;margin:18px 0 10px;',
        4: 'font-size:15px;margin:16px 0 8px;',
        5: 'font-size:14px;margin:14px 0 8px;',
        6: 'font-size:13px;margin:12px 0 6px;color:#57534e;',
      };
      const tag = `h${block.level}`;
      return `<${tag} style="${sizes[block.level] || sizes[3]}font-weight:700;color:#1c1917;line-height:1.45;">${renderWeChatInline(block.tokens, imageAssets, docFilePath)}</${tag}>`;
    }
    case 'paragraph':
      return `<p style="margin:0 0 14px;font-size:15px;line-height:1.85;color:#292524;letter-spacing:0.02em;">${block.lines
        .map((line) => renderWeChatInline(line, imageAssets, docFilePath))
        .join('<br />')}</p>`;
    case 'blockquote': {
      const inner =
        block.children && block.children.length > 0
          ? block.children
              .map((child) => renderWeChatBlock(child, imageAssets, docFilePath))
              .join('')
          : block.paragraphs
              .map((p) => `<p style="margin:4px 0;">${renderWeChatInline(p, imageAssets, docFilePath)}</p>`)
              .join('');
      return `<blockquote style="margin:12px 0;padding:10px 14px;background:#faf8f4;border-left:3px solid #d6d3d1;border-radius:0 6px 6px 0;color:#57534e;font-size:14.5px;line-height:1.75;">${inner}</blockquote>`;
    }
    case 'callout': {
      const style = CALLOUT_STYLES[block.variant] || CALLOUT_STYLES.note;
      return `<section style="margin:16px 0;padding:12px 14px;background:${style.bg};border-left:4px solid ${style.border};border-radius:6px;">
        <p style="margin:0 0 6px;font-size:14px;font-weight:700;color:${style.titleColor};">${escapeHtml(block.title || style.label)}</p>
        ${block.paragraphs
          .map(
            (p) =>
              `<p style="margin:4px 0;font-size:14px;line-height:1.75;color:#292524;">${renderWeChatInline(p, imageAssets, docFilePath)}</p>`
          )
          .join('')}
      </section>`;
    }
    case 'details':
      return `<section style="margin:16px 0;padding:12px 14px;background:#fafaf9;border:1px solid #e7e5e4;border-radius:8px;">
        <p style="margin:0 0 6px;font-size:14px;font-weight:600;color:#1c1917;">▸ ${escapeHtml(block.summary || '展开内容')}</p>
        ${block.paragraphs
          .map(
            (p) =>
              `<p style="margin:4px 0;font-size:14px;line-height:1.75;color:#44403c;">${renderWeChatInline(p, imageAssets, docFilePath)}</p>`
          )
          .join('')}
      </section>`;
    case 'code': {
      const langLabel = block.language ? escapeHtml(block.language.toUpperCase()) : 'CODE';
      return `<section style="margin:16px 0;border-radius:8px;overflow:hidden;border:1px solid #e7e5e4;background:#faf8f5;">
        <div style="padding:6px 12px;background:#f3efe7;border-bottom:1px solid #e7e5e4;font-family:Menlo,Consolas,monospace;font-size:11px;color:#78716c;letter-spacing:0.06em;">${langLabel}</div>
        <pre style="margin:0;padding:12px 14px;overflow-x:auto;font-family:Menlo,Consolas,monospace;font-size:13px;line-height:1.65;color:#292524;white-space:pre;"><code>${escapeHtml(block.code)}</code></pre>
      </section>`;
    }
    case 'math':
      return `<section style="margin:16px 0;padding:12px 16px;background:#fafaf9;border:1px dashed #d6d3d1;border-radius:8px;text-align:center;font-family:Cambria Math,Georgia,serif;font-size:15px;color:#1c1917;">${escapeHtml(block.formula)}</section>`;
    case 'list': {
      const isOrdered = block.items[0]?.ordered;
      const tag = isOrdered ? 'ol' : 'ul';
      return `<${tag} style="margin:12px 0 16px;padding-left:22px;color:#292524;font-size:15px;line-height:1.8;">${block.items
        .map((item) => {
          const check = item.isTask ? (item.checked ? '☑ ' : '☐ ') : '';
          return `<li style="margin:5px 0;">${check}${renderWeChatInline(item.tokens, imageAssets, docFilePath)}</li>`;
        })
        .join('')}</${tag}>`;
    }
    case 'table': {
      const thCells = block.headers
        .map(
          (cell, i) =>
            `<th style="border:1px solid #d6d3d1;background:#f5f2eb;padding:8px 10px;text-align:${block.alignments[i] || 'left'};font-weight:700;color:#1c1917;font-size:13.5px;">${renderWeChatInline(cell, imageAssets, docFilePath)}</th>`
        )
        .join('');
      const bodyRows = block.rows
        .map(
          (row, rowIdx) =>
            `<tr style="background:${rowIdx % 2 === 1 ? '#faf8f4' : '#ffffff'};">${row
              .map(
                (cell, colIdx) =>
                  `<td style="border:1px solid #e7e5e4;padding:8px 10px;text-align:${block.alignments[colIdx] || 'left'};color:#292524;font-size:13.5px;">${renderWeChatInline(cell, imageAssets, docFilePath)}</td>`
              )
              .join('')}</tr>`
        )
        .join('');
      return `<table style="width:100%;border-collapse:collapse;margin:16px 0;font-size:13.5px;line-height:1.6;"><thead><tr>${thCells}</tr></thead><tbody>${bodyRows}</tbody></table>`;
    }
    case 'footnoteDef':
      return `<p style="margin:6px 0;font-size:12.5px;line-height:1.65;color:#78716c;"><strong>[${escapeHtml(block.footnoteId)}]</strong> ${renderWeChatInline(block.tokens, imageAssets, docFilePath)}</p>`;
    case 'hr':
      return `<hr style="border:none;border-top:1px solid #e7e5e4;margin:22px 0;" />`;
    default:
      return '';
  }
}

/**
 * Generates inline-styled HTML optimized for pasting directly into WeChat MP, Feishu Docs, and Zhihu.
 */
export function exportWeChatHtml(
  markdown: string,
  imageAssets: Record<string, string> = {},
  docFilePath?: string
): string {
  const blocks = parseMarkdownBlocks(markdown);
  const body = blocks
    .map((b) => renderWeChatBlock(b, imageAssets, docFilePath))
    .filter(Boolean)
    .join('\n');
  return `<section style="font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Hiragino Sans GB','Microsoft YaHei',sans-serif;font-size:15px;line-height:1.85;color:#292524;word-break:break-word;">\n${body}\n</section>`;
}

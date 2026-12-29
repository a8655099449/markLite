import type {
  CalloutVariant,
  InlineToken,
  ParsedBlock,
} from '../types/editor';
import {
  buildListTree,
  parseInlineTokens,
  resolveImageSrc,
  sanitizeUrl,
  type ListTreeGroup,
} from './markdown';

export interface WysiwygHtmlOptions {
  imageAssets?: Record<string, string>;
  docFilePath?: string;
}

export type WysiwygDocumentSegment =
  | {
      kind: 'prose';
      id: string;
      startLine: number;
      endLine: number;
      blocks: ParsedBlock[];
      raw: string;
    }
  | {
      kind: 'widget';
      id: string;
      startLine: number;
      endLine: number;
      block: ParsedBlock;
    };

const CALLOUT_VISUAL_CLASSES: Record<
  CalloutVariant,
  { borderBg: string; titleCls: string; defaultTitle: string }
> = {
  note: {
    borderBg: 'border-sky-500/35 bg-sky-500/[0.06]',
    titleCls: 'text-sky-600 dark:text-sky-400',
    defaultTitle: '注释',
  },
  tip: {
    borderBg: 'border-emerald-500/35 bg-emerald-500/[0.06]',
    titleCls: 'text-emerald-600 dark:text-emerald-400',
    defaultTitle: '提示',
  },
  important: {
    borderBg: 'border-violet-500/35 bg-violet-500/[0.06]',
    titleCls: 'text-violet-600 dark:text-violet-400',
    defaultTitle: '重要',
  },
  warning: {
    borderBg: 'border-amber-500/40 bg-amber-500/[0.07]',
    titleCls: 'text-amber-600 dark:text-amber-400',
    defaultTitle: '注意',
  },
  caution: {
    borderBg: 'border-rose-500/40 bg-rose-500/[0.07]',
    titleCls: 'text-rose-600 dark:text-rose-400',
    defaultTitle: '警告',
  },
};

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isProseEditableBlock(block: ParsedBlock): boolean {
  return (
    block.type === 'heading' ||
    block.type === 'paragraph' ||
    block.type === 'list' ||
    block.type === 'blockquote' ||
    block.type === 'callout' ||
    block.type === 'hr'
  );
}

/**
 * Groups parsed Markdown blocks into contiguous WYSIWYG `contentEditable` prose segments
 * interleaved with stateful React widget islands (`table`, `code`, `mermaid`, `math`, `frontmatter`, `details`, `footnoteDef`).
 */
export function groupBlocksForWysiwyg(
  markdown: string,
  blocks: ParsedBlock[]
): WysiwygDocumentSegment[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const segments: WysiwygDocumentSegment[] = [];
  let proseBuf: ParsedBlock[] = [];

  const flushProse = () => {
    if (proseBuf.length === 0) return;
    const first = proseBuf[0];
    const last = proseBuf[proseBuf.length - 1];
    segments.push({
      kind: 'prose',
      id: `seg-prose-${first.startLine}`,
      startLine: first.startLine,
      endLine: last.endLine,
      blocks: proseBuf,
      raw: lines.slice(first.startLine, last.endLine + 1).join('\n'),
    });
    proseBuf = [];
  };

  for (const blk of blocks) {
    if (isProseEditableBlock(blk)) {
      proseBuf.push(blk);
    } else {
      flushProse();
      segments.push({
        kind: 'widget',
        id: `seg-widget-${blk.id}`,
        startLine: blk.startLine,
        endLine: blk.endLine,
        block: blk,
      });
    }
  }
  flushProse();

  return segments;
}

export function inlineTokensToWysiwygHtml(
  tokens: InlineToken[],
  options?: WysiwygHtmlOptions
): string {
  return tokens
    .map((tok) => {
      switch (tok.type) {
        case 'text':
          return escapeHtml(tok.value).replace(/\n/g, '<br>');
        case 'code':
          return `<code>${escapeHtml(tok.value)}</code>`;
        case 'bold':
          return `<strong>${inlineTokensToWysiwygHtml(tok.children, options)}</strong>`;
        case 'italic':
          return `<em>${inlineTokensToWysiwygHtml(tok.children, options)}</em>`;
        case 'strike':
          return `<del>${inlineTokensToWysiwygHtml(tok.children, options)}</del>`;
        case 'highlight':
          return `<mark>${inlineTokensToWysiwygHtml(tok.children, options)}</mark>`;
        case 'math':
          return `<span class="wysiwyg-inline-math font-serif italic px-1 rounded bg-subtle/75 text-ink" contenteditable="false" data-md-math="${escapeHtml(tok.value)}">${escapeHtml(tok.value)}</span>`;
        case 'footnoteRef':
          return `<sup class="ml-0.5" contenteditable="false" data-md-fnref="${escapeHtml(tok.id)}"><a href="#fn-${escapeHtml(tok.id)}" id="fnref-${escapeHtml(tok.id)}" class="text-accent hover:underline font-medium no-underline">[${escapeHtml(tok.id)}]</a></sup>`;
        case 'commentMark':
          return `<span class="ml-comment-mark" data-md-comment-id="${escapeHtml(tok.id)}">${inlineTokensToWysiwygHtml(tok.children, options)}</span>`;
        case 'link': {
          const inner = inlineTokensToWysiwygHtml(tok.label, options);
          if (tok.href.startsWith('#wikilink:')) {
            let target = tok.href.slice('#wikilink:'.length);
            try {
              target = decodeURIComponent(target);
            } catch {
              // Keep raw target if malformed URI
            }
            return `<a href="${escapeHtml(tok.href)}" data-md-wikilink="${escapeHtml(target)}">${inner}</a>`;
          }
          const safeHref = sanitizeUrl(tok.href);
          return `<a href="${escapeHtml(safeHref)}" data-md-href="${escapeHtml(safeHref)}">${inner}</a>`;
        }
        case 'image': {
          const resolved = resolveImageSrc(
            tok.src,
            options?.imageAssets,
            options?.docFilePath
          );
          const altLabel = tok.alt || '';
          if (!resolved || resolved === '#') {
            return `<span contenteditable="false" data-md-image-src="${escapeHtml(tok.src)}" data-md-image-alt="${escapeHtml(altLabel)}" class="inline-flex items-center gap-1.5 px-3 py-1.5 my-1 rounded-lg border bg-subtle border-hairline text-ink-muted text-xs select-none">图片：${escapeHtml(altLabel || '未提供描述')}</span>`;
          }
          return `<img src="${escapeHtml(resolved)}" alt="${escapeHtml(altLabel || 'Markdown 插图')}" data-md-image-src="${escapeHtml(tok.src)}" data-md-image-alt="${escapeHtml(altLabel)}" referrerpolicy="no-referrer" class="max-w-full rounded-xl border border-hairline inline-block my-2" />`;
        }
      }
    })
    .join('');
}

/**
 * Converts a decoded table cell editor string (`\n` for line breaks) into safe WYSIWYG HTML.
 */
export function cellMarkdownToWysiwygHtml(
  cellEditorValue: string,
  options?: WysiwygHtmlOptions
): string {
  const normalized = cellEditorValue.replace(/\r\n/g, '\n');
  if (!normalized) return '';
  const lines = normalized.split('\n');
  return lines
    .map((line) => inlineTokensToWysiwygHtml(parseInlineTokens(line), options))
    .join('<br>');
}

function renderListGroupsToWysiwygHtml(
  groups: ListTreeGroup[],
  nested: boolean,
  options?: WysiwygHtmlOptions
): string {
  return groups
    .map((group) => {
      const tag = group.ordered ? 'ol' : 'ul';
      const firstOrderNum = group.nodes[0]?.item.orderNumber ?? 1;
      const startAttr =
        group.ordered && firstOrderNum !== 1
          ? ` start="${firstOrderNum}"`
          : '';
      const clsAttr = nested ? ' class="!my-1"' : '';
      const itemsHtml = group.nodes
        .map(({ item, children }) => {
          const inlineHtml = inlineTokensToWysiwygHtml(item.tokens, options);
          const childHtml =
            children.length > 0
              ? renderListGroupsToWysiwygHtml(children, true, options)
              : '';
          if (item.isTask) {
            const checked = Boolean(item.checked);
            return (
              `<li class="md-task-item" data-task-item="1" data-task-checked="${checked ? 'true' : 'false'}">` +
              `<input type="checkbox"${checked ? ' checked' : ''} contenteditable="false" tabindex="-1" class="wysiwyg-task-checkbox mt-1.5 w-4 h-4 rounded cursor-pointer shrink-0 accent-accent" />` +
              `<div class="wysiwyg-task-body min-w-0 flex-1 ${checked ? 'line-through text-ink-muted' : 'text-ink'}">${inlineHtml || '<br>'}${childHtml}</div>` +
              `</li>`
            );
          }
          return `<li>${inlineHtml || '<br>'}${childHtml}</li>`;
        })
        .join('');
      return `<${tag}${startAttr}${clsAttr}>${itemsHtml}</${tag}>`;
    })
    .join('');
}

function renderBlockToWysiwygHtml(
  block: ParsedBlock,
  options: WysiwygHtmlOptions | undefined,
  includeLineAttrs: boolean
): string {
  const lineAttrs = includeLineAttrs
    ? ` data-start-line="${block.startLine + 1}" data-end-line="${block.endLine + 1}"`
    : '';
  switch (block.type) {
    case 'heading': {
      const inner =
        block.tokens.length > 0
          ? inlineTokensToWysiwygHtml(block.tokens, options)
          : '<br>';
      const idAttr = includeLineAttrs ? ` id="${escapeHtml(block.headingId)}"` : '';
      return `<h${block.level}${idAttr}${lineAttrs}>${inner}</h${block.level}>`;
    }
    case 'paragraph': {
      const inner = block.lines
        .map((lineTokens) => inlineTokensToWysiwygHtml(lineTokens, options))
        .join('<br>');
      return `<p${lineAttrs}>${inner || '<br>'}</p>`;
    }
    case 'blockquote': {
      const inner =
        block.children && block.children.length > 0
          ? block.children
              .map((child) => renderBlockToWysiwygHtml(child, options, false))
              .join('')
          : block.paragraphs
              .map((p) => {
                const text = inlineTokensToWysiwygHtml(p, options);
                return `<p>${text || '<br>'}</p>`;
              })
              .join('');
      return `<blockquote${lineAttrs}>${inner || '<p><br></p>'}</blockquote>`;
    }
    case 'callout': {
      const cfg = CALLOUT_VISUAL_CLASSES[block.variant] || CALLOUT_VISUAL_CLASSES.note;
      const paras = (block.paragraphs.length > 0 ? block.paragraphs : [[]])
        .map((p) => {
          const inner = inlineTokensToWysiwygHtml(p, options);
          return `<p class="!my-0">${inner || '<br>'}</p>`;
        })
        .join('');
      const syntaxAttr =
        block.syntax === 'container'
          ? ` data-md-callout-syntax="container" data-md-callout-kind="${escapeHtml(block.containerKind || block.variant)}"`
          : '';
      return (
        `<div class="ml-callout my-4 rounded-xl border px-4 py-3 ${cfg.borderBg}" data-md-callout="${escapeHtml(block.variant)}" data-md-callout-title="${escapeHtml(block.title)}"${syntaxAttr}${lineAttrs}>` +
        `<div class="wysiwyg-callout-header flex items-center gap-1.5 text-xs font-semibold mb-1.5 ${cfg.titleCls} select-none" contenteditable="false">` +
        `<span>${escapeHtml(block.title)}</span>` +
        `</div>` +
        `<div class="wysiwyg-callout-body space-y-1.5 text-[14px] text-ink">${paras}</div>` +
        `</div>`
      );
    }
    case 'list': {
      const tree = buildListTree(block.items);
      const listHtml = renderListGroupsToWysiwygHtml(tree, false, options);
      return includeLineAttrs
        ? `<div class="wysiwyg-list-wrap"${lineAttrs}>${listHtml}</div>`
        : listHtml;
    }
    case 'code': {
      const langAttr = block.language
        ? ` data-lang="${escapeHtml(block.language)}"`
        : '';
      return `<pre${langAttr}${lineAttrs}><code>${escapeHtml(block.code)}</code></pre>`;
    }
    case 'table': {
      const ths = block.headers
        .map((h) => `<th>${inlineTokensToWysiwygHtml(h, options)}</th>`)
        .join('');
      const trs = block.rows
        .map(
          (row) =>
            `<tr>${row
              .map((cell) => `<td>${inlineTokensToWysiwygHtml(cell, options)}</td>`)
              .join('')}</tr>`
        )
        .join('');
      return `<table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>`;
    }
    case 'hr':
      return `<hr contenteditable="false"${lineAttrs} />`;
    default:
      return '';
  }
}

/**
 * Converts an array of contiguous prose `ParsedBlock`s into safe WYSIWYG HTML
 * suitable for a `contentEditable` container inside `.md-prose`.
 */
export function proseBlocksToWysiwygHtml(
  blocks: ParsedBlock[],
  options?: WysiwygHtmlOptions
): string {
  if (blocks.length === 0) {
    return '<p><br></p>';
  }

  return blocks
    .map((block) => renderBlockToWysiwygHtml(block, options, true))
    .join('');
}

/* ============================================================================
 * Pure Safe HTML -> Markdown Serializer (Zero DOM dependency, Node-testable)
 * ========================================================================== */

interface HtmlNode {
  type: 'element' | 'text';
  tag?: string;
  attrs?: Record<string, string>;
  text?: string;
  children?: HtmlNode[];
}

const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

const IGNORED_TAGS = new Set([
  'script',
  'style',
  'meta',
  'link',
  'title',
  'head',
  'noscript',
  'svg',
  'colgroup',
  'col',
]);

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  '#39': "'",
  nbsp: ' ',
  ensp: ' ',
  emsp: ' ',
  thinsp: ' ',
  middot: '·',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  copy: '©',
  reg: '®',
  trade: '™',
  times: '×',
  divide: '÷',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
};

function decodeHtmlEntities(input: string): string {
  return input.replace(
    /&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g,
    (full, body: string) => {
      if (body.startsWith('#x') || body.startsWith('#X')) {
        const cp = Number.parseInt(body.slice(2), 16);
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff
          ? String.fromCodePoint(cp)
          : full;
      }
      if (body.startsWith('#')) {
        const cp = Number.parseInt(body.slice(1), 10);
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff
          ? String.fromCodePoint(cp)
          : full;
      }
      const lower = body.toLowerCase();
      return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, lower)
        ? NAMED_ENTITIES[lower]
        : full;
    }
  );
}

function stripZeroWidth(input: string): string {
  return input.replace(/[\u200B\u200C\u200D\u2060\uFEFF]/g, '');
}

function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe =
    /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = attrRe.exec(raw)) !== null) {
    const name = m[1].toLowerCase();
    const val = m[2] ?? m[3] ?? m[4] ?? '';
    attrs[name] = decodeHtmlEntities(val);
  }
  return attrs;
}

function parseHtmlTree(html: string): HtmlNode {
  const cleaned = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!DOCTYPE[^>]*>/gi, '');

  const root: HtmlNode = {
    type: 'element',
    tag: 'root',
    attrs: {},
    children: [],
  };
  const stack: HtmlNode[] = [root];
  const tokenRe = /<\/?([a-zA-Z][a-zA-Z0-9:-]*)([^>]*?)(\/?)>/g;

  let cursor = 0;
  let match: RegExpExecArray | null;
  let skipUntilTag: string | null = null;

  while ((match = tokenRe.exec(cleaned)) !== null) {
    if (match.index > cursor && !skipUntilTag) {
      const rawText = cleaned.slice(cursor, match.index);
      const decoded = stripZeroWidth(decodeHtmlEntities(rawText));
      if (decoded.length > 0) {
        stack[stack.length - 1].children!.push({ type: 'text', text: decoded });
      }
    }
    cursor = tokenRe.lastIndex;

    const full = match[0];
    const isClosing = full.startsWith('</');
    const tag = match[1].toLowerCase();
    const rawAttrs = match[2] || '';
    const isSelfClosing = match[3] === '/' || VOID_TAGS.has(tag);

    if (skipUntilTag) {
      if (isClosing && tag === skipUntilTag) {
        skipUntilTag = null;
      }
      continue;
    }

    if (!isClosing) {
      if (IGNORED_TAGS.has(tag)) {
        if (!isSelfClosing) {
          skipUntilTag = tag;
        }
        continue;
      }
      const el: HtmlNode = {
        type: 'element',
        tag,
        attrs: parseAttributes(rawAttrs),
        children: [],
      };
      stack[stack.length - 1].children!.push(el);
      if (!isSelfClosing) {
        stack.push(el);
      }
    } else {
      for (let i = stack.length - 1; i >= 1; i -= 1) {
        if (stack[i].tag === tag) {
          stack.length = i;
          break;
        }
      }
    }
  }

  if (cursor < cleaned.length && !skipUntilTag) {
    const decoded = stripZeroWidth(decodeHtmlEntities(cleaned.slice(cursor)));
    if (decoded.length > 0) {
      stack[stack.length - 1].children!.push({ type: 'text', text: decoded });
    }
  }

  return root;
}

function getClasses(node: HtmlNode): string[] {
  const cls = node.attrs?.class || '';
  return cls ? cls.toLowerCase().split(/\s+/).filter(Boolean) : [];
}

function hasClass(node: HtmlNode, cls: string): boolean {
  return getClasses(node).includes(cls.toLowerCase());
}

function getStyleProp(node: HtmlNode, prop: string): string {
  const style = node.attrs?.style || '';
  if (!style) return '';
  const re = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'i');
  const m = style.match(re);
  return m ? m[1].trim().toLowerCase() : '';
}

function extractPlainText(node: HtmlNode, preserveNewlines = false): string {
  if (node.type === 'text') return node.text || '';
  if (node.tag === 'br') return '\n';
  return (node.children || [])
    .map((ch) => extractPlainText(ch, preserveNewlines))
    .join('');
}

function isSafeHref(url: string): boolean {
  const trimmed = url.trim().toLowerCase();
  if (!trimmed) return false;
  if (
    trimmed.startsWith('javascript:') ||
    trimmed.startsWith('vbscript:') ||
    trimmed.startsWith('data:text/html')
  ) {
    return false;
  }
  return true;
}

function wrapInlineMarker(text: string, marker: string): string {
  if (!text.trim()) return text;
  const leading = text.match(/^\s*/)?.[0] || '';
  const trailing = text.match(/\s*$/)?.[0] || '';
  const core = text.trim();
  if (!core) return text;
  return `${leading}${marker}${core}${marker}${trailing}`;
}

function serializeInlineNodes(nodes: HtmlNode[] | undefined): string {
  if (!nodes || nodes.length === 0) return '';
  // Trim trailing placeholder <br> that browsers append inside contentEditable blocks
  let end = nodes.length;
  while (end > 0) {
    const last = nodes[end - 1];
    if (last.type === 'element' && last.tag === 'br') {
      end -= 1;
      continue;
    }
    break;
  }
  return nodes
    .slice(0, end)
    .map((n) => serializeInlineNode(n))
    .join('');
}

function serializeInlineNode(node: HtmlNode): string {
  if (node.type === 'text') {
    return (node.text || '').replace(/\r?\n/g, ' ');
  }

  const tag = node.tag || '';
  const attrs = node.attrs || {};

  if (tag === 'br') return '\n';
  if (tag === 'input') return '';

  // Skip decorative callout header when serializing inline
  if (hasClass(node, 'wysiwyg-callout-header')) {
    return '';
  }

  // Inline math token
  if (Object.prototype.hasOwnProperty.call(attrs, 'data-md-math')) {
    const formula = (attrs['data-md-math'] || '').trim();
    return formula ? `$${formula}$` : '';
  }

  // Footnote reference token
  if (Object.prototype.hasOwnProperty.call(attrs, 'data-md-fnref')) {
    const fnId = (attrs['data-md-fnref'] || '').trim();
    return fnId ? `[^${fnId}]` : '';
  }

  // Embedded inline comment anchor
  if (Object.prototype.hasOwnProperty.call(attrs, 'data-md-comment-id')) {
    const cid = (attrs['data-md-comment-id'] || '').trim();
    const inner = serializeInlineNodes(node.children);
    if (!inner) return '';
    return cid ? `<!--ml-c:${cid}-->${inner}<!--/ml-c:${cid}-->` : inner;
  }

  // Fallback image span or actual <img>
  if (
    tag === 'img' ||
    Object.prototype.hasOwnProperty.call(attrs, 'data-md-image-src')
  ) {
    const src = (
      attrs['data-md-image-src'] ||
      attrs.src ||
      attrs['data-src'] ||
      ''
    ).trim();
    if (!src || !isSafeHref(src)) return '';
    const alt = (attrs['data-md-image-alt'] ?? attrs.alt ?? '')
      .replace(/[\r\n]+/g, ' ')
      .trim();
    const safeSrc = /\s/.test(src) ? `<${src}>` : src;
    return `![${alt}](${safeSrc})`;
  }

  // Inline code
  if (tag === 'code') {
    const rawCode = extractPlainText(node, false).replace(/\r?\n/g, ' ');
    if (!rawCode) return '';
    const fence = rawCode.includes('`') ? '``' : '`';
    const pad =
      rawCode.startsWith('`') || rawCode.endsWith('`') ? ' ' : '';
    return `${fence}${pad}${rawCode}${pad}${fence}`;
  }

  // WikiLink or standard Anchor link
  if (tag === 'a') {
    const inner = serializeInlineNodes(node.children).trim();
    if (Object.prototype.hasOwnProperty.call(attrs, 'data-md-wikilink')) {
      const target = (attrs['data-md-wikilink'] || '').trim();
      if (!target) return inner;
      if (!inner || inner === target) {
        return `[[${target}]]`;
      }
      return `[[${target}|${inner}]]`;
    }
    const href = (attrs['data-md-href'] || attrs.href || '').trim();
    if (!href || !isSafeHref(href)) return inner;
    const label = inner || href;
    const safeHref = /\s/.test(href) ? `<${href}>` : href;
    return `[${label}](${safeHref})`;
  }

  let content = serializeInlineNodes(node.children);
  if (!content) return '';

  const fontWeight = getStyleProp(node, 'font-weight');
  const fontStyle = getStyleProp(node, 'font-style');
  const textDeco = getStyleProp(node, 'text-decoration');
  const bgColor = getStyleProp(node, 'background-color');

  const isBold =
    tag === 'strong' ||
    tag === 'b' ||
    fontWeight === 'bold' ||
    fontWeight === 'bolder' ||
    (Number(fontWeight) >= 600 && Number.isFinite(Number(fontWeight)));

  const isItalic =
    tag === 'em' || tag === 'i' || fontStyle === 'italic';

  const isStrike =
    tag === 'del' ||
    tag === 's' ||
    tag === 'strike' ||
    textDeco.includes('line-through');

  const isHighlight =
    tag === 'mark' ||
    (Boolean(bgColor) &&
      bgColor !== 'transparent' &&
      bgColor !== 'rgba(0, 0, 0, 0)' &&
      bgColor !== 'inherit' &&
      bgColor !== 'initial');

  if (isHighlight) content = wrapInlineMarker(content, '==');
  if (isStrike) content = wrapInlineMarker(content, '~~');
  if (isItalic) content = wrapInlineMarker(content, '*');
  if (isBold) content = wrapInlineMarker(content, '**');

  return content;
}

/**
 * Serializes a `contentEditable` table cell's `innerHTML` back into a decoded GFM cell editor string
 * (`\n` for line breaks, rich inline Markdown preserved).
 */
export function wysiwygCellHtmlToMarkdown(cellHtml: string): string {
  const tree = parseHtmlTree(cellHtml);
  const children = tree.children || [];
  if (children.length === 0) return '';

  const hasBlockWrappers = children.some(
    (ch) =>
      ch.type === 'element' &&
      (ch.tag === 'div' || ch.tag === 'p')
  );

  if (!hasBlockWrappers) {
    return serializeInlineNodes(children)
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n[ \t]+/g, '\n')
      .trim();
  }

  const lines: string[] = [];
  let inlineBuf: HtmlNode[] = [];
  const flushInline = () => {
    if (inlineBuf.length === 0) return;
    const text = serializeInlineNodes(inlineBuf).trim();
    if (text) lines.push(text);
    inlineBuf = [];
  };

  for (const ch of children) {
    if (ch.type === 'element' && (ch.tag === 'div' || ch.tag === 'p')) {
      flushInline();
      const lineText = serializeInlineNodes(ch.children).trim();
      lines.push(lineText);
    } else {
      inlineBuf.push(ch);
    }
  }
  flushInline();

  // Trim trailing empty lines produced by browser trailing <div><br></div>
  while (lines.length > 1 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines.join('\n').trim();
}

function detectTaskChecked(liNode: HtmlNode): boolean | null {
  const attrs = liNode.attrs || {};
  if (attrs['data-task-item'] === '1') {
    if (attrs['data-task-checked'] === 'true') return true;
    // Also check child <input type="checkbox"> state attribute if present
    for (const ch of liNode.children || []) {
      if (
        ch.type === 'element' &&
        ch.tag === 'input' &&
        (ch.attrs?.type || '').toLowerCase() === 'checkbox'
      ) {
        if (Object.prototype.hasOwnProperty.call(ch.attrs || {}, 'checked')) {
          return true;
        }
      }
    }
    return attrs['data-task-checked'] === 'true';
  }

  for (const ch of liNode.children || []) {
    if (
      ch.type === 'element' &&
      ch.tag === 'input' &&
      (ch.attrs?.type || '').toLowerCase() === 'checkbox'
    ) {
      return (
        Object.prototype.hasOwnProperty.call(ch.attrs || {}, 'checked') ||
        ch.attrs?.['aria-checked'] === 'true'
      );
    }
  }
  return null;
}

function serializeListNode(listNode: HtmlNode, depth: number): string {
  const ordered = listNode.tag === 'ol';
  const startNum = Math.max(
    1,
    Number.parseInt(listNode.attrs?.start || '1', 10) || 1
  );
  const indent = '  '.repeat(depth);
  const lines: string[] = [];
  let idx = startNum;

  for (const ch of listNode.children || []) {
    if (ch.type !== 'element') continue;
    if (ch.tag === 'ul' || ch.tag === 'ol') {
      const sub = serializeListNode(ch, depth + 1).trimEnd();
      if (sub) lines.push(sub);
      continue;
    }
    if (ch.tag !== 'li') continue;

    const taskChecked = detectTaskChecked(ch);
    const prefix =
      taskChecked !== null
        ? `${indent}- [${taskChecked ? 'x' : ' '}] `
        : ordered
          ? `${indent}${idx}. `
          : `${indent}- `;
    idx += 1;

    const inlineParts: string[] = [];
    const nestedLists: string[] = [];

    const collectLiChildren = (nodes: HtmlNode[] | undefined) => {
      for (const liChild of nodes || []) {
        if (
          liChild.type === 'element' &&
          (liChild.tag === 'ul' || liChild.tag === 'ol')
        ) {
          const sub = serializeListNode(liChild, depth + 1).trimEnd();
          if (sub) nestedLists.push(sub);
        } else if (
          liChild.type === 'element' &&
          hasClass(liChild, 'wysiwyg-task-body')
        ) {
          collectLiChildren(liChild.children);
        } else if (
          liChild.type === 'element' &&
          (liChild.tag === 'p' || liChild.tag === 'div')
        ) {
          const text = serializeInlineNodes(liChild.children).trim();
          if (text) inlineParts.push(text);
        } else {
          inlineParts.push(serializeInlineNode(liChild));
        }
      }
    };

    collectLiChildren(ch.children);
    const body = inlineParts
      .join('')
      .replace(/\r?\n+/g, ' ')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();

    // Preserve even an empty list item while the user is actively typing a new list row
    lines.push(`${prefix}${body}`.trimEnd());
    for (const sub of nestedLists) {
      lines.push(sub);
    }
  }

  return lines.length > 0 ? `${lines.join('\n')}\n\n` : '';
}

function collectTableRows(node: HtmlNode, rows: HtmlNode[][]): void {
  for (const ch of node.children || []) {
    if (ch.type !== 'element') continue;
    if (ch.tag === 'tr') {
      const cells = (ch.children || []).filter(
        (c) => c.type === 'element' && (c.tag === 'td' || c.tag === 'th')
      );
      if (cells.length > 0) rows.push(cells);
    } else if (
      ch.tag === 'thead' ||
      ch.tag === 'tbody' ||
      ch.tag === 'tfoot'
    ) {
      collectTableRows(ch, rows);
    }
  }
}

function serializeHtmlTable(tableNode: HtmlNode): string {
  const rows: HtmlNode[][] = [];
  collectTableRows(tableNode, rows);
  if (rows.length === 0) return '';
  const colCount = Math.max(...rows.map((r) => r.length));
  if (colCount === 0) return '';

  const fmtCell = (cell: HtmlNode | undefined): string => {
    if (!cell) return '';
    return serializeInlineNodes(cell.children)
      .replace(/\r?\n+/g, '<br>')
      .replace(/\|/g, '\\|')
      .trim();
  };

  const headers = Array.from({ length: colCount }, (_, i) =>
    fmtCell(rows[0][i])
  );
  const seps = Array.from({ length: colCount }, () => '---');
  const lines = [
    `| ${headers.join(' | ')} |`,
    `| ${seps.join(' | ')} |`,
  ];
  for (let r = 1; r < rows.length; r += 1) {
    const rowCells = Array.from({ length: colCount }, (_, i) =>
      fmtCell(rows[r][i])
    );
    lines.push(`| ${rowCells.join(' | ')} |`);
  }
  return `${lines.join('\n')}\n\n`;
}

function isStructuralBlockElement(node: HtmlNode): boolean {
  if (node.type !== 'element') return false;
  const tag = node.tag || '';
  if (
    tag === 'p' ||
    tag === 'div' ||
    tag === 'ul' ||
    tag === 'ol' ||
    tag === 'blockquote' ||
    tag === 'pre' ||
    tag === 'table' ||
    tag === 'hr' ||
    tag === 'section' ||
    tag === 'article' ||
    /^h[1-6]$/.test(tag)
  ) {
    return true;
  }
  return false;
}

function serializeBlockNode(node: HtmlNode, listDepth = 0): string {
  if (node.type === 'text') {
    const text = (node.text || '').replace(/[ \t]+/g, ' ').trim();
    return text ? `${text}\n\n` : '';
  }

  const tag = node.tag || '';
  const attrs = node.attrs || {};

  if (tag === 'hr') return '---\n\n';
  if (tag === 'br') return '';

  // GFM Callout or ::: container card: <div data-md-callout="note" data-md-callout-title="...">
  if (Object.prototype.hasOwnProperty.call(attrs, 'data-md-callout')) {
    const rawVariant = (attrs['data-md-callout'] || 'note').toLowerCase();
    const variant = (
      ['note', 'tip', 'important', 'warning', 'caution'].includes(rawVariant)
        ? rawVariant
        : 'note'
    ) as CalloutVariant;
    const defaultTitle = CALLOUT_VISUAL_CLASSES[variant].defaultTitle;
    const title = (attrs['data-md-callout-title'] || '').trim();
    const calloutSyntax = (attrs['data-md-callout-syntax'] || '').toLowerCase();
    const calloutKind = (attrs['data-md-callout-kind'] || variant).toLowerCase();

    const bodyNode = (node.children || []).find(
      (c) => c.type === 'element' && hasClass(c, 'wysiwyg-callout-body')
    );
    const bodyMd = serializeBlockChildren(
      bodyNode ? bodyNode.children : node.children,
      listDepth
    ).trim();

    if (calloutSyntax === 'container') {
      const containerDefaultTitles: Record<string, string> = {
        info: '信息',
        note: '注释',
        tip: '提示',
        success: '提示',
        important: '重要',
        warning: '注意',
        warn: '注意',
        danger: '警告',
        caution: '警告',
        error: '警告',
      };
      const expectedDefault = containerDefaultTitles[calloutKind] || defaultTitle;
      const customSuffix = title && title !== expectedDefault ? ` ${title}` : '';
      const compactBody = bodyMd.replace(/\n{2,}/g, '\n');
      const lines = [`::: ${calloutKind}${customSuffix}`];
      if (compactBody) {
        lines.push(compactBody);
      }
      lines.push(':::');
      return `${lines.join('\n')}\n\n`;
    }

    const headerSuffix =
      title && title !== defaultTitle ? ` ${title}` : '';
    const lines = [`> [!${variant.toUpperCase()}]${headerSuffix}`];
    if (bodyMd) {
      for (const line of bodyMd.split('\n')) {
        lines.push(line.trim() ? `> ${line}` : '>');
      }
    } else {
      lines.push('>');
    }
    return `${lines.join('\n')}\n\n`;
  }

  // Heading h1..h6
  if (/^h[1-6]$/.test(tag)) {
    const level = Number(tag[1]);
    const title = serializeInlineNodes(node.children)
      .replace(/\r?\n+/g, ' ')
      .trim();
    return title ? `${'#'.repeat(level)} ${title}\n\n` : '';
  }

  // Preformatted code block
  if (tag === 'pre') {
    const codeChild = (node.children || []).find(
      (c) => c.type === 'element' && c.tag === 'code'
    );
    const lang = (
      attrs['data-lang'] ||
      codeChild?.attrs?.['data-lang'] ||
      ''
    ).trim();
    const codeText = extractPlainText(codeChild || node, true)
      .replace(/\r\n/g, '\n')
      .replace(/\n$/, '');
    const fence = codeText.includes('```') ? '~~~~' : '```';
    return `${fence}${lang}\n${codeText}\n${fence}\n\n`;
  }

  // HTML Table
  if (tag === 'table') {
    return serializeHtmlTable(node);
  }

  // Unordered / Ordered / Task List
  if (tag === 'ul' || tag === 'ol') {
    return serializeListNode(node, listDepth);
  }

  // Blockquote
  if (tag === 'blockquote') {
    const inner = serializeBlockChildren(node.children, listDepth).trim();
    if (!inner) return '';
    const quoted = inner
      .split('\n')
      .map((line) => (line.trim() ? `> ${line}` : '>'))
      .join('\n');
    return `${quoted}\n\n`;
  }

  // Paragraph
  if (tag === 'p') {
    const inline = serializeInlineNodes(node.children)
      .replace(/[ \t]+\n/g, '\n')
      .trim();
    return inline ? `${inline}\n\n` : '';
  }

  // Container / browser-inserted <div> line block
  if (
    tag === 'root' ||
    tag === 'div' ||
    tag === 'section' ||
    tag === 'article'
  ) {
    if (hasClass(node, 'wysiwyg-callout-header')) {
      return '';
    }
    const hasBlock = (node.children || []).some((ch) =>
      isStructuralBlockElement(ch)
    );
    if (hasBlock) {
      return serializeBlockChildren(node.children, listDepth);
    }
    const inline = serializeInlineNodes(node.children)
      .replace(/[ \t]+\n/g, '\n')
      .trim();
    return inline ? `${inline}\n\n` : '';
  }

  const fallback = serializeInlineNode(node).trim();
  return fallback ? `${fallback}\n\n` : '';
}

function serializeBlockChildren(
  nodes: HtmlNode[] | undefined,
  listDepth = 0
): string {
  if (!nodes || nodes.length === 0) return '';
  let out = '';
  let inlineBuf: HtmlNode[] = [];

  const flushInline = () => {
    if (inlineBuf.length === 0) return;
    const text = serializeInlineNodes(inlineBuf)
      .replace(/[ \t]+\n/g, '\n')
      .trim();
    if (text) {
      out += `${text}\n\n`;
    }
    inlineBuf = [];
  };

  for (const ch of nodes) {
    if (isStructuralBlockElement(ch)) {
      flushInline();
      out += serializeBlockNode(ch, listDepth);
    } else {
      inlineBuf.push(ch);
    }
  }
  flushInline();
  return out;
}

/**
 * Converts a WYSIWYG `contentEditable` prose container's `innerHTML` back into canonical Markdown.
 */
export function wysiwygHtmlToMarkdown(html: string): string {
  const tree = parseHtmlTree(html);
  const raw = serializeBlockNode(tree, 0);
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

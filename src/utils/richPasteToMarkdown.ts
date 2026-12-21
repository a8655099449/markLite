/**
 * Pure, zero-dependency Rich HTML -> Markdown converter optimized for
 * Feishu Docs (飞书文档 / Lark), DingTalk Docs (钉钉文档 / Lake), Notion,
 * and standard web/office rich clipboard HTML.
 *
 * Uses a self-contained safe HTML tree parser (no innerHTML / DOM mutation / XSS risk),
 * so behavior is 100% deterministic across browsers, Tauri WebView, and Node unit tests.
 */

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
  laquo: '«',
  raquo: '»',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
};

function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (full, body: string) => {
    if (body.startsWith('#x') || body.startsWith('#X')) {
      const cp = Number.parseInt(body.slice(2), 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : full;
    }
    if (body.startsWith('#')) {
      const cp = Number.parseInt(body.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : full;
    }
    const lower = body.toLowerCase();
    return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, lower)
      ? NAMED_ENTITIES[lower]
      : full;
  });
}

function stripZeroWidth(input: string): string {
  return input.replace(/[\u200B\u200C\u200D\u2060\uFEFF]/g, '');
}

function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = attrRe.exec(raw)) !== null) {
    const name = m[1].toLowerCase();
    const val = m[2] ?? m[3] ?? m[4] ?? '';
    attrs[name] = decodeHtmlEntities(val);
  }
  return attrs;
}

function parseHtmlFragment(html: string): HtmlNode {
  // Remove HTML comments and doctype
  const cleaned = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!DOCTYPE[^>]*>/gi, '');

  const root: HtmlNode = { type: 'element', tag: 'root', attrs: {}, children: [] };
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

function hasClassLike(node: HtmlNode, pattern: RegExp): boolean {
  return getClasses(node).some((c) => pattern.test(c));
}

function getStyleProp(node: HtmlNode, prop: string): string {
  const style = node.attrs?.style || '';
  if (!style) return '';
  const re = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'i');
  const m = style.match(re);
  return m ? m[1].trim().toLowerCase() : '';
}

function isCodeLineWrapper(node: HtmlNode): boolean {
  return (
    node.type === 'element' &&
    (node.tag === 'div' ||
      node.tag === 'p' ||
      hasClassLike(node, /^(ace-line|cm-line|code-line)$/))
  );
}

function extractRawText(node: HtmlNode, preserveNewlines = false): string {
  if (node.type === 'text') return node.text || '';
  if (node.tag === 'br') return '\n';
  const children = node.children || [];
  if (preserveNewlines && children.some((ch) => isCodeLineWrapper(ch))) {
    const lines: string[] = [];
    for (const ch of children) {
      if (isCodeLineWrapper(ch)) {
        lines.push(extractRawText(ch, true).replace(/^\n+|\n+$/g, ''));
      } else if (ch.type === 'text') {
        // Ignore pure formatting indentation between line-wrapper <div> elements
        if ((ch.text || '').trim().length > 0) {
          lines.push((ch.text || '').trim());
        }
      } else {
        const inner = extractRawText(ch, true);
        if (inner.trim().length > 0) lines.push(inner);
      }
    }
    return lines.join('\n');
  }
  return children.map((ch) => extractRawText(ch, preserveNewlines)).join('');
}

function detectHeadingLevel(node: HtmlNode): number | null {
  const tag = node.tag || '';
  if (/^h[1-6]$/.test(tag)) return Number(tag[1]);

  const attrs = node.attrs || {};
  const dataType = (attrs['data-type'] || '').toLowerCase();
  const dataLevel = Number(attrs['data-level'] || attrs['aria-level'] || '');
  if (dataType === 'heading' && dataLevel >= 1 && dataLevel <= 6) {
    return dataLevel;
  }

  for (const cls of getClasses(node)) {
    const m = cls.match(
      /^(?:docx-heading([1-6])-block|heading-h([1-6])|ne-h([1-6])|lake-h([1-6])|lark-heading-([1-6]))$/
    );
    if (m) {
      const lvl = Number(m[1] || m[2] || m[3] || m[4] || m[5]);
      if (lvl >= 1 && lvl <= 6) return lvl;
    }
    if (cls === 'lake-title' || cls === 'doc-title' || cls === 'docx-title-block') {
      return 1;
    }
  }
  return null;
}

function detectCodeBlockLanguage(node: HtmlNode): string {
  const attrs = node.attrs || {};
  const direct =
    attrs['data-language'] ||
    attrs['data-lang'] ||
    attrs['data-code-lang'] ||
    attrs['lang'];
  if (direct && /^[a-zA-Z0-9+#._-]{1,24}$/.test(direct.trim())) {
    const norm = direct.trim().toLowerCase();
    if (norm !== 'plain' && norm !== 'plaintext' && norm !== 'text') return norm;
  }

  const checkClasses = (n: HtmlNode): string => {
    for (const cls of getClasses(n)) {
      const m = cls.match(/^(?:language|lang)-([a-z0-9+#._-]{1,24})$/);
      if (m && m[1] !== 'plain' && m[1] !== 'plaintext') return m[1];
    }
    return '';
  };

  const selfLang = checkClasses(node);
  if (selfLang) return selfLang;

  for (const ch of node.children || []) {
    if (ch.type === 'element') {
      const fromChild =
        ch.attrs?.['data-language'] ||
        ch.attrs?.['data-lang'] ||
        checkClasses(ch);
      if (fromChild && fromChild !== 'plain' && fromChild !== 'plaintext') {
        return fromChild.toLowerCase();
      }
    }
  }
  return '';
}

function isCodeBlockNode(node: HtmlNode): boolean {
  if (node.tag === 'pre') return true;
  if (node.attrs?.['data-type'] === 'code' || node.attrs?.['data-card-name'] === 'codeblock') {
    return true;
  }
  return hasClassLike(
    node,
    /^(docx-code-block|code-block|ne-codeblock|lake-codeblock|lark-code-block)$/
  );
}

function isCalloutOrQuoteNode(node: HtmlNode): boolean {
  if (node.tag === 'blockquote') return true;
  const dt = (node.attrs?.['data-type'] || '').toLowerCase();
  if (dt === 'quote' || dt === 'callout') return true;
  return hasClassLike(
    node,
    /^(docx-callout-block|callout-block|docx-quote-block|ne-quote|lake-alert|lake-quote)$/
  );
}

function detectTodoState(node: HtmlNode): boolean | null {
  const attrs = node.attrs || {};
  const dataChecked = attrs['data-checked'] ?? attrs['aria-checked'];
  if (dataChecked === 'true' || dataChecked === '1') return true;
  if (dataChecked === 'false' || dataChecked === '0') return false;

  const isTodoClass = hasClassLike(
    node,
    /^(docx-todo-block|ne-todolist|ne-todolist-item|task-list-item|todo-block)$/
  );
  if (isTodoClass || attrs['data-type'] === 'todo') {
    if (hasClassLike(node, /(checked|done|completed)/)) return true;
    // Look inside direct/descendant checkbox markers
    const stack = [...(node.children || [])];
    while (stack.length > 0) {
      const cur = stack.shift()!;
      if (cur.type !== 'element') continue;
      if (cur.tag === 'input' && (cur.attrs?.type || '').toLowerCase() === 'checkbox') {
        return Object.prototype.hasOwnProperty.call(cur.attrs || {}, 'checked') ||
          cur.attrs?.['aria-checked'] === 'true';
      }
      if (cur.attrs?.['data-checked'] === 'true' || hasClassLike(cur, /(checkbox-checked|is-checked|ne-todolist-checked)/)) {
        return true;
      }
      if (cur.children) stack.push(...cur.children);
    }
    return false;
  }

  // Standard <li><input type="checkbox" ...>
  if (node.tag === 'li') {
    for (const ch of node.children || []) {
      if (ch.type === 'element' && ch.tag === 'input' && (ch.attrs?.type || '').toLowerCase() === 'checkbox') {
        return Object.prototype.hasOwnProperty.call(ch.attrs || {}, 'checked') ||
          ch.attrs?.['aria-checked'] === 'true';
      }
    }
  }
  return null;
}

function isSafeLinkUrl(url: string): boolean {
  const trimmed = url.trim().toLowerCase();
  if (!trimmed) return false;
  if (trimmed.startsWith('javascript:') || trimmed.startsWith('vbscript:') || trimmed.startsWith('data:text/html')) {
    return false;
  }
  return true;
}

function wrapInline(text: string, marker: string): string {
  if (!text.trim()) return text;
  const leading = text.match(/^\s*/)?.[0] || '';
  const trailing = text.match(/\s*$/)?.[0] || '';
  const core = text.trim();
  if (!core) return text;
  return `${leading}${marker}${core}${marker}${trailing}`;
}

function renderInlineChildren(nodes: HtmlNode[] | undefined): string {
  if (!nodes || nodes.length === 0) return '';
  return nodes.map((n) => renderInline(n)).join('');
}

function renderInline(node: HtmlNode): string {
  if (node.type === 'text') {
    return (node.text || '').replace(/\r?\n+/g, ' ');
  }

  const tag = node.tag || '';
  if (tag === 'br') return '\n';
  if (tag === 'input') return '';

  if (tag === 'img') {
    const src = (
      node.attrs?.src ||
      node.attrs?.['data-src'] ||
      node.attrs?.['data-original-src'] ||
      ''
    ).trim();
    if (!src || !isSafeLinkUrl(src)) return '';
    const alt = (node.attrs?.alt || node.attrs?.title || '').replace(/[\r\n]+/g, ' ').trim();
    const safeSrc = /\s/.test(src) ? `<${src}>` : src;
    return `![${alt}](${safeSrc})`;
  }

  if (tag === 'code' || hasClassLike(node, /^(ne-code|inline-code|docx-inline-code)$/)) {
    const code = extractRawText(node, false).replace(/\r?\n/g, ' ');
    if (!code) return '';
    const fence = code.includes('`') ? '``' : '`';
    const pad = code.startsWith('`') || code.endsWith('`') ? ' ' : '';
    return `${fence}${pad}${code}${pad}${fence}`;
  }

  if (tag === 'a') {
    const href = (node.attrs?.href || '').trim();
    const inner = renderInlineChildren(node.children).trim();
    if (!href || !isSafeLinkUrl(href)) return inner;
    const label = inner || href;
    if (label === href && /^https?:\/\//i.test(href)) {
      return `[${label}](${href})`;
    }
    const safeHref = /\s/.test(href) ? `<${href}>` : href;
    return `[${label}](${safeHref})`;
  }

  let content = renderInlineChildren(node.children);
  if (!content) return '';

  const fontWeight = getStyleProp(node, 'font-weight');
  const fontStyle = getStyleProp(node, 'font-style');
  const textDeco = getStyleProp(node, 'text-decoration');

  const isBold =
    tag === 'strong' ||
    tag === 'b' ||
    hasClassLike(node, /^(ne-strong|docx-bold)$/) ||
    fontWeight === 'bold' ||
    fontWeight === 'bolder' ||
    (Number(fontWeight) >= 600 && Number.isFinite(Number(fontWeight)));

  const isItalic =
    tag === 'em' ||
    tag === 'i' ||
    hasClassLike(node, /^(ne-em|docx-italic)$/) ||
    fontStyle === 'italic';

  const isStrike =
    tag === 'del' ||
    tag === 's' ||
    tag === 'strike' ||
    hasClassLike(node, /^(ne-del|docx-strikethrough)$/) ||
    textDeco.includes('line-through');

  if (isStrike) content = wrapInline(content, '~~');
  if (isItalic) content = wrapInline(content, '*');
  if (isBold) content = wrapInline(content, '**');

  return content;
}

function collectTableRows(node: HtmlNode, rows: HtmlNode[][]): void {
  for (const ch of node.children || []) {
    if (ch.type !== 'element') continue;
    if (ch.tag === 'tr') {
      const cells = (ch.children || []).filter(
        (c) => c.type === 'element' && (c.tag === 'td' || c.tag === 'th')
      );
      if (cells.length > 0) rows.push(cells);
    } else if (ch.tag === 'thead' || ch.tag === 'tbody' || ch.tag === 'tfoot') {
      collectTableRows(ch, rows);
    }
  }
}

function renderTable(node: HtmlNode): string {
  const rows: HtmlNode[][] = [];
  collectTableRows(node, rows);
  if (rows.length === 0) return '';

  const colCount = Math.max(...rows.map((r) => r.length));
  if (colCount === 0) return '';

  const formatCell = (cell: HtmlNode | undefined): string => {
    if (!cell) return '';
    // Render nested paragraphs/divs inside table cell separated by <br>
    const blocks = (cell.children || [])
      .map((ch) => {
        if (ch.type === 'element' && (ch.tag === 'p' || ch.tag === 'div')) {
          return renderInlineChildren(ch.children).trim();
        }
        return renderInline(ch).trim();
      })
      .filter(Boolean);
    return blocks
      .join('<br>')
      .replace(/\r?\n+/g, '<br>')
      .replace(/\|/g, '\\|')
      .trim();
  };

  const headerCells = Array.from({ length: colCount }, (_, i) => formatCell(rows[0][i]));
  const sepCells = Array.from({ length: colCount }, () => '---');
  const lines = [
    `| ${headerCells.join(' | ')} |`,
    `| ${sepCells.join(' | ')} |`,
  ];

  for (let r = 1; r < rows.length; r += 1) {
    const bodyCells = Array.from({ length: colCount }, (_, i) => formatCell(rows[r][i]));
    lines.push(`| ${bodyCells.join(' | ')} |`);
  }

  return `${lines.join('\n')}\n\n`;
}

function renderList(node: HtmlNode, depth: number): string {
  const ordered = node.tag === 'ol';
  const startNum = Math.max(1, Number.parseInt(node.attrs?.start || '1', 10) || 1);
  const indent = '  '.repeat(depth);
  const lines: string[] = [];
  let idx = startNum;

  for (const ch of node.children || []) {
    if (ch.type !== 'element') continue;
    if (ch.tag === 'ul' || ch.tag === 'ol') {
      lines.push(renderList(ch, depth + 1).replace(/\n+$/, ''));
      continue;
    }
    if (ch.tag !== 'li') continue;

    const todoState = detectTodoState(ch);
    const prefix =
      todoState !== null
        ? `${indent}- [${todoState ? 'x' : ' '}] `
        : ordered
          ? `${indent}${idx}. `
          : `${indent}- `;
    idx += 1;

    const inlineParts: string[] = [];
    const nestedLists: string[] = [];
    for (const liChild of ch.children || []) {
      if (liChild.type === 'element' && (liChild.tag === 'ul' || liChild.tag === 'ol')) {
        nestedLists.push(renderList(liChild, depth + 1).replace(/\n+$/, ''));
      } else if (liChild.type === 'element' && (liChild.tag === 'p' || liChild.tag === 'div')) {
        const text = renderInlineChildren(liChild.children).trim();
        if (text) inlineParts.push(text);
      } else {
        inlineParts.push(renderInline(liChild));
      }
    }

    const body = inlineParts.join('').replace(/\s+/g, ' ').trim();
    if (body) {
      lines.push(`${prefix}${body}`);
    }
    for (const sub of nestedLists) {
      if (sub) lines.push(sub);
    }
  }

  return lines.length > 0 ? `${lines.join('\n')}\n\n` : '';
}

function renderBlock(node: HtmlNode, listDepth = 0): string {
  if (node.type === 'text') {
    const text = (node.text || '').replace(/[ \t]+/g, ' ');
    return text.trim() ? `${text.trim()}\n\n` : '';
  }

  const tag = node.tag || '';
  if (tag === 'hr') return '---\n\n';
  if (tag === 'br') return '\n';

  // Skip purely decorative Feishu/DingTalk code block language toolbars/copy buttons
  if (
    hasClassLike(
      node,
      /^(code-block-header|ne-codeblock-header|lark-code-header|docx-code-header|copy-btn)$/
    )
  ) {
    return '';
  }

  // Code block
  if (isCodeBlockNode(node)) {
    const lang = detectCodeBlockLanguage(node);
    // Filter out header/button child nodes before extracting code lines
    const codeChildren = (node.children || []).filter(
      (ch) =>
        !(
          ch.type === 'element' &&
          hasClassLike(
            ch,
            /^(code-block-header|ne-codeblock-header|lark-code-header|docx-code-header|copy-btn)$/
          )
        )
    );
    const virtualNode: HtmlNode = { ...node, children: codeChildren };
    const code = extractRawText(virtualNode, true)
      .replace(/\r\n/g, '\n')
      .replace(/^\n+|\n+$/g, '');
    const fence = code.includes('```') ? '~~~~' : '```';
    return `${fence}${lang}\n${code}\n${fence}\n\n`;
  }

  // Table
  if (tag === 'table' || hasClassLike(node, /^(ne-table|docx-table-block)$/)) {
    if (tag === 'table') return renderTable(node);
    const innerTable = (node.children || []).find(
      (c) => c.type === 'element' && c.tag === 'table'
    );
    if (innerTable) return renderTable(innerTable);
  }

  // Heading
  const headingLevel = detectHeadingLevel(node);
  if (headingLevel !== null) {
    const title = renderInlineChildren(node.children).replace(/\s+/g, ' ').trim();
    return title ? `${'#'.repeat(headingLevel)} ${title}\n\n` : '';
  }

  // Todo item block (Feishu / DingTalk standalone div todo)
  const todoState = detectTodoState(node);
  if (todoState !== null && tag !== 'li') {
    const text = renderInlineChildren(node.children).replace(/\s+/g, ' ').trim();
    return text ? `- [${todoState ? 'x' : ' '}] ${text}\n` : '';
  }

  // Feishu bullet/ordered standalone div blocks
  if (hasClassLike(node, /^(docx-bullet-block|ne-list-bullet)$/)) {
    const text = renderInlineChildren(node.children).replace(/\s+/g, ' ').trim();
    return text ? `- ${text}\n` : '';
  }
  if (hasClassLike(node, /^(docx-ordered-block|ne-list-ordered)$/)) {
    const text = renderInlineChildren(node.children).replace(/\s+/g, ' ').trim();
    return text ? `1. ${text}\n` : '';
  }

  // Standard HTML lists
  if (tag === 'ul' || tag === 'ol') {
    return renderList(node, listDepth);
  }

  // Callout / Blockquote
  if (isCalloutOrQuoteNode(node)) {
    const inner = renderBlockChildren(node.children, listDepth).trim();
    if (!inner) return '';
    const quoted = inner
      .split('\n')
      .map((line) => (line.trim() ? `> ${line}` : '>'))
      .join('\n');
    return `${quoted}\n\n`;
  }

  // Standalone image block
  if (tag === 'img') {
    const md = renderInline(node);
    return md ? `${md}\n\n` : '';
  }

  // Structural containers (div, section, article, body, main, root, figure)
  if (
    tag === 'root' ||
    tag === 'html' ||
    tag === 'body' ||
    tag === 'main' ||
    tag === 'article' ||
    tag === 'section' ||
    tag === 'figure' ||
    tag === 'div'
  ) {
    const hasBlockChild = (node.children || []).some(
      (ch) =>
        ch.type === 'element' &&
        (ch.tag === 'div' ||
          ch.tag === 'p' ||
          ch.tag === 'ul' ||
          ch.tag === 'ol' ||
          ch.tag === 'table' ||
          ch.tag === 'pre' ||
          ch.tag === 'blockquote' ||
          ch.tag === 'hr' ||
          ch.tag === 'section' ||
          detectHeadingLevel(ch) !== null ||
          isCodeBlockNode(ch) ||
          isCalloutOrQuoteNode(ch) ||
          detectTodoState(ch) !== null)
    );
    if (hasBlockChild) {
      return renderBlockChildren(node.children, listDepth);
    }
    const inline = renderInlineChildren(node.children).trim();
    return inline ? `${inline}\n\n` : '';
  }

  // Paragraph
  if (tag === 'p') {
    const inline = renderInlineChildren(node.children).trim();
    return inline ? `${inline}\n\n` : '';
  }

  // Fallback: inline node at top level
  const fallback = renderInline(node).trim();
  return fallback ? `${fallback}\n\n` : '';
}

function renderBlockChildren(nodes: HtmlNode[] | undefined, listDepth = 0): string {
  if (!nodes || nodes.length === 0) return '';
  let out = '';
  let inlineBuf = '';

  const flushInline = () => {
    const trimmed = inlineBuf.trim();
    if (trimmed) {
      out += `${trimmed}\n\n`;
    }
    inlineBuf = '';
  };

  for (const ch of nodes) {
    const isInlineNode =
      ch.type === 'text' ||
      (ch.type === 'element' &&
        ['span', 'a', 'strong', 'b', 'em', 'i', 'del', 's', 'code', 'img', 'sub', 'sup', 'mark', 'u'].includes(
          ch.tag || ''
        ) &&
        detectHeadingLevel(ch) === null &&
        !isCodeBlockNode(ch) &&
        !isCalloutOrQuoteNode(ch) &&
        detectTodoState(ch) === null);

    if (isInlineNode) {
      inlineBuf += renderInline(ch);
    } else {
      flushInline();
      out += renderBlock(ch, listDepth);
    }
  }
  flushInline();
  return out;
}

const FEISHU_OR_DINGTALK_MARKER_RE =
  /data-lark|lark-record|feishu|ace-line|docx-(?:heading|code|callout|todo|bullet|ordered|table)|alidocs|dingtalk|ne-(?:h[1-6]|p|quote|codeblock|todolist|table|strong|em|del|code)|lake-(?:title|alert|codeblock)|data-lake-id/i;

const RICH_HTML_TAG_RE =
  /<(h[1-6]|table|thead|tbody|tr|ul|ol|li|blockquote|pre|strong|b|em|i|del|s|a\s+href|img\s)/i;

const INLINE_STYLE_RICH_RE =
  /font-weight\s*:\s*(?:bold|bolder|[6-9]00)|font-style\s*:\s*italic|text-decoration[^;"]*line-through/i;

const IDE_CODE_CLIPBOARD_RE =
  /<meta[^>]*charset[^>]*>\s*<div[^>]*style="[^"]*font-family\s*:[^"]*(?:consolas|menlo|monaco|courier|jetbrains|fira code)[^"]*"[^>]*>/i;

/**
 * Determines whether clipboard HTML should be converted to Markdown instead of
 * falling back to plain text. Avoids mangling raw code snippets copied from IDEs.
 */
export function shouldConvertClipboardHtml(html: string, plainText?: string): boolean {
  const trimmed = (html || '').trim();
  if (!trimmed) return false;
  if (FEISHU_OR_DINGTALK_MARKER_RE.test(trimmed)) return true;

  // Don't convert VS Code / IDE syntax-highlighted plain code copy into bold/span prose
  if (IDE_CODE_CLIPBOARD_RE.test(trimmed) && !/<(table|h[1-6]|ul|ol|blockquote)\b/i.test(trimmed)) {
    return false;
  }

  // If plain text already looks like raw Markdown (e.g. copied from another Markdown editor),
  // keep plain text unless it came from Feishu/DingTalk.
  if (plainText && /^(?:#{1,6}\s|```|- \[[ x]\] )/m.test(plainText) && !/<table\b/i.test(trimmed)) {
    return false;
  }

  return RICH_HTML_TAG_RE.test(trimmed) || INLINE_STYLE_RICH_RE.test(trimmed);
}

/**
 * Converts rich clipboard HTML (Feishu Docs, DingTalk Docs, Notion, web articles)
 * into clean Markdown. Returns `null` if conversion should not override plain text.
 */
export function convertClipboardHtmlToMarkdown(
  html: string,
  plainText?: string
): string | null {
  if (!shouldConvertClipboardHtml(html, plainText)) return null;

  const tree = parseHtmlFragment(html);
  const raw = renderBlock(tree, 0);
  const normalized = raw
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!normalized) return null;
  return normalized;
}

import type {
  CalloutVariant,
  CodeToken,
  DocumentStats,
  FormatActionType,
  FrontmatterEntry,
  HeadingItem,
  InlineToken,
  ListItemNode,
  ParsedBlock,
  TableAlign,
} from '../types/editor';
import { splitGfmTableLineCells } from './markdownTableModel';

const CONTAINER_CALLOUT_MAP: Record<
  string,
  { variant: CalloutVariant; defaultTitle: string }
> = {
  info: { variant: 'note', defaultTitle: '信息' },
  note: { variant: 'note', defaultTitle: '注释' },
  tip: { variant: 'tip', defaultTitle: '提示' },
  success: { variant: 'tip', defaultTitle: '提示' },
  important: { variant: 'important', defaultTitle: '重要' },
  warning: { variant: 'warning', defaultTitle: '注意' },
  warn: { variant: 'warning', defaultTitle: '注意' },
  danger: { variant: 'caution', defaultTitle: '警告' },
  caution: { variant: 'caution', defaultTitle: '警告' },
  error: { variant: 'caution', defaultTitle: '警告' },
};

const DEFAULT_CALLOUT_TITLES: Record<CalloutVariant, string> = {
  note: '注释',
  tip: '提示',
  important: '重要',
  warning: '注意',
  caution: '警告',
};

export function slugifyHeading(text: string, index: number): string {
  const cleaned = text
    .trim()
    .toLowerCase()
    .replace(/[`*_~[\]()!<>]/g, '')
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}-]/gu, '');
  return cleaned ? `h-${cleaned}-${index}` : `h-section-${index}`;
}

export function sanitizeUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '#';
  const lower = trimmed.toLowerCase().replace(/\s+/g, '');
  if (lower.startsWith('javascript:') || lower.startsWith('vbscript:')) {
    return '#';
  }
  if (lower.startsWith('data:')) {
    if (/^data:image\/(png|jpeg|jpg|gif|webp);base64,[a-z0-9+/=]+$/i.test(lower)) {
      return trimmed;
    }
    return '#';
  }
  return trimmed;
}

export function resolveImageSrc(
  rawSrc: string,
  assets?: Record<string, string>,
  docFilePath?: string
): string {
  const safe = sanitizeUrl(rawSrc);
  if (docFilePath) {
    const scoped = assets?.[`${docFilePath}::${safe}`];
    if (scoped) return sanitizeUrl(scoped);
  }
  const directMapped = assets?.[safe];
  if (directMapped) return sanitizeUrl(directMapped);

  if (safe.startsWith('asset://')) {
    const assetId = safe.slice('asset://'.length);
    const mapped = assets?.[assetId];
    return mapped ? sanitizeUrl(mapped) : '';
  }
  return safe;
}

export function splitCarouselSlides(code: string): string[] {
  const lines = code.replace(/\r\n?/g, '\n').split('\n');
  const slides: string[] = [];
  let current: string[] = [];
  let activeFenceChar: '`' | '~' | null = null;
  let activeFenceLen = 0;

  const flush = () => {
    const joined = current.join('\n').trim();
    if (joined) {
      slides.push(joined);
    }
    current = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (activeFenceChar) {
      if (
        trimmed.length >= activeFenceLen &&
        [...trimmed].every((ch) => ch === activeFenceChar)
      ) {
        activeFenceChar = null;
        activeFenceLen = 0;
      }
      current.push(line);
      continue;
    }

    const fenceOpen = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceOpen) {
      activeFenceChar = fenceOpen[1][0] as '`' | '~';
      activeFenceLen = fenceOpen[1].length;
      current.push(line);
      continue;
    }

    if (/^<!--\s*slide\s*-->$/i.test(trimmed)) {
      flush();
      continue;
    }

    if (/<!--\s*slide\s*-->/i.test(line)) {
      const parts = line.split(/<!--\s*slide\s*-->/i);
      for (let idx = 0; idx < parts.length; idx++) {
        if (parts[idx].trim()) {
          current.push(parts[idx]);
        }
        if (idx < parts.length - 1) {
          flush();
        }
      }
      continue;
    }

    current.push(line);
  }

  flush();
  return slides;
}

export function extractImageSources(markdown: string): string[] {
  const sources = new Set<string>();
  const blocks = parseMarkdownBlocks(markdown);

  const collectTokens = (tokens: InlineToken[]) => {
    for (const tok of tokens) {
      if (tok.type === 'image' && tok.src) {
        sources.add(tok.src);
      } else if (
        tok.type === 'bold' ||
        tok.type === 'italic' ||
        tok.type === 'strike' ||
        tok.type === 'highlight' ||
        tok.type === 'commentMark'
      ) {
        collectTokens(tok.children);
      } else if (tok.type === 'link') {
        collectTokens(tok.label);
      }
    }
  };

  const walkBlocks = (list: ParsedBlock[]) => {
    for (const block of list) {
      if (block.type === 'heading') {
        collectTokens(block.tokens);
      } else if (block.type === 'paragraph') {
        block.lines.forEach(collectTokens);
      } else if (block.type === 'blockquote') {
        if (block.children && block.children.length > 0) {
          walkBlocks(block.children);
        } else {
          block.paragraphs.forEach(collectTokens);
        }
      } else if (block.type === 'callout' || block.type === 'details') {
        block.paragraphs.forEach(collectTokens);
      } else if (block.type === 'footnoteDef') {
        collectTokens(block.tokens);
      } else if (block.type === 'list') {
        block.items.forEach((item) => collectTokens(item.tokens));
      } else if (block.type === 'table') {
        block.headers.forEach(collectTokens);
        block.rows.forEach((row) => row.forEach(collectTokens));
      } else if (
        block.type === 'code' &&
        block.language.trim().toLowerCase() === 'carousel'
      ) {
        for (const slideMd of splitCarouselSlides(block.code)) {
          walkBlocks(parseMarkdownBlocks(slideMd));
        }
      }
    }
  };
  walkBlocks(blocks);

  return Array.from(sources);
}

function parseMarkdownDestination(
  input: string,
  openParenIdx: number
): { dest: string; closeParenIdx: number } | null {
  if (input[openParenIdx] !== '(') return null;
  let pos = openParenIdx + 1;
  while (pos < input.length && (input[pos] === ' ' || input[pos] === '\t')) {
    pos++;
  }
  if (pos >= input.length) return null;

  if (input[pos] === '<') {
    const closeAngle = input.indexOf('>', pos + 1);
    if (closeAngle !== -1 && !input.slice(pos + 1, closeAngle).includes('\n')) {
      const dest = input.slice(pos + 1, closeAngle).trim();
      const closeParenIdx = input.indexOf(')', closeAngle + 1);
      if (closeParenIdx !== -1) {
        return { dest, closeParenIdx };
      }
    }
  }

  let depth = 0;
  let i = pos;
  while (i < input.length) {
    const ch = input[i];
    if (ch === '\n') return null;
    if (ch === '\\' && i + 1 < input.length) {
      i += 2;
      continue;
    }
    if (ch === '(') {
      depth++;
    } else if (ch === ')') {
      if (depth === 0) {
        let raw = input.slice(pos, i).trim();
        const titleMatch = raw.match(/^(.*?)\s+(?:"[^"]*"|'[^']*')$/);
        if (titleMatch && titleMatch[1].trim()) {
          raw = titleMatch[1].trim();
        }
        return { dest: raw, closeParenIdx: i };
      }
      depth--;
    }
    i++;
  }
  return null;
}

export function parseInlineTokens(input: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  let i = 0;
  let plainBuffer = '';

  const flushPlain = () => {
    if (plainBuffer) {
      tokens.push({ type: 'text', value: plainBuffer });
      plainBuffer = '';
    }
  };

  while (i < input.length) {
    // Escaped character
    if (input[i] === '\\' && i + 1 < input.length) {
      plainBuffer += input[i + 1];
      i += 2;
      continue;
    }

    // Embedded single-file inline comment anchor: <!--ml-c:id-->...<!--/ml-c:id-->
    if (input[i] === '<' && input.startsWith('<!--ml-c:', i)) {
      const openMatch = input.slice(i).match(/^<!--ml-c:([A-Za-z0-9_-]+)-->/);
      if (openMatch) {
        const cid = openMatch[1];
        const closeTag = `<!--/ml-c:${cid}-->`;
        const closeIdx = input.indexOf(closeTag, i + openMatch[0].length);
        if (closeIdx !== -1) {
          flushPlain();
          const inner = input.slice(i + openMatch[0].length, closeIdx);
          tokens.push({
            type: 'commentMark',
            id: cid,
            children: parseInlineTokens(inner),
          });
          i = closeIdx + closeTag.length;
          continue;
        }
      }
    }

    // Inline HTML line break `<br>`, `<br/>`, `<br />` (commonly used in GFM table cells)
    if (input[i] === '<' && (input[i + 1] === 'b' || input[i + 1] === 'B')) {
      const brMatch = input.slice(i).match(/^<br\s*\/?>/i);
      if (brMatch) {
        plainBuffer += '\n';
        i += brMatch[0].length;
        continue;
      }
    }

    // Inline code `...`
    if (input[i] === '`') {
      const closeIdx = input.indexOf('`', i + 1);
      if (closeIdx !== -1) {
        flushPlain();
        tokens.push({ type: 'code', value: input.slice(i + 1, closeIdx) });
        i = closeIdx + 1;
        continue;
      }
    }

    // Inline math $...$ (single dollar, non-empty, no edge spaces, no newline)
    if (input[i] === '$' && input[i + 1] !== '$' && input[i + 1] !== ' ' && i + 1 < input.length) {
      let closeIdx = -1;
      for (let k = i + 1; k < input.length; k++) {
        if (input[k] === '\n') break;
        if (input[k] === '\\') {
          k += 1;
          continue;
        }
        if (input[k] === '$' && input[k + 1] !== '$') {
          closeIdx = k;
          break;
        }
      }
      if (closeIdx > i + 1 && input[closeIdx - 1] !== ' ') {
        flushPlain();
        tokens.push({ type: 'math', value: input.slice(i + 1, closeIdx) });
        i = closeIdx + 1;
        continue;
      }
    }

    // Image ![alt](src)
    if (input[i] === '!' && input[i + 1] === '[') {
      const closeBracket = input.indexOf(']', i + 2);
      if (closeBracket !== -1 && input[closeBracket + 1] === '(') {
        const parsedDest = parseMarkdownDestination(input, closeBracket + 1);
        if (parsedDest) {
          flushPlain();
          const alt = input.slice(i + 2, closeBracket);
          const src = sanitizeUrl(parsedDest.dest);
          tokens.push({ type: 'image', alt, src });
          i = parsedDest.closeParenIdx + 1;
          continue;
        }
      }
    }

    // Wiki-style internal link [[Target]] or [[Target|Label]]
    if (input[i] === '[' && input[i + 1] === '[') {
      const closeWiki = input.indexOf(']]', i + 2);
      if (closeWiki !== -1 && closeWiki > i + 2) {
        const inner = input.slice(i + 2, closeWiki).trim();
        if (inner && !inner.includes('\n')) {
          flushPlain();
          const pipeIdx = inner.indexOf('|');
          const target = (pipeIdx >= 0 ? inner.slice(0, pipeIdx) : inner).trim();
          const labelText = (pipeIdx >= 0 ? inner.slice(pipeIdx + 1) : target).trim();
          tokens.push({
            type: 'link',
            label: [{ type: 'text', value: labelText || target }],
            href: `#wikilink:${encodeURIComponent(target)}`,
          });
          i = closeWiki + 2;
          continue;
        }
      }
    }

    // Footnote reference [^id]
    if (input[i] === '[' && input[i + 1] === '^') {
      const fnMatch = input.slice(i).match(/^\[\^([A-Za-z0-9_-]+)\](?!:)/);
      if (fnMatch) {
        flushPlain();
        tokens.push({ type: 'footnoteRef', id: fnMatch[1] });
        i += fnMatch[0].length;
        continue;
      }
    }

    // Link [label](href)
    if (input[i] === '[') {
      const closeBracket = input.indexOf(']', i + 1);
      if (closeBracket !== -1 && input[closeBracket + 1] === '(') {
        const parsedDest = parseMarkdownDestination(input, closeBracket + 1);
        if (parsedDest) {
          flushPlain();
          const labelRaw = input.slice(i + 1, closeBracket);
          const href = sanitizeUrl(parsedDest.dest);
          tokens.push({
            type: 'link',
            label: parseInlineTokens(labelRaw),
            href,
          });
          i = parsedDest.closeParenIdx + 1;
          continue;
        }
      }
    }

    // Bold **...** or __...__
    if (
      (input[i] === '*' && input[i + 1] === '*') ||
      (input[i] === '_' && input[i + 1] === '_')
    ) {
      const marker = input.slice(i, i + 2);
      const closeIdx = input.indexOf(marker, i + 2);
      if (closeIdx !== -1 && closeIdx > i + 2) {
        flushPlain();
        tokens.push({
          type: 'bold',
          children: parseInlineTokens(input.slice(i + 2, closeIdx)),
        });
        i = closeIdx + 2;
        continue;
      }
    }

    // Strikethrough ~~...~~
    if (input[i] === '~' && input[i + 1] === '~') {
      const closeIdx = input.indexOf('~~', i + 2);
      if (closeIdx !== -1 && closeIdx > i + 2) {
        flushPlain();
        tokens.push({
          type: 'strike',
          children: parseInlineTokens(input.slice(i + 2, closeIdx)),
        });
        i = closeIdx + 2;
        continue;
      }
    }

    // Highlight ==...==
    if (input[i] === '=' && input[i + 1] === '=') {
      const closeIdx = input.indexOf('==', i + 2);
      if (closeIdx !== -1 && closeIdx > i + 2) {
        flushPlain();
        tokens.push({
          type: 'highlight',
          children: parseInlineTokens(input.slice(i + 2, closeIdx)),
        });
        i = closeIdx + 2;
        continue;
      }
    }

    // Italic *...* or _..._
    if (input[i] === '*' || input[i] === '_') {
      const marker = input[i];
      const closeIdx = input.indexOf(marker, i + 1);
      if (
        closeIdx !== -1 &&
        closeIdx > i + 1 &&
        input[i + 1] !== ' ' &&
        input[closeIdx - 1] !== ' '
      ) {
        flushPlain();
        tokens.push({
          type: 'italic',
          children: parseInlineTokens(input.slice(i + 1, closeIdx)),
        });
        i = closeIdx + 1;
        continue;
      }
    }

    plainBuffer += input[i];
    i += 1;
  }

  flushPlain();
  return tokens;
}

const CODE_KEYWORDS = new Set([
  'const',
  'let',
  'var',
  'function',
  'return',
  'if',
  'else',
  'for',
  'while',
  'import',
  'from',
  'export',
  'default',
  'interface',
  'type',
  'class',
  'extends',
  'async',
  'await',
  'new',
  'try',
  'catch',
  'fn',
  'pub',
  'struct',
  'enum',
  'impl',
  'use',
  'mod',
  'match',
  'mut',
  'def',
  'elif',
  'None',
  'True',
  'False',
  'true',
  'false',
  'null',
  'undefined',
]);

export interface SourceSyntaxSpan {
  start: number;
  end: number;
  cls: string;
}

const JSON_LANG_SET = new Set(['json', 'jsonc', 'json5', 'jsonl']);

export function highlightCodeTokens(code: string, language?: string): CodeToken[] {
  const lang = (language || '').trim().toLowerCase();
  const isJsonLike =
    JSON_LANG_SET.has(lang) ||
    (!lang && /^\s*[[{]/.test(code) && /"(?:\\.|[^"\\])*"\s*:/.test(code));

  if (isJsonLike) {
    const tokens: CodeToken[] = [];
    const jsonRegex =
      /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*")(\s*:)?|(-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)|\b(true|false|null)\b|([{}[\]:,])/g;
    let lastIdx = 0;
    let m: RegExpExecArray | null;
    while ((m = jsonRegex.exec(code)) !== null) {
      if (m.index > lastIdx) {
        tokens.push({ type: 'plain', value: code.slice(lastIdx, m.index) });
      }
      const [full, comment, quoted, colonSuffix, num, kw, punc] = m;
      if (comment) {
        tokens.push({ type: 'comment', value: full });
      } else if (quoted) {
        if (colonSuffix) {
          tokens.push({ type: 'property', value: quoted });
          const wsLen = colonSuffix.length - 1;
          if (wsLen > 0) {
            tokens.push({ type: 'plain', value: colonSuffix.slice(0, wsLen) });
          }
          tokens.push({ type: 'punctuation', value: ':' });
        } else {
          tokens.push({ type: 'string', value: quoted });
        }
      } else if (num) {
        tokens.push({ type: 'number', value: full });
      } else if (kw) {
        tokens.push({ type: 'keyword', value: full });
      } else if (punc) {
        tokens.push({ type: 'punctuation', value: full });
      } else {
        tokens.push({ type: 'plain', value: full });
      }
      lastIdx = jsonRegex.lastIndex;
    }
    if (lastIdx < code.length) {
      tokens.push({ type: 'plain', value: code.slice(lastIdx) });
    }
    return tokens;
  }

  const tokens: CodeToken[] = [];
  const regex =
    /(\/\/[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|(-?\b\d+(?:\.\d+)?\b)|\b([A-Za-z_][A-Za-z0-9_]*)\b/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(code)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: 'plain', value: code.slice(lastIndex, match.index) });
    }
    const [full, comment, str, num, word] = match;
    if (comment) {
      tokens.push({ type: 'comment', value: full });
    } else if (str) {
      const after = code.slice(regex.lastIndex);
      if (full.startsWith('"') && /^\s*:/.test(after)) {
        tokens.push({ type: 'property', value: full });
      } else {
        tokens.push({ type: 'string', value: full });
      }
    } else if (num) {
      tokens.push({ type: 'number', value: full });
    } else if (word && CODE_KEYWORDS.has(word)) {
      tokens.push({ type: 'keyword', value: full });
    } else {
      tokens.push({ type: 'plain', value: full });
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < code.length) {
    tokens.push({ type: 'plain', value: code.slice(lastIndex) });
  }

  return tokens;
}

/**
 * Pure line-by-line syntax span tokenizer for SourceEditor (color-only classes so
 * monospace character widths match the underlying <textarea> 1:1).
 */
export function tokenizeStructuredSourceLine(
  lineText: string,
  language: string
): SourceSyntaxSpan[] {
  if (!lineText) return [];
  const lang = language.trim().toLowerCase();
  const spans: SourceSyntaxSpan[] = [];

  if (JSON_LANG_SET.has(lang)) {
    const jsonLineRegex =
      /(\/\/.*$)|("(?:\\.|[^"\\])*")(?=\s*:)|("(?:\\.|[^"\\])*")|(-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)|\b(true|false|null)\b|([{}[\]:,])/g;
    let m: RegExpExecArray | null;
    while ((m = jsonLineRegex.exec(lineText)) !== null) {
      const start = m.index;
      const end = start + m[0].length;
      if (m[1]) {
        spans.push({ start, end, cls: 'text-ink-muted/70' });
      } else if (m[2]) {
        spans.push({ start, end, cls: 'text-sky-700 dark:text-sky-400' });
      } else if (m[3]) {
        spans.push({ start, end, cls: 'text-emerald-700 dark:text-emerald-400' });
      } else if (m[4]) {
        spans.push({ start, end, cls: 'text-amber-700 dark:text-amber-400' });
      } else if (m[5]) {
        spans.push({ start, end, cls: 'text-violet-700 dark:text-violet-400' });
      } else if (m[6]) {
        spans.push({ start, end, cls: 'text-ink-muted' });
      }
    }
    return spans;
  }

  if (lang === 'yaml' || lang === 'yml' || lang === 'toml' || lang === 'ini') {
    const trimmed = lineText.trimStart();
    const lead = lineText.length - trimmed.length;
    if (trimmed.startsWith('#') || trimmed.startsWith(';')) {
      return [{ start: lead, end: lineText.length, cls: 'text-ink-muted/70' }];
    }
    if (/^\[[^[\]]+\]/.test(trimmed)) {
      return [{ start: lead, end: lineText.length, cls: 'text-accent' }];
    }
    const kvMatch = lineText.match(/^(\s*(?:-\s+)?)([A-Za-z0-9_.-]+|"[^"]+")(\s*[:=])/);
    if (kvMatch) {
      const keyStart = kvMatch[1].length;
      const keyEnd = keyStart + kvMatch[2].length;
      const sepEnd = keyEnd + kvMatch[3].length;
      if (keyStart > 0) {
        spans.push({ start: 0, end: keyStart, cls: 'text-ink-muted' });
      }
      spans.push({ start: keyStart, end: keyEnd, cls: 'text-sky-700 dark:text-sky-400' });
      spans.push({ start: keyEnd, end: sepEnd, cls: 'text-ink-muted' });
      const valRegex =
        /(#.*$)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(-?\b\d+(?:\.\d+)?\b)|\b(true|false|null|yes|no)\b/gi;
      valRegex.lastIndex = sepEnd;
      let vm: RegExpExecArray | null;
      while ((vm = valRegex.exec(lineText)) !== null) {
        const s = vm.index;
        const e = s + vm[0].length;
        if (vm[1]) spans.push({ start: s, end: e, cls: 'text-ink-muted/70' });
        else if (vm[2]) spans.push({ start: s, end: e, cls: 'text-emerald-700 dark:text-emerald-400' });
        else if (vm[3]) spans.push({ start: s, end: e, cls: 'text-amber-700 dark:text-amber-400' });
        else if (vm[4]) spans.push({ start: s, end: e, cls: 'text-violet-700 dark:text-violet-400' });
      }
      return spans;
    }
  }

  // Generic code/log line highlighting (used for fenced code blocks & .log files)
  const genericRegex =
    /(\/\/.*$|#.*$)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|(-?\b\d+(?:\.\d+)?\b)|\b(ERROR|FATAL|WARN|WARNING|INFO|DEBUG|TRACE)\b|\b([A-Za-z_][A-Za-z0-9_]*)\b/g;
  let gm: RegExpExecArray | null;
  while ((gm = genericRegex.exec(lineText)) !== null) {
    const start = gm.index;
    const end = start + gm[0].length;
    if (gm[1]) {
      spans.push({ start, end, cls: 'text-ink-muted/70' });
    } else if (gm[2]) {
      const after = lineText.slice(genericRegex.lastIndex);
      if (gm[2].startsWith('"') && /^\s*:/.test(after)) {
        spans.push({ start, end, cls: 'text-sky-700 dark:text-sky-400' });
      } else {
        spans.push({ start, end, cls: 'text-emerald-700 dark:text-emerald-400' });
      }
    } else if (gm[3]) {
      spans.push({ start, end, cls: 'text-amber-700 dark:text-amber-400' });
    } else if (gm[4]) {
      const lvl = gm[4];
      const cls =
        lvl === 'ERROR' || lvl === 'FATAL'
          ? 'text-rose-600 dark:text-rose-400'
          : lvl === 'WARN' || lvl === 'WARNING'
            ? 'text-amber-700 dark:text-amber-400'
            : 'text-sky-700 dark:text-sky-400';
      spans.push({ start, end, cls });
    } else if (gm[5] && CODE_KEYWORDS.has(gm[5])) {
      spans.push({ start, end, cls: 'text-violet-700 dark:text-violet-400' });
    }
  }
  return spans;
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  const cells = stripTableOuterPipes(trimmed);
  if (cells.length === 0) return false;
  return cells.every((cell) => /^:?-{2,}:?$/.test(cell.trim()));
}

function stripTableOuterPipes(line: string): string[] {
  return splitGfmTableLineCells(line);
}

function parseTableAlignments(sepLine: string): TableAlign[] {
  return stripTableOuterPipes(sepLine).map((cell) => {
    const c = cell.trim();
    if (c.startsWith(':') && c.endsWith(':')) return 'center';
    if (c.endsWith(':')) return 'right';
    return 'left';
  });
}

function isListLine(line: string): boolean {
  return /^\s*(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+\.\s+)/.test(line);
}

function isHrLine(line: string): boolean {
  return /^(?:-\s*){3,}$|^(?:\*\s*){3,}$|^(?:_\s*){3,}$/.test(line.trim());
}

function matchHeadingLine(
  line: string
): { level: 1 | 2 | 3 | 4 | 5 | 6; text: string } | null {
  const m = line.match(/^(#{1,6})(?:\s+(.*?))?\s*$/);
  if (!m) return null;
  const level = m[1].length as 1 | 2 | 3 | 4 | 5 | 6;
  const rawText = (m[2] ?? '').replace(/\s+#+\s*$/, '').trim();
  return { level, text: rawText };
}

function isFenceStart(line: string): RegExpMatchArray | null {
  return line.match(/^(\s*)(```+|~~~+)\s*([^\s`~]*)/);
}

function isTableStart(lines: string[], idx: number): boolean {
  return (
    lines[idx].includes('|') &&
    idx + 1 < lines.length &&
    isTableSeparatorLine(lines[idx + 1])
  );
}

function startsSpecialBlock(lines: string[], idx: number): boolean {
  const line = lines[idx];
  const trimmed = line.trim();
  if (trimmed === '') return true;
  if (isFenceStart(line)) return true;
  if (trimmed.startsWith('$$')) return true;
  if (trimmed.startsWith('<!--marklite-comments')) return true;
  if (/^<details(?:\s+open)?\s*>/i.test(trimmed)) return true;
  if (/^\[\^[A-Za-z0-9_-]+\]:/.test(trimmed)) return true;
  if (matchHeadingLine(line)) return true;
  if (isHrLine(line)) return true;
  if (isTableStart(lines, idx)) return true;
  if (line.trimStart().startsWith('>')) return true;
  if (isListLine(line)) return true;
  return false;
}

const MAX_BLOCKQUOTE_DEPTH = 12;

export function parseMarkdownBlocks(markdown: string): ParsedBlock[] {
  return parseMarkdownBlocksInternal(markdown, 0);
}

function parseMarkdownBlocksInternal(
  markdown: string,
  depth: number
): ParsedBlock[] {
  const normalized = markdown.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const blocks: ParsedBlock[] = [];
  let i = 0;
  let headingCounter = 0;

  // 0. Optional YAML Frontmatter at start of document (--- ... ---), top-level only
  if (depth === 0 && lines.length >= 3 && lines[0].trim() === '---') {
    let closeIdx = -1;
    const maxScan = Math.min(lines.length - 1, 60);
    for (let j = 1; j <= maxScan; j++) {
      const trimmed = lines[j].trim();
      if (trimmed === '---' || trimmed === '...') {
        closeIdx = j;
        break;
      }
    }
    if (closeIdx > 1) {
      const entries: FrontmatterEntry[] = [];
      let validYaml = true;
      for (let j = 1; j < closeIdx; j++) {
        const rawLine = lines[j];
        if (rawLine.trim() === '' || rawLine.trim().startsWith('#')) {
          continue;
        }
        const kv = rawLine.match(/^\s*([A-Za-z0-9_.\-\u4e00-\u9fff]+)\s*:\s*(.*)$/);
        if (!kv) {
          validYaml = false;
          break;
        }
        entries.push({
          key: kv[1].trim(),
          value: kv[2].trim().replace(/^["']|["']$/g, ''),
        });
      }
      if (validYaml && entries.length > 0) {
        blocks.push({
          id: 'blk-0',
          type: 'frontmatter',
          entries,
          raw: lines.slice(0, closeIdx + 1).join('\n'),
          startLine: 0,
          endLine: closeIdx,
        });
        i = closeIdx + 1;
      }
    }
  }

  while (i < lines.length) {
    const prevI = i;
    const line = lines[i];

    // Skip blank lines
    if (line.trim() === '') {
      i += 1;
      continue;
    }

    // 0b. Hidden embedded comment store block: <!--marklite-comments ... -->
    if (depth === 0 && line.trim().startsWith('<!--marklite-comments')) {
      const startLine = i;
      if (!line.trim().endsWith('-->')) {
        i += 1;
        while (i < lines.length && !lines[i].trim().endsWith('-->')) {
          i += 1;
        }
      }
      const endLine = i < lines.length ? i : lines.length - 1;
      if (i < lines.length) {
        i += 1;
      }
      blocks.push({
        id: `blk-${startLine}`,
        type: 'commentStore',
        raw: lines.slice(startLine, endLine + 1).join('\n'),
        startLine,
        endLine,
      });
      continue;
    }

    // 1. Fenced code block ``` or ~~~
    const fenceMatch = isFenceStart(line);
    if (fenceMatch) {
      const fence = fenceMatch[2];
      const fenceChar = fence[0];
      const language = fenceMatch[3] || '';
      const startLine = i;
      i += 1;
      const codeLines: string[] = [];
      const isClosingFence = (rawLine: string) => {
        const trimmed = rawLine.trim();
        if (trimmed.length < fence.length) return false;
        for (let k = 0; k < trimmed.length; k++) {
          if (trimmed[k] !== fenceChar) return false;
        }
        return true;
      };
      while (i < lines.length && !isClosingFence(lines[i])) {
        codeLines.push(lines[i]);
        i += 1;
      }
      const endLine = i < lines.length ? i : lines.length - 1;
      if (i < lines.length) {
        i += 1;
      }
      const code = codeLines.join('\n');
      blocks.push({
        id: `blk-${startLine}`,
        type: 'code',
        language,
        code,
        codeTokens: highlightCodeTokens(code, language),
        raw: lines.slice(startLine, endLine + 1).join('\n'),
        startLine,
        endLine,
      });
      continue;
    }

    // 1b. Block math $$...$$
    if (line.trim().startsWith('$$')) {
      const trimmed = line.trim();
      const startLine = i;
      if (trimmed.length > 4 && trimmed.endsWith('$$')) {
        const formula = trimmed.slice(2, -2).trim();
        blocks.push({
          id: `blk-${startLine}`,
          type: 'math',
          formula,
          raw: line,
          startLine,
          endLine: startLine,
        });
        i += 1;
        continue;
      }
      i += 1;
      const formulaLines: string[] = [];
      const firstRest = trimmed.slice(2).trim();
      if (firstRest) formulaLines.push(firstRest);
      while (i < lines.length && !lines[i].trim().endsWith('$$')) {
        formulaLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) {
        const closingRest = lines[i].trim().slice(0, -2).trim();
        if (closingRest) formulaLines.push(closingRest);
      }
      const endLine = i < lines.length ? i : lines.length - 1;
      if (i < lines.length) {
        i += 1;
      }
      blocks.push({
        id: `blk-${startLine}`,
        type: 'math',
        formula: formulaLines.join('\n').trim(),
        raw: lines.slice(startLine, endLine + 1).join('\n'),
        startLine,
        endLine,
      });
      continue;
    }

    // 1c. Collapsible <details><summary>...</summary>...</details> (single-line or multi-line)
    if (/^<details(?:\s+open)?\s*>/i.test(line.trim())) {
      const startLine = i;
      const trimmedFirst = line.trim();
      let summary = '展开查看详情';
      const bodyLines: string[] = [];

      const singleLineMatch = trimmedFirst.match(
        /^<details(?:\s+open)?\s*>(.*)<\/details>\s*$/i
      );
      let endLine = startLine;
      if (singleLineMatch) {
        let rest = singleLineMatch[1];
        const sumMatch = rest.match(/<summary>(.*?)<\/summary>/i);
        if (sumMatch) {
          summary = sumMatch[1].trim() || '展开查看详情';
          rest = rest.replace(sumMatch[0], '');
        }
        if (rest.trim()) {
          bodyLines.push(rest.trim());
        }
        i += 1;
      } else {
        const firstInner = trimmedFirst.replace(/^<details(?:\s+open)?\s*>/i, '');
        const innerLines: string[] = [];
        if (firstInner.trim()) innerLines.push(firstInner);
        i += 1;
        while (i < lines.length && !/<\/details>\s*$/i.test(lines[i].trim())) {
          innerLines.push(lines[i]);
          i += 1;
        }
        if (i < lines.length) {
          const closingBefore = lines[i].trim().replace(/<\/details>\s*$/i, '').trim();
          if (closingBefore) innerLines.push(closingBefore);
          endLine = i;
          i += 1;
        } else {
          endLine = lines.length - 1;
        }
        for (const rawInner of innerLines) {
          const sumMatch = rawInner.trim().match(/^<summary>(.*?)<\/summary>(.*)$/i);
          if (sumMatch && summary === '展开查看详情') {
            summary = sumMatch[1].trim() || '展开查看详情';
            if (sumMatch[2].trim()) bodyLines.push(sumMatch[2].trim());
          } else {
            bodyLines.push(rawInner);
          }
        }
      }
      const paragraphs: InlineToken[][] = [];
      let paraBuf: string[] = [];
      for (const bl of bodyLines) {
        if (bl.trim() === '') {
          if (paraBuf.length > 0) {
            paragraphs.push(parseInlineTokens(paraBuf.join(' ')));
            paraBuf = [];
          }
        } else {
          paraBuf.push(bl.trim());
        }
      }
      if (paraBuf.length > 0) {
        paragraphs.push(parseInlineTokens(paraBuf.join(' ')));
      }
      blocks.push({
        id: `blk-${startLine}`,
        type: 'details',
        summary,
        body: bodyLines.join('\n').trim(),
        paragraphs,
        raw: lines.slice(startLine, endLine + 1).join('\n'),
        startLine,
        endLine,
      });
      continue;
    }

    // 1c-2. Container directive blocks: ::: info / tip / warning / danger / details ... :::
    const containerOpenMatch = line
      .trim()
      .match(/^(:{3,})\s*([A-Za-z]+)(?:\s+(.*))?$/);
    if (containerOpenMatch) {
      const colonFence = containerOpenMatch[1];
      const rawKind = containerOpenMatch[2].toLowerCase();
      const customTitle = (containerOpenMatch[3] || '').trim();
      const mappedCallout = CONTAINER_CALLOUT_MAP[rawKind];
      const isDetailsContainer = rawKind === 'details';

      if (mappedCallout || isDetailsContainer) {
        const startLine = i;
        let scanIdx = i + 1;
        let closeIdx = -1;
        let innerFenceChar: '`' | '~' | null = null;
        let innerFenceLen = 0;

        while (scanIdx < lines.length) {
          const scanTrimmed = lines[scanIdx].trim();
          if (innerFenceChar) {
            if (
              scanTrimmed.length >= innerFenceLen &&
              [...scanTrimmed].every((ch) => ch === innerFenceChar)
            ) {
              innerFenceChar = null;
              innerFenceLen = 0;
            }
            scanIdx += 1;
            continue;
          }
          const innerFenceOpen = lines[scanIdx].match(/^\s*(`{3,}|~{3,})/);
          if (innerFenceOpen) {
            innerFenceChar = innerFenceOpen[1][0] as '`' | '~';
            innerFenceLen = innerFenceOpen[1].length;
            scanIdx += 1;
            continue;
          }
          if (
            scanTrimmed.length >= colonFence.length &&
            [...scanTrimmed].every((ch) => ch === ':')
          ) {
            closeIdx = scanIdx;
            break;
          }
          scanIdx += 1;
        }

        const endLine = closeIdx >= 0 ? closeIdx : lines.length - 1;
        const bodyLines = lines.slice(
          startLine + 1,
          closeIdx >= 0 ? closeIdx : lines.length
        );
        i = endLine + 1;

        const paragraphs: InlineToken[][] = [];
        for (const bl of bodyLines) {
          const trimmedLine = bl.trim();
          if (trimmedLine) {
            paragraphs.push(parseInlineTokens(trimmedLine));
          }
        }

        if (isDetailsContainer) {
          blocks.push({
            id: `blk-${startLine}`,
            type: 'details',
            summary: customTitle || '展开查看详情',
            body: bodyLines.join('\n').trim(),
            paragraphs,
            raw: lines.slice(startLine, endLine + 1).join('\n'),
            startLine,
            endLine,
          });
        } else if (mappedCallout) {
          blocks.push({
            id: `blk-${startLine}`,
            type: 'callout',
            variant: mappedCallout.variant,
            title: customTitle || mappedCallout.defaultTitle,
            paragraphs,
            syntax: 'container',
            containerKind: rawKind,
            raw: lines.slice(startLine, endLine + 1).join('\n'),
            startLine,
            endLine,
          });
        }
        continue;
      }
    }

    // 1d. Footnote definition [^id]: text
    const fnDefMatch = line.trim().match(/^\[\^([A-Za-z0-9_-]+)\]:\s*(.*)$/);
    if (fnDefMatch) {
      const startLine = i;
      const footnoteId = fnDefMatch[1];
      const parts = [fnDefMatch[2].trim()];
      i += 1;
      while (i < lines.length && /^(?:  +|\t)\S/.test(lines[i])) {
        parts.push(lines[i].trim());
        i += 1;
      }
      const endLine = i - 1;
      const text = parts.filter(Boolean).join(' ');
      blocks.push({
        id: `blk-${startLine}`,
        type: 'footnoteDef',
        footnoteId,
        tokens: parseInlineTokens(text),
        raw: lines.slice(startLine, endLine + 1).join('\n'),
        startLine,
        endLine,
      });
      continue;
    }

    // 2. ATX Heading # .. ###### (including empty "# " / "## " while typing)
    const headingMatch = matchHeadingLine(line);
    if (headingMatch) {
      const { level, text } = headingMatch;
      const headingId = slugifyHeading(text || 'heading', headingCounter++);
      blocks.push({
        id: `blk-${i}`,
        type: 'heading',
        level,
        headingId,
        text,
        tokens: text ? parseInlineTokens(text) : [],
        raw: line,
        startLine: i,
        endLine: i,
      });
      i += 1;
      continue;
    }

    // 3. Horizontal rule
    if (isHrLine(line)) {
      blocks.push({
        id: `blk-${i}`,
        type: 'hr',
        raw: line,
        startLine: i,
        endLine: i,
      });
      i += 1;
      continue;
    }

    // 4. GFM Table
    if (isTableStart(lines, i)) {
      const startLine = i;
      const headerCells = stripTableOuterPipes(lines[i]).map((cell) =>
        parseInlineTokens(cell.trim())
      );
      const alignments = parseTableAlignments(lines[i + 1]);
      i += 2;
      const rows: InlineToken[][][] = [];
      while (i < lines.length && lines[i].trim() !== '' && lines[i].includes('|')) {
        const rowCells = stripTableOuterPipes(lines[i]).map((cell) =>
          parseInlineTokens(cell.trim())
        );
        rows.push(rowCells);
        i += 1;
      }
      const endLine = i - 1;
      blocks.push({
        id: `blk-${startLine}`,
        type: 'table',
        headers: headerCells,
        alignments,
        rows,
        raw: lines.slice(startLine, endLine + 1).join('\n'),
        startLine,
        endLine,
      });
      continue;
    }

    // 5. Blockquote > ... or GFM Callout > [!NOTE] ...
    if (line.trimStart().startsWith('>')) {
      const startLine = i;
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trimStart().startsWith('>')) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
        i += 1;
      }
      const endLine = i - 1;

      const calloutHeader = quoteLines[0]?.trim().match(
        /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:\s+(.*))?$/i
      );
      if (calloutHeader) {
        const variant = calloutHeader[1].toLowerCase() as CalloutVariant;
        const customTitle = calloutHeader[2]?.trim() || '';
        const paragraphs: InlineToken[][] = [];
        let currentPara: string[] = [];
        for (const qLine of quoteLines.slice(1)) {
          if (qLine.trim() === '') {
            if (currentPara.length > 0) {
              paragraphs.push(parseInlineTokens(currentPara.join(' ')));
              currentPara = [];
            }
          } else {
            currentPara.push(qLine.trim());
          }
        }
        if (currentPara.length > 0) {
          paragraphs.push(parseInlineTokens(currentPara.join(' ')));
        }
        blocks.push({
          id: `blk-${startLine}`,
          type: 'callout',
          variant,
          title: customTitle || DEFAULT_CALLOUT_TITLES[variant],
          paragraphs,
          raw: lines.slice(startLine, endLine + 1).join('\n'),
          startLine,
          endLine,
        });
        continue;
      }

      const innerMarkdown = quoteLines.join('\n');
      const nestedChildren =
        depth < MAX_BLOCKQUOTE_DEPTH
          ? parseMarkdownBlocksInternal(innerMarkdown, depth + 1)
          : [];

      const paragraphs: InlineToken[][] = [];
      let currentPara: string[] = [];
      for (const qLine of quoteLines) {
        if (qLine.trim() === '') {
          if (currentPara.length > 0) {
            paragraphs.push(parseInlineTokens(currentPara.join(' ')));
            currentPara = [];
          }
        } else {
          currentPara.push(qLine.trim());
        }
      }
      if (currentPara.length > 0) {
        paragraphs.push(parseInlineTokens(currentPara.join(' ')));
      }
      blocks.push({
        id: `blk-${startLine}`,
        type: 'blockquote',
        paragraphs: paragraphs.length > 0 ? paragraphs : [[{ type: 'text', value: '' }]],
        children:
          nestedChildren.length > 0
            ? nestedChildren
            : [
                {
                  id: `blk-q-${startLine}-0`,
                  type: 'paragraph',
                  lines: [[{ type: 'text', value: '' }]],
                  raw: '',
                  startLine: 0,
                  endLine: 0,
                },
              ],
        raw: lines.slice(startLine, endLine + 1).join('\n'),
        startLine,
        endLine,
      });
      continue;
    }

    // 6. List (unordered, ordered, task list)
    if (isListLine(line)) {
      const startLine = i;
      const items: ListItemNode[] = [];
      while (i < lines.length && isListLine(lines[i])) {
        const current = lines[i];
        const indentMatch = current.match(/^(\s*)/);
        const indent = indentMatch ? Math.floor(indentMatch[1].length / 2) : 0;

        const taskMatch = current.match(/^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/);
        if (taskMatch) {
          items.push({
            lineIndex: i,
            indent,
            ordered: false,
            isTask: true,
            checked: taskMatch[1].toLowerCase() === 'x',
            tokens: parseInlineTokens(taskMatch[2]),
          });
        } else {
          const orderedMatch = current.match(/^\s*(\d+)\.\s+(.*)$/);
          if (orderedMatch) {
            items.push({
              lineIndex: i,
              indent,
              ordered: true,
              orderNumber: Number(orderedMatch[1]),
              isTask: false,
              tokens: parseInlineTokens(orderedMatch[2]),
            });
          } else {
            const ulMatch = current.match(/^\s*[-*+]\s+(.*)$/);
            items.push({
              lineIndex: i,
              indent,
              ordered: false,
              isTask: false,
              tokens: parseInlineTokens(ulMatch ? ulMatch[1] : current.trim()),
            });
          }
        }
        i += 1;
      }
      const endLine = i - 1;
      const firstOrdered = items.length > 0 ? items[0].ordered : false;
      blocks.push({
        id: `blk-${startLine}`,
        type: 'list',
        ordered: firstOrdered,
        items,
        raw: lines.slice(startLine, endLine + 1).join('\n'),
        startLine,
        endLine,
      });
      continue;
    }

    // 7. Paragraph fallback — unconditionally consume current line first so i strictly advances
    const startLine = i;
    const paraLines: string[] = [lines[i]];
    i += 1;
    while (i < lines.length && !startsSpecialBlock(lines, i)) {
      paraLines.push(lines[i]);
      i += 1;
    }
    if (i <= prevI) {
      i = prevI + 1;
    }
    const endLine = i - 1;
    blocks.push({
      id: `blk-${startLine}`,
      type: 'paragraph',
      lines: paraLines.map((l) => parseInlineTokens(l)),
      raw: lines.slice(startLine, endLine + 1).join('\n'),
      startLine,
      endLine,
    });
  }

  return blocks;
}

export function extractHeadings(markdown: string): HeadingItem[] {
  const blocks = parseMarkdownBlocks(markdown);
  const headings: HeadingItem[] = [];
  for (const block of blocks) {
    if (block.type === 'heading' && block.text.trim() !== '') {
      headings.push({
        id: block.headingId,
        level: block.level,
        text: block.text.replace(/[`*_~]/g, ''),
        line: block.startLine + 1,
      });
    }
  }
  return headings;
}

export function toggleTaskAtLine(markdown: string, lineIndex: number): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  if (lineIndex < 0 || lineIndex >= lines.length) return markdown;
  const target = lines[lineIndex];
  if (/^(\s*[-*+]\s+\[) (\].*)$/.test(target)) {
    lines[lineIndex] = target.replace(/^(\s*[-*+]\s+\[) (\].*)$/, '$1x$2');
  } else if (/^(\s*[-*+]\s+\[)[xX](\].*)$/.test(target)) {
    lines[lineIndex] = target.replace(/^(\s*[-*+]\s+\[)[xX](\].*)$/, '$1 $2');
  }
  return lines.join('\n');
}

export function replaceBlockLines(
  markdown: string,
  startLine: number,
  endLine: number,
  replacement: string
): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const before = lines.slice(0, startLine);
  const after = lines.slice(endLine + 1);
  const mid = replacement === '' ? [] : replacement.replace(/\r\n/g, '\n').split('\n');
  return [...before, ...mid, ...after].join('\n');
}

export function calculateStats(markdown: string): DocumentStats {
  const normalized = markdown.replace(/\r\n/g, '\n');
  const proseOnly = normalized
    .replace(/\n*<!--marklite-comments\s*\n[\s\S]*?\n-->\s*$/, '')
    .replace(/<!--\/?ml-c:[A-Za-z0-9_-]+-->/g, '');
  const cjkMatches = proseOnly.match(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g);
  const cjkChars = cjkMatches ? cjkMatches.length : 0;

  const withoutCjk = proseOnly
    .replace(/^\s*[-*+]\s+\[[ xX]\]\s+/gm, ' ')
    .replace(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g, ' ')
    .replace(/[`#*_\-[\]()>|~]/g, ' ');
  const latinMatches = withoutCjk.trim().match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g);
  const latinWords = latinMatches ? latinMatches.length : 0;

  const totalUnits = cjkChars + latinWords;
  const charCount = proseOnly.replace(/\s/g, '').length;
  const lineCount = proseOnly === '' ? 1 : proseOnly.split('\n').length;
  const readingMinutes = totalUnits === 0 ? 0 : Math.max(1, Math.ceil(totalUnits / 320));
  const byteSize = new TextEncoder().encode(normalized).length;

  const openTasks = proseOnly.match(/^\s*[-*+]\s+\[ \]\s+/gm);
  const doneTasks = proseOnly.match(/^\s*[-*+]\s+\[[xX]\]\s+/gm);
  const taskDone = doneTasks ? doneTasks.length : 0;
  const taskTotal = (openTasks ? openTasks.length : 0) + taskDone;

  return {
    cjkChars,
    latinWords,
    totalUnits,
    charCount,
    lineCount,
    readingMinutes,
    byteSize,
    taskTotal,
    taskDone,
  };
}

export interface TextEditResult {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

export interface TextMatch {
  start: number;
  end: number;
}

export interface FindTextOptions {
  caseSensitive?: boolean;
  wholeWord?: boolean;
  useRegex?: boolean;
}

function escapeRegExpLiteral(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function validateSearchRegex(query: string, useRegex?: boolean): string | null {
  if (!useRegex || !query) return null;
  try {
    new RegExp(query, 'g');
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : '无效的正则表达式';
  }
}

export function findTextMatches(
  text: string,
  query: string,
  options?: FindTextOptions
): TextMatch[] {
  if (!query) return [];
  const caseSensitive = Boolean(options?.caseSensitive);
  const wholeWord = Boolean(options?.wholeWord);
  const useRegex = Boolean(options?.useRegex);

  if (useRegex || wholeWord) {
    const core = useRegex ? query : escapeRegExpLiteral(query);
    const pattern = wholeWord ? `(?<![A-Za-z0-9_])(?:${core})(?![A-Za-z0-9_])` : core;
    let regex: RegExp;
    try {
      regex = new RegExp(pattern, caseSensitive ? 'gu' : 'giu');
    } catch {
      return [];
    }

    const matches: TextMatch[] = [];
    let m: RegExpExecArray | null;
    const MAX_MATCHES = 10000;
    while ((m = regex.exec(text)) !== null) {
      if (m[0].length > 0) {
        matches.push({ start: m.index, end: m.index + m[0].length });
        if (matches.length >= MAX_MATCHES) break;
      } else {
        regex.lastIndex += 1;
      }
    }
    return matches;
  }

  const haystack = caseSensitive ? text : text.toLowerCase();
  const needle = caseSensitive ? query : query.toLowerCase();
  if (!needle) return [];

  const matches: TextMatch[] = [];
  let fromIndex = 0;
  while (fromIndex <= haystack.length - needle.length) {
    const idx = haystack.indexOf(needle, fromIndex);
    if (idx === -1) break;
    matches.push({ start: idx, end: idx + needle.length });
    fromIndex = idx + Math.max(1, needle.length);
  }
  return matches;
}

export function replaceTextMatch(
  text: string,
  match: TextMatch,
  replacement: string
): TextEditResult {
  const safeStart = Math.max(0, Math.min(match.start, text.length));
  const safeEnd = Math.max(safeStart, Math.min(match.end, text.length));
  const next = text.slice(0, safeStart) + replacement + text.slice(safeEnd);
  const cursor = safeStart + replacement.length;
  return {
    value: next,
    selectionStart: cursor,
    selectionEnd: cursor,
  };
}

export function replaceAllTextMatches(
  text: string,
  query: string,
  replacement: string,
  options?: FindTextOptions
): { value: string; count: number } {
  const matches = findTextMatches(text, query, options);
  if (matches.length === 0) {
    return { value: text, count: 0 };
  }
  let out = '';
  let last = 0;
  for (const m of matches) {
    out += text.slice(last, m.start) + replacement;
    last = m.end;
  }
  out += text.slice(last);
  return { value: out, count: matches.length };
}

export function extractMarkdownTags(markdown: string): string[] {
  const tags = new Set<string>();
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  let inFence = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^(`{3,}|~{3,})/.test(trimmed)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    // Strip inline code spans before scanning tags
    const cleaned = line.replace(/`[^`]*`/g, '');
    const regex = /(?:^|\s)#([\u4e00-\u9fa5A-Za-z][A-Za-z0-9_\u4e00-\u9fa5/-]{0,31})(?=$|\s|[,.;:!?，。；：！？])/g;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(cleaned)) !== null) {
      if (m[1]) tags.add(m[1]);
    }
  }
  return Array.from(tags);
}

export function extractWikiLinks(markdown: string): string[] {
  const targets = new Set<string>();
  const cleaned = markdown.replace(/```[\s\S]*?```/g, '').replace(/`[^`]*`/g, '');
  const regex = /\[\[([^\]|\n]+)(?:\|[^\]\n]*)?\]\]/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(cleaned)) !== null) {
    const t = m[1]?.trim();
    if (t) targets.add(t);
  }
  return Array.from(targets);
}

export function indentLines(
  text: string,
  selStart: number,
  selEnd: number,
  outdent: boolean = false,
  unit: string = '  '
): TextEditResult {
  const hasSelection = selStart !== selEnd;
  if (!hasSelection && !outdent) {
    const next = text.slice(0, selStart) + unit + text.slice(selEnd);
    const cursor = selStart + unit.length;
    return { value: next, selectionStart: cursor, selectionEnd: cursor };
  }

  const blockStart = text.lastIndexOf('\n', Math.max(0, selStart - 1)) + 1;
  const effectiveEnd =
    hasSelection && selEnd > selStart && text[selEnd - 1] === '\n'
      ? selEnd - 1
      : selEnd;
  const nextNl = text.indexOf('\n', effectiveEnd);
  const blockEnd = nextNl === -1 ? text.length : nextNl;

  const targetSlice = text.slice(blockStart, blockEnd);
  const lines = targetSlice.split('\n');

  let firstLineDelta = 0;
  let totalDelta = 0;

  const updatedLines = lines.map((line, idx) => {
    if (!outdent) {
      if (idx === 0) firstLineDelta = unit.length;
      totalDelta += unit.length;
      return unit + line;
    }
    let removed = 0;
    if (line.startsWith(unit)) {
      removed = unit.length;
    } else if (line.startsWith('\t')) {
      removed = 1;
    } else {
      const m = line.match(/^ +/);
      if (m) {
        removed = Math.min(unit.length, m[0].length);
      }
    }
    if (idx === 0) firstLineDelta = -removed;
    totalDelta -= removed;
    return line.slice(removed);
  });

  const nextValue =
    text.slice(0, blockStart) + updatedLines.join('\n') + text.slice(blockEnd);

  if (!hasSelection) {
    const nextCursor = Math.max(blockStart, selStart + firstLineDelta);
    return {
      value: nextValue,
      selectionStart: nextCursor,
      selectionEnd: nextCursor,
    };
  }

  const nextStart = Math.max(blockStart, selStart + firstLineDelta);
  const nextEnd = Math.max(nextStart, selEnd + totalDelta);
  return {
    value: nextValue,
    selectionStart: nextStart,
    selectionEnd: nextEnd,
  };
}

export function applyFormatAction(
  text: string,
  selStart: number,
  selEnd: number,
  action: FormatActionType
): TextEditResult {
  const before = text.slice(0, selStart);
  const selected = text.slice(selStart, selEnd);
  const after = text.slice(selEnd);

  const wrapInline = (prefix: string, suffix: string, placeholder: string): TextEditResult => {
    if (
      selected.startsWith(prefix) &&
      selected.endsWith(suffix) &&
      selected.length >= prefix.length + suffix.length
    ) {
      const unwrapped = selected.slice(prefix.length, selected.length - suffix.length);
      return {
        value: before + unwrapped + after,
        selectionStart: selStart,
        selectionEnd: selStart + unwrapped.length,
      };
    }
    const content = selected || placeholder;
    const next = before + prefix + content + suffix + after;
    return {
      value: next,
      selectionStart: selStart + prefix.length,
      selectionEnd: selStart + prefix.length + content.length,
    };
  };

  const prefixLine = (prefix: string, placeholder: string): TextEditResult => {
    const lineStart = before.lastIndexOf('\n') + 1;
    const linePrefix = text.slice(lineStart, selStart);
    const content = selected || placeholder;
    if (linePrefix === '' && text.slice(selStart).startsWith(prefix)) {
      return {
        value: text.slice(0, selStart) + text.slice(selStart + prefix.length),
        selectionStart: selStart,
        selectionEnd: Math.max(selStart, selEnd - prefix.length),
      };
    }
    const needNewline = lineStart < selStart && linePrefix.trim() !== '' ? '\n' : '';
    const insert = `${needNewline}${prefix}${content}`;
    const startPos = selStart + needNewline.length + prefix.length;
    return {
      value: before + insert + after,
      selectionStart: startPos,
      selectionEnd: startPos + content.length,
    };
  };

  switch (action) {
    case 'bold':
      return wrapInline('**', '**', '加粗文本');
    case 'italic':
      return wrapInline('*', '*', '斜体文本');
    case 'strike':
      return wrapInline('~~', '~~', '删除线');
    case 'code':
      return wrapInline('`', '`', 'code');
    case 'link': {
      const label = selected || '链接标题';
      const url = 'https://example.com';
      const insert = `[${label}](${url})`;
      return {
        value: before + insert + after,
        selectionStart: selStart + label.length + 3,
        selectionEnd: selStart + label.length + 3 + url.length,
      };
    }
    case 'h1':
      return prefixLine('# ', '一级标题');
    case 'h2':
      return prefixLine('## ', '二级标题');
    case 'h3':
      return prefixLine('### ', '三级标题');
    case 'quote':
      return prefixLine('> ', '引用内容');
    case 'ul':
      return prefixLine('- ', '列表项');
    case 'ol':
      return prefixLine('1. ', '列表项');
    case 'task':
      return prefixLine('- [ ] ', '待办事项');
    case 'codeblock': {
      const body = selected || '// 在此输入代码';
      const prefix = before.endsWith('\n') || before === '' ? '```ts\n' : '\n```ts\n';
      const suffix = '\n```\n';
      const start = selStart + prefix.length;
      return {
        value: before + prefix + body + suffix + after,
        selectionStart: start,
        selectionEnd: start + body.length,
      };
    }
    case 'table': {
      const tpl =
        (before.endsWith('\n') || before === '' ? '' : '\n') +
        '| 模块 | 体积占用 | 说明 |\n| :--- | :---: | :--- |\n| 核心解析器 | 4.2 KB | 零依赖纯 TypeScript 实现 |\n| 主题引擎 | 1.8 KB | CSS 变量瞬时切换 |\n';
      return {
        value: before + tpl + after,
        selectionStart: selStart + tpl.length,
        selectionEnd: selStart + tpl.length,
      };
    }
    case 'hr': {
      const tpl = (before.endsWith('\n') || before === '' ? '' : '\n') + '\n---\n\n';
      return {
        value: before + tpl + after,
        selectionStart: selStart + tpl.length,
        selectionEnd: selStart + tpl.length,
      };
    }
    default:
      return {
        value: text,
        selectionStart: selStart,
        selectionEnd: selEnd,
      };
  }
}

export function handleSmartEnter(
  text: string,
  cursorPos: number
): TextEditResult | null {
  const before = text.slice(0, cursorPos);
  const after = text.slice(cursorPos);
  const lineStart = before.lastIndexOf('\n') + 1;
  const currentLine = before.slice(lineStart);

  // Task item continuation
  const taskMatch = currentLine.match(/^(\s*[-*+]\s+)\[[ xX]\]\s+(.*)$/);
  if (taskMatch) {
    if (taskMatch[2].trim() === '') {
      // Empty task item -> exit list
      const next = text.slice(0, lineStart) + '\n' + after;
      return {
        value: next,
        selectionStart: lineStart + 1,
        selectionEnd: lineStart + 1,
      };
    }
    const prefix = `\n${taskMatch[1]}[ ] `;
    return {
      value: before + prefix + after,
      selectionStart: cursorPos + prefix.length,
      selectionEnd: cursorPos + prefix.length,
    };
  }

  // Unordered list continuation
  const ulMatch = currentLine.match(/^(\s*[-*+]\s+)(.*)$/);
  if (ulMatch) {
    if (ulMatch[2].trim() === '') {
      const next = text.slice(0, lineStart) + '\n' + after;
      return {
        value: next,
        selectionStart: lineStart + 1,
        selectionEnd: lineStart + 1,
      };
    }
    const prefix = `\n${ulMatch[1]}`;
    return {
      value: before + prefix + after,
      selectionStart: cursorPos + prefix.length,
      selectionEnd: cursorPos + prefix.length,
    };
  }

  // Ordered list continuation
  const olMatch = currentLine.match(/^(\s*)(\d+)\.\s+(.*)$/);
  if (olMatch) {
    if (olMatch[3].trim() === '') {
      const next = text.slice(0, lineStart) + '\n' + after;
      return {
        value: next,
        selectionStart: lineStart + 1,
        selectionEnd: lineStart + 1,
      };
    }
    const nextNum = Number(olMatch[2]) + 1;
    const prefix = `\n${olMatch[1]}${nextNum}. `;
    return {
      value: before + prefix + after,
      selectionStart: cursorPos + prefix.length,
      selectionEnd: cursorPos + prefix.length,
    };
  }

  return null;
}

export function insertImageMarkdown(
  text: string,
  selStart: number,
  selEnd: number,
  alt: string,
  uri: string
): TextEditResult {
  const before = text.slice(0, selStart);
  const after = text.slice(selEnd);
  const safeAlt = alt.replace(/[[\]\n\r]/g, '').trim() || '图片';
  const trimmedUri = uri.trim();
  const safeUri =
    trimmedUri.startsWith('<') && trimmedUri.endsWith('>')
      ? trimmedUri
      : /[\s()]/.test(trimmedUri)
        ? `<${trimmedUri}>`
        : trimmedUri;
  const lead = before === '' || before.endsWith('\n') ? '' : '\n';
  const trail = after.startsWith('\n') ? '' : '\n';
  const snippet = `${lead}![${safeAlt}](${safeUri})${trail}`;
  const cursor = selStart + snippet.length;
  return {
    value: before + snippet + after,
    selectionStart: cursor,
    selectionEnd: cursor,
  };
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function inlineTokensToSafeHtml(
  tokens: InlineToken[],
  assets?: Record<string, string>,
  docFilePath?: string
): string {
  return tokens
    .map((tok) => {
      switch (tok.type) {
        case 'text':
          return escapeHtml(tok.value).replace(/\n/g, '<br />');
        case 'code':
          return `<code>${escapeHtml(tok.value)}</code>`;
        case 'math':
          return `<code class="md-math">${escapeHtml(tok.value)}</code>`;
        case 'footnoteRef':
          return `<sup><a href="#fn-${escapeHtml(tok.id)}" id="fnref-${escapeHtml(tok.id)}">[${escapeHtml(tok.id)}]</a></sup>`;
        case 'bold':
          return `<strong>${inlineTokensToSafeHtml(tok.children, assets, docFilePath)}</strong>`;
        case 'italic':
          return `<em>${inlineTokensToSafeHtml(tok.children, assets, docFilePath)}</em>`;
        case 'strike':
          return `<del>${inlineTokensToSafeHtml(tok.children, assets, docFilePath)}</del>`;
        case 'highlight':
          return `<mark>${inlineTokensToSafeHtml(tok.children, assets, docFilePath)}</mark>`;
        case 'commentMark':
          return inlineTokensToSafeHtml(tok.children, assets, docFilePath);
        case 'link':
          return `<a href="${escapeHtml(sanitizeUrl(tok.href))}" target="_blank" rel="noopener noreferrer">${inlineTokensToSafeHtml(tok.label, assets, docFilePath)}</a>`;
        case 'image': {
          const resolved = resolveImageSrc(tok.src, assets, docFilePath) || '#';
          return `<img src="${escapeHtml(resolved)}" alt="${escapeHtml(tok.alt)}" class="md-export-img" />`;
        }
      }
    })
    .join('');
}

export interface ListTreeNode {
  item: ListItemNode;
  children: ListTreeGroup[];
}

export interface ListTreeGroup {
  ordered: boolean;
  nodes: ListTreeNode[];
}

export function buildListTree(items: ListItemNode[]): ListTreeGroup[] {
  if (items.length === 0) return [];
  const rootGroups: ListTreeGroup[] = [];

  const pushToGroups = (groups: ListTreeGroup[], node: ListTreeNode) => {
    const lastGroup = groups[groups.length - 1];
    if (lastGroup && lastGroup.ordered === node.item.ordered) {
      lastGroup.nodes.push(node);
    } else {
      groups.push({ ordered: node.item.ordered, nodes: [node] });
    }
  };

  // Stack tracks active ancestor nodes by indent level
  const stack: Array<{ indent: number; node: ListTreeNode }> = [];

  for (const item of items) {
    const node: ListTreeNode = { item, children: [] };
    while (stack.length > 0 && stack[stack.length - 1].indent >= item.indent) {
      stack.pop();
    }
    if (stack.length === 0) {
      pushToGroups(rootGroups, node);
    } else {
      pushToGroups(stack[stack.length - 1].node.children, node);
    }
    stack.push({ indent: item.indent, node });
  }

  return rootGroups;
}

function renderListGroupsHtml(
  groups: ListTreeGroup[],
  assets?: Record<string, string>,
  docFilePath?: string,
  inlineStyled: boolean = false
): string {
  return groups
    .map((group) => {
      const tag = group.ordered ? 'ol' : 'ul';
      const itemsHtml = group.nodes
        .map((node) => {
          const item = node.item;
          const childHtml =
            node.children.length > 0
              ? renderListGroupsHtml(node.children, assets, docFilePath, inlineStyled)
              : '';
          if (item.isTask) {
            if (inlineStyled) {
              const mark = item.checked ? '☑' : '☐';
              return `<li style="list-style:none;">${mark} ${inlineTokensToSafeHtml(item.tokens, assets, docFilePath)}${childHtml}</li>`;
            }
            const checkedAttr = item.checked ? ' checked disabled' : ' disabled';
            return `<li class="task-li"><input type="checkbox"${checkedAttr} /> ${inlineTokensToSafeHtml(item.tokens, assets, docFilePath)}${childHtml}</li>`;
          }
          return `<li>${inlineTokensToSafeHtml(item.tokens, assets, docFilePath)}${childHtml}</li>`;
        })
        .join('');
      return `<${tag}>${itemsHtml}</${tag}>`;
    })
    .join('');
}

function renderMarkdownToBodyHtml(
  markdown: string,
  assets?: Record<string, string>,
  docFilePath?: string,
  inlineStyled: boolean = false
): string {
  const blocks = parseMarkdownBlocks(markdown);
  const preStyle = inlineStyled
    ? ' style="background:#f4f4f5;border:1px solid #e4e4e7;border-radius:8px;padding:14px;overflow-x:auto;font-family:monospace;font-size:13px;line-height:1.6;"'
    : '';
  const quoteStyle = inlineStyled
    ? ' style="margin:14px 0;padding:10px 16px;background:#f3f4f6;border-left:3px solid #d4d4d8;border-radius:6px;color:#52525b;"'
    : '';
  const tableStyle = inlineStyled
    ? ' style="width:100%;border-collapse:collapse;margin:14px 0;font-size:14px;"'
    : '';
  const thBaseStyle = inlineStyled
    ? 'background:#f3f4f6;border:1px solid #e4e4e7;padding:8px 12px;font-weight:600;'
    : '';
  const tdBaseStyle = inlineStyled
    ? 'border:1px solid #e4e4e7;padding:8px 12px;'
    : '';

  const renderBlocksHtml = (list: ParsedBlock[]): string =>
    list
      .map((blk) => {
        switch (blk.type) {
          case 'frontmatter':
          case 'commentStore':
            return '';
          case 'heading': {
            const idAttr = inlineStyled ? '' : ` id="${escapeHtml(blk.headingId)}"`;
            return `<h${blk.level}${idAttr}>${inlineTokensToSafeHtml(blk.tokens, assets, docFilePath)}</h${blk.level}>`;
          }
          case 'paragraph':
            return `<p>${blk.lines.map((l) => inlineTokensToSafeHtml(l, assets, docFilePath)).join('<br />')}</p>`;
          case 'code':
            return `<pre${preStyle}><code>${escapeHtml(blk.code)}</code></pre>`;
          case 'blockquote': {
            const innerHtml =
              blk.children && blk.children.length > 0
                ? renderBlocksHtml(blk.children)
                : blk.paragraphs
                    .map((p) => `<p>${inlineTokensToSafeHtml(p, assets, docFilePath)}</p>`)
                    .join('');
            return `<blockquote${quoteStyle}>${innerHtml}</blockquote>`;
          }
          case 'callout': {
            const calloutBody = blk.paragraphs
              .map((p) => `<p>${inlineTokensToSafeHtml(p, assets, docFilePath)}</p>`)
              .join('');
            if (inlineStyled) {
              return `<blockquote${quoteStyle}><p><strong>${escapeHtml(blk.title)}</strong></p>${calloutBody}</blockquote>`;
            }
            return `<div class="callout callout-${blk.variant}"><div class="callout-title">${escapeHtml(blk.title)}</div>${calloutBody}</div>`;
          }
          case 'details': {
            const body = blk.paragraphs
              .map((p) => `<p>${inlineTokensToSafeHtml(p, assets, docFilePath)}</p>`)
              .join('');
            return `<details><summary>${escapeHtml(blk.summary)}</summary>${body}</details>`;
          }
          case 'math':
            return `<pre${preStyle}><code>${escapeHtml(blk.formula)}</code></pre>`;
          case 'footnoteDef':
            return `<p id="fn-${escapeHtml(blk.footnoteId)}"><sup>[${escapeHtml(blk.footnoteId)}]</sup> ${inlineTokensToSafeHtml(blk.tokens, assets, docFilePath)}</p>`;
          case 'hr':
            return '<hr />';
          case 'list': {
            return renderListGroupsHtml(
              buildListTree(blk.items),
              assets,
              docFilePath,
              inlineStyled
            );
          }
          case 'table': {
            const ths = blk.headers
              .map((h, idx) => {
                const align = blk.alignments[idx] || 'left';
                const attr = inlineStyled
                  ? ` style="${thBaseStyle}text-align:${align};"`
                  : ` class="align-${align}"`;
                return `<th${attr}>${inlineTokensToSafeHtml(h, assets, docFilePath)}</th>`;
              })
              .join('');
            const trs = blk.rows
              .map(
                (row) =>
                  `<tr>${row
                    .map((cell, idx) => {
                      const align = blk.alignments[idx] || 'left';
                      const attr = inlineStyled
                        ? ` style="${tdBaseStyle}text-align:${align};"`
                        : ` class="align-${align}"`;
                      return `<td${attr}>${inlineTokensToSafeHtml(cell, assets, docFilePath)}</td>`;
                    })
                    .join('')}</tr>`
              )
              .join('');
            return `<table${tableStyle}><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>`;
          }
        }
      })
      .join('\n');

  return renderBlocksHtml(blocks);
}

export function exportRichTextHtml(
  markdown: string,
  assets?: Record<string, string>,
  docFilePath?: string
): string {
  const bodyHtml = renderMarkdownToBodyHtml(markdown, assets, docFilePath, true);
  return `<div style="font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif;color:#18181b;line-height:1.75;font-size:15px;">${bodyHtml}</div>`;
}

export function exportStandaloneHtml(
  title: string,
  markdown: string,
  assets?: Record<string, string>,
  docFilePath?: string
): string {
  const bodyHtml = renderMarkdownToBodyHtml(markdown, assets, docFilePath, false);

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(title)}</title>
<style>
  body { max-width: 760px; margin: 48px auto; padding: 0 24px; font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif; color: #18181b; line-height: 1.75; background: #fafafa; }
  h1, h2, h3 { line-height: 1.3; letter-spacing: -0.02em; }
  h1 { border-bottom: 1px solid #e4e4e7; padding-bottom: 10px; }
  pre { background: #f4f4f5; border: 1px solid #e4e4e7; border-radius: 10px; padding: 16px; overflow-x: auto; }
  code { font-family: "JetBrains Mono", Menlo, Consolas, monospace; font-size: 0.9em; background: #f4f4f5; padding: 2px 5px; border-radius: 4px; }
  pre code { background: none; padding: 0; }
  blockquote { margin: 16px 0; padding: 12px 18px; background: #f3f4f6; border: 1px solid #e4e4e7; border-radius: 10px; color: #52525b; }
  blockquote blockquote { margin: 10px 0 2px; padding: 10px 14px; background: #ffffff; border: 1px solid #e4e4e7; border-left: 3px solid #9ca3af; }
  blockquote > :last-child { margin-bottom: 0; }
  table { width: 100%; border-collapse: collapse; margin: 16px 0; }
  th, td { border: 1px solid #e4e4e7; padding: 8px 12px; }
  th { background: #f3f4f6; }
  .md-export-img { max-width: 100%; border-radius: 10px; margin: 12px 0; }
  .task-li { list-style: none; }
  .callout { margin: 16px 0; padding: 12px 16px; border: 1px solid #e4e4e7; border-left: 4px solid #71717a; border-radius: 10px; background: #f4f4f5; }
  .callout-title { font-weight: 600; margin-bottom: 4px; }
  .callout-note { border-left-color: #2563eb; background: #eff6ff; }
  .callout-tip { border-left-color: #16a34a; background: #f0fdf4; }
  .callout-important { border-left-color: #7c3aed; background: #f5f3ff; }
  .callout-warning { border-left-color: #d97706; background: #fffbeb; }
  .callout-caution { border-left-color: #dc2626; background: #fef2f2; }
  details { margin: 14px 0; padding: 10px 14px; border: 1px solid #e4e4e7; border-radius: 10px; background: #ffffff; }
  details summary { cursor: pointer; font-weight: 600; }
  .align-left { text-align: left; }
  .align-center { text-align: center; }
  .align-right { text-align: right; }
  @media print {
    @page { margin: 16mm; }
    body { max-width: none; margin: 0; padding: 0; background: #ffffff; }
    pre, blockquote, table, img { break-inside: avoid; }
  }
</style>
</head>
<body>
${bodyHtml}
</body>
</html>`;
}

export interface PreviewBlockMatch {
  blockId: string;
}

export function findPreviewBlockMatches(
  markdown: string,
  query: string,
  caseSensitive: boolean = false
): PreviewBlockMatch[] {
  if (!query) return [];
  const blocks = parseMarkdownBlocks(markdown);
  const out: PreviewBlockMatch[] = [];

  const pushMatchesForText = (blockId: string, text: string) => {
    const hits = findTextMatches(text, query, { caseSensitive });
    for (let i = 0; i < hits.length; i++) {
      out.push({ blockId });
    }
  };

  const scanTokens = (blockId: string, tokens: InlineToken[]) => {
    for (const tok of tokens) {
      if (tok.type === 'text' || tok.type === 'code' || tok.type === 'math') {
        pushMatchesForText(blockId, tok.value);
      } else if (tok.type === 'footnoteRef') {
        pushMatchesForText(blockId, tok.id);
      } else if (
        tok.type === 'bold' ||
        tok.type === 'italic' ||
        tok.type === 'strike' ||
        tok.type === 'highlight' ||
        tok.type === 'commentMark'
      ) {
        scanTokens(blockId, tok.children);
      } else if (tok.type === 'link') {
        scanTokens(blockId, tok.label);
      }
    }
  };

  const scanBlocks = (list: ParsedBlock[], rootBlockId?: string) => {
    for (const blk of list) {
      const targetId = rootBlockId ?? blk.id;
      switch (blk.type) {
        case 'heading':
          scanTokens(targetId, blk.tokens);
          break;
        case 'paragraph':
          blk.lines.forEach((l) => scanTokens(targetId, l));
          break;
        case 'code':
          blk.codeTokens.forEach((ct) => pushMatchesForText(targetId, ct.value));
          break;
        case 'blockquote':
          if (blk.children && blk.children.length > 0) {
            scanBlocks(blk.children, targetId);
          } else {
            blk.paragraphs.forEach((p) => scanTokens(targetId, p));
          }
          break;
        case 'callout':
          pushMatchesForText(targetId, blk.title);
          blk.paragraphs.forEach((p) => scanTokens(targetId, p));
          break;
        case 'details':
          pushMatchesForText(targetId, blk.summary);
          blk.paragraphs.forEach((p) => scanTokens(targetId, p));
          break;
        case 'math':
          pushMatchesForText(targetId, blk.formula);
          break;
        case 'footnoteDef':
          pushMatchesForText(targetId, blk.footnoteId);
          scanTokens(targetId, blk.tokens);
          break;
        case 'list':
          blk.items.forEach((it) => scanTokens(targetId, it.tokens));
          break;
        case 'table':
          blk.headers.forEach((h) => scanTokens(targetId, h));
          blk.rows.forEach((row) => row.forEach((cell) => scanTokens(targetId, cell)));
          break;
        case 'frontmatter':
          blk.entries.forEach((entry) => {
            pushMatchesForText(targetId, entry.key);
            pushMatchesForText(targetId, entry.value);
          });
          break;
      }
    }
  };
  scanBlocks(blocks);

  return out;
}

export function appendTableRow(
  markdown: string,
  startLine: number,
  endLine: number
): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  if (startLine < 0 || endLine >= lines.length || endLine < startLine) {
    return markdown;
  }
  const colCount = Math.max(1, stripTableOuterPipes(lines[startLine]).length);
  const newRow = `| ${Array.from({ length: colCount }, () => '  ').join(' | ')} |`;
  lines.splice(endLine + 1, 0, newRow);
  return lines.join('\n');
}

export function appendTableColumn(
  markdown: string,
  startLine: number,
  endLine: number
): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  if (startLine < 0 || endLine >= lines.length || endLine <= startLine) {
    return markdown;
  }
  for (let idx = startLine; idx <= endLine; idx++) {
    const trimmed = lines[idx].trim();
    const base = trimmed.endsWith('|') ? trimmed : `${trimmed}|`;
    if (idx === startLine) {
      lines[idx] = `${base} 新列 |`;
    } else if (idx === startLine + 1) {
      lines[idx] = `${base} :--- |`;
    } else {
      lines[idx] = `${base}   |`;
    }
  }
  return lines.join('\n');
}

export function navigateTableCell(
  text: string,
  cursorOffset: number,
  backward: boolean
): { selectionStart: number; selectionEnd: number } | null {
  const lineStart = text.lastIndexOf('\n', Math.max(0, cursorOffset - 1)) + 1;
  const nextNl = text.indexOf('\n', cursorOffset);
  const lineEnd = nextNl === -1 ? text.length : nextNl;
  const line = text.slice(lineStart, lineEnd);

  if (!line.trim().startsWith('|') || !line.includes('|', 1)) {
    return null;
  }

  // Find cell boundaries [innerStart, innerEnd] between pipes
  const pipeIndices: number[] = [];
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '|') pipeIndices.push(i);
  }
  if (pipeIndices.length < 2) return null;

  const cells: Array<{ start: number; end: number }> = [];
  for (let p = 0; p < pipeIndices.length - 1; p++) {
    const rawStart = pipeIndices[p] + 1;
    const rawEnd = pipeIndices[p + 1];
    const slice = line.slice(rawStart, rawEnd);
    const leadWs = slice.match(/^\s*/)?.[0].length ?? 0;
    const trailWs = slice.match(/\s*$/)?.[0].length ?? 0;
    const innerStart = lineStart + Math.min(rawEnd, rawStart + leadWs);
    const innerEnd = lineStart + Math.max(rawStart + leadWs, rawEnd - trailWs);
    cells.push({ start: innerStart, end: innerEnd });
  }
  if (cells.length === 0) return null;

  const relCol = cursorOffset - lineStart;
  let curCellIdx = cells.findIndex(
    (c) => cursorOffset >= c.start - 1 && cursorOffset <= c.end + 1
  );
  if (curCellIdx === -1) {
    curCellIdx = pipeIndices.findIndex((p, idx) => idx > 0 && relCol <= p) - 1;
    if (curCellIdx < 0) curCellIdx = 0;
  }

  const targetIdx = curCellIdx + (backward ? -1 : 1);
  if (targetIdx >= 0 && targetIdx < cells.length) {
    return { selectionStart: cells[targetIdx].start, selectionEnd: cells[targetIdx].end };
  }

  // Jump across table rows when at start/end of row
  if (!backward && nextNl !== -1) {
    const nextLineEndIdx = text.indexOf('\n', nextNl + 1);
    const nextLine = text.slice(
      nextNl + 1,
      nextLineEndIdx === -1 ? text.length : nextLineEndIdx
    );
    if (nextLine.trim().startsWith('|')) {
      if (isTableSeparatorLine(nextLine)) {
        const afterSepNl = text.indexOf('\n', nextNl + 1);
        if (afterSepNl !== -1) {
          return navigateTableCell(text, afterSepNl + 2, false);
        }
      } else {
        return navigateTableCell(text, nextNl + 2, false);
      }
    }
  }
  if (backward && lineStart > 0) {
    const prevLineEnd = lineStart - 1;
    const prevLineStart = text.lastIndexOf('\n', Math.max(0, prevLineEnd - 1)) + 1;
    const prevLine = text.slice(prevLineStart, prevLineEnd);
    if (prevLine.trim().startsWith('|')) {
      if (isTableSeparatorLine(prevLine) && prevLineStart > 0) {
        return navigateTableCell(text, prevLineStart - 1, true);
      }
      return navigateTableCell(text, prevLineEnd - 1, true);
    }
  }

  return null;
}

export function isRelativeMarkdownHref(href: string): boolean {
  const trimmed = href.trim();
  if (!trimmed || trimmed.startsWith('#')) return false;
  if (/^[a-zA-Z][a-zA-Z\d+.-]*:/.test(trimmed)) return false;
  const clean = trimmed.split(/[?#]/)[0];
  return /\.(md|markdown|txt)$/i.test(clean);
}

export function deriveDocumentFileStem(title: string, content: string): string {
  const cleanTitle = title.trim();
  const isGenericTitle =
    !cleanTitle ||
    cleanTitle === '无标题' ||
    /^新文稿(?:\s+\d+)?$/.test(cleanTitle);

  let candidate = cleanTitle;
  if (isGenericTitle) {
    const headings = extractHeadings(content);
    const firstHeading = headings.find((h) => {
      const t = h.text.trim();
      return t && t !== '无标题' && !/^新文稿(?:\s+\d+)?$/.test(t);
    });
    if (firstHeading) {
      candidate = firstHeading.text.trim();
    }
  }

  const sanitized = candidate
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\.+$/, '')
    .trim()
    .slice(0, 60);

  return sanitized || '新文稿';
}

export function resolveRelativeMarkdownPath(
  baseFilePath: string,
  href: string
): string | null {
  const trimmedBase = baseFilePath.trim();
  if (!trimmedBase) return null;
  const cleanHref = decodeURIComponent(href.trim().split(/[?#]/)[0]);
  if (!cleanHref) return null;

  const isWin = trimmedBase.includes('\\') || /^[a-zA-Z]:/.test(trimmedBase);
  const sep = isWin ? '\\' : '/';
  const normBase = trimmedBase.replace(/\\/g, '/');
  const lastSlash = normBase.lastIndexOf('/');
  const baseDir = lastSlash >= 0 ? normBase.slice(0, lastSlash) : '';

  const combined = cleanHref.startsWith('/')
    ? cleanHref
    : baseDir
      ? `${baseDir}/${cleanHref}`
      : cleanHref;

  const parts = combined.split('/');
  const stack: string[] = [];
  let drivePrefix = '';
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (i === 0 && /^[a-zA-Z]:$/.test(p)) {
      drivePrefix = p;
      continue;
    }
    if (!p || p === '.') continue;
    if (p === '..') {
      if (stack.length > 0 && stack[stack.length - 1] !== '..') {
        stack.pop();
      }
      continue;
    }
    stack.push(p);
  }

  if (drivePrefix) {
    return `${drivePrefix}${sep}${stack.join(sep)}`;
  }
  const leading = combined.startsWith('/') ? '/' : '';
  return `${leading}${stack.join(sep)}`;
}

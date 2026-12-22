import { isEnglishLanguage } from '../i18n';
import type { MarkdownDocument } from '../types/editor';
import { getDocumentKind, isStructuredTextFileName } from './docType';

export interface MarkdownFormatOptions {
  /** Whether to align GFM table columns using CJK-aware display width (default: true). */
  alignTables?: boolean;
  /** Whether to add half-width spaces between CJK and Latin/numeric text (default: true). */
  panguSpacing?: boolean;
  /** Whether to renumber ordered list items sequentially per indent level (default: true). */
  renumberOrderedLists?: boolean;
  /** Whether to normalize `*` / `+` unordered list bullets to `-` (default: true). */
  normalizeBullets?: boolean;
}

export interface MarkdownFormatStats {
  headingsFixed: number;
  listsFixed: number;
  listsNormalized: number;
  quotesFixed: number;
  tablesAligned: number;
  rulesNormalized: number;
  blankLinesCollapsed: number;
  blankLinesNormalized: number;
  panguSpacesAdded: number;
  spacingAdjusted: number;
  trailingSpacesTrimmed: number;
  totalChanges: number;
}

export interface MarkdownFormatResult {
  formatted: string;
  changed: boolean;
  stats: MarkdownFormatStats;
  summary: string;
}

/**
 * Strictly determines whether a document is a real Markdown document eligible
 * for Markdown formatting & the Markdown body context menu.
 * Excludes JSON, YAML, TOML, INI, LOG structured text files as well as binary/rich formats.
 */
export function isFormattableMarkdownDoc(
  doc?: Pick<MarkdownDocument, 'docKind' | 'filePath' | 'title'> | null
): boolean {
  if (!doc) return false;
  if (getDocumentKind(doc) !== 'markdown') return false;
  if (isStructuredTextFileName(doc.filePath || doc.title)) return false;
  return true;
}

/**
 * Computes terminal/monospace display width of a string (CJK wide characters = 2, others = 1).
 */
export function getDisplayWidth(text: string): number {
  let width = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    if (
      (cp >= 0x1100 && cp <= 0x115f) || // Hangul Jamo
      (cp >= 0x2e80 && cp <= 0xa4cf) || // CJK Radicals, Ideographs, Hiragana, Katakana, Bopomofo, Yi
      (cp >= 0xac00 && cp <= 0xd7a3) || // Hangul Syllables
      (cp >= 0xf900 && cp <= 0xfaff) || // CJK Compatibility Ideographs
      (cp >= 0xfe10 && cp <= 0xfe19) || // Vertical forms
      (cp >= 0xfe30 && cp <= 0xfe6f) || // CJK Compatibility Forms
      (cp >= 0xff00 && cp <= 0xff60) || // Fullwidth Forms
      (cp >= 0xffe0 && cp <= 0xffe6) || // Fullwidth signs
      (cp >= 0x20000 && cp <= 0x2fffd) || // CJK Extension B-F
      (cp >= 0x30000 && cp <= 0x3fffd) || // CJK Extension G+
      (cp >= 0x1f300 && cp <= 0x1faff) // Common Emoji
    ) {
      width += 2;
    } else if (cp === 0x200d || (cp >= 0xfe00 && cp <= 0xfe0f)) {
      width += 0;
    } else {
      width += 1;
    }
  }
  return width;
}

const CJK_CHAR_CLASS =
  '\\u2e80-\\u2eff\\u2f00-\\u2fdf\\u3040-\\u309f\\u30a0-\\u30ff\\u3100-\\u312f\\u3400-\\u4dbf\\u4e00-\\u9fff\\uf900-\\ufaff\\uac00-\\ud7af';
const CJK_BEFORE_ANS_RE = new RegExp(`([${CJK_CHAR_CLASS}])([A-Za-z0-9@#])`, 'g');
const ANS_BEFORE_CJK_RE = new RegExp(`([A-Za-z0-9%])([${CJK_CHAR_CLASS}])`, 'g');

/**
 * Splits a single Markdown line into protected spans (inline code, math, links/images,
 * wikilinks, autolinks, HTML tags) and plain text segments so inline transforms never
 * corrupt URLs, code, or formulas.
 */
function transformInlineTextOutsideProtectedSpans(
  line: string,
  transformPlain: (plain: string) => string
): string {
  let out = '';
  let i = 0;
  let plainStart = 0;
  const len = line.length;

  const flushPlain = (endIdx: number) => {
    if (endIdx > plainStart) {
      out += transformPlain(line.slice(plainStart, endIdx));
    }
  };

  while (i < len) {
    const ch = line[i];

    // Escaped character
    if (ch === '\\' && i + 1 < len) {
      i += 2;
      continue;
    }

    // Inline code span (supports multi-backtick fences)
    if (ch === '`') {
      let tickLen = 1;
      while (i + tickLen < len && line[i + tickLen] === '`') tickLen += 1;
      const closeIdx = findClosingTicks(line, i + tickLen, tickLen);
      if (closeIdx !== -1) {
        flushPlain(i);
        out += line.slice(i, closeIdx + tickLen);
        i = closeIdx + tickLen;
        plainStart = i;
        continue;
      }
    }

    // Inline math $...$ (skip $$)
    if (ch === '$' && line[i + 1] !== '$' && line[i + 1] !== ' ' && i + 1 < len) {
      let j = i + 1;
      while (j < len) {
        if (line[j] === '\\' && j + 1 < len) {
          j += 2;
          continue;
        }
        if (line[j] === '$' && line[j - 1] !== ' ') {
          flushPlain(i);
          out += line.slice(i, j + 1);
          i = j + 1;
          plainStart = i;
          break;
        }
        j += 1;
      }
      if (j < len && plainStart === i) continue;
    }

    // WikiLink [[...]]
    if (ch === '[' && line[i + 1] === '[') {
      const closeIdx = line.indexOf(']]', i + 2);
      if (closeIdx !== -1) {
        flushPlain(i);
        out += line.slice(i, closeIdx + 2);
        i = closeIdx + 2;
        plainStart = i;
        continue;
      }
    }

    // Markdown image/link destination (...): protect the URL part only, transform label if desired
    if ((ch === '!' && line[i + 1] === '[') || ch === '[') {
      const labelStart = ch === '!' ? i + 2 : i + 1;
      const labelEnd = findMatchingBracket(line, labelStart - 1);
      if (labelEnd !== -1 && line[labelEnd + 1] === '(') {
        const parenEnd = findMatchingParen(line, labelEnd + 1);
        if (parenEnd !== -1) {
          // Only protect destination URL (leave label plain text processed via flushPlain)
          if (ch === '!') {
            // For images, protect the entire ![alt](url) to keep alt/src intact
            flushPlain(i);
            out += line.slice(i, parenEnd + 1);
            i = parenEnd + 1;
            plainStart = i;
            continue;
          }
          flushPlain(labelEnd + 1);
          out += line.slice(labelEnd + 1, parenEnd + 1);
          i = parenEnd + 1;
          plainStart = i;
          continue;
        }
      }
    }

    // Autolink or inline HTML tag <...>
    if (ch === '<') {
      const closeIdx = line.indexOf('>', i + 1);
      if (closeIdx !== -1) {
        const inside = line.slice(i + 1, closeIdx);
        if (/^(?:https?:\/\/|mailto:|\/?[A-Za-z][A-Za-z0-9-]*(?:\s|>|$))/i.test(inside)) {
          flushPlain(i);
          out += line.slice(i, closeIdx + 1);
          i = closeIdx + 1;
          plainStart = i;
          continue;
        }
      }
    }

    // Bare URL https://... or http://...
    if (
      (ch === 'h' || ch === 'H') &&
      /^https?:\/\/[^\s)>\]]+/i.test(line.slice(i))
    ) {
      const urlMatch = line.slice(i).match(/^https?:\/\/[^\s)>\]]+/i);
      if (urlMatch) {
        flushPlain(i);
        out += urlMatch[0];
        i += urlMatch[0].length;
        plainStart = i;
        continue;
      }
    }

    i += 1;
  }

  flushPlain(len);
  return out;
}

function findClosingTicks(text: string, start: number, tickLen: number): number {
  let i = start;
  while (i < text.length) {
    if (text[i] === '\\' && i + 1 < text.length) {
      i += 2;
      continue;
    }
    if (text[i] === '`') {
      let run = 1;
      while (i + run < text.length && text[i + run] === '`') run += 1;
      if (run === tickLen) return i;
      i += run;
      continue;
    }
    i += 1;
  }
  return -1;
}

function findMatchingBracket(text: string, openIdx: number): number {
  let depth = 0;
  for (let i = openIdx; i < text.length; i++) {
    if (text[i] === '\\' && i + 1 < text.length) {
      i += 1;
      continue;
    }
    if (text[i] === '[') depth += 1;
    else if (text[i] === ']') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function findMatchingParen(text: string, openIdx: number): number {
  let depth = 0;
  for (let i = openIdx; i < text.length; i++) {
    if (text[i] === '\\' && i + 1 < text.length) {
      i += 1;
      continue;
    }
    if (text[i] === '(') depth += 1;
    else if (text[i] === ')') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function applyPanguToLine(line: string): { text: string; added: number } {
  let added = 0;
  const text = transformInlineTextOutsideProtectedSpans(line, (plain) => {
    let next = plain.replace(CJK_BEFORE_ANS_RE, (_m, a: string, b: string) => {
      added += 1;
      return `${a} ${b}`;
    });
    next = next.replace(ANS_BEFORE_CJK_RE, (_m, a: string, b: string) => {
      added += 1;
      return `${a} ${b}`;
    });
    return next;
  });
  return { text, added };
}

/**
 * Applies Pangu CJK/Latin spacing while preserving inline code, math, URLs,
 * wikilinks, and HTML tags untouched.
 */
export function applyPanguSpacingLine(line: string): { text: string; adjustments: number } {
  if (!line) return { text: line, adjustments: 0 };
  const res = applyPanguToLine(line);
  return { text: res.text, adjustments: res.added };
}

function isHorizontalRuleLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  return /^(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/.test(trimmed);
}

function parseFenceOpen(line: string): { marker: '`' | '~'; length: number } | null {
  const match = line.match(/^\s{0,3}(`{3,}|~{3,})/);
  if (!match) return null;
  const marker = match[1][0] as '`' | '~';
  return { marker, length: match[1].length };
}

function isFenceClose(line: string, marker: '`' | '~', minLen: number): boolean {
  const re = new RegExp(`^\\s{0,3}${marker === '`' ? '`' : '~'}{${minLen},}\\s*$`);
  return re.test(line);
}

/**
 * Splits a Markdown table row into trimmed cells while preserving escaped pipes `\|`
 * and pipes inside inline code spans.
 */
function splitTableCells(line: string): string[] | null {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return null;

  let inner = trimmed;
  if (inner.startsWith('|')) inner = inner.slice(1);
  if (inner.endsWith('|') && !inner.endsWith('\\|')) inner = inner.slice(0, -1);

  const cells: string[] = [];
  let current = '';
  let inTicks = 0;

  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch === '\\' && i + 1 < inner.length) {
      current += ch + inner[i + 1];
      i += 1;
      continue;
    }
    if (ch === '`') {
      let run = 1;
      while (i + run < inner.length && inner[i + run] === '`') run += 1;
      if (inTicks === 0) inTicks = run;
      else if (inTicks === run) inTicks = 0;
      current += '`'.repeat(run);
      i += run - 1;
      continue;
    }
    if (ch === '|' && inTicks === 0) {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells.length >= 2 ? cells : null;
}

type TableAlignKind = 'none' | 'left' | 'center' | 'right';

function parseSeparatorRow(line: string): TableAlignKind[] | null {
  const cells = splitTableCells(line);
  if (!cells) return null;
  const aligns: TableAlignKind[] = [];
  for (const cell of cells) {
    if (!/^:?-{1,}:?$/.test(cell)) return null;
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    if (left && right) aligns.push('center');
    else if (left) aligns.push('left');
    else if (right) aligns.push('right');
    else aligns.push('none');
  }
  return aligns;
}

function formatTableBlock(lines: string[], panguSpacing: boolean): { lines: string[]; changed: boolean; panguAdded: number } {
  if (lines.length < 2) return { lines, changed: false, panguAdded: 0 };
  const aligns = parseSeparatorRow(lines[1]);
  const headerCells = splitTableCells(lines[0]);
  if (!aligns || !headerCells || headerCells.length !== aligns.length) {
    return { lines, changed: false, panguAdded: 0 };
  }

  const colCount = aligns.length;
  let panguAdded = 0;

  const normalizeCells = (rawCells: string[]) => {
    const padded = Array.from({ length: colCount }, (_, idx) => {
      const val = rawCells[idx] ?? '';
      if (!panguSpacing || !val) return val;
      const res = applyPanguToLine(val);
      panguAdded += res.added;
      return res.text;
    });
    return padded;
  };

  const rows: string[][] = [normalizeCells(headerCells)];
  for (let r = 2; r < lines.length; r++) {
    const bodyCells = splitTableCells(lines[r]);
    if (!bodyCells) return { lines, changed: false, panguAdded: 0 };
    rows.push(normalizeCells(bodyCells));
  }

  const colWidths = aligns.map((align, colIdx) => {
    const minW = align === 'center' ? 5 : align === 'none' ? 3 : 4;
    let maxW = minW;
    for (const row of rows) {
      maxW = Math.max(maxW, getDisplayWidth(row[colIdx]));
    }
    return maxW;
  });

  const formatDataRow = (row: string[]) =>
    `| ${row
      .map((cell, idx) => {
        const pad = Math.max(0, colWidths[idx] - getDisplayWidth(cell));
        const align = aligns[idx];
        if (align === 'right') return `${' '.repeat(pad)}${cell}`;
        if (align === 'center') {
          const leftPad = Math.floor(pad / 2);
          const rightPad = pad - leftPad;
          return `${' '.repeat(leftPad)}${cell}${' '.repeat(rightPad)}`;
        }
        return `${cell}${' '.repeat(pad)}`;
      })
      .join(' | ')} |`;

  const formatSepRow = () =>
    `| ${aligns
      .map((align, idx) => {
        const w = colWidths[idx];
        if (align === 'center') return `:${'-'.repeat(Math.max(3, w - 2))}:`;
        if (align === 'left') return `:${'-'.repeat(Math.max(2, w - 1))}`;
        if (align === 'right') return `${'-'.repeat(Math.max(2, w - 1))}:`;
        return '-'.repeat(Math.max(3, w));
      })
      .join(' | ')} |`;

  const formattedLines = [
    formatDataRow(rows[0]),
    formatSepRow(),
    ...rows.slice(1).map(formatDataRow),
  ];

  const changed =
    formattedLines.length !== lines.length ||
    formattedLines.some((l, idx) => l !== lines[idx]);

  return { lines: formattedLines, changed, panguAdded };
}

function isListItemLine(line: string): boolean {
  return /^\s*(?:[-*+]\s+|\d+[.)]\s+)/.test(line);
}

function isHeadingLine(line: string): boolean {
  return /^#{1,6}\s+/.test(line);
}

function isTableBlockCandidate(lines: string[], startIdx: number): number {
  if (startIdx + 1 >= lines.length) return 0;
  if (!parseSeparatorRow(lines[startIdx + 1])) return 0;
  const header = splitTableCells(lines[startIdx]);
  const sep = parseSeparatorRow(lines[startIdx + 1]);
  if (!header || !sep || header.length !== sep.length) return 0;
  let end = startIdx + 2;
  while (end < lines.length && lines[end].trim() && lines[end].includes('|')) {
    if (!splitTableCells(lines[end])) break;
    end += 1;
  }
  return end - startIdx;
}

/**
 * Formats a Markdown document cleanly with zero external dependencies while preserving
 * YAML frontmatter, fenced code blocks, math blocks, HTML comments, inline code, URLs,
 * and WikiLinks verbatim.
 */
export function formatMarkdownDocument(
  source: string,
  options: MarkdownFormatOptions = {}
): MarkdownFormatResult {
  const alignTables = options.alignTables ?? true;
  const panguSpacing = options.panguSpacing ?? true;
  const renumberOrderedLists = options.renumberOrderedLists ?? true;
  const normalizeBullets = options.normalizeBullets ?? true;

  const stats: MarkdownFormatStats = {
    headingsFixed: 0,
    listsFixed: 0,
    listsNormalized: 0,
    quotesFixed: 0,
    tablesAligned: 0,
    rulesNormalized: 0,
    blankLinesCollapsed: 0,
    blankLinesNormalized: 0,
    panguSpacesAdded: 0,
    spacingAdjusted: 0,
    trailingSpacesTrimmed: 0,
    totalChanges: 0,
  };

  if (!source) {
    return { formatted: '', changed: false, stats, summary: '当前文档格式已很规整，无需调整' };
  }

  const hadTrailingNewline = /(?:\r\n|\r|\n)$/.test(source);

  const normalizedNewlines = source.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rawLines = normalizedNewlines.split('\n');
  const out: string[] = [];

  let i = 0;
  let frontmatterEndIdx = -1;

  // 1. Preserve YAML Frontmatter verbatim
  if (rawLines[0]?.trim() === '---') {
    let closeIdx = -1;
    for (let j = 1; j < rawLines.length; j++) {
      if (rawLines[j].trim() === '---' || rawLines[j].trim() === '...') {
        closeIdx = j;
        break;
      }
    }
    if (closeIdx !== -1) {
      for (let j = 0; j <= closeIdx; j++) {
        out.push(rawLines[j]);
      }
      frontmatterEndIdx = closeIdx;
      i = closeIdx + 1;
    }
  }

  // Track ordered list counters per indentation level
  const orderedCounters = new Map<number, number>();
  const clearOrderedFromIndent = (indentLen: number) => {
    for (const key of Array.from(orderedCounters.keys())) {
      if (key > indentLen) orderedCounters.delete(key);
    }
  };

  let inFence: { marker: '`' | '~'; length: number } | null = null;
  let inMathBlock = false;
  let inHtmlComment = false;

  while (i < rawLines.length) {
    const rawLine = rawLines[i];

    // Inside fenced code block: preserve verbatim
    if (inFence) {
      out.push(rawLine);
      if (isFenceClose(rawLine, inFence.marker, inFence.length)) {
        inFence = null;
      }
      i += 1;
      continue;
    }

    // Inside $$ math block: preserve verbatim
    if (inMathBlock) {
      out.push(rawLine);
      if (rawLine.trim() === '$$') {
        inMathBlock = false;
      }
      i += 1;
      continue;
    }

    // Inside HTML comment block: preserve verbatim
    if (inHtmlComment) {
      out.push(rawLine);
      if (rawLine.includes('-->')) {
        inHtmlComment = false;
      }
      i += 1;
      continue;
    }

    // Opening fenced code block
    const fenceOpen = parseFenceOpen(rawLine);
    if (fenceOpen) {
      orderedCounters.clear();
      inFence = fenceOpen;
      out.push(rawLine);
      i += 1;
      continue;
    }

    // Opening $$ math block
    if (rawLine.trim() === '$$') {
      orderedCounters.clear();
      inMathBlock = true;
      out.push(rawLine.trim());
      i += 1;
      continue;
    }

    // Opening multi-line HTML comment
    if (rawLine.trimStart().startsWith('<!--') && !rawLine.includes('-->')) {
      orderedCounters.clear();
      inHtmlComment = true;
      out.push(rawLine);
      i += 1;
      continue;
    }

    // Blank line handling
    if (rawLine.trim() === '') {
      // Collapse consecutive blank lines later; push single blank
      if (out.length > 0 && out[out.length - 1] !== '') {
        out.push('');
      } else {
        stats.blankLinesCollapsed += 1;
      }
      i += 1;
      continue;
    }

    // GFM Table block
    const tableLen = isTableBlockCandidate(rawLines, i);
    if (tableLen > 0) {
      orderedCounters.clear();
      const slice = rawLines.slice(i, i + tableLen).map((l) => l.replace(/[ \t]+$/, ''));
      if (alignTables) {
        const tableRes = formatTableBlock(slice, panguSpacing);
        if (tableRes.changed) stats.tablesAligned += 1;
        stats.panguSpacesAdded += tableRes.panguAdded;
        out.push(...tableRes.lines);
      } else {
        out.push(...slice);
      }
      i += tableLen;
      continue;
    }

    // Trim trailing spaces
    let line = rawLine.replace(/[ \t]+$/, '');
    if (line.length !== rawLine.length) {
      stats.trailingSpacesTrimmed += 1;
    }

    // ATX Heading (fix missing space `#标题`, remove trailing decorative `#`, preserve single-word `#tag`)
    const headingMatch = line.match(/^\s{0,3}(#{1,6})(?!#)(\s*)(.*)$/);
    const isSingleHashtagToken =
      headingMatch !== null &&
      headingMatch[1] === '#' &&
      headingMatch[2] === '' &&
      /^[A-Za-z0-9_-]+$/.test(headingMatch[3]);
    if (headingMatch && !isSingleHashtagToken) {
      orderedCounters.clear();
      const hashes = headingMatch[1];
      let body = headingMatch[3].trim();
      // Remove optional closing hashes (e.g. `## Title ##`)
      body = body.replace(/\s+#+\s*$/, '').trim();
      if (panguSpacing && body) {
        const pRes = applyPanguToLine(body);
        body = pRes.text;
        stats.panguSpacesAdded += pRes.added;
      }
      const nextLine = body ? `${hashes} ${body}` : hashes;
      if (nextLine !== rawLine.replace(/[ \t]+$/, '')) {
        stats.headingsFixed += 1;
      }
      out.push(nextLine);
      i += 1;
      continue;
    }

    // Horizontal rule (must check before unordered list!)
    if (isHorizontalRuleLine(line)) {
      orderedCounters.clear();
      if (line.trim() !== '---') {
        stats.rulesNormalized += 1;
      }
      out.push('---');
      i += 1;
      continue;
    }

    // Blockquote (`>引用` -> `> 引用`, preserve nested `>>` and callouts)
    const quoteMatch = line.match(/^(\s*(?:>\s*)+)(.*)$/);
    if (quoteMatch) {
      orderedCounters.clear();
      const rawPrefix = quoteMatch[1];
      const depth = (rawPrefix.match(/>/g) || []).length;
      const leadingIndent = (line.match(/^\s*/) || [''])[0];
      let rest = quoteMatch[2].replace(/^\s+/, '');
      if (panguSpacing && rest && !/^\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]$/i.test(rest)) {
        const pRes = applyPanguToLine(rest);
        rest = pRes.text;
        stats.panguSpacesAdded += pRes.added;
      }
      const normalizedPrefix = `${leadingIndent}${'> '.repeat(depth)}`;
      const nextLine = rest ? `${normalizedPrefix}${rest}` : normalizedPrefix.trimEnd();
      if (nextLine !== line) {
        stats.quotesFixed += 1;
      }
      out.push(nextLine);
      i += 1;
      continue;
    }

    // Unordered list item (`*`/`+` -> `-`, fix missing space `-项目`, preserve tasks)
    const ulMatch = line.match(/^(\s*)([-*+])(\s*)(.*)$/);
    if (ulMatch) {
      const indent = ulMatch[1];
      const marker = ulMatch[2];
      const gap = ulMatch[3];
      const restRaw = ulMatch[4];
      const isTaskNoSpace =
        gap === '' && marker === '-' && /^\[[ xX]\](?:\s|[^\s]|$)/.test(restRaw);
      const shouldFixMissingSpace =
        gap === '' &&
        restRaw.length > 0 &&
        marker === '-' &&
        !restRaw.startsWith('-') &&
        !/^\d/.test(restRaw) && // keep negative numbers like `-10`
        !(restRaw.startsWith('[') && !isTaskNoSpace);

      if (gap !== '' || shouldFixMissingSpace || isTaskNoSpace) {
        clearOrderedFromIndent(indent.length);
        const nextMarker = normalizeBullets ? '-' : marker;
        let rest = restRaw;
        // Normalize task checkbox `- [X]` -> `- [x]` and ensure space after `]`
        const taskMatch = rest.match(/^\[([ xX])\](.*)$/);
        if (taskMatch) {
          const check = taskMatch[1].toLowerCase() === 'x' ? 'x' : ' ';
          let taskBody = taskMatch[2].replace(/^\s+/, '');
          if (panguSpacing && taskBody) {
            const pRes = applyPanguToLine(taskBody);
            taskBody = pRes.text;
            stats.panguSpacesAdded += pRes.added;
          }
          rest = taskBody ? `[${check}] ${taskBody}` : `[${check}]`;
        } else if (panguSpacing && rest) {
          const pRes = applyPanguToLine(rest);
          rest = pRes.text;
          stats.panguSpacesAdded += pRes.added;
        }
        const nextLine = rest ? `${indent}${nextMarker} ${rest}` : `${indent}${nextMarker}`;
        if (nextLine !== line) {
          stats.listsFixed += 1;
        }
        out.push(nextLine);
        i += 1;
        continue;
      }
    }

    // Ordered list item (`1.项目` -> `1. 项目`, sequential renumbering)
    const olMatch = line.match(/^(\s*)(\d+)([.)])(\s+)(.*)$/);
    if (olMatch) {
      const indent = olMatch[1];
      const indentLen = indent.length;
      const rawNum = Number(olMatch[2]);
      let rest = olMatch[5];
      clearOrderedFromIndent(indentLen);
      const prevCount = orderedCounters.get(indentLen);
      const nextNum = renumberOrderedLists ? (prevCount ?? 0) + 1 : rawNum;
      orderedCounters.set(indentLen, nextNum);
      if (panguSpacing && rest) {
        const pRes = applyPanguToLine(rest);
        rest = pRes.text;
        stats.panguSpacesAdded += pRes.added;
      }
      const nextLine = `${indent}${nextNum}. ${rest}`;
      if (nextLine !== line) {
        stats.listsFixed += 1;
      }
      out.push(nextLine);
      i += 1;
      continue;
    }

    // Plain paragraph line
    if (!isListItemLine(line) && !/^\s{2,}/.test(line)) {
      orderedCounters.clear();
    }
    if (panguSpacing) {
      const pRes = applyPanguToLine(line);
      line = pRes.text;
      stats.panguSpacesAdded += pRes.added;
    }
    out.push(line);
    i += 1;
  }

  // Ensure blank lines around ATX headings (outside code/frontmatter/math blocks)
  const spaced: string[] = [];
  let inSpacedFence: { marker: '`' | '~'; length: number } | null = null;
  let inSpacedMath = false;

  for (let idx = 0; idx < out.length; idx++) {
    const cur = out[idx];

    if (idx <= frontmatterEndIdx) {
      spaced.push(cur);
      if (idx === frontmatterEndIdx) {
        const next = out[idx + 1];
        if (next !== undefined && next !== '') {
          spaced.push('');
        }
      }
      continue;
    }

    if (inSpacedFence) {
      spaced.push(cur);
      if (isFenceClose(cur, inSpacedFence.marker, inSpacedFence.length)) {
        inSpacedFence = null;
      }
      continue;
    }
    if (inSpacedMath) {
      spaced.push(cur);
      if (cur.trim() === '$$') inSpacedMath = false;
      continue;
    }

    const fenceOpen = parseFenceOpen(cur);
    if (fenceOpen) {
      inSpacedFence = fenceOpen;
      spaced.push(cur);
      continue;
    }
    if (cur.trim() === '$$') {
      inSpacedMath = true;
      spaced.push(cur);
      continue;
    }

    if (isHeadingLine(cur)) {
      if (spaced.length > 0 && spaced[spaced.length - 1] !== '') {
        spaced.push('');
        stats.blankLinesCollapsed += 1;
      }
      spaced.push(cur);
      const next = out[idx + 1];
      if (next !== undefined && next !== '') {
        spaced.push('');
        stats.blankLinesCollapsed += 1;
      }
      continue;
    }

    if (cur === '' && spaced.length > 0 && spaced[spaced.length - 1] === '') {
      stats.blankLinesCollapsed += 1;
      continue;
    }
    spaced.push(cur);
  }

  // Trim trailing blank lines; preserve original trailing newline style
  while (spaced.length > 0 && spaced[spaced.length - 1] === '') {
    spaced.pop();
  }

  const joined = spaced.join('\n');
  const formatted =
    spaced.length > 0 ? (hadTrailingNewline ? `${joined}\n` : joined) : '';
  const changed = formatted !== source;
  stats.listsNormalized = stats.listsFixed;
  stats.blankLinesNormalized = stats.blankLinesCollapsed;
  stats.spacingAdjusted = stats.panguSpacesAdded;
  stats.totalChanges =
    stats.headingsFixed +
    stats.listsFixed +
    stats.quotesFixed +
    stats.tablesAligned +
    stats.rulesNormalized +
    stats.blankLinesCollapsed +
    stats.panguSpacesAdded +
    stats.trailingSpacesTrimmed;

  if (changed && stats.totalChanges === 0) {
    stats.totalChanges = 1;
  }

  const summary = changed
    ? summarizeFormatStats(stats)
    : isEnglishLanguage()
      ? 'Document is already well-formatted'
      : '当前文档格式已很规整，无需调整';

  return { formatted, changed, stats, summary };
}

/**
 * Generates a concise bilingual summary string of what changed during formatting.
 */
export function summarizeFormatStats(stats: MarkdownFormatStats): string {
  const en = isEnglishLanguage();
  const parts: string[] = [];
  if (stats.headingsFixed > 0)
    parts.push(en ? `${stats.headingsFixed} headings` : `规范 ${stats.headingsFixed} 处标题`);
  if (stats.tablesAligned > 0)
    parts.push(en ? `${stats.tablesAligned} tables` : `对齐 ${stats.tablesAligned} 个表格`);
  if (stats.listsFixed > 0)
    parts.push(en ? `${stats.listsFixed} list items` : `整理 ${stats.listsFixed} 项列表`);
  if (stats.quotesFixed > 0)
    parts.push(en ? `${stats.quotesFixed} quotes` : `规范 ${stats.quotesFixed} 处引用`);
  if (stats.rulesNormalized > 0)
    parts.push(en ? `${stats.rulesNormalized} rules` : `统一 ${stats.rulesNormalized} 条分割线`);
  if (stats.panguSpacesAdded > 0)
    parts.push(en ? `${stats.panguSpacesAdded} CJK spaces` : `补全 ${stats.panguSpacesAdded} 处中英文空格`);
  if (stats.blankLinesCollapsed > 0)
    parts.push(en ? `${stats.blankLinesCollapsed} blank lines` : `调整 ${stats.blankLinesCollapsed} 处空行`);
  if (parts.length === 0) {
    return en ? 'Formatted document spacing & line breaks' : '已整理文档格式与换行';
  }
  return en
    ? `Formatted: ${parts.slice(0, 3).join(', ')}`
    : `已整理：${parts.slice(0, 3).join('、')}`;
}

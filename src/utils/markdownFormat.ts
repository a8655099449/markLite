import type { MarkdownDocument } from '../types/editor';
import { getDocumentKind, isStructuredTextFileName } from './docType';

export interface MarkdownFormatOptions {
  alignTables?: boolean;
  panguSpacing?: boolean;
}

export interface MarkdownFormatStats {
  tablesAligned: number;
  spacingAdjusted: number;
  headingsFixed: number;
  listsNormalized: number;
  blankLinesNormalized: number;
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

const CJK_CLASS = '\\u4e00-\\u9fff\\u3400-\\u4dbf\\uf900-\\ufaff';
const CJK_THEN_ALNUM = new RegExp(`([${CJK_CLASS}])([A-Za-z0-9])`, 'g');
const ALNUM_THEN_CJK = new RegExp(`([A-Za-z0-9])([${CJK_CLASS}])`, 'g');

function applyPanguToPlainText(text: string): { text: string; adjustments: number } {
  let adjustments = 0;
  let next = text.replace(CJK_THEN_ALNUM, (_, cjk: string, alnum: string) => {
    adjustments += 1;
    return `${cjk} ${alnum}`;
  });
  next = next.replace(ALNUM_THEN_CJK, (_, alnum: string, cjk: string) => {
    adjustments += 1;
    return `${alnum} ${cjk}`;
  });
  return { text: next, adjustments };
}

/**
 * Applies Pangu CJK/Latin spacing while preserving inline code, math, URLs,
 * wikilinks, and HTML tags untouched. Link labels inside `[label](url)` are
 * formatted while keeping `(url)` verbatim.
 */
export function applyPanguSpacingLine(line: string): { text: string; adjustments: number } {
  if (!line) return { text: line, adjustments: 0 };

  const protectedRegex =
    /(`+[^`]*`+|\$[^$\n]+\$|\[\[[^\]\n]+\]\]|!?\[[^\]\n]*\]\([^)\n]+\)|<https?:\/\/[^>\s]+>|<\/?[A-Za-z][^>\n]*>|https?:\/\/[^\s)<>]+)/g;

  let result = '';
  let lastIndex = 0;
  let adjustments = 0;
  let match: RegExpExecArray | null;

  while ((match = protectedRegex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      const plain = line.slice(lastIndex, match.index);
      const res = applyPanguToPlainText(plain);
      result += res.text;
      adjustments += res.adjustments;
    }

    const token = match[0];
    // For Markdown links/images, format visible label text only; never mutate URL
    if ((token.startsWith('[') || token.startsWith('![')) && token.includes('](')) {
      const splitIdx = token.indexOf('](');
      const prefix = token.startsWith('![') ? '![' : '[';
      const label = token.slice(prefix.length, splitIdx);
      const rest = token.slice(splitIdx);
      const labelRes = applyPanguSpacingLine(label);
      result += `${prefix}${labelRes.text}${rest}`;
      adjustments += labelRes.adjustments;
    } else {
      result += token;
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < line.length) {
    const plain = line.slice(lastIndex);
    const res = applyPanguToPlainText(plain);
    result += res.text;
    adjustments += res.adjustments;
  }

  return { text: result, adjustments };
}

function getDisplayWidth(str: string): number {
  let width = 0;
  for (const ch of str) {
    const code = ch.codePointAt(0) ?? 0;
    const isWide =
      (code >= 0x1100 && code <= 0x115f) ||
      (code >= 0x2e80 && code <= 0x9fff) ||
      (code >= 0xac00 && code <= 0xd7a3) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xfe10 && code <= 0xfe6f) ||
      (code >= 0xff00 && code <= 0xff60) ||
      (code >= 0xffe0 && code <= 0xffe6) ||
      (code >= 0x20000 && code <= 0x2fffd);
    width += isWide ? 2 : 1;
  }
  return width;
}

function padDisplayEnd(str: string, targetWidth: number): string {
  const diff = Math.max(0, targetWidth - getDisplayWidth(str));
  return str + ' '.repeat(diff);
}

function padDisplayStart(str: string, targetWidth: number): string {
  const diff = Math.max(0, targetWidth - getDisplayWidth(str));
  return ' '.repeat(diff) + str;
}

function padDisplayCenter(str: string, targetWidth: number): string {
  const diff = Math.max(0, targetWidth - getDisplayWidth(str));
  const left = Math.floor(diff / 2);
  const right = diff - left;
  return ' '.repeat(left) + str + ' '.repeat(right);
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) {
    trimmed = trimmed.slice(0, -1);
  }

  const cells: string[] = [];
  let current = '';
  let inCode = false;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '\\' && i + 1 < trimmed.length && trimmed[i + 1] === '|') {
      current += '\\|';
      i += 1;
      continue;
    }
    if (ch === '`') {
      inCode = !inCode;
      current += ch;
      continue;
    }
    if (ch === '|' && !inCode) {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

const TABLE_SEP_CELL_RE = /^:?-{1,}:?$/;

function isTableSeparatorLine(line: string): boolean {
  if (!line.includes('|') && !line.includes('-')) return false;
  if (!line.includes('|')) return false;
  const cells = splitTableRow(line);
  if (cells.length === 0) return false;
  return cells.every((c) => TABLE_SEP_CELL_RE.test(c.trim()));
}

function parseTableAlign(sepCell: string): 'left' | 'center' | 'right' | 'none' {
  const trimmed = sepCell.trim();
  const starts = trimmed.startsWith(':');
  const ends = trimmed.endsWith(':');
  if (starts && ends) return 'center';
  if (ends) return 'right';
  if (starts) return 'left';
  return 'none';
}

function formatTableBlock(
  tableLines: string[],
  panguSpacing: boolean
): { lines: string[]; aligned: boolean; spacingAdjusted: number } {
  let spacingAdjusted = 0;
  const parsedRows = tableLines.map((l) => splitTableRow(l));
  const colCount = Math.max(...parsedRows.map((r) => r.length));
  const sepRow = parsedRows[1] || [];
  const aligns = Array.from({ length: colCount }, (_, idx) =>
    parseTableAlign(sepRow[idx] || '---')
  );

  const normalizedRows = parsedRows.map((row, rowIdx) => {
    const out: string[] = [];
    for (let c = 0; c < colCount; c++) {
      let cell = (row[c] ?? '').trim();
      if (rowIdx !== 1 && panguSpacing && cell) {
        const res = applyPanguSpacingLine(cell);
        cell = res.text;
        spacingAdjusted += res.adjustments;
      }
      out.push(cell);
    }
    return out;
  });

  const colWidths = Array.from({ length: colCount }, (_, c) => {
    let maxW = 3;
    for (let r = 0; r < normalizedRows.length; r++) {
      if (r === 1) continue;
      maxW = Math.max(maxW, getDisplayWidth(normalizedRows[r][c]));
    }
    if (aligns[c] === 'center') maxW = Math.max(maxW, 5);
    if (aligns[c] === 'left' || aligns[c] === 'right') maxW = Math.max(maxW, 4);
    return maxW;
  });

  const formattedLines = normalizedRows.map((row, rowIdx) => {
    if (rowIdx === 1) {
      const sepCells = colWidths.map((w, c) => {
        const align = aligns[c];
        if (align === 'center') return `:${'-'.repeat(Math.max(1, w - 2))}:`;
        if (align === 'right') return `${'-'.repeat(Math.max(2, w - 1))}:`;
        if (align === 'left') return `:${'-'.repeat(Math.max(2, w - 1))}`;
        return '-'.repeat(Math.max(3, w));
      });
      return `| ${sepCells.join(' | ')} |`;
    }

    const paddedCells = row.map((cell, c) => {
      const align = aligns[c];
      if (align === 'right') return padDisplayStart(cell, colWidths[c]);
      if (align === 'center') return padDisplayCenter(cell, colWidths[c]);
      return padDisplayEnd(cell, colWidths[c]);
    });
    return `| ${paddedCells.join(' | ')} |`;
  });

  const changed =
    formattedLines.length !== tableLines.length ||
    formattedLines.some((l, i) => l !== tableLines[i]);

  return { lines: formattedLines, aligned: changed, spacingAdjusted };
}

function buildFormatSummary(stats: MarkdownFormatStats, changed: boolean): string {
  if (!changed) {
    return '当前 Markdown 格式已规范，无需调整';
  }
  const parts: string[] = [];
  if (stats.tablesAligned > 0) parts.push(`对齐 ${stats.tablesAligned} 个表格`);
  if (stats.spacingAdjusted > 0) parts.push(`优化 ${stats.spacingAdjusted} 处中英文间距`);
  if (stats.headingsFixed > 0) parts.push(`规范 ${stats.headingsFixed} 处标题`);
  if (stats.listsNormalized > 0) parts.push(`统一 ${stats.listsNormalized} 条列表`);
  if (stats.blankLinesNormalized > 0) parts.push(`规整 ${stats.blankLinesNormalized} 处空行`);

  if (parts.length === 0) {
    return '已整理 Markdown 格式（可按 Ctrl+Z 撤销）';
  }
  return `已整理 Markdown 格式：${parts.join('、')}（可按 Ctrl+Z 撤销）`;
}

/**
 * Formats a Markdown document offline with table alignment, Pangu CJK/Latin
 * spacing, ATX heading & list normalization, and blank-line cleanup while
 * preserving YAML frontmatter, fenced code blocks, and math blocks verbatim.
 */
export function formatMarkdownDocument(
  markdown: string,
  options: MarkdownFormatOptions = {}
): MarkdownFormatResult {
  const alignTables = options.alignTables !== false;
  const panguSpacing = options.panguSpacing !== false;

  const stats: MarkdownFormatStats = {
    tablesAligned: 0,
    spacingAdjusted: 0,
    headingsFixed: 0,
    listsNormalized: 0,
    blankLinesNormalized: 0,
  };

  if (!markdown) {
    return {
      formatted: markdown,
      changed: false,
      stats,
      summary: buildFormatSummary(stats, false),
    };
  }

  const usesCrlf = /\r\n/.test(markdown);
  const eol = usesCrlf ? '\r\n' : '\n';
  const hadTrailingNewline = markdown.endsWith('\n');
  const rawLines = markdown.replace(/\r\n/g, '\n').split('\n');
  if (hadTrailingNewline && rawLines[rawLines.length - 1] === '') {
    rawLines.pop();
  }

  const out: string[] = [];
  let i = 0;

  // 1. Preserve YAML frontmatter verbatim
  if (rawLines.length >= 2 && rawLines[0].trim() === '---') {
    let closeIdx = -1;
    for (let j = 1; j < rawLines.length; j++) {
      const t = rawLines[j].trim();
      if (t === '---' || t === '...') {
        closeIdx = j;
        break;
      }
    }
    if (closeIdx !== -1) {
      for (let j = 0; j <= closeIdx; j++) {
        out.push(rawLines[j]);
      }
      i = closeIdx + 1;
    }
  }

  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  let inMathBlock = false;

  while (i < rawLines.length) {
    const line = rawLines[i];

    // Inside fenced code block
    if (inFence) {
      out.push(line);
      const closeMatch = line.match(/^\s*(`{3,}|~{3,})\s*$/);
      if (
        closeMatch &&
        closeMatch[1][0] === fenceChar &&
        closeMatch[1].length >= fenceLen
      ) {
        inFence = false;
        fenceChar = '';
        fenceLen = 0;
      }
      i += 1;
      continue;
    }

    // Inside $$ math block
    if (inMathBlock) {
      out.push(line);
      if (line.trim() === '$$') {
        inMathBlock = false;
      }
      i += 1;
      continue;
    }

    // Opening fenced code block
    const fenceOpen = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceOpen) {
      if (out.length > 0 && out[out.length - 1].trim() !== '') {
        out.push('');
        stats.blankLinesNormalized += 1;
      }
      inFence = true;
      fenceChar = fenceOpen[1][0];
      fenceLen = fenceOpen[1].length;
      out.push(line.replace(/[ \t]+$/, ''));
      i += 1;
      continue;
    }

    // Opening $$ math block
    if (line.trim() === '$$') {
      inMathBlock = true;
      out.push('$$');
      i += 1;
      continue;
    }

    // Detect GFM pipe table block
    if (
      alignTables &&
      line.includes('|') &&
      i + 1 < rawLines.length &&
      isTableSeparatorLine(rawLines[i + 1])
    ) {
      const tableLines: string[] = [line, rawLines[i + 1]];
      let j = i + 2;
      while (j < rawLines.length && rawLines[j].trim() !== '' && rawLines[j].includes('|')) {
        if (/^\s*(`{3,}|~{3,})/.test(rawLines[j])) break;
        tableLines.push(rawLines[j]);
        j += 1;
      }

      if (out.length > 0 && out[out.length - 1].trim() !== '') {
        out.push('');
        stats.blankLinesNormalized += 1;
      }

      const tableRes = formatTableBlock(tableLines, panguSpacing);
      if (tableRes.aligned) stats.tablesAligned += 1;
      stats.spacingAdjusted += tableRes.spacingAdjusted;
      out.push(...tableRes.lines);
      i = j;

      if (i < rawLines.length && rawLines[i].trim() !== '') {
        out.push('');
        stats.blankLinesNormalized += 1;
      }
      continue;
    }

    // Blank line collapsing
    if (line.trim() === '') {
      if (out.length === 0) {
        stats.blankLinesNormalized += 1;
        i += 1;
        continue;
      }
      if (out[out.length - 1] === '') {
        stats.blankLinesNormalized += 1;
        i += 1;
        continue;
      }
      out.push('');
      i += 1;
      continue;
    }

    // Preserve deliberate 2-space Markdown hard break, strip arbitrary excess trailing whitespace
    const hasHardBreak = / {2}$/.test(line) && !/ {3,}$/.test(line);
    let working = hasHardBreak
      ? `${line.replace(/[ \t]+$/, '')}  `
      : line.replace(/[ \t]+$/, '');

    // ATX heading normalization
    const headingNoSpace = working.match(/^(\s*)(#{1,6})([^\s#].*)$/);
    const headingExtraSpace = working.match(/^(\s*)(#{1,6})([ \t]{2,})(.*)$/);
    const isSingleWordHashTag =
      headingNoSpace !== null &&
      headingNoSpace[2].length === 1 &&
      /^#[\u4e00-\u9fa5A-Za-z0-9_/-]+$/.test(working.trim());

    if (headingNoSpace && !isSingleWordHashTag) {
      working = `${headingNoSpace[1]}${headingNoSpace[2]} ${headingNoSpace[3].trim()}`;
      stats.headingsFixed += 1;
    } else if (headingExtraSpace) {
      working = `${headingExtraSpace[1]}${headingExtraSpace[2]} ${headingExtraSpace[4].trim()}`;
      stats.headingsFixed += 1;
    }

    const isHeadingLine = /^\s*#{1,6}\s+/.test(working);
    if (
      isHeadingLine &&
      out.length > 0 &&
      out[out.length - 1].trim() !== '' &&
      !/^\s*#{1,6}\s+/.test(out[out.length - 1])
    ) {
      out.push('');
      stats.blankLinesNormalized += 1;
    }

    // List item normalization (* / + -> -, clean extra spaces)
    const ulMatch = working.match(/^(\s*)([*+])([ \t]+)(.*)$/);
    if (ulMatch) {
      working = `${ulMatch[1]}- ${ulMatch[4]}`;
      stats.listsNormalized += 1;
    } else {
      const dashExtra = working.match(/^(\s*)(-)([ \t]{2,})(.*)$/);
      if (dashExtra) {
        working = `${dashExtra[1]}- ${dashExtra[4]}`;
        stats.listsNormalized += 1;
      } else {
        const olExtra = working.match(/^(\s*)(\d+\.)([ \t]{2,})(.*)$/);
        if (olExtra) {
          working = `${olExtra[1]}${olExtra[2]} ${olExtra[4]}`;
          stats.listsNormalized += 1;
        }
      }
    }

    // Pangu CJK/Latin spacing
    if (panguSpacing) {
      const panguRes = applyPanguSpacingLine(working);
      working = panguRes.text;
      stats.spacingAdjusted += panguRes.adjustments;
    }

    out.push(working);
    i += 1;
  }

  // Trim trailing blank lines at EOF
  while (out.length > 0 && out[out.length - 1] === '') {
    out.pop();
    stats.blankLinesNormalized += 1;
  }

  const joined = out.join(eol) + (hadTrailingNewline ? eol : '');
  const changed = joined !== markdown;

  return {
    formatted: joined,
    changed,
    stats,
    summary: buildFormatSummary(stats, changed),
  };
}

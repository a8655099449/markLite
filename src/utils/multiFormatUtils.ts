import type { DocKind, MarkdownDocument } from '../types/editor';
import { getDocumentKind } from './docType';
import { extractDailySearchableText } from './dailyCodec';
import { extractLaunchSearchableText } from './launchCodec';
import { findTextMatches, type FindTextOptions } from './markdown';
import {
  colIndexToLetters,
  colLettersToIndex,
  deserializeWorkbookState,
  parseDelimitedRows,
} from './sheetCodec';

function extractPlainTextFromHtmlLite(html: string): string {
  return html
    .replace(/<(?:br|\/p|\/div|\/h[1-6]|\/li|\/tr)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

/* ============================================================================
 * 1. Spreadsheet Formula Evaluator, Numeric Stats, Column Sort & Clipboard Grid
 * ============================================================================ */

export interface NumericStats {
  count: number;
  sum: number;
  avg: number;
  min: number;
  max: number;
}

function parseNumberStrict(raw: string): number | null {
  const cleaned = raw.trim().replace(/,/g, '');
  if (!cleaned) return null;
  if (cleaned.endsWith('%')) {
    const n = Number(cleaned.slice(0, -1));
    return Number.isFinite(n) ? n / 100 : null;
  }
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function parseCellRef(ref: string): { row: number; col: number } | null {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d+)$/.exec(ref.trim());
  if (!m) return null;
  const col = colLettersToIndex(m[1].toUpperCase());
  const row = Number.parseInt(m[2], 10) - 1;
  if (row < 0 || col < 0) return null;
  return { row, col };
}

function expandRangeValues(
  rangeExpr: string,
  rows: string[][],
  visited: Set<string>
): number[] {
  const parts = rangeExpr.split(':');
  if (parts.length === 1) {
    const ref = parseCellRef(parts[0]);
    if (ref) {
      const val = resolveCellNumber(rows, ref.row, ref.col, visited);
      return val === null ? [] : [val];
    }
    const literal = parseNumberStrict(parts[0]);
    return literal === null ? [] : [literal];
  }
  if (parts.length !== 2) return [];
  const start = parseCellRef(parts[0]);
  const end = parseCellRef(parts[1]);
  if (!start || !end) return [];

  const r1 = Math.min(start.row, end.row);
  const r2 = Math.max(start.row, end.row);
  const c1 = Math.min(start.col, end.col);
  const c2 = Math.max(start.col, end.col);

  const nums: number[] = [];
  for (let r = r1; r <= r2 && r < rows.length; r++) {
    const row = rows[r];
    if (!row) continue;
    for (let c = c1; c <= c2 && c < row.length; c++) {
      const val = resolveCellNumber(rows, r, c, visited);
      if (val !== null) nums.push(val);
    }
  }
  return nums;
}

function resolveCellNumber(
  rows: string[][],
  rowIdx: number,
  colIdx: number,
  visited: Set<string>
): number | null {
  const raw = rows[rowIdx]?.[colIdx];
  if (raw === undefined || raw === null) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('=')) {
    const key = `${rowIdx}:${colIdx}`;
    if (visited.has(key)) return null;
    const evaluated = evaluateSheetFormulaInternal(trimmed, rows, rowIdx, colIdx, visited);
    return parseNumberStrict(evaluated);
  }
  return parseNumberStrict(trimmed);
}

/**
 * Safe recursive-descent arithmetic expression parser (no eval / Function).
 * Supports +, -, *, /, unary +/-, parentheses, and floating-point numbers.
 */
function evaluateArithmeticExpression(expr: string): number | null {
  let pos = 0;
  const s = expr.trim();
  if (!s) return null;

  const skipWs = () => {
    while (pos < s.length && /\s/.test(s[pos])) pos++;
  };

  const parseExpression = (): number | null => {
    let left = parseTerm();
    if (left === null) return null;
    while (true) {
      skipWs();
      const ch = s[pos];
      if (ch === '+' || ch === '-') {
        pos++;
        const right = parseTerm();
        if (right === null) return null;
        left = ch === '+' ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  };

  const parseTerm = (): number | null => {
    let left = parseFactor();
    if (left === null) return null;
    while (true) {
      skipWs();
      const ch = s[pos];
      if (ch === '*' || ch === '/') {
        pos++;
        const right = parseFactor();
        if (right === null) return null;
        if (ch === '/') {
          if (right === 0) return Number.NaN;
          left = left / right;
        } else {
          left = left * right;
        }
      } else {
        break;
      }
    }
    return left;
  };

  const parseFactor = (): number | null => {
    skipWs();
    if (pos >= s.length) return null;
    if (s[pos] === '+') {
      pos++;
      return parseFactor();
    }
    if (s[pos] === '-') {
      pos++;
      const val = parseFactor();
      return val === null ? null : -val;
    }
    if (s[pos] === '(') {
      pos++;
      const val = parseExpression();
      skipWs();
      if (s[pos] !== ')') return null;
      pos++;
      return val;
    }
    const start = pos;
    while (pos < s.length && /[\d.]/.test(s[pos])) pos++;
    if (pos === start) return null;
    const num = Number(s.slice(start, pos));
    return Number.isFinite(num) ? num : null;
  };

  const result = parseExpression();
  skipWs();
  if (pos !== s.length) return null;
  return result;
}

function formatFormulaNumber(n: number): string {
  if (!Number.isFinite(n)) return '#DIV/0!';
  const rounded = Math.round(n * 1e8) / 1e8;
  return String(rounded);
}

function evaluateAggregateFunction(
  fnNameRaw: string,
  argsContent: string,
  rows: string[][],
  selfRow: number,
  selfCol: number,
  visited: Set<string>
): string {
  const fnName = fnNameRaw.toUpperCase();
  const argsRaw = argsContent
    .split(',')
    .map((a) => a.trim())
    .filter(Boolean);
  const values: number[] = [];
  for (const arg of argsRaw) {
    // Detect direct self-reference inside range or single cell
    if (arg.includes(':')) {
      const [p1, p2] = arg.split(':');
      const c1 = parseCellRef(p1);
      const c2 = parseCellRef(p2);
      if (
        c1 &&
        c2 &&
        selfRow >= Math.min(c1.row, c2.row) &&
        selfRow <= Math.max(c1.row, c2.row) &&
        selfCol >= Math.min(c1.col, c2.col) &&
        selfCol <= Math.max(c1.col, c2.col)
      ) {
        return '#CYCLE!';
      }
    } else {
      const single = parseCellRef(arg);
      if (single && single.row === selfRow && single.col === selfCol) {
        return '#CYCLE!';
      }
    }
    values.push(...expandRangeValues(arg, rows, visited));
  }

  if (fnName === 'COUNT') return String(values.length);
  if (values.length === 0) return '0';
  if (fnName === 'SUM') return formatFormulaNumber(values.reduce((a, b) => a + b, 0));
  if (fnName === 'AVG' || fnName === 'AVERAGE') {
    return formatFormulaNumber(values.reduce((a, b) => a + b, 0) / values.length);
  }
  if (fnName === 'MIN') return formatFormulaNumber(Math.min(...values));
  if (fnName === 'MAX') return formatFormulaNumber(Math.max(...values));
  return '#ERR';
}

function evaluateSheetFormulaInternal(
  rawFormula: string,
  rows: string[][],
  selfRow: number,
  selfCol: number,
  visited: Set<string>
): string {
  const selfKey = `${selfRow}:${selfCol}`;
  if (visited.has(selfKey)) return '#CYCLE!';
  const nextVisited = new Set(visited);
  nextVisited.add(selfKey);

  const body = rawFormula.trim().slice(1).trim();
  if (!body) return '';

  // Aggregate functions: SUM, AVG/AVERAGE, COUNT, MIN, MAX
  const fnMatch = /^(SUM|AVG|AVERAGE|COUNT|MIN|MAX)\s*\(([^)]*)\)$/i.exec(body);
  if (fnMatch) {
    return evaluateAggregateFunction(fnMatch[1], fnMatch[2], rows, selfRow, selfCol, nextVisited);
  }

  // Replace nested aggregate calls inside arithmetic expressions, e.g. =SUM(B2:B4)/3
  let hadCycle = false;
  let expanded = body.replace(
    /\b(SUM|AVG|AVERAGE|COUNT|MIN|MAX)\s*\(([^)]*)\)/gi,
    (_full, fnName: string, argsContent: string) => {
      const val = evaluateAggregateFunction(
        fnName,
        argsContent,
        rows,
        selfRow,
        selfCol,
        nextVisited
      );
      if (val === '#CYCLE!') {
        hadCycle = true;
        return '0';
      }
      return val.startsWith('#') ? 'NaN' : val;
    }
  );

  // Replace cell references like A1, $B$3 with numeric values
  expanded = expanded.replace(/\$?[A-Za-z]{1,3}\$?\d+\b/g, (token) => {
    const ref = parseCellRef(token);
    if (!ref) return token;
    const key = `${ref.row}:${ref.col}`;
    if (nextVisited.has(key)) {
      hadCycle = true;
      return '0';
    }
    const rawCell = rows[ref.row]?.[ref.col];
    if (rawCell === undefined) return '0';
    if (rawCell.trim().startsWith('=')) {
      const nested = evaluateSheetFormulaInternal(
        rawCell,
        rows,
        ref.row,
        ref.col,
        nextVisited
      );
      if (nested === '#CYCLE!') {
        hadCycle = true;
        return '0';
      }
      const num = parseNumberStrict(nested);
      return num === null ? '0' : String(num);
    }
    const num = parseNumberStrict(rawCell);
    return num === null ? '0' : String(num);
  });

  if (hadCycle) return '#CYCLE!';
  if (expanded.includes('NaN')) return '#ERR';

  const evaluated = evaluateArithmeticExpression(expanded);
  if (evaluated === null) return '#ERR';
  if (Number.isNaN(evaluated)) return '#DIV/0!';
  return formatFormulaNumber(evaluated);
}

/**
 * Evaluates a spreadsheet cell value. Non-formula cells are returned unchanged.
 */
export function evaluateSheetFormula(
  rawValue: string,
  rows: string[][],
  rowIdx: number,
  colIdx: number
): string {
  const trimmed = (rawValue ?? '').trim();
  if (!trimmed.startsWith('=')) return rawValue ?? '';
  return evaluateSheetFormulaInternal(trimmed, rows, rowIdx, colIdx, new Set());
}

/**
 * Computes numeric summary stats across a column (excluding header row 0) or value list.
 */
export function computeNumericStats(values: string[]): NumericStats {
  const nums: number[] = [];
  for (const v of values) {
    const n = parseNumberStrict(v);
    if (n !== null) nums.push(n);
  }
  if (nums.length === 0) {
    return { count: 0, sum: 0, avg: 0, min: 0, max: 0 };
  }
  const sum = nums.reduce((a, b) => a + b, 0);
  return {
    count: nums.length,
    sum: Math.round(sum * 1e6) / 1e6,
    avg: Math.round((sum / nums.length) * 1e6) / 1e6,
    min: Math.min(...nums),
    max: Math.max(...nums),
  };
}

/**
 * Sorts spreadsheet rows by column index while preserving row 0 as the header row.
 */
export function sortSheetRows(
  rows: string[][],
  colIndex: number,
  direction: 'asc' | 'desc'
): string[][] {
  if (rows.length <= 2) return rows;
  const header = rows[0];
  const body = rows.slice(1).map((r, originalIndex) => ({
    row: r,
    originalIndex,
    display: evaluateSheetFormula(r[colIndex] ?? '', rows, originalIndex + 1, colIndex),
  }));

  body.sort((a, b) => {
    const aEmpty = !a.display.trim();
    const bEmpty = !b.display.trim();
    if (aEmpty && bEmpty) return a.originalIndex - b.originalIndex;
    if (aEmpty) return 1; // Always push empty rows to bottom
    if (bEmpty) return -1;

    const aNum = parseNumberStrict(a.display);
    const bNum = parseNumberStrict(b.display);
    let cmp = 0;
    if (aNum !== null && bNum !== null) {
      cmp = aNum - bNum;
    } else {
      cmp = a.display.localeCompare(b.display, 'zh-CN', { numeric: true });
    }
    return direction === 'asc' ? cmp : -cmp;
  });

  return [header, ...body.map((b) => b.row)];
}

/**
 * Parses pasted TSV (Excel / Feishu / Google Sheets) or single-column multi-line clipboard text into a 2D grid.
 */
export function parseClipboardGrid(rawClipboardText: string): string[][] {
  const normalized = rawClipboardText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const trimmedTrailing = normalized.endsWith('\n') ? normalized.slice(0, -1) : normalized;
  if (!trimmedTrailing) return [];
  if (trimmedTrailing.includes('\t')) {
    return parseDelimitedRows(trimmedTrailing, '\t');
  }
  if (trimmedTrailing.includes('\n')) {
    return trimmedTrailing.split('\n').map((line) => [line]);
  }
  return [[trimmedTrailing]];
}

/* ============================================================================
 * 2. Structured Config (JSON / YAML) & Log Utilities
 * ============================================================================ */

export interface JsonValidationResult {
  valid: boolean;
  errorMessage?: string;
  line?: number;
  column?: number;
}

export function validateJsonWithLocation(rawText: string): JsonValidationResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { valid: true };
  }
  try {
    JSON.parse(rawText);
    return { valid: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'JSON 语法错误';
    let line: number | undefined;
    let column: number | undefined;

    const posMatch = /position\s+(\d+)/i.exec(msg);
    if (posMatch) {
      const offset = Number.parseInt(posMatch[1], 10);
      if (Number.isFinite(offset) && offset >= 0) {
        const prefix = rawText.slice(0, Math.min(offset, rawText.length));
        const lines = prefix.split('\n');
        line = lines.length;
        column = lines[lines.length - 1].length + 1;
      }
    } else {
      const lcMatch = /line\s+(\d+)\s+column\s+(\d+)/i.exec(msg);
      if (lcMatch) {
        line = Number.parseInt(lcMatch[1], 10);
        column = Number.parseInt(lcMatch[2], 10);
      }
    }

    return {
      valid: false,
      errorMessage: msg,
      line,
      column,
    };
  }
}

function formatYamlScalar(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'boolean' || typeof value === 'number') return String(value);
  const str = String(value);
  if (str === '') return '""';
  if (str.includes('\n')) {
    return `|\n${str
      .split('\n')
      .map((l) => `  ${l}`)
      .join('\n')}`;
  }
  if (
    /^[\s#*&!|>'"%@`-]|[:#]\s|\s$|^(true|false|null|yes|no|on|off|~)$/i.test(str) ||
    /^-?\d+(\.\d+)?$/.test(str) ||
    /[\[\]{},]/.test(str)
  ) {
    return JSON.stringify(str);
  }
  return str;
}

function serializeYamlNode(value: unknown, indent: number): string {
  const pad = ' '.repeat(indent);
  if (value === null || typeof value !== 'object') {
    return formatYamlScalar(value);
  }

  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    return value
      .map((item) => {
        if (item !== null && typeof item === 'object') {
          if (Array.isArray(item) && item.length === 0) return `${pad}- []`;
          if (!Array.isArray(item) && Object.keys(item as Record<string, unknown>).length === 0) {
            return `${pad}- {}`;
          }
          const nested = serializeYamlNode(item, indent + 2);
          const trimmedNested = nested.startsWith(`${pad}  `)
            ? nested.slice(indent + 2)
            : nested;
          return `${pad}- ${trimmedNested}`;
        }
        return `${pad}- ${formatYamlScalar(item)}`;
      })
      .join('\n');
  }

  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) return '{}';
  return entries
    .map(([key, val]) => {
      const safeKey = /[:#\s[\]{},]/.test(key) ? JSON.stringify(key) : key;
      if (val !== null && typeof val === 'object') {
        if (Array.isArray(val) && val.length === 0) return `${pad}${safeKey}: []`;
        if (!Array.isArray(val) && Object.keys(val as Record<string, unknown>).length === 0) {
          return `${pad}${safeKey}: {}`;
        }
        return `${pad}${safeKey}:\n${serializeYamlNode(val, indent + 2)}`;
      }
      const scalar = formatYamlScalar(val);
      if (scalar.startsWith('|\n')) {
        const block = scalar
          .slice(2)
          .split('\n')
          .map((l) => `${pad}${l}`)
          .join('\n');
        return `${pad}${safeKey}: |\n${block}`;
      }
      return `${pad}${safeKey}: ${scalar}`;
    })
    .join('\n');
}

/**
 * Converts valid JSON text into clean, readable YAML text (zero external dependencies).
 */
export function convertJsonToYaml(jsonText: string): string {
  const parsed = JSON.parse(jsonText);
  return `${serializeYamlNode(parsed, 0)}\n`;
}

export type LogLevel = 'ERROR' | 'WARN' | 'INFO' | 'DEBUG' | 'OTHER';

export interface LogLevelCounts {
  total: number;
  ERROR: number;
  WARN: number;
  INFO: number;
  DEBUG: number;
  OTHER: number;
}

export interface FilteredLogLine {
  lineNumber: number;
  level: LogLevel;
  text: string;
}

export function detectLogLineLevel(line: string): LogLevel {
  if (/\b(FATAL|ERROR|ERR|EXCEPTION|CRITICAL|PANIC)\b|\[ERROR\]|\[ERR\]/i.test(line)) {
    return 'ERROR';
  }
  if (/\b(WARN|WARNING)\b|\[WARN\]/i.test(line)) {
    return 'WARN';
  }
  if (/\b(INFO|NOTICE)\b|\[INFO\]/i.test(line)) {
    return 'INFO';
  }
  if (/\b(DEBUG|TRACE|VERBOSE)\b|\[DEBUG\]/i.test(line)) {
    return 'DEBUG';
  }
  return 'OTHER';
}

export function countLogLevels(logText: string): LogLevelCounts {
  const counts: LogLevelCounts = {
    total: 0,
    ERROR: 0,
    WARN: 0,
    INFO: 0,
    DEBUG: 0,
    OTHER: 0,
  };
  if (!logText) return counts;
  const lines = logText.split('\n');
  counts.total = lines.length;
  for (const line of lines) {
    const level = detectLogLineLevel(line);
    counts[level] += 1;
  }
  return counts;
}

export function filterLogLines(
  logText: string,
  level: LogLevel | 'ALL',
  keyword: string = ''
): FilteredLogLine[] {
  const lines = logText.split('\n');
  const q = keyword.trim().toLowerCase();
  const result: FilteredLogLine[] = [];
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i];
    const lineLevel = detectLogLineLevel(text);
    if (level !== 'ALL' && lineLevel !== level) continue;
    if (q && !text.toLowerCase().includes(q)) continue;
    result.push({ lineNumber: i + 1, level: lineLevel, text });
  }
  return result;
}

/* ============================================================================
 * 3. Cross-Format Unified Search Index & Multi-Document Hit Extraction
 * ============================================================================ */

export interface CachedSearchSection {
  label: string;
  text: string;
  pageNumber?: number;
  chapterIndex?: number;
}

export interface UnifiedDocSearchHit {
  docId: string;
  docKind: DocKind;
  filePath?: string;
  docTitle: string;
  line: number;
  start: number;
  end: number;
  lineText: string;
  colStart: number;
  colEnd: number;
  locationLabel: string;
  pageNumber?: number;
  chapterIndex?: number;
  sheetIndex?: number;
  sheetRow?: number;
  sheetCol?: number;
}

const documentSearchTextCache = new Map<string, CachedSearchSection[]>();

/**
 * Registers parsed plain-text pages (PDF) or chapters (EPUB) so Global Search
 * can search inside binary documents and jump straight to the matching page/chapter.
 */
export function setDocumentSearchTextCache(
  docId: string,
  sections: CachedSearchSection[]
): void {
  if (sections.length === 0) {
    documentSearchTextCache.delete(docId);
  } else {
    documentSearchTextCache.set(docId, sections);
  }
}

export function getDocumentSearchTextCache(docId: string): CachedSearchSection[] | undefined {
  return documentSearchTextCache.get(docId);
}

export function clearDocumentSearchTextCache(docId?: string): void {
  if (docId) {
    documentSearchTextCache.delete(docId);
  } else {
    documentSearchTextCache.clear();
  }
}

/**
 * Searches any open document cleanly according to its true DocKind:
 * - markdown / config / log: exact source line & char offsets
 * - docx: strips HTML tags so searches never match <span> / style attributes
 * - sheet: searches cell values & evaluated formulas with exact Sheet!A1 coordinates
 * - pdf / epub: searches indexed pages/chapters with exact pageNumber / chapterIndex
 */
export function searchOpenDocumentClean(
  doc: Pick<MarkdownDocument, 'id' | 'title' | 'content' | 'filePath' | 'docKind'>,
  query: string,
  options: FindTextOptions,
  maxHits: number = 20
): { totalMatches: number; hits: UnifiedDocSearchHit[] } {
  const kind = getDocumentKind(doc);
  const title = doc.title || '无标题';

  if (kind === 'markdown') {
    const matches = findTextMatches(doc.content, query, options);
    const hits: UnifiedDocSearchHit[] = [];
    for (const m of matches.slice(0, maxHits)) {
      const lineStart = doc.content.lastIndexOf('\n', Math.max(0, m.start - 1)) + 1;
      const nextNl = doc.content.indexOf('\n', m.start);
      const lineEnd = nextNl === -1 ? doc.content.length : nextNl;
      const lineNum = doc.content.slice(0, lineStart).split('\n').length;
      hits.push({
        docId: doc.id,
        docKind: kind,
        filePath: doc.filePath,
        docTitle: title,
        line: lineNum,
        start: m.start,
        end: m.end,
        lineText: doc.content.slice(lineStart, lineEnd),
        colStart: m.start - lineStart,
        colEnd: Math.min(lineEnd - lineStart, m.end - lineStart),
        locationLabel: `L${lineNum}`,
      });
    }
    return { totalMatches: matches.length, hits };
  }

  if (kind === 'docx') {
    const plain = extractPlainTextFromHtmlLite(doc.content);
    const matches = findTextMatches(plain, query, options);
    const hits: UnifiedDocSearchHit[] = [];
    for (const m of matches.slice(0, maxHits)) {
      const lineStart = plain.lastIndexOf('\n', Math.max(0, m.start - 1)) + 1;
      const nextNl = plain.indexOf('\n', m.start);
      const lineEnd = nextNl === -1 ? plain.length : nextNl;
      const paraNum = plain.slice(0, lineStart).split('\n').length;
      hits.push({
        docId: doc.id,
        docKind: kind,
        filePath: doc.filePath,
        docTitle: title,
        line: paraNum,
        start: m.start,
        end: m.end,
        lineText: plain.slice(lineStart, lineEnd),
        colStart: m.start - lineStart,
        colEnd: Math.min(lineEnd - lineStart, m.end - lineStart),
        locationLabel: `第 ${paraNum} 段`,
      });
    }
    return { totalMatches: matches.length, hits };
  }

  if (kind === 'sheet') {
    const wb = deserializeWorkbookState(doc.content, title);
    const hits: UnifiedDocSearchHit[] = [];
    let totalMatches = 0;
    for (let sIdx = 0; sIdx < wb.sheets.length; sIdx++) {
      const sheet = wb.sheets[sIdx];
      for (let rIdx = 0; rIdx < sheet.rows.length; rIdx++) {
        const row = sheet.rows[rIdx];
        for (let cIdx = 0; cIdx < row.length; cIdx++) {
          const rawCell = row[cIdx] ?? '';
          if (!rawCell) continue;
          const displayCell = rawCell.trim().startsWith('=')
            ? evaluateSheetFormula(rawCell, sheet.rows, rIdx, cIdx)
            : rawCell;
          const combined =
            displayCell !== rawCell ? `${displayCell} (${rawCell})` : rawCell;
          const matches = findTextMatches(combined, query, options);
          if (matches.length === 0) continue;
          totalMatches += matches.length;
          if (hits.length < maxHits) {
            const first = matches[0];
            const coord = `${colIndexToLetters(cIdx)}${rIdx + 1}`;
            hits.push({
              docId: doc.id,
              docKind: kind,
              filePath: doc.filePath,
              docTitle: title,
              line: rIdx + 1,
              start: first.start,
              end: first.end,
              lineText: combined,
              colStart: first.start,
              colEnd: first.end,
              locationLabel: `${sheet.name}!${coord}`,
              sheetIndex: sIdx,
              sheetRow: rIdx,
              sheetCol: cIdx,
            });
          }
        }
      }
    }
    return { totalMatches, hits };
  }

  if (kind === 'pdf' || kind === 'epub') {
    const cachedSections = documentSearchTextCache.get(doc.id);
    if (cachedSections && cachedSections.length > 0) {
      const hits: UnifiedDocSearchHit[] = [];
      let totalMatches = 0;
      for (const sec of cachedSections) {
        const matches = findTextMatches(sec.text, query, options);
        if (matches.length === 0) continue;
        totalMatches += matches.length;
        for (const m of matches) {
          if (hits.length >= maxHits) break;
          const snippetStart = Math.max(0, m.start - 28);
          const snippetEnd = Math.min(sec.text.length, m.end + 48);
          const snippet = sec.text.slice(snippetStart, snippetEnd).replace(/\s+/g, ' ');
          const rawOffset = m.start - snippetStart;
          const colStart = Math.max(0, Math.min(snippet.length, rawOffset));
          const colEnd = Math.min(snippet.length, colStart + (m.end - m.start));
          hits.push({
            docId: doc.id,
            docKind: kind,
            filePath: doc.filePath,
            docTitle: title,
            line: sec.pageNumber ?? (sec.chapterIndex !== undefined ? sec.chapterIndex + 1 : 1),
            start: m.start,
            end: m.end,
            lineText: snippet,
            colStart,
            colEnd,
            locationLabel: sec.label,
            pageNumber: sec.pageNumber,
            chapterIndex: sec.chapterIndex,
          });
        }
      }
      return { totalMatches, hits };
    }
    // Fallback: search title or lightweight content preview if not opened yet
    const fallbackText = doc.content?.trim() || '';
    if (!fallbackText) return { totalMatches: 0, hits: [] };
    const matches = findTextMatches(fallbackText, query, options);
    const hits: UnifiedDocSearchHit[] = matches.slice(0, maxHits).map((m) => {
      const lineStart = fallbackText.lastIndexOf('\n', Math.max(0, m.start - 1)) + 1;
      const nextNl = fallbackText.indexOf('\n', m.start);
      const lineEnd = nextNl === -1 ? fallbackText.length : nextNl;
      return {
        docId: doc.id,
        docKind: kind,
        filePath: doc.filePath,
        docTitle: title,
        line: 1,
        start: m.start,
        end: m.end,
        lineText: fallbackText.slice(lineStart, lineEnd),
        colStart: m.start - lineStart,
        colEnd: Math.min(lineEnd - lineStart, m.end - lineStart),
        locationLabel: kind === 'pdf' ? 'PDF 摘要' : 'EPUB 摘要',
      };
    });
    return { totalMatches: matches.length, hits };
  }

  if (kind === 'todo') {
    const hits: UnifiedDocSearchHit[] = [];
    let totalMatches = 0;
    try {
      const parsed = JSON.parse(doc.content || '{}') as {
        version?: number;
        items?: Array<{
          kind?: string;
          text?: string;
          note?: string;
        }>;
        columns?: Array<{ id?: string; title?: string }>;
        cards?: Array<{
          title?: string;
          description?: string;
          columnId?: string;
          tags?: string[];
          subtasks?: Array<{ text?: string }>;
          checklist?: Array<{ text?: string }>;
        }>;
      };

      if (Array.isArray(parsed.items)) {
        let currentSection = '';
        parsed.items.forEach((item, idx) => {
          if (item?.kind === 'section' && item.text?.trim()) {
            currentSection = item.text.trim();
          }
          const prefix = currentSection ? `${currentSection} · #${idx + 1}` : `#${idx + 1}`;
          const fields: Array<{ label: string; text: string }> = [
            { label: prefix, text: String(item?.text || '') },
          ];
          if (item?.note) {
            fields.push({ label: `${prefix} · 备注`, text: String(item.note) });
          }
          for (const field of fields) {
            if (!field.text.trim()) continue;
            const matches = findTextMatches(field.text, query, options);
            if (matches.length === 0) continue;
            totalMatches += matches.length;
            for (const m of matches) {
              if (hits.length >= maxHits) break;
              const lineStart = field.text.lastIndexOf('\n', Math.max(0, m.start - 1)) + 1;
              const nextNl = field.text.indexOf('\n', m.start);
              const lineEnd = nextNl === -1 ? field.text.length : nextNl;
              hits.push({
                docId: doc.id,
                docKind: kind,
                filePath: doc.filePath,
                docTitle: title,
                line: idx + 1,
                start: m.start,
                end: m.end,
                lineText: field.text.slice(lineStart, lineEnd),
                colStart: m.start - lineStart,
                colEnd: Math.min(lineEnd - lineStart, m.end - lineStart),
                locationLabel: field.label,
              });
            }
          }
        });
        return { totalMatches, hits };
      }

      const colNames = new Map<string, string>();
      if (Array.isArray(parsed.columns)) {
        for (const col of parsed.columns) {
          if (col?.id && col?.title) colNames.set(col.id, col.title);
        }
      }
      const cards = Array.isArray(parsed.cards) ? parsed.cards : [];
      cards.forEach((card, cardIdx) => {
        const colLabel =
          (card.columnId && colNames.get(card.columnId)) || `卡片 #${cardIdx + 1}`;
        const fields: Array<{ label: string; text: string }> = [
          { label: colLabel, text: String(card.title || '') },
          { label: `${colLabel} · 描述`, text: String(card.description || '') },
        ];
        if (Array.isArray(card.tags) && card.tags.length > 0) {
          fields.push({ label: `${colLabel} · 标签`, text: card.tags.join(' ') });
        }
        const subList = Array.isArray(card.checklist)
          ? card.checklist
          : Array.isArray(card.subtasks)
            ? card.subtasks
            : [];
        subList.forEach((st) => {
          if (st?.text) {
            fields.push({ label: `${colLabel} · 子任务`, text: String(st.text) });
          }
        });
        for (const field of fields) {
          if (!field.text.trim()) continue;
          const matches = findTextMatches(field.text, query, options);
          if (matches.length === 0) continue;
          totalMatches += matches.length;
          for (const m of matches) {
            if (hits.length >= maxHits) break;
            const lineStart = field.text.lastIndexOf('\n', Math.max(0, m.start - 1)) + 1;
            const nextNl = field.text.indexOf('\n', m.start);
            const lineEnd = nextNl === -1 ? field.text.length : nextNl;
            hits.push({
              docId: doc.id,
              docKind: kind,
              filePath: doc.filePath,
              docTitle: title,
              line: cardIdx + 1,
              start: m.start,
              end: m.end,
              lineText: field.text.slice(lineStart, lineEnd),
              colStart: m.start - lineStart,
              colEnd: Math.min(lineEnd - lineStart, m.end - lineStart),
              locationLabel: field.label,
            });
          }
        }
      });
      return { totalMatches, hits };
    } catch {
      // Fall back to raw JSON line search if malformed
      const matches = findTextMatches(doc.content, query, options);
      const rawHits: UnifiedDocSearchHit[] = matches.slice(0, maxHits).map((m) => {
        const lineStart = doc.content.lastIndexOf('\n', Math.max(0, m.start - 1)) + 1;
        const nextNl = doc.content.indexOf('\n', m.start);
        const lineEnd = nextNl === -1 ? doc.content.length : nextNl;
        const lineNum = doc.content.slice(0, lineStart).split('\n').length;
        return {
          docId: doc.id,
          docKind: kind,
          filePath: doc.filePath,
          docTitle: title,
          line: lineNum,
          start: m.start,
          end: m.end,
          lineText: doc.content.slice(lineStart, lineEnd),
          colStart: m.start - lineStart,
          colEnd: Math.min(lineEnd - lineStart, m.end - lineStart),
          locationLabel: `L${lineNum}`,
        };
      });
      return { totalMatches: matches.length, hits: rawHits };
    }
  }

  if (kind === 'diary') {
    const hits: UnifiedDocSearchHit[] = [];
    let totalMatches = 0;
    try {
      const parsed = JSON.parse(doc.content || '{}') as {
        entries?: Array<{
          date?: string;
          time?: string;
          title?: string;
          content?: string;
          location?: string;
          tags?: string[];
        }>;
      };
      const entries = Array.isArray(parsed.entries) ? parsed.entries : [];
      entries.forEach((entry, entryIdx) => {
        const dateLabel = entry?.date || `#${entryIdx + 1}`;
        const entryHeading = entry?.title?.trim()
          ? `${dateLabel} · ${entry.title.trim()}`
          : dateLabel;
        const fields: Array<{ label: string; text: string }> = [
          { label: entryHeading, text: String(entry?.title || '') },
          { label: entryHeading, text: String(entry?.content || '') },
        ];
        if (entry?.location) {
          fields.push({
            label: `${entryHeading} · 地点`,
            text: String(entry.location),
          });
        }
        if (Array.isArray(entry?.tags) && entry.tags.length > 0) {
          fields.push({
            label: `${entryHeading} · 标签`,
            text: entry.tags.join(' '),
          });
        }
        for (const field of fields) {
          if (!field.text.trim()) continue;
          const matches = findTextMatches(field.text, query, options);
          if (matches.length === 0) continue;
          totalMatches += matches.length;
          for (const m of matches) {
            if (hits.length >= maxHits) break;
            const lineStart =
              field.text.lastIndexOf('\n', Math.max(0, m.start - 1)) + 1;
            const nextNl = field.text.indexOf('\n', m.start);
            const lineEnd = nextNl === -1 ? field.text.length : nextNl;
            hits.push({
              docId: doc.id,
              docKind: kind,
              filePath: doc.filePath,
              docTitle: title,
              line: entryIdx + 1,
              start: m.start,
              end: m.end,
              lineText: field.text.slice(lineStart, lineEnd),
              colStart: m.start - lineStart,
              colEnd: Math.min(lineEnd - lineStart, m.end - lineStart),
              locationLabel: field.label,
            });
          }
        }
      });
      return { totalMatches, hits };
    } catch {
      const matches = findTextMatches(doc.content, query, options);
      const rawHits: UnifiedDocSearchHit[] = matches
        .slice(0, maxHits)
        .map((m) => {
          const lineStart =
            doc.content.lastIndexOf('\n', Math.max(0, m.start - 1)) + 1;
          const nextNl = doc.content.indexOf('\n', m.start);
          const lineEnd = nextNl === -1 ? doc.content.length : nextNl;
          const lineNum = doc.content.slice(0, lineStart).split('\n').length;
          return {
            docId: doc.id,
            docKind: kind,
            filePath: doc.filePath,
            docTitle: title,
            line: lineNum,
            start: m.start,
            end: m.end,
            lineText: doc.content.slice(lineStart, lineEnd),
            colStart: m.start - lineStart,
            colEnd: Math.min(lineEnd - lineStart, m.end - lineStart),
            locationLabel: `L${lineNum}`,
          };
        });
      return { totalMatches: matches.length, hits: rawHits };
    }
  }

  if (kind === 'daily') {
    const searchable = extractDailySearchableText(doc.content || '');
    const sourceText = searchable || doc.content || '';
    const matches = findTextMatches(sourceText, query, options);
    const hits: UnifiedDocSearchHit[] = matches.slice(0, maxHits).map((m) => {
      const lineStart =
        sourceText.lastIndexOf('\n', Math.max(0, m.start - 1)) + 1;
      const nextNl = sourceText.indexOf('\n', m.start);
      const lineEnd = nextNl === -1 ? sourceText.length : nextNl;
      const lineNum = sourceText.slice(0, lineStart).split('\n').length;
      return {
        docId: doc.id,
        docKind: kind,
        filePath: doc.filePath,
        docTitle: title,
        line: lineNum,
        start: m.start,
        end: m.end,
        lineText: sourceText.slice(lineStart, lineEnd),
        colStart: m.start - lineStart,
        colEnd: Math.min(lineEnd - lineStart, m.end - lineStart),
        locationLabel: '工作日报',
      };
    });
    return { totalMatches: matches.length, hits };
  }

  if (kind === 'launch') {
    const searchable = extractLaunchSearchableText(doc.content || '');
    const sourceText = searchable || doc.content || '';
    const matches = findTextMatches(sourceText, query, options);
    const hits: UnifiedDocSearchHit[] = matches.slice(0, maxHits).map((m) => {
      const lineStart =
        sourceText.lastIndexOf('\n', Math.max(0, m.start - 1)) + 1;
      const nextNl = sourceText.indexOf('\n', m.start);
      const lineEnd = nextNl === -1 ? sourceText.length : nextNl;
      const lineNum = sourceText.slice(0, lineStart).split('\n').length;
      return {
        docId: doc.id,
        docKind: kind,
        filePath: doc.filePath,
        docTitle: title,
        line: lineNum,
        start: m.start,
        end: m.end,
        lineText: sourceText.slice(lineStart, lineEnd),
        colStart: m.start - lineStart,
        colEnd: Math.min(lineEnd - lineStart, m.end - lineStart),
        locationLabel: '启动配置',
      };
    });
    return { totalMatches: matches.length, hits };
  }

  // Image: search title / path metadata only
  const metaText = `${title} ${doc.filePath || ''}`.trim();
  const matches = findTextMatches(metaText, query, options);
  if (matches.length === 0) return { totalMatches: 0, hits: [] };
  const first = matches[0];
  return {
    totalMatches: matches.length,
    hits: [
      {
        docId: doc.id,
        docKind: kind,
        filePath: doc.filePath,
        docTitle: title,
        line: 1,
        start: first.start,
        end: first.end,
        lineText: metaText,
        colStart: first.start,
        colEnd: first.end,
        locationLabel: '图片文件',
      },
    ],
  };
}

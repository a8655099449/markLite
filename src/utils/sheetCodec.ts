import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import {
  escapeXml,
  findChild,
  findDescendants,
  getAttr,
  getTextContent,
  parseXml,
} from './xmlMini';

export interface SheetTab {
  id: string;
  name: string;
  rows: string[][];
}

export type SheetSourceFormat = 'xlsx' | 'csv' | 'tsv';

export interface WorkbookData {
  format: SheetSourceFormat;
  activeSheetIndex: number;
  sheets: SheetTab[];
}

/**
 * Converts a 0-based column index to Excel A1 letters (0 -> A, 25 -> Z, 26 -> AA).
 */
export function colIndexToLetters(index: number): string {
  let n = Math.max(0, Math.floor(index));
  let out = '';
  while (n >= 0) {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  }
  return out;
}

/**
 * Converts Excel column letters (e.g. "A", "Z", "AA") to a 0-based column index.
 */
export function colLettersToIndex(letters: string): number {
  let idx = 0;
  const clean = letters.trim().toUpperCase();
  for (let i = 0; i < clean.length; i++) {
    const code = clean.charCodeAt(i);
    if (code < 65 || code > 90) break;
    idx = idx * 26 + (code - 64);
  }
  return Math.max(0, idx - 1);
}

function parseA1CellRef(ref: string | undefined): { row: number; col: number } | null {
  if (!ref) return null;
  const m = /^([A-Za-z]+)(\d+)$/.exec(ref.trim());
  if (!m) return null;
  return {
    col: colLettersToIndex(m[1]),
    row: Math.max(0, Number.parseInt(m[2], 10) - 1),
  };
}

/**
 * Creates a clean starter workbook for "新建表格 (.xlsx)".
 */
export function createBlankWorkbook(title: string = 'Sheet1'): WorkbookData {
  return {
    format: 'xlsx',
    activeSheetIndex: 0,
    sheets: [
      {
        id: 'sheet-1',
        name: title.slice(0, 31) || 'Sheet1',
        rows: [
          ['项目', '分类', '数值', '备注'],
          ['示例条目 A', '核心指标', '1280', '可双击或直接编辑单元格'],
          ['示例条目 B', '增长率', '18.5%', '支持一键转为 Markdown 表格'],
          ['', '', '', ''],
        ],
      },
    ],
  };
}

/**
 * Parses RFC-4180 CSV or TSV text into a 2D string grid.
 */
export function parseDelimitedRows(text: string, delimiter: ',' | '\t' = ','): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  if (!clean.trim()) {
    return [['', '', '']];
  }
  const rows: string[][] = [];
  let curRow: string[] = [];
  let curCell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          curCell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        curCell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      curRow.push(curCell);
      curCell = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i += 1;
      curRow.push(curCell);
      rows.push(curRow);
      curRow = [];
      curCell = '';
    } else if (ch === '\n') {
      curRow.push(curCell);
      rows.push(curRow);
      curRow = [];
      curCell = '';
    } else {
      curCell += ch;
    }
  }

  if (curCell.length > 0 || curRow.length > 0) {
    curRow.push(curCell);
    rows.push(curRow);
  }

  return normalizeGridDimensions(rows);
}

/**
 * Serializes a 2D string grid to RFC-4180 CSV or TSV text.
 */
export function serializeDelimitedRows(rows: string[][], delimiter: ',' | '\t' = ','): string {
  const trimmedRows = trimTrailingEmptyRows(rows);
  return trimmedRows
    .map((row) =>
      row
        .map((cell) => {
          const val = cell ?? '';
          if (
            val.includes(delimiter) ||
            val.includes('"') ||
            val.includes('\n') ||
            val.includes('\r')
          ) {
            return `"${val.replace(/"/g, '""')}"`;
          }
          return val;
        })
        .join(delimiter)
    )
    .join('\n');
}

export function normalizeGridDimensions(rows: string[][]): string[][] {
  if (rows.length === 0) return [['', '', '']];
  const maxCols = Math.max(
    1,
    rows.reduce((max, r) => Math.max(max, r.length), 0)
  );
  return rows.map((r) => {
    if (r.length === maxCols) return r.map((c) => c ?? '');
    const copy = r.map((c) => c ?? '');
    while (copy.length < maxCols) copy.push('');
    return copy;
  });
}

function trimTrailingEmptyRows(rows: string[][]): string[][] {
  let endRow = rows.length;
  while (endRow > 1 && rows[endRow - 1].every((c) => !c || !c.trim())) {
    endRow -= 1;
  }
  const sliced = rows.slice(0, endRow);
  let maxCol = 1;
  for (const r of sliced) {
    for (let c = r.length - 1; c >= 0; c--) {
      if (r[c] && r[c].trim()) {
        maxCol = Math.max(maxCol, c + 1);
        break;
      }
    }
  }
  return sliced.map((r) => r.slice(0, Math.max(maxCol, Math.min(r.length, maxCol))));
}

function resolveZipEntry(
  entries: Record<string, Uint8Array>,
  targetPath: string
): Uint8Array | undefined {
  const clean = targetPath.replace(/^\/+/, '');
  if (entries[clean]) return entries[clean];
  const lower = clean.toLowerCase();
  for (const [k, v] of Object.entries(entries)) {
    if (k.toLowerCase() === lower) return v;
  }
  return undefined;
}

/**
 * Parses an OOXML `.xlsx` binary buffer into a `WorkbookData` structure with zero external XLSX dependencies.
 */
export function parseXlsxBytes(bytes: Uint8Array): WorkbookData {
  const entries = unzipSync(bytes);

  // 1. Parse shared strings table (if present)
  const sharedStrings: string[] = [];
  const sstBytes = resolveZipEntry(entries, 'xl/sharedStrings.xml');
  if (sstBytes) {
    const sstTree = parseXml(strFromU8(sstBytes));
    const siNodes = findDescendants(sstTree, 'si');
    for (const si of siNodes) {
      const tNodes = findDescendants(si, 't');
      if (tNodes.length > 0) {
        sharedStrings.push(tNodes.map((t) => getTextContent(t)).join(''));
      } else {
        sharedStrings.push(getTextContent(si));
      }
    }
  }

  // 2. Parse workbook relationships (`xl/_rels/workbook.xml.rels`)
  const relTargetById = new Map<string, string>();
  const relsBytes = resolveZipEntry(entries, 'xl/_rels/workbook.xml.rels');
  if (relsBytes) {
    const relsTree = parseXml(strFromU8(relsBytes));
    for (const rel of findDescendants(relsTree, 'Relationship')) {
      const id = getAttr(rel, 'Id');
      const target = getAttr(rel, 'Target');
      if (id && target) {
        const normalized = target.startsWith('/')
          ? target.slice(1)
          : target.startsWith('xl/')
            ? target
            : `xl/${target.replace(/^\.\//, '')}`;
        relTargetById.set(id, normalized);
      }
    }
  }

  // 3. Parse workbook sheet list (`xl/workbook.xml`)
  const sheetMetas: Array<{ name: string; path: string }> = [];
  const wbBytes = resolveZipEntry(entries, 'xl/workbook.xml');
  if (wbBytes) {
    const wbTree = parseXml(strFromU8(wbBytes));
    const sheetNodes = findDescendants(wbTree, 'sheet');
    sheetNodes.forEach((node, idx) => {
      const name = getAttr(node, 'name') || `Sheet${idx + 1}`;
      const rId = getAttr(node, 'id');
      const targetPath =
        (rId && relTargetById.get(rId)) || `xl/worksheets/sheet${idx + 1}.xml`;
      sheetMetas.push({ name, path: targetPath });
    });
  }

  if (sheetMetas.length === 0) {
    const fallbackPaths = Object.keys(entries)
      .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
      .sort();
    fallbackPaths.forEach((p, idx) => {
      sheetMetas.push({ name: `Sheet${idx + 1}`, path: p });
    });
  }

  const sheets: SheetTab[] = sheetMetas.map((meta, idx) => {
    const xmlBytes = resolveZipEntry(entries, meta.path);
    if (!xmlBytes) {
      return { id: `sheet-${idx + 1}`, name: meta.name, rows: [['']] };
    }
    const tree = parseXml(strFromU8(xmlBytes));
    const rowNodes = findDescendants(tree, 'row');
    const sparseGrid: string[][] = [];
    let maxColIdx = 0;

    rowNodes.forEach((rowNode, seqRowIdx) => {
      const rAttr = getAttr(rowNode, 'r');
      const rowIdx = rAttr ? Math.max(0, Number.parseInt(rAttr, 10) - 1) : seqRowIdx;
      while (sparseGrid.length <= rowIdx) {
        sparseGrid.push([]);
      }
      const targetRow = sparseGrid[rowIdx];
      let nextColCursor = 0;

      const cellNodes = findDescendants(rowNode, 'c');
      for (const cellNode of cellNodes) {
        const coord = parseA1CellRef(getAttr(cellNode, 'r'));
        const colIdx = coord ? coord.col : nextColCursor;
        nextColCursor = colIdx + 1;
        maxColIdx = Math.max(maxColIdx, colIdx);

        const cellType = getAttr(cellNode, 't') || '';
        let cellText = '';

        if (cellType === 'inlineStr') {
          const isNode = findChild(cellNode, 'is');
          cellText = isNode ? getTextContent(isNode) : getTextContent(cellNode);
        } else {
          const vNode = findChild(cellNode, 'v');
          const rawVal = vNode ? getTextContent(vNode) : '';
          if (cellType === 's') {
            const sstIdx = Number.parseInt(rawVal, 10);
            cellText =
              Number.isFinite(sstIdx) && sharedStrings[sstIdx] !== undefined
                ? sharedStrings[sstIdx]
                : rawVal;
          } else if (cellType === 'b') {
            cellText = rawVal === '1' || rawVal.toLowerCase() === 'true' ? 'TRUE' : 'FALSE';
          } else {
            cellText = rawVal;
          }
        }

        while (targetRow.length <= colIdx) {
          targetRow.push('');
        }
        targetRow[colIdx] = cellText;
      }
    });

    const normalized =
      sparseGrid.length === 0
        ? [['', '', '']]
        : sparseGrid.map((r) => {
            const copy = [...r];
            while (copy.length <= maxColIdx) copy.push('');
            return copy;
          });

    return {
      id: `sheet-${idx + 1}`,
      name: meta.name,
      rows: normalizeGridDimensions(normalized),
    };
  });

  return {
    format: 'xlsx',
    activeSheetIndex: 0,
    sheets: sheets.length > 0 ? sheets : createBlankWorkbook().sheets,
  };
}

function sanitizeSheetName(raw: string, index: number, used: Set<string>): string {
  let base = (raw || `Sheet${index + 1}`)
    .replace(/[\\/?*[\]:]/g, '_')
    .trim()
    .slice(0, 31);
  if (!base) base = `Sheet${index + 1}`;
  let candidate = base;
  let suffix = 2;
  while (used.has(candidate.toLowerCase())) {
    const tag = `_${suffix}`;
    candidate = `${base.slice(0, Math.max(1, 31 - tag.length))}${tag}`;
    suffix += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function isStrictFiniteNumber(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  // Avoid stripping leading zeros like "0012" or long IDs > 15 digits
  if (/^0\d+/.test(trimmed) || trimmed.replace(/[-+.]/g, '').length > 15) {
    return false;
  }
  return /^-?\d+(\.\d+)?$/.test(trimmed);
}

/**
 * Builds a standards-compliant OOXML `.xlsx` binary archive from `WorkbookData`.
 */
export function buildXlsxBytes(workbook: WorkbookData): Uint8Array {
  const sheets =
    workbook.sheets.length > 0 ? workbook.sheets : createBlankWorkbook().sheets;
  const files: Record<string, Uint8Array> = {};
  const usedNames = new Set<string>();

  const sheetEntries = sheets.map((sheet, idx) => ({
    index: idx + 1,
    safeName: sanitizeSheetName(sheet.name, idx, usedNames),
    rows: trimTrailingEmptyRows(normalizeGridDimensions(sheet.rows)),
  }));

  const contentTypesOverrides = sheetEntries
    .map(
      (s) =>
        `<Override PartName="/xl/worksheets/sheet${s.index}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('');

  files['[Content_Types].xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
      `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
      contentTypesOverrides +
      `</Types>`
  );

  files['_rels/.rels'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
      `</Relationships>`
  );

  files['xl/styles.xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      `<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>` +
      `<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>` +
      `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
      `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
      `<cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs>` +
      `</styleSheet>`
  );

  const wbSheetsXml = sheetEntries
    .map(
      (s) =>
        `<sheet name="${escapeXml(s.safeName)}" sheetId="${s.index}" r:id="rId${s.index}"/>`
    )
    .join('');

  files['xl/workbook.xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
      `<sheets>${wbSheetsXml}</sheets>` +
      `</workbook>`
  );

  const wbRelsXml = sheetEntries
    .map(
      (s) =>
        `<Relationship Id="rId${s.index}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${s.index}.xml"/>`
    )
    .join('');
  const styleRelId = sheetEntries.length + 1;

  files['xl/_rels/workbook.xml.rels'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      wbRelsXml +
      `<Relationship Id="rId${styleRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      `</Relationships>`
  );

  for (const s of sheetEntries) {
    const rowsXml = s.rows
      .map((row, rIdx) => {
        const rowNum = rIdx + 1;
        const cellsXml = row
          .map((rawVal, cIdx) => {
            const val = rawVal ?? '';
            if (!val) return '';
            const ref = `${colIndexToLetters(cIdx)}${rowNum}`;
            if (isStrictFiniteNumber(val)) {
              return `<c r="${ref}"><v>${escapeXml(val.trim())}</v></c>`;
            }
            const preserveSpace = /^\s|\s$|\n/.test(val) ? ' xml:space="preserve"' : '';
            return `<c r="${ref}" t="inlineStr"><is><t${preserveSpace}>${escapeXml(val)}</t></is></c>`;
          })
          .filter(Boolean)
          .join('');
        return `<row r="${rowNum}">${cellsXml}</row>`;
      })
      .join('');

    files[`xl/worksheets/sheet${s.index}.xml`] = strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
        `<sheetData>${rowsXml}</sheetData>` +
        `</worksheet>`
    );
  }

  return zipSync(files, { level: 6 });
}

/**
 * Serializes `WorkbookData` into a compact JSON string stored inside `MarkdownDocument.content`
 * so tabs, dirty state, undo snapshots, and session persistence work seamlessly.
 */
export function serializeWorkbookState(workbook: WorkbookData): string {
  return JSON.stringify(workbook);
}

/**
 * Deserializes `WorkbookData` from `MarkdownDocument.content` (or falls back to CSV/blank).
 */
export function deserializeWorkbookState(rawContent: string, fallbackName?: string): WorkbookData {
  if (!rawContent || !rawContent.trim()) {
    return createBlankWorkbook(fallbackName);
  }
  try {
    const parsed = JSON.parse(rawContent) as Partial<WorkbookData>;
    if (Array.isArray(parsed.sheets) && parsed.sheets.length > 0) {
      return {
        format:
          parsed.format === 'csv' || parsed.format === 'tsv' || parsed.format === 'xlsx'
            ? parsed.format
            : 'xlsx',
        activeSheetIndex:
          typeof parsed.activeSheetIndex === 'number' &&
          parsed.activeSheetIndex >= 0 &&
          parsed.activeSheetIndex < parsed.sheets.length
            ? parsed.activeSheetIndex
            : 0,
        sheets: parsed.sheets.map((s, idx) => ({
          id: typeof s.id === 'string' && s.id ? s.id : `sheet-${idx + 1}`,
          name: typeof s.name === 'string' && s.name ? s.name : `Sheet${idx + 1}`,
          rows: normalizeGridDimensions(Array.isArray(s.rows) ? s.rows : [['']]),
        })),
      };
    }
  } catch {
    // Fall back to CSV parsing if raw text was passed
  }
  const format: SheetSourceFormat =
    fallbackName && /\.tsv$/i.test(fallbackName) ? 'tsv' : 'csv';
  return {
    format,
    activeSheetIndex: 0,
    sheets: [
      {
        id: 'sheet-1',
        name: (fallbackName || 'Sheet1').replace(/\.(xlsx|csv|tsv)$/i, '') || 'Sheet1',
        rows: parseDelimitedRows(rawContent, format === 'tsv' ? '\t' : ','),
      },
    ],
  };
}

function escapeMdTableCell(cell: string): string {
  return (cell ?? '')
    .replace(/\r?\n/g, '<br/>')
    .replace(/\|/g, '\\|')
    .trim();
}

/**
 * Converts a single `SheetTab` into a clean GFM Markdown Table (auto-detecting numeric columns for right alignment).
 */
export function sheetToMarkdownTable(sheet: SheetTab): string {
  const trimmed = trimTrailingEmptyRows(normalizeGridDimensions(sheet.rows));
  if (trimmed.length === 0) return '';
  const colCount = trimmed[0].length;
  const headers = trimmed[0].map((h, i) => escapeMdTableCell(h) || colIndexToLetters(i));
  const bodyRows = trimmed.slice(1);

  const alignments = Array.from({ length: colCount }, (_, colIdx) => {
    let numericCount = 0;
    let nonEmptyCount = 0;
    for (const r of bodyRows) {
      const val = (r[colIdx] || '').trim();
      if (!val) continue;
      nonEmptyCount += 1;
      if (/^-?[\d,.]+%?$/.test(val)) {
        numericCount += 1;
      }
    }
    return nonEmptyCount > 0 && numericCount === nonEmptyCount ? '---:' : '---';
  });

  const lines: string[] = [
    `| ${headers.join(' | ')} |`,
    `| ${alignments.join(' | ')} |`,
  ];

  for (const r of bodyRows) {
    const cells = Array.from({ length: colCount }, (_, i) => escapeMdTableCell(r[i] || ''));
    lines.push(`| ${cells.join(' | ')} |`);
  }

  return lines.join('\n');
}

/**
 * Converts an entire `WorkbookData` (single or multi-sheet) into a Markdown document.
 */
export function workbookToMarkdownDocument(workbook: WorkbookData, docTitle?: string): string {
  const parts: string[] = [];
  if (docTitle) {
    parts.push(`# ${docTitle}`);
  }
  for (const sheet of workbook.sheets) {
    if (workbook.sheets.length > 1) {
      parts.push(`## ${sheet.name}`);
    }
    const tableMd = sheetToMarkdownTable(sheet);
    if (tableMd) {
      parts.push(tableMd);
    }
  }
  return `${parts.join('\n\n')}\n`;
}

function splitMarkdownTableRow(line: string): string[] {
  let inner = line.trim();
  if (inner.startsWith('|')) inner = inner.slice(1);
  if (inner.endsWith('|')) inner = inner.slice(0, -1);
  const cells: string[] = [];
  let cur = '';
  for (let i = 0; i < inner.length; i++) {
    if (inner[i] === '\\' && inner[i + 1] === '|') {
      cur += '|';
      i += 1;
    } else if (inner[i] === '|') {
      cells.push(cur.replace(/<br\s*\/?>/gi, '\n').trim());
      cur = '';
    } else {
      cur += inner[i];
    }
  }
  cells.push(cur.replace(/<br\s*\/?>/gi, '\n').trim());
  return cells;
}

/**
 * Extracts all GFM Markdown tables in a Markdown document into a multi-sheet `WorkbookData`!
 */
export function markdownTablesToWorkbook(
  markdown: string,
  defaultSheetName: string = 'Sheet1'
): WorkbookData | null {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const sheets: SheetTab[] = [];
  let lastHeading = '';
  let i = 0;

  while (i < lines.length) {
    const line = lines[i].trim();
    const hMatch = /^#{1,6}\s+(.+)$/.exec(line);
    if (hMatch) {
      lastHeading = hMatch[1].trim();
      i += 1;
      continue;
    }

    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      /^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/.test(lines[i + 1])
    ) {
      const tableRows: string[][] = [splitMarkdownTableRow(lines[i])];
      i += 2; // Skip header & alignment delimiter row
      while (i < lines.length && lines[i].trim().includes('|') && !lines[i].trim().startsWith('#')) {
        tableRows.push(splitMarkdownTableRow(lines[i]));
        i += 1;
      }
      const index = sheets.length + 1;
      const sheetName =
        (lastHeading || (index === 1 ? defaultSheetName : `表格 ${index}`)).slice(0, 31);
      sheets.push({
        id: `sheet-${index}`,
        name: sheetName,
        rows: normalizeGridDimensions(tableRows),
      });
      lastHeading = '';
      continue;
    }

    i += 1;
  }

  if (sheets.length === 0) return null;
  return {
    format: 'xlsx',
    activeSheetIndex: 0,
    sheets,
  };
}

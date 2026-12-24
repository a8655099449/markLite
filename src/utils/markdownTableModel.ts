import type { TableAlign } from '../types/editor';

export interface EditableTableModel {
  headers: string[];
  alignments: TableAlign[];
  rows: string[][];
}

export interface TableColumnProfile {
  kind: 'compact' | 'medium' | 'prose';
  nowrap: boolean;
  minWidthPx: number;
}

/**
 * Splits a GFM table row into raw trimmed cells while respecting:
 * - escaped pipes `\|`
 * - pipes inside inline code backticks `` `a | b` ``
 * - pipes inside wiki-links `[[Target|Label]]`
 */
export function splitGfmTableLineCells(line: string): string[] {
  let s = line.trim();
  if (!s) return [''];
  if (s.startsWith('|')) {
    s = s.slice(1);
  }
  // Strip trailing pipe only if it is not escaped by an odd number of backslashes
  if (s.endsWith('|')) {
    let bsCount = 0;
    for (let i = s.length - 2; i >= 0 && s[i] === '\\'; i--) {
      bsCount += 1;
    }
    if (bsCount % 2 === 0) {
      s = s.slice(0, -1);
    }
  }

  const cells: string[] = [];
  let buf = '';
  let inCode = false;
  let wikiDepth = 0;

  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\' && i + 1 < s.length) {
      buf += ch + s[i + 1];
      i += 1;
      continue;
    }
    if (ch === '`') {
      inCode = !inCode;
      buf += ch;
      continue;
    }
    if (!inCode && ch === '[' && s[i + 1] === '[') {
      wikiDepth += 1;
      buf += '[[';
      i += 1;
      continue;
    }
    if (!inCode && wikiDepth > 0 && ch === ']' && s[i + 1] === ']') {
      wikiDepth = Math.max(0, wikiDepth - 1);
      buf += ']]';
      i += 1;
      continue;
    }
    if (ch === '|' && !inCode && wikiDepth === 0) {
      cells.push(buf.trim());
      buf = '';
      continue;
    }
    buf += ch;
  }
  cells.push(buf.trim());
  return cells;
}

/**
 * Decodes a raw GFM cell string into natural editor text:
 * - `<br>` / `<br/>` -> `\n`
 * - `\|` (outside backticks) -> `|`
 */
export function decodeTableCellForEditor(rawCell: string): string {
  const withBreaks = rawCell.trim().replace(/<br\s*\/?>/gi, '\n');
  let out = '';
  let inCode = false;
  for (let i = 0; i < withBreaks.length; i++) {
    const ch = withBreaks[i];
    if (ch === '`') {
      inCode = !inCode;
      out += ch;
      continue;
    }
    if (!inCode && ch === '\\' && withBreaks[i + 1] === '|') {
      out += '|';
      i += 1;
      continue;
    }
    out += ch;
  }
  return out;
}

/**
 * Encodes an in-cell editor string back into a safe single-line GFM cell string:
 * - `\r?\n` -> `<br>`
 * - unescaped bare `|` outside backticks and wiki-links -> `\|`
 */
export function encodeTableCellForMarkdown(editorValue: string): string {
  const normalized = editorValue.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const escapeSegment = (seg: string): string => {
    let out = '';
    let inCode = false;
    let wikiDepth = 0;
    for (let i = 0; i < seg.length; i++) {
      const ch = seg[i];
      if (ch === '\\' && i + 1 < seg.length) {
        out += ch + seg[i + 1];
        i += 1;
        continue;
      }
      if (ch === '`') {
        inCode = !inCode;
        out += ch;
        continue;
      }
      if (!inCode && ch === '[' && seg[i + 1] === '[') {
        wikiDepth += 1;
        out += '[[';
        i += 1;
        continue;
      }
      if (!inCode && wikiDepth > 0 && ch === ']' && seg[i + 1] === ']') {
        wikiDepth = Math.max(0, wikiDepth - 1);
        out += ']]';
        i += 1;
        continue;
      }
      if (ch === '|' && !inCode && wikiDepth === 0) {
        out += '\\|';
        continue;
      }
      out += ch;
    }
    return out.trim();
  };

  return lines.map(escapeSegment).join('<br>');
}

function parseAlignCell(raw: string): TableAlign {
  const c = raw.trim();
  if (c.startsWith(':') && c.endsWith(':')) return 'center';
  if (c.endsWith(':')) return 'right';
  return 'left';
}

function formatAlignDelimiter(align: TableAlign): string {
  if (align === 'center') return ':---:';
  if (align === 'right') return '---:';
  return ':---';
}

export function parseGfmTableRaw(raw: string): EditableTableModel {
  const lines = raw
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((l) => l.trim() !== '');

  if (lines.length === 0) {
    return {
      headers: ['列 1', '列 2'],
      alignments: ['left', 'left'],
      rows: [['', '']],
    };
  }

  const rawHeaders = splitGfmTableLineCells(lines[0]).map(decodeTableCellForEditor);
  const hasSep =
    lines.length >= 2 &&
    splitGfmTableLineCells(lines[1]).every((c) => /^:?-{2,}:?$/.test(c.trim()));

  const rawAligns = hasSep
    ? splitGfmTableLineCells(lines[1]).map(parseAlignCell)
    : rawHeaders.map((): TableAlign => 'left');

  const dataStart = hasSep ? 2 : 1;
  const rawRows = lines
    .slice(dataStart)
    .map((line) => splitGfmTableLineCells(line).map(decodeTableCellForEditor));

  const colCount = Math.max(
    1,
    rawHeaders.length,
    rawAligns.length,
    ...rawRows.map((r) => r.length)
  );

  const padRow = (arr: string[]): string[] => {
    if (arr.length === colCount) return arr;
    if (arr.length > colCount) return arr.slice(0, colCount);
    return [...arr, ...Array(colCount - arr.length).fill('')];
  };

  const headers = padRow(rawHeaders);
  const alignments: TableAlign[] = Array.from(
    { length: colCount },
    (_, idx) => rawAligns[idx] || 'left'
  );
  const rows = rawRows.map(padRow);

  return { headers, alignments, rows };
}

export function serializeGfmTable(model: EditableTableModel): string {
  const colCount = Math.max(1, model.headers.length);
  const headers = Array.from({ length: colCount }, (_, c) =>
    encodeTableCellForMarkdown(model.headers[c] ?? '')
  );
  const delimiters = Array.from({ length: colCount }, (_, c) =>
    formatAlignDelimiter(model.alignments[c] || 'left')
  );
  const rows = model.rows.map((row) =>
    Array.from({ length: colCount }, (_, c) =>
      encodeTableCellForMarkdown(row[c] ?? '')
    )
  );

  const formatLine = (cells: string[]) =>
    `| ${cells.map((c) => (c === '' ? ' ' : c)).join(' | ')} |`;

  return [
    formatLine(headers),
    formatLine(delimiters),
    ...rows.map(formatLine),
  ].join('\n');
}

export function updateTableCell(
  model: EditableTableModel,
  rowIndex: number,
  colIndex: number,
  nextValue: string
): EditableTableModel {
  if (colIndex < 0 || colIndex >= model.headers.length) return model;
  if (rowIndex === -1) {
    const headers = model.headers.slice();
    headers[colIndex] = nextValue;
    return { ...model, headers };
  }
  if (rowIndex < 0 || rowIndex >= model.rows.length) return model;
  const rows = model.rows.map((r, idx) => {
    if (idx !== rowIndex) return r;
    const copy = r.slice();
    copy[colIndex] = nextValue;
    return copy;
  });
  return { ...model, rows };
}

export function insertTableRowAt(
  model: EditableTableModel,
  targetRowIndex: number,
  position: 'above' | 'below'
): { model: EditableTableModel; insertedRowIndex: number } {
  const colCount = Math.max(1, model.headers.length);
  const blankRow = Array<string>(colCount).fill('');
  const clampedBase =
    model.rows.length === 0
      ? 0
      : Math.max(0, Math.min(model.rows.length - 1, targetRowIndex));
  const insertAt =
    model.rows.length === 0
      ? 0
      : position === 'above'
        ? clampedBase
        : clampedBase + 1;
  const rows = [
    ...model.rows.slice(0, insertAt),
    blankRow,
    ...model.rows.slice(insertAt),
  ];
  return {
    model: { ...model, rows },
    insertedRowIndex: insertAt,
  };
}

export function deleteTableRowAt(
  model: EditableTableModel,
  rowIndex: number
): { model: EditableTableModel; nextFocusRowIndex: number } {
  const colCount = Math.max(1, model.headers.length);
  if (model.rows.length <= 1) {
    return {
      model: { ...model, rows: [Array<string>(colCount).fill('')] },
      nextFocusRowIndex: 0,
    };
  }
  if (rowIndex < 0 || rowIndex >= model.rows.length) {
    return { model, nextFocusRowIndex: 0 };
  }
  const rows = model.rows.filter((_, idx) => idx !== rowIndex);
  return {
    model: { ...model, rows },
    nextFocusRowIndex: Math.min(rowIndex, rows.length - 1),
  };
}

export function insertTableColAt(
  model: EditableTableModel,
  targetColIndex: number,
  position: 'left' | 'right',
  defaultHeader = ''
): { model: EditableTableModel; insertedColIndex: number } {
  const colCount = Math.max(1, model.headers.length);
  const clamped = Math.max(0, Math.min(colCount - 1, targetColIndex));
  const insertAt = position === 'left' ? clamped : clamped + 1;

  const headers = [
    ...model.headers.slice(0, insertAt),
    defaultHeader,
    ...model.headers.slice(insertAt),
  ];
  const alignments: TableAlign[] = [
    ...model.alignments.slice(0, insertAt),
    'left',
    ...model.alignments.slice(insertAt),
  ];
  const rows = model.rows.map((row) => [
    ...row.slice(0, insertAt),
    '',
    ...row.slice(insertAt),
  ]);

  return {
    model: { headers, alignments, rows },
    insertedColIndex: insertAt,
  };
}

export function deleteTableColAt(
  model: EditableTableModel,
  colIndex: number
): { model: EditableTableModel; nextFocusColIndex: number } {
  if (model.headers.length <= 1) {
    return {
      model: {
        headers: [''],
        alignments: ['left'],
        rows: model.rows.map(() => ['']),
      },
      nextFocusColIndex: 0,
    };
  }
  if (colIndex < 0 || colIndex >= model.headers.length) {
    return { model, nextFocusColIndex: 0 };
  }
  const headers = model.headers.filter((_, idx) => idx !== colIndex);
  const alignments = model.alignments.filter((_, idx) => idx !== colIndex);
  const rows = model.rows.map((row) => row.filter((_, idx) => idx !== colIndex));
  return {
    model: { headers, alignments, rows },
    nextFocusColIndex: Math.min(colIndex, headers.length - 1),
  };
}

export function setTableColAlignment(
  model: EditableTableModel,
  colIndex: number,
  align: TableAlign
): EditableTableModel {
  if (colIndex < 0 || colIndex >= model.alignments.length) return model;
  const alignments = model.alignments.slice();
  alignments[colIndex] = align;
  return { ...model, alignments };
}

export function tableModelToTsv(model: EditableTableModel): string {
  const cleanCell = (v: string) => v.replace(/\t/g, ' ').replace(/\r?\n/g, ' ');
  return [
    model.headers.map(cleanCell).join('\t'),
    ...model.rows.map((r) => r.map(cleanCell).join('\t')),
  ].join('\n');
}

function stripInlineMarkdownSyntax(cell: string): string {
  return cell
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/(\*\*|__|~~|==|\*|_)/g, '')
    .trim();
}

function estimateVisualUnits(str: string): number {
  let units = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    units += code > 0x024f ? 1.85 : 1;
  }
  return units;
}

/**
 * Classifies each table column so short field/type/status columns stay crisp on single
 * lines (`nowrap`) and never split identifiers (`projectId` -> `proje`/`ctId` or
 * `Integer` -> `Inte`/`ger`), while long prose columns receive comfortable flexible width.
 */
export function computeSmartColumnProfiles(
  model: EditableTableModel
): TableColumnProfile[] {
  const colCount = model.headers.length;
  const profiles: TableColumnProfile[] = [];

  for (let c = 0; c < colCount; c++) {
    const samples = [
      model.headers[c] || '',
      ...model.rows.map((r) => r[c] || ''),
    ];

    let maxLineUnits = 0;
    let hasInlineCode = false;
    for (const sample of samples) {
      if (/`[^`]+`/.test(sample)) {
        hasInlineCode = true;
      }
      const lines = sample.split('\n');
      for (const ln of lines) {
        const plain = stripInlineMarkdownSyntax(ln);
        maxLineUnits = Math.max(maxLineUnits, estimateVisualUnits(plain));
      }
    }

    if (maxLineUnits <= 26) {
      const estimatedPx = Math.round(maxLineUnits * 8.4 + (hasInlineCode ? 38 : 28));
      profiles.push({
        kind: 'compact',
        nowrap: true,
        minWidthPx: Math.max(68, Math.min(220, estimatedPx)),
      });
    } else if (maxLineUnits <= 42) {
      profiles.push({
        kind: 'medium',
        nowrap: false,
        minWidthPx: Math.max(140, Math.min(220, Math.round(maxLineUnits * 5.6))),
      });
    } else {
      profiles.push({
        kind: 'prose',
        nowrap: false,
        minWidthPx: colCount >= 5 ? 200 : 240,
      });
    }
  }

  // If ALL columns are compact (e.g. a small 3-col metric table), keep nowrap false on wide tables > 6 cols only if needed
  return profiles;
}

import { getDocumentKind } from './docType';
import type { DocKind } from '../types/editor';

/* ============================================================================
 * 1. Zero-Dependency Line Diff Engine (LCS with Large-File Guard)
 * ============================================================================ */

export type DiffLineKind = 'equal' | 'add' | 'remove';

export interface DiffLine {
  kind: DiffLineKind;
  oldLineNumber?: number;
  newLineNumber?: number;
  text: string;
}

export interface LineDiffResult {
  lines: DiffLine[];
  addedCount: number;
  removedCount: number;
  unchangedCount: number;
  truncated?: boolean;
}

const MAX_LCS_CELLS = 450_000;

/**
 * Computes a clean line-by-line diff between oldText and newText.
 * Trims common prefix/suffix first so large files with localized edits remain fast.
 */
export function computeLineDiff(oldText: string, newText: string): LineDiffResult {
  if (oldText === newText) {
    const raw = oldText === '' ? [] : oldText.split('\n');
    return {
      lines: raw.map((text, idx) => ({
        kind: 'equal',
        oldLineNumber: idx + 1,
        newLineNumber: idx + 1,
        text,
      })),
      addedCount: 0,
      removedCount: 0,
      unchangedCount: raw.length,
    };
  }

  const oldLines = oldText === '' ? [] : oldText.replace(/\r\n/g, '\n').split('\n');
  const newLines = newText === '' ? [] : newText.replace(/\r\n/g, '\n').split('\n');

  let prefix = 0;
  const minLen = Math.min(oldLines.length, newLines.length);
  while (prefix < minLen && oldLines[prefix] === newLines[prefix]) {
    prefix++;
  }

  let suffix = 0;
  while (
    suffix < minLen - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) {
    suffix++;
  }

  const midOld = oldLines.slice(prefix, oldLines.length - suffix);
  const midNew = newLines.slice(prefix, newLines.length - suffix);

  const resultLines: DiffLine[] = [];
  for (let i = 0; i < prefix; i++) {
    resultLines.push({
      kind: 'equal',
      oldLineNumber: i + 1,
      newLineNumber: i + 1,
      text: oldLines[i],
    });
  }

  let addedCount = 0;
  let removedCount = 0;
  let unchangedCount = prefix + suffix;
  let truncated = false;

  const m = midOld.length;
  const n = midNew.length;

  if (m === 0) {
    for (let j = 0; j < n; j++) {
      resultLines.push({
        kind: 'add',
        newLineNumber: prefix + j + 1,
        text: midNew[j],
      });
      addedCount++;
    }
  } else if (n === 0) {
    for (let i = 0; i < m; i++) {
      resultLines.push({
        kind: 'remove',
        oldLineNumber: prefix + i + 1,
        text: midOld[i],
      });
      removedCount++;
    }
  } else if (m * n <= MAX_LCS_CELLS) {
    // Standard DP LCS table stored in flat Int32Array for minimal allocations
    const stride = n + 1;
    const dp = new Int32Array((m + 1) * stride);
    for (let i = m - 1; i >= 0; i--) {
      const rowOffset = i * stride;
      const nextRowOffset = (i + 1) * stride;
      for (let j = n - 1; j >= 0; j--) {
        if (midOld[i] === midNew[j]) {
          dp[rowOffset + j] = dp[nextRowOffset + j + 1] + 1;
        } else {
          const down = dp[nextRowOffset + j];
          const right = dp[rowOffset + j + 1];
          dp[rowOffset + j] = down >= right ? down : right;
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (midOld[i] === midNew[j]) {
        resultLines.push({
          kind: 'equal',
          oldLineNumber: prefix + i + 1,
          newLineNumber: prefix + j + 1,
          text: midOld[i],
        });
        unchangedCount++;
        i++;
        j++;
      } else if (dp[(i + 1) * stride + j] >= dp[i * stride + j + 1]) {
        resultLines.push({
          kind: 'remove',
          oldLineNumber: prefix + i + 1,
          text: midOld[i],
        });
        removedCount++;
        i++;
      } else {
        resultLines.push({
          kind: 'add',
          newLineNumber: prefix + j + 1,
          text: midNew[j],
        });
        addedCount++;
        j++;
      }
    }
    while (i < m) {
      resultLines.push({
        kind: 'remove',
        oldLineNumber: prefix + i + 1,
        text: midOld[i],
      });
      removedCount++;
      i++;
    }
    while (j < n) {
      resultLines.push({
        kind: 'add',
        newLineNumber: prefix + j + 1,
        text: midNew[j],
      });
      addedCount++;
      j++;
    }
  } else {
    // Fallback for huge divergent files: emit linear remove + add block safely without OOM
    truncated = true;
    const cap = 600;
    for (let i = 0; i < Math.min(m, cap); i++) {
      resultLines.push({
        kind: 'remove',
        oldLineNumber: prefix + i + 1,
        text: midOld[i],
      });
      removedCount++;
    }
    for (let j = 0; j < Math.min(n, cap); j++) {
      resultLines.push({
        kind: 'add',
        newLineNumber: prefix + j + 1,
        text: midNew[j],
      });
      addedCount++;
    }
  }

  for (let k = 0; k < suffix; k++) {
    const oldIdx = oldLines.length - suffix + k;
    const newIdx = newLines.length - suffix + k;
    resultLines.push({
      kind: 'equal',
      oldLineNumber: oldIdx + 1,
      newLineNumber: newIdx + 1,
      text: oldLines[oldIdx],
    });
  }

  return {
    lines: resultLines,
    addedCount,
    removedCount,
    unchangedCount,
    truncated,
  };
}

/* ============================================================================
 * 2. Cross-Format WikiLink Target Parser
 *    Supports:
 *      [[paper.pdf#p5]] / [[paper.pdf#page=12]]
 *      [[book.epub#c2]] / [[book.epub#chapter=3]]
 *      [[budget.xlsx#Sheet1!B4]] / [[budget.xlsx#B4]]
 *      [[note#Heading|Display Alias]]
 * ============================================================================ */

export interface ParsedCrossFormatLink {
  raw: string;
  targetName: string;
  alias?: string;
  fragment?: string;
  pageNumber?: number;
  chapterIndex?: number; // 0-based
  sheetName?: string;
  sheetRow?: number; // 0-based
  sheetCol?: number; // 0-based
  heading?: string;
}

function lettersToColIndex(letters: string): number {
  let idx = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i++) {
    idx = idx * 26 + (upper.charCodeAt(i) - 64);
  }
  return idx - 1;
}

export function parseCrossFormatWikiLink(rawInput: string): ParsedCrossFormatLink {
  const cleaned = rawInput.trim().replace(/^\[\[/, '').replace(/\]\]$/, '').trim();
  const [leftPart, aliasPart] = cleaned.split('|');
  const alias = aliasPart?.trim() || undefined;
  const hashIdx = leftPart.indexOf('#');

  const targetName = (hashIdx === -1 ? leftPart : leftPart.slice(0, hashIdx)).trim();
  const fragment = hashIdx === -1 ? undefined : leftPart.slice(hashIdx + 1).trim();

  const parsed: ParsedCrossFormatLink = {
    raw: rawInput,
    targetName,
    alias,
    fragment: fragment || undefined,
  };

  if (!fragment) return parsed;

  // PDF page: #p5, #page=5, #page5, #第5页
  const pdfPageMatch = /^(?:p(?:age)?\s*=?\s*(\d+)|第\s*(\d+)\s*页)$/i.exec(fragment);
  if (pdfPageMatch) {
    const num = Number.parseInt(pdfPageMatch[1] || pdfPageMatch[2], 10);
    if (Number.isFinite(num) && num >= 1) {
      parsed.pageNumber = num;
      return parsed;
    }
  }

  // EPUB chapter: #c2, #ch=2, #chapter=2, #第2章 (1-based user input -> 0-based index)
  const epubChapterMatch = /^(?:c(?:h(?:apter)?)?\s*=?\s*(\d+)|第\s*(\d+)\s*章)$/i.exec(fragment);
  if (epubChapterMatch) {
    const num = Number.parseInt(epubChapterMatch[1] || epubChapterMatch[2], 10);
    if (Number.isFinite(num) && num >= 1) {
      parsed.chapterIndex = num - 1;
      return parsed;
    }
  }

  // Sheet cell: #Sheet1!B4 or #B4
  const sheetCellMatch = /^(?:([^!]+)!)?\$?([A-Za-z]{1,3})\$?(\d+)$/.exec(fragment);
  if (sheetCellMatch) {
    const col = lettersToColIndex(sheetCellMatch[2]);
    const row = Number.parseInt(sheetCellMatch[3], 10) - 1;
    if (col >= 0 && row >= 0) {
      if (sheetCellMatch[1]?.trim()) {
        parsed.sheetName = sheetCellMatch[1].trim();
      }
      parsed.sheetCol = col;
      parsed.sheetRow = row;
      return parsed;
    }
  }

  // Otherwise treat as Markdown heading anchor
  parsed.heading = fragment;
  return parsed;
}

/* ============================================================================
 * 3. Sidebar Workspace File Tree Filter Helper (Pure & Recursive)
 * ============================================================================ */

export type SidebarFileFilterType = 'all' | 'docs' | 'sheet' | 'books' | 'image';

export interface FilterableTreeEntry {
  name: string;
  relativePath: string;
  isDir: boolean;
  children?: FilterableTreeEntry[];
}

export function matchesSidebarFilterType(
  fileName: string,
  filterType: SidebarFileFilterType
): boolean {
  if (filterType === 'all') return true;
  const kind: DocKind = getDocumentKind({ title: fileName, filePath: fileName });
  if (filterType === 'docs') return kind === 'markdown' || kind === 'docx';
  if (filterType === 'sheet') return kind === 'sheet';
  if (filterType === 'books') return kind === 'pdf' || kind === 'epub';
  if (filterType === 'image') return kind === 'image';
  return true;
}

export function filterWorkspaceTree<T extends FilterableTreeEntry>(
  entries: T[],
  query: string,
  filterType: SidebarFileFilterType
): T[] {
  const q = query.trim().toLowerCase();
  if (!q && filterType === 'all') return entries;

  const result: T[] = [];
  for (const entry of entries) {
    if (entry.isDir) {
      const filteredChildren = entry.children
        ? filterWorkspaceTree(entry.children as T[], query, filterType)
        : [];
      const dirNameMatches = Boolean(q) && entry.name.toLowerCase().includes(q) && filterType === 'all';
      if (filteredChildren.length > 0 || dirNameMatches) {
        result.push({
          ...entry,
          children: filteredChildren,
        });
      }
    } else {
      const typeOk = matchesSidebarFilterType(entry.name, filterType);
      const queryOk =
        !q ||
        entry.name.toLowerCase().includes(q) ||
        entry.relativePath.toLowerCase().includes(q);
      if (typeOk && queryOk) {
        result.push(entry);
      }
    }
  }
  return result;
}

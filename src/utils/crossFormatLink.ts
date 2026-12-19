import type { DocKind } from '../types/editor';
import { detectDocKindFromName } from './docType';

export type CrossFormatAnchorType = 'none' | 'heading' | 'pdf-page' | 'sheet-cell' | 'epub-chapter';

export interface ParsedCrossFormatLink {
  raw: string;
  targetName: string;
  docKind: DocKind;
  alias?: string;
  anchorRaw?: string;
  anchorType: CrossFormatAnchorType;
  pdfPage?: number;
  sheetName?: string;
  cellRef?: string;
  epubChapter?: number;
  heading?: string;
}

/**
 * Parses extended `[[file#anchor|alias]]` cross-format knowledge links:
 *  - `[[架构白皮书.pdf#p5]]` / `[[架构白皮书.pdf#page=5]]`
 *  - `[[财务表.xlsx#Sheet1!B4]]` / `[[财务表.xlsx#B4]]`
 *  - `[[电子书.epub#c3]]` / `[[电子书.epub#ch=3]]`
 *  - `[[读书笔记#核心观点]]` / `[[读书笔记.md#核心观点|查看观点]]`
 */
export function parseCrossFormatWikiLink(rawInner: string): ParsedCrossFormatLink | null {
  const cleaned = String(rawInner || '').trim();
  if (!cleaned) return null;

  const pipeIdx = cleaned.indexOf('|');
  const targetAndAnchor = (pipeIdx >= 0 ? cleaned.slice(0, pipeIdx) : cleaned).trim();
  const alias = pipeIdx >= 0 ? cleaned.slice(pipeIdx + 1).trim() || undefined : undefined;

  if (!targetAndAnchor) return null;

  const hashIdx = targetAndAnchor.indexOf('#');
  const targetName = (hashIdx >= 0 ? targetAndAnchor.slice(0, hashIdx) : targetAndAnchor).trim();
  const anchorRaw =
    hashIdx >= 0 ? targetAndAnchor.slice(hashIdx + 1).trim() || undefined : undefined;

  if (!targetName) return null;

  const docKind = detectDocKindFromName(targetName);
  const result: ParsedCrossFormatLink = {
    raw: cleaned,
    targetName,
    docKind,
    alias,
    anchorRaw,
    anchorType: 'none',
  };

  if (!anchorRaw) return result;

  if (docKind === 'pdf') {
    const m = anchorRaw.match(/^(?:p|page=?)(\d+)$/i);
    if (m) {
      result.anchorType = 'pdf-page';
      result.pdfPage = Math.max(1, Number(m[1]));
      return result;
    }
  }

  if (docKind === 'epub') {
    const m = anchorRaw.match(/^(?:c|ch|chapter=?)(\d+)$/i);
    if (m) {
      result.anchorType = 'epub-chapter';
      result.epubChapter = Math.max(1, Number(m[1]));
      return result;
    }
  }

  if (docKind === 'sheet') {
    const sheetCellMatch = anchorRaw.match(/^(?:([^!]+)!)?([A-Za-z]{1,3}\d{1,6})$/);
    if (sheetCellMatch) {
      result.anchorType = 'sheet-cell';
      if (sheetCellMatch[1]) {
        result.sheetName = sheetCellMatch[1].trim();
      }
      result.cellRef = sheetCellMatch[2].toUpperCase();
      return result;
    }
  }

  result.anchorType = 'heading';
  result.heading = anchorRaw;
  return result;
}

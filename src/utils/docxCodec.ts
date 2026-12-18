import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { DocxPreservedContext } from './docBinaryStore';
import { sanitizeUrl } from './markdown';
import {
  escapeXml,
  findChild,
  findChildren,
  findDescendants,
  getAttr,
  getTextContent,
  isXmlNode,
  matchTagName,
  parseXml,
  type MiniXmlNode,
} from './xmlMini';

export interface ParsedDocxResult {
  html: string;
  plainText: string;
  preserved: DocxPreservedContext;
}

interface RelEntry {
  id: string;
  type: string;
  target: string;
  external: boolean;
}

interface StyleRule {
  headingLevel?: 1 | 2 | 3 | 4 | 5 | 6;
  fontFamily?: string;
  fontSizePt?: number;
  bold?: boolean;
  italic?: boolean;
  color?: string;
  align?: string;
  firstLineChars?: number;
}

interface RunStyleState {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  code?: boolean;
  sup?: boolean;
  sub?: boolean;
  fontFamily?: string;
  fontSizePt?: number;
  color?: string;
  bgColor?: string;
}

const HIGHLIGHT_COLOR_MAP: Record<string, string> = {
  yellow: '#FEF08A',
  green: '#BBF7D0',
  cyan: '#A5F3FC',
  magenta: '#F5D0FE',
  blue: '#BFDBFE',
  red: '#FECACA',
  darkBlue: '#93C5FD',
  darkCyan: '#67E8F9',
  darkGreen: '#86EFAC',
  darkMagenta: '#E9D5FF',
  darkRed: '#FCA5A5',
  darkYellow: '#FDE047',
  darkGray: '#D4D4D8',
  lightGray: '#E4E4E7',
  black: '#27272A',
};

function escapeHtmlAttr(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeHtmlText(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function inferImageMime(path: string): string | null {
  const lower = path.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.webp')) return 'image/webp';
  return null;
}

function normalizeHexColor(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim().replace(/^#/, '');
  if (!trimmed || trimmed.toLowerCase() === 'auto' || trimmed.toLowerCase() === 'none') {
    return undefined;
  }
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) {
    return `#${trimmed.toUpperCase()}`;
  }
  if (/^[0-9a-fA-F]{3}$/.test(trimmed)) {
    const [r, g, b] = trimmed.split('');
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return undefined;
}

function cssColorToHex6(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  const hex = normalizeHexColor(trimmed);
  if (hex) return hex.slice(1);
  const rgbMatch = trimmed.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgbMatch) {
    const toHex = (n: string) =>
      Math.max(0, Math.min(255, Number(n))).toString(16).padStart(2, '0').toUpperCase();
    return `${toHex(rgbMatch[1])}${toHex(rgbMatch[2])}${toHex(rgbMatch[3])}`;
  }
  return undefined;
}

function parseBoolProp(el: MiniXmlNode | undefined): boolean | undefined {
  if (!el) return undefined;
  const val = getAttr(el, 'val');
  if (val === undefined || val === '' || val === '1' || val.toLowerCase() === 'true' || val.toLowerCase() === 'on') {
    return true;
  }
  if (val === '0' || val.toLowerCase() === 'false' || val.toLowerCase() === 'off') {
    return false;
  }
  return true;
}

function parseRels(xml: string | undefined): Map<string, RelEntry> {
  const map = new Map<string, RelEntry>();
  if (!xml) return map;
  const root = parseXml(xml);
  for (const rel of findDescendants(root, 'Relationship')) {
    const id = getAttr(rel, 'Id');
    const type = getAttr(rel, 'Type') || '';
    const target = getAttr(rel, 'Target') || '';
    const mode = getAttr(rel, 'TargetMode') || '';
    if (id) {
      map.set(id, {
        id,
        type,
        target,
        external: mode.toLowerCase() === 'external',
      });
    }
  }
  return map;
}

function headingLevelFromStyleIdOrName(val?: string): 1 | 2 | 3 | 4 | 5 | 6 | undefined {
  if (!val) return undefined;
  const lower = val.trim().toLowerCase();
  if (lower === 'title') return 1;
  const m = lower.match(/^(?:heading|标题|h)\s*([1-6])$/);
  if (m) return Number(m[1]) as 1 | 2 | 3 | 4 | 5 | 6;
  if (/^[1-6]$/.test(lower)) return Number(lower) as 1 | 2 | 3 | 4 | 5 | 6;
  return undefined;
}

function parseRunStyleFromRPr(rPr: MiniXmlNode | undefined): RunStyleState {
  if (!rPr) return {};
  const style: RunStyleState = {};
  const b = findChild(rPr, 'b');
  if (b) style.bold = parseBoolProp(b);
  const i = findChild(rPr, 'i');
  if (i) style.italic = parseBoolProp(i);
  const u = findChild(rPr, 'u');
  if (u) {
    const uVal = getAttr(u, 'val');
    style.underline = uVal !== 'none';
  }
  const strike = findChild(rPr, 'strike') || findChild(rPr, 'dstrike');
  if (strike) style.strike = parseBoolProp(strike);

  const rFonts = findChild(rPr, 'rFonts');
  if (rFonts) {
    const eastAsia = getAttr(rFonts, 'eastAsia');
    const ascii = getAttr(rFonts, 'ascii');
    const font = eastAsia || ascii;
    if (font) {
      style.fontFamily = font;
      if (/consolas|courier|monaco|jetbrains|fira\s*code/i.test(font)) {
        style.code = true;
      }
    }
  }

  const sz = findChild(rPr, 'sz');
  const szVal = getAttr(sz, 'val');
  if (szVal && /^\d+$/.test(szVal)) {
    style.fontSizePt = Number(szVal) / 2;
  }

  const color = findChild(rPr, 'color');
  const colorHex = normalizeHexColor(getAttr(color, 'val'));
  if (colorHex) style.color = colorHex;

  const highlight = findChild(rPr, 'highlight');
  const hlVal = getAttr(highlight, 'val');
  if (hlVal && HIGHLIGHT_COLOR_MAP[hlVal]) {
    style.bgColor = HIGHLIGHT_COLOR_MAP[hlVal];
  }
  const shd = findChild(rPr, 'shd');
  const shdFill = normalizeHexColor(getAttr(shd, 'fill'));
  if (shdFill) style.bgColor = shdFill;

  const vertAlign = findChild(rPr, 'vertAlign');
  const vaVal = getAttr(vertAlign, 'val');
  if (vaVal === 'superscript') style.sup = true;
  if (vaVal === 'subscript') style.sub = true;

  return style;
}

function parseStylesXml(xml: string | undefined): {
  defaultStyle: StyleRule;
  styles: Map<string, StyleRule>;
} {
  const defaultStyle: StyleRule = {};
  const styles = new Map<string, StyleRule>();
  if (!xml) return { defaultStyle, styles };

  const root = parseXml(xml);
  const docDefaults = findDescendants(root, 'docDefaults')[0];
  if (docDefaults) {
    const rPr = findDescendants(docDefaults, 'rPr')[0];
    const rs = parseRunStyleFromRPr(rPr);
    defaultStyle.fontFamily = rs.fontFamily;
    defaultStyle.fontSizePt = rs.fontSizePt;
    defaultStyle.color = rs.color;
  }

  for (const styleEl of findDescendants(root, 'style')) {
    const styleId = getAttr(styleEl, 'styleId');
    if (!styleId) continue;
    const nameEl = findChild(styleEl, 'name');
    const styleName = getAttr(nameEl, 'val');
    const pPr = findChild(styleEl, 'pPr');
    const rPr = findChild(styleEl, 'rPr');
    const rs = parseRunStyleFromRPr(rPr);

    const jcVal = getAttr(findChild(pPr || { tag: '', attrs: {}, children: [] }, 'jc'), 'val');
    const outlineEl = pPr ? findChild(pPr, 'outlineLvl') : undefined;
    const outlineVal = getAttr(outlineEl, 'val');
    const headingLevel =
      headingLevelFromStyleIdOrName(styleId) ||
      headingLevelFromStyleIdOrName(styleName) ||
      (outlineVal && /^[0-5]$/.test(outlineVal)
        ? ((Number(outlineVal) + 1) as 1 | 2 | 3 | 4 | 5 | 6)
        : undefined);

    styles.set(styleId, {
      headingLevel,
      fontFamily: rs.fontFamily,
      fontSizePt: rs.fontSizePt,
      bold: rs.bold,
      italic: rs.italic,
      color: rs.color,
      align: jcVal === 'both' ? 'justify' : jcVal,
    });
  }

  return { defaultStyle, styles };
}

function parseNumberingXml(xml: string | undefined): Map<string, 'ul' | 'ol'> {
  const numMap = new Map<string, 'ul' | 'ol'>();
  if (!xml) return numMap;
  const root = parseXml(xml);
  const abstractKind = new Map<string, 'ul' | 'ol'>();

  for (const abs of findDescendants(root, 'abstractNum')) {
    const absId = getAttr(abs, 'abstractNumId');
    if (!absId) continue;
    const firstLvl = findChild(abs, 'lvl');
    const fmtEl = firstLvl ? findChild(firstLvl, 'numFmt') : undefined;
    const fmt = (getAttr(fmtEl, 'val') || '').toLowerCase();
    abstractKind.set(absId, fmt === 'bullet' || !fmt ? 'ul' : 'ol');
  }

  for (const num of findDescendants(root, 'num')) {
    const numId = getAttr(num, 'numId');
    const absRef = findChild(num, 'abstractNumId');
    const absId = getAttr(absRef, 'val');
    if (numId && absId) {
      numMap.set(numId, abstractKind.get(absId) || 'ul');
    }
  }

  return numMap;
}

function resolveMediaDataUrl(
  target: string,
  entries: Record<string, Uint8Array>
): string | null {
  const cleanTarget = target.replace(/^\/+/, '');
  const candidates = [
    cleanTarget.startsWith('word/') ? cleanTarget : `word/${cleanTarget}`,
    cleanTarget,
  ];
  for (const path of candidates) {
    const bytes = entries[path];
    if (!bytes) continue;
    const mime = inferImageMime(path);
    if (!mime) continue;
    return `data:${mime};base64,${bytesToBase64(bytes)}`;
  }
  return null;
}

function wrapInlineHtml(textHtml: string, style: RunStyleState): string {
  if (!textHtml) return '';
  let out = textHtml;
  if (style.code) {
    out = `<code>${out}</code>`;
  }
  if (style.bold) out = `<strong>${out}</strong>`;
  if (style.italic) out = `<em>${out}</em>`;
  if (style.underline) out = `<u>${out}</u>`;
  if (style.strike) out = `<s>${out}</s>`;
  if (style.sup) out = `<sup>${out}</sup>`;
  if (style.sub) out = `<sub>${out}</sub>`;

  const cssParts: string[] = [];
  if (style.fontFamily && !style.code) cssParts.push(`font-family:${style.fontFamily}`);
  if (style.fontSizePt) cssParts.push(`font-size:${style.fontSizePt}pt`);
  if (style.color) cssParts.push(`color:${style.color}`);
  if (style.bgColor) cssParts.push(`background-color:${style.bgColor}`);

  if (cssParts.length > 0) {
    out = `<span style="${escapeHtmlAttr(cssParts.join(';'))}">${out}</span>`;
  }
  return out;
}

function parseDocxRun(
  runNode: MiniXmlNode,
  rels: Map<string, RelEntry>,
  entries: Record<string, Uint8Array>
): { html: string; isPageBreakOnly: boolean } {
  const rPr = findChild(runNode, 'rPr');
  const style = parseRunStyleFromRPr(rPr);
  const parts: string[] = [];
  let hasPageBreak = false;
  let hasOtherContent = false;

  for (const child of runNode.children) {
    if (!isXmlNode(child)) continue;

    if (matchTagName(child.tag, 't') || matchTagName(child.tag, 'delText')) {
      const txt = getTextContent(child);
      if (txt) {
        hasOtherContent = true;
        parts.push(wrapInlineHtml(escapeHtmlText(txt), style));
      }
    } else if (matchTagName(child.tag, 'tab')) {
      hasOtherContent = true;
      parts.push('&nbsp;&nbsp;&nbsp;&nbsp;');
    } else if (matchTagName(child.tag, 'br')) {
      const brType = getAttr(child, 'type');
      if (brType === 'page') {
        hasPageBreak = true;
      } else {
        hasOtherContent = true;
        parts.push('<br />');
      }
    } else if (matchTagName(child.tag, 'drawing') || matchTagName(child.tag, 'pict')) {
      const blip = findDescendants(child, 'blip')[0];
      const imageData = findDescendants(child, 'imagedata')[0];
      const rId =
        getAttr(blip, 'embed') ||
        getAttr(blip, 'link') ||
        getAttr(imageData, 'id');
      if (rId) {
        const rel = rels.get(rId);
        if (rel && !rel.external) {
          const dataUrl = resolveMediaDataUrl(rel.target, entries);
          if (dataUrl) {
            const extent = findDescendants(child, 'extent')[0];
            const cx = Number(getAttr(extent, 'cx') || '0');
            const widthPx = cx > 0 ? Math.max(40, Math.min(640, Math.round(cx / 9525))) : undefined;
            const styleStr = widthPx ? `max-width:100%;width:${widthPx}px;height:auto` : 'max-width:100%;height:auto';
            hasOtherContent = true;
            parts.push(`<img src="${escapeHtmlAttr(dataUrl)}" alt="文档图片" style="${styleStr}" />`);
          }
        }
      }
    }
  }

  return {
    html: parts.join(''),
    isPageBreakOnly: hasPageBreak && !hasOtherContent,
  };
}

function parseDocxParagraph(
  pNode: MiniXmlNode,
  rels: Map<string, RelEntry>,
  entries: Record<string, Uint8Array>,
  styles: Map<string, StyleRule>,
  numbering: Map<string, 'ul' | 'ol'>
): {
  kind: 'block' | 'list' | 'page-break';
  listType?: 'ul' | 'ol';
  html: string;
} {
  const pPr = findChild(pNode, 'pPr');
  const pStyleId = getAttr(pPr ? findChild(pPr, 'pStyle') : undefined, 'val');
  const styleRule = pStyleId ? styles.get(pStyleId) : undefined;
  const outlineLvl = getAttr(pPr ? findChild(pPr, 'outlineLvl') : undefined, 'val');

  let headingLevel =
    styleRule?.headingLevel ||
    headingLevelFromStyleIdOrName(pStyleId) ||
    (outlineLvl && /^[0-5]$/.test(outlineLvl)
      ? ((Number(outlineLvl) + 1) as 1 | 2 | 3 | 4 | 5 | 6)
      : undefined);

  const numPr = pPr ? findChild(pPr, 'numPr') : undefined;
  const numId = getAttr(numPr ? findChild(numPr, 'numId') : undefined, 'val');
  const listKind = numId && numId !== '0' ? numbering.get(numId) || 'ul' : undefined;

  const jcVal = getAttr(pPr ? findChild(pPr, 'jc') : undefined, 'val') || styleRule?.align;
  const align = jcVal === 'both' ? 'justify' : jcVal;

  const indEl = pPr ? findChild(pPr, 'ind') : undefined;
  const firstLineChars = Number(getAttr(indEl, 'firstLineChars') || '0');
  const firstLineTwips = Number(getAttr(indEl, 'firstLine') || '0');
  const hasFirstIndent = firstLineChars >= 100 || firstLineTwips >= 200;

  const spacingEl = pPr ? findChild(pPr, 'spacing') : undefined;
  const lineVal = Number(getAttr(spacingEl, 'line') || '0');
  const lineRule = getAttr(spacingEl, 'lineRule') || 'auto';
  let lineHeight: string | undefined;
  if (lineVal > 0 && lineRule === 'auto') {
    const ratio = Math.round((lineVal / 240) * 100) / 100;
    if (ratio >= 1 && ratio <= 3) {
      lineHeight = String(ratio);
    }
  }

  const pBdr = pPr ? findChild(pPr, 'pBdr') : undefined;
  const hasLeftBorder = Boolean(pBdr && findChild(pBdr, 'left') && !findChild(pBdr, 'top'));
  const shdFill = normalizeHexColor(getAttr(pPr ? findChild(pPr, 'shd') : undefined, 'fill'));

  const inlineParts: string[] = [];
  let isPageBreakOnly = false;

  for (const child of pNode.children) {
    if (!isXmlNode(child)) continue;
    if (matchTagName(child.tag, 'r')) {
      const parsedRun = parseDocxRun(child, rels, entries);
      if (parsedRun.isPageBreakOnly && inlineParts.length === 0) {
        isPageBreakOnly = true;
      }
      if (parsedRun.html) {
        isPageBreakOnly = false;
        inlineParts.push(parsedRun.html);
      }
    } else if (matchTagName(child.tag, 'hyperlink')) {
      const rId = getAttr(child, 'id');
      const anchor = getAttr(child, 'anchor');
      const rel = rId ? rels.get(rId) : undefined;
      const href = sanitizeUrl(rel?.target || (anchor ? `#${anchor}` : '#'));
      const linkInner: string[] = [];
      for (const linkChild of findChildren(child, 'r')) {
        const r = parseDocxRun(linkChild, rels, entries);
        if (r.html) linkInner.push(r.html);
      }
      if (linkInner.length > 0) {
        inlineParts.push(
          `<a href="${escapeHtmlAttr(href)}" target="_blank" rel="noopener noreferrer">${linkInner.join('')}</a>`
        );
      }
    }
  }

  if (isPageBreakOnly) {
    return {
      kind: 'page-break',
      html: '<hr data-page-break="true" />',
    };
  }

  const innerHtml = inlineParts.join('') || '<br />';

  if (listKind && !headingLevel) {
    return {
      kind: 'list',
      listType: listKind,
      html: `<li>${innerHtml}</li>`,
    };
  }

  const css: string[] = [];
  if (align && ['left', 'center', 'right', 'justify'].includes(align)) {
    css.push(`text-align:${align}`);
  }
  if (hasFirstIndent && !headingLevel) {
    css.push('text-indent:2em');
  }
  if (lineHeight) {
    css.push(`line-height:${lineHeight}`);
  }
  if (shdFill && !hasLeftBorder) {
    css.push(`background-color:${shdFill}`);
  }

  const styleAttr = css.length > 0 ? ` style="${escapeHtmlAttr(css.join(';'))}"` : '';

  if (headingLevel) {
    return {
      kind: 'block',
      html: `<h${headingLevel}${styleAttr}>${innerHtml}</h${headingLevel}>`,
    };
  }

  if (hasLeftBorder) {
    return {
      kind: 'block',
      html: `<blockquote${styleAttr}>${innerHtml}</blockquote>`,
    };
  }

  return {
    kind: 'block',
    html: `<p${styleAttr}>${innerHtml}</p>`,
  };
}

function parseDocxTable(
  tblNode: MiniXmlNode,
  rels: Map<string, RelEntry>,
  entries: Record<string, Uint8Array>,
  styles: Map<string, StyleRule>,
  numbering: Map<string, 'ul' | 'ol'>
): string {
  const trNodes = findChildren(tblNode, 'tr');
  if (trNodes.length === 0) return '';

  interface CellMeta {
    html: string;
    colspan: number;
    rowspan: number;
    skip: boolean;
    isHeader: boolean;
    bgColor?: string;
  }

  const grid: CellMeta[][] = [];

  for (let rIdx = 0; rIdx < trNodes.length; rIdx++) {
    const tr = trNodes[rIdx];
    const trPr = findChild(tr, 'trPr');
    const isTblHeader = Boolean(trPr && findChild(trPr, 'tblHeader'));
    const rowCells: CellMeta[] = [];

    let logicalColIdx = 0;
    for (const tc of findChildren(tr, 'tc')) {
      const tcPr = findChild(tc, 'tcPr');
      const gridSpanVal = Number(getAttr(tcPr ? findChild(tcPr, 'gridSpan') : undefined, 'val') || '1');
      const colspan = Number.isFinite(gridSpanVal) && gridSpanVal > 1 ? gridSpanVal : 1;

      const vMergeEl = tcPr ? findChild(tcPr, 'vMerge') : undefined;
      const vMergeVal = getAttr(vMergeEl, 'val');
      const isVMergeContinue = Boolean(vMergeEl && vMergeVal !== 'restart');

      const bgColor = normalizeHexColor(getAttr(tcPr ? findChild(tcPr, 'shd') : undefined, 'fill'));

      const cellBlocks: string[] = [];
      for (const p of findChildren(tc, 'p')) {
        const parsed = parseDocxParagraph(p, rels, entries, styles, numbering);
        if (parsed.kind === 'list') {
          cellBlocks.push(`<${parsed.listType || 'ul'}>${parsed.html}</${parsed.listType || 'ul'}>`);
        } else {
          cellBlocks.push(parsed.html);
        }
      }

      rowCells.push({
        html: cellBlocks.join('') || '<p><br /></p>',
        colspan,
        rowspan: 1,
        skip: isVMergeContinue,
        isHeader: isTblHeader || rIdx === 0,
        bgColor,
      });

      if (isVMergeContinue && rIdx > 0) {
        for (let up = rIdx - 1; up >= 0; up--) {
          let cursor = 0;
          let matchedAbove: CellMeta | undefined;
          for (const candidate of grid[up] || []) {
            if (cursor === logicalColIdx) {
              matchedAbove = candidate;
              break;
            }
            cursor += candidate.colspan;
          }
          if (matchedAbove && !matchedAbove.skip) {
            matchedAbove.rowspan += 1;
            break;
          }
        }
      }
      logicalColIdx += colspan;
    }

    grid.push(rowCells);
  }

  const rowsHtml = grid
    .map((row) => {
      const cellsHtml = row
        .filter((cell) => !cell.skip)
        .map((cell) => {
          const tag = cell.isHeader ? 'th' : 'td';
          const attrs: string[] = [];
          if (cell.colspan > 1) attrs.push(`colspan="${cell.colspan}"`);
          if (cell.rowspan > 1) attrs.push(`rowspan="${cell.rowspan}"`);
          if (cell.bgColor) attrs.push(`style="background-color:${escapeHtmlAttr(cell.bgColor)}"`);
          const attrStr = attrs.length > 0 ? ` ${attrs.join(' ')}` : '';
          return `<${tag}${attrStr}>${cell.html}</${tag}>`;
        })
        .join('');
      return `<tr>${cellsHtml}</tr>`;
    })
    .join('');

  return `<table><tbody>${rowsHtml}</tbody></table>`;
}

/**
 * Extracts readable plain text from rich Word HTML for search and stats.
 */
export function extractPlainTextFromHtml(html: string): string {
  const root = parseXml(html, { htmlMode: true });
  const parts: string[] = [];
  const walk = (node: MiniXmlNode) => {
    for (const child of node.children) {
      if (typeof child === 'string') {
        parts.push(child);
      } else {
        const tag = child.tag.toLowerCase();
        if (tag === 'br') {
          parts.push('\n');
        } else {
          walk(child);
          if (/^(p|h[1-6]|li|tr|blockquote|div|pre)$/.test(tag)) {
            parts.push('\n');
          }
        }
      }
    }
  };
  walk(root);
  return parts.join('').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Sanitizes rich Word HTML so unsafe tags, event attributes, and dangerous URLs cannot persist.
 */
export function sanitizeRichWordHtml(html: string): string {
  const root = parseXml(html, { htmlMode: true });
  const BLOCKED_TAGS = new Set(['script', 'style', 'iframe', 'object', 'embed', 'form', 'link', 'meta']);
  const VOID_TAGS = new Set(['br', 'hr', 'img']);

  const serialize = (node: MiniXmlNode): string => {
    const out: string[] = [];
    for (const child of node.children) {
      if (typeof child === 'string') {
        out.push(escapeHtmlText(child));
        continue;
      }
      const tag = child.tag.toLowerCase();
      if (BLOCKED_TAGS.has(tag)) continue;

      const safeAttrs: string[] = [];
      for (const [k, v] of Object.entries(child.attrs)) {
        const kl = k.toLowerCase();
        if (kl.startsWith('on')) continue;
        if (kl === 'href' || kl === 'src') {
          safeAttrs.push(`${kl}="${escapeHtmlAttr(sanitizeUrl(v))}"`);
        } else if (
          kl === 'style' ||
          kl === 'colspan' ||
          kl === 'rowspan' ||
          kl === 'alt' ||
          kl === 'target' ||
          kl === 'rel' ||
          kl === 'data-page-break'
        ) {
          safeAttrs.push(`${kl}="${escapeHtmlAttr(v)}"`);
        }
      }
      const attrStr = safeAttrs.length > 0 ? ` ${safeAttrs.join(' ')}` : '';
      if (VOID_TAGS.has(tag)) {
        out.push(`<${tag}${attrStr} />`);
      } else {
        out.push(`<${tag}${attrStr}>${serialize(child)}</${tag}>`);
      }
    }
    return out.join('');
  };

  return serialize(root) || '<p><br /></p>';
}

/**
 * Parses a .docx binary buffer into sanitized Word-compatible HTML and preserved package parts.
 */
export function parseDocxBytes(bytes: Uint8Array): ParsedDocxResult {
  const entries = unzipSync(bytes);
  const docXmlBytes = entries['word/document.xml'];
  if (!docXmlBytes) {
    throw new Error('无效的 .docx 文件：缺少 word/document.xml');
  }

  const docXml = strFromU8(docXmlBytes);
  const relsXml = entries['word/_rels/document.xml.rels']
    ? strFromU8(entries['word/_rels/document.xml.rels'])
    : undefined;
  const stylesXml = entries['word/styles.xml'] ? strFromU8(entries['word/styles.xml']) : undefined;
  const numberingXml = entries['word/numbering.xml']
    ? strFromU8(entries['word/numbering.xml'])
    : undefined;

  const rels = parseRels(relsXml);
  const { styles } = parseStylesXml(stylesXml);
  const numbering = parseNumberingXml(numberingXml);

  const docRoot = parseXml(docXml);
  const body = findDescendants(docRoot, 'body')[0];
  if (!body) {
    throw new Error('无效的 .docx 文件：缺少正文节点 w:body');
  }

  const blocksHtml: string[] = [];
  let pendingListType: 'ul' | 'ol' | null = null;
  let pendingListItems: string[] = [];

  const flushList = () => {
    if (pendingListType && pendingListItems.length > 0) {
      blocksHtml.push(`<${pendingListType}>${pendingListItems.join('')}</${pendingListType}>`);
    }
    pendingListType = null;
    pendingListItems = [];
  };

  const processBodyElement = (el: MiniXmlNode) => {
    if (matchTagName(el.tag, 'sdt')) {
      const sdtContent = findChild(el, 'sdtContent');
      if (sdtContent) {
        for (const sub of sdtContent.children) {
          if (isXmlNode(sub)) processBodyElement(sub);
        }
      }
      return;
    }

    if (matchTagName(el.tag, 'p')) {
      const parsed = parseDocxParagraph(el, rels, entries, styles, numbering);
      if (parsed.kind === 'list') {
        const nextType = parsed.listType || 'ul';
        if (pendingListType && pendingListType !== nextType) {
          flushList();
        }
        pendingListType = nextType;
        pendingListItems.push(parsed.html);
      } else {
        flushList();
        blocksHtml.push(parsed.html);
      }
      return;
    }

    if (matchTagName(el.tag, 'tbl')) {
      flushList();
      const tblHtml = parseDocxTable(el, rels, entries, styles, numbering);
      if (tblHtml) blocksHtml.push(tblHtml);
    }
  };

  for (const child of body.children) {
    if (isXmlNode(child)) {
      processBodyElement(child);
    }
  }
  flushList();

  const preservedEntries: Record<string, Uint8Array> = {};
  for (const [key, val] of Object.entries(entries)) {
    if (key === 'word/document.xml' || key === 'word/_rels/document.xml.rels') {
      continue;
    }
    if (key.startsWith('word/media/')) {
      continue;
    }
    preservedEntries[key] = val;
  }

  const rawHtml = blocksHtml.join('\n') || '<p><br /></p>';
  const html = sanitizeRichWordHtml(rawHtml);
  return {
    html,
    plainText: extractPlainTextFromHtml(html),
    preserved: { preservedEntries },
  };
}

function parseCssDeclarations(styleStr?: string): Record<string, string> {
  const map: Record<string, string> = {};
  if (!styleStr) return map;
  for (const decl of styleStr.split(';')) {
    const idx = decl.indexOf(':');
    if (idx === -1) continue;
    const prop = decl.slice(0, idx).trim().toLowerCase();
    const val = decl.slice(idx + 1).trim();
    if (prop && val) map[prop] = val;
  }
  return map;
}

function parseFontSizeToPt(raw?: string): number | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim().toLowerCase();
  const ptMatch = trimmed.match(/^(\d+(?:\.\d+)?)pt$/);
  if (ptMatch) return Number(ptMatch[1]);
  const pxMatch = trimmed.match(/^(\d+(?:\.\d+)?)px$/);
  if (pxMatch) return Math.round((Number(pxMatch[1]) * 0.75) * 2) / 2;
  return undefined;
}

function parseImageSizeFromBytes(bytes: Uint8Array, mime: string): { widthPx: number; heightPx: number } {
  if (mime === 'image/png' && bytes.length >= 24) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const w = view.getUint32(16, false);
    const h = view.getUint32(20, false);
    if (w > 0 && h > 0) return { widthPx: w, heightPx: h };
  }
  if (mime === 'image/gif' && bytes.length >= 10) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const w = view.getUint16(6, true);
    const h = view.getUint16(8, true);
    if (w > 0 && h > 0) return { widthPx: w, heightPx: h };
  }
  if (mime === 'image/jpeg' && bytes.length >= 4) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) break;
      const marker = bytes[offset + 1];
      const segLen = (bytes[offset + 2] << 8) | bytes[offset + 3];
      if (marker >= 0xc0 && marker <= 0xc3) {
        const h = (bytes[offset + 5] << 8) | bytes[offset + 6];
        const w = (bytes[offset + 7] << 8) | bytes[offset + 8];
        if (w > 0 && h > 0) return { widthPx: w, heightPx: h };
      }
      if (segLen < 2) break;
      offset += 2 + segLen;
    }
  }
  return { widthPx: 520, heightPx: 320 };
}

interface BuildContext {
  nextRelId: number;
  mediaCounter: number;
  mediaFiles: Record<string, Uint8Array>;
  extraRels: Array<{ id: string; type: string; target: string; external?: boolean }>;
  imageExts: Set<string>;
}

function buildRunXml(text: string, state: RunStyleState): string {
  const rPrParts: string[] = [];
  const font = state.code ? 'Consolas' : state.fontFamily;
  if (font) {
    const escFont = escapeXml(font);
    rPrParts.push(`<w:rFonts w:ascii="${escFont}" w:hAnsi="${escFont}" w:eastAsia="${escFont}" w:cs="${escFont}"/>`);
  }
  if (state.bold) rPrParts.push('<w:b/>');
  if (state.italic) rPrParts.push('<w:i/>');
  if (state.underline) rPrParts.push('<w:u w:val="single"/>');
  if (state.strike) rPrParts.push('<w:strike/>');
  if (state.sup) rPrParts.push('<w:vertAlign w:val="superscript"/>');
  if (state.sub) rPrParts.push('<w:vertAlign w:val="subscript"/>');
  if (state.color) rPrParts.push(`<w:color w:val="${escapeXml(state.color)}"/>`);
  if (state.fontSizePt) {
    const halfPts = Math.max(12, Math.round(state.fontSizePt * 2));
    rPrParts.push(`<w:sz w:val="${halfPts}"/><w:szCs w:val="${halfPts}"/>`);
  }
  const bg = state.code && !state.bgColor ? 'F4F4F5' : state.bgColor;
  if (bg) {
    rPrParts.push(`<w:shd w:val="clear" w:color="auto" w:fill="${escapeXml(bg)}"/>`);
  }

  const rPr = rPrParts.length > 0 ? `<w:rPr>${rPrParts.join('')}</w:rPr>` : '';
  return `<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;
}

function serializeInlineNodesToRuns(
  children: Array<MiniXmlNode | string>,
  inherited: RunStyleState,
  ctx: BuildContext
): string {
  const out: string[] = [];

  for (const child of children) {
    if (typeof child === 'string') {
      if (child) out.push(buildRunXml(child, inherited));
      continue;
    }

    const tag = child.tag.toLowerCase();
    if (tag === 'br') {
      out.push('<w:r><w:br/></w:r>');
      continue;
    }

    if (tag === 'img') {
      const src = child.attrs.src || '';
      const dataMatch = src.match(/^data:image\/(png|jpeg|jpg|gif|webp);base64,([a-z0-9+/=]+)$/i);
      if (dataMatch) {
        const rawExt = dataMatch[1].toLowerCase();
        const ext = rawExt === 'jpeg' ? 'jpg' : rawExt;
        const mime = `image/${rawExt === 'jpg' ? 'jpeg' : rawExt}`;
        const bytes = base64ToBytes(dataMatch[2]);
        ctx.mediaCounter += 1;
        const mediaPath = `word/media/image${ctx.mediaCounter}.${ext}`;
        ctx.mediaFiles[mediaPath] = bytes;
        ctx.imageExts.add(ext);
        const relId = `rId${ctx.nextRelId++}`;
        ctx.extraRels.push({
          id: relId,
          type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
          target: `media/image${ctx.mediaCounter}.${ext}`,
        });

        const dim = parseImageSizeFromBytes(bytes, mime);
        const css = parseCssDeclarations(child.attrs.style);
        const styleWidthPx = css.width?.endsWith('px') ? Number(css.width.slice(0, -2)) : 0;
        const targetWidthPx = styleWidthPx > 0 ? styleWidthPx : Math.min(dim.widthPx, 560);
        const targetHeightPx = Math.max(
          20,
          Math.round((dim.heightPx / Math.max(1, dim.widthPx)) * targetWidthPx)
        );
        const maxCx = 5486400; // ~15.24 cm (A4 content width)
        let cx = Math.round(targetWidthPx * 9525);
        let cy = Math.round(targetHeightPx * 9525);
        if (cx > maxCx) {
          cy = Math.round((cy * maxCx) / cx);
          cx = maxCx;
        }
        const docPrId = ctx.mediaCounter;
        out.push(
          `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${docPrId}" name="Picture ${docPrId}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${docPrId}" name="image${docPrId}.${ext}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
        );
      }
      continue;
    }

    const nextState: RunStyleState = { ...inherited };
    if (tag === 'strong' || tag === 'b') nextState.bold = true;
    if (tag === 'em' || tag === 'i') nextState.italic = true;
    if (tag === 'u') nextState.underline = true;
    if (tag === 's' || tag === 'del' || tag === 'strike') nextState.strike = true;
    if (tag === 'code') nextState.code = true;
    if (tag === 'sup') nextState.sup = true;
    if (tag === 'sub') nextState.sub = true;
    if (tag === 'mark') nextState.bgColor = 'FEF08A';

    const css = parseCssDeclarations(child.attrs.style);
    if (css['font-family']) {
      nextState.fontFamily = css['font-family'].split(',')[0].replace(/["']/g, '').trim();
    }
    const fontPt = parseFontSizeToPt(css['font-size']);
    if (fontPt) nextState.fontSizePt = fontPt;
    const fg = cssColorToHex6(css.color || child.attrs.color);
    if (fg) nextState.color = fg;
    const bg = cssColorToHex6(css['background-color']);
    if (bg) nextState.bgColor = bg;
    if (css['font-weight'] === 'bold' || Number(css['font-weight']) >= 600) nextState.bold = true;
    if (css['font-style'] === 'italic') nextState.italic = true;
    if (css['text-decoration']?.includes('underline')) nextState.underline = true;
    if (css['text-decoration']?.includes('line-through')) nextState.strike = true;

    if (tag === 'a') {
      const href = sanitizeUrl(child.attrs.href || '#');
      const linkState: RunStyleState = {
        ...nextState,
        color: nextState.color || '2563EB',
        underline: true,
      };
      const innerRuns = serializeInlineNodesToRuns(child.children, linkState, ctx);
      if (href !== '#') {
        const relId = `rId${ctx.nextRelId++}`;
        ctx.extraRels.push({
          id: relId,
          type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink',
          target: href,
          external: true,
        });
        out.push(`<w:hyperlink r:id="${relId}">${innerRuns}</w:hyperlink>`);
      } else {
        out.push(innerRuns);
      }
      continue;
    }

    out.push(serializeInlineNodesToRuns(child.children, nextState, ctx));
  }

  return out.join('');
}

function buildParagraphXml(
  node: MiniXmlNode,
  ctx: BuildContext,
  options?: { listNumId?: 1 | 2; blockquote?: boolean; codeBlock?: boolean }
): string {
  const tag = node.tag.toLowerCase();
  const css = parseCssDeclarations(node.attrs.style);
  const pPr: string[] = [];

  const headingMatch = tag.match(/^h([1-6])$/);
  let defaultRun: RunStyleState = {};

  if (headingMatch) {
    const level = Number(headingMatch[1]);
    pPr.push(`<w:pStyle w:val="Heading${level}"/>`);
    const headingPt: Record<number, number> = { 1: 22, 2: 16, 3: 13.5, 4: 12, 5: 11, 6: 10.5 };
    defaultRun = { bold: true, fontSizePt: headingPt[level] };
  }

  if (options?.listNumId) {
    pPr.push(
      `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${options.listNumId}"/></w:numPr>`
    );
  }

  const align = css['text-align'] || node.attrs.align;
  if (align) {
    const mapped = align === 'justify' ? 'both' : align;
    if (['left', 'center', 'right', 'both'].includes(mapped)) {
      pPr.push(`<w:jc w:val="${mapped}"/>`);
    }
  }

  if (css['text-indent'] && css['text-indent'] !== '0' && css['text-indent'] !== '0px') {
    pPr.push('<w:ind w:firstLineChars="200" w:firstLine="420"/>');
  }

  if (options?.blockquote) {
    pPr.push(
      '<w:pBdr><w:left w:val="single" w:sz="18" w:space="12" w:color="94A3B8"/></w:pBdr>',
      '<w:ind w:left="360"/>',
      '<w:shd w:val="clear" w:color="auto" w:fill="F8FAFC"/>'
    );
    defaultRun = { ...defaultRun, color: '475569' };
  } else if (options?.codeBlock) {
    pPr.push(
      '<w:pBdr><w:top w:val="single" w:sz="4" w:space="4" w:color="E4E4E7"/><w:left w:val="single" w:sz="4" w:space="6" w:color="E4E4E7"/><w:bottom w:val="single" w:sz="4" w:space="4" w:color="E4E4E7"/><w:right w:val="single" w:sz="4" w:space="6" w:color="E4E4E7"/></w:pBdr>',
      '<w:shd w:val="clear" w:color="auto" w:fill="F4F4F5"/>'
    );
    defaultRun = { ...defaultRun, fontFamily: 'Consolas', fontSizePt: 10 };
  } else {
    const bgHex = cssColorToHex6(css['background-color']);
    if (bgHex) {
      pPr.push(`<w:shd w:val="clear" w:color="auto" w:fill="${bgHex}"/>`);
    }
  }

  const lineHeightNum = Number(css['line-height'] || '0');
  const lineSpacing =
    lineHeightNum >= 1 && lineHeightNum <= 3
      ? Math.round(lineHeightNum * 240)
      : 300; // 1.25x comfortable default
  const afterSpacing = headingMatch ? 120 : 140;
  pPr.push(`<w:spacing w:after="${afterSpacing}" w:line="${lineSpacing}" w:lineRule="auto"/>`);

  const runsXml = serializeInlineNodesToRuns(node.children, defaultRun, ctx);
  const pPrXml = pPr.length > 0 ? `<w:pPr>${pPr.join('')}</w:pPr>` : '';
  return `<w:p>${pPrXml}${runsXml}</w:p>`;
}

function buildTableXml(tableNode: MiniXmlNode, ctx: BuildContext): string {
  const trNodes = findDescendants(tableNode, 'tr');
  if (trNodes.length === 0) return '';

  let maxCols = 1;
  for (const tr of trNodes) {
    let cols = 0;
    for (const child of tr.children) {
      if (isXmlNode(child) && (child.tag === 'td' || child.tag === 'th')) {
        const span = Number(child.attrs.colspan || '1');
        cols += Number.isFinite(span) && span > 1 ? span : 1;
      }
    }
    if (cols > maxCols) maxCols = cols;
  }

  const colWidth = Math.max(900, Math.floor(9026 / maxCols));
  const tblGrid = `<w:tblGrid>${Array.from({ length: maxCols }, () => `<w:gridCol w:w="${colWidth}"/>`).join('')}</w:tblGrid>`;
  const tblPr =
    '<w:tblPr><w:tblW w:w="9026" w:type="dxa"/><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:left w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:right w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/></w:tblBorders><w:tblCellMar><w:top w:w="90" w:type="dxa"/><w:left w:w="120" w:type="dxa"/><w:bottom w:w="90" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tblCellMar></w:tblPr>';

  const activeRowSpans: Array<{ remaining: number; colspan: number }> = Array.from(
    { length: maxCols },
    () => ({ remaining: 0, colspan: 1 })
  );

  const rowsXml = trNodes
    .map((tr) => {
      const cellsXml: string[] = [];
      let colCursor = 0;

      const emitContinueCellIfNeeded = () => {
        while (colCursor < maxCols && activeRowSpans[colCursor].remaining > 0) {
          const span = activeRowSpans[colCursor].colspan;
          activeRowSpans[colCursor].remaining -= 1;
          const spanXml = span > 1 ? `<w:gridSpan w:val="${span}"/>` : '';
          cellsXml.push(
            `<w:tc><w:tcPr><w:tcW w:w="${colWidth * span}" w:type="dxa"/>${spanXml}<w:vMerge/></w:tcPr><w:p/></w:tc>`
          );
          colCursor += span;
        }
      };

      for (const cell of tr.children) {
        if (!isXmlNode(cell) || (cell.tag !== 'td' && cell.tag !== 'th')) continue;
        emitContinueCellIfNeeded();

        const colspan = Math.max(1, Number(cell.attrs.colspan || '1') || 1);
        const rowspan = Math.max(1, Number(cell.attrs.rowspan || '1') || 1);
        const css = parseCssDeclarations(cell.attrs.style);
        const bgHex =
          cssColorToHex6(css['background-color']) || (cell.tag === 'th' ? 'F1F5F9' : undefined);

        if (rowspan > 1 && colCursor < maxCols) {
          activeRowSpans[colCursor] = { remaining: rowspan - 1, colspan };
        }

        const tcPrParts = [`<w:tcW w:w="${colWidth * colspan}" w:type="dxa"/>`];
        if (colspan > 1) tcPrParts.push(`<w:gridSpan w:val="${colspan}"/>`);
        if (rowspan > 1) tcPrParts.push('<w:vMerge w:val="restart"/>');
        if (bgHex) tcPrParts.push(`<w:shd w:val="clear" w:color="auto" w:fill="${bgHex}"/>`);

        const innerParas: string[] = [];
        const hasBlockChildren = cell.children.some(
          (c) => isXmlNode(c) && /^(p|div|h[1-6]|ul|ol|blockquote)$/.test(c.tag)
        );
        if (hasBlockChildren) {
          for (const sub of cell.children) {
            if (!isXmlNode(sub)) continue;
            innerParas.push(buildParagraphXml(sub, ctx));
          }
        } else {
          const fakePara: MiniXmlNode = {
            tag: cell.tag === 'th' ? 'p' : 'p',
            attrs: cell.attrs,
            children:
              cell.tag === 'th'
                ? [{ tag: 'strong', attrs: {}, children: cell.children }]
                : cell.children,
          };
          innerParas.push(buildParagraphXml(fakePara, ctx));
        }

        cellsXml.push(
          `<w:tc><w:tcPr>${tcPrParts.join('')}</w:tcPr>${innerParas.join('') || '<w:p/>'}</w:tc>`
        );
        colCursor += colspan;
      }

      emitContinueCellIfNeeded();
      return `<w:tr>${cellsXml.join('')}</w:tr>`;
    })
    .join('');

  return `<w:tbl>${tblPr}${tblGrid}${rowsXml}</w:tbl>`;
}

function serializeBlocksToBodyXml(root: MiniXmlNode, ctx: BuildContext): string[] {
  const out: string[] = [];

  const visit = (node: MiniXmlNode) => {
    for (const child of node.children) {
      if (typeof child === 'string') {
        if (child.trim()) {
          out.push(
            buildParagraphXml({ tag: 'p', attrs: {}, children: [child] }, ctx)
          );
        }
        continue;
      }

      const tag = child.tag.toLowerCase();
      if (tag === 'div' || tag === 'section' || tag === 'article' || tag === 'main') {
        const hasBlockChild = child.children.some(
          (c) =>
            isXmlNode(c) &&
            /^(p|div|h[1-6]|ul|ol|table|blockquote|pre|hr)$/.test(c.tag.toLowerCase())
        );
        if (hasBlockChild) {
          visit(child);
        } else {
          out.push(buildParagraphXml(child, ctx));
        }
      } else if (tag === 'ul' || tag === 'ol') {
        const numId: 1 | 2 = tag === 'ul' ? 1 : 2;
        for (const li of child.children) {
          if (isXmlNode(li) && li.tag.toLowerCase() === 'li') {
            out.push(buildParagraphXml(li, ctx, { listNumId: numId }));
          }
        }
      } else if (tag === 'table') {
        const tbl = buildTableXml(child, ctx);
        if (tbl) out.push(tbl);
      } else if (tag === 'blockquote') {
        const nestedParas = findChildren(child, 'p');
        if (nestedParas.length > 0) {
          for (const p of nestedParas) {
            out.push(buildParagraphXml(p, ctx, { blockquote: true }));
          }
        } else {
          out.push(buildParagraphXml(child, ctx, { blockquote: true }));
        }
      } else if (tag === 'pre') {
        const text = getTextContent(child);
        for (const line of text.split(/\r?\n/)) {
          out.push(
            buildParagraphXml({ tag: 'p', attrs: {}, children: [line || ' '] }, ctx, {
              codeBlock: true,
            })
          );
        }
      } else if (tag === 'hr') {
        if (child.attrs['data-page-break'] === 'true') {
          out.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
        } else {
          out.push(
            '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="4" w:color="CBD5E1"/></w:pBdr></w:pPr></w:p>'
          );
        }
      } else {
        out.push(buildParagraphXml(child, ctx));
      }
    }
  };

  visit(root);
  return out;
}

const DEFAULT_STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="Microsoft YaHei" w:eastAsia="Microsoft YaHei" w:hAnsi="Microsoft YaHei" w:cs="Microsoft YaHei"/>
        <w:sz w:val="22"/>
        <w:szCs w:val="22"/>
        <w:color w:val="18181B"/>
      </w:rPr>
    </w:rPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:qFormat/>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/>
    <w:basedOn w:val="Normal"/>
    <w:qFormat/>
    <w:pPr><w:outlineLvl w:val="0"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="44"/><w:szCs w:val="44"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/>
    <w:basedOn w:val="Normal"/>
    <w:qFormat/>
    <w:pPr><w:outlineLvl w:val="1"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading3">
    <w:name w:val="heading 3"/>
    <w:basedOn w:val="Normal"/>
    <w:qFormat/>
    <w:pPr><w:outlineLvl w:val="2"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="27"/><w:szCs w:val="27"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading4">
    <w:name w:val="heading 4"/>
    <w:basedOn w:val="Normal"/>
    <w:qFormat/>
    <w:pPr><w:outlineLvl w:val="3"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr>
  </w:style>
</w:styles>`;

const DEFAULT_NUMBERING_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:abstractNum w:abstractNumId="0">
    <w:lvl w:ilvl="0">
      <w:start w:val="1"/>
      <w:numFmt w:val="bullet"/>
      <w:lvlText w:val="•"/>
      <w:lvlJc w:val="left"/>
      <w:pPr><w:ind w:left="420" w:hanging="240"/></w:pPr>
    </w:lvl>
  </w:abstractNum>
  <w:abstractNum w:abstractNumId="1">
    <w:lvl w:ilvl="0">
      <w:start w:val="1"/>
      <w:numFmt w:val="decimal"/>
      <w:lvlText w:val="%1."/>
      <w:lvlJc w:val="left"/>
      <w:pPr><w:ind w:left="420" w:hanging="240"/></w:pPr>
    </w:lvl>
  </w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
  <w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>
</w:numbering>`;

const ROOT_RELS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

function buildContentTypesXml(
  existingXml: string | undefined,
  imageExts: Set<string>,
  hasNumbering: boolean
): string {
  const defaults = new Map<string, string>([
    ['rels', 'application/vnd.openxmlformats-package.relationships+xml'],
    ['xml', 'application/xml'],
  ]);
  const extMime: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
  };
  for (const ext of imageExts) {
    if (extMime[ext]) defaults.set(ext, extMime[ext]);
  }

  if (!existingXml) {
    const defTags = Array.from(defaults.entries())
      .map(([ext, ct]) => `<Default Extension="${ext}" ContentType="${ct}"/>`)
      .join('');
    const numOverride = hasNumbering
      ? '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>'
      : '';
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${defTags}<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>${numOverride}</Types>`;
  }

  let out = existingXml;
  for (const [ext, ct] of defaults.entries()) {
    if (!new RegExp(`Extension=["']${ext}["']`, 'i').test(out)) {
      out = out.replace(
        '</Types>',
        `<Default Extension="${ext}" ContentType="${ct}"/></Types>`
      );
    }
  }
  return out;
}

/**
 * Serializes sanitized Word HTML into a standards-compliant .docx ZIP buffer
 * compatible with WPS Office and Microsoft Word.
 */
export function buildDocxBytes(
  html: string,
  _title?: string,
  preserved?: DocxPreservedContext | null
): Uint8Array {
  const safeHtml = sanitizeRichWordHtml(html);
  const root = parseXml(safeHtml, { htmlMode: true });

  const preservedFiles = preserved?.preservedEntries || {};
  const hasPreservedStyles = Boolean(preservedFiles['word/styles.xml']);

  const baseRels: Array<{ id: string; type: string; target: string; external?: boolean }> = [
    {
      id: 'rId1',
      type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles',
      target: 'styles.xml',
    },
    {
      id: 'rId2',
      type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering',
      target: 'numbering.xml',
    },
  ];

  let nextRelIdx = 3;
  const extraPreservedTargets = Object.keys(preservedFiles).filter((k) =>
    /^word\/(header\d+|footer\d+|settings|fontTable|theme\/theme\d+)\.xml$/i.test(k)
  );
  for (const k of extraPreservedTargets) {
    const relTarget = k.slice('word/'.length);
    const typeName = k.includes('header')
      ? 'header'
      : k.includes('footer')
        ? 'footer'
        : k.includes('settings')
          ? 'settings'
          : k.includes('fontTable')
            ? 'fontTable'
            : 'theme';
    baseRels.push({
      id: `rId${nextRelIdx++}`,
      type: `http://schemas.openxmlformats.org/officeDocument/2006/relationships/${typeName}`,
      target: relTarget,
    });
  }

  const ctx: BuildContext = {
    nextRelId: nextRelIdx,
    mediaCounter: 0,
    mediaFiles: {},
    extraRels: [],
    imageExts: new Set<string>(),
  };

  const bodyElements = serializeBlocksToBodyXml(root, ctx);
  if (bodyElements.length === 0) {
    bodyElements.push('<w:p/>');
  }

  const sectPr =
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1800" w:bottom="1440" w:left="1800" w:header="851" w:footer="992" w:gutter="0"/></w:sectPr>';
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">${'<w:body>'}${bodyElements.join('')}${sectPr}</w:body></w:document>`;

  const allRels = [...baseRels, ...ctx.extraRels];
  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${allRels
    .map((r) => {
      const modeAttr = r.external ? ' TargetMode="External"' : '';
      return `<Relationship Id="${escapeXml(r.id)}" Type="${escapeXml(r.type)}" Target="${escapeXml(r.target)}"${modeAttr}/>`;
    })
    .join('')}</Relationships>`;

  const zipEntries: Record<string, Uint8Array> = {};
  for (const [k, v] of Object.entries(preservedFiles)) {
    zipEntries[k] = v;
  }

  const existingCt = preservedFiles['[Content_Types].xml']
    ? strFromU8(preservedFiles['[Content_Types].xml'])
    : undefined;

  zipEntries['[Content_Types].xml'] = strToU8(
    buildContentTypesXml(existingCt, ctx.imageExts, true)
  );
  if (!zipEntries['_rels/.rels']) {
    zipEntries['_rels/.rels'] = strToU8(ROOT_RELS_XML);
  }
  if (!hasPreservedStyles) {
    zipEntries['word/styles.xml'] = strToU8(DEFAULT_STYLES_XML);
  }
  zipEntries['word/numbering.xml'] = strToU8(DEFAULT_NUMBERING_XML);
  zipEntries['word/_rels/document.xml.rels'] = strToU8(relsXml);
  zipEntries['word/document.xml'] = strToU8(documentXml);

  for (const [mediaPath, mediaBytes] of Object.entries(ctx.mediaFiles)) {
    zipEntries[mediaPath] = mediaBytes;
  }

  return zipSync(zipEntries, { level: 6 });
}

/**
 * Converts rich Word HTML into clean Markdown when the user exports or converts a .docx to .md.
 */
export function wordHtmlToMarkdown(html: string): string {
  const root = parseXml(sanitizeRichWordHtml(html), { htmlMode: true });
  const lines: string[] = [];

  const inlineText = (nodes: Array<MiniXmlNode | string>): string => {
    const out: string[] = [];
    for (const child of nodes) {
      if (typeof child === 'string') {
        out.push(child);
        continue;
      }
      const tag = child.tag.toLowerCase();
      if (tag === 'br') {
        out.push('  \n');
        continue;
      }
      if (tag === 'img') {
        const alt = child.attrs.alt || '图片';
        const src = child.attrs.src || '';
        if (src) out.push(`![${alt}](${src})`);
        continue;
      }
      const inner = inlineText(child.children);
      if (tag === 'strong' || tag === 'b') out.push(`**${inner}**`);
      else if (tag === 'em' || tag === 'i') out.push(`*${inner}*`);
      else if (tag === 's' || tag === 'del' || tag === 'strike') out.push(`~~${inner}~~`);
      else if (tag === 'code') out.push(`\`${inner}\``);
      else if (tag === 'a') out.push(`[${inner}](${child.attrs.href || '#'})`);
      else out.push(inner);
    }
    return out.join('');
  };

  const visitBlock = (node: MiniXmlNode) => {
    for (const child of node.children) {
      if (typeof child === 'string') {
        if (child.trim()) lines.push(child.trim(), '');
        continue;
      }
      const tag = child.tag.toLowerCase();
      const h = tag.match(/^h([1-6])$/);
      if (h) {
        lines.push(`${'#'.repeat(Number(h[1]))} ${inlineText(child.children).trim()}`, '');
      } else if (tag === 'ul' || tag === 'ol') {
        let idx = 1;
        for (const li of child.children) {
          if (isXmlNode(li) && li.tag.toLowerCase() === 'li') {
            const prefix = tag === 'ol' ? `${idx++}. ` : '- ';
            lines.push(`${prefix}${inlineText(li.children).trim()}`);
          }
        }
        lines.push('');
      } else if (tag === 'blockquote') {
        const txt = inlineText(child.children).trim();
        for (const l of txt.split(/\r?\n/)) lines.push(`> ${l}`);
        lines.push('');
      } else if (tag === 'pre') {
        lines.push('```', getTextContent(child).trimEnd(), '```', '');
      } else if (tag === 'hr') {
        lines.push('---', '');
      } else if (tag === 'table') {
        const trs = findDescendants(child, 'tr');
        trs.forEach((tr, rIdx) => {
          const cells = tr.children
            .filter((c): c is MiniXmlNode => isXmlNode(c) && (c.tag === 'td' || c.tag === 'th'))
            .map((c) => inlineText(c.children).replace(/\s+/g, ' ').trim());
          if (cells.length > 0) {
            lines.push(`| ${cells.join(' | ')} |`);
            if (rIdx === 0) {
              lines.push(`| ${cells.map(() => '---').join(' | ')} |`);
            }
          }
        });
        lines.push('');
      } else if (tag === 'div' || tag === 'section') {
        visitBlock(child);
      } else {
        const txt = inlineText(child.children).trim();
        if (txt) lines.push(txt, '');
      }
    }
  };

  visitBlock(root);
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

export function createBlankDocxHtml(title: string): string {
  const safeTitle = escapeHtmlText(title || '新 Word 文档');
  return `<h1 style="text-align:left">${safeTitle}</h1><p style="text-indent:2em">在此开始撰写您的 Word 文档，支持直接保存为兼容 WPS 与 Microsoft Office 的 .docx 文件。</p>`;
}

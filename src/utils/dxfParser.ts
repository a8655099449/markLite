import { decodeTextBufferWithEncoding } from './encodingDetect';
import type { TextFileEncoding } from '../types/editor';

export type DxfCanvasBgMode = 'auto' | 'blueprint' | 'dark' | 'light';

export interface DxfPoint2D {
  x: number;
  y: number;
}

export interface DxfBounds2D {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
}

export interface DxfLayerInfo {
  name: string;
  /** Positive ACI color (1..255). Negative in DXF means layer is turned OFF by default. */
  colorIndex: number;
  trueColor?: number;
  visibleByDefault: boolean;
  frozen: boolean;
  lineType: string;
  entityCount: number;
}

export type DxfRenderPrimitive =
  | {
      kind: 'line';
      layer: string;
      colorIndex: number;
      trueColor?: number;
      lineType?: string;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
    }
  | {
      kind: 'polyline';
      layer: string;
      colorIndex: number;
      trueColor?: number;
      lineType?: string;
      closed: boolean;
      points: DxfPoint2D[];
    }
  | {
      kind: 'circle';
      layer: string;
      colorIndex: number;
      trueColor?: number;
      lineType?: string;
      cx: number;
      cy: number;
      r: number;
    }
  | {
      kind: 'arc';
      layer: string;
      colorIndex: number;
      trueColor?: number;
      lineType?: string;
      cx: number;
      cy: number;
      r: number;
      /** Start angle in radians (CCW in world coordinates) */
      startRad: number;
      /** End angle in radians (CCW in world coordinates) */
      endRad: number;
      ccw: boolean;
    }
  | {
      kind: 'solid';
      layer: string;
      colorIndex: number;
      trueColor?: number;
      points: DxfPoint2D[];
    }
  | {
      kind: 'point';
      layer: string;
      colorIndex: number;
      trueColor?: number;
      x: number;
      y: number;
    }
  | {
      kind: 'text';
      layer: string;
      colorIndex: number;
      trueColor?: number;
      x: number;
      y: number;
      height: number;
      rotationRad: number;
      text: string;
      hAlign: 'left' | 'center' | 'right';
      vAlign: 'baseline' | 'bottom' | 'middle' | 'top';
    };

export interface DxfSnapPoint {
  x: number;
  y: number;
  kind: 'endpoint' | 'center' | 'midpoint';
  layer: string;
}

export interface DxfCamera2D {
  /** Pixels per CAD world unit */
  scale: number;
  /** Screen X of CAD world origin (0, 0) in CSS pixels */
  offsetX: number;
  /** Screen Y of CAD world origin (0, 0) in CSS pixels */
  offsetY: number;
}

export interface DxfParsedDrawing {
  format: 'ascii' | 'binary';
  encoding: TextFileEncoding | 'BINARY';
  acadVersion: string;
  insUnitsCode: number;
  unitLabel: string;
  layers: DxfLayerInfo[];
  layerMap: Record<string, DxfLayerInfo>;
  primitives: DxfRenderPrimitive[];
  bounds: DxfBounds2D;
  entityTypeCounts: Record<string, number>;
  blockCount: number;
  totalRawEntities: number;
  /** Preview lines for read-only source inspection (capped for memory safety) */
  sourcePreviewText: string;
  sourceTotalLines: number;
  sourceTruncated: boolean;
}

interface DxfGroupPair {
  code: number;
  value: string;
}

interface RawEntityRecord {
  type: string;
  layer: string;
  colorIndex: number; // 256 = BYLAYER, 0 = BYBLOCK
  trueColor?: number;
  lineType?: string;
  paperSpace: boolean;
  extrusionZ: number;
  pairs: DxfGroupPair[];
}

interface RawBlockDef {
  name: string;
  baseX: number;
  baseY: number;
  entities: RawEntityRecord[];
}

const BINARY_DXF_SENTINEL = 'AutoCAD Binary DXF\r\n\x1a\0';
const MAX_SOURCE_PREVIEW_LINES = 4000;
const MAX_BLOCK_RECURSION = 8;
const DEG_TO_RAD = Math.PI / 180;

const INSUNITS_LABELS: Record<number, string> = {
  0: '无单位',
  1: 'in',
  2: 'ft',
  3: 'mi',
  4: 'mm',
  5: 'cm',
  6: 'm',
  7: 'km',
  8: 'μin',
  9: 'mil',
  10: 'yd',
  11: 'Å',
  12: 'nm',
  13: 'μm',
  14: 'dm',
};

const ACAD_VERSION_LABELS: Record<string, string> = {
  AC1006: 'AutoCAD R10',
  AC1009: 'AutoCAD R11/R12',
  AC1012: 'AutoCAD R13',
  AC1014: 'AutoCAD R14',
  AC1015: 'AutoCAD 2000',
  AC1018: 'AutoCAD 2004',
  AC1021: 'AutoCAD 2007',
  AC1024: 'AutoCAD 2010',
  AC1027: 'AutoCAD 2013',
  AC1032: 'AutoCAD 2018+',
};

export function isBinaryDxfBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 22) return false;
  for (let i = 0; i < 22; i++) {
    if (bytes[i] !== BINARY_DXF_SENTINEL.charCodeAt(i)) {
      return false;
    }
  }
  return true;
}

function classifyBinaryGroupType(
  code: number
): 'string' | 'f64' | 'i16' | 'i32' | 'i64' | 'u8' | 'chunk' {
  if (code >= 0 && code <= 9) return 'string';
  if (code >= 10 && code <= 59) return 'f64';
  if (code >= 60 && code <= 79) return 'i16';
  if (code >= 90 && code <= 99) return 'i32';
  if ((code >= 100 && code <= 102) || code === 105) return 'string';
  if (code >= 110 && code <= 149) return 'f64';
  if (code >= 160 && code <= 169) return 'i64';
  if (code >= 170 && code <= 179) return 'i16';
  if (code >= 210 && code <= 239) return 'f64';
  if (code >= 270 && code <= 289) return 'i16';
  if (code >= 290 && code <= 299) return 'u8';
  if (code >= 300 && code <= 309) return 'string';
  if (code >= 310 && code <= 319) return 'chunk';
  if (code >= 320 && code <= 369) return 'string';
  if (code >= 370 && code <= 389) return 'i16';
  if (code >= 390 && code <= 399) return 'string';
  if (code >= 400 && code <= 409) return 'i16';
  if (code >= 410 && code <= 419) return 'string';
  if (code >= 420 && code <= 429) return 'i32';
  if (code >= 430 && code <= 439) return 'string';
  if (code >= 440 && code <= 459) return 'i32';
  if (code >= 460 && code <= 469) return 'f64';
  if (code >= 470 && code <= 481) return 'string';
  if (code >= 999 && code <= 1009) return 'string';
  if (code >= 1010 && code <= 1059) return 'f64';
  if (code >= 1060 && code <= 1070) return 'i16';
  if (code === 1071) return 'i32';
  return 'string';
}

function tokenizeBinaryDxf(bytes: Uint8Array): DxfGroupPair[] {
  const pairs: DxfGroupPair[] = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 22;
  const len = bytes.length;

  // Detect 2-byte group codes (AutoCAD R13+) vs 1-byte group codes (AutoCAD R12):
  // In R13+, first group code 0 is [0x00, 0x00] followed by "SECTION\0" (0x53 = 'S').
  // In R12, first group code 0 is [0x00] followed by "SECTION\0" (bytes[23] === 0x53).
  const isOneByteCode = len > 24 && bytes[22] === 0x00 && bytes[23] !== 0x00;
  const utf8Decoder = new TextDecoder('utf-8', { fatal: false });

  while (pos < len) {
    let code: number;
    if (isOneByteCode) {
      const first = bytes[pos++];
      if (first === 0xff) {
        if (pos + 2 > len) break;
        code = view.getInt16(pos, true);
        pos += 2;
      } else {
        code = first;
      }
    } else {
      if (pos + 2 > len) break;
      code = view.getInt16(pos, true);
      pos += 2;
    }
    if (code < 0) break;

    const valKind = classifyBinaryGroupType(code);
    let value = '';
    if (valKind === 'string') {
      let end = pos;
      while (end < len && bytes[end] !== 0) {
        end++;
      }
      value = utf8Decoder.decode(bytes.subarray(pos, end)).trim();
      pos = Math.min(len, end + 1);
    } else if (valKind === 'f64') {
      if (pos + 8 > len) break;
      value = String(view.getFloat64(pos, true));
      pos += 8;
    } else if (valKind === 'i16') {
      if (pos + 2 > len) break;
      value = String(view.getInt16(pos, true));
      pos += 2;
    } else if (valKind === 'i32') {
      if (pos + 4 > len) break;
      value = String(view.getInt32(pos, true));
      pos += 4;
    } else if (valKind === 'i64') {
      if (pos + 8 > len) break;
      const lo = view.getUint32(pos, true);
      const hi = view.getInt32(pos + 4, true);
      value = String(hi * 4294967296 + lo);
      pos += 8;
    } else if (valKind === 'u8') {
      if (pos + 1 > len) break;
      value = String(bytes[pos]);
      pos += 1;
    } else if (valKind === 'chunk') {
      if (pos + 1 > len) break;
      const chunkLen = bytes[pos++];
      pos = Math.min(len, pos + chunkLen);
      value = `<binary ${chunkLen}B>`;
    }

    pairs.push({ code, value });
    if (code === 0 && value === 'EOF') break;
  }

  return pairs;
}

function tokenizeAsciiDxf(text: string): {
  pairs: DxfGroupPair[];
  previewText: string;
  totalLines: number;
  truncated: boolean;
} {
  const pairs: DxfGroupPair[] = [];
  const previewLines: string[] = [];
  const len = text.length;
  let pos = 0;
  let lineCount = 0;

  const readNextLine = (): string | null => {
    if (pos >= len) return null;
    const nl = text.indexOf('\n', pos);
    let raw: string;
    if (nl === -1) {
      raw = text.slice(pos);
      pos = len;
    } else {
      raw = nl > pos && text.charCodeAt(nl - 1) === 13 ? text.slice(pos, nl - 1) : text.slice(pos, nl);
      pos = nl + 1;
    }
    lineCount += 1;
    if (previewLines.length < MAX_SOURCE_PREVIEW_LINES) {
      previewLines.push(raw);
    }
    return raw;
  };

  // Skip leading blank lines if any
  while (pos < len) {
    const codeLine = readNextLine();
    if (codeLine === null) break;
    const trimmedCode = codeLine.trim();
    if (!trimmedCode && pairs.length === 0) {
      continue;
    }
    const valLine = readNextLine();
    if (valLine === null) break;
    const code = Number.parseInt(trimmedCode, 10);
    if (!Number.isFinite(code)) {
      continue;
    }
    const value = valLine.trim();
    pairs.push({ code, value });
    if (code === 0 && value.toUpperCase() === 'EOF') {
      // Count remaining lines quickly if any
      while (readNextLine() !== null) {
        // drain line count
      }
      break;
    }
  }

  return {
    pairs,
    previewText: previewLines.join('\n'),
    totalLines: lineCount,
    truncated: lineCount > MAX_SOURCE_PREVIEW_LINES,
  };
}

/**
 * Cleans AutoCAD TEXT / MTEXT control sequences into readable Unicode strings.
 */
export function cleanDxfText(raw: string): string {
  if (!raw) return '';
  let s = raw;
  // Decode \U+XXXX hex escapes (frequently used by AutoCAD for Chinese characters in ASCII DXF!)
  s = s.replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, hex: string) => {
    const cp = Number.parseInt(hex, 16);
    return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
  });
  // AutoCAD special symbols
  s = s
    .replace(/%%[cC]/g, '⌀')
    .replace(/%%[dD]/g, '°')
    .replace(/%%[pP]/g, '±')
    .replace(/%%[uUoO]/g, '')
    .replace(/%%%/g, '%');
  // MTEXT line breaks & non-breaking spaces
  s = s.replace(/\\P/g, '\n').replace(/\\~/g, ' ');
  // MTEXT stacked fractions \S+0.02^-0.01; -> +0.02/-0.01
  s = s.replace(/\\S([^;^#\\]+)[\^#/]([^;\\]*);/g, '$1/$2');
  // MTEXT inline formatting commands ending with ';' like \fSimSun|b0|i0; \H1.5x; \C1; \A1; \W0.8; \Q15; \T1.1; \p...;
  s = s.replace(/\\[fFHCAWQTpOolLkK][^;\\]*;/g, '');
  // MTEXT single-letter switches like \L \l \O \o \K \k
  s = s.replace(/\\[LlOoKk]/g, '');
  // Unescaped grouping braces
  s = s.replace(/(?<!\\)[{}]/g, '');
  s = s.replace(/\\([{}])/g, '$1').replace(/\\\\/g, '\\');
  return s.trim();
}

/**
 * Converts a DXF polyline segment `(p1 -> p2)` with AutoCAD `bulge = tan(sweep / 4)`
 * into intermediate arc points (excluding `p1`, including `p2`).
 */
export function tessellateBulgeSegment(
  p1: DxfPoint2D,
  p2: DxfPoint2D,
  bulge: number,
  maxSegments = 24
): DxfPoint2D[] {
  if (!Number.isFinite(bulge) || Math.abs(bulge) < 1e-6) {
    return [p2];
  }
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const chord = Math.hypot(dx, dy);
  if (chord < 1e-9) {
    return [p2];
  }

  const sweep = 4 * Math.atan(bulge); // signed sweep angle (+ = CCW, - = CW)
  const radius = chord * (1 + bulge * bulge) / (4 * Math.abs(bulge));
  const midX = (p1.x + p2.x) * 0.5;
  const midY = (p1.y + p2.y) * 0.5;
  // Normal unit vector to chord (left-hand perpendicular)
  const nx = -dy / chord;
  const ny = dx / chord;
  // Distance from chord midpoint to circle center (signed)
  const cotHalf = (1 - bulge * bulge) / (2 * bulge);
  const cx = midX + nx * (chord * 0.5) * cotHalf;
  const cy = midY + ny * (chord * 0.5) * cotHalf;

  const startAngle = Math.atan2(p1.y - cy, p1.x - cx);
  const steps = Math.max(
    4,
    Math.min(maxSegments, Math.ceil((Math.abs(sweep) / (Math.PI / 16))))
  );
  const pts: DxfPoint2D[] = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const ang = startAngle + sweep * t;
    pts.push({
      x: cx + radius * Math.cos(ang),
      y: cy + radius * Math.sin(ang),
    });
  }
  return pts;
}

/**
 * Evaluates a B-spline curve using Cox-de Boor / de Boor algorithm over control points,
 * falling back to smooth Catmull-Rom interpolation when only fit points are provided.
 */
export function evaluateDxfSpline(params: {
  degree: number;
  controlPoints: DxfPoint2D[];
  knots: number[];
  fitPoints: DxfPoint2D[];
  closed: boolean;
}): DxfPoint2D[] {
  const { degree, controlPoints, knots, fitPoints, closed } = params;

  if (controlPoints.length >= 2) {
    const n = controlPoints.length;
    const p = Math.max(1, Math.min(degree || 3, n - 1));
    if (p === 1 || n === 2) {
      return closed ? [...controlPoints, controlPoints[0]] : [...controlPoints];
    }

    // Build clamped uniform knot vector if DXF omitted valid knots
    const expectedKnots = n + p + 1;
    let u: number[];
    if (knots.length === expectedKnots && knots[expectedKnots - 1] > knots[0]) {
      u = knots;
    } else {
      u = [];
      for (let i = 0; i < expectedKnots; i++) {
        if (i <= p) u.push(0);
        else if (i >= n) u.push(n - p);
        else u.push(i - p);
      }
    }

    const tMin = u[p];
    const tMax = u[n];
    if (!(tMax > tMin)) {
      return [...controlPoints];
    }

    const sampleCount = Math.min(160, Math.max(16, (n - 1) * 10));
    const result: DxfPoint2D[] = [];

    for (let s = 0; s <= sampleCount; s++) {
      const t =
        s === sampleCount
          ? tMax - 1e-9
          : tMin + ((tMax - tMin) * s) / sampleCount;

      // Find knot span k such that u[k] <= t < u[k+1]
      let k = p;
      for (let j = p; j < n; j++) {
        if (t >= u[j] && t < u[j + 1]) {
          k = j;
          break;
        }
      }

      const d: DxfPoint2D[] = [];
      for (let j = 0; j <= p; j++) {
        const idx = Math.min(n - 1, Math.max(0, k - p + j));
        d.push({ x: controlPoints[idx].x, y: controlPoints[idx].y });
      }

      for (let r = 1; r <= p; r++) {
        for (let j = p; j >= r; j--) {
          const i = k - p + j;
          const denom = u[i + p + 1 - r] - u[i];
          const alpha = Math.abs(denom) > 1e-12 ? (t - u[i]) / denom : 0;
          d[j] = {
            x: (1 - alpha) * d[j - 1].x + alpha * d[j].x,
            y: (1 - alpha) * d[j - 1].y + alpha * d[j].y,
          };
        }
      }
      result.push(d[p]);
    }
    if (closed && result.length > 1) {
      result.push(result[0]);
    }
    return result;
  }

  if (fitPoints.length >= 2) {
    if (fitPoints.length === 2) return [...fitPoints];
    const pts: DxfPoint2D[] = [];
    const count = fitPoints.length;
    const segs = closed ? count : count - 1;
    for (let i = 0; i < segs; i++) {
      const p0 = fitPoints[(i - 1 + count) % count];
      const p1 = fitPoints[i];
      const p2 = fitPoints[(i + 1) % count];
      const p3 = fitPoints[(i + 2) % count];
      const q0 = !closed && i === 0 ? p1 : p0;
      const q3 = !closed && i === count - 2 ? p2 : p3;
      const steps = 8;
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        const t2 = t * t;
        const t3 = t2 * t;
        pts.push({
          x:
            0.5 *
            (2 * p1.x +
              (-q0.x + p2.x) * t +
              (2 * q0.x - 5 * p1.x + 4 * p2.x - q3.x) * t2 +
              (-q0.x + 3 * p1.x - 3 * p2.x + q3.x) * t3),
          y:
            0.5 *
            (2 * p1.y +
              (-q0.y + p2.y) * t +
              (2 * q0.y - 5 * p1.y + 4 * p2.y - q3.y) * t2 +
              (-q0.y + 3 * p1.y - 3 * p2.y + q3.y) * t3),
        });
      }
    }
    pts.push(closed ? fitPoints[0] : fitPoints[count - 1]);
    return pts;
  }

  return [];
}

function parseFloatSafe(val: string, fallback = 0): number {
  const n = Number.parseFloat(val);
  return Number.isFinite(n) ? n : fallback;
}

function parseIntSafe(val: string, fallback = 0): number {
  const n = Number.parseInt(val, 10);
  return Number.isFinite(n) ? n : fallback;
}

function readEntityCommonHeader(type: string, pairs: DxfGroupPair[]): RawEntityRecord {
  let layer = '0';
  let colorIndex = 256; // BYLAYER
  let trueColor: number | undefined;
  let lineType: string | undefined;
  let paperSpace = false;
  let extrusionZ = 1;

  for (const p of pairs) {
    if (p.code === 8 && p.value) {
      layer = p.value;
    } else if (p.code === 62) {
      colorIndex = parseIntSafe(p.value, 256);
    } else if (p.code === 420) {
      trueColor = parseIntSafe(p.value, 0) & 0xffffff;
    } else if (p.code === 6 && p.value) {
      lineType = p.value;
    } else if (p.code === 67) {
      paperSpace = parseIntSafe(p.value, 0) === 1;
    } else if (p.code === 230) {
      extrusionZ = parseFloatSafe(p.value, 1);
    }
  }

  return {
    type,
    layer,
    colorIndex,
    trueColor,
    lineType,
    paperSpace,
    extrusionZ,
    pairs,
  };
}

/**
 * Collects consecutive entity records from `pairs[startIdx..]` until a terminating `code === 0` tag.
 * Folds legacy `POLYLINE ... VERTEX ... SEQEND` sequences into a single synthetic `POLYLINE` record!
 */
function collectRawEntities(
  pairs: DxfGroupPair[],
  startIdx: number,
  stopValues: Set<string>
): { entities: RawEntityRecord[]; nextIdx: number } {
  const entities: RawEntityRecord[] = [];
  let i = startIdx;
  const n = pairs.length;

  while (i < n) {
    const cur = pairs[i];
    if (cur.code !== 0) {
      i++;
      continue;
    }
    const tag = cur.value.toUpperCase();
    if (stopValues.has(tag)) {
      break;
    }

    // Gather pairs belonging to this 0-tag
    i++;
    const itemPairs: DxfGroupPair[] = [];
    while (i < n && pairs[i].code !== 0) {
      itemPairs.push(pairs[i]);
      i++;
    }

    if (tag === 'POLYLINE') {
      // Gather subsequent VERTEX records until SEQEND
      const vertexRecords: DxfGroupPair[][] = [];
      while (i < n && pairs[i].code === 0) {
        const subTag = pairs[i].value.toUpperCase();
        if (subTag === 'VERTEX') {
          i++;
          const vPairs: DxfGroupPair[] = [];
          while (i < n && pairs[i].code !== 0) {
            vPairs.push(pairs[i]);
            i++;
          }
          vertexRecords.push(vPairs);
        } else if (subTag === 'SEQEND') {
          i++;
          while (i < n && pairs[i].code !== 0) {
            i++;
          }
          break;
        } else {
          break;
        }
      }
      // Encode vertices onto itemPairs with synthetic marker codes 9001 (x), 9002 (y), 9003 (bulge), 9004 (flags)
      for (const vp of vertexRecords) {
        let vx = 0;
        let vy = 0;
        let vb = 0;
        let vFlags = 0;
        for (const p of vp) {
          if (p.code === 10) vx = parseFloatSafe(p.value);
          else if (p.code === 20) vy = parseFloatSafe(p.value);
          else if (p.code === 42) vb = parseFloatSafe(p.value);
          else if (p.code === 70) vFlags = parseIntSafe(p.value);
        }
        itemPairs.push(
          { code: 9001, value: String(vx) },
          { code: 9002, value: String(vy) },
          { code: 9003, value: String(vb) },
          { code: 9004, value: String(vFlags) }
        );
      }
      entities.push(readEntityCommonHeader('POLYLINE', itemPairs));
    } else {
      entities.push(readEntityCommonHeader(tag, itemPairs));
    }
  }

  return { entities, nextIdx: i };
}

interface AffineTransform2D {
  // x' = a*x + c*y + tx
  // y' = b*x + d*y + ty
  a: number;
  b: number;
  c: number;
  d: number;
  tx: number;
  ty: number;
}

const IDENTITY_TRANSFORM: AffineTransform2D = {
  a: 1,
  b: 0,
  c: 0,
  d: 1,
  tx: 0,
  ty: 0,
};

function applyTransform(tf: AffineTransform2D, x: number, y: number): DxfPoint2D {
  return {
    x: tf.a * x + tf.c * y + tf.tx,
    y: tf.b * x + tf.d * y + tf.ty,
  };
}

function composeTransform(
  parent: AffineTransform2D,
  child: AffineTransform2D
): AffineTransform2D {
  return {
    a: parent.a * child.a + parent.c * child.b,
    b: parent.b * child.a + parent.d * child.b,
    c: parent.a * child.c + parent.c * child.d,
    d: parent.b * child.c + parent.d * child.d,
    tx: parent.a * child.tx + parent.c * child.ty + parent.tx,
    ty: parent.b * child.tx + parent.d * child.ty + parent.ty,
  };
}

function buildInsertTransform(params: {
  insX: number;
  insY: number;
  baseX: number;
  baseY: number;
  scaleX: number;
  scaleY: number;
  rotationRad: number;
}): AffineTransform2D {
  const { insX, insY, baseX, baseY, scaleX, scaleY, rotationRad } = params;
  const cos = Math.cos(rotationRad);
  const sin = Math.sin(rotationRad);
  const a = cos * scaleX;
  const b = sin * scaleX;
  const c = -sin * scaleY;
  const d = cos * scaleY;
  return {
    a,
    b,
    c,
    d,
    tx: insX - (a * baseX + c * baseY),
    ty: insY - (b * baseX + d * baseY),
  };
}

function isUniformPositiveTransform(tf: AffineTransform2D): {
  uniform: boolean;
  scale: number;
  rotationRad: number;
  det: number;
} {
  const sx = Math.hypot(tf.a, tf.b);
  const sy = Math.hypot(tf.c, tf.d);
  const det = tf.a * tf.d - tf.b * tf.c;
  const dot = tf.a * tf.c + tf.b * tf.d;
  const uniform =
    sx > 1e-9 &&
    Math.abs(sx - sy) <= sx * 1e-3 &&
    Math.abs(dot) <= sx * sy * 1e-3 &&
    det > 0;
  return {
    uniform,
    scale: sx,
    rotationRad: Math.atan2(tf.b, tf.a),
    det,
  };
}

interface InheritedStyle {
  parentLayer: string;
  parentColorIndex: number;
  parentTrueColor?: number;
  parentLineType?: string;
}

function resolveEntityStyle(
  ent: RawEntityRecord,
  inherited?: InheritedStyle
): {
  layer: string;
  colorIndex: number;
  trueColor?: number;
  lineType?: string;
} {
  // AutoCAD rule: entities on layer "0" inside a block inherit the INSERT's layer
  const layer =
    inherited && ent.layer === '0' ? inherited.parentLayer : ent.layer || '0';
  let colorIndex = ent.colorIndex;
  let trueColor = ent.trueColor;
  if (colorIndex === 0 && inherited) {
    // BYBLOCK
    colorIndex = inherited.parentColorIndex;
    if (trueColor === undefined) {
      trueColor = inherited.parentTrueColor;
    }
  }
  const lineType =
    !ent.lineType || ent.lineType.toUpperCase() === 'BYBLOCK'
      ? inherited?.parentLineType
      : ent.lineType;
  return { layer, colorIndex, trueColor, lineType };
}

function expandEntitiesToPrimitives(
  entities: RawEntityRecord[],
  blocks: Map<string, RawBlockDef>,
  tf: AffineTransform2D,
  depth: number,
  out: DxfRenderPrimitive[],
  inherited?: InheritedStyle
): void {
  if (depth > MAX_BLOCK_RECURSION) return;

  for (const ent of entities) {
    // Skip entities hidden via group 60 (visibility = 1 means invisible)
    let hidden = false;
    for (const p of ent.pairs) {
      if (p.code === 60 && parseIntSafe(p.value, 0) === 1) {
        hidden = true;
        break;
      }
    }
    if (hidden) continue;

    const style = resolveEntityStyle(ent, inherited);
    const ocsFlipX = ent.extrusionZ < 0 ? -1 : 1;

    switch (ent.type) {
      case 'LINE': {
        let x1 = 0;
        let y1 = 0;
        let x2 = 0;
        let y2 = 0;
        for (const p of ent.pairs) {
          if (p.code === 10) x1 = parseFloatSafe(p.value);
          else if (p.code === 20) y1 = parseFloatSafe(p.value);
          else if (p.code === 11) x2 = parseFloatSafe(p.value);
          else if (p.code === 21) y2 = parseFloatSafe(p.value);
        }
        const p1 = applyTransform(tf, x1, y1);
        const p2 = applyTransform(tf, x2, y2);
        out.push({
          kind: 'line',
          ...style,
          x1: p1.x,
          y1: p1.y,
          x2: p2.x,
          y2: p2.y,
        });
        break;
      }

      case 'LWPOLYLINE': {
        let flags = 0;
        let defaultBulge = 0;
        const rawVerts: Array<{ x: number; y: number; bulge: number }> = [];
        let curVert: { x: number; y: number; bulge: number } | null = null;

        for (const p of ent.pairs) {
          if (p.code === 70) {
            flags = parseIntSafe(p.value);
          } else if (p.code === 43) {
            // constant width ignored for lightweight centerline stroke
          } else if (p.code === 10) {
            if (curVert) rawVerts.push(curVert);
            curVert = {
              x: parseFloatSafe(p.value) * ocsFlipX,
              y: 0,
              bulge: defaultBulge,
            };
          } else if (p.code === 20 && curVert) {
            curVert.y = parseFloatSafe(p.value);
          } else if (p.code === 42 && curVert) {
            curVert.bulge = parseFloatSafe(p.value) * ocsFlipX;
          }
        }
        if (curVert) rawVerts.push(curVert);

        if (rawVerts.length >= 2) {
          const closed = (flags & 1) === 1;
          const built: DxfPoint2D[] = [{ x: rawVerts[0].x, y: rawVerts[0].y }];
          const segCount = closed ? rawVerts.length : rawVerts.length - 1;
          for (let idx = 0; idx < segCount; idx++) {
            const v1 = rawVerts[idx];
            const v2 = rawVerts[(idx + 1) % rawVerts.length];
            const arcPts = tessellateBulgeSegment(v1, v2, v1.bulge);
            for (const ap of arcPts) {
              built.push(ap);
            }
          }
          out.push({
            kind: 'polyline',
            ...style,
            closed,
            points: built.map((pt) => applyTransform(tf, pt.x, pt.y)),
          });
        }
        break;
      }

      case 'POLYLINE': {
        let flags = 0;
        const rawVerts: Array<{ x: number; y: number; bulge: number; vFlags: number }> = [];
        let vx = 0;
        let vy = 0;
        let vb = 0;
        for (const p of ent.pairs) {
          if (p.code === 70) flags = parseIntSafe(p.value);
          else if (p.code === 9001) vx = parseFloatSafe(p.value) * ocsFlipX;
          else if (p.code === 9002) vy = parseFloatSafe(p.value);
          else if (p.code === 9003) vb = parseFloatSafe(p.value) * ocsFlipX;
          else if (p.code === 9004) {
            const vf = parseIntSafe(p.value);
            // Skip spline frame control vertices (flag 16)
            if ((vf & 16) === 0) {
              rawVerts.push({ x: vx, y: vy, bulge: vb, vFlags: vf });
            }
          }
        }
        // Skip polyface/polygon 3D meshes (flags 16 or 64) if needed, or draw vertex chain
        if (rawVerts.length >= 2 && (flags & 64) === 0) {
          const closed = (flags & 1) === 1;
          const built: DxfPoint2D[] = [{ x: rawVerts[0].x, y: rawVerts[0].y }];
          const segCount = closed ? rawVerts.length : rawVerts.length - 1;
          for (let idx = 0; idx < segCount; idx++) {
            const v1 = rawVerts[idx];
            const v2 = rawVerts[(idx + 1) % rawVerts.length];
            const arcPts = tessellateBulgeSegment(v1, v2, v1.bulge);
            for (const ap of arcPts) {
              built.push(ap);
            }
          }
          out.push({
            kind: 'polyline',
            ...style,
            closed,
            points: built.map((pt) => applyTransform(tf, pt.x, pt.y)),
          });
        }
        break;
      }

      case 'CIRCLE': {
        let cx = 0;
        let cy = 0;
        let r = 0;
        for (const p of ent.pairs) {
          if (p.code === 10) cx = parseFloatSafe(p.value) * ocsFlipX;
          else if (p.code === 20) cy = parseFloatSafe(p.value);
          else if (p.code === 40) r = Math.abs(parseFloatSafe(p.value));
        }
        if (r > 1e-9) {
          const tfCheck = isUniformPositiveTransform(tf);
          if (tfCheck.uniform) {
            const c = applyTransform(tf, cx, cy);
            out.push({
              kind: 'circle',
              ...style,
              cx: c.x,
              cy: c.y,
              r: r * tfCheck.scale,
            });
          } else {
            // Non-uniform block scale turns circle into ellipse polyline
            const steps = 48;
            const pts: DxfPoint2D[] = [];
            for (let s = 0; s <= steps; s++) {
              const ang = (Math.PI * 2 * s) / steps;
              pts.push(
                applyTransform(tf, cx + r * Math.cos(ang), cy + r * Math.sin(ang))
              );
            }
            out.push({
              kind: 'polyline',
              ...style,
              closed: true,
              points: pts,
            });
          }
        }
        break;
      }

      case 'ARC': {
        let cx = 0;
        let cy = 0;
        let r = 0;
        let startDeg = 0;
        let endDeg = 360;
        for (const p of ent.pairs) {
          if (p.code === 10) cx = parseFloatSafe(p.value) * ocsFlipX;
          else if (p.code === 20) cy = parseFloatSafe(p.value);
          else if (p.code === 40) r = Math.abs(parseFloatSafe(p.value));
          else if (p.code === 50) startDeg = parseFloatSafe(p.value);
          else if (p.code === 51) endDeg = parseFloatSafe(p.value);
        }
        if (r > 1e-9) {
          let sRad = startDeg * DEG_TO_RAD;
          let eRad = endDeg * DEG_TO_RAD;
          if (ocsFlipX < 0) {
            // OCS mirror across Y axis: angle theta -> PI - theta, swapping start/end to remain CCW
            const ns = Math.PI - eRad;
            const ne = Math.PI - sRad;
            sRad = ns;
            eRad = ne;
          }
          const tfCheck = isUniformPositiveTransform(tf);
          if (tfCheck.uniform) {
            const c = applyTransform(tf, cx, cy);
            out.push({
              kind: 'arc',
              ...style,
              cx: c.x,
              cy: c.y,
              r: r * tfCheck.scale,
              startRad: sRad + tfCheck.rotationRad,
              endRad: eRad + tfCheck.rotationRad,
              ccw: true,
            });
          } else {
            // Tessellate under mirrored or non-uniform transform
            let sweep = eRad - sRad;
            while (sweep <= 0) sweep += Math.PI * 2;
            while (sweep > Math.PI * 2 + 1e-6) sweep -= Math.PI * 2;
            const steps = Math.max(8, Math.ceil((sweep / (Math.PI * 2)) * 48));
            const pts: DxfPoint2D[] = [];
            for (let s = 0; s <= steps; s++) {
              const ang = sRad + (sweep * s) / steps;
              pts.push(
                applyTransform(tf, cx + r * Math.cos(ang), cy + r * Math.sin(ang))
              );
            }
            out.push({
              kind: 'polyline',
              ...style,
              closed: false,
              points: pts,
            });
          }
        }
        break;
      }

      case 'ELLIPSE': {
        let cx = 0;
        let cy = 0;
        let mx = 1;
        let my = 0;
        let ratio = 1;
        let startParam = 0;
        let endParam = Math.PI * 2;
        for (const p of ent.pairs) {
          if (p.code === 10) cx = parseFloatSafe(p.value);
          else if (p.code === 20) cy = parseFloatSafe(p.value);
          else if (p.code === 11) mx = parseFloatSafe(p.value);
          else if (p.code === 21) my = parseFloatSafe(p.value);
          else if (p.code === 40) ratio = Math.abs(parseFloatSafe(p.value, 1));
          else if (p.code === 41) startParam = parseFloatSafe(p.value, 0);
          else if (p.code === 42) endParam = parseFloatSafe(p.value, Math.PI * 2);
        }
        const majorR = Math.hypot(mx, my);
        if (majorR > 1e-9) {
          const minorR = majorR * ratio;
          const rot = Math.atan2(my, mx);
          const cosR = Math.cos(rot);
          const sinR = Math.sin(rot);
          let sweep = endParam - startParam;
          if (Math.abs(sweep) < 1e-6) {
            sweep = Math.PI * 2;
          } else {
            while (sweep < 0) sweep += Math.PI * 2;
          }
          const isFull = Math.abs(sweep - Math.PI * 2) < 1e-3;
          const steps = Math.max(16, Math.ceil((sweep / (Math.PI * 2)) * 64));
          const pts: DxfPoint2D[] = [];
          for (let s = 0; s <= steps; s++) {
            const u = startParam + (sweep * s) / steps;
            const lx = majorR * Math.cos(u);
            const ly = minorR * Math.sin(u) * ocsFlipX;
            const wx = cx + lx * cosR - ly * sinR;
            const wy = cy + lx * sinR + ly * cosR;
            pts.push(applyTransform(tf, wx, wy));
          }
          out.push({
            kind: 'polyline',
            ...style,
            closed: isFull,
            points: pts,
          });
        }
        break;
      }

      case 'SPLINE': {
        let flags = 0;
        let degree = 3;
        const knots: number[] = [];
        const controlPoints: DxfPoint2D[] = [];
        const fitPoints: DxfPoint2D[] = [];
        let curCtrl: DxfPoint2D | null = null;
        let curFit: DxfPoint2D | null = null;

        for (const p of ent.pairs) {
          if (p.code === 70) flags = parseIntSafe(p.value);
          else if (p.code === 71) degree = parseIntSafe(p.value, 3);
          else if (p.code === 40) knots.push(parseFloatSafe(p.value));
          else if (p.code === 10) {
            if (curCtrl) controlPoints.push(curCtrl);
            curCtrl = { x: parseFloatSafe(p.value), y: 0 };
          } else if (p.code === 20 && curCtrl) {
            curCtrl.y = parseFloatSafe(p.value);
          } else if (p.code === 11) {
            if (curFit) fitPoints.push(curFit);
            curFit = { x: parseFloatSafe(p.value), y: 0 };
          } else if (p.code === 21 && curFit) {
            curFit.y = parseFloatSafe(p.value);
          }
        }
        if (curCtrl) controlPoints.push(curCtrl);
        if (curFit) fitPoints.push(curFit);

        const closed = (flags & 1) === 1;
        const sampled = evaluateDxfSpline({
          degree,
          controlPoints,
          knots,
          fitPoints,
          closed,
        });
        if (sampled.length >= 2) {
          out.push({
            kind: 'polyline',
            ...style,
            closed,
            points: sampled.map((pt) => applyTransform(tf, pt.x, pt.y)),
          });
        }
        break;
      }

      case 'SOLID':
      case 'TRACE': {
        let x1 = 0;
        let y1 = 0;
        let x2 = 0;
        let y2 = 0;
        let x3 = 0;
        let y3 = 0;
        let x4: number | null = null;
        let y4: number | null = null;
        for (const p of ent.pairs) {
          if (p.code === 10) x1 = parseFloatSafe(p.value) * ocsFlipX;
          else if (p.code === 20) y1 = parseFloatSafe(p.value);
          else if (p.code === 11) x2 = parseFloatSafe(p.value) * ocsFlipX;
          else if (p.code === 21) y2 = parseFloatSafe(p.value);
          else if (p.code === 12) x3 = parseFloatSafe(p.value) * ocsFlipX;
          else if (p.code === 22) y3 = parseFloatSafe(p.value);
          else if (p.code === 13) x4 = parseFloatSafe(p.value) * ocsFlipX;
          else if (p.code === 23) y4 = parseFloatSafe(p.value);
        }
        // AutoCAD SOLID perimeter order is 1 -> 2 -> 4 -> 3!
        const rawPts: DxfPoint2D[] =
          x4 !== null && y4 !== null && (Math.hypot(x4 - x3, y4 - y3) > 1e-9)
            ? [
                { x: x1, y: y1 },
                { x: x2, y: y2 },
                { x: x4, y: y4 },
                { x: x3, y: y3 },
              ]
            : [
                { x: x1, y: y1 },
                { x: x2, y: y2 },
                { x: x3, y: y3 },
              ];
        out.push({
          kind: 'solid',
          layer: style.layer,
          colorIndex: style.colorIndex,
          trueColor: style.trueColor,
          points: rawPts.map((pt) => applyTransform(tf, pt.x, pt.y)),
        });
        break;
      }

      case 'POINT': {
        let px = 0;
        let py = 0;
        for (const p of ent.pairs) {
          if (p.code === 10) px = parseFloatSafe(p.value);
          else if (p.code === 20) py = parseFloatSafe(p.value);
        }
        const pt = applyTransform(tf, px, py);
        out.push({
          kind: 'point',
          layer: style.layer,
          colorIndex: style.colorIndex,
          trueColor: style.trueColor,
          x: pt.x,
          y: pt.y,
        });
        break;
      }

      case 'TEXT':
      case 'ATTRIB': {
        let x = 0;
        let y = 0;
        let ax: number | null = null;
        let ay: number | null = null;
        let height = 2.5;
        let rotDeg = 0;
        let rawText = '';
        let hCode = 0;
        let vCode = 0;
        for (const p of ent.pairs) {
          if (p.code === 10) x = parseFloatSafe(p.value) * ocsFlipX;
          else if (p.code === 20) y = parseFloatSafe(p.value);
          else if (p.code === 11) ax = parseFloatSafe(p.value) * ocsFlipX;
          else if (p.code === 21) ay = parseFloatSafe(p.value);
          else if (p.code === 40) height = Math.max(0.1, parseFloatSafe(p.value, 2.5));
          else if (p.code === 50) rotDeg = parseFloatSafe(p.value, 0);
          else if (p.code === 1) rawText = p.value;
          else if (p.code === 72) hCode = parseIntSafe(p.value, 0);
          else if (p.code === 73) vCode = parseIntSafe(p.value, 0);
        }
        const cleaned = cleanDxfText(rawText);
        if (cleaned) {
          const useAlignPt = (hCode !== 0 || vCode !== 0) && ax !== null && ay !== null;
          const pos = applyTransform(tf, useAlignPt ? ax! : x, useAlignPt ? ay! : y);
          const scaleApprox = Math.max(0.001, Math.hypot(tf.c, tf.d));
          const rotVec = {
            x: tf.a * Math.cos(rotDeg * DEG_TO_RAD) + tf.c * Math.sin(rotDeg * DEG_TO_RAD),
            y: tf.b * Math.cos(rotDeg * DEG_TO_RAD) + tf.d * Math.sin(rotDeg * DEG_TO_RAD),
          };
          const hAlign: 'left' | 'center' | 'right' =
            hCode === 1 || hCode === 4 ? 'center' : hCode === 2 ? 'right' : 'left';
          const vAlign: 'baseline' | 'bottom' | 'middle' | 'top' =
            vCode === 3 ? 'top' : vCode === 2 || hCode === 4 ? 'middle' : vCode === 1 ? 'bottom' : 'baseline';
          out.push({
            kind: 'text',
            layer: style.layer,
            colorIndex: style.colorIndex,
            trueColor: style.trueColor,
            x: pos.x,
            y: pos.y,
            height: height * scaleApprox,
            rotationRad: Math.atan2(rotVec.y, rotVec.x),
            text: cleaned,
            hAlign,
            vAlign,
          });
        }
        break;
      }

      case 'MTEXT': {
        let x = 0;
        let y = 0;
        let height = 2.5;
        let rotDeg = 0;
        let dirX: number | null = null;
        let dirY: number | null = null;
        let attach = 1; // 1..9
        const chunks: string[] = [];
        for (const p of ent.pairs) {
          if (p.code === 10) x = parseFloatSafe(p.value);
          else if (p.code === 20) y = parseFloatSafe(p.value);
          else if (p.code === 40) height = Math.max(0.1, parseFloatSafe(p.value, 2.5));
          else if (p.code === 50) rotDeg = parseFloatSafe(p.value, 0);
          else if (p.code === 11) dirX = parseFloatSafe(p.value);
          else if (p.code === 21) dirY = parseFloatSafe(p.value);
          else if (p.code === 71) attach = parseIntSafe(p.value, 1);
          else if (p.code === 3 || p.code === 1) chunks.push(p.value);
        }
        const cleaned = cleanDxfText(chunks.join(''));
        if (cleaned) {
          const baseRad =
            dirX !== null && dirY !== null && Math.hypot(dirX, dirY) > 1e-9
              ? Math.atan2(dirY, dirX)
              : rotDeg <= Math.PI * 2 + 0.001 && rawAngleLooksRadians(ent.pairs)
                ? rotDeg
                : rotDeg * DEG_TO_RAD;
          const pos = applyTransform(tf, x, y);
          const scaleApprox = Math.max(0.001, Math.hypot(tf.c, tf.d));
          const rotVec = {
            x: tf.a * Math.cos(baseRad) + tf.c * Math.sin(baseRad),
            y: tf.b * Math.cos(baseRad) + tf.d * Math.sin(baseRad),
          };
          const hAlign: 'left' | 'center' | 'right' =
            attach === 2 || attach === 5 || attach === 8
              ? 'center'
              : attach === 3 || attach === 6 || attach === 9
                ? 'right'
                : 'left';
          const vAlign: 'baseline' | 'bottom' | 'middle' | 'top' =
            attach <= 3 ? 'top' : attach <= 6 ? 'middle' : 'bottom';
          out.push({
            kind: 'text',
            layer: style.layer,
            colorIndex: style.colorIndex,
            trueColor: style.trueColor,
            x: pos.x,
            y: pos.y,
            height: height * scaleApprox,
            rotationRad: Math.atan2(rotVec.y, rotVec.x),
            text: cleaned,
            hAlign,
            vAlign,
          });
        }
        break;
      }

      case 'INSERT': {
        let blockName = '';
        let insX = 0;
        let insY = 0;
        let sx = 1;
        let sy = 1;
        let rotDeg = 0;
        let cols = 1;
        let rows = 1;
        let colSpacing = 0;
        let rowSpacing = 0;
        for (const p of ent.pairs) {
          if (p.code === 2) blockName = p.value;
          else if (p.code === 10) insX = parseFloatSafe(p.value) * ocsFlipX;
          else if (p.code === 20) insY = parseFloatSafe(p.value);
          else if (p.code === 41) sx = parseFloatSafe(p.value, 1) * ocsFlipX;
          else if (p.code === 42) sy = parseFloatSafe(p.value, 1);
          else if (p.code === 50) rotDeg = parseFloatSafe(p.value, 0);
          else if (p.code === 70) cols = Math.max(1, Math.min(64, parseIntSafe(p.value, 1)));
          else if (p.code === 71) rows = Math.max(1, Math.min(64, parseIntSafe(p.value, 1)));
          else if (p.code === 44) colSpacing = parseFloatSafe(p.value, 0);
          else if (p.code === 45) rowSpacing = parseFloatSafe(p.value, 0);
        }
        const blk = blocks.get(blockName) || blocks.get(blockName.toUpperCase());
        if (blk && blk.entities.length > 0) {
          const rotRad = rotDeg * DEG_TO_RAD;
          const cos = Math.cos(rotRad);
          const sin = Math.sin(rotRad);
          const nextInherited: InheritedStyle = {
            parentLayer: style.layer,
            parentColorIndex: style.colorIndex,
            parentTrueColor: style.trueColor,
            parentLineType: style.lineType,
          };
          for (let rIdx = 0; rIdx < rows; rIdx++) {
            for (let cIdx = 0; cIdx < cols; cIdx++) {
              const dx = cIdx * colSpacing;
              const dy = rIdx * rowSpacing;
              const cellX = insX + dx * cos - dy * sin;
              const cellY = insY + dx * sin + dy * cos;
              const localTf = buildInsertTransform({
                insX: cellX,
                insY: cellY,
                baseX: blk.baseX,
                baseY: blk.baseY,
                scaleX: sx,
                scaleY: sy,
                rotationRad: rotRad,
              });
              expandEntitiesToPrimitives(
                blk.entities,
                blocks,
                composeTransform(tf, localTf),
                depth + 1,
                out,
                nextInherited
              );
            }
          }
        }
        break;
      }

      case 'DIMENSION': {
        let blockName = '';
        let defX = 0;
        let defY = 0;
        let midX = 0;
        let midY = 0;
        let p1X: number | null = null;
        let p1Y: number | null = null;
        let p2X: number | null = null;
        let p2Y: number | null = null;
        let overrideText = '';
        let measurement: number | null = null;
        for (const p of ent.pairs) {
          if (p.code === 2) blockName = p.value;
          else if (p.code === 10) defX = parseFloatSafe(p.value);
          else if (p.code === 20) defY = parseFloatSafe(p.value);
          else if (p.code === 11) midX = parseFloatSafe(p.value);
          else if (p.code === 21) midY = parseFloatSafe(p.value);
          else if (p.code === 13) p1X = parseFloatSafe(p.value);
          else if (p.code === 23) p1Y = parseFloatSafe(p.value);
          else if (p.code === 14) p2X = parseFloatSafe(p.value);
          else if (p.code === 24) p2Y = parseFloatSafe(p.value);
          else if (p.code === 1) overrideText = p.value;
          else if (p.code === 42) measurement = parseFloatSafe(p.value);
        }
        const blk = blockName
          ? blocks.get(blockName) || blocks.get(blockName.toUpperCase())
          : undefined;
        if (blk && blk.entities.length > 0) {
          expandEntitiesToPrimitives(blk.entities, blocks, tf, depth + 1, out, {
            parentLayer: style.layer,
            parentColorIndex: style.colorIndex,
            parentTrueColor: style.trueColor,
            parentLineType: style.lineType,
          });
        } else if (p1X !== null && p1Y !== null && p2X !== null && p2Y !== null) {
          // Fallback synthetic dimension rendering when anonymous *D block is absent
          const a = applyTransform(tf, p1X, p1Y);
          const b = applyTransform(tf, p2X, p2Y);
          const dPt = applyTransform(tf, defX, defY);
          const mPt = applyTransform(tf, midX || (p1X + p2X) * 0.5, midY || defY);
          const dist = measurement ?? Math.hypot(b.x - a.x, b.y - a.y);
          const label =
            overrideText && overrideText !== '<>'
              ? cleanDxfText(overrideText.replace(/<>/g, dist.toFixed(2)))
              : dist.toFixed(dist % 1 === 0 ? 0 : 2);
          // Extension lines + dimension line
          out.push(
            { kind: 'line', ...style, x1: a.x, y1: a.y, x2: a.x, y2: dPt.y },
            { kind: 'line', ...style, x1: b.x, y1: b.y, x2: b.x, y2: dPt.y },
            { kind: 'line', ...style, x1: a.x, y1: dPt.y, x2: b.x, y2: dPt.y },
            {
              kind: 'text',
              layer: style.layer,
              colorIndex: style.colorIndex,
              trueColor: style.trueColor,
              x: mPt.x,
              y: mPt.y,
              height: Math.max(2, dist * 0.045),
              rotationRad: 0,
              text: label,
              hAlign: 'center',
              vAlign: 'bottom',
            }
          );
        }
        break;
      }

      case 'LEADER': {
        const pts: DxfPoint2D[] = [];
        let cur: DxfPoint2D | null = null;
        for (const p of ent.pairs) {
          if (p.code === 10) {
            if (cur) pts.push(cur);
            cur = { x: parseFloatSafe(p.value), y: 0 };
          } else if (p.code === 20 && cur) {
            cur.y = parseFloatSafe(p.value);
          }
        }
        if (cur) pts.push(cur);
        if (pts.length >= 2) {
          out.push({
            kind: 'polyline',
            ...style,
            closed: false,
            points: pts.map((pt) => applyTransform(tf, pt.x, pt.y)),
          });
        }
        break;
      }

      default:
        break;
    }
  }
}

function rawAngleLooksRadians(pairs: DxfGroupPair[]): boolean {
  // In DXF MTEXT, group 50 is specified in radians according to AutoCAD DXF spec when < 2*PI,
  // EXCEPT many third-party exporters write degrees (e.g., 90, 180, 270). Treat > 6.29 as degrees!
  for (const p of pairs) {
    if (p.code === 50) {
      const v = Math.abs(parseFloatSafe(p.value, 0));
      return v > 0 && v <= Math.PI * 2 + 1e-4 && v !== 30 && v !== 45 && v !== 60;
    }
  }
  return false;
}

/**
 * Computes exact 2D bounding box across visible primitives, ignoring non-finite outliers.
 */
export function computePrimitivesBounds(
  primitives: readonly DxfRenderPrimitive[],
  visibleLayers?: ReadonlySet<string>
): DxfBounds2D {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const includePt = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (Math.abs(x) > 1e12 || Math.abs(y) > 1e12) return;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  for (const prim of primitives) {
    if (visibleLayers && !visibleLayers.has(prim.layer)) continue;

    switch (prim.kind) {
      case 'line':
        includePt(prim.x1, prim.y1);
        includePt(prim.x2, prim.y2);
        break;
      case 'polyline':
      case 'solid':
        for (const pt of prim.points) {
          includePt(pt.x, pt.y);
        }
        break;
      case 'circle':
        includePt(prim.cx - prim.r, prim.cy - prim.r);
        includePt(prim.cx + prim.r, prim.cy + prim.r);
        break;
      case 'arc': {
        includePt(
          prim.cx + prim.r * Math.cos(prim.startRad),
          prim.cy + prim.r * Math.sin(prim.startRad)
        );
        includePt(
          prim.cx + prim.r * Math.cos(prim.endRad),
          prim.cy + prim.r * Math.sin(prim.endRad)
        );
        // Check cardinal angles (0, PI/2, PI, 3PI/2) inside CCW arc sweep
        let s = ((prim.startRad % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        let sweep = prim.endRad - prim.startRad;
        while (sweep <= 0) sweep += Math.PI * 2;
        for (let k = 0; k < 4; k++) {
          const card = (k * Math.PI) / 2;
          let delta = card - s;
          if (delta < 0) delta += Math.PI * 2;
          if (delta <= sweep) {
            includePt(
              prim.cx + prim.r * Math.cos(card),
              prim.cy + prim.r * Math.sin(card)
            );
          }
        }
        break;
      }
      case 'point':
        includePt(prim.x, prim.y);
        break;
      case 'text': {
        includePt(prim.x, prim.y);
        const lines = prim.text.split('\n');
        const maxChars = lines.reduce((m, l) => Math.max(m, l.length), 1);
        const estW = maxChars * prim.height * 0.72;
        const estH = lines.length * prim.height * 1.25;
        const xOff =
          prim.hAlign === 'center' ? -estW * 0.5 : prim.hAlign === 'right' ? -estW : 0;
        const yOff =
          prim.vAlign === 'top' ? -estH : prim.vAlign === 'middle' ? -estH * 0.5 : 0;
        includePt(prim.x + xOff, prim.y + yOff);
        includePt(prim.x + xOff + estW, prim.y + yOff + estH);
        break;
      }
    }
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    return {
      minX: 0,
      minY: 0,
      maxX: 100,
      maxY: 100,
      width: 100,
      height: 100,
      centerX: 50,
      centerY: 50,
    };
  }

  const width = Math.max(1e-3, maxX - minX);
  const height = Math.max(1e-3, maxY - minY);
  return {
    minX,
    minY,
    maxX,
    maxY,
    width,
    height,
    centerX: (minX + maxX) * 0.5,
    centerY: (minY + maxY) * 0.5,
  };
}

/**
 * Computes a fitted 2D camera mapping CAD world coordinates (Y-up!) to screen CSS pixels (Y-down).
 */
export function fitCameraToBounds(
  bounds: DxfBounds2D,
  viewportWidth: number,
  viewportHeight: number,
  paddingPx = 44
): DxfCamera2D {
  const vw = Math.max(64, viewportWidth);
  const vh = Math.max(64, viewportHeight);
  const availW = Math.max(32, vw - paddingPx * 2);
  const availH = Math.max(32, vh - paddingPx * 2);
  const scale = Math.min(availW / bounds.width, availH / bounds.height);
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  return {
    scale: safeScale,
    offsetX: vw * 0.5 - bounds.centerX * safeScale,
    offsetY: vh * 0.5 + bounds.centerY * safeScale,
  };
}

export function worldToScreen(
  cam: DxfCamera2D,
  wx: number,
  wy: number
): DxfPoint2D {
  return {
    x: cam.offsetX + wx * cam.scale,
    y: cam.offsetY - wy * cam.scale,
  };
}

export function screenToWorld(
  cam: DxfCamera2D,
  sx: number,
  sy: number
): DxfPoint2D {
  return {
    x: (sx - cam.offsetX) / cam.scale,
    y: (cam.offsetY - sy) / cam.scale,
  };
}

/**
 * Zooms camera around a fixed cursor screen point `(cursorX, cursorY)`.
 */
export function zoomCameraAtPoint(
  cam: DxfCamera2D,
  factor: number,
  cursorX: number,
  cursorY: number
): DxfCamera2D {
  const worldBefore = screenToWorld(cam, cursorX, cursorY);
  const nextScale = Math.min(1e6, Math.max(1e-5, cam.scale * factor));
  return {
    scale: nextScale,
    offsetX: cursorX - worldBefore.x * nextScale,
    offsetY: cursorY + worldBefore.y * nextScale,
  };
}

/**
 * Finds the nearest CAD snap point (endpoint, circle/arc center, or segment midpoint)
 * within `snapRadiusPx` screen pixels of `(screenX, screenY)`.
 */
export function findNearestSnapPoint(params: {
  primitives: readonly DxfRenderPrimitive[];
  visibleLayers: ReadonlySet<string>;
  cam: DxfCamera2D;
  screenX: number;
  screenY: number;
  snapRadiusPx?: number;
}): DxfSnapPoint | null {
  const {
    primitives,
    visibleLayers,
    cam,
    screenX,
    screenY,
    snapRadiusPx = 14,
  } = params;
  const maxWorldDist = snapRadiusPx / Math.max(1e-6, cam.scale);
  const maxDistSq = maxWorldDist * maxWorldDist;
  const cursorWorld = screenToWorld(cam, screenX, screenY);

  let best: DxfSnapPoint | null = null;
  let bestDistSq = maxDistSq;

  const testCandidate = (
    wx: number,
    wy: number,
    kind: DxfSnapPoint['kind'],
    layer: string
  ) => {
    const dx = wx - cursorWorld.x;
    const dy = wy - cursorWorld.y;
    const d2 = dx * dx + dy * dy;
    // Slight priority bias toward endpoints & centers over midpoints
    const weighted = kind === 'midpoint' ? d2 * 1.15 : d2;
    if (weighted < bestDistSq) {
      bestDistSq = weighted;
      best = { x: wx, y: wy, kind, layer };
    }
  };

  for (const prim of primitives) {
    if (!visibleLayers.has(prim.layer)) continue;
    switch (prim.kind) {
      case 'line':
        testCandidate(prim.x1, prim.y1, 'endpoint', prim.layer);
        testCandidate(prim.x2, prim.y2, 'endpoint', prim.layer);
        testCandidate(
          (prim.x1 + prim.x2) * 0.5,
          (prim.y1 + prim.y2) * 0.5,
          'midpoint',
          prim.layer
        );
        break;
      case 'polyline':
      case 'solid':
        for (let i = 0; i < prim.points.length; i++) {
          testCandidate(prim.points[i].x, prim.points[i].y, 'endpoint', prim.layer);
        }
        break;
      case 'circle':
        testCandidate(prim.cx, prim.cy, 'center', prim.layer);
        testCandidate(prim.cx + prim.r, prim.cy, 'endpoint', prim.layer);
        testCandidate(prim.cx - prim.r, prim.cy, 'endpoint', prim.layer);
        testCandidate(prim.cx, prim.cy + prim.r, 'endpoint', prim.layer);
        testCandidate(prim.cx, prim.cy - prim.r, 'endpoint', prim.layer);
        break;
      case 'arc':
        testCandidate(prim.cx, prim.cy, 'center', prim.layer);
        testCandidate(
          prim.cx + prim.r * Math.cos(prim.startRad),
          prim.cy + prim.r * Math.sin(prim.startRad),
          'endpoint',
          prim.layer
        );
        testCandidate(
          prim.cx + prim.r * Math.cos(prim.endRad),
          prim.cy + prim.r * Math.sin(prim.endRad),
          'endpoint',
          prim.layer
        );
        break;
      case 'point':
        testCandidate(prim.x, prim.y, 'endpoint', prim.layer);
        break;
      default:
        break;
    }
  }

  return best;
}

/* ============================================================================
 * AutoCAD Color Index (ACI 1..255) & Background-Contrast Resolver
 * ============================================================================ */

const ACI_STANDARD_DARK_BG: Record<number, string> = {
  1: '#ff4d4f', // Red
  2: '#facc15', // Yellow
  3: '#4ade80', // Green
  4: '#22d3ee', // Cyan
  5: '#60a5fa', // Blue
  6: '#e879f9', // Magenta
  7: '#f1f5f9', // White (on dark/blueprint)
  8: '#94a3b8', // Dark Gray
  9: '#cbd5e1', // Light Gray
};

const ACI_STANDARD_LIGHT_BG: Record<number, string> = {
  1: '#dc2626', // Red
  2: '#b45309', // High-contrast Amber/Yellow on white paper
  3: '#15803d', // Green
  4: '#0284c7', // High-contrast Cyan/Cerulean on white paper
  5: '#1d4ed8', // Blue
  6: '#a21caf', // Magenta
  7: '#0f172a', // Black/Ink (on white paper)
  8: '#64748b', // Dark Gray
  9: '#94a3b8', // Light Gray
};

function hslToHex(hDeg: number, sPct: number, lPct: number): string {
  const h = ((hDeg % 360) + 360) % 360;
  const s = Math.max(0, Math.min(100, sPct)) / 100;
  const l = Math.max(0, Math.min(100, lPct)) / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];

  const toByte = (v: number) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
}

export function resolveAciColorHex(
  aci: number,
  isDarkCanvas: boolean,
  trueColor?: number
): string {
  if (trueColor !== undefined && trueColor >= 0) {
    const r = (trueColor >> 16) & 0xff;
    const g = (trueColor >> 8) & 0xff;
    const b = trueColor & 0xff;
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (isDarkCanvas && lum < 28) return '#e2e8f0';
    if (!isDarkCanvas && lum > 235) return '#1e293b';
    return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
  }

  const idx = Math.abs(aci);
  if (idx >= 1 && idx <= 9) {
    return isDarkCanvas
      ? ACI_STANDARD_DARK_BG[idx]
      : ACI_STANDARD_LIGHT_BG[idx];
  }

  // ACI 250..255 grayscale ramp
  if (idx >= 250 && idx <= 255) {
    const t = (idx - 250) / 5; // 0..1
    const lum = isDarkCanvas
      ? Math.round(90 + t * 145)
      : Math.round(55 + (1 - t) * 120);
    const hex = lum.toString(16).padStart(2, '0');
    return `#${hex}${hex}${hex}`;
  }

  // ACI 10..249: 24 hue slices (every 15 degrees), 10 lightness/saturation variants per hue
  if (idx >= 10 && idx <= 249) {
    const hueIndex = Math.floor((idx - 10) / 10); // 0..23
    const sub = (idx - 10) % 10; // even = saturated, odd = pastel
    const shadeStep = Math.floor(sub / 2); // 0..4 (bright -> dark)
    const hue = hueIndex * 15;
    const sat = sub % 2 === 0 ? 85 : 46;
    const baseLight = isDarkCanvas
      ? 68 - shadeStep * 8
      : 42 - shadeStep * 5 + (sub % 2 === 1 ? 10 : 0);
    return hslToHex(hue, sat, Math.max(24, Math.min(78, baseLight)));
  }

  return isDarkCanvas ? '#f1f5f9' : '#0f172a';
}

export function resolvePrimitiveColor(
  prim: Pick<DxfRenderPrimitive, 'layer' | 'colorIndex' | 'trueColor'>,
  layerMap: Record<string, DxfLayerInfo>,
  isDarkCanvas: boolean
): string {
  if (prim.trueColor !== undefined) {
    return resolveAciColorHex(7, isDarkCanvas, prim.trueColor);
  }
  if (prim.colorIndex === 256 || prim.colorIndex <= 0) {
    const layer = layerMap[prim.layer];
    if (layer) {
      return resolveAciColorHex(layer.colorIndex, isDarkCanvas, layer.trueColor);
    }
    return resolveAciColorHex(7, isDarkCanvas);
  }
  return resolveAciColorHex(prim.colorIndex, isDarkCanvas);
}

/* ============================================================================
 * Top-Level DXF Document Parser (Bytes or String)
 * ============================================================================ */

function parseFromPairs(params: {
  pairs: DxfGroupPair[];
  format: 'ascii' | 'binary';
  encoding: TextFileEncoding | 'BINARY';
  sourcePreviewText: string;
  sourceTotalLines: number;
  sourceTruncated: boolean;
}): DxfParsedDrawing {
  const {
    pairs,
    format,
    encoding,
    sourcePreviewText,
    sourceTotalLines,
    sourceTruncated,
  } = params;

  let acadVersion = '';
  let insUnitsCode = 0;
  const layerMap: Record<string, DxfLayerInfo> = {
    '0': {
      name: '0',
      colorIndex: 7,
      visibleByDefault: true,
      frozen: false,
      lineType: 'CONTINUOUS',
      entityCount: 0,
    },
  };
  const blocks = new Map<string, RawBlockDef>();
  let modelEntities: RawEntityRecord[] = [];
  let paperEntities: RawEntityRecord[] = [];

  let i = 0;
  const n = pairs.length;
  const endsecStop = new Set(['ENDSEC', 'EOF']);
  const endblkStop = new Set(['ENDBLK', 'ENDSEC', 'EOF']);

  while (i < n) {
    const p = pairs[i];
    if (p.code === 0 && p.value.toUpperCase() === 'SECTION') {
      const namePair = pairs[i + 1];
      const secName =
        namePair && namePair.code === 2 ? namePair.value.toUpperCase() : '';
      i += namePair && namePair.code === 2 ? 2 : 1;

      if (secName === 'HEADER') {
        let curVar = '';
        while (i < n) {
          const hp = pairs[i];
          if (hp.code === 0 && hp.value.toUpperCase() === 'ENDSEC') {
            i++;
            break;
          }
          if (hp.code === 9) {
            curVar = hp.value.toUpperCase();
          } else if (curVar === '$ACADVER' && hp.code === 1) {
            acadVersion = hp.value;
          } else if (curVar === '$INSUNITS' && hp.code === 70) {
            insUnitsCode = parseIntSafe(hp.value, 0);
          }
          i++;
        }
      } else if (secName === 'TABLES') {
        while (i < n) {
          const tp = pairs[i];
          if (tp.code === 0 && tp.value.toUpperCase() === 'ENDSEC') {
            i++;
            break;
          }
          if (tp.code === 0 && tp.value.toUpperCase() === 'LAYER') {
            i++;
            let name = '';
            let rawColor = 7;
            let trueColor: number | undefined;
            let flags = 0;
            let lineType = 'CONTINUOUS';
            while (i < n && pairs[i].code !== 0) {
              const lp = pairs[i];
              if (lp.code === 2) name = lp.value;
              else if (lp.code === 62) rawColor = parseIntSafe(lp.value, 7);
              else if (lp.code === 420) trueColor = parseIntSafe(lp.value, 0) & 0xffffff;
              else if (lp.code === 70) flags = parseIntSafe(lp.value, 0);
              else if (lp.code === 6 && lp.value) lineType = lp.value;
              i++;
            }
            if (name) {
              const frozen = (flags & 1) === 1;
              layerMap[name] = {
                name,
                colorIndex: Math.abs(rawColor) || 7,
                trueColor,
                visibleByDefault: rawColor >= 0 && !frozen,
                frozen,
                lineType,
                entityCount: 0,
              };
            }
          } else {
            i++;
          }
        }
      } else if (secName === 'BLOCKS') {
        while (i < n) {
          const bp = pairs[i];
          if (bp.code === 0 && bp.value.toUpperCase() === 'ENDSEC') {
            i++;
            break;
          }
          if (bp.code === 0 && bp.value.toUpperCase() === 'BLOCK') {
            i++;
            let blkName = '';
            let baseX = 0;
            let baseY = 0;
            while (i < n && pairs[i].code !== 0) {
              const hp = pairs[i];
              if (hp.code === 2 || (hp.code === 3 && !blkName)) blkName = hp.value;
              else if (hp.code === 10) baseX = parseFloatSafe(hp.value, 0);
              else if (hp.code === 20) baseY = parseFloatSafe(hp.value, 0);
              i++;
            }
            const collected = collectRawEntities(pairs, i, endblkStop);
            i = collected.nextIdx;
            if (i < n && pairs[i].code === 0 && pairs[i].value.toUpperCase() === 'ENDBLK') {
              i++;
              while (i < n && pairs[i].code !== 0) i++;
            }
            if (blkName) {
              const def: RawBlockDef = {
                name: blkName,
                baseX,
                baseY,
                entities: collected.entities,
              };
              blocks.set(blkName, def);
              blocks.set(blkName.toUpperCase(), def);
            }
          } else {
            i++;
          }
        }
      } else if (secName === 'ENTITIES') {
        const collected = collectRawEntities(pairs, i, endsecStop);
        i = collected.nextIdx;
        if (i < n && pairs[i].code === 0 && pairs[i].value.toUpperCase() === 'ENDSEC') {
          i++;
        }
        for (const ent of collected.entities) {
          if (ent.paperSpace) {
            paperEntities.push(ent);
          } else {
            modelEntities.push(ent);
          }
        }
      } else {
        // Skip OBJECTS, CLASSES, ACDSDATA, THUMBNAILIMAGE, etc.
        while (i < n) {
          if (pairs[i].code === 0 && pairs[i].value.toUpperCase() === 'ENDSEC') {
            i++;
            break;
          }
          i++;
        }
      }
    } else if (
      p.code === 0 &&
      modelEntities.length === 0 &&
      p.value.toUpperCase() !== 'EOF'
    ) {
      // Headerless / ENTITIES-only minimal DXF fragment fallback!
      const collected = collectRawEntities(pairs, i, endsecStop);
      if (collected.entities.length > 0) {
        for (const ent of collected.entities) {
          if (ent.paperSpace) paperEntities.push(ent);
          else modelEntities.push(ent);
        }
        i = collected.nextIdx;
      } else {
        i++;
      }
    } else {
      i++;
    }
  }

  // Prefer Model Space entities; fall back to Paper Space or *Model_Space block if Model Space is empty
  let activeRawEntities = modelEntities;
  if (activeRawEntities.length === 0 && paperEntities.length > 0) {
    activeRawEntities = paperEntities;
  }
  if (activeRawEntities.length === 0) {
    const modelBlk = blocks.get('*MODEL_SPACE');
    if (modelBlk && modelBlk.entities.length > 0) {
      activeRawEntities = modelBlk.entities;
    }
  }

  const entityTypeCounts: Record<string, number> = {};
  for (const ent of activeRawEntities) {
    entityTypeCounts[ent.type] = (entityTypeCounts[ent.type] || 0) + 1;
  }

  const primitives: DxfRenderPrimitive[] = [];
  expandEntitiesToPrimitives(
    activeRawEntities,
    blocks,
    IDENTITY_TRANSFORM,
    0,
    primitives
  );

  for (const prim of primitives) {
    if (!layerMap[prim.layer]) {
      layerMap[prim.layer] = {
        name: prim.layer,
        colorIndex: 7,
        visibleByDefault: true,
        frozen: false,
        lineType: 'CONTINUOUS',
        entityCount: 0,
      };
    }
    layerMap[prim.layer].entityCount += 1;
  }

  // Keep layers that actually contain rendered primitives (falling back to all declared layers only if drawing is empty)
  const allLayers = Object.values(layerMap);
  const nonEmptyLayers = allLayers.filter((l) => l.entityCount > 0);
  const layers = (nonEmptyLayers.length > 0 ? nonEmptyLayers : allLayers).sort(
    (a, b) => {
      if (b.entityCount !== a.entityCount) return b.entityCount - a.entityCount;
      return a.name.localeCompare(b.name, 'zh-CN');
    }
  );

  const defaultVisibleSet = new Set(
    layers.filter((l) => l.visibleByDefault).map((l) => l.name)
  );
  // If every layer with entities was marked hidden, fall back to showing all layers so user never sees a blank canvas
  const hasVisibleGeometry = primitives.some((p) => defaultVisibleSet.has(p.layer));
  if (!hasVisibleGeometry) {
    for (const l of layers) {
      l.visibleByDefault = true;
      defaultVisibleSet.add(l.name);
    }
  }

  const bounds = computePrimitivesBounds(primitives, defaultVisibleSet);
  const versionHuman =
    ACAD_VERSION_LABELS[acadVersion.toUpperCase()] ||
    (acadVersion ? acadVersion : 'DXF 标准格式');
  const unitLabel = INSUNITS_LABELS[insUnitsCode] || '无单位';

  return {
    format,
    encoding,
    acadVersion: versionHuman,
    insUnitsCode,
    unitLabel,
    layers,
    layerMap,
    primitives,
    bounds,
    entityTypeCounts,
    blockCount: Math.floor(blocks.size / 2) || blocks.size,
    totalRawEntities: activeRawEntities.length,
    sourcePreviewText,
    sourceTotalLines,
    sourceTruncated,
  };
}

export function parseDxfText(
  text: string,
  encoding: TextFileEncoding = 'UTF-8'
): DxfParsedDrawing {
  const tokenized = tokenizeAsciiDxf(text);
  return parseFromPairs({
    pairs: tokenized.pairs,
    format: 'ascii',
    encoding,
    sourcePreviewText: tokenized.previewText,
    sourceTotalLines: tokenized.totalLines,
    sourceTruncated: tokenized.truncated,
  });
}

export function parseDxfBytes(rawBytes: Uint8Array): DxfParsedDrawing {
  if (isBinaryDxfBytes(rawBytes)) {
    const pairs = tokenizeBinaryDxf(rawBytes);
    const previewLines: string[] = ['; AutoCAD Binary DXF (二进制组码反编译预览)'];
    const limit = Math.min(pairs.length, MAX_SOURCE_PREVIEW_LINES >> 1);
    for (let i = 0; i < limit; i++) {
      previewLines.push(String(pairs[i].code).padStart(3, ' '), pairs[i].value);
    }
    return parseFromPairs({
      pairs,
      format: 'binary',
      encoding: 'BINARY',
      sourcePreviewText: previewLines.join('\n'),
      sourceTotalLines: pairs.length * 2,
      sourceTruncated: pairs.length * 2 > MAX_SOURCE_PREVIEW_LINES,
    });
  }

  // Decode full byte buffer without 1.5MB log truncation so large multi-MB CAD drawings render completely
  const decoded = decodeTextBufferWithEncoding(rawBytes, { maxBytes: 0 });
  return parseDxfText(decoded.text, decoded.encoding);
}

/**
 * Builds a structured Markdown technical report summarizing a parsed 2D DXF drawing.
 */
export function buildDxfMarkdownSummary(
  drawing: DxfParsedDrawing,
  title: string
): string {
  const { bounds, unitLabel } = drawing;
  const uSuffix = unitLabel === '无单位' ? '' : ` ${unitLabel}`;
  const fmt = (v: number) => Number(v.toFixed(3)).toString();

  const lines: string[] = [
    `# ${title || 'CAD 工程图纸'} — 2D DXF 图纸解析报告`,
    '',
    '## 基本信息',
    '',
    '| 属性 | 数值 |',
    '| :--- | :--- |',
    `| 图纸格式 | ${drawing.format === 'binary' ? 'Binary DXF (二进制)' : `ASCII DXF (${drawing.encoding})`} |`,
    `| CAD 版本 | ${drawing.acadVersion} |`,
    `| 图纸单位 | ${unitLabel} |`,
    `| 图幅尺寸 (宽 × 高) | ${fmt(bounds.width)}${uSuffix} × ${fmt(bounds.height)}${uSuffix} |`,
    `| 坐标范围 (X / Y) | X: [${fmt(bounds.minX)}, ${fmt(bounds.maxX)}] · Y: [${fmt(bounds.minY)}, ${fmt(bounds.maxY)}] |`,
    `| 顶层图元总数 | ${drawing.totalRawEntities}（展开后渲染图元 ${drawing.primitives.length}） |`,
    `| 图层数量 | ${drawing.layers.length} |`,
    '',
    '## 图层清单',
    '',
    '| 图层名称 | ACI 色号 | 线型 | 默认状态 | 渲染图元数 |',
    '| :--- | :---: | :--- | :---: | ---: |',
  ];

  for (const layer of drawing.layers) {
    lines.push(
      `| \`${layer.name}\` | ${layer.colorIndex} | ${layer.lineType} | ${
        layer.visibleByDefault ? '显示' : '隐藏'
      } | ${layer.entityCount} |`
    );
  }

  const typeEntries = Object.entries(drawing.entityTypeCounts).sort(
    (a, b) => b[1] - a[1]
  );
  if (typeEntries.length > 0) {
    lines.push('', '## 图元类型统计', '', '| DXF 图元类型 | 数量 |', '| :--- | ---: |');
    for (const [type, count] of typeEntries) {
      lines.push(`| \`${type}\` | ${count} |`);
    }
  }

  // Extract drawing text annotations (title block, tolerances, notes)
  const textNotes = drawing.primitives
    .filter((p): p is Extract<DxfRenderPrimitive, { kind: 'text' }> => p.kind === 'text')
    .map((t) => ({ layer: t.layer, text: t.text.replace(/\n+/g, ' / ') }))
    .filter((t) => t.text.length > 0)
    .slice(0, 40);

  if (textNotes.length > 0) {
    lines.push('', '## 图面文字与标注摘录', '');
    for (const item of textNotes) {
      lines.push(`- **[${item.layer}]** ${item.text}`);
    }
  }

  return `${lines.join('\n')}\n`;
}

/**
 * Generates a realistic 2D precision mechanical flange drawing (`.dxf`) for instant preview & testing.
 */
export function buildSampleMechanicalDxf(): string {
  const rows: Array<[number, string | number]> = [
    [0, 'SECTION'],
    [2, 'HEADER'],
    [9, '$ACADVER'],
    [1, 'AC1027'],
    [9, '$INSUNITS'],
    [70, 4], // mm
    [0, 'ENDSEC'],
    // TABLES -> LAYER
    [0, 'SECTION'],
    [2, 'TABLES'],
    [0, 'TABLE'],
    [2, 'LAYER'],
    [0, 'LAYER'],
    [2, '0'],
    [70, 0],
    [62, 7],
    [6, 'CONTINUOUS'],
    [0, 'LAYER'],
    [2, 'OUTLINE'],
    [70, 0],
    [62, 7],
    [6, 'CONTINUOUS'],
    [0, 'LAYER'],
    [2, 'CENTERLINE'],
    [70, 0],
    [62, 1], // Red
    [6, 'CENTER'],
    [0, 'LAYER'],
    [2, 'HOLES'],
    [70, 0],
    [62, 4], // Cyan
    [6, 'CONTINUOUS'],
    [0, 'LAYER'],
    [2, 'DIMENSIONS'],
    [70, 0],
    [62, 3], // Green
    [6, 'CONTINUOUS'],
    [0, 'LAYER'],
    [2, 'TITLE_BLOCK'],
    [70, 0],
    [62, 2], // Yellow/Amber
    [6, 'CONTINUOUS'],
    [0, 'ENDTAB'],
    [0, 'ENDSEC'],
    // BLOCKS -> Reusable Bolt Hole Block with crosshair
    [0, 'SECTION'],
    [2, 'BLOCKS'],
    [0, 'BLOCK'],
    [8, '0'],
    [2, 'BOLT_M8'],
    [70, 0],
    [10, 0],
    [20, 0],
    [0, 'CIRCLE'],
    [8, '0'],
    [62, 0], // BYBLOCK
    [10, 0],
    [20, 0],
    [40, 4.25],
    [0, 'CIRCLE'],
    [8, 'CENTERLINE'],
    [62, 8],
    [10, 0],
    [20, 0],
    [40, 6.5],
    [0, 'LINE'],
    [8, 'CENTERLINE'],
    [10, -8],
    [20, 0],
    [11, 8],
    [21, 0],
    [0, 'LINE'],
    [8, 'CENTERLINE'],
    [10, 0],
    [20, -8],
    [11, 0],
    [21, 8],
    [0, 'ENDBLK'],
    [0, 'ENDSEC'],
    // ENTITIES
    [0, 'SECTION'],
    [2, 'ENTITIES'],
    // Outer drawing sheet frame (220 x 160 mm)
    [0, 'LWPOLYLINE'],
    [8, 'TITLE_BLOCK'],
    [70, 1],
    [10, -110],
    [20, -85],
    [10, 110],
    [20, -85],
    [10, 110],
    [20, 75],
    [10, -110],
    [20, 75],
    // Rounded-corner square housing base (-65..-65 to 65..65 with R12 corner bulges)
    [0, 'LWPOLYLINE'],
    [8, 'OUTLINE'],
    [70, 1],
    [10, -53],
    [20, -60],
    [10, 53],
    [20, -60],
    [42, 0.41421356], // 90 deg CCW arc corner
    [10, 65],
    [20, -48],
    [10, 65],
    [20, 48],
    [42, 0.41421356],
    [10, 53],
    [20, 60],
    [10, -53],
    [20, 60],
    [42, 0.41421356],
    [10, -65],
    [20, 48],
    [10, -65],
    [20, -48],
    [42, 0.41421356],
    // Outer flange boss & center bore + keyway
    [0, 'CIRCLE'],
    [8, 'OUTLINE'],
    [10, 0],
    [20, 0],
    [40, 50],
    [0, 'CIRCLE'],
    [8, 'CENTERLINE'],
    [10, 0],
    [20, 0],
    [40, 36], // PCD 72 bolt circle
    [0, 'ARC'],
    [8, 'OUTLINE'],
    [10, 0],
    [20, 0],
    [40, 18],
    [50, 99.6],
    [51, 440.4], // Bore R18 with top keyway opening
    [0, 'LWPOLYLINE'],
    [8, 'OUTLINE'],
    [70, 0],
    [10, -3],
    [20, 17.75],
    [10, -3],
    [20, 21.5],
    [10, 3],
    [20, 21.5],
    [10, 3],
    [20, 17.75],
    // Main centerlines
    [0, 'LINE'],
    [8, 'CENTERLINE'],
    [10, -74],
    [20, 0],
    [11, 74],
    [21, 0],
    [0, 'LINE'],
    [8, 'CENTERLINE'],
    [10, 0],
    [20, -68],
    [11, 0],
    [21, 68],
  ];

  // 6x Bolt Holes around PCD 72 (radius 36)
  for (let k = 0; k < 6; k++) {
    const rad = (k * 60 + 30) * DEG_TO_RAD;
    rows.push(
      [0, 'INSERT'],
      [8, 'HOLES'],
      [62, 4],
      [2, 'BOLT_M8'],
      [10, Number((36 * Math.cos(rad)).toFixed(4))],
      [20, Number((36 * Math.sin(rad)).toFixed(4))],
      [41, 1],
      [42, 1],
      [50, k * 60]
    );
  }

  // Dimensions & Chinese Title Block annotations
  rows.push(
    [0, 'DIMENSION'],
    [8, 'DIMENSIONS'],
    [10, 65],
    [20, 66],
    [11, 0],
    [21, 67.5],
    [13, -65],
    [23, 48],
    [14, 65],
    [24, 48],
    [1, '130 ±0.05'],
    [0, 'MTEXT'],
    [8, 'DIMENSIONS'],
    [10, -104],
    [20, -64],
    [40, 3.3],
    [71, 1],
    [1, '技术要求：\\P1. 6×%%c8.5 均布于 %%c72，中心孔 %%c36H7 (+0.025/0)\\P2. 键槽宽 6±0.015，未注圆角 R12'],
    // Bottom-right Title Block table
    [0, 'LINE'],
    [8, 'TITLE_BLOCK'],
    [10, 22],
    [20, -85],
    [11, 22],
    [21, -63],
    [0, 'LINE'],
    [8, 'TITLE_BLOCK'],
    [10, 22],
    [20, -63],
    [11, 110],
    [21, -63],
    [0, 'LINE'],
    [8, 'TITLE_BLOCK'],
    [10, 22],
    [20, -74],
    [11, 110],
    [21, -74],
    [0, 'TEXT'],
    [8, 'TITLE_BLOCK'],
    [10, 26],
    [20, -70.5],
    [40, 4.2],
    [1, '法兰端盖零件图 (6061-T6)'],
    [0, 'TEXT'],
    [8, 'TITLE_BLOCK'],
    [10, 26],
    [20, -81],
    [40, 3.0],
    [1, '比例 1:1   单位: mm   图号: ML-CAD-2026'],
    [0, 'ENDSEC'],
    [0, 'EOF']
  );

  return `${rows.map(([c, v]) => `${String(c).padStart(3, ' ')}\n${v}`).join('\n')}\n`;
}

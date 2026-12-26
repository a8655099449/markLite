import {
  decodeMermaidLabelText,
  measureVisualLineWidthPx,
  splitAndWrapMermaidLines,
  type SequenceActor,
  type SequenceMessage,
} from './mermaidLight';
import { MERMAID_PALETTE } from './mermaidExtended';

/* ============================================================================
 * 1. Quadrant Chart (quadrantChart)
 * ========================================================================== */

export interface QuadrantPoint {
  label: string;
  x: number; // 0..1
  y: number; // 0..1
  px: number;
  py: number;
  radius: number;
  color: string;
}

export interface MermaidQuadrantModel {
  kind: 'quadrantChart';
  title?: string;
  width: number;
  height: number;
  plotX: number;
  plotY: number;
  plotW: number;
  plotH: number;
  xLeft?: string;
  xRight?: string;
  yBottom?: string;
  yTop?: string;
  quadrants: [string, string, string, string]; // [Q1 top-right, Q2 top-left, Q3 bottom-left, Q4 bottom-right]
  points: QuadrantPoint[];
}

/* ============================================================================
 * 2. XY Chart (xychart-beta / xychart)
 * ========================================================================== */

export interface XYChartSeries {
  type: 'bar' | 'line';
  label?: string;
  values: number[];
  color: string;
}

export interface MermaidXYChartModel {
  kind: 'xychart';
  title?: string;
  width: number;
  height: number;
  plotX: number;
  plotY: number;
  plotW: number;
  plotH: number;
  xTitle?: string;
  yTitle?: string;
  xLabels: string[];
  yMin: number;
  yMax: number;
  yTicks: number[];
  series: XYChartSeries[];
}

/* ============================================================================
 * 3. Sankey Diagram (sankey-beta / sankey)
 * ========================================================================== */

export interface SankeyNodeLayout {
  id: string;
  label: string;
  value: number;
  x: number;
  y: number;
  width: number;
  height: number;
  column: number;
  color: string;
}

export interface SankeyLinkLayout {
  source: string;
  target: string;
  value: number;
  x0: number;
  x1: number;
  sy0: number;
  sy1: number;
  ty0: number;
  ty1: number;
  color: string;
}

export interface MermaidSankeyModel {
  kind: 'sankey';
  title?: string;
  width: number;
  height: number;
  nodes: SankeyNodeLayout[];
  links: SankeyLinkLayout[];
}

/* ============================================================================
 * 4. Requirement Diagram (requirementDiagram)
 * ========================================================================== */

export interface RequirementCardNode {
  id: string;
  name: string;
  stereotype: string;
  isElement: boolean;
  reqId?: string;
  text?: string;
  risk?: string;
  verifyMethod?: string;
  elementType?: string;
  docRef?: string;
  lines: string[];
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RequirementRelationEdge {
  from: string;
  to: string;
  relation: string;
}

export interface MermaidRequirementModel {
  kind: 'requirement';
  title?: string;
  width: number;
  height: number;
  nodes: RequirementCardNode[];
  edges: RequirementRelationEdge[];
}

/* ============================================================================
 * 5. C4 Architecture Diagrams (C4Context/Container/Component/Dynamic/Deployment)
 * ========================================================================== */

export type C4ElementKind =
  | 'person'
  | 'system'
  | 'container'
  | 'component'
  | 'database'
  | 'queue';

export interface C4BoundaryBox {
  id: string;
  label: string;
  typeLabel?: string;
  depth: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface C4NodeLayout {
  id: string;
  label: string;
  kind: C4ElementKind;
  external: boolean;
  tech?: string;
  descr?: string;
  descrLines: string[];
  boundaryId?: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface C4RelationEdge {
  from: string;
  to: string;
  label: string;
  tech?: string;
  bidirectional?: boolean;
  stepIndex?: number;
}

export interface MermaidC4Model {
  kind: 'c4';
  c4Variant: string;
  title?: string;
  width: number;
  height: number;
  boundaries: C4BoundaryBox[];
  nodes: C4NodeLayout[];
  edges: C4RelationEdge[];
}

/* ============================================================================
 * 6. Block Diagram (block-beta / block)
 * ========================================================================== */

export interface BlockItemLayout {
  id: string;
  label: string;
  shape: 'rect' | 'round' | 'circle' | 'cylinder' | 'diamond' | 'group';
  x: number;
  y: number;
  width: number;
  height: number;
  isGroup?: boolean;
}

export interface BlockEdgeLayout {
  from: string;
  to: string;
  label?: string;
  bidirectional?: boolean;
  dashed?: boolean;
}

export interface MermaidBlockModel {
  kind: 'block';
  title?: string;
  width: number;
  height: number;
  items: BlockItemLayout[];
  edges: BlockEdgeLayout[];
}

/* ============================================================================
 * 7. Kanban Board (kanban)
 * ========================================================================== */

export interface KanbanCardLayout {
  id: string;
  title: string;
  lines: string[];
  assigned?: string;
  ticket?: string;
  priority?: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface KanbanColumnLayout {
  id: string;
  title: string;
  color: string;
  x: number;
  y: number;
  width: number;
  height: number;
  cards: KanbanCardLayout[];
}

export interface MermaidKanbanModel {
  kind: 'kanban';
  title?: string;
  width: number;
  height: number;
  columns: KanbanColumnLayout[];
}

/* ============================================================================
 * 8. Architecture Diagram (architecture-beta / architecture)
 * ========================================================================== */

export interface ArchGroupLayout {
  id: string;
  label: string;
  icon: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ArchNodeLayout {
  id: string;
  label: string;
  icon: string;
  isJunction?: boolean;
  groupId?: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ArchEdgeLayout {
  from: string;
  to: string;
  fromSide: 'L' | 'R' | 'T' | 'B';
  toSide: 'L' | 'R' | 'T' | 'B';
  arrowStart?: boolean;
  arrowEnd?: boolean;
}

export interface MermaidArchitectureModel {
  kind: 'architecture';
  title?: string;
  width: number;
  height: number;
  groups: ArchGroupLayout[];
  nodes: ArchNodeLayout[];
  edges: ArchEdgeLayout[];
}

/* ============================================================================
 * 9. Packet Diagram (packet-beta / packet)
 * ========================================================================== */

export interface PacketCellLayout {
  label: string;
  startBit: number;
  endBit: number;
  row: number;
  colStart: number; // 0..31
  colSpan: number; // 1..32
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  continuedLeft?: boolean;
  continuedRight?: boolean;
}

export interface MermaidPacketModel {
  kind: 'packet';
  title?: string;
  width: number;
  height: number;
  bitsPerRow: number;
  rowCount: number;
  leftX: number;
  topY: number;
  bitWidth: number;
  rowHeight: number;
  cells: PacketCellLayout[];
}

/* ============================================================================
 * 10. Radar Chart (radar-beta / radar)
 * ========================================================================== */

export interface RadarAxisItem {
  id: string;
  label: string;
  angleRad: number;
}

export interface RadarCurveSeries {
  id: string;
  label: string;
  values: number[];
  color: string;
}

export interface MermaidRadarModel {
  kind: 'radar';
  title?: string;
  width: number;
  height: number;
  cx: number;
  cy: number;
  radius: number;
  min: number;
  max: number;
  ticks: number;
  graticule: 'circle' | 'polygon';
  showLegend: boolean;
  axes: RadarAxisItem[];
  curves: RadarCurveSeries[];
}

/* ============================================================================
 * 11. Treemap Diagram (treemap-beta / treemap)
 * ========================================================================== */

export interface TreemapRectItem {
  label: string;
  value: number;
  depth: number;
  isGroup: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
}

export interface MermaidTreemapModel {
  kind: 'treemap';
  title?: string;
  width: number;
  height: number;
  items: TreemapRectItem[];
}

export type MermaidOfficialExtraModel =
  | MermaidQuadrantModel
  | MermaidXYChartModel
  | MermaidSankeyModel
  | MermaidRequirementModel
  | MermaidC4Model
  | MermaidBlockModel
  | MermaidKanbanModel
  | MermaidArchitectureModel
  | MermaidPacketModel
  | MermaidRadarModel
  | MermaidTreemapModel;

/* ============================================================================
 * Shared Helpers
 * ========================================================================== */

function stripTrailingSemicolon(line: string): string {
  return line.replace(/;$/, '').trim();
}

function splitCsvQuoted(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === quote && line[i + 1] === quote) {
        cur += quote;
        i++;
      } else if (ch === quote) {
        quote = null;
      } else {
        cur += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ',') {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function layoutSimpleLayeredBoxes(
  boxes: Array<{ id: string; width: number; height: number }>,
  edges: Array<{ from: string; to: string }>,
  maxRowWidth = 920,
  gapX = 46,
  gapY = 58,
  padX = 34,
  padTop = 44
): { positions: Map<string, { x: number; y: number }>; width: number; height: number } {
  const boxMap = new Map(boxes.map((b) => [b.id, b]));
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const b of boxes) {
    inDegree.set(b.id, 0);
    adj.set(b.id, []);
  }
  for (const e of edges) {
    if (e.from === e.to || !boxMap.has(e.from) || !boxMap.has(e.to)) continue;
    adj.get(e.from)!.push(e.to);
    inDegree.set(e.to, (inDegree.get(e.to) || 0) + 1);
  }

  const layerOf = new Map<string, number>();
  const queue: string[] = [];
  for (const b of boxes) {
    if ((inDegree.get(b.id) || 0) === 0) {
      queue.push(b.id);
      layerOf.set(b.id, 0);
    }
  }
  let head = 0;
  while (head < queue.length) {
    const u = queue[head++];
    const lu = layerOf.get(u) || 0;
    for (const v of adj.get(u) || []) {
      const nextL = Math.max(layerOf.get(v) || 0, lu + 1);
      layerOf.set(v, nextL);
      const deg = (inDegree.get(v) || 1) - 1;
      inDegree.set(v, deg);
      if (deg === 0) queue.push(v);
    }
  }
  for (const b of boxes) {
    if (!layerOf.has(b.id)) layerOf.set(b.id, 0);
  }

  const layerBuckets = new Map<number, Array<{ id: string; width: number; height: number }>>();
  for (const b of boxes) {
    const l = layerOf.get(b.id) || 0;
    if (!layerBuckets.has(l)) layerBuckets.set(l, []);
    layerBuckets.get(l)!.push(b);
  }

  const rows: Array<Array<{ id: string; width: number; height: number }>> = [];
  const sortedLayers = Array.from(layerBuckets.keys()).sort((a, b) => a - b);
  for (const l of sortedLayers) {
    const list = layerBuckets.get(l)!;
    let cur: Array<{ id: string; width: number; height: number }> = [];
    let curW = 0;
    for (const b of list) {
      const addW = cur.length === 0 ? b.width : gapX + b.width;
      if (cur.length > 0 && curW + addW > maxRowWidth) {
        rows.push(cur);
        cur = [b];
        curW = b.width;
      } else {
        cur.push(b);
        curW += addW;
      }
    }
    if (cur.length > 0) rows.push(cur);
  }

  const rowWidths = rows.map((r) => r.reduce((s, b) => s + b.width, 0) + Math.max(0, r.length - 1) * gapX);
  const contentW = Math.max(360, ...rowWidths);
  const positions = new Map<string, { x: number; y: number }>();
  let curY = padTop;

  rows.forEach((row, idx) => {
    const rowW = rowWidths[idx];
    let curX = padX + Math.round((contentW - rowW) / 2);
    const rowH = Math.max(...row.map((b) => b.height));
    for (const b of row) {
      positions.set(b.id, { x: curX, y: curY + Math.round((rowH - b.height) / 2) });
      curX += b.width + gapX;
    }
    curY += rowH + gapY;
  });

  return {
    positions,
    width: Math.ceil(contentW + padX * 2),
    height: Math.ceil(Math.max(180, curY - gapY + 34)),
  };
}

/* ============================================================================
 * Parser 1: Quadrant Chart
 * ========================================================================== */

function parseQuadrantChart(lines: string[], frontmatterTitle?: string): MermaidQuadrantModel | null {
  let title = frontmatterTitle;
  let xLeft: string | undefined;
  let xRight: string | undefined;
  let yBottom: string | undefined;
  let yTop: string | undefined;
  const quadrants: [string, string, string, string] = ['', '', '', ''];
  const rawPoints: Array<{ label: string; x: number; y: number; radius?: number; color?: string }> = [];

  for (let i = 1; i < lines.length; i++) {
    const line = stripTrailingSemicolon(lines[i]);
    if (!line || /^classDef\s+/i.test(line)) continue;

    const titleM = line.match(/^title\s+(.+)$/i);
    if (titleM) {
      title = decodeMermaidLabelText(titleM[1]);
      continue;
    }

    const xAxisM = line.match(/^x-axis\s+(.+)$/i);
    if (xAxisM) {
      const parts = xAxisM[1].split(/\s*-->\s*/);
      xLeft = decodeMermaidLabelText(parts[0]);
      if (parts[1]) xRight = decodeMermaidLabelText(parts[1]);
      continue;
    }

    const yAxisM = line.match(/^y-axis\s+(.+)$/i);
    if (yAxisM) {
      const parts = yAxisM[1].split(/\s*-->\s*/);
      yBottom = decodeMermaidLabelText(parts[0]);
      if (parts[1]) yTop = decodeMermaidLabelText(parts[1]);
      continue;
    }

    const qM = line.match(/^quadrant-([1-4])\s+(.+)$/i);
    if (qM) {
      quadrants[Number(qM[1]) - 1] = decodeMermaidLabelText(qM[2]);
      continue;
    }

    const ptM = line.match(/^(.+?)(?::::[A-Za-z0-9_-]+)?\s*:\s*\[\s*([-+]?\d*\.?\d+)\s*,\s*([-+]?\d*\.?\d+)\s*\](.*)$/);
    if (ptM) {
      const label = decodeMermaidLabelText(ptM[1]);
      const x = Math.max(0, Math.min(1, Number(ptM[2])));
      const y = Math.max(0, Math.min(1, Number(ptM[3])));
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const tail = ptM[4] || '';
      const radM = tail.match(/radius\s*:\s*(\d+(?:\.\d+)?)/i);
      const colM = tail.match(/color\s*:\s*(#[0-9a-fA-F]{3,8}|[a-zA-Z]+)/i);
      rawPoints.push({
        label,
        x,
        y,
        radius: radM ? Math.max(4, Math.min(18, Number(radM[1]))) : undefined,
        color: colM ? colM[1] : undefined,
      });
    }
  }

  if (rawPoints.length === 0 && quadrants.every((q) => !q) && !xLeft && !yBottom) {
    return null;
  }

  const plotX = 76;
  const plotY = title ? 56 : 30;
  const plotW = 460;
  const plotH = 340;
  const points: QuadrantPoint[] = rawPoints.map((pt, idx) => ({
    label: pt.label,
    x: pt.x,
    y: pt.y,
    px: Math.round(plotX + pt.x * plotW),
    py: Math.round(plotY + (1 - pt.y) * plotH),
    radius: pt.radius ?? 6,
    color: pt.color || MERMAID_PALETTE[idx % MERMAID_PALETTE.length],
  }));

  return {
    kind: 'quadrantChart',
    title,
    width: plotX + plotW + 46,
    height: plotY + plotH + 54,
    plotX,
    plotY,
    plotW,
    plotH,
    xLeft,
    xRight,
    yBottom,
    yTop,
    quadrants,
    points,
  };
}

/* ============================================================================
 * Parser 2: XY Chart (xychart-beta / xychart)
 * ========================================================================== */

function parseNumberArray(raw: string): number[] {
  return splitCsvQuoted(raw)
    .map((s) => Number(s.replace(/['"]/g, '').trim()))
    .filter((n) => Number.isFinite(n));
}

function parseXYChart(lines: string[], frontmatterTitle?: string): MermaidXYChartModel | null {
  let title = frontmatterTitle;
  let xTitle: string | undefined;
  let yTitle: string | undefined;
  let xLabels: string[] = [];
  let yMinExplicit: number | undefined;
  let yMaxExplicit: number | undefined;
  const series: XYChartSeries[] = [];

  for (let i = 1; i < lines.length; i++) {
    const line = stripTrailingSemicolon(lines[i]);
    if (!line) continue;

    const titleM = line.match(/^title\s+(.+)$/i);
    if (titleM) {
      title = decodeMermaidLabelText(titleM[1]);
      continue;
    }

    const xAxisM = line.match(/^x-axis\s+(.+)$/i);
    if (xAxisM) {
      const body = xAxisM[1].trim();
      const bracketM = body.match(/^(.*?)\[([^\]]+)\]$/);
      if (bracketM) {
        const prefix = bracketM[1].trim();
        if (prefix) xTitle = decodeMermaidLabelText(prefix);
        xLabels = splitCsvQuoted(bracketM[2]).map(decodeMermaidLabelText);
      } else {
        const rangeM = body.match(/^(.*?)\s*([-+]?\d*\.?\d+)\s*-->\s*([-+]?\d*\.?\d+)$/);
        if (rangeM) {
          if (rangeM[1].trim()) xTitle = decodeMermaidLabelText(rangeM[1]);
          const lo = Number(rangeM[2]);
          const hi = Number(rangeM[3]);
          if (Number.isFinite(lo) && Number.isFinite(hi)) {
            const steps = 6;
            xLabels = Array.from({ length: steps }, (_, k) =>
              String(Math.round((lo + ((hi - lo) * k) / (steps - 1)) * 100) / 100)
            );
          }
        }
      }
      continue;
    }

    const yAxisM = line.match(/^y-axis\s+(.+)$/i);
    if (yAxisM) {
      const body = yAxisM[1].trim();
      const rangeM = body.match(/^(.*?)\s*([-+]?\d*\.?\d+)\s*-->\s*([-+]?\d*\.?\d+)$/);
      if (rangeM) {
        if (rangeM[1].trim()) yTitle = decodeMermaidLabelText(rangeM[1]);
        const lo = Number(rangeM[2]);
        const hi = Number(rangeM[3]);
        if (Number.isFinite(lo) && Number.isFinite(hi) && hi > lo) {
          yMinExplicit = lo;
          yMaxExplicit = hi;
        }
      } else {
        yTitle = decodeMermaidLabelText(body);
      }
      continue;
    }

    const seriesM = line.match(/^(bar|line)\s+(?:("[^"]+"|'[^']+')\s+)?\[([^\]]+)\]$/i);
    if (seriesM) {
      const type = seriesM[1].toLowerCase() as 'bar' | 'line';
      const label = seriesM[2] ? decodeMermaidLabelText(seriesM[2]) : undefined;
      const values = parseNumberArray(seriesM[3]);
      if (values.length > 0) {
        series.push({
          type,
          label,
          values,
          color: MERMAID_PALETTE[series.length % MERMAID_PALETTE.length],
        });
      }
    }
  }

  if (series.length === 0) return null;

  const maxLen = Math.max(xLabels.length, ...series.map((s) => s.values.length));
  if (xLabels.length < maxLen) {
    for (let k = xLabels.length; k < maxLen; k++) {
      xLabels.push(String(k + 1));
    }
  }

  const allVals = series.flatMap((s) => s.values);
  const rawMin = Math.min(...allVals);
  const rawMax = Math.max(...allVals);
  const hasBars = series.some((s) => s.type === 'bar');
  let yMin = yMinExplicit ?? (hasBars && rawMin >= 0 ? 0 : Math.floor(rawMin * 0.9));
  let yMax = yMaxExplicit ?? (rawMax === rawMin ? rawMax + 10 : Math.ceil(rawMax * 1.1));
  if (yMax <= yMin) yMax = yMin + 1;

  const tickCount = 5;
  const yTicks = Array.from({ length: tickCount }, (_, i) => {
    const v = yMin + ((yMax - yMin) * i) / (tickCount - 1);
    return Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 100) / 100;
  });

  const maxTickW = Math.max(...yTicks.map((t) => measureVisualLineWidthPx(String(t), 11)));
  const plotX = Math.max(66, Math.ceil(maxTickW + (yTitle ? 38 : 20)));
  const hasNamedLegend = series.filter((s) => s.label).length > 1;
  const plotY = (title ? 48 : 24) + (hasNamedLegend ? 22 : 0);
  const plotW = Math.max(420, Math.min(760, maxLen * 54));
  const plotH = 260;

  return {
    kind: 'xychart',
    title,
    width: plotX + plotW + 36,
    height: plotY + plotH + (xTitle ? 58 : 42),
    plotX,
    plotY,
    plotW,
    plotH,
    xTitle,
    yTitle,
    xLabels,
    yMin,
    yMax,
    yTicks,
    series,
  };
}

/* ============================================================================
 * Parser 3: Sankey Diagram (sankey-beta / sankey)
 * ========================================================================== */

function parseSankeyDiagram(
  originalSource: string,
  frontmatterTitle?: string
): MermaidSankeyModel | null {
  const rawLines = originalSource.replace(/\r\n/g, '\n').split('\n');
  let started = false;
  const rawLinks: Array<{ source: string; target: string; value: number }> = [];

  for (const raw of rawLines) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('%%')) continue;
    if (!started) {
      if (/^sankey(?:-beta)?$/i.test(trimmed)) started = true;
      continue;
    }
    const cols = splitCsvQuoted(trimmed);
    if (cols.length < 3) continue;
    const source = cols[0];
    const target = cols[1];
    const value = Number(cols[2]);
    if (!source || !target || source === target || !Number.isFinite(value) || value <= 0) {
      continue;
    }
    rawLinks.push({ source, target, value });
  }

  if (rawLinks.length === 0) return null;

  const nodeIds: string[] = [];
  const inSum = new Map<string, number>();
  const outSum = new Map<string, number>();
  const adj = new Map<string, string[]>();
  const inDeg = new Map<string, number>();

  const ensureNode = (id: string) => {
    if (!inSum.has(id)) {
      nodeIds.push(id);
      inSum.set(id, 0);
      outSum.set(id, 0);
      adj.set(id, []);
      inDeg.set(id, 0);
    }
  };

  for (const l of rawLinks) {
    ensureNode(l.source);
    ensureNode(l.target);
    outSum.set(l.source, (outSum.get(l.source) || 0) + l.value);
    inSum.set(l.target, (inSum.get(l.target) || 0) + l.value);
    adj.get(l.source)!.push(l.target);
    inDeg.set(l.target, (inDeg.get(l.target) || 0) + 1);
  }

  // Assign columns via longest-path BFS (guarded against cycles)
  const colOf = new Map<string, number>();
  const queue: string[] = [];
  for (const id of nodeIds) {
    if ((inDeg.get(id) || 0) === 0) {
      colOf.set(id, 0);
      queue.push(id);
    }
  }
  let head = 0;
  while (head < queue.length && head < nodeIds.length * 4) {
    const u = queue[head++];
    const cu = colOf.get(u) || 0;
    for (const v of adj.get(u) || []) {
      const nextC = Math.min(nodeIds.length - 1, Math.max(colOf.get(v) || 0, cu + 1));
      colOf.set(v, nextC);
      const deg = (inDeg.get(v) || 1) - 1;
      inDeg.set(v, deg);
      if (deg === 0) queue.push(v);
    }
  }
  for (const id of nodeIds) {
    if (!colOf.has(id)) colOf.set(id, 0);
  }

  const maxCol = Math.max(1, ...Array.from(colOf.values()));
  // Push pure sinks to the rightmost column for balanced flow
  for (const id of nodeIds) {
    if ((outSum.get(id) || 0) === 0 && (inSum.get(id) || 0) > 0) {
      colOf.set(id, maxCol);
    }
  }

  const columns: string[][] = Array.from({ length: maxCol + 1 }, () => []);
  for (const id of nodeIds) {
    columns[colOf.get(id) || 0].push(id);
  }

  const nodeVal = (id: string) => Math.max(inSum.get(id) || 0, outSum.get(id) || 0);
  const colTotals = columns.map((col) => col.reduce((s, id) => s + nodeVal(id), 0));
  const maxColTotal = Math.max(1, ...colTotals);
  const maxNodesInCol = Math.max(1, ...columns.map((c) => c.length));

  const padTop = frontmatterTitle ? 50 : 28;
  const nodeGap = 16;
  const targetPlotH = Math.max(240, Math.min(480, maxNodesInCol * 46));
  const scale = (targetPlotH - Math.max(0, maxNodesInCol - 1) * nodeGap) / maxColTotal;

  const nodeW = 16;
  const colSpan = Math.max(165, Math.min(240, Math.round(620 / Math.max(1, maxCol))));
  const padLeft = 110;
  const padRight = 130;

  const nodeMap = new Map<string, SankeyNodeLayout>();
  let maxBottom = padTop + 180;

  columns.forEach((col, colIdx) => {
    const x = padLeft + colIdx * colSpan;
    let curY = padTop;
    col.forEach((id) => {
      const val = nodeVal(id);
      const h = Math.max(16, Math.round(val * scale));
      const color = MERMAID_PALETTE[nodeMap.size % MERMAID_PALETTE.length];
      nodeMap.set(id, {
        id,
        label: id,
        value: Math.round(val * 100) / 100,
        x,
        y: curY,
        width: nodeW,
        height: h,
        column: colIdx,
        color,
      });
      curY += h + nodeGap;
    });
    if (curY > maxBottom) maxBottom = curY;
  });

  const outOffset = new Map<string, number>();
  const inOffset = new Map<string, number>();
  const links: SankeyLinkLayout[] = [];

  for (const l of rawLinks) {
    const src = nodeMap.get(l.source);
    const dst = nodeMap.get(l.target);
    if (!src || !dst) continue;
    const srcTotal = Math.max(outSum.get(l.source) || 1, nodeVal(l.source));
    const dstTotal = Math.max(inSum.get(l.target) || 1, nodeVal(l.target));
    const sh = Math.max(2, (l.value / srcTotal) * src.height);
    const th = Math.max(2, (l.value / dstTotal) * dst.height);
    const so = outOffset.get(l.source) || 0;
    const io = inOffset.get(l.target) || 0;
    outOffset.set(l.source, so + sh);
    inOffset.set(l.target, io + th);
    links.push({
      source: l.source,
      target: l.target,
      value: Math.round(l.value * 100) / 100,
      x0: src.x + src.width,
      x1: dst.x,
      sy0: src.y + Math.min(src.height - 1, so),
      sy1: src.y + Math.min(src.height, so + sh),
      ty0: dst.y + Math.min(dst.height - 1, io),
      ty1: dst.y + Math.min(dst.height, io + th),
      color: src.color,
    });
  }

  return {
    kind: 'sankey',
    title: frontmatterTitle,
    width: Math.ceil(padLeft + maxCol * colSpan + nodeW + padRight),
    height: Math.ceil(maxBottom + 18),
    nodes: Array.from(nodeMap.values()),
    links,
  };
}

/* ============================================================================
 * Parser 4: Requirement Diagram (requirementDiagram)
 * ========================================================================== */

function parseRequirementDiagram(
  lines: string[],
  frontmatterTitle?: string
): MermaidRequirementModel | null {
  const nodeMap = new Map<string, Omit<RequirementCardNode, 'x' | 'y' | 'width' | 'height' | 'lines'>>();
  const edges: RequirementRelationEdge[] = [];

  let activeBlock: string | null = null;
  for (let i = 1; i < lines.length; i++) {
    const line = stripTrailingSemicolon(lines[i]);
    if (!line) continue;

    if (activeBlock) {
      if (line === '}') {
        activeBlock = null;
        continue;
      }
      const node = nodeMap.get(activeBlock);
      if (node) {
        const kv = line.match(/^([A-Za-z_]+)\s*:\s*(.+)$/);
        if (kv) {
          const k = kv[1].toLowerCase();
          const v = decodeMermaidLabelText(kv[2]);
          if (k === 'id') node.reqId = v;
          else if (k === 'text') node.text = v;
          else if (k === 'risk') node.risk = v;
          else if (k === 'verifymethod') node.verifyMethod = v;
          else if (k === 'type') node.elementType = v;
          else if (k === 'docref') node.docRef = v;
        }
      }
      continue;
    }

    const blockM = line.match(
      /^(requirement|functionalRequirement|interfaceRequirement|performanceRequirement|physicalRequirement|designConstraint|element)\s+(.+?)\s*\{$/i
    );
    if (blockM) {
      const rawKind = blockM[1];
      const name = decodeMermaidLabelText(blockM[2]);
      const isElement = rawKind.toLowerCase() === 'element';
      const stereotype =
        isElement
          ? 'Element'
          : rawKind.charAt(0).toUpperCase() + rawKind.slice(1);
      nodeMap.set(name, { id: name, name, stereotype, isElement });
      activeBlock = name;
      continue;
    }

    const fwdEdge = line.match(/^(.+?)\s*-\s*([A-Za-z]+)\s*->\s*(.+)$/);
    if (fwdEdge) {
      const from = decodeMermaidLabelText(fwdEdge[1]);
      const relation = fwdEdge[2].toLowerCase();
      const to = decodeMermaidLabelText(fwdEdge[3]);
      if (!nodeMap.has(from)) nodeMap.set(from, { id: from, name: from, stereotype: 'Element', isElement: true });
      if (!nodeMap.has(to)) nodeMap.set(to, { id: to, name: to, stereotype: 'Requirement', isElement: false });
      edges.push({ from, to, relation });
      continue;
    }

    const revEdge = line.match(/^(.+?)\s*<-\s*([A-Za-z]+)\s*-\s*(.+)$/);
    if (revEdge) {
      const to = decodeMermaidLabelText(revEdge[1]);
      const relation = revEdge[2].toLowerCase();
      const from = decodeMermaidLabelText(revEdge[3]);
      if (!nodeMap.has(from)) nodeMap.set(from, { id: from, name: from, stereotype: 'Element', isElement: true });
      if (!nodeMap.has(to)) nodeMap.set(to, { id: to, name: to, stereotype: 'Requirement', isElement: false });
      edges.push({ from, to, relation });
    }
  }

  if (nodeMap.size === 0) return null;

  const sized = Array.from(nodeMap.values()).map((n) => {
    const infoLines: string[] = [];
    if (n.reqId) infoLines.push(`ID: ${n.reqId}`);
    if (n.text) {
      infoLines.push(...splitAndWrapMermaidLines(`Text: ${n.text}`, 210, 11).slice(0, 3));
    }
    if (n.risk) infoLines.push(`Risk: ${n.risk}`);
    if (n.verifyMethod) infoLines.push(`Verify: ${n.verifyMethod}`);
    if (n.elementType) infoLines.push(`Type: ${n.elementType}`);
    if (n.docRef) infoLines.push(`DocRef: ${n.docRef}`);

    const maxW = Math.max(
      measureVisualLineWidthPx(`«${n.stereotype}»`, 10.5),
      measureVisualLineWidthPx(n.name, 13),
      ...infoLines.map((l) => measureVisualLineWidthPx(l, 11))
    );
    const width = Math.max(190, Math.min(265, Math.ceil(maxW + 28)));
    const height = 46 + (infoLines.length > 0 ? infoLines.length * 16 + 14 : 8);
    return { ...n, lines: infoLines, width, height };
  });

  const laid = layoutSimpleLayeredBoxes(
    sized.map((s) => ({ id: s.id, width: s.width, height: s.height })),
    edges,
    940,
    56,
    64,
    36,
    frontmatterTitle ? 56 : 30
  );

  const nodes: RequirementCardNode[] = sized.map((s) => {
    const pos = laid.positions.get(s.id) || { x: 36, y: 36 };
    return { ...s, x: pos.x, y: pos.y };
  });

  return {
    kind: 'requirement',
    title: frontmatterTitle,
    width: laid.width,
    height: laid.height,
    nodes,
    edges,
  };
}

/* ============================================================================
 * Parser 5: C4 Architecture (C4Context/Container/Component/Dynamic/Deployment)
 * ========================================================================== */

function parseCallArgs(raw: string): string[] {
  const args: string[] = [];
  let cur = '';
  let quote: '"' | "'" | null = null;
  let depth = 0;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (quote) {
      if (ch === '\\' && i + 1 < raw.length) {
        cur += raw[++i];
      } else if (ch === quote) {
        quote = null;
      } else {
        cur += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '(') {
      depth++;
      cur += ch;
    } else if (ch === ')') {
      depth--;
      cur += ch;
    } else if (ch === ',' && depth === 0) {
      args.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) args.push(cur.trim());
  // Strip optional named param prefix like `$descr="..."`
  return args.map((a) => decodeMermaidLabelText(a.replace(/^\$[a-zA-Z_]+\s*=\s*/, '')));
}

function parseC4Diagram(
  lines: string[],
  header: string,
  frontmatterTitle?: string
): MermaidC4Model | null {
  const c4Variant = header;
  const isDynamic = /^C4Dynamic$/i.test(header);
  let title = frontmatterTitle;

  const boundaryMeta = new Map<
    string,
    { id: string; label: string; typeLabel?: string; parentId?: string; depth: number; order: number }
  >();
  const boundaryStack: string[] = [];
  const rawNodes: Array<{
    id: string;
    label: string;
    kind: C4ElementKind;
    external: boolean;
    tech?: string;
    descr?: string;
    boundaryId?: string;
  }> = [];
  const nodeIds = new Set<string>();
  const edges: C4RelationEdge[] = [];
  let dynamicStep = 0;
  let orderCounter = 0;

  for (let i = 1; i < lines.length; i++) {
    const line = stripTrailingSemicolon(lines[i]);
    if (!line) continue;

    const titleM = line.match(/^title\s+(.+)$/i);
    if (titleM) {
      title = decodeMermaidLabelText(titleM[1]);
      continue;
    }

    if (line === '}') {
      boundaryStack.pop();
      continue;
    }

    const boundaryM = line.match(
      /^(?:Enterprise_Boundary|System_Boundary|Container_Boundary|Boundary|Deployment_Node(?:_L|_R)?|Node(?:_L|_R)?)\s*\(([^)]+)\)\s*\{?$/i
    );
    if (boundaryM) {
      const args = parseCallArgs(boundaryM[1]);
      const id = args[0] || `b_${orderCounter++}`;
      const label = args[1] || id;
      const typeLabel = args[2];
      const parentId = boundaryStack.length > 0 ? boundaryStack[boundaryStack.length - 1] : undefined;
      boundaryMeta.set(id, {
        id,
        label,
        typeLabel,
        parentId,
        depth: boundaryStack.length,
        order: orderCounter++,
      });
      if (line.endsWith('{')) {
        boundaryStack.push(id);
      }
      continue;
    }

    const elemM = line.match(
      /^(Person|System|Container|Component)(Db|Queue)?(_Ext)?\s*\(([^)]+)\)$/i
    );
    if (elemM) {
      const base = elemM[1].toLowerCase();
      const sub = (elemM[2] || '').toLowerCase();
      const external = Boolean(elemM[3]);
      const args = parseCallArgs(elemM[4]);
      const id = args[0];
      if (!id || nodeIds.has(id)) continue;
      nodeIds.add(id);

      const kind: C4ElementKind =
        sub === 'db'
          ? 'database'
          : sub === 'queue'
            ? 'queue'
            : (base as C4ElementKind);
      const hasTech = base === 'container' || base === 'component';
      const label = args[1] || id;
      const tech = hasTech ? args[2] : undefined;
      const descr = hasTech ? args[3] : args[2];

      rawNodes.push({
        id,
        label,
        kind,
        external,
        tech,
        descr,
        boundaryId: boundaryStack.length > 0 ? boundaryStack[boundaryStack.length - 1] : undefined,
      });
      continue;
    }

    const relM = line.match(/^(BiRel|Rel(?:_[DULR]|_Back|_Down|_Up|_Left|_Right|_Neighbor)?|RelIndex)\s*\(([^)]+)\)$/i);
    if (relM) {
      const fnName = relM[1].toLowerCase();
      const args = parseCallArgs(relM[2]);
      const offset = fnName === 'relindex' ? 1 : 0;
      const from = args[offset];
      const to = args[offset + 1];
      const label = args[offset + 2] || '';
      const tech = args[offset + 3];
      if (!from || !to) continue;
      const reversed = fnName === 'rel_back';
      dynamicStep += 1;
      edges.push({
        from: reversed ? to : from,
        to: reversed ? from : to,
        label,
        tech,
        bidirectional: fnName === 'birel',
        stepIndex: isDynamic || fnName === 'relindex' ? dynamicStep : undefined,
      });
    }
  }

  if (rawNodes.length === 0) return null;

  const sizedNodes = rawNodes.map((n) => {
    const descrLines = n.descr ? splitAndWrapMermaidLines(n.descr, 180, 10.5).slice(0, 3) : [];
    const maxW = Math.max(
      measureVisualLineWidthPx(n.label, 12.5),
      n.tech ? measureVisualLineWidthPx(`[${n.tech}]`, 10.5) : 0,
      ...descrLines.map((l) => measureVisualLineWidthPx(l, 10.5))
    );
    const width = Math.max(168, Math.min(224, Math.ceil(maxW + 28)));
    const height =
      52 +
      (n.kind === 'person' ? 14 : 0) +
      (n.tech ? 15 : 0) +
      descrLines.length * 14;
    return { ...n, descrLines, width, height };
  });

  // Group layout: place external / top-level nodes on top row, then each root boundary group cleanly
  const topNodes = sizedNodes.filter((n) => !n.boundaryId);
  const byBoundary = new Map<string, typeof sizedNodes>();
  for (const n of sizedNodes) {
    if (!n.boundaryId) continue;
    if (!byBoundary.has(n.boundaryId)) byBoundary.set(n.boundaryId, []);
    byBoundary.get(n.boundaryId)!.push(n);
  }

  const placedNodes = new Map<string, C4NodeLayout>();
  const boundaries: C4BoundaryBox[] = [];
  const padX = 36;
  let curY = title ? 56 : 28;
  let maxRight = 460;

  // Helper: lay out a flat list of nodes into centered rows starting at (startX, startY)
  const placeNodeGrid = (
    list: typeof sizedNodes,
    startX: number,
    startY: number,
    maxW: number,
    gapX = 36,
    gapY = 44
  ): { width: number; height: number } => {
    if (list.length === 0) return { width: 0, height: 0 };
    const rows: Array<typeof sizedNodes> = [];
    let cur: typeof sizedNodes = [];
    let curW = 0;
    for (const item of list) {
      const add = cur.length === 0 ? item.width : gapX + item.width;
      if (cur.length > 0 && curW + add > maxW) {
        rows.push(cur);
        cur = [item];
        curW = item.width;
      } else {
        cur.push(item);
        curW += add;
      }
    }
    if (cur.length > 0) rows.push(cur);

    const rowWs = rows.map((r) => r.reduce((s, it) => s + it.width, 0) + Math.max(0, r.length - 1) * gapX);
    const totalW = Math.max(...rowWs);
    let y = startY;
    rows.forEach((row, idx) => {
      let x = startX + Math.round((totalW - rowWs[idx]) / 2);
      const rowH = Math.max(...row.map((it) => it.height));
      for (const it of row) {
        placedNodes.set(it.id, { ...it, x, y: y + Math.round((rowH - it.height) / 2) });
        x += it.width + gapX;
      }
      y += rowH + gapY;
    });
    return { width: totalW, height: y - gapY - startY };
  };

  if (topNodes.length > 0) {
    const res = placeNodeGrid(topNodes, padX, curY, 880, 40, 48);
    maxRight = Math.max(maxRight, padX + res.width + padX);
    curY += res.height + 54;
  }

  // Place each boundary that has nodes (ordered by declaration)
  const orderedBoundaries = Array.from(boundaryMeta.values()).sort((a, b) => a.order - b.order);
  const nonEmptyBoundaries = orderedBoundaries.filter((b) => (byBoundary.get(b.id)?.length || 0) > 0);

  for (const b of nonEmptyBoundaries) {
    const members = byBoundary.get(b.id) || [];
    const innerPadX = 24;
    const innerPadTop = 40;
    const innerPadBottom = 22;
    const res = placeNodeGrid(members, padX + innerPadX, curY + innerPadTop, 820, 34, 40);
    const bw = Math.max(res.width + innerPadX * 2, measureVisualLineWidthPx(b.label, 12) + 64);
    const bh = res.height + innerPadTop + innerPadBottom;
    boundaries.push({
      id: b.id,
      label: b.label,
      typeLabel: b.typeLabel,
      depth: b.depth,
      x: padX,
      y: curY,
      width: bw,
      height: bh,
    });
    maxRight = Math.max(maxRight, padX + bw + padX);
    curY += bh + 38;
  }

  return {
    kind: 'c4',
    c4Variant,
    title,
    width: Math.ceil(maxRight),
    height: Math.ceil(Math.max(200, curY)),
    boundaries,
    nodes: Array.from(placedNodes.values()),
    edges,
  };
}

/* ============================================================================
 * Parser 6: Block Diagram (block-beta / block)
 * ========================================================================== */

interface RawBlockEntry {
  kind: 'node' | 'space' | 'group';
  id: string;
  label: string;
  shape: BlockItemLayout['shape'];
  span: number;
  children?: RawBlockEntry[];
  childCols?: number;
}

function parseBlockNodeToken(raw: string): Omit<RawBlockEntry, 'children' | 'childCols'> | null {
  let token = raw.trim();
  if (!token) return null;
  let span = 1;
  const spanM = token.match(/:(\d+)$/);
  if (spanM) {
    span = Math.max(1, Number(spanM[1]));
    token = token.slice(0, spanM.index).trim();
  }
  if (/^space$/i.test(token)) {
    return { kind: 'space', id: '', label: '', shape: 'rect', span };
  }

  const patterns: Array<[RegExp, BlockItemLayout['shape']]> = [
    [/^([A-Za-z0-9_.-]+)\[\((.+)\)\]$/, 'cylinder'],
    [/^([A-Za-z0-9_.-]+)\(\((.+)\)\)$/, 'circle'],
    [/^([A-Za-z0-9_.-]+)\{(.+)\}$/, 'diamond'],
    [/^([A-Za-z0-9_.-]+)\((.+)\)$/, 'round'],
    [/^([A-Za-z0-9_.-]+)\[(.+)\]$/, 'rect'],
  ];
  for (const [re, shape] of patterns) {
    const m = token.match(re);
    if (m) {
      return {
        kind: 'node',
        id: m[1],
        label: decodeMermaidLabelText(m[2]),
        shape,
        span,
      };
    }
  }
  if (/^[A-Za-z0-9_.-]+$/.test(token)) {
    return { kind: 'node', id: token, label: token, shape: 'rect', span };
  }
  return null;
}

function splitBlockRowTokens(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quote: '"' | "'" | null = null;
  let depth = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      cur += ch;
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (ch === '[' || ch === '(' || ch === '{') {
      depth++;
      cur += ch;
    } else if (ch === ']' || ch === ')' || ch === '}') {
      depth = Math.max(0, depth - 1);
      cur += ch;
    } else if (/\s/.test(ch) && depth === 0) {
      if (cur.trim()) out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function parseBlockDiagram(lines: string[], frontmatterTitle?: string): MermaidBlockModel | null {
  let rootCols = 0;
  const rootEntries: RawBlockEntry[] = [];
  const groupStack: RawBlockEntry[] = [];
  const edges: BlockEdgeLayout[] = [];
  let autoId = 0;

  const currentList = () =>
    groupStack.length > 0 ? groupStack[groupStack.length - 1].children! : rootEntries;

  for (let i = 1; i < lines.length; i++) {
    const line = stripTrailingSemicolon(lines[i]);
    if (!line || /^(?:style|classDef|class)\s+/i.test(line)) continue;

    const colM = line.match(/^columns\s+(\d+)$/i);
    if (colM) {
      const c = Math.max(1, Number(colM[1]));
      if (groupStack.length > 0) groupStack[groupStack.length - 1].childCols = c;
      else rootCols = c;
      continue;
    }

    if (/^end$/i.test(line)) {
      groupStack.pop();
      continue;
    }

    const blkM = line.match(/^block(?::([A-Za-z0-9_.-]+))?(?::(\d+))?(?:\s*\["?([^"\]]+)"?\])?$/i);
    if (blkM) {
      const id = blkM[1] || `group_${++autoId}`;
      const span = blkM[2] ? Math.max(1, Number(blkM[2])) : 1;
      const label = blkM[3] ? decodeMermaidLabelText(blkM[3]) : id;
      const entry: RawBlockEntry = {
        kind: 'group',
        id,
        label,
        shape: 'group',
        span,
        children: [],
      };
      currentList().push(entry);
      groupStack.push(entry);
      continue;
    }

    // Check edge line (e.g., A --> B, A -- "msg" --> B, A <--> B)
    const edgeM = line.match(/^([A-Za-z0-9_.-]+)\s*(-->|---|<-->|-\.->|--\s+"?([^"]+)"?\s+-->)\s*([A-Za-z0-9_.-]+)$/);
    if (edgeM) {
      const op = edgeM[2];
      edges.push({
        from: edgeM[1],
        to: edgeM[4],
        label: edgeM[3] ? decodeMermaidLabelText(edgeM[3]) : undefined,
        bidirectional: op === '<-->',
        dashed: op === '-.->',
      });
      continue;
    }

    const tokens = splitBlockRowTokens(line);
    for (const tok of tokens) {
      const parsed = parseBlockNodeToken(tok);
      if (parsed) currentList().push(parsed);
    }
  }

  if (rootEntries.length === 0) return null;

  const cols = rootCols || Math.min(4, Math.max(1, rootEntries.length));
  const cellW = 148;
  const cellH = 52;
  const gapX = 16;
  const gapY = 18;
  const padX = 28;
  const padTop = frontmatterTitle ? 50 : 26;

  const items: BlockItemLayout[] = [];
  let colCursor = 0;
  let rowCursor = 0;

  const rowHeights = new Map<number, number>();
  const placements: Array<{ entry: RawBlockEntry; col: number; row: number; span: number; h: number }> = [];

  for (const entry of rootEntries) {
    const span = Math.min(cols, entry.span);
    if (colCursor + span > cols) {
      rowCursor++;
      colCursor = 0;
    }
    let h = cellH;
    if (entry.kind === 'group' && entry.children && entry.children.length > 0) {
      const subCols = entry.childCols || Math.min(2, entry.children.length);
      const subRows = Math.ceil(entry.children.length / Math.max(1, subCols));
      h = 34 + subRows * 42 + Math.max(0, subRows - 1) * 10 + 14;
    }
    placements.push({ entry, col: colCursor, row: rowCursor, span, h });
    rowHeights.set(rowCursor, Math.max(rowHeights.get(rowCursor) || cellH, h));
    colCursor += span;
  }

  const rowY = new Map<number, number>();
  let curY = padTop;
  const totalRows = rowCursor + 1;
  for (let r = 0; r < totalRows; r++) {
    rowY.set(r, curY);
    curY += (rowHeights.get(r) || cellH) + gapY;
  }

  for (const p of placements) {
    if (p.entry.kind === 'space') continue;
    const x = padX + p.col * (cellW + gapX);
    const y = rowY.get(p.row) || padTop;
    const w = p.span * cellW + (p.span - 1) * gapX;
    const h = rowHeights.get(p.row) || p.h;

    items.push({
      id: p.entry.id,
      label: p.entry.label,
      shape: p.entry.shape,
      x,
      y,
      width: w,
      height: h,
      isGroup: p.entry.kind === 'group',
    });

    if (p.entry.kind === 'group' && p.entry.children && p.entry.children.length > 0) {
      const subCols = p.entry.childCols || Math.min(2, p.entry.children.length);
      const innerPad = 12;
      const subGap = 10;
      const subW = Math.max(60, Math.floor((w - innerPad * 2 - (subCols - 1) * subGap) / subCols));
      p.entry.children.forEach((child, idx) => {
        if (child.kind === 'space') return;
        const sc = idx % subCols;
        const sr = Math.floor(idx / subCols);
        items.push({
          id: child.id,
          label: child.label,
          shape: child.shape,
          x: x + innerPad + sc * (subW + subGap),
          y: y + 32 + sr * (42 + subGap),
          width: subW,
          height: 42,
        });
      });
    }
  }

  return {
    kind: 'block',
    title: frontmatterTitle,
    width: Math.ceil(padX * 2 + cols * cellW + Math.max(0, cols - 1) * gapX),
    height: Math.ceil(Math.max(140, curY - gapY + 26)),
    items,
    edges,
  };
}

/* ============================================================================
 * Parser 7: Kanban Board (kanban)
 * ========================================================================== */

function parseKanbanMeta(metaStr: string): { assigned?: string; ticket?: string; priority?: string } {
  const out: { assigned?: string; ticket?: string; priority?: string } = {};
  const assignM = metaStr.match(/assigned\s*:\s*(?:'([^']+)'|"([^"]+)"|([^,}]+))/i);
  if (assignM) out.assigned = (assignM[1] || assignM[2] || assignM[3] || '').trim();
  const ticketM = metaStr.match(/ticket\s*:\s*(?:'([^']+)'|"([^"]+)"|([^,}]+))/i);
  if (ticketM) out.ticket = (ticketM[1] || ticketM[2] || ticketM[3] || '').trim();
  const prioM = metaStr.match(/priority\s*:\s*(?:'([^']+)'|"([^"]+)"|([^,}]+))/i);
  if (prioM) out.priority = (prioM[1] || prioM[2] || prioM[3] || '').trim();
  return out;
}

function parseKanbanDiagram(
  originalSource: string,
  frontmatterTitle?: string
): MermaidKanbanModel | null {
  const rawLines = originalSource.replace(/\r\n/g, '\n').split('\n');
  let started = false;
  let baseIndent: number | null = null;
  const rawCols: Array<{
    id: string;
    title: string;
    cards: Array<{ id: string; title: string; assigned?: string; ticket?: string; priority?: string }>;
  }> = [];

  for (const raw of rawLines) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('%%') || trimmed === '---') continue;
    if (!started) {
      if (/^kanban$/i.test(trimmed)) started = true;
      continue;
    }

    const indent = raw.replace(/\t/g, '  ').search(/\S/);
    if (baseIndent === null) baseIndent = indent;

    const metaM = trimmed.match(/@\{([^}]*)\}\s*$/);
    const meta = metaM ? parseKanbanMeta(metaM[1]) : {};
    const mainPart = metaM ? trimmed.slice(0, metaM.index).trim() : trimmed;

    const nodeM = mainPart.match(/^([A-Za-z0-9_.-]+)\s*(?:\[(.+)\]|"(.+)")?$/);
    const id = nodeM ? nodeM[1] : `k_${rawCols.length}`;
    const label = nodeM && (nodeM[2] || nodeM[3]) ? decodeMermaidLabelText(nodeM[2] || nodeM[3]) : decodeMermaidLabelText(mainPart);

    if (indent <= baseIndent) {
      rawCols.push({ id, title: label, cards: [] });
    } else if (rawCols.length > 0) {
      rawCols[rawCols.length - 1].cards.push({ id, title: label, ...meta });
    }
  }

  if (rawCols.length === 0) return null;

  const colW = 216;
  const colGap = 16;
  const padX = 24;
  const padTop = frontmatterTitle ? 50 : 24;
  const cardPadX = 10;
  const cardW = colW - cardPadX * 2;
  const cardGap = 10;

  let maxColH = 120;
  const columns: KanbanColumnLayout[] = rawCols.map((col, colIdx) => {
    const colX = padX + colIdx * (colW + colGap);
    let curY = padTop + 42;
    const cards: KanbanCardLayout[] = col.cards.map((card) => {
      const lines = splitAndWrapMermaidLines(card.title, cardW - 22, 12).slice(0, 3);
      const hasFooter = Boolean(card.assigned || card.ticket || card.priority);
      const h = 18 + lines.length * 16 + (hasFooter ? 22 : 4);
      const positioned: KanbanCardLayout = {
        ...card,
        lines,
        x: colX + cardPadX,
        y: curY,
        width: cardW,
        height: h,
      };
      curY += h + cardGap;
      return positioned;
    });
    const colH = Math.max(100, curY - padTop + 8);
    if (colH > maxColH) maxColH = colH;
    return {
      id: col.id,
      title: col.title,
      color: MERMAID_PALETTE[colIdx % MERMAID_PALETTE.length],
      x: colX,
      y: padTop,
      width: colW,
      height: colH,
      cards,
    };
  });

  // Equalize column heights for neat board alignment
  for (const col of columns) col.height = maxColH;

  return {
    kind: 'kanban',
    title: frontmatterTitle,
    width: Math.ceil(padX * 2 + columns.length * colW + Math.max(0, columns.length - 1) * colGap),
    height: Math.ceil(padTop + maxColH + 24),
    columns,
  };
}

/* ============================================================================
 * Parser 8: Architecture Diagram (architecture-beta / architecture)
 * ========================================================================== */

function parseArchitectureDiagram(
  lines: string[],
  frontmatterTitle?: string
): MermaidArchitectureModel | null {
  const groupsMeta = new Map<string, { id: string; label: string; icon: string; parentId?: string }>();
  const nodesMeta = new Map<
    string,
    { id: string; label: string; icon: string; isJunction?: boolean; groupId?: string }
  >();
  const edges: ArchEdgeLayout[] = [];

  for (let i = 1; i < lines.length; i++) {
    const line = stripTrailingSemicolon(lines[i]);
    if (!line) continue;

    const grpM = line.match(
      /^group\s+([A-Za-z0-9_-]+)(?:\(([^)]*)\))?\s*\[([^\]]+)\](?:\s+in\s+([A-Za-z0-9_-]+))?$/i
    );
    if (grpM) {
      groupsMeta.set(grpM[1], {
        id: grpM[1],
        icon: (grpM[2] || 'cloud').trim().toLowerCase(),
        label: decodeMermaidLabelText(grpM[3]),
        parentId: grpM[4],
      });
      continue;
    }

    const svcM = line.match(
      /^service\s+([A-Za-z0-9_-]+)(?:\(([^)]*)\))?\s*\[([^\]]+)\](?:\s+in\s+([A-Za-z0-9_-]+))?$/i
    );
    if (svcM) {
      nodesMeta.set(svcM[1], {
        id: svcM[1],
        icon: (svcM[2] || 'server').trim().toLowerCase(),
        label: decodeMermaidLabelText(svcM[3]),
        groupId: svcM[4],
      });
      continue;
    }

    const juncM = line.match(/^junction\s+([A-Za-z0-9_-]+)(?:\s+in\s+([A-Za-z0-9_-]+))?$/i);
    if (juncM) {
      nodesMeta.set(juncM[1], {
        id: juncM[1],
        icon: 'junction',
        label: '',
        isJunction: true,
        groupId: juncM[2],
      });
      continue;
    }

    const edgeM = line.match(
      /^([A-Za-z0-9_-]+)(?:\{group\})?:([LRTB])\s*(<)?--(>)?\s*([LRTB]):([A-Za-z0-9_-]+)(?:\{group\})?$/i
    );
    if (edgeM) {
      edges.push({
        from: edgeM[1],
        fromSide: edgeM[2].toUpperCase() as 'L' | 'R' | 'T' | 'B',
        arrowStart: Boolean(edgeM[3]),
        arrowEnd: Boolean(edgeM[4]),
        toSide: edgeM[5].toUpperCase() as 'L' | 'R' | 'T' | 'B',
        to: edgeM[6],
      });
    }
  }

  if (nodesMeta.size === 0) return null;

  // Grid placement guided by directional port hints (R -> +1,0; L -> -1,0; B -> 0,+1; T -> 0,-1)
  const gridPos = new Map<string, { gx: number; gy: number }>();
  const occupied = new Set<string>();
  const claim = (id: string, gx: number, gy: number) => {
    let x = gx;
    let y = gy;
    let guard = 0;
    while (occupied.has(`${x},${y}`) && guard < 40) {
      x += 1;
      guard++;
    }
    gridPos.set(id, { gx: x, gy: y });
    occupied.add(`${x},${y}`);
  };

  const sideDelta: Record<'L' | 'R' | 'T' | 'B', [number, number]> = {
    R: [1, 0],
    L: [-1, 0],
    B: [0, 1],
    T: [0, -1],
  };

  const allIds = Array.from(nodesMeta.keys());
  claim(allIds[0], 0, 0);

  let changed = true;
  let pass = 0;
  while (changed && pass < allIds.length * 2) {
    changed = false;
    pass++;
    for (const e of edges) {
      if (gridPos.has(e.from) && !gridPos.has(e.to) && nodesMeta.has(e.to)) {
        const p = gridPos.get(e.from)!;
        const [dx, dy] = sideDelta[e.fromSide];
        claim(e.to, p.gx + dx, p.gy + dy);
        changed = true;
      } else if (gridPos.has(e.to) && !gridPos.has(e.from) && nodesMeta.has(e.from)) {
        const p = gridPos.get(e.to)!;
        const [dx, dy] = sideDelta[e.toSide];
        claim(e.from, p.gx + dx, p.gy + dy);
        changed = true;
      }
    }
  }
  for (const id of allIds) {
    if (!gridPos.has(id)) {
      claim(id, gridPos.size % 4, Math.floor(gridPos.size / 4) + 1);
    }
  }

  let minGx = Infinity;
  let minGy = Infinity;
  let maxGx = -Infinity;
  let maxGy = -Infinity;
  for (const p of gridPos.values()) {
    if (p.gx < minGx) minGx = p.gx;
    if (p.gy < minGy) minGy = p.gy;
    if (p.gx > maxGx) maxGx = p.gx;
    if (p.gy > maxGy) maxGy = p.gy;
  }

  const cellW = 186;
  const cellH = 122;
  const padX = 56;
  const padTop = frontmatterTitle ? 66 : 48;

  const nodes: ArchNodeLayout[] = allIds.map((id) => {
    const meta = nodesMeta.get(id)!;
    const g = gridPos.get(id)!;
    const cx = padX + (g.gx - minGx) * cellW + cellW / 2;
    const cy = padTop + (g.gy - minGy) * cellH + cellH / 2;
    const w = meta.isJunction ? 16 : Math.max(120, Math.min(156, Math.ceil(measureVisualLineWidthPx(meta.label, 12) + 34)));
    const h = meta.isJunction ? 16 : 64;
    return {
      ...meta,
      x: Math.round(cx - w / 2),
      y: Math.round(cy - h / 2),
      width: w,
      height: h,
    };
  });

  const groups: ArchGroupLayout[] = [];
  for (const gm of groupsMeta.values()) {
    const members = nodes.filter((n) => n.groupId === gm.id);
    if (members.length === 0) continue;
    const minX = Math.min(...members.map((m) => m.x)) - 22;
    const minY = Math.min(...members.map((m) => m.y)) - 34;
    const maxX = Math.max(...members.map((m) => m.x + m.width)) + 22;
    const maxY = Math.max(...members.map((m) => m.y + m.height)) + 20;
    groups.push({
      id: gm.id,
      label: gm.label,
      icon: gm.icon,
      x: minX,
      y: minY,
      width: maxX - minX,
      height: maxY - minY,
    });
  }

  return {
    kind: 'architecture',
    title: frontmatterTitle,
    width: Math.ceil(padX * 2 + (maxGx - minGx + 1) * cellW),
    height: Math.ceil(padTop + (maxGy - minGy + 1) * cellH + 36),
    groups,
    nodes,
    edges,
  };
}

/* ============================================================================
 * Parser 9: Packet Diagram (packet-beta / packet)
 * ========================================================================== */

function parsePacketDiagram(lines: string[], frontmatterTitle?: string): MermaidPacketModel | null {
  let title = frontmatterTitle;
  const rawFields: Array<{ start: number; end: number; label: string }> = [];
  let cursorBit = 0;

  for (let i = 1; i < lines.length; i++) {
    const line = stripTrailingSemicolon(lines[i]);
    if (!line) continue;

    const titleM = line.match(/^title\s+(.+)$/i);
    if (titleM) {
      title = decodeMermaidLabelText(titleM[1]);
      continue;
    }

    const relM = line.match(/^\+(\d+)\s*:\s*(.+)$/);
    if (relM) {
      const span = Math.max(1, Number(relM[1]));
      const label = decodeMermaidLabelText(relM[2]);
      rawFields.push({ start: cursorBit, end: cursorBit + span - 1, label });
      cursorBit += span;
      continue;
    }

    const rangeM = line.match(/^(\d+)\s*-\s*(\d+)\s*:\s*(.+)$/);
    if (rangeM) {
      const start = Number(rangeM[1]);
      const end = Math.max(start, Number(rangeM[2]));
      rawFields.push({ start, end, label: decodeMermaidLabelText(rangeM[3]) });
      cursorBit = end + 1;
      continue;
    }

    const singleM = line.match(/^(\d+)\s*:\s*(.+)$/);
    if (singleM) {
      const bit = Number(singleM[1]);
      rawFields.push({ start: bit, end: bit, label: decodeMermaidLabelText(singleM[2]) });
      cursorBit = bit + 1;
    }
  }

  if (rawFields.length === 0) return null;

  const bitsPerRow = 32;
  const leftX = 46;
  const topY = title ? 68 : 42;
  const bitWidth = 21;
  const rowHeight = 36;
  const cells: PacketCellLayout[] = [];
  let maxRow = 0;

  rawFields.forEach((field, idx) => {
    const color = MERMAID_PALETTE[idx % MERMAID_PALETTE.length];
    let pos = field.start;
    while (pos <= field.end) {
      const row = Math.floor(pos / bitsPerRow);
      const colStart = pos % bitsPerRow;
      const rowEndBit = (row + 1) * bitsPerRow - 1;
      const segEnd = Math.min(field.end, rowEndBit);
      const colSpan = segEnd - pos + 1;
      if (row > maxRow) maxRow = row;
      cells.push({
        label: field.label,
        startBit: pos,
        endBit: segEnd,
        row,
        colStart,
        colSpan,
        x: leftX + colStart * bitWidth,
        y: topY + row * rowHeight,
        width: colSpan * bitWidth,
        height: rowHeight,
        color,
        continuedLeft: pos > field.start,
        continuedRight: segEnd < field.end,
      });
      pos = segEnd + 1;
    }
  });

  const rowCount = maxRow + 1;
  return {
    kind: 'packet',
    title,
    width: leftX + bitsPerRow * bitWidth + 24,
    height: topY + rowCount * rowHeight + 24,
    bitsPerRow,
    rowCount,
    leftX,
    topY,
    bitWidth,
    rowHeight,
    cells,
  };
}

/* ============================================================================
 * Parser 10: Radar Chart (radar-beta / radar)
 * ========================================================================== */

function parseRadarChart(lines: string[], frontmatterTitle?: string): MermaidRadarModel | null {
  let title = frontmatterTitle;
  let minVal: number | undefined;
  let maxVal: number | undefined;
  let ticks = 5;
  let graticule: 'circle' | 'polygon' = 'polygon';
  let showLegend = true;
  const axisList: Array<{ id: string; label: string }> = [];
  const rawCurves: Array<{ id: string; label: string; rawBody: string }> = [];

  for (let i = 1; i < lines.length; i++) {
    const line = stripTrailingSemicolon(lines[i]);
    if (!line) continue;

    const titleM = line.match(/^title\s+(.+)$/i);
    if (titleM) {
      title = decodeMermaidLabelText(titleM[1]);
      continue;
    }

    const axisM = line.match(/^axis\s+(.+)$/i);
    if (axisM) {
      for (const item of splitCsvQuoted(axisM[1])) {
        const m = item.match(/^([A-Za-z0-9_-]+)(?:\["?([^"\]]+)"?\])?$/);
        if (m) {
          axisList.push({ id: m[1], label: decodeMermaidLabelText(m[2] || m[1]) });
        }
      }
      continue;
    }

    const curveM = line.match(/^curve\s+([A-Za-z0-9_-]+)(?:\["?([^"\]]+)"?\])?\s*\{([^}]+)\}$/i);
    if (curveM) {
      rawCurves.push({
        id: curveM[1],
        label: decodeMermaidLabelText(curveM[2] || curveM[1]),
        rawBody: curveM[3],
      });
      continue;
    }

    const maxM = line.match(/^max\s+([-+]?\d*\.?\d+)$/i);
    if (maxM) { maxVal = Number(maxM[1]); continue; }
    const minM = line.match(/^min\s+([-+]?\d*\.?\d+)$/i);
    if (minM) { minVal = Number(minM[1]); continue; }
    const tickM = line.match(/^ticks\s+(\d+)$/i);
    if (tickM) { ticks = Math.max(2, Math.min(10, Number(tickM[1]))); continue; }
    const gratM = line.match(/^graticule\s+(circle|polygon)$/i);
    if (gratM) { graticule = gratM[1].toLowerCase() as 'circle' | 'polygon'; continue; }
    const legM = line.match(/^showLegend\s+(true|false)$/i);
    if (legM) { showLegend = legM[1].toLowerCase() === 'true'; }
  }

  if (axisList.length < 3 || rawCurves.length === 0) return null;

  const curves: RadarCurveSeries[] = rawCurves.map((c, idx) => {
    const parts = splitCsvQuoted(c.rawBody);
    const values = axisList.map((ax, axIdx) => {
      const named = parts.find((p) => p.startsWith(`${ax.id}:`) || p.startsWith(`${ax.id} :`));
      if (named) {
        const num = Number(named.split(':')[1]?.trim());
        return Number.isFinite(num) ? num : 0;
      }
      const posNum = Number(parts[axIdx]?.trim());
      return Number.isFinite(posNum) ? posNum : 0;
    });
    return {
      id: c.id,
      label: c.label,
      values,
      color: MERMAID_PALETTE[idx % MERMAID_PALETTE.length],
    };
  });

  const allVals = curves.flatMap((c) => c.values);
  const min = minVal ?? Math.min(0, ...allVals);
  let max = maxVal ?? Math.max(...allVals);
  if (max <= min) max = min + 10;

  const axes: RadarAxisItem[] = axisList.map((a, idx) => ({
    ...a,
    angleRad: -Math.PI / 2 + (idx * Math.PI * 2) / axisList.length,
  }));

  const cx = 250;
  const cy = (title ? 52 : 24) + 172;
  const radius = 128;

  return {
    kind: 'radar',
    title,
    width: 500,
    height: cy + radius + (showLegend ? 68 : 42),
    cx,
    cy,
    radius,
    min,
    max,
    ticks,
    graticule,
    showLegend,
    axes,
    curves,
  };
}

/* ============================================================================
 * Parser 11: Treemap Diagram (treemap-beta / treemap)
 * ========================================================================== */

interface RawTreeNode {
  label: string;
  value?: number;
  children: RawTreeNode[];
  total: number;
}

function parseTreemapDiagram(
  originalSource: string,
  frontmatterTitle?: string
): MermaidTreemapModel | null {
  const rawLines = originalSource.replace(/\r\n/g, '\n').split('\n');
  let started = false;
  const roots: RawTreeNode[] = [];
  const stack: Array<{ indent: number; node: RawTreeNode }> = [];

  for (const raw of rawLines) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('%%') || trimmed === '---' || /^classDef\s+/i.test(trimmed)) continue;
    if (!started) {
      if (/^treemap(?:-beta)?$/i.test(trimmed)) started = true;
      continue;
    }

    const indent = raw.replace(/\t/g, '  ').search(/\S/);
    const clean = trimmed.replace(/:::[A-Za-z0-9_-]+$/, '').trim();
    const leafM = clean.match(/^(.+?)\s*:\s*([-+]?\d*\.?\d+)$/);
    const node: RawTreeNode = leafM
      ? {
          label: decodeMermaidLabelText(leafM[1]),
          value: Math.max(0.01, Number(leafM[2])),
          children: [],
          total: 0,
        }
      : {
          label: decodeMermaidLabelText(clean),
          children: [],
          total: 0,
        };

    while (stack.length > 0 && stack[stack.length - 1].indent >= indent) {
      stack.pop();
    }
    if (stack.length === 0) roots.push(node);
    else stack[stack.length - 1].node.children.push(node);
    stack.push({ indent, node });
  }

  if (roots.length === 0) return null;

  const computeTotals = (n: RawTreeNode): number => {
    if (n.children.length === 0) {
      n.total = n.value ?? 1;
    } else {
      n.total = n.children.reduce((s, c) => s + computeTotals(c), 0);
    }
    return n.total;
  };
  roots.forEach(computeTotals);

  const items: TreemapRectItem[] = [];
  const canvasW = 680;
  const padX = 24;
  const padTop = frontmatterTitle ? 50 : 22;
  const canvasH = 380;

  // Balanced binary-partition treemap layout (clean aspect ratios, deterministic)
  const layoutSlice = (
    nodes: RawTreeNode[],
    x: number,
    y: number,
    w: number,
    h: number,
    depth: number,
    colorSeed: number
  ) => {
    if (nodes.length === 0 || w <= 2 || h <= 2) return;
    if (nodes.length === 1) {
      const n = nodes[0];
      const color = MERMAID_PALETTE[colorSeed % MERMAID_PALETTE.length];
      const isGroup = n.children.length > 0;
      items.push({
        label: n.label,
        value: Math.round(n.total * 100) / 100,
        depth,
        isGroup,
        x: Math.round(x),
        y: Math.round(y),
        width: Math.max(2, Math.round(w)),
        height: Math.max(2, Math.round(h)),
        color,
      });
      if (isGroup) {
        const headerH = Math.min(24, Math.max(16, Math.round(h * 0.16)));
        const pad = 4;
        layoutSlice(
          n.children,
          x + pad,
          y + headerH,
          Math.max(0, w - pad * 2),
          Math.max(0, h - headerH - pad),
          depth + 1,
          colorSeed
        );
      }
      return;
    }

    const total = nodes.reduce((s, n) => s + n.total, 0) || 1;
    let acc = 0;
    let split = 1;
    for (let i = 0; i < nodes.length - 1; i++) {
      acc += nodes[i].total;
      if (acc >= total / 2) {
        split = i + 1;
        break;
      }
    }
    const left = nodes.slice(0, split);
    const right = nodes.slice(split);
    const leftTotal = left.reduce((s, n) => s + n.total, 0);
    const ratio = leftTotal / total;
    const gap = depth === 0 ? 5 : 3;

    if (w >= h) {
      const lw = Math.max(2, w * ratio - gap / 2);
      layoutSlice(left, x, y, lw, h, depth, colorSeed);
      layoutSlice(right, x + lw + gap, y, Math.max(2, w - lw - gap), h, depth, colorSeed + split);
    } else {
      const lh = Math.max(2, h * ratio - gap / 2);
      layoutSlice(left, x, y, w, lh, depth, colorSeed);
      layoutSlice(right, x, y + lh + gap, w, Math.max(2, h - lh - gap), depth, colorSeed + split);
    }
  };

  layoutSlice(roots, padX, padTop, canvasW, canvasH, 0, 0);

  return {
    kind: 'treemap',
    title: frontmatterTitle,
    width: canvasW + padX * 2,
    height: padTop + canvasH + 22,
    items,
  };
}

/* ============================================================================
 * Parser 12: ZenUML (zenuml -> native sequence diagram layout)
 * ========================================================================== */

export interface MermaidZenUmlSequenceModel {
  kind: 'sequence';
  width: number;
  height: number;
  headerHeight: number;
  actors: SequenceActor[];
  messages: SequenceMessage[];
}

export function parseZenUmlDiagram(lines: string[]): MermaidZenUmlSequenceModel | null {
  const actorOrder: string[] = [];
  const actorLabels = new Map<string, string>();
  const ensureActor = (rawId: string, alias?: string) => {
    const id = rawId.trim();
    if (!id) return;
    if (!actorLabels.has(id)) {
      actorOrder.push(id);
      actorLabels.set(id, alias || id);
    } else if (alias) {
      actorLabels.set(id, alias);
    }
  };

  const rawMsgs: Array<{ from: string; to: string; text: string; dashed: boolean }> = [];
  const callerStack: string[] = [];

  for (let i = 1; i < lines.length; i++) {
    const line = stripTrailingSemicolon(lines[i]);
    if (!line || line.startsWith('//') || /^title\s+/i.test(line)) continue;

    // Closing brace pops caller frame if pushed by a call block
    if (line === '}' || line.startsWith('}')) {
      if (callerStack.length > 0) callerStack.pop();
      continue;
    }

    // Ignore control flow wrappers while still parsing their inner messages
    if (/^(?:if|else\s+if|else|while|for|foreach|par|opt|try|catch|finally)\b/i.test(line)) {
      if (line.endsWith('{') && callerStack.length > 0) {
        callerStack.push(callerStack[callerStack.length - 1]);
      }
      continue;
    }

    // Participant declaration: `@Actor Alice` / `@Database DB` / `Alice`
    const stereoM = line.match(/^@(?:Actor|Boundary|Control|Entity|Database|EC2|Lambda|RDS)\s+([A-Za-z0-9_.\u4e00-\u9fa5-]+)(?:\s+as\s+(.+))?$/i);
    if (stereoM) {
      ensureActor(stereoM[1], stereoM[2] ? decodeMermaidLabelText(stereoM[2]) : stereoM[1]);
      continue;
    }

    // Explicit arrow message: `A->B: msg` or `A->B.method()`
    const arrowM = line.match(/^([A-Za-z0-9_.\u4e00-\u9fa5-]+)\s*->\s*([A-Za-z0-9_.\u4e00-\u9fa5-]+)\s*(?::\s*(.+)|\.(.+))$/);
    if (arrowM) {
      const from = arrowM[1];
      const to = arrowM[2];
      const rawText = (arrowM[3] || arrowM[4] || '').replace(/\{$/, '').trim();
      ensureActor(from);
      ensureActor(to);
      rawMsgs.push({ from, to, text: decodeMermaidLabelText(rawText), dashed: false });
      if (line.endsWith('{')) {
        if (callerStack.length === 0) callerStack.push(from);
        callerStack.push(to);
      }
      continue;
    }

    // Return statement: `return value`
    const retM = line.match(/^return\s*(.*)$/i);
    if (retM && callerStack.length >= 2) {
      const from = callerStack[callerStack.length - 1];
      const to = callerStack[callerStack.length - 2];
      ensureActor(from);
      ensureActor(to);
      rawMsgs.push({
        from,
        to,
        text: decodeMermaidLabelText(retM[1] || 'return'),
        dashed: true,
      });
      continue;
    }

    // Method call syntax: `[res = ]Target.method(args) [{]` or `new Target(args)`
    const callM = line.match(
      /^(?:(?:[A-Za-z0-9_]+\s*=\s*))?(?:new\s+)?([A-Za-z0-9_\u4e00-\u9fa5-]+)\.([A-Za-z0-9_\u4e00-\u9fa5-]+\s*\([^)]*\))(?:\s*\{)?$/
    );
    if (callM) {
      const from =
        callerStack.length > 0
          ? callerStack[callerStack.length - 1]
          : actorOrder.find((id) => id !== callM[1]) || 'Client';
      const to = callM[1];
      ensureActor(from);
      ensureActor(to);
      rawMsgs.push({ from, to, text: callM[2].trim(), dashed: false });
      if (line.endsWith('{')) {
        if (callerStack.length === 0) callerStack.push(from);
        callerStack.push(to);
      }
    }
  }

  if (actorOrder.length === 0 || rawMsgs.length === 0) return null;

  const actorBoxes = actorOrder.map((id) => {
    const label = actorLabels.get(id) || id;
    const linesWrapped = splitAndWrapMermaidLines(label, 148, 12.5);
    const maxW = Math.max(60, ...linesWrapped.map((l) => measureVisualLineWidthPx(l, 12.5)));
    return {
      id,
      label,
      lines: linesWrapped,
      width: Math.max(104, maxW + 28),
      height: Math.max(36, linesWrapped.length * 18 + 16),
    };
  });

  const headerHeight = Math.max(38, ...actorBoxes.map((a) => a.height));
  const gapBetweenActors: number[] = [];
  for (let i = 0; i < actorBoxes.length - 1; i++) {
    const leftA = actorBoxes[i];
    const rightA = actorBoxes[i + 1];
    let minDist = (leftA.width + rightA.width) / 2 + 44;
    for (const msg of rawMsgs) {
      if (
        (msg.from === leftA.id && msg.to === rightA.id) ||
        (msg.from === rightA.id && msg.to === leftA.id)
      ) {
        minDist = Math.max(minDist, Math.min(280, measureVisualLineWidthPx(msg.text, 12) + 48));
      }
    }
    gapBetweenActors.push(Math.max(152, Math.round(minDist)));
  }

  const actors: SequenceActor[] = [];
  let cursorX = Math.round(actorBoxes[0].width / 2 + 32);
  actorBoxes.forEach((box, idx) => {
    if (idx > 0) cursorX += gapBetweenActors[idx - 1];
    actors.push({ ...box, x: cursorX });
  });

  const firstMsgY = 20 + headerHeight + 38;
  const msgRowGap = 50;
  const messages: SequenceMessage[] = rawMsgs.map((m, idx) => ({
    ...m,
    y: firstMsgY + idx * msgRowGap,
  }));

  const lastActor = actors[actors.length - 1];
  const hasSelfLoop = rawMsgs.some((m) => m.from === m.to);
  const width = Math.max(340, lastActor.x + Math.round(lastActor.width / 2 + (hasSelfLoop ? 110 : 36)));
  const height = Math.max(160, firstMsgY + Math.max(0, messages.length - 1) * msgRowGap + headerHeight + 54);

  return {
    kind: 'sequence',
    width,
    height,
    headerHeight,
    actors,
    messages,
  };
}

/* ============================================================================
 * Unified Official Extra Dispatcher
 * ========================================================================== */

export function parseMermaidOfficialExtra(
  originalSource: string,
  lines: string[],
  header: string,
  frontmatterTitle?: string
): MermaidOfficialExtraModel | MermaidZenUmlSequenceModel | null {
  if (/^quadrantChart$/i.test(header)) {
    return parseQuadrantChart(lines, frontmatterTitle);
  }
  if (/^xychart(?:-beta)?(?:\s+(?:horizontal|vertical))?$/i.test(header)) {
    return parseXYChart(lines, frontmatterTitle);
  }
  if (/^sankey(?:-beta)?$/i.test(header)) {
    return parseSankeyDiagram(originalSource, frontmatterTitle);
  }
  if (/^requirementDiagram$/i.test(header)) {
    return parseRequirementDiagram(lines, frontmatterTitle);
  }
  if (/^C4(?:Context|Container|Component|Dynamic|Deployment)$/i.test(header)) {
    return parseC4Diagram(lines, header, frontmatterTitle);
  }
  if (/^block(?:-beta)?$/i.test(header)) {
    return parseBlockDiagram(lines, frontmatterTitle);
  }
  if (/^kanban$/i.test(header)) {
    return parseKanbanDiagram(originalSource, frontmatterTitle);
  }
  if (/^architecture(?:-beta)?$/i.test(header)) {
    return parseArchitectureDiagram(lines, frontmatterTitle);
  }
  if (/^packet(?:-beta)?$/i.test(header)) {
    return parsePacketDiagram(lines, frontmatterTitle);
  }
  if (/^radar(?:-beta)?$/i.test(header)) {
    return parseRadarChart(lines, frontmatterTitle);
  }
  if (/^treemap(?:-beta)?$/i.test(header)) {
    return parseTreemapDiagram(originalSource, frontmatterTitle);
  }
  if (/^zenuml$/i.test(header)) {
    return parseZenUmlDiagram(lines);
  }
  return null;
}

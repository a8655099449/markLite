import {
  decodeMermaidLabelText,
  measureVisualLineWidthPx,
  splitAndWrapMermaidLines,
} from './mermaidLight';

export const MERMAID_PALETTE = [
  '#3b82f6', // blue
  '#10b981', // emerald
  '#f59e0b', // amber
  '#8b5cf6', // violet
  '#ef4444', // rose
  '#06b6d4', // cyan
  '#ec4899', // pink
  '#84cc16', // lime
  '#f97316', // orange
  '#6366f1', // indigo
];

/* ============================================================================
 * 1. Pie Chart
 * ========================================================================== */

export interface PieSlice {
  label: string;
  value: number;
  percent: number;
  startAngle: number;
  endAngle: number;
  color: string;
}

export interface MermaidPieModel {
  kind: 'pie';
  title?: string;
  showData: boolean;
  total: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
  radius: number;
  legendX: number;
  slices: PieSlice[];
}

/* ============================================================================
 * 2. Class Diagram
 * ========================================================================== */

export type ClassRelationEnd =
  | 'none'
  | 'arrow'
  | 'inheritance'
  | 'composition'
  | 'aggregation';

export interface ClassDiagramNode {
  id: string;
  label: string;
  stereotype?: string;
  fields: string[];
  methods: string[];
  x: number;
  y: number;
  width: number;
  height: number;
  headerHeight: number;
  fieldsHeight: number;
  methodsHeight: number;
}

export interface ClassDiagramEdge {
  from: string;
  to: string;
  startMarker: ClassRelationEnd;
  endMarker: ClassRelationEnd;
  dashed: boolean;
  label?: string;
  fromCardinality?: string;
  toCardinality?: string;
}

export interface MermaidClassDiagramModel {
  kind: 'classDiagram';
  direction: 'TD' | 'BT' | 'LR' | 'RL';
  title?: string;
  width: number;
  height: number;
  classes: ClassDiagramNode[];
  edges: ClassDiagramEdge[];
}

/* ============================================================================
 * 3. Gantt Chart
 * ========================================================================== */

export type GanttTaskStatus = 'normal' | 'done' | 'active' | 'crit' | 'milestone';

export interface GanttTaskBar {
  id: string;
  label: string;
  section: string;
  status: GanttTaskStatus;
  crit: boolean;
  startMs: number;
  endMs: number;
  x: number;
  y: number;
  width: number;
  height: number;
  durationLabel: string;
}

export interface GanttSectionBand {
  title: string;
  y: number;
  height: number;
  color: string;
}

export interface GanttTick {
  x: number;
  label: string;
}

export interface MermaidGanttModel {
  kind: 'gantt';
  title?: string;
  width: number;
  height: number;
  labelColWidth: number;
  chartTop: number;
  chartBottom: number;
  ticks: GanttTick[];
  sections: GanttSectionBand[];
  tasks: GanttTaskBar[];
}

/* ============================================================================
 * 4. User Journey Diagram
 * ========================================================================== */

export interface JourneyActor {
  name: string;
  color: string;
}

export interface JourneySectionBand {
  title: string;
  x: number;
  width: number;
  color: string;
}

export interface JourneyTaskCard {
  label: string;
  lines: string[];
  score: number; // 1..5
  section: string;
  actors: string[];
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
}

export interface MermaidJourneyModel {
  kind: 'journey';
  title?: string;
  width: number;
  height: number;
  laneTop: number;
  laneBottom: number;
  actors: JourneyActor[];
  sections: JourneySectionBand[];
  tasks: JourneyTaskCard[];
}

/* ============================================================================
 * 5. Entity Relationship Diagram (erDiagram)
 * ========================================================================== */

export interface ErAttribute {
  type: string;
  name: string;
  key?: string;
  comment?: string;
}

export interface ErEntityNode {
  id: string;
  label: string;
  attributes: ErAttribute[];
  x: number;
  y: number;
  width: number;
  height: number;
  headerHeight: number;
}

export interface ErRelationEdge {
  from: string;
  to: string;
  fromCard: string;
  toCard: string;
  dashed: boolean;
  label?: string;
}

export interface MermaidErDiagramModel {
  kind: 'erDiagram';
  title?: string;
  width: number;
  height: number;
  entities: ErEntityNode[];
  relations: ErRelationEdge[];
}

/* ============================================================================
 * 6. Mindmap
 * ========================================================================== */

export type MindmapNodeShape = 'root' | 'round' | 'rect' | 'pill' | 'hex' | 'plain';

export interface MindmapNodeLayout {
  id: string;
  label: string;
  lines: string[];
  depth: number;
  shape: MindmapNodeShape;
  color: string;
  parentId?: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MermaidMindmapModel {
  kind: 'mindmap';
  width: number;
  height: number;
  nodes: MindmapNodeLayout[];
}

/* ============================================================================
 * 7. Timeline
 * ========================================================================== */

export interface TimelineColumn {
  period: string;
  section?: string;
  color: string;
  x: number;
  width: number;
  events: Array<{
    lines: string[];
    y: number;
    height: number;
  }>;
}

export interface TimelineSectionSpan {
  title: string;
  x: number;
  width: number;
  color: string;
}

export interface MermaidTimelineModel {
  kind: 'timeline';
  title?: string;
  width: number;
  height: number;
  axisY: number;
  sections: TimelineSectionSpan[];
  columns: TimelineColumn[];
}

/* ============================================================================
 * 8. Git Graph
 * ========================================================================== */

export interface GitBranchLane {
  name: string;
  y: number;
  color: string;
  startX: number;
  endX: number;
}

export interface GitCommitNode {
  id: string;
  branch: string;
  tag?: string;
  type: 'NORMAL' | 'REVERSE' | 'HIGHLIGHT';
  x: number;
  y: number;
  color: string;
  parents: string[];
}

export interface MermaidGitGraphModel {
  kind: 'gitGraph';
  width: number;
  height: number;
  lanes: GitBranchLane[];
  commits: GitCommitNode[];
}

export type MermaidExtendedModel =
  | MermaidPieModel
  | MermaidClassDiagramModel
  | MermaidGanttModel
  | MermaidJourneyModel
  | MermaidErDiagramModel
  | MermaidMindmapModel
  | MermaidTimelineModel
  | MermaidGitGraphModel;

/* ============================================================================
 * Shared Layered Box Layout Helper (used by classDiagram & erDiagram)
 * ========================================================================== */

interface LayoutBox {
  id: string;
  width: number;
  height: number;
}

function layoutLayeredBoxes(
  boxes: LayoutBox[],
  edges: Array<{ from: string; to: string }>,
  direction: 'TD' | 'BT' | 'LR' | 'RL',
  maxRowWidth = 960,
  gapX = 48,
  gapY = 58
): { positions: Map<string, { x: number; y: number }>; width: number; height: number } {
  const isHorizontal = direction === 'LR' || direction === 'RL';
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
  if (queue.length === 0 && boxes.length > 0) {
    queue.push(boxes[0].id);
    layerOf.set(boxes[0].id, 0);
  }

  const visited = new Set<string>(queue);
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const curLayer = layerOf.get(cur) || 0;
    for (const next of adj.get(cur) || []) {
      const nextLayer = Math.max(layerOf.get(next) || 0, curLayer + 1);
      if (!visited.has(next)) {
        layerOf.set(next, nextLayer);
        visited.add(next);
        queue.push(next);
      } else if (nextLayer <= boxes.length) {
        layerOf.set(next, nextLayer);
      }
    }
  }
  for (const b of boxes) {
    if (!layerOf.has(b.id)) {
      layerOf.set(b.id, 0);
    }
  }

  const rawLayers = new Map<number, LayoutBox[]>();
  for (const b of boxes) {
    const lv = layerOf.get(b.id) || 0;
    if (!rawLayers.has(lv)) rawLayers.set(lv, []);
    rawLayers.get(lv)!.push(b);
  }

  const sortedLayerKeys = [...rawLayers.keys()].sort((a, b) => a - b);
  if (direction === 'BT' || direction === 'RL') {
    sortedLayerKeys.reverse();
  }

  // Wrap overly wide layers into balanced rows/columns
  const bands: LayoutBox[][] = [];
  const crossGap = isHorizontal ? gapY : gapX;
  const mainGap = isHorizontal ? gapX : gapY;

  for (const key of sortedLayerKeys) {
    const items = rawLayers.get(key)!;
    let band: LayoutBox[] = [];
    let bandSpan = 0;
    for (const item of items) {
      const span = isHorizontal ? item.height : item.width;
      const nextSpan = band.length === 0 ? span : bandSpan + crossGap + span;
      if (band.length > 0 && nextSpan > maxRowWidth) {
        bands.push(band);
        band = [item];
        bandSpan = span;
      } else {
        band.push(item);
        bandSpan = nextSpan;
      }
    }
    if (band.length > 0) bands.push(band);
  }

  const bandCrossSpans = bands.map((band) =>
    band.reduce(
      (acc, b, idx) =>
        acc + (idx > 0 ? crossGap : 0) + (isHorizontal ? b.height : b.width),
      0
    )
  );
  const maxCrossSpan = Math.max(240, ...bandCrossSpans);

  const positions = new Map<string, { x: number; y: number }>();
  const padX = 28;
  const padY = 28;
  let mainCursor = isHorizontal ? padX : padY;

  bands.forEach((band, bIdx) => {
    const crossSpan = bandCrossSpans[bIdx];
    const mainSize = Math.max(
      ...band.map((b) => (isHorizontal ? b.width : b.height))
    );
    let crossCursor =
      (isHorizontal ? padY : padX) + Math.round((maxCrossSpan - crossSpan) / 2);

    band.forEach((b, idx) => {
      if (idx > 0) crossCursor += crossGap;
      const x = isHorizontal
        ? mainCursor + Math.round((mainSize - b.width) / 2)
        : crossCursor;
      const y = isHorizontal
        ? crossCursor
        : mainCursor + Math.round((mainSize - b.height) / 2);
      positions.set(b.id, { x, y });
      crossCursor += isHorizontal ? b.height : b.width;
    });

    mainCursor += mainSize + mainGap;
  });

  let maxRight = 280;
  let maxBottom = 160;
  for (const b of boxes) {
    const p = positions.get(b.id)!;
    maxRight = Math.max(maxRight, p.x + b.width);
    maxBottom = Math.max(maxBottom, p.y + b.height);
  }

  return {
    positions,
    width: Math.ceil(maxRight + padX),
    height: Math.ceil(maxBottom + padY),
  };
}

/* ============================================================================
 * Parser 1: Pie Chart
 * ========================================================================== */

function parsePieDiagram(
  lines: string[],
  header: string,
  frontmatterTitle?: string
): MermaidPieModel | null {
  const showData = /\bshowData\b/i.test(header);
  let title = frontmatterTitle;
  const inlineTitle = header.match(/\btitle\s+(.+)$/i);
  if (inlineTitle) {
    title = decodeMermaidLabelText(inlineTitle[1]);
  }

  const rawItems: Array<{ label: string; value: number }> = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].replace(/;$/, '').trim();
    if (!line || /^(?:accTitle|accDescr)\b/i.test(line)) continue;
    const tMatch = line.match(/^title\s+(.+)$/i);
    if (tMatch) {
      title = decodeMermaidLabelText(tMatch[1]);
      continue;
    }
    const itemMatch = line.match(/^(?:"([^"]+)"|'([^']+)'|([^:]+?))\s*:\s*([+-]?\d+(?:\.\d+)?)\s*$/);
    if (itemMatch) {
      const label = decodeMermaidLabelText(itemMatch[1] ?? itemMatch[2] ?? itemMatch[3] ?? '');
      const value = Number.parseFloat(itemMatch[4]);
      if (label && Number.isFinite(value) && value > 0) {
        rawItems.push({ label, value });
      }
    }
  }

  if (rawItems.length === 0) return null;

  const total = rawItems.reduce((sum, it) => sum + it.value, 0);
  if (total <= 0) return null;

  let currentAngle = -Math.PI / 2;
  const slices: PieSlice[] = rawItems.map((item, idx) => {
    const fraction = item.value / total;
    const sweep = fraction * Math.PI * 2;
    const slice: PieSlice = {
      label: item.label,
      value: item.value,
      percent: Math.round(fraction * 1000) / 10,
      startAngle: currentAngle,
      endAngle: currentAngle + sweep,
      color: MERMAID_PALETTE[idx % MERMAID_PALETTE.length],
    };
    currentAngle += sweep;
    return slice;
  });

  const titleSpace = title ? 44 : 18;
  const radius = 104;
  const cx = 148;
  const legendX = cx + radius + 48;
  const maxLegendTextW = Math.max(
    110,
    ...slices.map((s) => {
      const suffix = showData ? ` (${s.value} · ${s.percent}%)` : ` (${s.percent}%)`;
      return measureVisualLineWidthPx(`${s.label}${suffix}`, 12.5);
    })
  );
  const legendRowH = 26;
  const legendBlockH = slices.length * legendRowH;
  const contentH = Math.max(radius * 2 + 24, legendBlockH + 20);
  const cy = titleSpace + Math.round(contentH / 2);
  const width = Math.max(
    460,
    Math.ceil(legendX + 22 + maxLegendTextW + 28),
    title ? measureVisualLineWidthPx(title, 15) + 64 : 0
  );
  const height = Math.ceil(titleSpace + contentH + 20);

  return {
    kind: 'pie',
    title,
    showData,
    total,
    width,
    height,
    cx,
    cy,
    radius,
    legendX,
    slices,
  };
}

/* ============================================================================
 * Parser 2: Class Diagram
 * ========================================================================== */

function formatClassMember(raw: string): string {
  return raw
    .trim()
    .replace(/~([^~]+)~/g, '<$1>')
    .replace(/\s+/g, ' ');
}

function parseClassRelationArrow(
  arrow: string
): { startMarker: ClassRelationEnd; endMarker: ClassRelationEnd; dashed: boolean } {
  const dashed = arrow.includes('..');
  let startMarker: ClassRelationEnd = 'none';
  let endMarker: ClassRelationEnd = 'none';

  if (arrow.startsWith('<|')) startMarker = 'inheritance';
  else if (arrow.startsWith('*')) startMarker = 'composition';
  else if (arrow.startsWith('o')) startMarker = 'aggregation';
  else if (arrow.startsWith('<')) startMarker = 'arrow';

  if (arrow.endsWith('|>')) endMarker = 'inheritance';
  else if (arrow.endsWith('*')) endMarker = 'composition';
  else if (arrow.endsWith('o')) endMarker = 'aggregation';
  else if (arrow.endsWith('>')) endMarker = 'arrow';

  return { startMarker, endMarker, dashed };
}

function parseClassDiagram(
  lines: string[],
  frontmatterTitle?: string
): MermaidClassDiagramModel | null {
  let direction: 'TD' | 'BT' | 'LR' | 'RL' = 'TD';
  let title = frontmatterTitle;

  const classMap = new Map<
    string,
    {
      id: string;
      label: string;
      stereotype?: string;
      fields: string[];
      methods: string[];
    }
  >();
  const edges: ClassDiagramEdge[] = [];

  const ensureClass = (rawId: string, explicitLabel?: string) => {
    const cleanId = decodeMermaidLabelText(rawId)
      .replace(/`([^`]+)`/g, '$1')
      .replace(/~([^~]+)~/g, '<$1>')
      .trim();
    const existing = classMap.get(cleanId);
    if (!existing) {
      const entry: {
        id: string;
        label: string;
        stereotype?: string;
        fields: string[];
        methods: string[];
      } = {
        id: cleanId,
        label: explicitLabel ? decodeMermaidLabelText(explicitLabel) : cleanId,
        fields: [],
        methods: [],
      };
      classMap.set(cleanId, entry);
      return entry;
    }
    if (explicitLabel) {
      existing.label = decodeMermaidLabelText(explicitLabel);
    }
    return existing;
  };

  const addMember = (
    cls: { stereotype?: string; fields: string[]; methods: string[] },
    rawMember: string
  ) => {
    const trimmed = rawMember.trim();
    if (!trimmed) return;
    const stereoMatch = trimmed.match(/^<<\s*([^>]+)\s*>>$/);
    if (stereoMatch) {
      cls.stereotype = `«${stereoMatch[1].trim()}»`;
      return;
    }
    const formatted = formatClassMember(trimmed);
    if (formatted.includes('(')) {
      cls.methods.push(formatted);
    } else {
      cls.fields.push(formatted);
    }
  };

  const clsToken = '(?:`[^`]+`|(?:[A-Za-z0-9_\\u4e00-\\u9fff$~]|-(?!-)|\\.(?!\\.))+)';
  const relRe = new RegExp(
    `^(${clsToken})\\s*(?:"([^"]*)")?\\s*(<\\|--|--\\|>|<\\|\\.\\.|\\.\\.\\|>|\\*--|--\\*|o--|--o|<--|-->|<\\.\\.|\\.\\.>|--|\\.\\.)\\s*(?:"([^"]*)")?\\s*(${clsToken})(?:\\s*:\\s*(.*))?$`
  );

  let currentClassId: string | null = null;
  let braceDepth = 0;
  let inNoteBlock = false;

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].replace(/;$/, '').trim();
    if (!line) continue;

    if (inNoteBlock) {
      if (line.includes('}')) inNoteBlock = false;
      continue;
    }

    if (/^note\b/i.test(line)) {
      if (line.includes('{') && !line.includes('}')) {
        inNoteBlock = true;
      }
      continue;
    }

    if (/^(?:style|cssClass|link|click|callback)\b/i.test(line)) {
      continue;
    }

    if (currentClassId) {
      if (line === '}') {
        currentClassId = null;
        continue;
      }
      const cls = classMap.get(currentClassId)!;
      if (line.endsWith('}')) {
        addMember(cls, line.slice(0, -1));
        currentClassId = null;
      } else {
        addMember(cls, line);
      }
      continue;
    }

    const titleMatch = line.match(/^title\s+(.+)$/i);
    if (titleMatch) {
      title = decodeMermaidLabelText(titleMatch[1]);
      continue;
    }

    const dirMatch = line.match(/^direction\s+(TD|TB|BT|LR|RL)$/i);
    if (dirMatch) {
      const d = dirMatch[1].toUpperCase();
      direction = d === 'TB' ? 'TD' : (d as 'TD' | 'BT' | 'LR' | 'RL');
      continue;
    }

    if (/^namespace\s+/i.test(line)) {
      if (line.includes('{')) braceDepth += 1;
      continue;
    }
    if (line === '}' && braceDepth > 0) {
      braceDepth -= 1;
      continue;
    }

    // Standalone annotation: <<interface>> Shape
    const standaloneStereo = line.match(/^<<\s*([^>]+)\s*>>\s+(`[^`]+`|[A-Za-z0-9_\u4e00-\u9fff.$~-]+)$/);
    if (standaloneStereo) {
      const cls = ensureClass(standaloneStereo[2]);
      cls.stereotype = `«${standaloneStereo[1].trim()}»`;
      continue;
    }

    // class Foo["Label"] { ... } or class Foo {
    const classDecl = line.match(
      /^class\s+(`[^`]+`|[A-Za-z0-9_\u4e00-\u9fff.$~-]+)(?:\s*\[\s*"([^"]+)"\s*\])?(?:\s*:::[A-Za-z0-9_-]+)?(?:\s*\{(.*))?$/
    );
    if (classDecl) {
      const cls = ensureClass(classDecl[1], classDecl[2]);
      if (line.includes('{')) {
        const rest = (classDecl[3] || '').trim();
        if (rest.endsWith('}')) {
          const inner = rest.slice(0, -1).trim();
          if (inner) {
            inner.split(';').forEach((part) => addMember(cls, part));
          }
        } else {
          if (rest) addMember(cls, rest);
          currentClassId = cls.id;
        }
      }
      continue;
    }

    // Relationship: Animal <|-- Duck : inherits
    const relMatch = line.match(relRe);
    if (relMatch) {
      const fromCls = ensureClass(relMatch[1]);
      const toCls = ensureClass(relMatch[5]);
      const parsedArrow = parseClassRelationArrow(relMatch[3]);
      edges.push({
        from: fromCls.id,
        to: toCls.id,
        startMarker: parsedArrow.startMarker,
        endMarker: parsedArrow.endMarker,
        dashed: parsedArrow.dashed,
        fromCardinality: relMatch[2]?.trim() || undefined,
        toCardinality: relMatch[4]?.trim() || undefined,
        label: relMatch[6] ? decodeMermaidLabelText(relMatch[6]) : undefined,
      });
      continue;
    }

    // Inline member: BankAccount : +String owner
    const inlineMember = line.match(
      /^(`[^`]+`|[A-Za-z0-9_\u4e00-\u9fff.$~-]+)\s*:\s*(.+)$/
    );
    if (inlineMember) {
      const cls = ensureClass(inlineMember[1]);
      addMember(cls, inlineMember[2]);
    }
  }

  if (classMap.size === 0) return null;

  const memberLineH = 18;
  const rawNodes = [...classMap.values()].map((cls) => {
    const headerHeight = cls.stereotype ? 48 : 34;
    const fieldsHeight = cls.fields.length > 0 ? cls.fields.length * memberLineH + 14 : 0;
    const methodsHeight = cls.methods.length > 0 ? cls.methods.length * memberLineH + 14 : 0;
    const widthCandidates = [
      measureVisualLineWidthPx(cls.label, 13.5) + 32,
      cls.stereotype ? measureVisualLineWidthPx(cls.stereotype, 11) + 28 : 0,
      ...cls.fields.map((f) => measureVisualLineWidthPx(f, 12) + 26),
      ...cls.methods.map((m) => measureVisualLineWidthPx(m, 12) + 26),
    ];
    const width = Math.max(136, Math.min(340, Math.max(...widthCandidates)));
    const height = headerHeight + fieldsHeight + methodsHeight;
    return {
      ...cls,
      width,
      height,
      headerHeight,
      fieldsHeight,
      methodsHeight,
    };
  });

  // For inheritance arrows `Parent <|-- Child`, lay out Parent above Child
  const layoutEdges = edges.map((e) => {
    if (e.startMarker === 'inheritance' && e.endMarker === 'none') {
      return { from: e.from, to: e.to };
    }
    if (e.endMarker === 'inheritance' && e.startMarker === 'none') {
      return { from: e.to, to: e.from };
    }
    return { from: e.from, to: e.to };
  });

  const laidOut = layoutLayeredBoxes(rawNodes, layoutEdges, direction, 940, 52, 62);
  const titleOffset = title ? 34 : 0;

  const classes: ClassDiagramNode[] = rawNodes.map((n) => {
    const pos = laidOut.positions.get(n.id)!;
    return {
      ...n,
      x: pos.x,
      y: pos.y + titleOffset,
    };
  });

  return {
    kind: 'classDiagram',
    direction,
    title,
    width: Math.max(laidOut.width, title ? measureVisualLineWidthPx(title, 15) + 64 : 0),
    height: laidOut.height + titleOffset,
    classes,
    edges,
  };
}

/* ============================================================================
 * Parser 3: Gantt Chart
 * ========================================================================== */

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

function parseGanttDateMs(token: string, baseDayMs: number): number | null {
  const s = token.trim();
  // YYYY-MM-DD[ HH:mm] or YYYY/MM/DD
  const iso = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?$/);
  if (iso) {
    return Date.UTC(
      Number(iso[1]),
      Number(iso[2]) - 1,
      Number(iso[3]),
      Number(iso[4] || 0),
      Number(iso[5] || 0)
    );
  }
  // DD-MM-YYYY or DD/MM/YYYY
  const dmy = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmy) {
    return Date.UTC(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
  }
  // HH:mm (time-of-day gantt)
  const hm = s.match(/^(\d{1,2}):(\d{2})$/);
  if (hm) {
    return baseDayMs + Number(hm[1]) * HOUR_MS + Number(hm[2]) * 60_000;
  }
  return null;
}

function parseGanttDurationMs(token: string): number | null {
  const m = token.trim().match(/^(\d+(?:\.\d+)?)\s*([yMwdhms])$/);
  if (!m) return null;
  const val = Number.parseFloat(m[1]);
  const unit = m[2];
  switch (unit) {
    case 'y':
      return val * 365 * DAY_MS;
    case 'M':
      return val * 30 * DAY_MS;
    case 'w':
      return val * 7 * DAY_MS;
    case 'd':
      return val * DAY_MS;
    case 'h':
      return val * HOUR_MS;
    case 'm':
      return val * 60_000;
    case 's':
      return val * 1000;
    default:
      return null;
  }
}

function formatGanttTick(ms: number, totalSpanMs: number): string {
  const d = new Date(ms);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  if (totalSpanMs <= 2 * DAY_MS) {
    return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
  }
  if (totalSpanMs > 180 * DAY_MS) {
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`;
  }
  return `${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

function formatDurationLabel(ms: number, isMilestone: boolean): string {
  if (isMilestone || ms <= 0) return '◆';
  if (ms >= DAY_MS) {
    const days = Math.round((ms / DAY_MS) * 10) / 10;
    return `${days}d`;
  }
  const hours = Math.max(1, Math.round(ms / HOUR_MS));
  return `${hours}h`;
}

function parseGanttDiagram(
  lines: string[],
  frontmatterTitle?: string
): MermaidGanttModel | null {
  let title = frontmatterTitle;
  let currentSection = '';
  const baseDayMs = Date.UTC(2026, 0, 1);

  interface RawGanttTask {
    id: string;
    label: string;
    section: string;
    status: GanttTaskStatus;
    crit: boolean;
    startMs: number;
    endMs: number;
  }

  const tasks: RawGanttTask[] = [];
  const taskById = new Map<string, RawGanttTask>();
  let cursorMs = baseDayMs;
  let autoId = 1;

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (
      !line ||
      /^(?:dateFormat|axisFormat|excludes|includes|todayMarker|tickInterval|weekday|weekend|click)\b/i.test(
        line
      )
    ) {
      continue;
    }

    const titleMatch = line.match(/^title\s+(.+)$/i);
    if (titleMatch) {
      title = decodeMermaidLabelText(titleMatch[1]);
      continue;
    }

    const sectionMatch = line.match(/^section\s+(.+)$/i);
    if (sectionMatch) {
      currentSection = decodeMermaidLabelText(sectionMatch[1]);
      continue;
    }

    const colonIdx = line.indexOf(':');
    if (colonIdx <= 0) continue;
    const label = decodeMermaidLabelText(line.slice(0, colonIdx));
    const metaRaw = line.slice(colonIdx + 1).trim();
    if (!label) continue;

    const parts = metaRaw
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);

    let status: GanttTaskStatus = 'normal';
    let crit = false;
    let taskId = '';
    let explicitStartMs: number | null = null;
    let explicitEndMs: number | null = null;
    let durationMs: number | null = null;

    for (const part of parts) {
      const lower = part.toLowerCase();
      if (lower === 'done') {
        status = 'done';
        continue;
      }
      if (lower === 'active') {
        status = 'active';
        continue;
      }
      if (lower === 'crit') {
        crit = true;
        if (status === 'normal') status = 'crit';
        continue;
      }
      if (lower === 'milestone') {
        status = 'milestone';
        continue;
      }
      if (lower === 'vert') {
        continue;
      }

      if (/^after\s+/i.test(part)) {
        const depIds = part.replace(/^after\s+/i, '').trim().split(/\s+/);
        let latestDepEnd = -Infinity;
        for (const depId of depIds) {
          const dep = taskById.get(depId);
          if (dep && dep.endMs > latestDepEnd) {
            latestDepEnd = dep.endMs;
          }
        }
        if (Number.isFinite(latestDepEnd)) {
          explicitStartMs = latestDepEnd;
        }
        continue;
      }

      if (/^until\s+/i.test(part)) {
        const depIds = part.replace(/^until\s+/i, '').trim().split(/\s+/);
        let earliestDepStart = Infinity;
        for (const depId of depIds) {
          const dep = taskById.get(depId);
          if (dep && dep.startMs < earliestDepStart) {
            earliestDepStart = dep.startMs;
          }
        }
        if (Number.isFinite(earliestDepStart)) {
          explicitEndMs = earliestDepStart;
        }
        continue;
      }

      const dur = parseGanttDurationMs(part);
      if (dur !== null) {
        durationMs = dur;
        continue;
      }

      const dt = parseGanttDateMs(part, baseDayMs);
      if (dt !== null) {
        if (explicitStartMs === null) {
          explicitStartMs = dt;
        } else {
          explicitEndMs = dt;
        }
        continue;
      }

      if (!taskId && /^[A-Za-z0-9_-]+$/.test(part)) {
        taskId = part;
      }
    }

    const startMs = explicitStartMs !== null ? explicitStartMs : cursorMs;
    let endMs: number;
    if (status === 'milestone') {
      endMs = startMs;
    } else if (explicitEndMs !== null && explicitEndMs > startMs) {
      endMs = explicitEndMs;
    } else if (durationMs !== null) {
      endMs = startMs + durationMs;
      if (durationMs === 0) status = 'milestone';
    } else {
      endMs = startMs + DAY_MS;
    }

    const id = taskId || `task-${autoId++}`;
    const entry: RawGanttTask = {
      id,
      label,
      section: currentSection || 'Schedule',
      status,
      crit,
      startMs,
      endMs,
    };
    tasks.push(entry);
    taskById.set(id, entry);
    cursorMs = endMs;
  }

  if (tasks.length === 0) return null;

  const minMs = Math.min(...tasks.map((t) => t.startMs));
  const rawMaxMs = Math.max(...tasks.map((t) => Math.max(t.endMs, t.startMs + HOUR_MS)));
  const spanMs = Math.max(DAY_MS, rawMaxMs - minMs);

  const labelColWidth = Math.max(
    140,
    Math.min(
      240,
      Math.max(...tasks.map((t) => measureVisualLineWidthPx(t.label, 12))) + 28
    )
  );
  const chartWidth = Math.max(460, Math.min(720, Math.round(tasks.length * 46 + 340)));
  const rightPad = 34;
  const titleOffset = title ? 38 : 14;
  const axisHeaderH = 30;
  const chartTop = titleOffset + axisHeaderH;

  // Group contiguous tasks by section
  const sectionOrder: Array<{ title: string; items: RawGanttTask[] }> = [];
  for (const t of tasks) {
    const last = sectionOrder[sectionOrder.length - 1];
    if (last && last.title === t.section) {
      last.items.push(t);
    } else {
      sectionOrder.push({ title: t.section, items: [t] });
    }
  }

  const rowH = 32;
  const sectionHeaderH = 26;
  let yCursor = chartTop + 8;
  const sections: GanttSectionBand[] = [];
  const positionedTasks: GanttTaskBar[] = [];

  const msToX = (ms: number) =>
    labelColWidth + ((ms - minMs) / spanMs) * chartWidth;

  sectionOrder.forEach((sec, sIdx) => {
    const secColor = MERMAID_PALETTE[sIdx % MERMAID_PALETTE.length];
    const secStartY = yCursor;
    const showHeader = sectionOrder.length > 1 || sec.title !== 'Schedule';
    if (showHeader) {
      yCursor += sectionHeaderH;
    }

    for (const t of sec.items) {
      const bx = msToX(t.startMs);
      const ex = msToX(t.endMs);
      const isMilestone = t.status === 'milestone';
      const barW = isMilestone ? 14 : Math.max(10, ex - bx);
      positionedTasks.push({
        ...t,
        x: Math.round(bx),
        y: yCursor + 5,
        width: Math.round(barW),
        height: 22,
        durationLabel: formatDurationLabel(t.endMs - t.startMs, isMilestone),
      });
      yCursor += rowH;
    }

    sections.push({
      title: showHeader ? sec.title : '',
      y: secStartY,
      height: yCursor - secStartY + 4,
      color: secColor,
    });
    yCursor += 8;
  });

  const tickCount = Math.min(7, Math.max(4, Math.floor(chartWidth / 95)));
  const ticks: GanttTick[] = [];
  for (let i = 0; i <= tickCount; i++) {
    const tMs = minMs + (spanMs * i) / tickCount;
    ticks.push({
      x: Math.round(msToX(tMs)),
      label: formatGanttTick(tMs, spanMs),
    });
  }

  return {
    kind: 'gantt',
    title,
    width: Math.ceil(labelColWidth + chartWidth + rightPad),
    height: Math.ceil(yCursor + 12),
    labelColWidth,
    chartTop,
    chartBottom: yCursor,
    ticks,
    sections,
    tasks: positionedTasks,
  };
}

/* ============================================================================
 * Parser 4: User Journey Diagram
 * ========================================================================== */

function parseJourneyDiagram(
  lines: string[],
  frontmatterTitle?: string
): MermaidJourneyModel | null {
  let title = frontmatterTitle;
  let currentSection = 'Journey';
  const rawTasks: Array<{
    label: string;
    score: number;
    section: string;
    actors: string[];
  }> = [];
  const actorOrder: string[] = [];

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    const titleMatch = line.match(/^title\s+(.+)$/i);
    if (titleMatch) {
      title = decodeMermaidLabelText(titleMatch[1]);
      continue;
    }

    const sectionMatch = line.match(/^section\s+(.+)$/i);
    if (sectionMatch) {
      currentSection = decodeMermaidLabelText(sectionMatch[1]);
      continue;
    }

    const taskMatch = line.match(/^([^:]+):\s*(\d+(?:\.\d+)?)\s*(?::\s*(.*))?$/);
    if (taskMatch) {
      const label = decodeMermaidLabelText(taskMatch[1]);
      const score = Math.max(1, Math.min(5, Math.round(Number.parseFloat(taskMatch[2]))));
      const actors = (taskMatch[3] || '')
        .split(',')
        .map((a) => decodeMermaidLabelText(a))
        .filter(Boolean);
      for (const a of actors) {
        if (!actorOrder.includes(a)) actorOrder.push(a);
      }
      if (label) {
        rawTasks.push({ label, score, section: currentSection, actors });
      }
    }
  }

  if (rawTasks.length === 0) return null;

  const actors: JourneyActor[] = actorOrder.map((name, idx) => ({
    name,
    color: MERMAID_PALETTE[idx % MERMAID_PALETTE.length],
  }));

  // Group tasks into contiguous sections
  const sectionGroups: Array<{ title: string; items: typeof rawTasks }> = [];
  for (const t of rawTasks) {
    const last = sectionGroups[sectionGroups.length - 1];
    if (last && last.title === t.section) {
      last.items.push(t);
    } else {
      sectionGroups.push({ title: t.section, items: [t] });
    }
  }

  const cardW = 136;
  const cardGap = 16;
  const secGap = 24;
  const leftPad = 56; // space for 1..5 score axis
  const titleOffset = title ? 36 : 14;
  const legendH = actors.length > 0 ? 30 : 0;
  const sectionBarY = titleOffset + legendH + 4;
  const laneTop = sectionBarY + 42;
  const scoreSpan = 168;
  const laneBottom = laneTop + scoreSpan + 64;

  const sections: JourneySectionBand[] = [];
  const tasks: JourneyTaskCard[] = [];
  let xCursor = leftPad;

  sectionGroups.forEach((group, sIdx) => {
    const color = MERMAID_PALETTE[sIdx % MERMAID_PALETTE.length];
    const secStartX = xCursor;

    group.items.forEach((item, idx) => {
      if (idx > 0) xCursor += cardGap;
      const wrapped = splitAndWrapMermaidLines(item.label, cardW - 22, 12);
      const cardH = Math.max(52, wrapped.length * 16 + 26);
      // Score 5 -> near laneTop, Score 1 -> lower
      const ratio = (5 - item.score) / 4;
      const cardY = Math.round(laneTop + ratio * scoreSpan);
      tasks.push({
        label: item.label,
        lines: wrapped,
        score: item.score,
        section: group.title,
        actors: item.actors,
        x: xCursor,
        y: cardY,
        width: cardW,
        height: cardH,
        color,
      });
      xCursor += cardW;
    });

    sections.push({
      title: group.title,
      x: secStartX,
      width: xCursor - secStartX,
      color,
    });
    xCursor += secGap;
  });

  const width = Math.max(420, Math.ceil(xCursor - secGap + 28));
  const maxCardBottom = Math.max(laneBottom, ...tasks.map((t) => t.y + t.height + 20));

  return {
    kind: 'journey',
    title,
    width,
    height: Math.ceil(maxCardBottom + 12),
    laneTop,
    laneBottom: maxCardBottom - 8,
    actors,
    sections,
    tasks,
  };
}

/* ============================================================================
 * Parser 5: Entity Relationship Diagram (erDiagram)
 * ========================================================================== */

function parseErDiagram(
  lines: string[],
  frontmatterTitle?: string
): MermaidErDiagramModel | null {
  let title = frontmatterTitle;
  const entityMap = new Map<string, { id: string; label: string; attributes: ErAttribute[] }>();
  const relations: ErRelationEdge[] = [];

  const ensureEntity = (raw: string) => {
    const id = decodeMermaidLabelText(raw).trim();
    let e = entityMap.get(id);
    if (!e) {
      e = { id, label: id, attributes: [] };
      entityMap.set(id, e);
    }
    return e;
  };

  const relRe =
    /^("[^"]+"|[A-Za-z0-9_\u4e00-\u9fff-]+)\s+([|}o]{2})(--|\.\.)([|{o]{2})\s+("[^"]+"|[A-Za-z0-9_\u4e00-\u9fff-]+)(?:\s*:\s*(.*))?$/;

  let activeEntity: { id: string; label: string; attributes: ErAttribute[] } | null = null;

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    if (activeEntity) {
      if (line === '}') {
        activeEntity = null;
        continue;
      }
      const attrMatch = line.match(
        /^(\S+)\s+(\S+)(?:\s+([A-Za-z,]+))?(?:\s+"([^"]*)")?$/
      );
      if (attrMatch) {
        activeEntity.attributes.push({
          type: attrMatch[1],
          name: attrMatch[2],
          key: attrMatch[3],
          comment: attrMatch[4],
        });
      }
      continue;
    }

    const titleMatch = line.match(/^title\s+(.+)$/i);
    if (titleMatch) {
      title = decodeMermaidLabelText(titleMatch[1]);
      continue;
    }

    const blockStart = line.match(/^("[^"]+"|[A-Za-z0-9_\u4e00-\u9fff-]+)\s*\{$/);
    if (blockStart) {
      activeEntity = ensureEntity(blockStart[1]);
      continue;
    }

    const relMatch = line.match(relRe);
    if (relMatch) {
      const fromE = ensureEntity(relMatch[1]);
      const toE = ensureEntity(relMatch[5]);
      relations.push({
        from: fromE.id,
        to: toE.id,
        fromCard: relMatch[2],
        toCard: relMatch[4],
        dashed: relMatch[3] === '..',
        label: relMatch[6] ? decodeMermaidLabelText(relMatch[6]) : undefined,
      });
    }
  }

  if (entityMap.size === 0) return null;

  const rowH = 20;
  const rawEntities = [...entityMap.values()].map((ent) => {
    const headerHeight = 34;
    const attrW = ent.attributes.map((a) =>
      measureVisualLineWidthPx(
        `${a.type}  ${a.name}${a.key ? `  ${a.key}` : ''}`,
        11.5
      ) + 32
    );
    const width = Math.max(
      148,
      Math.min(320, Math.max(measureVisualLineWidthPx(ent.label, 13) + 32, ...attrW))
    );
    const height =
      headerHeight + (ent.attributes.length > 0 ? ent.attributes.length * rowH + 12 : 8);
    return { ...ent, width, height, headerHeight };
  });

  const laidOut = layoutLayeredBoxes(rawEntities, relations, 'TD', 940, 56, 64);
  const titleOffset = title ? 34 : 0;

  const entities: ErEntityNode[] = rawEntities.map((e) => {
    const pos = laidOut.positions.get(e.id)!;
    return { ...e, x: pos.x, y: pos.y + titleOffset };
  });

  return {
    kind: 'erDiagram',
    title,
    width: Math.max(laidOut.width, title ? measureVisualLineWidthPx(title, 15) + 64 : 0),
    height: laidOut.height + titleOffset,
    entities,
    relations,
  };
}

/* ============================================================================
 * Parser 6: Mindmap
 * ========================================================================== */

function parseMindmapNodeLabel(raw: string): { label: string; shape: MindmapNodeShape } {
  const cleaned = raw
    .replace(/::icon\([^)]*\)/gi, '')
    .replace(/:::[A-Za-z0-9_-]+/g, '')
    .trim();

  const patterns: Array<{ re: RegExp; shape: MindmapNodeShape }> = [
    { re: /^(?:[A-Za-z0-9_-]+)?\(\((.+)\)\)$/, shape: 'root' },
    { re: /^(?:[A-Za-z0-9_-]+)?\{\{(.+)\}\}$/, shape: 'hex' },
    { re: /^(?:[A-Za-z0-9_-]+)?\)(.+)\($/, shape: 'pill' },
    { re: /^(?:[A-Za-z0-9_-]+)?\((.+)\)$/, shape: 'round' },
    { re: /^(?:[A-Za-z0-9_-]+)?\[(.+)\]$/, shape: 'rect' },
  ];

  for (const p of patterns) {
    const m = cleaned.match(p.re);
    if (m) {
      return { label: decodeMermaidLabelText(m[1]), shape: p.shape };
    }
  }
  return { label: decodeMermaidLabelText(cleaned), shape: 'plain' };
}

function parseMindmapDiagram(originalSource: string): MermaidMindmapModel | null {
  const rawLines = originalSource.replace(/\r\n/g, '\n').split('\n');
  let startLineIdx = -1;
  for (let i = 0; i < rawLines.length; i++) {
    const trimmed = rawLines[i].trim();
    if (/^mindmap$/i.test(trimmed)) {
      startLineIdx = i + 1;
      break;
    }
  }
  if (startLineIdx < 0) return null;

  interface TreeNode {
    id: string;
    label: string;
    lines: string[];
    shape: MindmapNodeShape;
    indent: number;
    depth: number;
    color: string;
    parentId?: string;
    children: TreeNode[];
    width: number;
    height: number;
    subtreeHeight: number;
    x: number;
    y: number;
  }

  const stack: TreeNode[] = [];
  let root: TreeNode | null = null;
  let seq = 1;
  let topBranchCount = 0;

  for (let i = startLineIdx; i < rawLines.length; i++) {
    const raw = rawLines[i].replace(/\t/g, '  ');
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('%%') || trimmed.startsWith('::icon(')) {
      continue;
    }
    const indent = raw.length - raw.trimStart().length;
    const { label, shape } = parseMindmapNodeLabel(trimmed);
    if (!label) continue;

    while (stack.length > 0 && stack[stack.length - 1].indent >= indent) {
      stack.pop();
    }

    const parent = stack.length > 0 ? stack[stack.length - 1] : null;
    const depth = parent ? parent.depth + 1 : 0;
    let color = MERMAID_PALETTE[0];
    if (depth === 1) {
      color = MERMAID_PALETTE[topBranchCount % MERMAID_PALETTE.length];
      topBranchCount += 1;
    } else if (parent && depth > 1) {
      color = parent.color;
    }

    const wrapped = splitAndWrapMermaidLines(label, depth === 0 ? 180 : 196, depth === 0 ? 13.5 : 12.5);
    const maxW = Math.max(54, ...wrapped.map((l) => measureVisualLineWidthPx(l, depth === 0 ? 13.5 : 12.5)));
    const node: TreeNode = {
      id: `mm-${seq++}`,
      label,
      lines: wrapped,
      shape: depth === 0 ? 'root' : shape,
      indent,
      depth,
      color,
      parentId: parent?.id,
      children: [],
      width: Math.max(depth === 0 ? 116 : 84, maxW + (depth === 0 ? 34 : 26)),
      height: Math.max(depth === 0 ? 44 : 34, wrapped.length * 17 + 16),
      subtreeHeight: 0,
      x: 0,
      y: 0,
    };

    if (!root) {
      root = node;
    } else if (parent) {
      parent.children.push(node);
    } else {
      root.children.push(node);
      node.parentId = root.id;
      node.depth = 1;
    }
    stack.push(node);
  }

  if (!root) return null;

  const vGap = 16;
  const hGap = 46;

  const measureSubtree = (node: TreeNode): number => {
    if (node.children.length === 0) {
      node.subtreeHeight = node.height;
      return node.subtreeHeight;
    }
    const childrenH = node.children.reduce(
      (sum, ch, idx) => sum + (idx > 0 ? vGap : 0) + measureSubtree(ch),
      0
    );
    node.subtreeHeight = Math.max(node.height, childrenH);
    return node.subtreeHeight;
  };
  measureSubtree(root);

  const flatNodes: MindmapNodeLayout[] = [];
  const positionNode = (node: TreeNode, x: number, topY: number) => {
    node.x = x;
    node.y = Math.round(topY + (node.subtreeHeight - node.height) / 2);
    flatNodes.push({
      id: node.id,
      label: node.label,
      lines: node.lines,
      depth: node.depth,
      shape: node.shape,
      color: node.color,
      parentId: node.parentId,
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height,
    });

    if (node.children.length === 0) return;
    const totalChildH = node.children.reduce(
      (sum, ch, idx) => sum + (idx > 0 ? vGap : 0) + ch.subtreeHeight,
      0
    );
    let childY = topY + (node.subtreeHeight - totalChildH) / 2;
    for (const ch of node.children) {
      positionNode(ch, x + node.width + hGap, childY);
      childY += ch.subtreeHeight + vGap;
    }
  };

  positionNode(root, 24, 24);

  const maxRight = Math.max(300, ...flatNodes.map((n) => n.x + n.width));
  const maxBottom = Math.max(140, ...flatNodes.map((n) => n.y + n.height));

  return {
    kind: 'mindmap',
    width: Math.ceil(maxRight + 28),
    height: Math.ceil(maxBottom + 24),
    nodes: flatNodes,
  };
}

/* ============================================================================
 * Parser 7: Timeline
 * ========================================================================== */

function parseTimelineDiagram(
  lines: string[],
  frontmatterTitle?: string
): MermaidTimelineModel | null {
  let title = frontmatterTitle;
  let currentSection = '';
  const rawCols: Array<{ period: string; section: string; events: string[] }> = [];

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    const titleMatch = line.match(/^title\s+(.+)$/i);
    if (titleMatch) {
      title = decodeMermaidLabelText(titleMatch[1]);
      continue;
    }

    const sectionMatch = line.match(/^section\s+(.+)$/i);
    if (sectionMatch) {
      currentSection = decodeMermaidLabelText(sectionMatch[1]);
      continue;
    }

    // Continuation line `: event`
    if (line.startsWith(':') && rawCols.length > 0) {
      const more = line
        .slice(1)
        .split(':')
        .map((s) => decodeMermaidLabelText(s))
        .filter(Boolean);
      rawCols[rawCols.length - 1].events.push(...more);
      continue;
    }

    const parts = line.split(':').map((s) => decodeMermaidLabelText(s));
    const period = parts[0];
    if (!period) continue;
    const events = parts.slice(1).filter(Boolean);
    rawCols.push({ period, section: currentSection, events });
  }

  if (rawCols.length === 0) return null;

  const colW = 152;
  const colGap = 20;
  const padX = 28;
  const titleOffset = title ? 38 : 16;
  const hasSections = rawCols.some((c) => Boolean(c.section));
  const sectionBarH = hasSections ? 32 : 0;
  const axisY = titleOffset + sectionBarH + 34;

  // Assign consistent section colors
  const sectionColorMap = new Map<string, string>();
  let secIdx = 0;
  for (const c of rawCols) {
    const key = c.section || `__col_${secIdx}`;
    if (!sectionColorMap.has(key)) {
      sectionColorMap.set(key, MERMAID_PALETTE[secIdx % MERMAID_PALETTE.length]);
      secIdx += 1;
    }
  }

  const columns: TimelineColumn[] = [];
  const sections: TimelineSectionSpan[] = [];
  let maxBottom = axisY + 80;

  rawCols.forEach((raw, idx) => {
    const x = padX + idx * (colW + colGap);
    const colorKey = raw.section || `__col_${idx}`;
    const color = sectionColorMap.get(colorKey) || MERMAID_PALETTE[idx % MERMAID_PALETTE.length];

    let ey = axisY + 34;
    const events = raw.events.map((ev) => {
      const wrapped = splitAndWrapMermaidLines(ev, colW - 20, 12);
      const h = Math.max(34, wrapped.length * 16 + 16);
      const entry = { lines: wrapped, y: ey, height: h };
      ey += h + 10;
      return entry;
    });
    maxBottom = Math.max(maxBottom, ey + 10);

    columns.push({
      period: raw.period,
      section: raw.section || undefined,
      color,
      x,
      width: colW,
      events,
    });

    if (hasSections && raw.section) {
      const prevSec = sections[sections.length - 1];
      if (prevSec && prevSec.title === raw.section) {
        prevSec.width = x + colW - prevSec.x;
      } else {
        sections.push({ title: raw.section, x, width: colW, color });
      }
    }
  });

  const width = Math.max(360, padX * 2 + rawCols.length * colW + (rawCols.length - 1) * colGap);

  return {
    kind: 'timeline',
    title,
    width: Math.ceil(width),
    height: Math.ceil(maxBottom),
    axisY,
    sections,
    columns,
  };
}

/* ============================================================================
 * Parser 8: Git Graph
 * ========================================================================== */

function parseGitGraphDiagram(lines: string[]): MermaidGitGraphModel | null {
  const branchOrder = ['main'];
  const branchHead = new Map<string, string>();
  let currentBranch = 'main';
  let commitSeq = 1;

  interface RawCommit {
    id: string;
    branch: string;
    tag?: string;
    type: 'NORMAL' | 'REVERSE' | 'HIGHLIGHT';
    col: number;
    parents: string[];
  }

  const commits: RawCommit[] = [];

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].replace(/;$/, '').trim();
    if (!line) continue;

    const branchMatch = line.match(/^branch\s+("[^"]+"|[A-Za-z0-9_./-]+)$/i);
    if (branchMatch) {
      const name = decodeMermaidLabelText(branchMatch[1]);
      if (!branchOrder.includes(name)) {
        branchOrder.push(name);
      }
      const curHead = branchHead.get(currentBranch);
      if (curHead && !branchHead.has(name)) {
        branchHead.set(name, curHead);
      }
      currentBranch = name;
      continue;
    }

    const checkoutMatch = line.match(/^(?:checkout|switch)\s+("[^"]+"|[A-Za-z0-9_./-]+)$/i);
    if (checkoutMatch) {
      const name = decodeMermaidLabelText(checkoutMatch[1]);
      if (!branchOrder.includes(name)) branchOrder.push(name);
      currentBranch = name;
      continue;
    }

    const mergeMatch = line.match(/^merge\s+("[^"]+"|[A-Za-z0-9_./-]+)(.*)$/i);
    if (mergeMatch) {
      const sourceBranch = decodeMermaidLabelText(mergeMatch[1]);
      const rest = mergeMatch[2] || '';
      const idM = rest.match(/id\s*:\s*"([^"]+)"/i);
      const tagM = rest.match(/tag\s*:\s*"([^"]+)"/i);
      const id = idM ? idM[1] : `merge-${commitSeq++}`;
      const parents: string[] = [];
      const curH = branchHead.get(currentBranch);
      const srcH = branchHead.get(sourceBranch);
      if (curH) parents.push(curH);
      if (srcH && srcH !== curH) parents.push(srcH);
      commits.push({
        id,
        branch: currentBranch,
        tag: tagM?.[1],
        type: 'NORMAL',
        col: commits.length,
        parents,
      });
      branchHead.set(currentBranch, id);
      continue;
    }

    if (/^commit\b/i.test(line)) {
      const idM = line.match(/id\s*:\s*"([^"]+)"/i);
      const tagM = line.match(/tag\s*:\s*"([^"]+)"/i);
      const typeM = line.match(/type\s*:\s*(NORMAL|REVERSE|HIGHLIGHT)/i);
      const id = idM ? idM[1] : `c${commitSeq++}`;
      const prev = branchHead.get(currentBranch);
      commits.push({
        id,
        branch: currentBranch,
        tag: tagM?.[1],
        type: (typeM?.[1]?.toUpperCase() as 'NORMAL' | 'REVERSE' | 'HIGHLIGHT') || 'NORMAL',
        col: commits.length,
        parents: prev ? [prev] : [],
      });
      branchHead.set(currentBranch, id);
    }
  }

  if (commits.length === 0) return null;

  const laneGap = 58;
  const colGap = 78;
  const labelW = Math.max(
    92,
    Math.min(160, Math.max(...branchOrder.map((b) => measureVisualLineWidthPx(b, 12))) + 32)
  );
  const startX = labelW + 26;
  const topY = 44;

  const branchY = new Map<string, number>();
  const branchColor = new Map<string, string>();
  branchOrder.forEach((b, idx) => {
    branchY.set(b, topY + idx * laneGap);
    branchColor.set(b, MERMAID_PALETTE[idx % MERMAID_PALETTE.length]);
  });

  const positionedCommits: GitCommitNode[] = commits.map((c) => ({
    id: c.id,
    branch: c.branch,
    tag: c.tag,
    type: c.type,
    x: startX + c.col * colGap,
    y: branchY.get(c.branch)!,
    color: branchColor.get(c.branch)!,
    parents: c.parents,
  }));

  const maxX = Math.max(...positionedCommits.map((c) => c.x));
  const lanes: GitBranchLane[] = branchOrder.map((name) => {
    const branchCommits = positionedCommits.filter((c) => c.branch === name);
    const sx = branchCommits.length > 0 ? Math.min(...branchCommits.map((c) => c.x)) : startX;
    const ex = branchCommits.length > 0 ? Math.max(...branchCommits.map((c) => c.x)) : maxX;
    return {
      name,
      y: branchY.get(name)!,
      color: branchColor.get(name)!,
      startX: sx,
      endX: Math.max(ex, sx + 24),
    };
  });

  return {
    kind: 'gitGraph',
    width: Math.ceil(maxX + 64),
    height: Math.ceil(topY + (branchOrder.length - 1) * laneGap + 56),
    lanes,
    commits: positionedCommits,
  };
}

/* ============================================================================
 * Unified Extended Dispatcher
 * ========================================================================== */

export function parseMermaidExtended(
  originalSource: string,
  lines: string[],
  header: string,
  frontmatterTitle?: string
): MermaidExtendedModel | null {
  if (/^pie(?:\s|$)/i.test(header)) {
    return parsePieDiagram(lines, header, frontmatterTitle);
  }
  if (/^classDiagram(?:-v2)?$/i.test(header)) {
    return parseClassDiagram(lines, frontmatterTitle);
  }
  if (/^gantt$/i.test(header)) {
    return parseGanttDiagram(lines, frontmatterTitle);
  }
  if (/^journey$/i.test(header)) {
    return parseJourneyDiagram(lines, frontmatterTitle);
  }
  if (/^erDiagram$/i.test(header)) {
    return parseErDiagram(lines, frontmatterTitle);
  }
  if (/^mindmap$/i.test(header)) {
    return parseMindmapDiagram(originalSource);
  }
  if (/^timeline$/i.test(header)) {
    return parseTimelineDiagram(lines, frontmatterTitle);
  }
  if (/^gitGraph(?:\s|:|$)/i.test(header)) {
    return parseGitGraphDiagram(lines);
  }
  return null;
}

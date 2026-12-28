import {
  parseMermaidExtended,
  type MermaidExtendedModel,
} from './mermaidExtended';
import {
  parseMermaidOfficialExtra,
  type MermaidOfficialExtraModel,
} from './mermaidOfficialExtra';

export type {
  ClassDiagramEdge,
  ClassDiagramNode,
  ClassRelationEnd,
  ErAttribute,
  ErEntityNode,
  ErRelationEdge,
  GanttSectionBand,
  GanttTaskBar,
  GanttTaskStatus,
  GanttTick,
  GitBranchLane,
  GitCommitNode,
  JourneyActor,
  JourneySectionBand,
  JourneyTaskCard,
  MermaidClassDiagramModel,
  MermaidErDiagramModel,
  MermaidExtendedModel,
  MermaidGanttModel,
  MermaidGitGraphModel,
  MermaidJourneyModel,
  MermaidMindmapModel,
  MermaidPieModel,
  MermaidTimelineModel,
  MindmapNodeLayout,
  MindmapNodeShape,
  PieSlice,
  TimelineColumn,
  TimelineSectionSpan,
} from './mermaidExtended';
export type {
  ArchEdgeLayout,
  ArchGroupLayout,
  ArchNodeLayout,
  BlockEdgeLayout,
  BlockItemLayout,
  C4BoundaryBox,
  C4ElementKind,
  C4NodeLayout,
  C4RelationEdge,
  KanbanCardLayout,
  KanbanColumnLayout,
  MermaidArchitectureModel,
  MermaidBlockModel,
  MermaidC4Model,
  MermaidKanbanModel,
  MermaidOfficialExtraModel,
  MermaidPacketModel,
  MermaidQuadrantModel,
  MermaidRadarModel,
  MermaidRequirementModel,
  MermaidSankeyModel,
  MermaidTreemapModel,
  MermaidXYChartModel,
  PacketCellLayout,
  QuadrantPoint,
  RadarAxisItem,
  RadarCurveSeries,
  RequirementCardNode,
  RequirementRelationEdge,
  SankeyLinkLayout,
  SankeyNodeLayout,
  TreemapRectItem,
  XYChartSeries,
} from './mermaidOfficialExtra';

export type FlowchartNodeShape =
  | 'rect'
  | 'round'
  | 'stadium'
  | 'subroutine'
  | 'cylinder'
  | 'diamond'
  | 'hexagon'
  | 'parallelogram'
  | 'circle';

export interface FlowchartNode {
  id: string;
  label: string;
  lines: string[];
  shape: FlowchartNodeShape;
  subgraphId?: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FlowchartEdge {
  from: string;
  to: string;
  fromIsSubgraph?: boolean;
  toIsSubgraph?: boolean;
  label?: string;
  labelLines?: string[];
  dashed: boolean;
  thick?: boolean;
  bidirectional?: boolean;
  arrowEnd?: boolean;
  waypoints?: Array<{ x: number; y: number }>;
  labelPos?: { x: number; y: number };
}

export interface FlowchartSubgraph {
  id: string;
  title: string;
  headerHeight?: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SequenceActor {
  id: string;
  label: string;
  lines: string[];
  x: number;
  width: number;
  height: number;
}

export interface SequenceMessage {
  from: string;
  to: string;
  text: string;
  dashed: boolean;
  y: number;
}

export type MermaidModel =
  | {
      kind: 'flowchart';
      direction: 'TD' | 'BT' | 'LR' | 'RL';
      width: number;
      height: number;
      nodes: FlowchartNode[];
      edges: FlowchartEdge[];
      subgraphs: FlowchartSubgraph[];
    }
  | {
      kind: 'sequence';
      width: number;
      height: number;
      headerHeight: number;
      actors: SequenceActor[];
      messages: SequenceMessage[];
    }
  | MermaidExtendedModel
  | MermaidOfficialExtraModel;

export function decodeMermaidLabelText(raw: string): string {
  let s = raw.trim();
  if (
    (s.startsWith('"') && s.endsWith('"') && s.length >= 2) ||
    (s.startsWith("'") && s.endsWith("'") && s.length >= 2)
  ) {
    s = s.slice(1, -1).trim();
  }
  return s
    .replace(/#quot;|&quot;/gi, '"')
    .replace(/#amp;|&amp;/gi, '&')
    .replace(/#lt;|&lt;/gi, '<')
    .replace(/#gt;|&gt;/gi, '>')
    .replace(/&#39;|&apos;/gi, "'");
}

function isWideChar(code: number): boolean {
  return (
    (code >= 0x2e80 && code <= 0x9fff) ||
    (code >= 0xac00 && code <= 0xd7af) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe4f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6)
  );
}

/**
 * Estimates visual pixel width of a single line at 13px sans-serif font.
 */
export function measureVisualLineWidthPx(line: string, fontSize = 13): number {
  let units = 0;
  for (let i = 0; i < line.length; i++) {
    const code = line.charCodeAt(i);
    if (isWideChar(code)) {
      units += 1.04;
    } else if (/[WM@%#]/.test(line[i])) {
      units += 0.78;
    } else if (/[il1.,:;|!'`/\s()-]/.test(line[i])) {
      units += 0.38;
    } else {
      units += 0.58;
    }
  }
  return Math.ceil(units * fontSize);
}

/**
 * Splits explicit `<br>`, `<br/>`, `\n` breaks and wraps overly long unbroken
 * lines (such as API paths or long descriptions) into clean readable lines.
 */
export function splitAndWrapMermaidLines(
  rawLabel: string,
  maxVisualPx = 228,
  fontSize = 13
): string[] {
  const decoded = decodeMermaidLabelText(rawLabel);
  if (!decoded) return [''];

  const explicitLines = decoded
    .split(/<br\s*\/?>|\\n|\n/gi)
    .map((part) => decodeMermaidLabelText(part))
    .filter((part, idx, arr) => part.length > 0 || arr.length === 1);

  const wrapped: string[] = [];
  for (const line of explicitLines) {
    if (measureVisualLineWidthPx(line, fontSize) <= maxVisualPx) {
      wrapped.push(line);
      continue;
    }

    let current = '';
    let i = 0;
    while (i < line.length) {
      // Group ASCII word or URL segment up to delimiter so we wrap cleanly at '/', ' ', '-', '_'
      let token = line[i];
      if (!isWideChar(line.charCodeAt(i)) && !/[\s/_-]/.test(line[i])) {
        let j = i + 1;
        while (
          j < line.length &&
          !isWideChar(line.charCodeAt(j)) &&
          !/[\s/_-]/.test(line[j])
        ) {
          j += 1;
        }
        token = line.slice(i, j);
        i = j;
      } else {
        i += 1;
      }

      if (!current) {
        if (measureVisualLineWidthPx(token, fontSize) <= maxVisualPx) {
          current = token;
        } else {
          // Hard-split extremely long single token
          let chunk = '';
          for (const ch of token) {
            if (chunk && measureVisualLineWidthPx(chunk + ch, fontSize) > maxVisualPx) {
              wrapped.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          current = chunk;
        }
        continue;
      }

      const candidate = current + token;
      const isClosingPunc = /^[)）\]】}》」，。、；：!?！？]+$/.test(token.trim());
      if (
        measureVisualLineWidthPx(candidate, fontSize) <= maxVisualPx ||
        (isClosingPunc &&
          measureVisualLineWidthPx(candidate, fontSize) <= maxVisualPx + fontSize * 1.4)
      ) {
        current = candidate;
      } else {
        wrapped.push(current.trimEnd());
        current = token.trimStart();
      }
    }
    if (current) {
      wrapped.push(current.trimEnd());
    }
  }

  return wrapped.length > 0 ? wrapped : [decoded];
}

function parseFlowNodeSpec(raw: string): {
  id: string;
  label: string;
  hasExplicitLabel: boolean;
  shape: FlowchartNodeShape;
} {
  // Strip trailing Mermaid `:::className` modifier if present
  const t = raw.trim().replace(/:::[A-Za-z0-9_-]+$/, '').trim();

  const patterns: Array<{ re: RegExp; shape: FlowchartNodeShape }> = [
    // Stadium: id([label])
    { re: /^([A-Za-z0-9_\u4e00-\u9fff.-]+)\s*\(\[([\s\S]+)\]\)$/, shape: 'stadium' },
    // Subroutine: id[[label]]
    { re: /^([A-Za-z0-9_\u4e00-\u9fff.-]+)\s*\[\[([\s\S]+)\]\]$/, shape: 'subroutine' },
    // Cylinder / Database: id[(label)]
    { re: /^([A-Za-z0-9_\u4e00-\u9fff.-]+)\s*\[\(([\s\S]+)\)\]$/, shape: 'cylinder' },
    // Double circle / Circle: id(((label))) or id((label))
    { re: /^([A-Za-z0-9_\u4e00-\u9fff.-]+)\s*\(\(\(([\s\S]+)\)\)\)$/, shape: 'circle' },
    { re: /^([A-Za-z0-9_\u4e00-\u9fff.-]+)\s*\(\(([\s\S]+)\)\)$/, shape: 'circle' },
    // Hexagon: id{{label}}
    { re: /^([A-Za-z0-9_\u4e00-\u9fff.-]+)\s*\{\{([\s\S]+)\}\}$/, shape: 'hexagon' },
    // Diamond: id{label}
    { re: /^([A-Za-z0-9_\u4e00-\u9fff.-]+)\s*\{([\s\S]+)\}$/, shape: 'diamond' },
    // Parallelogram / Trapezoid: id[/label/] or id[\label\]
    {
      re: /^([A-Za-z0-9_\u4e00-\u9fff.-]+)\s*\[[/\\]([\s\S]+)[/\\]\]$/,
      shape: 'parallelogram',
    },
    // Asymmetric flag: id>label]
    { re: /^([A-Za-z0-9_\u4e00-\u9fff.-]+)\s*>([\s\S]+)\]$/, shape: 'round' },
    // Rect: id[label]
    { re: /^([A-Za-z0-9_\u4e00-\u9fff.-]+)\s*\[([\s\S]+)\]$/, shape: 'rect' },
    // Round: id(label)
    { re: /^([A-Za-z0-9_\u4e00-\u9fff.-]+)\s*\(([\s\S]+)\)$/, shape: 'round' },
  ];

  for (const { re, shape } of patterns) {
    const m = t.match(re);
    if (m) {
      const id = m[1].trim();
      const label = decodeMermaidLabelText(m[2]);
      return { id, label: label || id, hasExplicitLabel: true, shape };
    }
  }

  const cleaned = decodeMermaidLabelText(t);
  return {
    id: cleaned || t,
    label: cleaned || t,
    hasExplicitLabel: false,
    shape: 'rect',
  };
}

interface ParsedArrowSegment {
  label?: string;
  dashed: boolean;
  thick: boolean;
  bidirectional: boolean;
  arrowEnd: boolean;
}

interface TokenizedChain {
  nodeGroups: string[][];
  arrows: ParsedArrowSegment[];
}

/**
 * Splits a flowchart statement into node groups and arrow operators while ignoring
 * characters inside quotes `"..."` or node bracket enclosures `[...]`, `(...)`, `{...}`.
 */
function parseFlowchartChainLine(line: string): TokenizedChain | null {
  // Match labeled bidirectional arrows first, then labeled unidirectional/undirected arrows, then bare arrows.
  const arrowRegex =
    /<-->\s*\|([^|]*)\||<-\.->\s*\|([^|]*)\||<==>\s*\|([^|]*)\||<--\s+([^-\n][^>\n]*?)\s+-->|<-\.\s+([^.\n]+?)\s+\.->|<==\s+([^=\n]+?)\s+==>|-->\s*\|([^|]*)\||-\.->\s*\|([^|]*)\||==>\s*\|([^|]*)\||---\s*\|([^|]*)\||-\.-\s*\|([^|]*)\||===\s*\|([^|]*)\||--\s+([^-\n][^>\n]*?)\s+-->|-\.\s+([^.\n]+?)\s+\.->|==\s+([^=\n]+?)\s+==>|<\-\->|<-\.->|<==>|-->|-\.->|==>|---|-\.-|===/g;

  // Compute bracket/quote depth at each index so arrows inside node labels (e.g. `<br/>` or `"A --> B"`) are ignored
  const depthAt = new Int32Array(line.length);
  let quoteChar: string | null = null;
  let bracketDepth = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoteChar) {
      depthAt[i] = 100;
      if (ch === quoteChar && line[i - 1] !== '\\') {
        quoteChar = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quoteChar = ch;
      depthAt[i] = 100;
      continue;
    }
    if (ch === '[' || ch === '(' || ch === '{') {
      bracketDepth += 1;
      depthAt[i] = bracketDepth;
      continue;
    }
    if (ch === ']' || ch === ')' || ch === '}') {
      depthAt[i] = bracketDepth;
      bracketDepth = Math.max(0, bracketDepth - 1);
      continue;
    }
    depthAt[i] = bracketDepth;
  }

  const matches: Array<{ start: number; end: number; arrow: ParsedArrowSegment }> = [];
  let m: RegExpExecArray | null;
  while ((m = arrowRegex.exec(line)) !== null) {
    if (depthAt[m.index] > 0) continue;
    const rawOp = m[0];
    let rawLabel = '';
    for (let gi = 1; gi < m.length; gi += 1) {
      if (m[gi] !== undefined) {
        rawLabel = m[gi].trim();
        break;
      }
    }
    matches.push({
      start: m.index,
      end: m.index + rawOp.length,
      arrow: {
        label: rawLabel ? decodeMermaidLabelText(rawLabel) : undefined,
        dashed: rawOp.includes('-.'),
        thick: rawOp.includes('=='),
        bidirectional: rawOp.startsWith('<'),
        arrowEnd: rawOp.includes('>'),
      },
    });
  }

  if (matches.length === 0) return null;

  const splitAmpersandNodes = (segment: string): string[] => {
    const parts: string[] = [];
    let cur = '';
    let q: string | null = null;
    let d = 0;
    for (let i = 0; i < segment.length; i++) {
      const ch = segment[i];
      if (q) {
        cur += ch;
        if (ch === q && segment[i - 1] !== '\\') q = null;
        continue;
      }
      if (ch === '"' || ch === "'") {
        q = ch;
        cur += ch;
        continue;
      }
      if (ch === '[' || ch === '(' || ch === '{') d += 1;
      else if (ch === ']' || ch === ')' || ch === '}') d = Math.max(0, d - 1);

      if (ch === '&' && d === 0) {
        if (cur.trim()) parts.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    if (cur.trim()) parts.push(cur.trim());
    return parts;
  };

  const nodeGroups: string[][] = [];
  const arrows: ParsedArrowSegment[] = [];
  let cursor = 0;
  for (const hit of matches) {
    const before = line.slice(cursor, hit.start).trim();
    const group = splitAmpersandNodes(before);
    if (group.length === 0) return null;
    nodeGroups.push(group);
    arrows.push(hit.arrow);
    cursor = hit.end;
  }
  const tail = line.slice(cursor).trim();
  const tailGroup = splitAmpersandNodes(tail);
  if (tailGroup.length === 0) return null;
  nodeGroups.push(tailGroup);

  return { nodeGroups, arrows };
}

function computeNodeDimensions(
  lines: string[],
  shape: FlowchartNodeShape
): { width: number; height: number } {
  const maxTextW = Math.max(
    44,
    ...lines.map((l) => measureVisualLineWidthPx(l, 13))
  );
  const lineHeight = 19;
  const textBlockH = lines.length * lineHeight;

  if (shape === 'diamond') {
    const width = Math.max(118, Math.round(maxTextW * 1.48 + 44));
    const height = Math.max(58, Math.round(textBlockH * 1.45 + 28));
    return { width, height };
  }
  if (shape === 'circle') {
    const width = Math.max(76, maxTextW + 36);
    const height = Math.max(52, textBlockH + 26);
    return { width, height };
  }
  if (shape === 'hexagon' || shape === 'parallelogram' || shape === 'subroutine') {
    return {
      width: Math.max(108, maxTextW + 44),
      height: Math.max(44, textBlockH + 22),
    };
  }
  if (shape === 'cylinder') {
    return {
      width: Math.max(104, maxTextW + 36),
      height: Math.max(52, textBlockH + 28),
    };
  }
  return {
    width: Math.max(96, maxTextW + 32),
    height: Math.max(42, textBlockH + 20),
  };
}

export function parseMermaidLight(source: string): MermaidModel | null {
  const rawLines = source
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('%%'));

  if (rawLines.length === 0) return null;

  // Strip optional YAML frontmatter or `%%{init: ...}%%` directives
  let startIdx = 0;
  let frontmatterTitle: string | undefined;
  if (rawLines[0] === '---') {
    const closeIdx = rawLines.indexOf('---', 1);
    if (closeIdx > 0) {
      for (let k = 1; k < closeIdx; k++) {
        const tm = rawLines[k].match(/^title\s*:\s*(.+)$/i);
        if (tm) frontmatterTitle = decodeMermaidLabelText(tm[1]);
      }
      startIdx = closeIdx + 1;
    }
  }
  while (startIdx < rawLines.length && /^%%\{.*\}%%$/.test(rawLines[startIdx])) {
    startIdx += 1;
  }
  if (startIdx >= rawLines.length) return null;

  const lines = rawLines.slice(startIdx);
  const header = lines[0].replace(/;$/, '').trim();

  // 1. Flowchart / Graph / StateDiagram
  const flowMatch = header.match(/^(?:flowchart|graph)(?:\s+(TD|TB|BT|LR|RL))?$/i);
  const isStateDiagram = /^stateDiagram(?:-v2)?$/i.test(header);

  if (flowMatch || isStateDiagram) {
    const dirToken = (flowMatch?.[1] || 'TD').toUpperCase();
    const direction: 'TD' | 'BT' | 'LR' | 'RL' =
      dirToken === 'LR'
        ? 'LR'
        : dirToken === 'RL'
          ? 'RL'
          : dirToken === 'BT'
            ? 'BT'
            : 'TD';
    const isHorizontal = direction === 'LR' || direction === 'RL';

    const nodeMap = new Map<
      string,
      {
        id: string;
        label: string;
        hasExplicitLabel: boolean;
        shape: FlowchartNodeShape;
        subgraphId?: string;
        order: number;
      }
    >();
    const edges: FlowchartEdge[] = [];
    const subgraphMeta = new Map<
      string,
      { id: string; title: string; order: number; direction?: 'TD' | 'BT' | 'LR' | 'RL' }
    >();
    const subgraphStack: string[] = [];
    let orderCounter = 0;

    const ensureNode = (specRaw: string): string => {
      if (isStateDiagram && specRaw.trim() === '[*]') {
        const starId = '__state_star__';
        if (!nodeMap.has(starId)) {
          nodeMap.set(starId, {
            id: starId,
            label: '●',
            hasExplicitLabel: true,
            shape: 'circle',
            subgraphId: subgraphStack[subgraphStack.length - 1],
            order: orderCounter++,
          });
        }
        return starId;
      }

      const spec = parseFlowNodeSpec(specRaw);
      const currentSg = subgraphStack[subgraphStack.length - 1];
      const prev = nodeMap.get(spec.id);
      if (!prev) {
        nodeMap.set(spec.id, {
          ...spec,
          subgraphId: currentSg,
          order: orderCounter++,
        });
      } else {
        if (!prev.hasExplicitLabel && spec.hasExplicitLabel) {
          prev.label = spec.label;
          prev.hasExplicitLabel = true;
          prev.shape = spec.shape;
        }
        if (!prev.subgraphId && currentSg) {
          prev.subgraphId = currentSg;
        }
      }
      return spec.id;
    };

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].replace(/;$/, '').trim();
      if (!line || line.startsWith('%%')) continue;

      // Capture per-subgraph direction override if inside a subgraph
      const dirDirective = line.match(/^direction\s+(TD|TB|BT|LR|RL)$/i);
      if (dirDirective) {
        const curSgId = subgraphStack[subgraphStack.length - 1];
        if (curSgId && subgraphMeta.has(curSgId)) {
          const d = dirDirective[1].toUpperCase();
          subgraphMeta.get(curSgId)!.direction =
            d === 'TB' ? 'TD' : (d as 'TD' | 'BT' | 'LR' | 'RL');
        }
        continue;
      }

      // Ignore styling / linkStyle / classDef / class / click directives
      if (/^(?:classDef|class|style|linkStyle|click)\s+/i.test(line)) {
        continue;
      }

      // Subgraph start: `subgraph id ["Title"]` or `subgraph "Title"` or `subgraph Title`
      const sgMatch = line.match(/^subgraph\s+(.+)$/i);
      if (sgMatch) {
        const rawRest = sgMatch[1].trim();
        const bracketSg = rawRest.match(
          /^([A-Za-z0-9_\u4e00-\u9fff.-]+)\s*\[([\s\S]+)\]$/
        );
        let sgId: string;
        let sgTitle: string;
        if (bracketSg) {
          sgId = bracketSg[1].trim();
          sgTitle = decodeMermaidLabelText(bracketSg[2]);
        } else {
          const cleaned = decodeMermaidLabelText(rawRest);
          sgId = cleaned.replace(/\s+/g, '_') || `sg_${i}`;
          sgTitle = cleaned;
        }
        if (!subgraphMeta.has(sgId)) {
          subgraphMeta.set(sgId, {
            id: sgId,
            title: sgTitle,
            order: subgraphMeta.size,
          });
        }
        subgraphStack.push(sgId);
        continue;
      }

      if (/^end$/i.test(line)) {
        subgraphStack.pop();
        continue;
      }

      if (isStateDiagram) {
        const stateAlias = line.match(
          /^state\s+"([^"]+)"\s+as\s+([A-Za-z0-9_\u4e00-\u9fff.-]+)$/i
        );
        if (stateAlias) {
          ensureNode(`${stateAlias[2]}["${stateAlias[1]}"]`);
          continue;
        }
        const stateEdge = line.match(/^(.+?)\s*-->\s*([^:]+?)(?:\s*:\s*(.+))?$/);
        if (stateEdge) {
          const fromId = ensureNode(stateEdge[1]);
          const toId = ensureNode(stateEdge[2]);
          const lbl = stateEdge[3] ? decodeMermaidLabelText(stateEdge[3]) : undefined;
          edges.push({
            from: fromId,
            to: toId,
            label: lbl,
            labelLines: lbl ? splitAndWrapMermaidLines(lbl, 196, 11.5) : undefined,
            dashed: false,
            arrowEnd: true,
          });
          continue;
        }
      }

      const chain = parseFlowchartChainLine(line);
      if (chain) {
        const resolvedGroups = chain.nodeGroups.map((grp) =>
          grp.map((spec) => ensureNode(spec))
        );
        for (let g = 0; g < chain.arrows.length; g++) {
          const arrow = chain.arrows[g];
          const fromGroup = resolvedGroups[g];
          const toGroup = resolvedGroups[g + 1];
          for (const fromId of fromGroup) {
            for (const toId of toGroup) {
              edges.push({
                from: fromId,
                to: toId,
                label: arrow.label,
                labelLines: arrow.label
                  ? splitAndWrapMermaidLines(arrow.label, 196, 11.5)
                  : undefined,
                dashed: arrow.dashed,
                thick: arrow.thick,
                bidirectional: arrow.bidirectional,
                arrowEnd: arrow.arrowEnd,
              });
            }
          }
        }
        continue;
      }

      // Standalone node declaration
      if (
        /^[A-Za-z0-9_\u4e00-\u9fff.-]+\s*(?:\[|\(|\{|>)/.test(line) ||
        /^[A-Za-z0-9_\u4e00-\u9fff.-]+$/.test(line)
      ) {
        ensureNode(line);
      }
    }

    // Resolve true subgraph-level edges (e.g. `C --> SaaS` or `SaaS --> H1`)
    const validSubgraphIds = new Set<string>();
    for (const sgId of subgraphMeta.keys()) {
      const hasMembers = Array.from(nodeMap.values()).some(
        (n) => n.subgraphId === sgId && n.id !== sgId
      );
      if (hasMembers) {
        validSubgraphIds.add(sgId);
        if (nodeMap.has(sgId) && !nodeMap.get(sgId)!.hasExplicitLabel) {
          nodeMap.delete(sgId);
        }
      }
    }

    for (const e of edges) {
      if (validSubgraphIds.has(e.from) && !nodeMap.has(e.from)) {
        e.fromIsSubgraph = true;
      }
      if (validSubgraphIds.has(e.to) && !nodeMap.has(e.to)) {
        e.toIsSubgraph = true;
      }
    }

    if (nodeMap.size === 0) return null;

    // Precompute lines & dimensions for every node
    const nodeDims = new Map<
      string,
      { lines: string[]; width: number; height: number }
    >();
    for (const [id, meta] of nodeMap.entries()) {
      const linesWrapped = splitAndWrapMermaidLines(meta.label, 296, 13);
      const dims = computeNodeDimensions(linesWrapped, meta.shape);
      nodeDims.set(id, { lines: linesWrapped, ...dims });
    }

    // Generic cycle-safe longest-path layering helper
    const computeLayeredOrder = (
      unitIds: string[],
      unitOrder: Map<string, number>,
      unitEdges: Array<{ from: string; to: string }>
    ): Map<number, string[]> => {
      const adj = new Map<string, string[]>(unitIds.map((id) => [id, []]));
      const inDeg = new Map<string, number>(unitIds.map((id) => [id, 0]));
      const seenEdge = new Set<string>();
      for (const e of unitEdges) {
        if (e.from === e.to) continue;
        if (!adj.has(e.from) || !adj.has(e.to)) continue;
        const key = `${e.from}->${e.to}`;
        if (seenEdge.has(key)) continue;
        seenEdge.add(key);
        adj.get(e.from)!.push(e.to);
        inDeg.set(e.to, (inDeg.get(e.to) || 0) + 1);
      }

      const layer = new Map<string, number>(unitIds.map((id) => [id, 0]));
      const remaining = new Set<string>(unitIds);

      while (remaining.size > 0) {
        const roots = Array.from(remaining).filter((id) => (inDeg.get(id) || 0) <= 0);
        const pick =
          roots.length > 0
            ? roots
            : [
                Array.from(remaining).sort(
                  (a, b) => (unitOrder.get(a) ?? 0) - (unitOrder.get(b) ?? 0)
                )[0],
              ];
        for (const u of pick) {
          if (!remaining.has(u)) continue;
          remaining.delete(u);
          const uLayer = layer.get(u) || 0;
          for (const v of adj.get(u) || []) {
            if (!remaining.has(v)) continue;
            layer.set(v, Math.max(layer.get(v) || 0, uLayer + 1));
            inDeg.set(v, (inDeg.get(v) || 1) - 1);
          }
        }
      }

      const byLayer = new Map<number, string[]>();
      for (const id of unitIds) {
        const l = layer.get(id) || 0;
        if (!byLayer.has(l)) byLayer.set(l, []);
        byLayer.get(l)!.push(id);
      }
      for (const list of byLayer.values()) {
        list.sort((a, b) => (unitOrder.get(a) ?? 0) - (unitOrder.get(b) ?? 0));
      }
      return byLayer;
    };

    // Helper: lay out a flat set of boxes into clean bands (horizontal rows in TD/BT, columns in LR/RL)
    const layoutBoxGroup = (
      itemIds: string[],
      itemOrder: Map<string, number>,
      itemDims: Map<string, { width: number; height: number }>,
      groupEdges: Array<{ from: string; to: string; hasLabel?: boolean }>,
      dir: 'TD' | 'BT' | 'LR' | 'RL',
      opts: {
        maxCrossPx: number;
        maxPerRow: number;
        gapCross: number;
        gapMain: number;
        gapWrapped: number;
        padX: number;
        padY: number;
      }
    ): {
      positions: Map<string, { x: number; y: number }>;
      width: number;
      height: number;
    } => {
      const horiz = dir === 'LR' || dir === 'RL';
      const byLayer = computeLayeredOrder(itemIds, itemOrder, groupEdges);
      const layerKeys = Array.from(byLayer.keys()).sort((a, b) => a - b);

      interface Band {
        ids: string[];
        isWrap: boolean;
        hasLabeledOut: boolean;
      }
      const bands: Band[] = [];

      for (const lKey of layerKeys) {
        const members = byLayer.get(lKey) || [];
        const memberSet = new Set(members);
        const layerHasLabelOut = groupEdges.some(
          (e) => e.hasLabel && memberSet.has(e.from) && !memberSet.has(e.to)
        );
        let cur: string[] = [];
        let span = 0;
        let wrapIdx = 0;
        for (const id of members) {
          const d = itemDims.get(id)!;
          const sz = horiz ? d.height : d.width;
          const nextSpan = cur.length === 0 ? sz : span + opts.gapCross + sz;
          if (
            cur.length > 0 &&
            (cur.length >= opts.maxPerRow || nextSpan > opts.maxCrossPx)
          ) {
            bands.push({
              ids: cur,
              isWrap: wrapIdx > 0,
              hasLabeledOut: layerHasLabelOut,
            });
            wrapIdx += 1;
            cur = [id];
            span = sz;
          } else {
            cur.push(id);
            span = nextSpan;
          }
        }
        if (cur.length > 0) {
          bands.push({
            ids: cur,
            isWrap: wrapIdx > 0,
            hasLabeledOut: layerHasLabelOut,
          });
        }
      }

      if (dir === 'BT' || dir === 'RL') {
        bands.reverse();
      }

      const metrics = bands.map((b) => {
        let cross = 0;
        let main = 0;
        b.ids.forEach((id, idx) => {
          const d = itemDims.get(id)!;
          if (idx > 0) cross += opts.gapCross;
          cross += horiz ? d.height : d.width;
          main = Math.max(main, horiz ? d.width : d.height);
        });
        return { cross, main };
      });

      const maxCross = Math.max(120, ...metrics.map((m) => m.cross));
      const positions = new Map<string, { x: number; y: number }>();
      let mainCursor = horiz ? opts.padX : opts.padY;

      bands.forEach((band, bIdx) => {
        if (bIdx > 0) {
          const prevBand = bands[bIdx - 1];
          const extraLabelGap = !band.isWrap && prevBand.hasLabeledOut ? 22 : 0;
          mainCursor += (band.isWrap ? opts.gapWrapped : opts.gapMain) + extraLabelGap;
        }
        const { cross, main } = metrics[bIdx];
        let crossCursor =
          (horiz ? opts.padY : opts.padX) + Math.round((maxCross - cross) / 2);

        band.ids.forEach((id, idx) => {
          const d = itemDims.get(id)!;
          if (idx > 0) crossCursor += opts.gapCross;
          const x = horiz
            ? mainCursor + Math.round((main - d.width) / 2)
            : crossCursor;
          const y = horiz
            ? crossCursor
            : mainCursor + Math.round((main - d.height) / 2);
          positions.set(id, { x, y });
          crossCursor += horiz ? d.height : d.width;
        });
        mainCursor += main;
      });

      let maxR = opts.padX * 2 + 100;
      let maxB = opts.padY * 2 + 40;
      for (const id of itemIds) {
        const p = positions.get(id)!;
        const d = itemDims.get(id)!;
        maxR = Math.max(maxR, p.x + d.width + opts.padX);
        maxB = Math.max(maxB, p.y + d.height + opts.padY);
      }

      return { positions, width: Math.ceil(maxR), height: Math.ceil(maxB) };
    };

    // === COMPOUND SUBGRAPH-FIRST LAYOUT ===
    const SG_HEADER_H = 32;
    const SG_PAD_X = 18;
    const SG_PAD_TOP = 16;
    const SG_PAD_BOTTOM = 18;

    interface MacroUnit {
      unitId: string;
      kind: 'subgraph' | 'node';
      refId: string;
      order: number;
      width: number;
      height: number;
      localNodePositions?: Map<string, { x: number; y: number }>;
    }

    const macroUnits = new Map<string, MacroUnit>();
    const nodeToMacroUnit = new Map<string, string>();
    const sgToMacroUnit = new Map<string, string>();

    // 1. Lay out each subgraph internally as a clean self-contained box
    for (const sg of subgraphMeta.values()) {
      const members = Array.from(nodeMap.values()).filter(
        (n) => n.subgraphId === sg.id
      );
      if (members.length === 0) continue;

      const memberIds = members.map((m) => m.id);
      const memberSet = new Set(memberIds);
      const memberOrder = new Map(members.map((m) => [m.id, m.order]));
      const internalEdges = edges
        .filter(
          (e) =>
            !e.fromIsSubgraph &&
            !e.toIsSubgraph &&
            memberSet.has(e.from) &&
            memberSet.has(e.to)
        )
        .map((e) => ({ from: e.from, to: e.to, hasLabel: Boolean(e.label) }));

      const hasSkipToOutside =
        internalEdges.length > 0 &&
        edges.some(
          (e) =>
            !e.fromIsSubgraph &&
            memberSet.has(e.from) &&
            !memberSet.has(e.to)
        );

      const sgDir = sg.direction || direction;
      const innerLayout = layoutBoxGroup(
        memberIds,
        memberOrder,
        nodeDims,
        internalEdges,
        sgDir,
        {
          // Keep multi-node flat subgraphs (e.g. 6-service SaaS layer) in a compact 3-column grid
          // so the overall diagram stays ~750-860px wide and readable at ~100% scale.
          maxCrossPx: internalEdges.length === 0 ? 840 : 860,
          maxPerRow: internalEdges.length === 0 ? 3 : 3,
          gapCross: internalEdges.length === 0 ? 16 : 20,
          gapMain: internalEdges.some((e) => e.hasLabel) ? 62 : 46,
          gapWrapped: 18,
          padX: SG_PAD_X + (hasSkipToOutside ? 20 : 0),
          padY: SG_PAD_TOP,
        }
      );

      const titleMinW = measureVisualLineWidthPx(sg.title, 12.5) + 44;
      const boxWidth = Math.max(innerLayout.width, titleMinW);
      const extraCenterX = Math.round((boxWidth - innerLayout.width) / 2);
      const boxHeight = SG_HEADER_H + innerLayout.height + (SG_PAD_BOTTOM - SG_PAD_TOP);

      const shiftedLocal = new Map<string, { x: number; y: number }>();
      for (const [nId, p] of innerLayout.positions.entries()) {
        shiftedLocal.set(nId, {
          x: p.x + extraCenterX,
          y: p.y + SG_HEADER_H,
        });
      }

      const unitId = `sg:${sg.id}`;
      const minMemberOrder = Math.min(...members.map((m) => m.order));
      macroUnits.set(unitId, {
        unitId,
        kind: 'subgraph',
        refId: sg.id,
        order: minMemberOrder,
        width: boxWidth,
        height: boxHeight,
        localNodePositions: shiftedLocal,
      });
      sgToMacroUnit.set(sg.id, unitId);
      for (const mId of memberIds) {
        nodeToMacroUnit.set(mId, unitId);
      }
    }

    // 2. Register standalone top-level nodes as macro units
    for (const n of nodeMap.values()) {
      if (nodeToMacroUnit.has(n.id)) continue;
      const d = nodeDims.get(n.id)!;
      const unitId = `node:${n.id}`;
      macroUnits.set(unitId, {
        unitId,
        kind: 'node',
        refId: n.id,
        order: n.order,
        width: d.width,
        height: d.height,
      });
      nodeToMacroUnit.set(n.id, unitId);
    }

    // 3. Build macro edges between top-level units
    const resolveMacroUnit = (id: string, isSg?: boolean): string | undefined =>
      isSg ? sgToMacroUnit.get(id) : nodeToMacroUnit.get(id);

    const macroEdges: Array<{ from: string; to: string; hasLabel?: boolean }> = [];
    for (const e of edges) {
      const uFrom = resolveMacroUnit(e.from, e.fromIsSubgraph);
      const uTo = resolveMacroUnit(e.to, e.toIsSubgraph);
      if (uFrom && uTo && uFrom !== uTo) {
        macroEdges.push({ from: uFrom, to: uTo, hasLabel: Boolean(e.label) });
      }
    }

    const macroIds = Array.from(macroUnits.keys());
    const macroOrder = new Map(
      Array.from(macroUnits.values()).map((u) => [u.unitId, u.order])
    );
    const macroDims = new Map(
      Array.from(macroUnits.values()).map((u) => [
        u.unitId,
        { width: u.width, height: u.height },
      ])
    );

    const hasSubgraphs = sgToMacroUnit.size > 0;
    const macroLayout = layoutBoxGroup(
      macroIds,
      macroOrder,
      macroDims,
      macroEdges,
      direction,
      {
        maxCrossPx: hasSubgraphs ? 1560 : isHorizontal ? 760 : 940,
        maxPerRow: hasSubgraphs ? 4 : isHorizontal ? 7 : 5,
        gapCross: hasSubgraphs ? 36 : 26,
        gapMain: hasSubgraphs ? (isHorizontal ? 86 : 78) : isHorizontal ? 74 : 62,
        gapWrapped: hasSubgraphs ? 44 : 38,
        padX: 28,
        padY: 28,
      }
    );

    // 4. Materialize absolute coordinates for all subgraphs and nodes
    const positionedNodes: FlowchartNode[] = [];
    const subgraphs: FlowchartSubgraph[] = [];

    for (const unit of macroUnits.values()) {
      const pos = macroLayout.positions.get(unit.unitId)!;
      if (unit.kind === 'subgraph') {
        const sg = subgraphMeta.get(unit.refId)!;
        subgraphs.push({
          id: sg.id,
          title: sg.title,
          headerHeight: SG_HEADER_H,
          x: pos.x,
          y: pos.y,
          width: unit.width,
          height: unit.height,
        });
        for (const [nId, localPos] of unit.localNodePositions!.entries()) {
          const meta = nodeMap.get(nId)!;
          const d = nodeDims.get(nId)!;
          positionedNodes.push({
            id: nId,
            label: meta.label,
            lines: d.lines,
            shape: meta.shape,
            subgraphId: sg.id,
            x: pos.x + localPos.x,
            y: pos.y + localPos.y,
            width: d.width,
            height: d.height,
          });
        }
      } else {
        const meta = nodeMap.get(unit.refId)!;
        const d = nodeDims.get(unit.refId)!;
        positionedNodes.push({
          id: unit.refId,
          label: meta.label,
          lines: d.lines,
          shape: meta.shape,
          subgraphId: meta.subgraphId,
          x: pos.x,
          y: pos.y,
          width: d.width,
          height: d.height,
        });
      }
    }

    // 5. Orthogonal Elbow Routing with port distribution, obstacle clearance & collision-free labels
    const nodeBoxMap = new Map(positionedNodes.map((n) => [n.id, n]));
    const sgBoxMap = new Map(subgraphs.map((s) => [s.id, s]));
    const getEdgeEndpointBox = (id: string, isSg?: boolean) =>
      isSg ? sgBoxMap.get(id) : nodeBoxMap.get(id);

    const outGroups = new Map<string, number[]>();
    const inGroups = new Map<string, number[]>();

    edges.forEach((e, idx) => {
      const fb = getEdgeEndpointBox(e.from, e.fromIsSubgraph);
      const tb = getEdgeEndpointBox(e.to, e.toIsSubgraph);
      if (!fb || !tb) return;
      const fk = `${e.fromIsSubgraph ? 'sg' : 'n'}:${e.from}`;
      const tk = `${e.toIsSubgraph ? 'sg' : 'n'}:${e.to}`;
      if (!outGroups.has(fk)) outGroups.set(fk, []);
      outGroups.get(fk)!.push(idx);
      if (!inGroups.has(tk)) inGroups.set(tk, []);
      inGroups.get(tk)!.push(idx);
    });

    for (const list of outGroups.values()) {
      list.sort((a, b) => {
        const ta = getEdgeEndpointBox(edges[a].to, edges[a].toIsSubgraph)!;
        const tb = getEdgeEndpointBox(edges[b].to, edges[b].toIsSubgraph)!;
        return isHorizontal
          ? ta.y + ta.height / 2 - (tb.y + tb.height / 2)
          : ta.x + ta.width / 2 - (tb.x + tb.width / 2);
      });
    }
    for (const list of inGroups.values()) {
      list.sort((a, b) => {
        const fa = getEdgeEndpointBox(edges[a].from, edges[a].fromIsSubgraph)!;
        const fb = getEdgeEndpointBox(edges[b].from, edges[b].fromIsSubgraph)!;
        return isHorizontal
          ? fa.y + fa.height / 2 - (fb.y + fb.height / 2)
          : fa.x + fa.width / 2 - (fb.x + fb.width / 2);
      });
    }

    const computePortCoord = (
      start: number,
      span: number,
      slotIdx: number,
      slotCount: number
    ): number => {
      if (slotCount <= 1) return Math.round(start + span / 2);
      const margin = Math.min(36, Math.round(span * 0.22));
      const usable = Math.max(12, span - margin * 2);
      return Math.round(start + margin + (usable * slotIdx) / (slotCount - 1));
    };

    const placedLabelRects: Array<{ x: number; y: number; w: number; h: number }> = [];

    edges.forEach((e, idx) => {
      const fb = getEdgeEndpointBox(e.from, e.fromIsSubgraph);
      const tb = getEdgeEndpointBox(e.to, e.toIsSubgraph);
      if (!fb || !tb) return;

      const fk = `${e.fromIsSubgraph ? 'sg' : 'n'}:${e.from}`;
      const tk = `${e.toIsSubgraph ? 'sg' : 'n'}:${e.to}`;
      const outList = outGroups.get(fk) || [idx];
      const inList = inGroups.get(tk) || [idx];
      const outSlot = outList.indexOf(idx);
      const inSlot = inList.indexOf(idx);

      if (e.from === e.to && !e.fromIsSubgraph && !e.toIsSubgraph) {
        const rx = fb.x + fb.width;
        const cy = fb.y + fb.height / 2;
        e.waypoints = [
          { x: rx, y: cy - 8 },
          { x: rx + 26, y: cy - 8 },
          { x: rx + 26, y: cy + 8 },
          { x: rx, y: cy + 8 },
        ];
        e.labelPos = { x: rx + 34, y: cy };
        return;
      }

      if (isHorizontal) {
        const forward = tb.x + tb.width / 2 >= fb.x + fb.width / 2;
        const x1 = forward ? fb.x + fb.width : fb.x;
        const x2 = forward ? tb.x : tb.x + tb.width;
        let y1 = computePortCoord(fb.y, fb.height, outSlot, outList.length);
        let y2 = computePortCoord(tb.y, tb.height, inSlot, inList.length);
        if (e.toIsSubgraph && y1 >= tb.y + 40 && y1 <= tb.y + tb.height - 20) {
          y2 = y1;
        } else if (e.fromIsSubgraph && y2 >= fb.y + 40 && y2 <= fb.y + fb.height - 20) {
          y1 = y2;
        }

        if (Math.abs(y1 - y2) <= 3) {
          e.waypoints = [
            { x: x1, y: y1 },
            { x: x2, y: y1 },
          ];
          e.labelPos = { x: Math.round((x1 + x2) / 2), y: y1 - 12 };
        } else {
          const stagger = ((idx % 3) - 1) * 8;
          const midX = Math.round((x1 + x2) / 2) + stagger;
          e.waypoints = [
            { x: x1, y: y1 },
            { x: midX, y: y1 },
            { x: midX, y: y2 },
            { x: x2, y: y2 },
          ];
          e.labelPos = { x: midX, y: Math.round((y1 + y2) / 2) };
        }
      } else {
        const downward = tb.y + tb.height / 2 >= fb.y + fb.height / 2;
        const y1 = downward ? fb.y + fb.height : fb.y;
        const y2 = downward ? tb.y : tb.y + tb.height;
        let x1 = computePortCoord(fb.x, fb.width, outSlot, outList.length);
        let x2 = computePortCoord(tb.x, tb.width, inSlot, inList.length);

        if (e.toIsSubgraph && x1 >= tb.x + 28 && x1 <= tb.x + tb.width - 28) {
          x2 = x1;
        } else if (e.fromIsSubgraph && x2 >= fb.x + 28 && x2 <= fb.x + fb.width - 28) {
          x1 = x2;
        }

        const minY = Math.min(y1, y2);
        const maxY = Math.max(y1, y2);

        const blockingNodes = positionedNodes.filter(
          (n) =>
            n.id !== e.from &&
            n.id !== e.to &&
            n.y + n.height > minY + 4 &&
            n.y < maxY - 4 &&
            x1 > n.x - 10 &&
            x1 < n.x + n.width + 10
        );

        if (blockingNodes.length > 0 && downward) {
          const obsMinX = Math.min(...blockingNodes.map((n) => n.x));
          const obsMaxX = Math.max(...blockingNodes.map((n) => n.x + n.width));
          const obsBottom = Math.max(...blockingNodes.map((n) => n.y + n.height));
          const srcSgId = !e.fromIsSubgraph ? nodeMap.get(e.from)?.subgraphId : undefined;
          const dstSgId = !e.toIsSubgraph ? nodeMap.get(e.to)?.subgraphId : undefined;
          const srcSgBox = srcSgId ? sgBoxMap.get(srcSgId) : undefined;
          const dstSgBox = dstSgId && dstSgId !== srcSgId ? sgBoxMap.get(dstSgId) : undefined;

          const goLeft = x2 <= (obsMinX + obsMaxX) / 2;
          const xClear = goLeft
            ? Math.min(obsMinX - 18, srcSgBox ? srcSgBox.x + 12 : obsMinX - 18)
            : Math.max(obsMaxX + 18, srcSgBox ? srcSgBox.x + srcSgBox.width - 12 : obsMaxX + 18);
          const yStepOut = y1 + 14;
          const channelTop = srcSgBox && srcSgId !== dstSgId ? srcSgBox.y + srcSgBox.height : obsBottom;
          const channelBottom = dstSgBox ? dstSgBox.y : y2;
          let gutterY: number;
          if (channelBottom > channelTop + 16) {
            gutterY = Math.round((channelTop + channelBottom) / 2);
          } else {
            const gutterTop = Math.max(obsBottom + 14, y1 + 24);
            gutterY =
              y2 > gutterTop + 18
                ? Math.round((gutterTop + y2) / 2)
                : Math.round(y2 - 18);
          }

          e.waypoints = [
            { x: x1, y: y1 },
            { x: x1, y: yStepOut },
            { x: xClear, y: yStepOut },
            { x: xClear, y: gutterY },
            { x: x2, y: gutterY },
            { x: x2, y: y2 },
          ];
          e.labelPos = {
            x: Math.round((xClear + x2) / 2),
            y: gutterY,
          };
        } else if (Math.abs(x1 - x2) <= 3) {
          const srcSg = !e.fromIsSubgraph ? nodeMap.get(e.from)?.subgraphId : undefined;
          const dstSg = !e.toIsSubgraph ? nodeMap.get(e.to)?.subgraphId : undefined;
          const srcBox = srcSg ? sgBoxMap.get(srcSg) : undefined;
          const dstBox = dstSg && dstSg !== srcSg ? sgBoxMap.get(dstSg) : undefined;
          let lblY = Math.round((y1 + y2) / 2);
          if (downward && srcBox && dstBox && dstBox.y > srcBox.y + srcBox.height + 14) {
            lblY = Math.round((srcBox.y + srcBox.height + dstBox.y) / 2);
          } else if (downward && e.fromIsSubgraph && dstBox && dstBox.y > y1 + 14) {
            lblY = Math.round((y1 + dstBox.y) / 2);
          } else if (downward && srcBox && e.toIsSubgraph && y2 > srcBox.y + srcBox.height + 14) {
            lblY = Math.round((srcBox.y + srcBox.height + y2) / 2);
          }
          e.waypoints = [
            { x: x1, y: y1 },
            { x: x1, y: y2 },
          ];
          e.labelPos = { x: x1, y: lblY };
        } else {
          const srcSg = !e.fromIsSubgraph ? nodeMap.get(e.from)?.subgraphId : undefined;
          const dstSg = !e.toIsSubgraph ? nodeMap.get(e.to)?.subgraphId : undefined;
          const srcBox = srcSg ? sgBoxMap.get(srcSg) : undefined;
          const dstBox = dstSg && dstSg !== srcSg ? sgBoxMap.get(dstSg) : undefined;
          let midY = Math.round((y1 + y2) / 2);
          if (downward && srcBox && dstBox && dstBox.y > srcBox.y + srcBox.height + 16) {
            midY = Math.round((srcBox.y + srcBox.height + dstBox.y) / 2);
          } else if (downward && srcBox && srcSg !== dstSg && srcBox.y + srcBox.height < y2 - 12) {
            midY = Math.round((srcBox.y + srcBox.height + y2) / 2);
          } else if (downward && dstBox && srcSg !== dstSg && dstBox.y > y1 + 12) {
            midY = Math.round((y1 + dstBox.y) / 2);
          }
          const stagger = outList.length > 1 ? (outSlot - (outList.length - 1) / 2) * 10 : 0;
          midY = Math.max(minY + 14, Math.min(maxY - 14, Math.round(midY + stagger)));

          e.waypoints = [
            { x: x1, y: y1 },
            { x: x1, y: midY },
            { x: x2, y: midY },
            { x: x2, y: y2 },
          ];
          e.labelPos = {
            x: Math.round((x1 + x2) / 2),
            y: midY,
          };
        }
      }

      if (e.labelPos && e.labelLines && e.labelLines.length > 0) {
        const lw =
          Math.max(...e.labelLines.map((l) => measureVisualLineWidthPx(l, 11.5))) + 18;
        const lh = e.labelLines.length * 15 + 10;
        let attempts = 0;
        while (attempts < 4) {
          const hit = placedLabelRects.find(
            (r) =>
              Math.abs(r.x - e.labelPos!.x) < (r.w + lw) / 2 + 6 &&
              Math.abs(r.y - e.labelPos!.y) < (r.h + lh) / 2 + 4
          );
          if (!hit) break;
          e.labelPos.y += lh + 6;
          attempts += 1;
        }
        placedLabelRects.push({ x: e.labelPos.x, y: e.labelPos.y, w: lw, h: lh });
      }
    });

    let maxRight = macroLayout.width;
    let maxBottom = macroLayout.height;
    for (const e of edges) {
      for (const pt of e.waypoints || []) {
        maxRight = Math.max(maxRight, pt.x + 28);
        maxBottom = Math.max(maxBottom, pt.y + 24);
      }
      if (e.labelPos && e.labelLines) {
        const lw =
          Math.max(...e.labelLines.map((l) => measureVisualLineWidthPx(l, 11.5))) + 24;
        maxRight = Math.max(maxRight, e.labelPos.x + lw / 2 + 16);
        maxBottom = Math.max(maxBottom, e.labelPos.y + e.labelLines.length * 10 + 18);
      }
    }

    return {
      kind: 'flowchart',
      direction,
      width: Math.ceil(maxRight),
      height: Math.ceil(maxBottom),
      nodes: positionedNodes,
      edges,
      subgraphs,
    };
  }

  // 2. Sequence Diagram
  if (/^sequenceDiagram$/i.test(header)) {
    const actorIds: string[] = [];
    const actorLabels = new Map<string, string>();
    const rawMsgs: Array<{
      from: string;
      to: string;
      text: string;
      dashed: boolean;
    }> = [];

    const ensureActor = (rawId: string, label?: string) => {
      const id = decodeMermaidLabelText(rawId);
      const cleanLabel = label ? decodeMermaidLabelText(label) : undefined;
      if (!actorLabels.has(id)) {
        actorIds.push(id);
        actorLabels.set(id, cleanLabel || id);
      } else if (cleanLabel) {
        actorLabels.set(id, cleanLabel);
      }
      return id;
    };

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].replace(/;$/, '').trim();
      if (
        /^(?:autonumber|activate|deactivate|loop|alt|else|opt|par|and|critical|break|rect|end|note)\b/i.test(
          line
        )
      ) {
        continue;
      }
      const pMatch = line.match(
        /^(?:participant|actor)\s+("[^"]+"|[A-Za-z0-9_\u4e00-\u9fff.-]+)(?:\s+as\s+(.+))?$/i
      );
      if (pMatch) {
        ensureActor(pMatch[1], pMatch[2]?.trim());
        continue;
      }
      const mMatch = line.match(
        /^("[^"]+"|[A-Za-z0-9_\u4e00-\u9fff.-]+?)\s*(-->>|->>|--\)|-\)|--x|-x|-->|->)\s*("[^"]+"|[A-Za-z0-9_\u4e00-\u9fff.-]+)\s*:\s*(.*)$/
      );
      if (mMatch) {
        const fromId = ensureActor(mMatch[1]);
        const toId = ensureActor(mMatch[3]);
        rawMsgs.push({
          from: fromId,
          to: toId,
          text: decodeMermaidLabelText(mMatch[4]),
          dashed: mMatch[2].startsWith('--'),
        });
      }
    }

    if (actorIds.length === 0) return null;

    const actorBoxes = actorIds.map((id) => {
      const label = actorLabels.get(id) || id;
      const linesWrapped = splitAndWrapMermaidLines(label, 168, 12.5);
      const maxW = Math.max(
        64,
        ...linesWrapped.map((l) => measureVisualLineWidthPx(l, 12.5))
      );
      return {
        id,
        label,
        lines: linesWrapped,
        width: Math.max(104, maxW + 28),
        height: Math.max(36, linesWrapped.length * 18 + 16),
      };
    });

    const headerHeight = Math.max(38, ...actorBoxes.map((a) => a.height));

    // Dynamic actor spacing so neither actor boxes nor message texts between adjacent columns get crushed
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
          minDist = Math.max(
            minDist,
            Math.min(280, measureVisualLineWidthPx(msg.text, 12) + 48)
          );
        }
      }
      gapBetweenActors.push(Math.max(152, Math.round(minDist)));
    }

    const actors: SequenceActor[] = [];
    let cursorX = Math.round(actorBoxes[0].width / 2 + 32);
    actorBoxes.forEach((box, idx) => {
      if (idx > 0) {
        cursorX += gapBetweenActors[idx - 1];
      }
      actors.push({
        ...box,
        x: cursorX,
      });
    });

    const firstMsgY = 20 + headerHeight + 38;
    const msgRowGap = 50;
    const messages: SequenceMessage[] = rawMsgs.map((m, idx) => ({
      ...m,
      y: firstMsgY + idx * msgRowGap,
    }));

    const lastActor = actors[actors.length - 1];
    const hasSelfLoop = rawMsgs.some((m) => m.from === m.to);
    const rightTail = Math.round(lastActor.width / 2 + (hasSelfLoop ? 110 : 36));
    const width = Math.max(340, lastActor.x + rightTail);
    const height = Math.max(
      160,
      firstMsgY + Math.max(0, messages.length - 1) * msgRowGap + headerHeight + 54
    );

    return {
      kind: 'sequence',
      width,
      height,
      headerHeight,
      actors,
      messages,
    };
  }

  return (
    parseMermaidExtended(source, lines, header, frontmatterTitle) ??
    parseMermaidOfficialExtra(source, lines, header, frontmatterTitle)
  );
}

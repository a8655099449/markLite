import {
  parseMermaidExtended,
  type MermaidExtendedModel,
} from './mermaidExtended';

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
  label?: string;
  labelLines?: string[];
  dashed: boolean;
  thick?: boolean;
  bidirectional?: boolean;
  arrowEnd?: boolean;
}

export interface FlowchartSubgraph {
  id: string;
  title: string;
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
  | MermaidExtendedModel;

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
      if (measureVisualLineWidthPx(candidate, fontSize) <= maxVisualPx) {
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
  const arrowRegex =
    /<-->|<-\.->|<==>|-->\s*\|([^|]*)\||-\.->\s*\|([^|]*)\||==>\s*\|([^|]*)\||---\s*\|([^|]*)\||--\s+([^-\n][^>\n]*?)\s+-->|-\.\s+([^.\n]+?)\s+\.->|==\s+([^=\n]+?)\s+==>|-->|-\.->|==>|---|-\.-|===/g;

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
    const rawLabel = (
      m[1] ??
      m[2] ??
      m[3] ??
      m[4] ??
      m[5] ??
      m[6] ??
      m[7] ??
      ''
    ).trim();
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
    const subgraphMeta = new Map<string, { id: string; title: string; order: number }>();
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
      // Do not allow subgraph IDs themselves to overwrite inner nodes unless explicitly referenced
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

      // Ignore styling / linkStyle / classDef / class / click / direction directives
      if (
        /^(?:classDef|class|style|linkStyle|click|direction)\s+/i.test(line)
      ) {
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
            labelLines: lbl ? splitAndWrapMermaidLines(lbl, 168, 11.5) : undefined,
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
              // If an edge connects to a subgraph ID directly, keep it safe if node exists or create proxy
              edges.push({
                from: fromId,
                to: toId,
                label: arrow.label,
                labelLines: arrow.label
                  ? splitAndWrapMermaidLines(arrow.label, 168, 11.5)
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

    // Remove accidental proxy nodes that match a subgraph ID if that subgraph already has real child nodes
    for (const sgId of subgraphMeta.keys()) {
      const hasMembers = Array.from(nodeMap.values()).some(
        (n) => n.subgraphId === sgId && n.id !== sgId
      );
      if (hasMembers && nodeMap.has(sgId) && !nodeMap.get(sgId)!.hasExplicitLabel) {
        const firstMember = Array.from(nodeMap.values()).find(
          (n) => n.subgraphId === sgId && n.id !== sgId
        );
        if (firstMember) {
          for (const e of edges) {
            if (e.from === sgId) e.from = firstMember.id;
            if (e.to === sgId) e.to = firstMember.id;
          }
          nodeMap.delete(sgId);
        }
      }
    }

    if (nodeMap.size === 0) return null;

    // Precompute lines & dimensions for every node
    const nodeDims = new Map<
      string,
      { lines: string[]; width: number; height: number }
    >();
    for (const [id, meta] of nodeMap.entries()) {
      const linesWrapped = splitAndWrapMermaidLines(meta.label, 224, 13);
      const dims = computeNodeDimensions(linesWrapped, meta.shape);
      nodeDims.set(id, { lines: linesWrapped, ...dims });
    }

    // Cycle-safe longest-path DAG layering
    const ids = Array.from(nodeMap.keys());
    const adj = new Map<string, string[]>(ids.map((id) => [id, []]));
    const inDeg = new Map<string, number>(ids.map((id) => [id, 0]));
    for (const e of edges) {
      if (e.from === e.to) continue;
      if (!adj.has(e.from) || !adj.has(e.to)) continue;
      adj.get(e.from)!.push(e.to);
      inDeg.set(e.to, (inDeg.get(e.to) || 0) + 1);
    }

    const layer = new Map<string, number>(ids.map((id) => [id, 0]));
    const remaining = new Set<string>(ids);
    const topoOrder: string[] = [];

    while (remaining.size > 0) {
      const roots = Array.from(remaining).filter((id) => (inDeg.get(id) || 0) <= 0);
      const pick =
        roots.length > 0
          ? roots
          : [
              Array.from(remaining).sort(
                (a, b) => (nodeMap.get(a)?.order || 0) - (nodeMap.get(b)?.order || 0)
              )[0],
            ];
      for (const u of pick) {
        if (!remaining.has(u)) continue;
        remaining.delete(u);
        topoOrder.push(u);
        const uLayer = layer.get(u) || 0;
        for (const v of adj.get(u) || []) {
          if (!remaining.has(v)) continue;
          layer.set(v, Math.max(layer.get(v) || 0, uLayer + 1));
          inDeg.set(v, (inDeg.get(v) || 1) - 1);
        }
      }
    }

    // Group nodes by logical layer, sorted by subgraph order + barycenter/declaration order
    const rawLayers = new Map<number, string[]>();
    for (const id of ids) {
      const l = layer.get(id) || 0;
      const list = rawLayers.get(l) || [];
      list.push(id);
      rawLayers.set(l, list);
    }

    const sortedLayerKeys = Array.from(rawLayers.keys()).sort((a, b) => a - b);

    // Split ultra-wide parallel layers in TD/BT mode into balanced visual rows (max ~920px or 5 nodes per row)
    // while keeping nodes belonging to the same subgraph contiguous!
    interface VisualBand {
      nodeIds: string[];
      logicalLayer: number;
      isWrappedContinuation: boolean;
      hasSubgraphChangeFromPrevBand: boolean;
    }
    const visualBands: VisualBand[] = [];
    const maxCrossPx = isHorizontal ? 760 : 940;
    const maxNodesPerBand = isHorizontal ? 7 : 5;
    const gapCross = isHorizontal ? 24 : 26;
    const subgraphExtraGap = 44;

    for (const lKey of sortedLayerKeys) {
      const group = (rawLayers.get(lKey) || []).slice();
      group.sort((a, b) => {
        const sgA = nodeMap.get(a)?.subgraphId;
        const sgB = nodeMap.get(b)?.subgraphId;
        const sgOrdA = sgA !== undefined ? (subgraphMeta.get(sgA)?.order ?? 999) : 999;
        const sgOrdB = sgB !== undefined ? (subgraphMeta.get(sgB)?.order ?? 999) : 999;
        if (sgOrdA !== sgOrdB) return sgOrdA - sgOrdB;
        return (nodeMap.get(a)?.order || 0) - (nodeMap.get(b)?.order || 0);
      });

      // Partition layer into contiguous subgraph chunks so a subgraph never starts mid-row and wraps across another subgraph's X range
      const sgChunks: Array<{ sgId: string | undefined; ids: string[]; totalSpan: number }> = [];
      for (const id of group) {
        const sgId = nodeMap.get(id)?.subgraphId;
        const dim = nodeDims.get(id)!;
        const itemSpan = isHorizontal ? dim.height : dim.width;
        const lastChunk = sgChunks[sgChunks.length - 1];
        if (lastChunk && lastChunk.sgId === sgId) {
          lastChunk.ids.push(id);
          lastChunk.totalSpan += gapCross + itemSpan;
        } else {
          sgChunks.push({ sgId, ids: [id], totalSpan: itemSpan });
        }
      }

      let currentBand: string[] = [];
      let currentSpan = 0;
      let bandIdxInLayer = 0;
      let prevBandLastSg: string | undefined = undefined;

      const flushBand = () => {
        if (currentBand.length === 0) return;
        const firstSg = nodeMap.get(currentBand[0])?.subgraphId;
        const sgChangedFromPrev =
          bandIdxInLayer > 0 &&
          (firstSg !== undefined || prevBandLastSg !== undefined);
        visualBands.push({
          nodeIds: currentBand,
          logicalLayer: lKey,
          isWrappedContinuation: bandIdxInLayer > 0,
          hasSubgraphChangeFromPrevBand: sgChangedFromPrev && firstSg !== prevBandLastSg,
        });
        prevBandLastSg = nodeMap.get(currentBand[currentBand.length - 1])?.subgraphId;
        bandIdxInLayer += 1;
        currentBand = [];
        currentSpan = 0;
      };

      for (const chunk of sgChunks) {
        // If currentBand already has nodes from a different subgraph, only share the row if the ENTIRE chunk fits cleanly on this row
        if (currentBand.length > 0) {
          const canFitWholeChunkAlongside =
            currentBand.length + chunk.ids.length <= maxNodesPerBand &&
            currentSpan + subgraphExtraGap + chunk.totalSpan <= maxCrossPx;
          if (!canFitWholeChunkAlongside) {
            flushBand();
          }
        }

        for (const id of chunk.ids) {
          const dim = nodeDims.get(id)!;
          const itemSpan = isHorizontal ? dim.height : dim.width;
          const prevId = currentBand[currentBand.length - 1];
          const sgChanged =
            prevId !== undefined &&
            nodeMap.get(prevId)?.subgraphId !== nodeMap.get(id)?.subgraphId;
          const gap =
            currentBand.length === 0
              ? 0
              : gapCross + (sgChanged ? subgraphExtraGap : 0);

          if (
            currentBand.length > 0 &&
            (currentBand.length >= maxNodesPerBand ||
              currentSpan + gap + itemSpan > maxCrossPx)
          ) {
            flushBand();
            currentBand.push(id);
            currentSpan = itemSpan;
          } else {
            currentBand.push(id);
            currentSpan += gap + itemSpan;
          }
        }
      }
      flushBand();
    }

    if (direction === 'BT' || direction === 'RL') {
      visualBands.reverse();
    }

    const hasEdgeLabels = edges.some((e) => Boolean(e.label));
    const hasSubgraphs = subgraphMeta.size > 0;
    const gapMainNormal =
      (isHorizontal ? 78 : 68) +
      (hasEdgeLabels ? 24 : 0) +
      (hasSubgraphs ? 30 : 0);
    const gapMainWrappedSameSg = isHorizontal ? 44 : 38;
    const gapMainWrappedNewSg = isHorizontal ? 68 : 66;
    const outerPadX = hasSubgraphs ? 38 : 28;
    const outerPadY = hasSubgraphs ? 44 : 28;

    // Measure each band's cross span and main thickness using REAL per-node dimensions
    const bandMetrics = visualBands.map((band) => {
      let crossSpan = 0;
      let mainSpan = 0;
      band.nodeIds.forEach((id, idx) => {
        const d = nodeDims.get(id)!;
        const prevId = idx > 0 ? band.nodeIds[idx - 1] : undefined;
        const sgChanged =
          prevId !== undefined &&
          nodeMap.get(prevId)?.subgraphId !== nodeMap.get(id)?.subgraphId;
        if (idx > 0) {
          crossSpan += gapCross + (sgChanged ? subgraphExtraGap : 0);
        }
        crossSpan += isHorizontal ? d.height : d.width;
        mainSpan = Math.max(mainSpan, isHorizontal ? d.width : d.height);
      });
      return { crossSpan, mainSpan };
    });

    const maxBandCrossSpan = Math.max(
      180,
      ...bandMetrics.map((m) => m.crossSpan)
    );

    const positionedNodes: FlowchartNode[] = [];
    let mainCursor = outerPadY;
    if (isHorizontal) {
      mainCursor = outerPadX;
    }

    visualBands.forEach((band, bIdx) => {
      if (bIdx > 0) {
        mainCursor += band.isWrappedContinuation
          ? band.hasSubgraphChangeFromPrevBand
            ? gapMainWrappedNewSg
            : gapMainWrappedSameSg
          : gapMainNormal;
      }
      const { crossSpan, mainSpan } = bandMetrics[bIdx];
      let crossCursor =
        (isHorizontal ? outerPadY : outerPadX) +
        (maxBandCrossSpan - crossSpan) / 2;

      band.nodeIds.forEach((id, idx) => {
        const meta = nodeMap.get(id)!;
        const d = nodeDims.get(id)!;
        if (idx > 0) {
          const prevId = band.nodeIds[idx - 1];
          const sgChanged =
            nodeMap.get(prevId)?.subgraphId !== meta.subgraphId;
          crossCursor += gapCross + (sgChanged ? subgraphExtraGap : 0);
        }

        const x = isHorizontal
          ? mainCursor + (mainSpan - d.width) / 2
          : crossCursor;
        const y = isHorizontal
          ? crossCursor
          : mainCursor + (mainSpan - d.height) / 2;

        positionedNodes.push({
          id,
          label: meta.label,
          lines: d.lines,
          shape: meta.shape,
          subgraphId: meta.subgraphId,
          x: Math.round(x),
          y: Math.round(y),
          width: d.width,
          height: d.height,
        });

        crossCursor += isHorizontal ? d.height : d.width;
      });

      mainCursor += mainSpan;
    });

    // Compute subgraph bounding boxes around member nodes
    const subgraphs: FlowchartSubgraph[] = [];
    for (const sg of subgraphMeta.values()) {
      const members = positionedNodes.filter((n) => n.subgraphId === sg.id);
      if (members.length === 0) continue;
      const minX = Math.min(...members.map((n) => n.x)) - 16;
      const minY = Math.min(...members.map((n) => n.y)) - 32;
      const maxX = Math.max(...members.map((n) => n.x + n.width)) + 16;
      const maxY = Math.max(...members.map((n) => n.y + n.height)) + 14;
      const titleMinW = measureVisualLineWidthPx(sg.title, 12) + 32;
      subgraphs.push({
        id: sg.id,
        title: sg.title,
        x: minX,
        y: minY,
        width: Math.max(maxX - minX, titleMinW),
        height: maxY - minY,
      });
    }

    // Normalize coordinates if any subgraph header extended into negative space
    const globalMinX = Math.min(
      ...positionedNodes.map((n) => n.x),
      ...(subgraphs.length > 0 ? subgraphs.map((s) => s.x) : [outerPadX])
    );
    const globalMinY = Math.min(
      ...positionedNodes.map((n) => n.y),
      ...(subgraphs.length > 0 ? subgraphs.map((s) => s.y) : [outerPadY])
    );
    const shiftX = globalMinX < 20 ? 20 - globalMinX : 0;
    const shiftY = globalMinY < 20 ? 20 - globalMinY : 0;
    if (shiftX !== 0 || shiftY !== 0) {
      for (const n of positionedNodes) {
        n.x += shiftX;
        n.y += shiftY;
      }
      for (const s of subgraphs) {
        s.x += shiftX;
        s.y += shiftY;
      }
    }

    const maxRight = Math.max(
      220,
      ...positionedNodes.map((n) => n.x + n.width),
      ...subgraphs.map((s) => s.x + s.width)
    );
    const maxBottom = Math.max(
      110,
      ...positionedNodes.map((n) => n.y + n.height),
      ...subgraphs.map((s) => s.y + s.height)
    );

    return {
      kind: 'flowchart',
      direction,
      width: Math.ceil(maxRight + 24),
      height: Math.ceil(maxBottom + 24),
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

  return parseMermaidExtended(source, lines, header, frontmatterTitle);
}

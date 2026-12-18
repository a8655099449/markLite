export interface FlowchartNode {
  id: string;
  label: string;
  shape: 'rect' | 'round' | 'diamond' | 'circle';
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FlowchartEdge {
  from: string;
  to: string;
  label?: string;
  dashed: boolean;
}

export interface SequenceActor {
  id: string;
  label: string;
  x: number;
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
      direction: 'TD' | 'LR';
      width: number;
      height: number;
      nodes: FlowchartNode[];
      edges: FlowchartEdge[];
    }
  | {
      kind: 'sequence';
      width: number;
      height: number;
      actors: SequenceActor[];
      messages: SequenceMessage[];
    };

function parseFlowNodeSpec(raw: string): {
  id: string;
  label: string;
  shape: FlowchartNode['shape'];
} {
  const t = raw.trim();
  const diamond = t.match(/^([A-Za-z0-9_-]+)\{(.+?)\}$/);
  if (diamond) return { id: diamond[1], label: diamond[2].trim(), shape: 'diamond' };

  const circle = t.match(/^([A-Za-z0-9_-]+)\(\((.+?)\)\)$/);
  if (circle) return { id: circle[1], label: circle[2].trim(), shape: 'circle' };

  const round = t.match(/^([A-Za-z0-9_-]+)\((.+?)\)$/);
  if (round) return { id: round[1], label: round[2].trim(), shape: 'round' };

  const rect = t.match(/^([A-Za-z0-9_-]+)\[(.+?)\]$/);
  if (rect) return { id: rect[1], label: rect[2].trim(), shape: 'rect' };

  const idOnly = t.match(/^([A-Za-z0-9_-]+)$/);
  if (idOnly) return { id: idOnly[1], label: idOnly[1], shape: 'rect' };

  return { id: t, label: t, shape: 'rect' };
}

export function parseMermaidLight(source: string): MermaidModel | null {
  const lines = source
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('%%'));

  if (lines.length === 0) return null;

  const header = lines[0];

  // 1. Flowchart / Graph
  const flowMatch = header.match(/^(?:flowchart|graph)\s+(TD|TB|LR|RL)$/i);
  if (flowMatch) {
    const dirUpper = flowMatch[1].toUpperCase();
    const direction: 'TD' | 'LR' = dirUpper === 'LR' || dirUpper === 'RL' ? 'LR' : 'TD';

    const nodeMap = new Map<string, { id: string; label: string; shape: FlowchartNode['shape'] }>();
    const edges: FlowchartEdge[] = [];

    const ensureNode = (specRaw: string): string => {
      const spec = parseFlowNodeSpec(specRaw);
      const prev = nodeMap.get(spec.id);
      if (!prev || (prev.label === prev.id && spec.label !== spec.id)) {
        nodeMap.set(spec.id, spec);
      }
      return spec.id;
    };

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].replace(/;$/, '');
      if (line.startsWith('subgraph') || line === 'end') continue;

      const edgeMatch = line.match(
        /^(.+?)\s*(-->\s*\|([^|]+?)\||-\.->\s*\|([^|]+?)\||==>\s*\|([^|]+?)\||--\|([^|]+?)\|-->|--\s+([^>-]+?)\s+-->|-->|-.->|==>)\s*(.+)$/
      );
      if (edgeMatch) {
        const fromId = ensureNode(edgeMatch[1]);
        const arrow = edgeMatch[2];
        const edgeLabel =
          (
            edgeMatch[3] ||
            edgeMatch[4] ||
            edgeMatch[5] ||
            edgeMatch[6] ||
            edgeMatch[7] ||
            ''
          ).trim() || undefined;
        const toId = ensureNode(edgeMatch[8]);
        edges.push({
          from: fromId,
          to: toId,
          label: edgeLabel,
          dashed: arrow.includes('-.->'),
        });
      } else if (/^[A-Za-z0-9_-]+(?:\[|\(|\{)/.test(line)) {
        ensureNode(line);
      }
    }

    if (nodeMap.size === 0) return null;

    // Topological layer assignment (Kahn / longest-path BFS)
    const ids = Array.from(nodeMap.keys());
    const inDeg = new Map<string, number>(ids.map((id) => [id, 0]));
    const adj = new Map<string, string[]>(ids.map((id) => [id, []]));
    for (const e of edges) {
      adj.get(e.from)?.push(e.to);
      inDeg.set(e.to, (inDeg.get(e.to) || 0) + 1);
    }

    const layer = new Map<string, number>(ids.map((id) => [id, 0]));
    const queue = ids.filter((id) => (inDeg.get(id) || 0) === 0);
    if (queue.length === 0 && ids.length > 0) queue.push(ids[0]);

    const visited = new Set<string>();
    let qi = 0;
    while (qi < queue.length) {
      const u = queue[qi++];
      visited.add(u);
      const uLayer = layer.get(u) || 0;
      for (const v of adj.get(u) || []) {
        if (!visited.has(v)) {
          layer.set(v, Math.max(layer.get(v) || 0, uLayer + 1));
          const nextDeg = (inDeg.get(v) || 1) - 1;
          inDeg.set(v, nextDeg);
          if (nextDeg <= 0) queue.push(v);
        }
      }
    }

    const byLayer = new Map<number, string[]>();
    for (const id of ids) {
      const l = layer.get(id) || 0;
      const arr = byLayer.get(l) || [];
      arr.push(id);
      byLayer.set(l, arr);
    }

    const nodeWidth = 128;
    const nodeHeight = 42;
    const gapMain = direction === 'LR' ? 66 : 52;
    const gapCross = direction === 'LR' ? 28 : 34;
    const pad = 24;

    const layerNums = Array.from(byLayer.keys()).sort((a, b) => a - b);
    const maxPerLayer = Math.max(1, ...layerNums.map((l) => (byLayer.get(l) || []).length));

    const positionedNodes: FlowchartNode[] = [];
    for (const l of layerNums) {
      const group = byLayer.get(l) || [];
      const totalCross =
        group.length * (direction === 'LR' ? nodeHeight : nodeWidth) +
        Math.max(0, group.length - 1) * gapCross;
      const maxCross =
        maxPerLayer * (direction === 'LR' ? nodeHeight : nodeWidth) +
        Math.max(0, maxPerLayer - 1) * gapCross;
      const crossStart = pad + (maxCross - totalCross) / 2;

      group.forEach((id, idx) => {
        const meta = nodeMap.get(id)!;
        const w = Math.max(nodeWidth, Math.min(200, meta.label.length * 10 + 30));
        const x =
          direction === 'LR'
            ? pad + l * (nodeWidth + gapMain)
            : crossStart + idx * (nodeWidth + gapCross);
        const y =
          direction === 'LR'
            ? crossStart + idx * (nodeHeight + gapCross)
            : pad + l * (nodeHeight + gapMain);
        positionedNodes.push({
          id,
          label: meta.label,
          shape: meta.shape,
          x,
          y,
          width: w,
          height: nodeHeight,
        });
      });
    }

    const width =
      Math.max(...positionedNodes.map((n) => n.x + n.width), 240) + pad;
    const height =
      Math.max(...positionedNodes.map((n) => n.y + n.height), 120) + pad;

    return {
      kind: 'flowchart',
      direction,
      width,
      height,
      nodes: positionedNodes,
      edges,
    };
  }

  // 2. Sequence Diagram
  if (/^sequenceDiagram$/i.test(header)) {
    const actorIds: string[] = [];
    const actorLabels = new Map<string, string>();
    const rawMsgs: Array<{ from: string; to: string; text: string; dashed: boolean }> = [];

    const ensureActor = (id: string, label?: string) => {
      if (!actorLabels.has(id)) {
        actorIds.push(id);
        actorLabels.set(id, label || id);
      } else if (label) {
        actorLabels.set(id, label);
      }
    };

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i];
      const pMatch = line.match(/^participant\s+([A-Za-z0-9_-]+)(?:\s+as\s+(.+))?$/i);
      if (pMatch) {
        ensureActor(pMatch[1], pMatch[2]?.trim());
        continue;
      }
      const mMatch = line.match(
        /^([A-Za-z0-9_-]+?)\s*(-->>|->>|-->|->)\s*([A-Za-z0-9_-]+)\s*:\s*(.*)$/
      );
      if (mMatch) {
        ensureActor(mMatch[1]);
        ensureActor(mMatch[3]);
        rawMsgs.push({
          from: mMatch[1],
          to: mMatch[3],
          text: mMatch[4].trim(),
          dashed: mMatch[2].startsWith('--'),
        });
      }
    }

    if (actorIds.length === 0) return null;

    const colSpacing = 150;
    const padX = 80;
    const actors: SequenceActor[] = actorIds.map((id, idx) => ({
      id,
      label: actorLabels.get(id) || id,
      x: padX + idx * colSpacing,
    }));

    const messages: SequenceMessage[] = rawMsgs.map((m, idx) => ({
      ...m,
      y: 84 + idx * 46,
    }));

    const width = Math.max(320, padX * 2 + Math.max(0, actors.length - 1) * colSpacing);
    const height = Math.max(150, 108 + messages.length * 46);
    return { kind: 'sequence', width, height, actors, messages };
  }

  return null;
}

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Eye,
  Maximize2,
  Minus,
  Pencil,
  Plus,
  RotateCcw,
  X,
} from './ThemedIcons';
import { useI18n } from '../i18n';
import type { ParsedBlock } from '../types/editor';
import {
  measureVisualLineWidthPx,
  parseMermaidLight,
  type FlowchartEdge,
  type FlowchartNode,
  type MermaidModel,
} from '../utils/mermaidLight';
import { MermaidExtendedCanvas } from './MermaidExtendedCanvas';
import { MermaidExtraCanvas } from './MermaidExtraCanvas';

interface MermaidDiagramCardProps {
  block: Extract<ParsedBlock, { type: 'code' }>;
  interactive?: boolean;
  onEditSource?: () => void;
  renderCodeFallback: () => React.ReactNode;
}

function renderFlowNodeShape(node: FlowchartNode): React.ReactNode {
  const { x, y, width: w, height: h, shape } = node;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const commonProps = {
    fill: 'var(--bg-surface)',
    stroke: 'var(--border-strong)',
    strokeWidth: 1.5,
  };

  switch (shape) {
    case 'diamond':
      return (
        <polygon
          points={`${cx},${y} ${x + w},${cy} ${cx},${y + h} ${x},${cy}`}
          {...commonProps}
        />
      );
    case 'hexagon': {
      const inset = Math.min(18, Math.round(w * 0.14));
      return (
        <polygon
          points={`${x + inset},${y} ${x + w - inset},${y} ${x + w},${cy} ${x + w - inset},${y + h} ${x + inset},${y + h} ${x},${cy}`}
          {...commonProps}
        />
      );
    }
    case 'parallelogram': {
      const skew = Math.min(16, Math.round(w * 0.12));
      return (
        <polygon
          points={`${x + skew},${y} ${x + w},${y} ${x + w - skew},${y + h} ${x},${y + h}`}
          {...commonProps}
        />
      );
    }
    case 'circle':
      return (
        <ellipse
          cx={cx}
          cy={cy}
          rx={w / 2}
          ry={h / 2}
          {...commonProps}
        />
      );
    case 'cylinder': {
      const ry = 6;
      const bodyTop = y + ry;
      const bodyBottom = y + h - ry;
      return (
        <g>
          <path
            d={`M ${x} ${bodyTop} L ${x} ${bodyBottom} A ${w / 2} ${ry} 0 0 0 ${x + w} ${bodyBottom} L ${x + w} ${bodyTop} Z`}
            {...commonProps}
          />
          <ellipse
            cx={cx}
            cy={bodyTop}
            rx={w / 2}
            ry={ry}
            fill="var(--bg-subtle)"
            stroke="var(--border-strong)"
            strokeWidth={1.5}
          />
        </g>
      );
    }
    case 'subroutine':
      return (
        <g>
          <rect x={x} y={y} width={w} height={h} rx={6} {...commonProps} />
          <line
            x1={x + 9}
            y1={y}
            x2={x + 9}
            y2={y + h}
            stroke="var(--border-strong)"
            strokeWidth={1.3}
          />
          <line
            x1={x + w - 9}
            y1={y}
            x2={x + w - 9}
            y2={y + h}
            stroke="var(--border-strong)"
            strokeWidth={1.3}
          />
        </g>
      );
    case 'stadium':
      return (
        <rect
          x={x}
          y={y}
          width={w}
          height={h}
          rx={Math.round(h / 2)}
          {...commonProps}
        />
      );
    case 'round':
      return <rect x={x} y={y} width={w} height={h} rx={12} {...commonProps} />;
    case 'rect':
    default:
      return <rect x={x} y={y} width={w} height={h} rx={8} {...commonProps} />;
  }
}

function buildRoundedOrthogonalPath(
  points: Array<{ x: number; y: number }>,
  radius = 6
): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  if (points.length === 2) {
    return `M ${points[0].x} ${points[0].y} L ${points[1].x} ${points[1].y}`;
  }

  // Deduplicate consecutive identical points
  const pts: Array<{ x: number; y: number }> = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const prev = pts[pts.length - 1];
    if (Math.hypot(points[i].x - prev.x, points[i].y - prev.y) > 0.5) {
      pts.push(points[i]);
    }
  }
  if (pts.length < 2) return '';

  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const p0 = pts[i - 1];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const dx1 = p1.x - p0.x;
    const dy1 = p1.y - p0.y;
    const dx2 = p2.x - p1.x;
    const dy2 = p2.y - p1.y;
    const len1 = Math.hypot(dx1, dy1);
    const len2 = Math.hypot(dx2, dy2);
    const r = Math.min(radius, len1 / 2, len2 / 2);
    if (r < 1) {
      d += ` L ${p1.x} ${p1.y}`;
      continue;
    }
    const sx = p1.x - (dx1 / len1) * r;
    const sy = p1.y - (dy1 / len1) * r;
    const ex = p1.x + (dx2 / len2) * r;
    const ey = p1.y + (dy2 / len2) * r;
    d += ` L ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${p1.x} ${p1.y} ${ex.toFixed(1)} ${ey.toFixed(1)}`;
  }
  const last = pts[pts.length - 1];
  d += ` L ${last.x} ${last.y}`;
  return d;
}

function computeEdgeCurve(
  fromNode: { id: string; x: number; y: number; width: number; height: number },
  toNode: { id: string; x: number; y: number; width: number; height: number },
  direction: 'TD' | 'BT' | 'LR' | 'RL'
): { path: string; labelX: number; labelY: number } {
  const isHorizontal = direction === 'LR' || direction === 'RL';
  const fCx = fromNode.x + fromNode.width / 2;
  const fCy = fromNode.y + fromNode.height / 2;
  const tCx = toNode.x + toNode.width / 2;
  const tCy = toNode.y + toNode.height / 2;

  if (fromNode.id === toNode.id) {
    const rx = fromNode.x + fromNode.width;
    const path = `M ${rx} ${fCy - 8} C ${rx + 36} ${fCy - 24}, ${rx + 36} ${fCy + 24}, ${rx} ${fCy + 8}`;
    return { path, labelX: rx + 34, labelY: fCy };
  }

  let x1 = fCx;
  let y1 = fCy;
  let x2 = tCx;
  let y2 = tCy;

  if (isHorizontal) {
    if (tCx >= fCx) {
      x1 = fromNode.x + fromNode.width;
      x2 = toNode.x;
    } else {
      x1 = fromNode.x;
      x2 = toNode.x + toNode.width;
    }
    const dx = Math.max(28, Math.abs(x2 - x1) * 0.45);
    const dirSign = x2 >= x1 ? 1 : -1;
    const path = `M ${x1} ${y1} C ${x1 + dx * dirSign} ${y1}, ${x2 - dx * dirSign} ${y2}, ${x2} ${y2}`;
    return {
      path,
      labelX: (x1 + x2) / 2,
      labelY: (y1 + y2) / 2 - 4,
    };
  }

  if (tCy >= fCy) {
    y1 = fromNode.y + fromNode.height;
    y2 = toNode.y;
  } else {
    y1 = fromNode.y;
    y2 = toNode.y + toNode.height;
  }
  const dy = Math.max(26, Math.abs(y2 - y1) * 0.46);
  const dirSign = y2 >= y1 ? 1 : -1;
  const path = `M ${x1} ${y1} C ${x1} ${y1 + dy * dirSign}, ${x2} ${y2 - dy * dirSign}, ${x2} ${y2}`;
  return {
    path,
    labelX: (x1 + x2) / 2,
    labelY: (y1 + y2) / 2,
  };
}

const MermaidSvgCanvas: React.FC<{
  model: MermaidModel;
  markerPrefix: string;
  renderWidth: number;
  renderHeight: number;
}> = ({ model, markerPrefix, renderWidth, renderHeight }) => {
  const nodeLookup = useMemo(() => {
    if (model.kind !== 'flowchart') return new Map<string, FlowchartNode>();
    return new Map(model.nodes.map((n) => [n.id, n]));
  }, [model]);
  const sgLookup = useMemo(() => {
    if (model.kind !== 'flowchart') return new Map<string, { id: string; x: number; y: number; width: number; height: number }>();
    return new Map(model.subgraphs.map((s) => [s.id, s]));
  }, [model]);

  return (
    <svg
      viewBox={`0 0 ${model.width} ${model.height}`}
      width={renderWidth}
      height={renderHeight}
      className="block mx-auto select-none text-ink shrink-0"
    >
      <defs>
        <marker
          id={`${markerPrefix}-arrow-end`}
          viewBox="0 0 10 10"
          refX="8.6"
          refY="5"
          markerWidth="6.2"
          markerHeight="6.2"
          orient="auto-start-reverse"
        >
          <path d="M 0 1.2 L 9.5 5 L 0 8.8 z" fill="var(--text-secondary)" />
        </marker>
        <marker
          id={`${markerPrefix}-arrow-accent`}
          viewBox="0 0 10 10"
          refX="8.6"
          refY="5"
          markerWidth="6.2"
          markerHeight="6.2"
          orient="auto-start-reverse"
        >
          <path d="M 0 1.2 L 9.5 5 L 0 8.8 z" fill="var(--accent)" />
        </marker>
      </defs>

      {model.kind === 'flowchart' && (
        <>
          {/* Subgraph Containers (Crisp Tinted Header Bar + Solid Framing) */}
          {model.subgraphs.map((sg) => {
            const hh = sg.headerHeight || 32;
            return (
              <g key={`sg-${sg.id}`}>
                <rect
                  x={sg.x}
                  y={sg.y}
                  width={sg.width}
                  height={sg.height}
                  rx={8}
                  fill="var(--bg-canvas)"
                  fillOpacity={0.72}
                  stroke="var(--border-strong)"
                  strokeWidth={1.15}
                />
                <path
                  d={`M ${sg.x + 8} ${sg.y} H ${sg.x + sg.width - 8} Q ${sg.x + sg.width} ${sg.y} ${sg.x + sg.width} ${sg.y + 8} V ${sg.y + hh} H ${sg.x} V ${sg.y + 8} Q ${sg.x} ${sg.y} ${sg.x + 8} ${sg.y} Z`}
                  fill="var(--bg-subtle)"
                />
                <line
                  x1={sg.x}
                  y1={sg.y + hh}
                  x2={sg.x + sg.width}
                  y2={sg.y + hh}
                  stroke="var(--border-hairline)"
                  strokeWidth={1}
                />
                <text
                  x={sg.x + 14}
                  y={sg.y + Math.round(hh / 2) + 4}
                  fontSize={12}
                  fontWeight={600}
                  fill="var(--text-primary)"
                >
                  {sg.title}
                </text>
              </g>
            );
          })}

          {/* Nodes rendered before inter-layer orthogonal channels? Render nodes first or edges after subgraphs — render edges after nodes or before? Render edges before nodes for clean layering, and labels after nodes! */}
          {model.edges.map((edge: FlowchartEdge, idx: number) => {
            const fromBox = edge.fromIsSubgraph
              ? sgLookup.get(edge.from)
              : nodeLookup.get(edge.from);
            const toBox = edge.toIsSubgraph
              ? sgLookup.get(edge.to)
              : nodeLookup.get(edge.to);
            if (!fromBox || !toBox) return null;

            const routedPath =
              edge.waypoints && edge.waypoints.length >= 2
                ? buildRoundedOrthogonalPath(edge.waypoints, 6)
                : computeEdgeCurve(fromBox, toBox, model.direction).path;

            return (
              <path
                key={`e-line-${idx}`}
                d={routedPath}
                fill="none"
                stroke={edge.thick ? 'var(--accent)' : 'var(--text-secondary)'}
                strokeWidth={edge.thick ? 2.1 : 1.35}
                strokeDasharray={edge.dashed ? '5 4' : undefined}
                markerStart={
                  edge.bidirectional
                    ? `url(#${markerPrefix}-${edge.thick ? 'arrow-accent' : 'arrow-end'})`
                    : undefined
                }
                markerEnd={
                  edge.arrowEnd !== false
                    ? `url(#${markerPrefix}-${edge.thick ? 'arrow-accent' : 'arrow-end'})`
                    : undefined
                }
              />
            );
          })}

          {/* Nodes */}
          {model.nodes.map((node) => {
            const cx = node.x + node.width / 2;
            const cy =
              node.shape === 'cylinder'
                ? node.y + node.height / 2 + 3
                : node.y + node.height / 2;
            const lineH = 18.5;
            const startY = cy - ((node.lines.length - 1) * lineH) / 2 + 4.5;

            return (
              <g key={node.id}>
                {renderFlowNodeShape(node)}
                <text
                  x={cx}
                  y={startY}
                  textAnchor="middle"
                  fontSize={12.5}
                  fontWeight={500}
                  fill="var(--text-primary)"
                >
                  {node.lines.map((ln, idx) => (
                    <tspan key={idx} x={cx} dy={idx === 0 ? 0 : lineH}>
                      {ln}
                    </tspan>
                  ))}
                </text>
              </g>
            );
          })}

          {/* Edge Label Pills (rendered on top for crisp legibility) */}
          {model.edges.map((edge: FlowchartEdge, idx: number) => {
            const labelLines =
              edge.labelLines || (edge.label ? [edge.label] : undefined);
            if (!labelLines || labelLines.length === 0) return null;
            const fromBox = edge.fromIsSubgraph
              ? sgLookup.get(edge.from)
              : nodeLookup.get(edge.from);
            const toBox = edge.toIsSubgraph
              ? sgLookup.get(edge.to)
              : nodeLookup.get(edge.to);
            if (!fromBox || !toBox) return null;

            const fallbackCurve = computeEdgeCurve(fromBox, toBox, model.direction);
            const labelX = edge.labelPos?.x ?? fallbackCurve.labelX;
            const labelY = edge.labelPos?.y ?? fallbackCurve.labelY;
            const labelW =
              Math.max(...labelLines.map((l) => measureVisualLineWidthPx(l, 11.5))) + 16;
            const labelH = labelLines.length * 15 + 8;

            return (
              <g key={`e-lbl-${idx}`}>
                <rect
                  x={labelX - labelW / 2}
                  y={labelY - labelH / 2}
                  width={labelW}
                  height={labelH}
                  rx={5}
                  fill="var(--bg-surface)"
                  stroke="var(--border-hairline)"
                  strokeWidth={1}
                />
                <text
                  x={labelX}
                  y={labelY - ((labelLines.length - 1) * 15) / 2 + 4}
                  textAnchor="middle"
                  fontSize={11}
                  fill="var(--text-secondary)"
                >
                  {labelLines.map((ln, lIdx) => (
                    <tspan key={lIdx} x={labelX} dy={lIdx === 0 ? 0 : 15}>
                      {ln}
                    </tspan>
                  ))}
                </text>
              </g>
            );
          })}
        </>
      )}

      {model.kind === 'sequence' && (
        <>
          {model.actors.map((actor) => {
            const topY = 16;
            const bottomY = model.height - model.headerHeight - 16;
            const lineStartTop =
              topY +
              actor.height / 2 -
              ((actor.lines.length - 1) * 17) / 2 +
              4.5;
            const lineStartBottom =
              bottomY +
              actor.height / 2 -
              ((actor.lines.length - 1) * 17) / 2 +
              4.5;

            return (
              <g key={actor.id}>
                <line
                  x1={actor.x}
                  y1={topY + actor.height}
                  x2={actor.x}
                  y2={bottomY}
                  stroke="var(--border-strong)"
                  strokeWidth={1.2}
                  strokeDasharray="4 4"
                />
                {/* Top Actor Card */}
                <rect
                  x={actor.x - actor.width / 2}
                  y={topY}
                  width={actor.width}
                  height={actor.height}
                  rx={8}
                  fill="var(--bg-surface)"
                  stroke="var(--border-strong)"
                  strokeWidth={1.5}
                />
                <text
                  x={actor.x}
                  y={lineStartTop}
                  textAnchor="middle"
                  fontSize={12.5}
                  fontWeight={600}
                  fill="var(--text-primary)"
                >
                  {actor.lines.map((ln, idx) => (
                    <tspan key={idx} x={actor.x} dy={idx === 0 ? 0 : 17}>
                      {ln}
                    </tspan>
                  ))}
                </text>
                {/* Bottom Actor Card */}
                <rect
                  x={actor.x - actor.width / 2}
                  y={bottomY}
                  width={actor.width}
                  height={actor.height}
                  rx={8}
                  fill="var(--bg-subtle)"
                  stroke="var(--border-hairline)"
                  strokeWidth={1.2}
                />
                <text
                  x={actor.x}
                  y={lineStartBottom}
                  textAnchor="middle"
                  fontSize={12}
                  fontWeight={500}
                  fill="var(--text-secondary)"
                >
                  {actor.lines.map((ln, idx) => (
                    <tspan key={idx} x={actor.x} dy={idx === 0 ? 0 : 17}>
                      {ln}
                    </tspan>
                  ))}
                </text>
              </g>
            );
          })}

          {model.messages.map((msg, idx) => {
            const fromActor = model.actors.find((a) => a.id === msg.from);
            const toActor = model.actors.find((a) => a.id === msg.to);
            if (!fromActor || !toActor) return null;

            if (fromActor.id === toActor.id) {
              const x = fromActor.x;
              const y = msg.y;
              return (
                <g key={`m-${idx}`}>
                  <path
                    d={`M ${x} ${y - 6} L ${x + 36} ${y - 6} L ${x + 36} ${y + 12} L ${x + 2} ${y + 12}`}
                    fill="none"
                    stroke="var(--text-secondary)"
                    strokeWidth={1.4}
                    strokeDasharray={msg.dashed ? '4 4' : undefined}
                    markerEnd={`url(#${markerPrefix}-arrow-end)`}
                  />
                  {msg.text && (
                    <text
                      x={x + 42}
                      y={y + 6}
                      fontSize={12}
                      fill="var(--text-primary)"
                    >
                      {msg.text}
                    </text>
                  )}
                </g>
              );
            }

            const mx = (fromActor.x + toActor.x) / 2;
            const textW = msg.text
              ? measureVisualLineWidthPx(msg.text, 12) + 12
              : 0;
            return (
              <g key={`m-${idx}`}>
                <line
                  x1={fromActor.x}
                  y1={msg.y}
                  x2={toActor.x}
                  y2={msg.y}
                  stroke="var(--text-secondary)"
                  strokeWidth={1.45}
                  strokeDasharray={msg.dashed ? '5 4' : undefined}
                  markerEnd={`url(#${markerPrefix}-arrow-end)`}
                />
                {msg.text && (
                  <g>
                    <rect
                      x={mx - textW / 2}
                      y={msg.y - 21}
                      width={textW}
                      height={17}
                      rx={4}
                      fill="var(--bg-canvas)"
                      fillOpacity={0.9}
                    />
                    <text
                      x={mx}
                      y={msg.y - 8}
                      textAnchor="middle"
                      fontSize={12}
                      fill="var(--text-primary)"
                    >
                      {msg.text}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </>
      )}

      {(model.kind === 'pie' ||
        model.kind === 'classDiagram' ||
        model.kind === 'gantt' ||
        model.kind === 'journey' ||
        model.kind === 'erDiagram' ||
        model.kind === 'mindmap' ||
        model.kind === 'timeline' ||
        model.kind === 'gitGraph') && (
        <MermaidExtendedCanvas model={model} markerPrefix={markerPrefix} />
      )}

      {(model.kind === 'quadrantChart' ||
        model.kind === 'xychart' ||
        model.kind === 'sankey' ||
        model.kind === 'requirement' ||
        model.kind === 'c4' ||
        model.kind === 'block' ||
        model.kind === 'kanban' ||
        model.kind === 'architecture' ||
        model.kind === 'packet' ||
        model.kind === 'radar' ||
        model.kind === 'treemap') && (
        <MermaidExtraCanvas model={model} markerPrefix={markerPrefix} />
      )}
    </svg>
  );
};

export const MermaidDiagramCard: React.FC<MermaidDiagramCardProps> = ({
  block,
  interactive = false,
  onEditSource,
  renderCodeFallback,
}) => {
  const { tr } = useI18n();
  const [showSource, setShowSource] = useState(false);
  const [zoomMode, setZoomMode] = useState<'fit' | number>('fit');
  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const [modalZoom, setModalZoom] = useState<number>(1);
  const [copied, setCopied] = useState(false);
  const [containerWidth, setContainerWidth] = useState<number>(680);
  const [isPanning, setIsPanning] = useState(false);

  const viewportRef = useRef<HTMLDivElement>(null);
  const modalViewportRef = useRef<HTMLDivElement>(null);

  const model = useMemo(() => parseMermaidLight(block.code), [block.code]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const updateWidth = () => {
      const w = el.clientWidth;
      if (w > 80) setContainerWidth(w - 24);
    };
    updateWidth();
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, [showSource]);

  useEffect(() => {
    if (!fullscreenOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setFullscreenOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fullscreenOpen]);

  // Readable auto-fit scale: keep text crisp and legible without squishing diagrams into tiny thumbnails
  const readableFitScale = useMemo(() => {
    if (!model) return 1;
    const rawFit = containerWidth / Math.max(1, model.width);
    const minFloor =
      model.kind === 'flowchart' && model.subgraphs.length > 0
        ? 0.68
        : model.kind === 'c4' ||
            model.kind === 'kanban' ||
            model.kind === 'sankey' ||
            model.kind === 'packet' ||
            model.kind === 'architecture' ||
            model.kind === 'block'
          ? 0.65
          : 0.78;
    return Math.max(minFloor, Math.min(1, Number(rawFit.toFixed(2))));
  }, [containerWidth, model]);

  const activeScale = zoomMode === 'fit' ? readableFitScale : zoomMode;

  const adjustInlineZoom = useCallback(
    (delta: number) => {
      setZoomMode((prev) => {
        const base = prev === 'fit' ? readableFitScale : prev;
        const next = Math.max(0.35, Math.min(2.4, Math.round((base + delta) * 100) / 100));
        return next;
      });
    },
    [readableFitScale]
  );

  const handleCopySource = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(block.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const startPointerPan = (
    e: React.PointerEvent<HTMLDivElement>,
    scrollEl: HTMLDivElement | null
  ) => {
    if (!scrollEl || e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button')) return;
    const canPanX = scrollEl.scrollWidth > scrollEl.clientWidth + 2;
    const canPanY = scrollEl.scrollHeight > scrollEl.clientHeight + 2;
    if (!canPanX && !canPanY) return;

    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const initLeft = scrollEl.scrollLeft;
    const initTop = scrollEl.scrollTop;
    setIsPanning(true);

    const onMove = (ev: PointerEvent) => {
      scrollEl.scrollLeft = initLeft - (ev.clientX - startX);
      scrollEl.scrollTop = initTop - (ev.clientY - startY);
    };
    const onUp = () => {
      setIsPanning(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  if (!model || showSource) {
    return (
      <div
        className="relative"
        onClick={(e) => {
          if (model) e.stopPropagation();
        }}
      >
        {model && (
          <div className="no-print absolute right-16 top-2 z-10 inline-flex items-center gap-1">
            {interactive && onEditSource && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onEditSource();
                }}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] bg-surface border border-hairline text-ink-secondary hover:text-ink cursor-pointer"
              >
                <Pencil className="w-3 h-3" aria-hidden="true" />
                <span>{tr('编辑', 'Edit')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowSource(false);
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] bg-surface border border-hairline text-ink-secondary hover:text-ink cursor-pointer"
            >
              <Eye className="w-3 h-3" aria-hidden="true" />
              <span>{tr('图表预览', 'Diagram')}</span>
            </button>
          </div>
        )}
        {renderCodeFallback()}
      </div>
    );
  }

  const renderWidth = Math.round(model.width * activeScale);
  const renderHeight = Math.round(model.height * activeScale);
  const isOverflowWide = renderWidth > containerWidth + 8;
  const diagramKindLabel = (() => {
    switch (model.kind) {
      case 'flowchart':
        return tr('流程图', 'Flowchart');
      case 'sequence':
        return tr('时序图', 'Sequence');
      case 'classDiagram':
        return tr('类图', 'Class Diagram');
      case 'pie':
        return tr('饼图', 'Pie Chart');
      case 'gantt':
        return tr('甘特图', 'Gantt');
      case 'journey':
        return tr('用户旅程图', 'User Journey');
      case 'erDiagram':
        return tr('ER 关系图', 'ER Diagram');
      case 'mindmap':
        return tr('思维导图', 'Mindmap');
      case 'timeline':
        return tr('时间线', 'Timeline');
      case 'gitGraph':
        return tr('Git 分支图', 'Git Graph');
      case 'quadrantChart':
        return tr('象限图', 'Quadrant Chart');
      case 'xychart':
        return tr('XY 图表', 'XY Chart');
      case 'sankey':
        return tr('桑基图', 'Sankey Diagram');
      case 'requirement':
        return tr('需求图', 'Requirement Diagram');
      case 'c4':
        return tr('C4 架构图', model.c4Variant);
      case 'block':
        return tr('块图', 'Block Diagram');
      case 'kanban':
        return tr('看板图', 'Kanban Board');
      case 'architecture':
        return tr('系统架构图', 'Architecture');
      case 'packet':
        return tr('报文结构图', 'Packet Diagram');
      case 'radar':
        return tr('雷达图', 'Radar Chart');
      case 'treemap':
        return tr('矩形树图', 'Treemap');
    }
  })();

  return (
    <>
      <div
        data-testid="mermaid-diagram-card"
        onClick={(e) => e.stopPropagation()}
        className="group/mermaid relative my-4 rounded-xl border border-hairline bg-surface overflow-hidden"
      >
        {/* Clean Diagram Header & Zoom / Fullscreen / Source Controls */}
        <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-hairline/70 bg-subtle/45">
          <div className="flex items-center gap-2 text-[11px] text-ink-muted select-none">
            <span className="font-code uppercase tracking-wider font-medium text-ink-secondary">
              Mermaid
            </span>
            <span aria-hidden="true">·</span>
            <span>{diagramKindLabel}</span>
            {isOverflowWide && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-ink-muted/80 hidden sm:inline">
                  {tr('可拖拽平移或全屏查看', 'Drag to pan or open fullscreen')}
                </span>
              </>
            )}
          </div>

          <div className="no-print flex items-center gap-1">
            <div className="inline-flex items-center rounded-md border border-hairline bg-surface px-0.5 h-6">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  adjustInlineZoom(-0.15);
                }}
                aria-label={tr('缩小图表', 'Zoom out diagram')}
                title={tr('缩小', 'Zoom out')}
                className="w-5 h-5 rounded flex items-center justify-center text-ink-secondary hover:text-ink hover:bg-subtle cursor-pointer"
              >
                <Minus className="w-3 h-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setZoomMode((prev) => (prev === 'fit' ? 1 : 'fit'));
                }}
                title={tr('切换适应宽度 / 100%', 'Toggle fit / 100%')}
                className="px-1.5 h-5 rounded text-[10.5px] tabular-nums text-ink-secondary hover:text-ink hover:bg-subtle cursor-pointer whitespace-nowrap"
              >
                {Math.round(activeScale * 100)}%
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  adjustInlineZoom(0.15);
                }}
                aria-label={tr('放大图表', 'Zoom in diagram')}
                title={tr('放大', 'Zoom in')}
                className="w-5 h-5 rounded flex items-center justify-center text-ink-secondary hover:text-ink hover:bg-subtle cursor-pointer"
              >
                <Plus className="w-3 h-3" aria-hidden="true" />
              </button>
            </div>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                const fitModal =
                  typeof window !== 'undefined' && model
                    ? Math.min(
                        1,
                        Math.max(
                          0.5,
                          Number(
                            (
                              (window.innerWidth - 96) /
                              Math.max(1, model.width)
                            ).toFixed(2)
                          )
                        )
                      )
                    : 1;
                setModalZoom(fitModal);
                setFullscreenOpen(true);
              }}
              aria-label={tr('全屏查看图表', 'View diagram fullscreen')}
              title={tr('全屏放大查看', 'Fullscreen view')}
              className="h-6 px-2 rounded-md border border-hairline bg-surface text-[11px] text-ink-secondary hover:text-ink hover:bg-subtle inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Maximize2 className="w-3 h-3" aria-hidden="true" />
              <span className="hidden sm:inline">{tr('全屏', 'Expand')}</span>
            </button>

            <button
              type="button"
              onClick={handleCopySource}
              aria-label={tr('复制 Mermaid 源码', 'Copy Mermaid source')}
              title={tr('复制 Mermaid 源码', 'Copy Mermaid source')}
              className="h-6 px-2 rounded-md border border-hairline bg-surface text-[11px] text-ink-secondary hover:text-ink hover:bg-subtle inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              {copied ? (
                <Check className="w-3 h-3 text-accent" aria-hidden="true" />
              ) : (
                <Copy className="w-3 h-3" aria-hidden="true" />
              )}
              <span className="hidden md:inline">
                {copied ? tr('已复制', 'Copied') : tr('复制', 'Copy')}
              </span>
            </button>

            {interactive && onEditSource ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onEditSource();
                }}
                aria-label={tr('编辑 Mermaid 源码', 'Edit Mermaid source')}
                className="h-6 px-2 rounded-md border border-hairline bg-surface text-[11px] text-ink-secondary hover:text-ink hover:bg-subtle inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Code2 className="w-3 h-3" aria-hidden="true" />
                <span>{tr('源码', 'Source')}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowSource(true);
                }}
                aria-label={tr('查看 Mermaid 源码', 'View Mermaid source')}
                className="h-6 px-2 rounded-md border border-hairline bg-surface text-[11px] text-ink-secondary hover:text-ink hover:bg-subtle inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Code2 className="w-3 h-3" aria-hidden="true" />
                <span>{tr('源码', 'Source')}</span>
              </button>
            )}
          </div>
        </div>

        {/* Diagram Scroll & Drag-Pan Canvas */}
        <div
          ref={viewportRef}
          onPointerDown={(e) => startPointerPan(e, viewportRef.current)}
          className={`overflow-auto px-4 py-5 max-h-[560px] ${
            isOverflowWide
              ? isPanning
                ? 'cursor-grabbing'
                : 'cursor-grab'
              : 'cursor-default'
          }`}
        >
          <MermaidSvgCanvas
            model={model}
            markerPrefix={`mmd-inline-${block.id}`}
            renderWidth={renderWidth}
            renderHeight={renderHeight}
          />
        </div>
      </div>

      {/* Fullscreen High-Resolution Mermaid Inspector Modal */}
      {fullscreenOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={tr('Mermaid 图表全屏预览', 'Mermaid Diagram Fullscreen View')}
          onClick={(e) => {
            e.stopPropagation();
            if (e.target === e.currentTarget) {
              setFullscreenOpen(false);
            }
          }}
          className="no-print fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex flex-col p-4 sm:p-7"
        >
          <div className="flex-1 min-h-0 rounded-2xl border border-hairline bg-canvas shadow-2xl flex flex-col overflow-hidden">
            <div className="h-11 px-4 border-b border-hairline bg-surface flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2 text-xs text-ink-secondary">
                <span className="font-code uppercase font-semibold text-ink">
                  Mermaid
                </span>
                <span aria-hidden="true">·</span>
                <span>{diagramKindLabel}</span>
                <span aria-hidden="true">·</span>
                <span className="text-ink-muted">
                  {tr(
                    '支持滚轮缩放与按住拖拽平移',
                    'Scroll wheel to zoom · Drag to pan'
                  )}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setModalZoom((z) =>
                      Math.max(0.4, Math.round((z - 0.15) * 100) / 100)
                    )
                  }
                  aria-label={tr('缩小', 'Zoom out')}
                  className="w-7 h-7 rounded-md border border-hairline bg-canvas hover:bg-subtle flex items-center justify-center text-ink-secondary hover:text-ink cursor-pointer"
                >
                  <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <span className="min-w-[46px] text-center text-xs tabular-nums text-ink-secondary">
                  {Math.round(modalZoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setModalZoom((z) =>
                      Math.min(3, Math.round((z + 0.15) * 100) / 100)
                    )
                  }
                  aria-label={tr('放大', 'Zoom in')}
                  className="w-7 h-7 rounded-md border border-hairline bg-canvas hover:bg-subtle flex items-center justify-center text-ink-secondary hover:text-ink cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setModalZoom(1)}
                  title={tr('重置为 100%', 'Reset to 100%')}
                  className="h-7 px-2 rounded-md border border-hairline bg-canvas hover:bg-subtle text-xs text-ink-secondary hover:text-ink inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  <span>100%</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFullscreenOpen(false)}
                  aria-label={tr('关闭全屏图表', 'Close fullscreen diagram')}
                  className="w-7 h-7 rounded-md border border-hairline bg-canvas hover:bg-subtle flex items-center justify-center text-ink-secondary hover:text-ink cursor-pointer ml-1"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div
              ref={modalViewportRef}
              onPointerDown={(e) => startPointerPan(e, modalViewportRef.current)}
              onWheel={(e) => {
                if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) > 0) {
                  e.preventDefault();
                  const delta = e.deltaY < 0 ? 0.1 : -0.1;
                  setModalZoom((z) =>
                    Math.max(0.4, Math.min(3, Math.round((z + delta) * 100) / 100))
                  );
                }
              }}
              className={`flex-1 min-h-0 overflow-auto p-8 flex items-start justify-center ${
                isPanning ? 'cursor-grabbing' : 'cursor-grab'
              }`}
            >
              <MermaidSvgCanvas
                model={model}
                markerPrefix={`mmd-modal-${block.id}`}
                renderWidth={Math.round(model.width * modalZoom)}
                renderHeight={Math.round(model.height * modalZoom)}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
};

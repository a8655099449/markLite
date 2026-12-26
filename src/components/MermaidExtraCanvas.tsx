import React from 'react';
import {
  measureVisualLineWidthPx,
  type MermaidOfficialExtraModel,
} from '../utils/mermaidLight';

interface MermaidExtraCanvasProps {
  model: MermaidOfficialExtraModel;
  markerPrefix: string;
}

function connectBoxesCurve(
  from: { x: number; y: number; width: number; height: number },
  to: { x: number; y: number; width: number; height: number }
): { path: string; labelX: number; labelY: number } {
  const fCx = from.x + from.width / 2;
  const fCy = from.y + from.height / 2;
  const tCx = to.x + to.width / 2;
  const tCy = to.y + to.height / 2;
  const dx = tCx - fCx;
  const dy = tCy - fCy;

  if (Math.abs(dx) > Math.abs(dy) * 1.15) {
    const x1 = dx >= 0 ? from.x + from.width : from.x;
    const x2 = dx >= 0 ? to.x : to.x + to.width;
    const sign = x2 >= x1 ? 1 : -1;
    const bend = Math.max(24, Math.abs(x2 - x1) * 0.42);
    return {
      path: `M ${x1} ${fCy} C ${x1 + bend * sign} ${fCy}, ${x2 - bend * sign} ${tCy}, ${x2} ${tCy}`,
      labelX: (x1 + x2) / 2,
      labelY: (fCy + tCy) / 2 - 4,
    };
  }

  const y1 = dy >= 0 ? from.y + from.height : from.y;
  const y2 = dy >= 0 ? to.y : to.y + to.height;
  const sign = y2 >= y1 ? 1 : -1;
  const bend = Math.max(24, Math.abs(y2 - y1) * 0.42);
  return {
    path: `M ${fCx} ${y1} C ${fCx} ${y1 + bend * sign}, ${tCx} ${y2 - bend * sign}, ${tCx} ${y2}`,
    labelX: (fCx + tCx) / 2,
    labelY: (y1 + y2) / 2,
  };
}

function renderArchIcon(icon: string, cx: number, cy: number, color: string): React.ReactNode {
  switch (icon) {
    case 'database':
    case 'db':
      return (
        <g stroke={color} strokeWidth={1.4} fill="none">
          <ellipse cx={cx} cy={cy - 6} rx={9} ry={3.2} />
          <path d={`M ${cx - 9} ${cy - 6} v 12 a 9 3.2 0 0 0 18 0 v -12`} />
          <path d={`M ${cx - 9} ${cy} a 9 3.2 0 0 0 18 0`} />
        </g>
      );
    case 'cloud':
      return (
        <path
          d={`M ${cx - 9} ${cy + 5} h 17 a 4.5 4.5 0 0 0 .5 -9 a 6.5 6.5 0 0 0 -12.5 -1.5 a 4.8 4.8 0 0 0 -5 10.5 Z`}
          fill="none"
          stroke={color}
          strokeWidth={1.4}
          strokeLinejoin="round"
        />
      );
    case 'disk':
    case 'storage':
      return (
        <g stroke={color} strokeWidth={1.4} fill="none">
          <rect x={cx - 9} y={cy - 8} width={18} height={16} rx={2.5} />
          <circle cx={cx} cy={cy - 1} r={3.5} />
          <line x1={cx - 5} y1={cy + 5} x2={cx + 5} y2={cy + 5} />
        </g>
      );
    case 'internet':
    case 'globe':
      return (
        <g stroke={color} strokeWidth={1.3} fill="none">
          <circle cx={cx} cy={cy} r={8.5} />
          <ellipse cx={cx} cy={cy} rx={4} ry={8.5} />
          <line x1={cx - 8.5} y1={cy} x2={cx + 8.5} y2={cy} />
        </g>
      );
    default:
      // server / service rack icon
      return (
        <g stroke={color} strokeWidth={1.4} fill="none">
          <rect x={cx - 9} y={cy - 8} width={18} height={6.5} rx={1.5} />
          <rect x={cx - 9} y={cy + 1.5} width={18} height={6.5} rx={1.5} />
          <circle cx={cx - 5.5} cy={cy - 4.8} r={0.9} fill={color} />
          <circle cx={cx - 5.5} cy={cy + 4.8} r={0.9} fill={color} />
        </g>
      );
  }
}

export const MermaidExtraCanvas: React.FC<MermaidExtraCanvasProps> = ({
  model,
  markerPrefix,
}) => {
  switch (model.kind) {
    /* ==================== 1. QUADRANT CHART ==================== */
    case 'quadrantChart': {
      const { plotX, plotY, plotW, plotH } = model;
      const halfW = plotW / 2;
      const halfH = plotH / 2;
      const midX = plotX + halfW;
      const midY = plotY + halfH;
      const qFills = ['#3b82f6', '#10b981', '#f59e0b', '#8b5cf6'];
      return (
        <>
          {model.title && (
            <text
              x={model.width / 2}
              y={26}
              textAnchor="middle"
              fontSize={14.5}
              fontWeight={600}
              fill="var(--text-primary)"
            >
              {model.title}
            </text>
          )}
          {/* Four quadrant subtle tints: Q2 top-left, Q1 top-right, Q3 bottom-left, Q4 bottom-right */}
          <rect x={plotX} y={plotY} width={halfW} height={halfH} fill={qFills[1]} fillOpacity={0.08} />
          <rect x={midX} y={plotY} width={halfW} height={halfH} fill={qFills[0]} fillOpacity={0.08} />
          <rect x={plotX} y={midY} width={halfW} height={halfH} fill={qFills[2]} fillOpacity={0.08} />
          <rect x={midX} y={midY} width={halfW} height={halfH} fill={qFills[3]} fillOpacity={0.08} />

          <rect
            x={plotX}
            y={plotY}
            width={plotW}
            height={plotH}
            rx={6}
            fill="none"
            stroke="var(--border-strong)"
            strokeWidth={1.2}
          />
          <line x1={midX} y1={plotY} x2={midX} y2={plotY + plotH} stroke="var(--border-strong)" strokeWidth={1.1} strokeDasharray="4 4" />
          <line x1={plotX} y1={midY} x2={plotX + plotW} y2={midY} stroke="var(--border-strong)" strokeWidth={1.1} strokeDasharray="4 4" />

          {/* Quadrant corner labels */}
          {model.quadrants[0] && (
            <text x={plotX + plotW - 10} y={plotY + 20} textAnchor="end" fontSize={11.5} fontWeight={600} fill="var(--text-secondary)">
              {model.quadrants[0]}
            </text>
          )}
          {model.quadrants[1] && (
            <text x={plotX + 10} y={plotY + 20} textAnchor="start" fontSize={11.5} fontWeight={600} fill="var(--text-secondary)">
              {model.quadrants[1]}
            </text>
          )}
          {model.quadrants[2] && (
            <text x={plotX + 10} y={plotY + plotH - 10} textAnchor="start" fontSize={11.5} fontWeight={600} fill="var(--text-secondary)">
              {model.quadrants[2]}
            </text>
          )}
          {model.quadrants[3] && (
            <text x={plotX + plotW - 10} y={plotY + plotH - 10} textAnchor="end" fontSize={11.5} fontWeight={600} fill="var(--text-secondary)">
              {model.quadrants[3]}
            </text>
          )}

          {/* Axis labels */}
          {model.xLeft && (
            <text x={plotX + halfW / 2} y={plotY + plotH + 24} textAnchor="middle" fontSize={11.5} fill="var(--text-muted)">
              {model.xLeft}
            </text>
          )}
          {model.xRight && (
            <text x={midX + halfW / 2} y={plotY + plotH + 24} textAnchor="middle" fontSize={11.5} fill="var(--text-muted)">
              {model.xRight}
            </text>
          )}
          {model.yTop && (
            <text
              x={22}
              y={plotY + halfH / 2}
              textAnchor="middle"
              fontSize={11.5}
              fill="var(--text-muted)"
              transform={`rotate(-90 22 ${plotY + halfH / 2})`}
            >
              {model.yTop}
            </text>
          )}
          {model.yBottom && (
            <text
              x={22}
              y={midY + halfH / 2}
              textAnchor="middle"
              fontSize={11.5}
              fill="var(--text-muted)"
              transform={`rotate(-90 22 ${midY + halfH / 2})`}
            >
              {model.yBottom}
            </text>
          )}

          {/* Data points */}
          {model.points.map((pt, idx) => {
            const labelAbove = pt.py > plotY + 26;
            const anchor = pt.x > 0.82 ? 'end' : pt.x < 0.18 ? 'start' : 'middle';
            const lx = anchor === 'end' ? pt.px - 4 : anchor === 'start' ? pt.px + 4 : pt.px;
            return (
              <g key={`qp-${idx}`}>
                <circle
                  cx={pt.px}
                  cy={pt.py}
                  r={pt.radius}
                  fill={pt.color}
                  stroke="var(--bg-canvas)"
                  strokeWidth={1.8}
                />
                <text
                  x={lx}
                  y={labelAbove ? pt.py - pt.radius - 6 : pt.py + pt.radius + 14}
                  textAnchor={anchor}
                  fontSize={11}
                  fontWeight={500}
                  fill="var(--text-primary)"
                >
                  {pt.label}
                </text>
              </g>
            );
          })}
        </>
      );
    }

    /* ==================== 2. XY CHART ==================== */
    case 'xychart': {
      const { plotX, plotY, plotW, plotH, yMin, yMax, xLabels, series } = model;
      const toY = (v: number) => plotY + plotH - ((v - yMin) / Math.max(1e-6, yMax - yMin)) * plotH;
      const catCount = Math.max(1, xLabels.length);
      const slotW = plotW / catCount;
      const barSeries = series.filter((s) => s.type === 'bar');
      const namedSeries = series.filter((s) => s.label);

      return (
        <>
          {model.title && (
            <text x={model.width / 2} y={24} textAnchor="middle" fontSize={14.5} fontWeight={600} fill="var(--text-primary)">
              {model.title}
            </text>
          )}

          {namedSeries.length > 1 && (
            <g>
              {namedSeries.map((s, idx) => {
                const lx = plotX + idx * 120;
                const ly = (model.title ? 42 : 18);
                return (
                  <g key={`xyleg-${idx}`}>
                    <rect x={lx} y={ly - 7} width={12} height={8} rx={2} fill={s.color} />
                    <text x={lx + 17} y={ly + 1} fontSize={11} fill="var(--text-secondary)">
                      {s.label}
                    </text>
                  </g>
                );
              })}
            </g>
          )}

          {/* Grid & Y ticks */}
          {model.yTicks.map((tick, idx) => {
            const y = toY(tick);
            return (
              <g key={`yt-${idx}`}>
                <line x1={plotX} y1={y} x2={plotX + plotW} y2={y} stroke="var(--border-hairline)" strokeWidth={1} />
                <text x={plotX - 8} y={y + 4} textAnchor="end" fontSize={10.5} fill="var(--text-muted)">
                  {tick}
                </text>
              </g>
            );
          })}

          {/* Axes */}
          <line x1={plotX} y1={plotY} x2={plotX} y2={plotY + plotH} stroke="var(--border-strong)" strokeWidth={1.2} />
          <line x1={plotX} y1={plotY + plotH} x2={plotX + plotW} y2={plotY + plotH} stroke="var(--border-strong)" strokeWidth={1.2} />

          {/* Bars */}
          {barSeries.map((s, bIdx) => {
            const groupW = Math.min(slotW * 0.68, 42 * barSeries.length);
            const singleW = Math.max(8, groupW / Math.max(1, barSeries.length) - 3);
            const zeroY = toY(Math.max(yMin, Math.min(yMax, 0)));
            return (
              <g key={`bar-${bIdx}`}>
                {s.values.map((val, i) => {
                  const cx = plotX + slotW * (i + 0.5);
                  const bx = cx - groupW / 2 + bIdx * (singleW + 3);
                  const vy = toY(val);
                  const top = Math.min(vy, zeroY);
                  const h = Math.max(2, Math.abs(zeroY - vy));
                  return (
                    <rect
                      key={`b-${bIdx}-${i}`}
                      x={bx}
                      y={top}
                      width={singleW}
                      height={h}
                      rx={3}
                      fill={s.color}
                      fillOpacity={0.85}
                    />
                  );
                })}
              </g>
            );
          })}

          {/* Lines */}
          {series
            .filter((s) => s.type === 'line')
            .map((s, lIdx) => {
              const pts = s.values.map((v, i) => ({
                x: plotX + slotW * (i + 0.5),
                y: toY(v),
                v,
              }));
              const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
              return (
                <g key={`ln-${lIdx}`}>
                  <path d={d} fill="none" stroke={s.color} strokeWidth={2.4} strokeLinejoin="round" strokeLinecap="round" />
                  {pts.map((p, i) => (
                    <circle key={`lp-${i}`} cx={p.x} cy={p.y} r={4} fill={s.color} stroke="var(--bg-canvas)" strokeWidth={1.6} />
                  ))}
                </g>
              );
            })}

          {/* X category labels */}
          {xLabels.map((lbl, i) => (
            <text
              key={`xl-${i}`}
              x={plotX + slotW * (i + 0.5)}
              y={plotY + plotH + 18}
              textAnchor="middle"
              fontSize={11}
              fill="var(--text-secondary)"
            >
              {lbl}
            </text>
          ))}

          {model.xTitle && (
            <text x={plotX + plotW / 2} y={model.height - 10} textAnchor="middle" fontSize={11.5} fontWeight={500} fill="var(--text-muted)">
              {model.xTitle}
            </text>
          )}
          {model.yTitle && (
            <text
              x={16}
              y={plotY + plotH / 2}
              textAnchor="middle"
              fontSize={11.5}
              fontWeight={500}
              fill="var(--text-muted)"
              transform={`rotate(-90 16 ${plotY + plotH / 2})`}
            >
              {model.yTitle}
            </text>
          )}
        </>
      );
    }

    /* ==================== 3. SANKEY DIAGRAM ==================== */
    case 'sankey': {
      const maxCol = Math.max(0, ...model.nodes.map((n) => n.column));
      return (
        <>
          {model.title && (
            <text x={model.width / 2} y={24} textAnchor="middle" fontSize={14.5} fontWeight={600} fill="var(--text-primary)">
              {model.title}
            </text>
          )}
          {/* Flow ribbons */}
          {model.links.map((l, idx) => {
            const mx = (l.x0 + l.x1) / 2;
            const d = `M ${l.x0} ${l.sy0.toFixed(1)} C ${mx} ${l.sy0.toFixed(1)}, ${mx} ${l.ty0.toFixed(1)}, ${l.x1} ${l.ty0.toFixed(1)} L ${l.x1} ${l.ty1.toFixed(1)} C ${mx} ${l.ty1.toFixed(1)}, ${mx} ${l.sy1.toFixed(1)}, ${l.x0} ${l.sy1.toFixed(1)} Z`;
            return (
              <path key={`sl-${idx}`} d={d} fill={l.color} fillOpacity={0.28} stroke={l.color} strokeOpacity={0.35} strokeWidth={0.6} />
            );
          })}
          {/* Nodes & labels */}
          {model.nodes.map((n) => {
            const isLeftmost = n.column === 0;
            const isRightmost = n.column === maxCol && maxCol > 0;
            const lx = isLeftmost ? n.x - 8 : n.x + n.width + 8;
            const anchor = isLeftmost ? 'end' : isRightmost ? 'start' : 'start';
            return (
              <g key={`sn-${n.id}`}>
                <rect x={n.x} y={n.y} width={n.width} height={n.height} rx={3} fill={n.color} />
                <text x={lx} y={n.y + n.height / 2 + 4} textAnchor={anchor} fontSize={11.5} fontWeight={500} fill="var(--text-primary)">
                  {n.label} ({n.value})
                </text>
              </g>
            );
          })}
        </>
      );
    }

    /* ==================== 4. REQUIREMENT DIAGRAM ==================== */
    case 'requirement': {
      const nodeMap = new Map(model.nodes.map((n) => [n.id, n]));
      return (
        <>
          {model.title && (
            <text x={model.width / 2} y={24} textAnchor="middle" fontSize={14.5} fontWeight={600} fill="var(--text-primary)">
              {model.title}
            </text>
          )}
          {model.edges.map((e, idx) => {
            const from = nodeMap.get(e.from);
            const to = nodeMap.get(e.to);
            if (!from || !to) return null;
            const geom = connectBoxesCurve(from, to);
            const lbl = `«${e.relation}»`;
            const lw = measureVisualLineWidthPx(lbl, 10.5) + 12;
            return (
              <g key={`re-${idx}`}>
                <path
                  d={geom.path}
                  fill="none"
                  stroke="var(--text-secondary)"
                  strokeWidth={1.4}
                  strokeDasharray={e.relation === 'contains' ? undefined : '5 3'}
                  markerEnd={`url(#${markerPrefix}-arrow-end)`}
                />
                <rect x={geom.labelX - lw / 2} y={geom.labelY - 10} width={lw} height={19} rx={5} fill="var(--bg-surface)" stroke="var(--border-hairline)" strokeWidth={0.9} />
                <text x={geom.labelX} y={geom.labelY + 3} textAnchor="middle" fontSize={10.5} fill="var(--text-secondary)">
                  {lbl}
                </text>
              </g>
            );
          })}
          {model.nodes.map((n) => {
            const riskColor =
              n.risk?.toLowerCase() === 'high'
                ? '#ef4444'
                : n.risk?.toLowerCase() === 'medium'
                  ? '#f59e0b'
                  : n.isElement
                    ? '#10b981'
                    : '#3b82f6';
            return (
              <g key={`rn-${n.id}`}>
                <rect x={n.x} y={n.y} width={n.width} height={n.height} rx={8} fill="var(--bg-surface)" stroke="var(--border-strong)" strokeWidth={1.4} />
                <rect x={n.x} y={n.y} width={n.width} height={42} rx={8} fill={riskColor} fillOpacity={0.12} />
                <line x1={n.x} y1={n.y + 42} x2={n.x + n.width} y2={n.y + 42} stroke="var(--border-hairline)" strokeWidth={1} />
                <text x={n.x + n.width / 2} y={n.y + 16} textAnchor="middle" fontSize={10} fill="var(--text-muted)">
                  «{n.stereotype}»
                </text>
                <text x={n.x + n.width / 2} y={n.y + 33} textAnchor="middle" fontSize={12.5} fontWeight={600} fill="var(--text-primary)">
                  {n.name}
                </text>
                {n.lines.map((ln, li) => (
                  <text key={li} x={n.x + 12} y={n.y + 58 + li * 16} fontSize={11} fill="var(--text-secondary)">
                    {ln}
                  </text>
                ))}
              </g>
            );
          })}
        </>
      );
    }

    /* ==================== 5. C4 ARCHITECTURE ==================== */
    case 'c4': {
      const nodeMap = new Map(model.nodes.map((n) => [n.id, n]));
      return (
        <>
          {model.title && (
            <text x={model.width / 2} y={24} textAnchor="middle" fontSize={14.5} fontWeight={600} fill="var(--text-primary)">
              {model.title}
            </text>
          )}
          {/* Boundaries */}
          {model.boundaries.map((b) => (
            <g key={`c4b-${b.id}`}>
              <rect
                x={b.x}
                y={b.y}
                width={b.width}
                height={b.height}
                rx={10}
                fill="var(--bg-subtle)"
                fillOpacity={0.35}
                stroke="var(--border-strong)"
                strokeWidth={1.3}
                strokeDasharray="6 4"
              />
              <text x={b.x + 12} y={b.y + 20} fontSize={11.5} fontWeight={600} fill="var(--text-secondary)">
                {b.label}
                {b.typeLabel ? ` [${b.typeLabel}]` : ''}
              </text>
            </g>
          ))}
          {/* Nodes */}
          {model.nodes.map((n) => {
            const palette = n.external
              ? { fill: '#64748b', tint: 0.16, stroke: '#64748b' }
              : n.kind === 'person'
                ? { fill: '#1d4ed8', tint: 0.16, stroke: '#2563eb' }
                : n.kind === 'container' || n.kind === 'database' || n.kind === 'queue'
                  ? { fill: '#0284c7', tint: 0.14, stroke: '#0284c7' }
                  : n.kind === 'component'
                    ? { fill: '#0d9488', tint: 0.14, stroke: '#0d9488' }
                    : { fill: '#2563eb', tint: 0.15, stroke: '#2563eb' };
            const cx = n.x + n.width / 2;
            const headOffset = n.kind === 'person' ? 18 : 0;
            return (
              <g key={`c4n-${n.id}`}>
                {n.kind === 'database' ? (
                  <g>
                    <path
                      d={`M ${n.x} ${n.y + 8} L ${n.x} ${n.y + n.height - 8} A ${n.width / 2} 8 0 0 0 ${n.x + n.width} ${n.y + n.height - 8} L ${n.x + n.width} ${n.y + 8} Z`}
                      fill="var(--bg-surface)"
                      stroke={palette.stroke}
                      strokeWidth={1.5}
                    />
                    <path
                      d={`M ${n.x} ${n.y + 8} L ${n.x} ${n.y + n.height - 8} A ${n.width / 2} 8 0 0 0 ${n.x + n.width} ${n.y + n.height - 8} L ${n.x + n.width} ${n.y + 8} Z`}
                      fill={palette.fill}
                      fillOpacity={palette.tint}
                    />
                    <ellipse cx={cx} cy={n.y + 8} rx={n.width / 2} ry={8} fill="var(--bg-surface)" stroke={palette.stroke} strokeWidth={1.5} />
                  </g>
                ) : (
                  <g>
                    <rect x={n.x} y={n.y} width={n.width} height={n.height} rx={n.kind === 'queue' ? 18 : 10} fill="var(--bg-surface)" stroke={palette.stroke} strokeWidth={1.5} />
                    <rect x={n.x} y={n.y} width={n.width} height={n.height} rx={n.kind === 'queue' ? 18 : 10} fill={palette.fill} fillOpacity={palette.tint} />
                  </g>
                )}
                {n.kind === 'person' && (
                  <g stroke={palette.stroke} strokeWidth={1.4} fill="none">
                    <circle cx={cx} cy={n.y + 13} r={5} />
                    <path d={`M ${cx - 9} ${n.y + 24} a 9 5 0 0 1 18 0`} />
                  </g>
                )}
                <text x={cx} y={n.y + 24 + headOffset} textAnchor="middle" fontSize={12.5} fontWeight={600} fill="var(--text-primary)">
                  {n.label}
                </text>
                {n.tech && (
                  <text x={cx} y={n.y + 39 + headOffset} textAnchor="middle" fontSize={10} fill="var(--text-muted)">
                    [{n.tech}]
                  </text>
                )}
                {n.descrLines.map((ln, li) => (
                  <text
                    key={li}
                    x={cx}
                    y={n.y + (n.tech ? 55 : 42) + headOffset + li * 14}
                    textAnchor="middle"
                    fontSize={10.5}
                    fill="var(--text-secondary)"
                  >
                    {ln}
                  </text>
                ))}
              </g>
            );
          })}
          {/* Relations */}
          {model.edges.map((e, idx) => {
            const from = nodeMap.get(e.from);
            const to = nodeMap.get(e.to);
            if (!from || !to) return null;
            const geom = connectBoxesCurve(from, to);
            const fullLbl = `${e.stepIndex ? `${e.stepIndex}. ` : ''}${e.label}${e.tech ? ` [${e.tech}]` : ''}`.trim();
            const lw = fullLbl ? measureVisualLineWidthPx(fullLbl, 10.5) + 12 : 0;
            return (
              <g key={`c4e-${idx}`}>
                <path
                  d={geom.path}
                  fill="none"
                  stroke="var(--text-secondary)"
                  strokeWidth={1.4}
                  strokeDasharray="4 3"
                  markerStart={e.bidirectional ? `url(#${markerPrefix}-arrow-start)` : undefined}
                  markerEnd={`url(#${markerPrefix}-arrow-end)`}
                />
                {fullLbl && (
                  <g>
                    <rect x={geom.labelX - lw / 2} y={geom.labelY - 10} width={lw} height={19} rx={5} fill="var(--bg-canvas)" stroke="var(--border-hairline)" strokeWidth={0.9} />
                    <text x={geom.labelX} y={geom.labelY + 3} textAnchor="middle" fontSize={10.5} fill="var(--text-secondary)">
                      {fullLbl}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </>
      );
    }

    /* ==================== 6. BLOCK DIAGRAM ==================== */
    case 'block': {
      const itemMap = new Map(model.items.map((it) => [it.id, it]));
      return (
        <>
          {model.title && (
            <text x={model.width / 2} y={24} textAnchor="middle" fontSize={14.5} fontWeight={600} fill="var(--text-primary)">
              {model.title}
            </text>
          )}
          {/* Groups first, then regular blocks */}
          {model.items
            .filter((it) => it.isGroup)
            .map((g) => (
              <g key={`bg-${g.id}`}>
                <rect x={g.x} y={g.y} width={g.width} height={g.height} rx={10} fill="var(--bg-subtle)" fillOpacity={0.55} stroke="var(--border-strong)" strokeWidth={1.2} strokeDasharray="5 3" />
                <text x={g.x + 12} y={g.y + 20} fontSize={11.5} fontWeight={600} fill="var(--text-secondary)">
                  {g.label}
                </text>
              </g>
            ))}
          {model.items
            .filter((it) => !it.isGroup)
            .map((it) => {
              const cx = it.x + it.width / 2;
              const cy = it.y + it.height / 2;
              return (
                <g key={`bi-${it.id}`}>
                  {it.shape === 'circle' ? (
                    <ellipse cx={cx} cy={cy} rx={it.width / 2} ry={it.height / 2} fill="var(--bg-surface)" stroke="var(--border-strong)" strokeWidth={1.4} />
                  ) : it.shape === 'diamond' ? (
                    <polygon points={`${cx},${it.y} ${it.x + it.width},${cy} ${cx},${it.y + it.height} ${it.x},${cy}`} fill="var(--bg-surface)" stroke="var(--border-strong)" strokeWidth={1.4} />
                  ) : it.shape === 'cylinder' ? (
                    <g>
                      <path
                        d={`M ${it.x} ${it.y + 6} L ${it.x} ${it.y + it.height - 6} A ${it.width / 2} 6 0 0 0 ${it.x + it.width} ${it.y + it.height - 6} L ${it.x + it.width} ${it.y + 6} Z`}
                        fill="var(--bg-surface)"
                        stroke="var(--border-strong)"
                        strokeWidth={1.4}
                      />
                      <ellipse cx={cx} cy={it.y + 6} rx={it.width / 2} ry={6} fill="var(--bg-subtle)" stroke="var(--border-strong)" strokeWidth={1.4} />
                    </g>
                  ) : (
                    <rect x={it.x} y={it.y} width={it.width} height={it.height} rx={it.shape === 'round' ? 14 : 7} fill="var(--bg-surface)" stroke="var(--border-strong)" strokeWidth={1.4} />
                  )}
                  <text x={cx} y={cy + 4} textAnchor="middle" fontSize={12} fontWeight={500} fill="var(--text-primary)">
                    {it.label}
                  </text>
                </g>
              );
            })}
          {model.edges.map((e, idx) => {
            const from = itemMap.get(e.from);
            const to = itemMap.get(e.to);
            if (!from || !to) return null;
            const geom = connectBoxesCurve(from, to);
            const lw = e.label ? measureVisualLineWidthPx(e.label, 11) + 12 : 0;
            return (
              <g key={`be-${idx}`}>
                <path
                  d={geom.path}
                  fill="none"
                  stroke="var(--text-secondary)"
                  strokeWidth={1.5}
                  strokeDasharray={e.dashed ? '4 4' : undefined}
                  markerStart={e.bidirectional ? `url(#${markerPrefix}-arrow-start)` : undefined}
                  markerEnd={`url(#${markerPrefix}-arrow-end)`}
                />
                {e.label && (
                  <g>
                    <rect x={geom.labelX - lw / 2} y={geom.labelY - 10} width={lw} height={19} rx={5} fill="var(--bg-canvas)" stroke="var(--border-hairline)" strokeWidth={0.9} />
                    <text x={geom.labelX} y={geom.labelY + 3} textAnchor="middle" fontSize={11} fill="var(--text-secondary)">
                      {e.label}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </>
      );
    }

    /* ==================== 7. KANBAN BOARD ==================== */
    case 'kanban': {
      const prioColor = (p?: string) => {
        const s = (p || '').toLowerCase();
        if (s.includes('very high')) return '#dc2626';
        if (s.includes('high')) return '#f97316';
        if (s.includes('very low')) return '#94a3b8';
        if (s.includes('low')) return '#10b981';
        return '#3b82f6';
      };
      return (
        <>
          {model.title && (
            <text x={model.width / 2} y={24} textAnchor="middle" fontSize={14.5} fontWeight={600} fill="var(--text-primary)">
              {model.title}
            </text>
          )}
          {model.columns.map((col) => (
            <g key={`kc-${col.id}`}>
              <rect x={col.x} y={col.y} width={col.width} height={col.height} rx={10} fill="var(--bg-subtle)" fillOpacity={0.6} stroke="var(--border-hairline)" strokeWidth={1.1} />
              <rect x={col.x} y={col.y} width={col.width} height={32} rx={10} fill={col.color} fillOpacity={0.14} />
              <text x={col.x + 12} y={col.y + 20} fontSize={12} fontWeight={600} fill="var(--text-primary)">
                {col.title}
              </text>
              <text x={col.x + col.width - 12} y={col.y + 20} textAnchor="end" fontSize={11} fill="var(--text-muted)">
                {col.cards.length}
              </text>
              {col.cards.map((card) => (
                <g key={`kcard-${card.id}`}>
                  <rect x={card.x} y={card.y} width={card.width} height={card.height} rx={7} fill="var(--bg-surface)" stroke="var(--border-hairline)" strokeWidth={1.1} />
                  {card.priority && (
                    <rect x={card.x} y={card.y + 6} width={3.5} height={card.height - 12} rx={2} fill={prioColor(card.priority)} />
                  )}
                  {card.lines.map((ln, li) => (
                    <text key={li} x={card.x + 11} y={card.y + 20 + li * 16} fontSize={11.5} fontWeight={500} fill="var(--text-primary)">
                      {ln}
                    </text>
                  ))}
                  {(card.ticket || card.assigned) && (
                    <text x={card.x + 11} y={card.y + card.height - 8} fontSize={10} fill="var(--text-muted)">
                      {[card.ticket, card.assigned ? `@${card.assigned}` : ''].filter(Boolean).join(' · ')}
                    </text>
                  )}
                </g>
              ))}
            </g>
          ))}
        </>
      );
    }

    /* ==================== 8. ARCHITECTURE DIAGRAM ==================== */
    case 'architecture': {
      const nodeMap = new Map(model.nodes.map((n) => [n.id, n]));
      const sidePoint = (n: { x: number; y: number; width: number; height: number }, side: 'L' | 'R' | 'T' | 'B') => {
        if (side === 'L') return { x: n.x, y: n.y + n.height / 2 };
        if (side === 'R') return { x: n.x + n.width, y: n.y + n.height / 2 };
        if (side === 'T') return { x: n.x + n.width / 2, y: n.y };
        return { x: n.x + n.width / 2, y: n.y + n.height };
      };
      return (
        <>
          {model.title && (
            <text x={model.width / 2} y={24} textAnchor="middle" fontSize={14.5} fontWeight={600} fill="var(--text-primary)">
              {model.title}
            </text>
          )}
          {model.groups.map((g) => (
            <g key={`ag-${g.id}`}>
              <rect x={g.x} y={g.y} width={g.width} height={g.height} rx={12} fill="var(--bg-subtle)" fillOpacity={0.45} stroke="var(--border-strong)" strokeWidth={1.2} strokeDasharray="6 4" />
              <text x={g.x + 12} y={g.y + 20} fontSize={11.5} fontWeight={600} fill="var(--text-secondary)">
                {g.label}
              </text>
            </g>
          ))}
          {model.edges.map((e, idx) => {
            const from = nodeMap.get(e.from);
            const to = nodeMap.get(e.to);
            if (!from || !to) return null;
            const p1 = sidePoint(from, e.fromSide);
            const p2 = sidePoint(to, e.toSide);
            const midX = (p1.x + p2.x) / 2;
            const midY = (p1.y + p2.y) / 2;
            const isHoriz = e.fromSide === 'L' || e.fromSide === 'R';
            const d = isHoriz
              ? `M ${p1.x} ${p1.y} L ${midX} ${p1.y} L ${midX} ${p2.y} L ${p2.x} ${p2.y}`
              : `M ${p1.x} ${p1.y} L ${p1.x} ${midY} L ${p2.x} ${midY} L ${p2.x} ${p2.y}`;
            return (
              <path
                key={`ae-${idx}`}
                d={d}
                fill="none"
                stroke="var(--text-secondary)"
                strokeWidth={1.5}
                strokeLinejoin="round"
                markerStart={e.arrowStart ? `url(#${markerPrefix}-arrow-start)` : undefined}
                markerEnd={e.arrowEnd ? `url(#${markerPrefix}-arrow-end)` : undefined}
              />
            );
          })}
          {model.nodes.map((n) => {
            const cx = n.x + n.width / 2;
            const cy = n.y + n.height / 2;
            if (n.isJunction) {
              return <circle key={`an-${n.id}`} cx={cx} cy={cy} r={5} fill="var(--text-secondary)" />;
            }
            return (
              <g key={`an-${n.id}`}>
                <rect x={n.x} y={n.y} width={n.width} height={n.height} rx={10} fill="var(--bg-surface)" stroke="var(--border-strong)" strokeWidth={1.4} />
                {renderArchIcon(n.icon, cx, n.y + 22, '#0284c7')}
                <text x={cx} y={n.y + 49} textAnchor="middle" fontSize={11.5} fontWeight={500} fill="var(--text-primary)">
                  {n.label}
                </text>
              </g>
            );
          })}
        </>
      );
    }

    /* ==================== 9. PACKET DIAGRAM ==================== */
    case 'packet': {
      const { leftX, topY, bitWidth, rowHeight, bitsPerRow, rowCount } = model;
      return (
        <>
          {model.title && (
            <text x={model.width / 2} y={24} textAnchor="middle" fontSize={14.5} fontWeight={600} fill="var(--text-primary)">
              {model.title}
            </text>
          )}
          {/* Bit ruler 0..31 */}
          {Array.from({ length: bitsPerRow }, (_, b) => (
            <g key={`br-${b}`}>
              <text
                x={leftX + (b + 0.5) * bitWidth}
                y={topY - 8}
                textAnchor="middle"
                fontSize={9}
                fill="var(--text-muted)"
              >
                {b}
              </text>
              <line
                x1={leftX + b * bitWidth}
                y1={topY - 4}
                x2={leftX + b * bitWidth}
                y2={topY}
                stroke="var(--border-hairline)"
                strokeWidth={0.8}
              />
            </g>
          ))}
          {/* Row offset numbers */}
          {Array.from({ length: rowCount }, (_, r) => (
            <text
              key={`ro-${r}`}
              x={leftX - 8}
              y={topY + r * rowHeight + rowHeight / 2 + 4}
              textAnchor="end"
              fontSize={10}
              fill="var(--text-muted)"
            >
              {r * bitsPerRow}
            </text>
          ))}
          {/* Packet field cells */}
          {model.cells.map((cell, idx) => (
            <g key={`pc-${idx}`}>
              <rect
                x={cell.x}
                y={cell.y}
                width={cell.width}
                height={cell.height}
                fill={cell.color}
                fillOpacity={0.14}
                stroke="var(--border-strong)"
                strokeWidth={1.1}
              />
              <text
                x={cell.x + cell.width / 2}
                y={cell.y + cell.height / 2 + 4}
                textAnchor="middle"
                fontSize={cell.colSpan <= 2 ? 9.5 : 11.5}
                fontWeight={500}
                fill="var(--text-primary)"
              >
                {cell.label}
              </text>
            </g>
          ))}
        </>
      );
    }

    /* ==================== 10. RADAR CHART ==================== */
    case 'radar': {
      const { cx, cy, radius, min, max, ticks, axes, curves, graticule } = model;
      const range = Math.max(1e-6, max - min);
      const pointAt = (angle: number, r: number) => ({
        x: cx + r * Math.cos(angle),
        y: cy + r * Math.sin(angle),
      });
      return (
        <>
          {model.title && (
            <text x={model.width / 2} y={24} textAnchor="middle" fontSize={14.5} fontWeight={600} fill="var(--text-primary)">
              {model.title}
            </text>
          )}
          {/* Concentric graticule rings */}
          {Array.from({ length: ticks }, (_, i) => {
            const frac = (i + 1) / ticks;
            const r = radius * frac;
            if (graticule === 'circle') {
              return <circle key={`rg-${i}`} cx={cx} cy={cy} r={r} fill="none" stroke="var(--border-hairline)" strokeWidth={1} />;
            }
            const pts = axes
              .map((ax) => {
                const p = pointAt(ax.angleRad, r);
                return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
              })
              .join(' ');
            return <polygon key={`rg-${i}`} points={pts} fill="none" stroke="var(--border-hairline)" strokeWidth={1} />;
          })}
          {/* Spokes & axis labels */}
          {axes.map((ax) => {
            const end = pointAt(ax.angleRad, radius);
            const lbl = pointAt(ax.angleRad, radius + 18);
            const cos = Math.cos(ax.angleRad);
            const anchor = cos > 0.25 ? 'start' : cos < -0.25 ? 'end' : 'middle';
            return (
              <g key={`rax-${ax.id}`}>
                <line x1={cx} y1={cy} x2={end.x} y2={end.y} stroke="var(--border-hairline)" strokeWidth={1} />
                <text x={lbl.x} y={lbl.y + 4} textAnchor={anchor} fontSize={11.5} fontWeight={500} fill="var(--text-secondary)">
                  {ax.label}
                </text>
              </g>
            );
          })}
          {/* Series polygons */}
          {curves.map((c) => {
            const pts = axes.map((ax, i) => {
              const norm = Math.max(0, Math.min(1, ((c.values[i] ?? min) - min) / range));
              return pointAt(ax.angleRad, norm * radius);
            });
            const poly = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
            return (
              <g key={`rc-${c.id}`}>
                <polygon points={poly} fill={c.color} fillOpacity={0.2} stroke={c.color} strokeWidth={2.2} strokeLinejoin="round" />
                {pts.map((p, pi) => (
                  <circle key={pi} cx={p.x} cy={p.y} r={3.5} fill={c.color} stroke="var(--bg-canvas)" strokeWidth={1.3} />
                ))}
              </g>
            );
          })}
          {/* Legend */}
          {model.showLegend && (
            <g>
              {curves.map((c, idx) => {
                const startX = Math.max(24, model.width / 2 - curves.length * 56 + idx * 112);
                const ly = model.height - 18;
                return (
                  <g key={`rleg-${c.id}`}>
                    <rect x={startX} y={ly - 8} width={12} height={8} rx={2} fill={c.color} />
                    <text x={startX + 17} y={ly} fontSize={11} fill="var(--text-secondary)">
                      {c.label}
                    </text>
                  </g>
                );
              })}
            </g>
          )}
        </>
      );
    }

    /* ==================== 11. TREEMAP DIAGRAM ==================== */
    case 'treemap': {
      return (
        <>
          {model.title && (
            <text x={model.width / 2} y={24} textAnchor="middle" fontSize={14.5} fontWeight={600} fill="var(--text-primary)">
              {model.title}
            </text>
          )}
          {model.items.map((item, idx) => (
            <g key={`tm-${idx}`}>
              <rect
                x={item.x}
                y={item.y}
                width={item.width}
                height={item.height}
                rx={item.isGroup ? 7 : 5}
                fill={item.color}
                fillOpacity={item.isGroup ? 0.12 : 0.28}
                stroke={item.color}
                strokeOpacity={item.isGroup ? 0.65 : 0.55}
                strokeWidth={item.isGroup ? 1.3 : 1}
              />
              {item.isGroup && item.width >= 48 && item.height >= 22 && (
                <text x={item.x + 8} y={item.y + 15} fontSize={11} fontWeight={600} fill="var(--text-primary)">
                  {item.label}
                </text>
              )}
              {!item.isGroup && item.width >= 44 && item.height >= 26 && (
                <>
                  <text
                    x={item.x + item.width / 2}
                    y={item.y + item.height / 2 + (item.height >= 42 ? -2 : 4)}
                    textAnchor="middle"
                    fontSize={11.5}
                    fontWeight={600}
                    fill="var(--text-primary)"
                  >
                    {item.label}
                  </text>
                  {item.height >= 42 && (
                    <text
                      x={item.x + item.width / 2}
                      y={item.y + item.height / 2 + 13}
                      textAnchor="middle"
                      fontSize={10}
                      fill="var(--text-secondary)"
                    >
                      {item.value}
                    </text>
                  )}
                </>
              )}
            </g>
          ))}
        </>
      );
    }
  }
};

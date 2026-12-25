import React from 'react';
import {
  measureVisualLineWidthPx,
  type ClassRelationEnd,
  type MermaidExtendedModel,
} from '../utils/mermaidLight';

interface MermaidExtendedCanvasProps {
  model: MermaidExtendedModel;
  markerPrefix: string;
}

function polarToCartesian(cx: number, cy: number, r: number, angleRad: number) {
  return {
    x: cx + r * Math.cos(angleRad),
    y: cy + r * Math.sin(angleRad),
  };
}

function buildPieArcPath(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number
): string {
  const sweep = endAngle - startAngle;
  if (sweep >= Math.PI * 2 - 0.0001) {
    // Full circle slice
    return `M ${cx - r} ${cy} A ${r} ${r} 0 1 0 ${cx + r} ${cy} A ${r} ${r} 0 1 0 ${cx - r} ${cy} Z`;
  }
  const start = polarToCartesian(cx, cy, r, startAngle);
  const end = polarToCartesian(cx, cy, r, endAngle);
  const largeArc = sweep > Math.PI ? 1 : 0;
  return `M ${cx} ${cy} L ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)} Z`;
}

function computeBoxEdgeCurve(
  from: { x: number; y: number; width: number; height: number },
  to: { x: number; y: number; width: number; height: number },
  isHorizontal: boolean
): {
  path: string;
  labelX: number;
  labelY: number;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
} {
  const fCx = from.x + from.width / 2;
  const fCy = from.y + from.height / 2;
  const tCx = to.x + to.width / 2;
  const tCy = to.y + to.height / 2;

  if (isHorizontal) {
    const x1 = tCx >= fCx ? from.x + from.width : from.x;
    const x2 = tCx >= fCx ? to.x : to.x + to.width;
    const dx = Math.max(28, Math.abs(x2 - x1) * 0.45);
    const sign = x2 >= x1 ? 1 : -1;
    return {
      path: `M ${x1} ${fCy} C ${x1 + dx * sign} ${fCy}, ${x2 - dx * sign} ${tCy}, ${x2} ${tCy}`,
      labelX: (x1 + x2) / 2,
      labelY: (fCy + tCy) / 2 - 4,
      startX: x1 + 14 * sign,
      startY: fCy - 8,
      endX: x2 - 14 * sign,
      endY: tCy - 8,
    };
  }

  const y1 = tCy >= fCy ? from.y + from.height : from.y;
  const y2 = tCy >= fCy ? to.y : to.y + to.height;
  const dy = Math.max(26, Math.abs(y2 - y1) * 0.45);
  const sign = y2 >= y1 ? 1 : -1;
  return {
    path: `M ${fCx} ${y1} C ${fCx} ${y1 + dy * sign}, ${tCx} ${y2 - dy * sign}, ${tCx} ${y2}`,
    labelX: (fCx + tCx) / 2,
    labelY: (y1 + y2) / 2,
    startX: fCx + 12,
    startY: y1 + 14 * sign,
    endX: tCx + 12,
    endY: y2 - 14 * sign,
  };
}

function classMarkerUrl(
  markerPrefix: string,
  kind: ClassRelationEnd
): string | undefined {
  switch (kind) {
    case 'inheritance':
      return `url(#${markerPrefix}-uml-inherit)`;
    case 'composition':
      return `url(#${markerPrefix}-uml-comp)`;
    case 'aggregation':
      return `url(#${markerPrefix}-uml-aggr)`;
    case 'arrow':
      return `url(#${markerPrefix}-arrow-end)`;
    default:
      return undefined;
  }
}

function renderJourneyFace(score: number, cx: number, cy: number): React.ReactNode {
  const mouthPath =
    score >= 5
      ? `M ${cx - 4.5} ${cy + 1.2} Q ${cx} ${cy + 6.2} ${cx + 4.5} ${cy + 1.2}`
      : score === 4
        ? `M ${cx - 4} ${cy + 1.8} Q ${cx} ${cy + 4.8} ${cx + 4} ${cy + 1.8}`
        : score === 3
          ? `M ${cx - 4} ${cy + 3} L ${cx + 4} ${cy + 3}`
          : score === 2
            ? `M ${cx - 4} ${cy + 4.2} Q ${cx} ${cy + 1.5} ${cx + 4} ${cy + 4.2}`
            : `M ${cx - 4.5} ${cy + 5} Q ${cx} ${cy + 0.5} ${cx + 4.5} ${cy + 5}`;

  const faceStroke =
    score >= 4 ? '#10b981' : score === 3 ? '#f59e0b' : '#ef4444';

  return (
    <g>
      <circle
        cx={cx}
        cy={cy}
        r={9}
        fill="var(--bg-surface)"
        stroke={faceStroke}
        strokeWidth={1.5}
      />
      <circle cx={cx - 3} cy={cy - 2.2} r={1.1} fill={faceStroke} />
      <circle cx={cx + 3} cy={cy - 2.2} r={1.1} fill={faceStroke} />
      <path d={mouthPath} fill="none" stroke={faceStroke} strokeWidth={1.35} strokeLinecap="round" />
    </g>
  );
}

export const MermaidExtendedCanvas: React.FC<MermaidExtendedCanvasProps> = ({
  model,
  markerPrefix,
}) => {
  switch (model.kind) {
    /* ==================== 1. PIE CHART ==================== */
    case 'pie': {
      const legendTop =
        (model.title ? 44 : 18) +
        Math.max(
          8,
          Math.round((model.height - (model.title ? 44 : 18) - 20 - model.slices.length * 26) / 2)
        );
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
          {model.slices.map((s, idx) => {
            const d = buildPieArcPath(model.cx, model.cy, model.radius, s.startAngle, s.endAngle);
            const midAngle = (s.startAngle + s.endAngle) / 2;
            const labelPos = polarToCartesian(model.cx, model.cy, model.radius * 0.64, midAngle);
            const showSlicePct = s.percent >= 6;
            return (
              <g key={`pie-${idx}`}>
                <path
                  d={d}
                  fill={s.color}
                  fillOpacity={0.88}
                  stroke="var(--bg-surface)"
                  strokeWidth={2}
                />
                {showSlicePct && (
                  <text
                    x={labelPos.x}
                    y={labelPos.y + 4}
                    textAnchor="middle"
                    fontSize={11}
                    fontWeight={600}
                    fill="#ffffff"
                  >
                    {`${Math.round(s.percent)}%`}
                  </text>
                )}
              </g>
            );
          })}
          {/* Center subtle ring for modern clarity */}
          <circle
            cx={model.cx}
            cy={model.cy}
            r={28}
            fill="var(--bg-surface)"
            stroke="var(--border-hairline)"
            strokeWidth={1}
          />
          <text
            x={model.cx}
            y={model.cy + 4}
            textAnchor="middle"
            fontSize={11}
            fontWeight={600}
            fill="var(--text-secondary)"
          >
            100%
          </text>

          {/* Legend */}
          {model.slices.map((s, idx) => {
            const ly = legendTop + idx * 26;
            const valueText = model.showData
              ? `${s.label} (${s.value} · ${s.percent}%)`
              : `${s.label} (${s.percent}%)`;
            return (
              <g key={`leg-${idx}`}>
                <rect
                  x={model.legendX}
                  y={ly}
                  width={12}
                  height={12}
                  rx={3}
                  fill={s.color}
                  fillOpacity={0.9}
                />
                <text
                  x={model.legendX + 20}
                  y={ly + 10.5}
                  fontSize={12.5}
                  fill="var(--text-primary)"
                >
                  {valueText}
                </text>
              </g>
            );
          })}
        </>
      );
    }

    /* ==================== 2. CLASS DIAGRAM ==================== */
    case 'classDiagram': {
      const classMap = new Map(model.classes.map((c) => [c.id, c]));
      const isHorizontal = model.direction === 'LR' || model.direction === 'RL';
      return (
        <>
          <defs>
            <marker
              id={`${markerPrefix}-uml-inherit`}
              viewBox="0 0 12 12"
              refX="11"
              refY="6"
              markerWidth="9"
              markerHeight="9"
              orient="auto-start-reverse"
            >
              <path
                d="M 1 1.5 L 11 6 L 1 10.5 Z"
                fill="var(--bg-surface)"
                stroke="var(--text-secondary)"
                strokeWidth="1.4"
              />
            </marker>
            <marker
              id={`${markerPrefix}-uml-comp`}
              viewBox="0 0 14 10"
              refX="13"
              refY="5"
              markerWidth="10"
              markerHeight="8"
              orient="auto-start-reverse"
            >
              <path d="M 1 5 L 7 1 L 13 5 L 7 9 Z" fill="var(--text-secondary)" />
            </marker>
            <marker
              id={`${markerPrefix}-uml-aggr`}
              viewBox="0 0 14 10"
              refX="13"
              refY="5"
              markerWidth="10"
              markerHeight="8"
              orient="auto-start-reverse"
            >
              <path
                d="M 1 5 L 7 1 L 13 5 L 7 9 Z"
                fill="var(--bg-surface)"
                stroke="var(--text-secondary)"
                strokeWidth="1.4"
              />
            </marker>
          </defs>

          {model.title && (
            <text
              x={model.width / 2}
              y={24}
              textAnchor="middle"
              fontSize={14.5}
              fontWeight={600}
              fill="var(--text-primary)"
            >
              {model.title}
            </text>
          )}

          {model.edges.map((edge, idx) => {
            const from = classMap.get(edge.from);
            const to = classMap.get(edge.to);
            if (!from || !to) return null;
            const curve = computeBoxEdgeCurve(from, to, isHorizontal);
            const labelW = edge.label ? measureVisualLineWidthPx(edge.label, 11.5) + 14 : 0;
            return (
              <g key={`ce-${idx}`}>
                <path
                  d={curve.path}
                  fill="none"
                  stroke="var(--text-secondary)"
                  strokeWidth={1.45}
                  strokeDasharray={edge.dashed ? '5 4' : undefined}
                  markerStart={classMarkerUrl(markerPrefix, edge.startMarker)}
                  markerEnd={classMarkerUrl(markerPrefix, edge.endMarker)}
                />
                {edge.fromCardinality && (
                  <text
                    x={curve.startX}
                    y={curve.startY}
                    fontSize={10.5}
                    fill="var(--text-muted)"
                  >
                    {edge.fromCardinality}
                  </text>
                )}
                {edge.toCardinality && (
                  <text
                    x={curve.endX}
                    y={curve.endY}
                    fontSize={10.5}
                    fill="var(--text-muted)"
                  >
                    {edge.toCardinality}
                  </text>
                )}
                {edge.label && (
                  <g>
                    <rect
                      x={curve.labelX - labelW / 2}
                      y={curve.labelY - 10}
                      width={labelW}
                      height={20}
                      rx={5}
                      fill="var(--bg-surface)"
                      stroke="var(--border-hairline)"
                      strokeWidth={1}
                    />
                    <text
                      x={curve.labelX}
                      y={curve.labelY + 4}
                      textAnchor="middle"
                      fontSize={11.5}
                      fill="var(--text-secondary)"
                    >
                      {edge.label}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {model.classes.map((cls) => {
            const fieldsTop = cls.y + cls.headerHeight;
            const methodsTop = fieldsTop + cls.fieldsHeight;
            return (
              <g key={`cls-${cls.id}`}>
                <rect
                  x={cls.x}
                  y={cls.y}
                  width={cls.width}
                  height={cls.height}
                  rx={8}
                  fill="var(--bg-surface)"
                  stroke="var(--border-strong)"
                  strokeWidth={1.5}
                />
                {/* Header tint */}
                <path
                  d={`M ${cls.x + 8} ${cls.y} H ${cls.x + cls.width - 8} Q ${cls.x + cls.width} ${cls.y} ${cls.x + cls.width} ${cls.y + 8} V ${cls.y + cls.headerHeight} H ${cls.x} V ${cls.y + 8} Q ${cls.x} ${cls.y} ${cls.x + 8} ${cls.y} Z`}
                  fill="var(--bg-subtle)"
                />
                {cls.stereotype ? (
                  <>
                    <text
                      x={cls.x + cls.width / 2}
                      y={cls.y + 17}
                      textAnchor="middle"
                      fontSize={10.5}
                      fontStyle="italic"
                      fill="var(--text-muted)"
                    >
                      {cls.stereotype}
                    </text>
                    <text
                      x={cls.x + cls.width / 2}
                      y={cls.y + 36}
                      textAnchor="middle"
                      fontSize={13.5}
                      fontWeight={700}
                      fill="var(--text-primary)"
                    >
                      {cls.label}
                    </text>
                  </>
                ) : (
                  <text
                    x={cls.x + cls.width / 2}
                    y={cls.y + 22}
                    textAnchor="middle"
                    fontSize={13.5}
                    fontWeight={700}
                    fill="var(--text-primary)"
                  >
                    {cls.label}
                  </text>
                )}

                {cls.fieldsHeight > 0 && (
                  <>
                    <line
                      x1={cls.x}
                      y1={fieldsTop}
                      x2={cls.x + cls.width}
                      y2={fieldsTop}
                      stroke="var(--border-hairline)"
                      strokeWidth={1.2}
                    />
                    {cls.fields.map((f, fIdx) => (
                      <text
                        key={fIdx}
                        x={cls.x + 11}
                        y={fieldsTop + 17 + fIdx * 18}
                        fontSize={11.5}
                        fontFamily="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
                        fill="var(--text-secondary)"
                      >
                        {f}
                      </text>
                    ))}
                  </>
                )}

                {cls.methodsHeight > 0 && (
                  <>
                    <line
                      x1={cls.x}
                      y1={methodsTop}
                      x2={cls.x + cls.width}
                      y2={methodsTop}
                      stroke="var(--border-hairline)"
                      strokeWidth={1.2}
                    />
                    {cls.methods.map((m, mIdx) => (
                      <text
                        key={mIdx}
                        x={cls.x + 11}
                        y={methodsTop + 17 + mIdx * 18}
                        fontSize={11.5}
                        fontFamily="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
                        fill="var(--text-primary)"
                      >
                        {m}
                      </text>
                    ))}
                  </>
                )}
              </g>
            );
          })}
        </>
      );
    }

    /* ==================== 3. GANTT CHART ==================== */
    case 'gantt': {
      const barFill = (status: string, crit: boolean) => {
        if (crit || status === 'crit') return '#ef4444';
        if (status === 'done') return '#94a3b8';
        if (status === 'active') return '#3b82f6';
        return '#0ea5e9';
      };

      return (
        <>
          {model.title && (
            <text
              x={model.width / 2}
              y={24}
              textAnchor="middle"
              fontSize={14.5}
              fontWeight={600}
              fill="var(--text-primary)"
            >
              {model.title}
            </text>
          )}

          {/* Section subtle background bands */}
          {model.sections.map((sec, idx) => (
            <g key={`gsec-${idx}`}>
              <rect
                x={12}
                y={sec.y}
                width={model.width - 24}
                height={sec.height}
                rx={6}
                fill={idx % 2 === 0 ? 'var(--bg-subtle)' : 'transparent'}
                fillOpacity={0.45}
              />
              {sec.title && (
                <text
                  x={22}
                  y={sec.y + 17}
                  fontSize={11.5}
                  fontWeight={700}
                  fill={sec.color}
                >
                  {sec.title}
                </text>
              )}
            </g>
          ))}

          {/* Time axis & vertical gridlines */}
          <line
            x1={model.labelColWidth}
            y1={model.chartTop}
            x2={model.width - 18}
            y2={model.chartTop}
            stroke="var(--border-strong)"
            strokeWidth={1.2}
          />
          {model.ticks.map((tick, idx) => (
            <g key={`gtick-${idx}`}>
              <line
                x1={tick.x}
                y1={model.chartTop}
                x2={tick.x}
                y2={model.chartBottom}
                stroke="var(--border-hairline)"
                strokeWidth={1}
                strokeDasharray="3 3"
              />
              <text
                x={tick.x}
                y={model.chartTop - 8}
                textAnchor="middle"
                fontSize={10.5}
                fill="var(--text-muted)"
              >
                {tick.label}
              </text>
            </g>
          ))}

          {/* Task rows & bars */}
          {model.tasks.map((task, idx) => {
            const fill = barFill(task.status, task.crit);
            const cy = task.y + task.height / 2;
            const isMilestone = task.status === 'milestone';
            return (
              <g key={`gtask-${idx}`}>
                <text
                  x={model.labelColWidth - 12}
                  y={cy + 4}
                  textAnchor="end"
                  fontSize={12}
                  fill="var(--text-primary)"
                >
                  {task.label}
                </text>
                {isMilestone ? (
                  <polygon
                    points={`${task.x},${cy - 8} ${task.x + 8},${cy} ${task.x},${cy + 8} ${task.x - 8},${cy}`}
                    fill="#f59e0b"
                    stroke="var(--bg-surface)"
                    strokeWidth={1.5}
                  />
                ) : (
                  <>
                    <rect
                      x={task.x}
                      y={task.y}
                      width={task.width}
                      height={task.height}
                      rx={5}
                      fill={fill}
                      fillOpacity={task.status === 'done' ? 0.65 : 0.88}
                    />
                    {task.width >= 34 && (
                      <text
                        x={task.x + task.width / 2}
                        y={cy + 4}
                        textAnchor="middle"
                        fontSize={10.5}
                        fontWeight={600}
                        fill="#ffffff"
                      >
                        {task.durationLabel}
                      </text>
                    )}
                  </>
                )}
              </g>
            );
          })}
        </>
      );
    }

    /* ==================== 4. USER JOURNEY ==================== */
    case 'journey': {
      const actorColorMap = new Map(model.actors.map((a) => [a.name, a.color]));
      const legendY = model.title ? 44 : 18;
      const sectionBarY = model.laneTop - 38;

      // Build smooth path linking consecutive task card centers
      let journeyPath = '';
      model.tasks.forEach((t, idx) => {
        const cx = t.x + t.width / 2;
        const cy = t.y + t.height / 2;
        if (idx === 0) {
          journeyPath = `M ${cx} ${cy}`;
        } else {
          const prev = model.tasks[idx - 1];
          const px = prev.x + prev.width / 2;
          const py = prev.y + prev.height / 2;
          const mx = (px + cx) / 2;
          journeyPath += ` C ${mx} ${py}, ${mx} ${cy}, ${cx} ${cy}`;
        }
      });

      return (
        <>
          {model.title && (
            <text
              x={model.width / 2}
              y={24}
              textAnchor="middle"
              fontSize={14.5}
              fontWeight={600}
              fill="var(--text-primary)"
            >
              {model.title}
            </text>
          )}

          {/* Actor Legend */}
          {model.actors.length > 0 && (() => {
            let ax = 56;
            return model.actors.map((actor, idx) => {
              const itemX = ax;
              ax += measureVisualLineWidthPx(actor.name, 11.5) + 34;
              return (
                <g key={`jact-${idx}`}>
                  <circle cx={itemX} cy={legendY} r={5.5} fill={actor.color} />
                  <text
                    x={itemX + 10}
                    y={legendY + 4}
                    fontSize={11.5}
                    fill="var(--text-secondary)"
                  >
                    {actor.name}
                  </text>
                </g>
              );
            });
          })()}

          {/* Horizontal Score Guidelines (5 -> 1) */}
          {[5, 4, 3, 2, 1].map((score) => {
            const y = Math.round(model.laneTop + ((5 - score) / 4) * 168 + 26);
            return (
              <g key={`jscore-${score}`}>
                <line
                  x1={46}
                  y1={y}
                  x2={model.width - 18}
                  y2={y}
                  stroke="var(--border-hairline)"
                  strokeWidth={1}
                  strokeDasharray="3 4"
                />
                <text
                  x={32}
                  y={y + 4}
                  textAnchor="end"
                  fontSize={10.5}
                  fill="var(--text-muted)"
                >
                  {score}
                </text>
              </g>
            );
          })}

          {/* Section Columns & Headers */}
          {model.sections.map((sec, idx) => (
            <g key={`jsec-${idx}`}>
              <rect
                x={sec.x - 6}
                y={sectionBarY}
                width={sec.width + 12}
                height={26}
                rx={6}
                fill={sec.color}
                fillOpacity={0.16}
                stroke={sec.color}
                strokeOpacity={0.45}
                strokeWidth={1}
              />
              <text
                x={sec.x + sec.width / 2}
                y={sectionBarY + 17}
                textAnchor="middle"
                fontSize={12}
                fontWeight={600}
                fill="var(--text-primary)"
              >
                {sec.title}
              </text>
            </g>
          ))}

          {/* Connecting Journey Curve */}
          {journeyPath && (
            <path
              d={journeyPath}
              fill="none"
              stroke="var(--border-strong)"
              strokeWidth={2}
              strokeDasharray="5 4"
            />
          )}

          {/* Task Cards */}
          {model.tasks.map((task, idx) => (
            <g key={`jtask-${idx}`}>
              <rect
                x={task.x}
                y={task.y}
                width={task.width}
                height={task.height}
                rx={9}
                fill="var(--bg-surface)"
                stroke={task.color}
                strokeOpacity={0.65}
                strokeWidth={1.5}
              />
              <text
                x={task.x + task.width / 2}
                y={task.y + 18}
                textAnchor="middle"
                fontSize={12}
                fontWeight={500}
                fill="var(--text-primary)"
              >
                {task.lines.map((ln, lIdx) => (
                  <tspan key={lIdx} x={task.x + task.width / 2} dy={lIdx === 0 ? 0 : 16}>
                    {ln}
                  </tspan>
                ))}
              </text>

              {/* Satisfaction face indicator */}
              {renderJourneyFace(task.score, task.x + task.width - 14, task.y + task.height - 13)}

              {/* Actor dots on bottom-left */}
              {task.actors.map((aName, aIdx) => (
                <circle
                  key={`${aName}-${aIdx}`}
                  cx={task.x + 14 + aIdx * 13}
                  cy={task.y + task.height - 13}
                  r={4.8}
                  fill={actorColorMap.get(aName) || '#64748b'}
                  stroke="var(--bg-surface)"
                  strokeWidth={1.2}
                />
              ))}
            </g>
          ))}
        </>
      );
    }

    /* ==================== 5. ER DIAGRAM ==================== */
    case 'erDiagram': {
      const entityMap = new Map(model.entities.map((e) => [e.id, e]));
      return (
        <>
          {model.title && (
            <text
              x={model.width / 2}
              y={24}
              textAnchor="middle"
              fontSize={14.5}
              fontWeight={600}
              fill="var(--text-primary)"
            >
              {model.title}
            </text>
          )}

          {model.relations.map((rel, idx) => {
            const from = entityMap.get(rel.from);
            const to = entityMap.get(rel.to);
            if (!from || !to) return null;
            const curve = computeBoxEdgeCurve(from, to, false);
            const labelW = rel.label ? measureVisualLineWidthPx(rel.label, 11.5) + 14 : 0;
            return (
              <g key={`er-rel-${idx}`}>
                <path
                  d={curve.path}
                  fill="none"
                  stroke="var(--text-secondary)"
                  strokeWidth={1.5}
                  strokeDasharray={rel.dashed ? '5 4' : undefined}
                />
                <text
                  x={curve.startX}
                  y={curve.startY}
                  fontSize={10.5}
                  fontFamily="ui-monospace, monospace"
                  fill="var(--text-muted)"
                >
                  {rel.fromCard}
                </text>
                <text
                  x={curve.endX}
                  y={curve.endY}
                  fontSize={10.5}
                  fontFamily="ui-monospace, monospace"
                  fill="var(--text-muted)"
                >
                  {rel.toCard}
                </text>
                {rel.label && (
                  <g>
                    <rect
                      x={curve.labelX - labelW / 2}
                      y={curve.labelY - 10}
                      width={labelW}
                      height={20}
                      rx={5}
                      fill="var(--bg-surface)"
                      stroke="var(--border-hairline)"
                      strokeWidth={1}
                    />
                    <text
                      x={curve.labelX}
                      y={curve.labelY + 4}
                      textAnchor="middle"
                      fontSize={11.5}
                      fill="var(--text-secondary)"
                    >
                      {rel.label}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {model.entities.map((ent) => (
            <g key={`er-ent-${ent.id}`}>
              <rect
                x={ent.x}
                y={ent.y}
                width={ent.width}
                height={ent.height}
                rx={8}
                fill="var(--bg-surface)"
                stroke="var(--border-strong)"
                strokeWidth={1.5}
              />
              <path
                d={`M ${ent.x + 8} ${ent.y} H ${ent.x + ent.width - 8} Q ${ent.x + ent.width} ${ent.y} ${ent.x + ent.width} ${ent.y + 8} V ${ent.y + ent.headerHeight} H ${ent.x} V ${ent.y + 8} Q ${ent.x} ${ent.y} ${ent.x + 8} ${ent.y} Z`}
                fill="var(--bg-subtle)"
              />
              <text
                x={ent.x + ent.width / 2}
                y={ent.y + 22}
                textAnchor="middle"
                fontSize={13}
                fontWeight={700}
                fill="var(--text-primary)"
              >
                {ent.label}
              </text>
              {ent.attributes.length > 0 && (
                <line
                  x1={ent.x}
                  y1={ent.y + ent.headerHeight}
                  x2={ent.x + ent.width}
                  y2={ent.y + ent.headerHeight}
                  stroke="var(--border-hairline)"
                  strokeWidth={1.2}
                />
              )}
              {ent.attributes.map((attr, aIdx) => {
                const ay = ent.y + ent.headerHeight + 17 + aIdx * 20;
                return (
                  <g key={aIdx}>
                    <text
                      x={ent.x + 10}
                      y={ay}
                      fontSize={11}
                      fontFamily="ui-monospace, monospace"
                      fill="var(--text-muted)"
                    >
                      {attr.type}
                    </text>
                    <text
                      x={ent.x + 76}
                      y={ay}
                      fontSize={11.5}
                      fontWeight={500}
                      fill="var(--text-primary)"
                    >
                      {attr.name}
                    </text>
                    {attr.key && (
                      <text
                        x={ent.x + ent.width - 10}
                        y={ay}
                        textAnchor="end"
                        fontSize={10}
                        fontWeight={700}
                        fill="var(--accent)"
                      >
                        {attr.key}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          ))}
        </>
      );
    }

    /* ==================== 6. MINDMAP ==================== */
    case 'mindmap': {
      const nodeMap = new Map(model.nodes.map((n) => [n.id, n]));
      return (
        <>
          {/* Curved branches */}
          {model.nodes.map((node) => {
            if (!node.parentId) return null;
            const parent = nodeMap.get(node.parentId);
            if (!parent) return null;
            const x1 = parent.x + parent.width;
            const y1 = parent.y + parent.height / 2;
            const x2 = node.x;
            const y2 = node.y + node.height / 2;
            const mx = (x1 + x2) / 2;
            return (
              <path
                key={`mm-e-${node.id}`}
                d={`M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`}
                fill="none"
                stroke={node.color}
                strokeOpacity={0.7}
                strokeWidth={node.depth === 1 ? 2.2 : 1.5}
              />
            );
          })}

          {/* Nodes */}
          {model.nodes.map((node) => {
            const isRoot = node.depth === 0;
            const cx = node.x + node.width / 2;
            const startY =
              node.y + node.height / 2 - ((node.lines.length - 1) * 17) / 2 + 4.5;
            const rx = isRoot || node.shape === 'pill' ? Math.round(node.height / 2) : 9;
            return (
              <g key={`mm-n-${node.id}`}>
                <rect
                  x={node.x}
                  y={node.y}
                  width={node.width}
                  height={node.height}
                  rx={rx}
                  fill={isRoot ? node.color : 'var(--bg-surface)'}
                  stroke={node.color}
                  strokeWidth={isRoot ? 0 : node.depth === 1 ? 1.8 : 1.3}
                />
                <text
                  x={cx}
                  y={startY}
                  textAnchor="middle"
                  fontSize={isRoot ? 13.5 : 12.5}
                  fontWeight={isRoot ? 700 : node.depth === 1 ? 600 : 500}
                  fill={isRoot ? '#ffffff' : 'var(--text-primary)'}
                >
                  {node.lines.map((ln, lIdx) => (
                    <tspan key={lIdx} x={cx} dy={lIdx === 0 ? 0 : 17}>
                      {ln}
                    </tspan>
                  ))}
                </text>
              </g>
            );
          })}
        </>
      );
    }

    /* ==================== 7. TIMELINE ==================== */
    case 'timeline': {
      const firstCol = model.columns[0];
      const lastCol = model.columns[model.columns.length - 1];
      return (
        <>
          {model.title && (
            <text
              x={model.width / 2}
              y={24}
              textAnchor="middle"
              fontSize={14.5}
              fontWeight={600}
              fill="var(--text-primary)"
            >
              {model.title}
            </text>
          )}

          {/* Section header bands */}
          {model.sections.map((sec, idx) => (
            <g key={`tl-sec-${idx}`}>
              <rect
                x={sec.x}
                y={model.axisY - 58}
                width={sec.width}
                height={24}
                rx={6}
                fill={sec.color}
                fillOpacity={0.16}
              />
              <text
                x={sec.x + sec.width / 2}
                y={model.axisY - 42}
                textAnchor="middle"
                fontSize={11.5}
                fontWeight={600}
                fill="var(--text-primary)"
              >
                {sec.title}
              </text>
            </g>
          ))}

          {/* Main horizontal spine */}
          {firstCol && lastCol && (
            <line
              x1={firstCol.x + firstCol.width / 2}
              y1={model.axisY}
              x2={lastCol.x + lastCol.width / 2}
              y2={model.axisY}
              stroke="var(--border-strong)"
              strokeWidth={2.5}
            />
          )}

          {model.columns.map((col, idx) => {
            const cx = col.x + col.width / 2;
            const lastEvent = col.events[col.events.length - 1];
            return (
              <g key={`tl-col-${idx}`}>
                {lastEvent && (
                  <line
                    x1={cx}
                    y1={model.axisY + 14}
                    x2={cx}
                    y2={lastEvent.y}
                    stroke={col.color}
                    strokeOpacity={0.5}
                    strokeWidth={1.5}
                    strokeDasharray="3 3"
                  />
                )}
                <rect
                  x={col.x + 8}
                  y={model.axisY - 15}
                  width={col.width - 16}
                  height={30}
                  rx={15}
                  fill={col.color}
                />
                <text
                  x={cx}
                  y={model.axisY + 4.5}
                  textAnchor="middle"
                  fontSize={12.5}
                  fontWeight={700}
                  fill="#ffffff"
                >
                  {col.period}
                </text>

                {col.events.map((ev, eIdx) => {
                  const startY =
                    ev.y + ev.height / 2 - ((ev.lines.length - 1) * 16) / 2 + 4;
                  return (
                    <g key={eIdx}>
                      <rect
                        x={col.x}
                        y={ev.y}
                        width={col.width}
                        height={ev.height}
                        rx={8}
                        fill="var(--bg-surface)"
                        stroke="var(--border-hairline)"
                        strokeWidth={1.2}
                      />
                      <text
                        x={cx}
                        y={startY}
                        textAnchor="middle"
                        fontSize={12}
                        fill="var(--text-primary)"
                      >
                        {ev.lines.map((ln, lIdx) => (
                          <tspan key={lIdx} x={cx} dy={lIdx === 0 ? 0 : 16}>
                            {ln}
                          </tspan>
                        ))}
                      </text>
                    </g>
                  );
                })}
              </g>
            );
          })}
        </>
      );
    }

    /* ==================== 8. GIT GRAPH ==================== */
    case 'gitGraph': {
      const commitMap = new Map(model.commits.map((c) => [c.id, c]));
      return (
        <>
          {/* Branch lanes & labels */}
          {model.lanes.map((lane) => (
            <g key={`glane-${lane.name}`}>
              <rect
                x={14}
                y={lane.y - 12}
                width={Math.min(130, measureVisualLineWidthPx(lane.name, 12) + 22)}
                height={24}
                rx={6}
                fill={lane.color}
                fillOpacity={0.18}
                stroke={lane.color}
                strokeOpacity={0.5}
                strokeWidth={1}
              />
              <text
                x={24}
                y={lane.y + 4}
                fontSize={11.5}
                fontWeight={600}
                fill="var(--text-primary)"
              >
                {lane.name}
              </text>
              <line
                x1={lane.startX}
                y1={lane.y}
                x2={lane.endX}
                y2={lane.y}
                stroke={lane.color}
                strokeOpacity={0.32}
                strokeWidth={2}
                strokeDasharray="4 4"
              />
            </g>
          ))}

          {/* Parent -> Child edges (including branch-off and merge curves) */}
          {model.commits.map((commit) =>
            commit.parents.map((pId, pIdx) => {
              const parent = commitMap.get(pId);
              if (!parent) return null;
              const sameLane = parent.y === commit.y;
              const mx = (parent.x + commit.x) / 2;
              const d = sameLane
                ? `M ${parent.x} ${parent.y} L ${commit.x} ${commit.y}`
                : `M ${parent.x} ${parent.y} C ${mx} ${parent.y}, ${mx} ${commit.y}, ${commit.x} ${commit.y}`;
              return (
                <path
                  key={`ge-${commit.id}-${pId}-${pIdx}`}
                  d={d}
                  fill="none"
                  stroke={pIdx > 0 ? parent.color : commit.color}
                  strokeWidth={2.4}
                />
              );
            })
          )}

          {/* Commit nodes & tags */}
          {model.commits.map((c) => (
            <g key={`gc-${c.id}`}>
              {c.type === 'HIGHLIGHT' ? (
                <rect
                  x={c.x - 9}
                  y={c.y - 9}
                  width={18}
                  height={18}
                  rx={4}
                  fill={c.color}
                  stroke="var(--bg-surface)"
                  strokeWidth={2.2}
                />
              ) : (
                <circle
                  cx={c.x}
                  cy={c.y}
                  r={8.5}
                  fill={c.type === 'REVERSE' ? 'var(--bg-surface)' : c.color}
                  stroke={c.type === 'REVERSE' ? c.color : 'var(--bg-surface)'}
                  strokeWidth={2.2}
                />
              )}
              <text
                x={c.x}
                y={c.y + 23}
                textAnchor="middle"
                fontSize={10.5}
                fontFamily="ui-monospace, monospace"
                fill="var(--text-secondary)"
              >
                {c.id}
              </text>
              {c.tag && (() => {
                const tw = measureVisualLineWidthPx(c.tag, 10.5) + 14;
                return (
                  <g>
                    <rect
                      x={c.x - tw / 2}
                      y={c.y - 31}
                      width={tw}
                      height={18}
                      rx={5}
                      fill="var(--bg-subtle)"
                      stroke="var(--border-strong)"
                      strokeWidth={1}
                    />
                    <text
                      x={c.x}
                      y={c.y - 18.5}
                      textAnchor="middle"
                      fontSize={10.5}
                      fontWeight={600}
                      fill="var(--text-primary)"
                    >
                      {c.tag}
                    </text>
                  </g>
                );
              })()}
            </g>
          ))}
        </>
      );
    }
  }
};

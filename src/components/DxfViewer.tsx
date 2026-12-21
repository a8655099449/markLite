import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  FileText,
  ListTree,
  Maximize2,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
  ZoomIn,
  ZoomOut,
} from './ThemedIcons';
import {
  getActiveThemeId,
  getThemeById,
  subscribeActiveTheme,
} from '../constants/themes';
import type { ThemeId } from '../types/editor';
import { loadDxfBytesForDoc, saveDxfBytesForDoc } from '../utils/docBinaryStore';
import { readLocalBinaryFile } from '../utils/localFileBridge';
import {
  buildDxfMarkdownSummary,
  buildSampleMechanicalDxf,
  computePrimitivesBounds,
  findNearestSnapPoint,
  fitCameraToBounds,
  parseDxfBytes,
  parseDxfText,
  resolveAciColorHex,
  resolvePrimitiveColor,
  screenToWorld,
  worldToScreen,
  zoomCameraAtPoint,
  type DxfCamera2D,
  type DxfCanvasBgMode,
  type DxfParsedDrawing,
  type DxfPoint2D,
  type DxfSnapPoint,
} from '../utils/dxfParser';

export interface DxfViewerProps {
  docId: string;
  title: string;
  filePath?: string;
  fallbackText?: string;
  viewMode: 'preview' | 'source';
  onViewModeChange?: (mode: 'preview' | 'source') => void;
  onConvertToMarkdown?: (markdown: string, suggestedTitle: string) => void;
  onNotify?: (message: string) => void;
}

interface BgPalette {
  bg: string;
  gridMajor: string;
  gridMinor: string;
  axisX: string;
  axisY: string;
  isDark: boolean;
  hudText: string;
}

function resolveCanvasBgPalette(
  mode: DxfCanvasBgMode,
  themeIsDark: boolean,
  themeId: string
): BgPalette {
  const effectiveMode: Exclude<DxfCanvasBgMode, 'auto'> =
    mode !== 'auto'
      ? mode
      : themeId === 'blueprint'
        ? 'blueprint'
        : themeIsDark
          ? 'dark'
          : 'light';

  if (effectiveMode === 'blueprint') {
    return {
      bg: '#0b2540',
      gridMajor: 'rgba(125, 211, 252, 0.16)',
      gridMinor: 'rgba(125, 211, 252, 0.06)',
      axisX: 'rgba(248, 113, 113, 0.45)',
      axisY: 'rgba(74, 222, 128, 0.45)',
      isDark: true,
      hudText: '#e0f2fe',
    };
  }
  if (effectiveMode === 'dark') {
    return {
      bg: '#12161f',
      gridMajor: 'rgba(148, 163, 184, 0.14)',
      gridMinor: 'rgba(148, 163, 184, 0.05)',
      axisX: 'rgba(248, 113, 113, 0.45)',
      axisY: 'rgba(74, 222, 128, 0.45)',
      isDark: true,
      hudText: '#e2e8f0',
    };
  }
  return {
    bg: '#ffffff',
    gridMajor: 'rgba(15, 23, 42, 0.09)',
    gridMinor: 'rgba(15, 23, 42, 0.038)',
    axisX: 'rgba(220, 38, 38, 0.35)',
    axisY: 'rgba(22, 163, 74, 0.35)',
    isDark: false,
    hudText: '#0f172a',
  };
}

function resolveLineDash(lineType?: string): number[] {
  if (!lineType) return [];
  const upper = lineType.toUpperCase();
  if (upper.includes('CENTER') || upper.includes('DASHDOT')) {
    return [12, 4, 2.5, 4];
  }
  if (upper.includes('HIDDEN') || upper.includes('DASH')) {
    return [7, 4];
  }
  if (upper.includes('PHANTOM') || upper.includes('DIVIDE')) {
    return [12, 3.5, 2.5, 3.5, 2.5, 3.5];
  }
  if (upper.includes('DOT')) {
    return [2, 3.5];
  }
  return [];
}

function chooseNiceGridStep(scale: number): number {
  // Aim for major grid lines ~80..180 CSS pixels apart
  const targetWorld = 110 / Math.max(1e-6, scale);
  const exp = Math.floor(Math.log10(targetWorld));
  const base = Math.pow(10, exp);
  const norm = targetWorld / base;
  if (norm < 1.8) return base;
  if (norm < 4.2) return base * 2;
  if (norm < 8.5) return base * 5;
  return base * 10;
}

function formatCoord(v: number): string {
  if (!Number.isFinite(v)) return '0.00';
  const abs = Math.abs(v);
  if (abs >= 10000) return v.toFixed(1);
  if (abs >= 100) return v.toFixed(2);
  return v.toFixed(2);
}

async function copyPlainText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export const DxfViewer: React.FC<DxfViewerProps> = ({
  docId,
  title,
  filePath,
  fallbackText,
  viewMode,
  onViewModeChange,
  onConvertToMarkdown,
  onNotify,
}) => {
  const activeThemeId = useSyncExternalStore(
    subscribeActiveTheme,
    getActiveThemeId,
    () => 'pure' as ThemeId
  );
  const theme = getThemeById(activeThemeId);

  const [drawing, setDrawing] = useState<DxfParsedDrawing | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [bgMode, setBgMode] = useState<DxfCanvasBgMode>('auto');
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [layerPanelOpen, setLayerPanelOpen] = useState<boolean>(true);
  const [layerQuery, setLayerQuery] = useState<string>('');
  const [visibleLayers, setVisibleLayers] = useState<Set<string>>(() => new Set());

  // Interactive measurement state
  const [measureActive, setMeasureActive] = useState<boolean>(false);
  const [measureStart, setMeasureStart] = useState<DxfPoint2D | null>(null);
  const [measureEnd, setMeasureEnd] = useState<DxfPoint2D | null>(null);
  const [hoverWorld, setHoverWorld] = useState<DxfPoint2D | null>(null);
  const [hoverSnap, setHoverSnap] = useState<DxfSnapPoint | null>(null);

  // Source view state
  const [sourceQuery, setSourceQuery] = useState<string>('');

  // Viewport & Camera state
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>({
    width: 960,
    height: 600,
  });
  const [camera, setCamera] = useState<DxfCamera2D>({
    scale: 1,
    offsetX: 480,
    offsetY: 300,
  });
  const baseFitScaleRef = useRef<number>(1);
  const initialFittedDocRef = useRef<string>('');

  // Pointer pan tracking
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    origOffsetX: number;
    origOffsetY: number;
  }>({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    origOffsetX: 0,
    origOffsetY: 0,
  });

  const bgPalette = useMemo(
    () => resolveCanvasBgPalette(bgMode, theme.isDark, theme.id),
    [bgMode, theme.isDark, theme.id]
  );

  // Load & parse DXF bytes/text
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    const run = async () => {
      try {
        let bytes = await loadDxfBytesForDoc(docId);
        if (!bytes && filePath) {
          const diskBytes = await readLocalBinaryFile(filePath);
          if (diskBytes) {
            bytes = diskBytes;
            await saveDxfBytesForDoc(docId, diskBytes);
          }
        }

        if (cancelled) return;

        let parsed: DxfParsedDrawing | null = null;
        if (bytes && bytes.byteLength > 0) {
          parsed = parseDxfBytes(bytes);
        } else if (fallbackText && fallbackText.trim().length > 0) {
          parsed = parseDxfText(fallbackText);
        }

        if (!parsed) {
          setDrawing(null);
          setLoading(false);
          return;
        }

        const defaultVis = new Set(
          parsed.layers.filter((l) => l.visibleByDefault).map((l) => l.name)
        );
        initialFittedDocRef.current = '';
        setDrawing(parsed);
        setVisibleLayers(defaultVis);
        setMeasureStart(null);
        setMeasureEnd(null);
        setLoading(false);
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'DXF 图纸解析失败');
        setLoading(false);
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [docId, filePath, fallbackText]);

  const handleLoadSampleDxf = useCallback(async () => {
    const sampleText = buildSampleMechanicalDxf();
    const bytes = new TextEncoder().encode(sampleText);
    await saveDxfBytesForDoc(docId, bytes);
    const parsed = parseDxfText(sampleText);
    const defaultVis = new Set(
      parsed.layers.filter((l) => l.visibleByDefault).map((l) => l.name)
    );
    initialFittedDocRef.current = '';
    setDrawing(parsed);
    setVisibleLayers(defaultVis);
    setError(null);
    onNotify?.('已载入 2D 机械法兰端盖示例图纸');
  }, [docId, onNotify]);

  // Observe canvas container resize
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 16 && rect.height > 16) {
        setViewportSize((prev) =>
          Math.abs(prev.width - rect.width) < 0.5 &&
          Math.abs(prev.height - rect.height) < 0.5
            ? prev
            : { width: rect.width, height: rect.height }
        );
      }
    };

    updateSize();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateSize);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, [viewMode, layerPanelOpen, loading]);

  const handleFitToDrawing = useCallback(
    (targetDrawing?: DxfParsedDrawing | null, targetVis?: ReadonlySet<string>) => {
      const d = targetDrawing ?? drawing;
      if (!d) return;
      const vis = targetVis ?? visibleLayers;
      const activeBounds =
        vis.size > 0 ? computePrimitivesBounds(d.primitives, vis) : d.bounds;
      const fitted = fitCameraToBounds(
        activeBounds,
        viewportSize.width,
        viewportSize.height,
        44
      );
      baseFitScaleRef.current = fitted.scale;
      setCamera(fitted);
    },
    [drawing, visibleLayers, viewportSize.width, viewportSize.height]
  );

  // Auto-fit once when drawing + real viewport dimensions are ready
  useEffect(() => {
    if (!drawing || viewportSize.width < 40 || viewportSize.height < 40) return;
    const fitKey = `${docId}:${drawing.primitives.length}`;
    if (initialFittedDocRef.current !== fitKey) {
      initialFittedDocRef.current = fitKey;
      const fitted = fitCameraToBounds(
        drawing.bounds,
        viewportSize.width,
        viewportSize.height,
        44
      );
      baseFitScaleRef.current = fitted.scale;
      setCamera(fitted);
    }
  }, [docId, drawing, viewportSize.width, viewportSize.height]);

  // Attach non-passive wheel zoom listener centered at cursor
  useEffect(() => {
    const el = containerRef.current;
    if (!el || viewMode !== 'preview') return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.16 : 1 / 1.16;
      setCamera((prev) => zoomCameraAtPoint(prev, factor, cx, cy));
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [viewMode, loading]);

  // Escape clears active measurement points
  useEffect(() => {
    if (!measureActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (measureStart || measureEnd) {
          setMeasureStart(null);
          setMeasureEnd(null);
        } else {
          setMeasureActive(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [measureActive, measureStart, measureEnd]);

  // On-demand High-DPI 2D Canvas renderer (zero idle loop!)
  useEffect(() => {
    if (viewMode !== 'preview' || !drawing) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rafId = window.requestAnimationFrame(() => {
      const dpr = Math.min(2.5, Math.max(1, window.devicePixelRatio || 1));
      const w = Math.max(1, Math.floor(viewportSize.width));
      const h = Math.max(1, Math.floor(viewportSize.height));
      const targetPw = Math.floor(w * dpr);
      const targetPh = Math.floor(h * dpr);
      if (canvas.width !== targetPw || canvas.height !== targetPh) {
        canvas.width = targetPw;
        canvas.height = targetPh;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // 1. Background fill
      ctx.fillStyle = bgPalette.bg;
      ctx.fillRect(0, 0, w, h);

      // 2. Adaptive CAD coordinate grid & origin axes
      if (showGrid) {
        const majorStep = chooseNiceGridStep(camera.scale);
        const minorStep = majorStep / 5;
        const topLeftWorld = screenToWorld(camera, 0, 0);
        const botRightWorld = screenToWorld(camera, w, h);
        const minWX = Math.min(topLeftWorld.x, botRightWorld.x);
        const maxWX = Math.max(topLeftWorld.x, botRightWorld.x);
        const minWY = Math.min(topLeftWorld.y, botRightWorld.y);
        const maxWY = Math.max(topLeftWorld.y, botRightWorld.y);

        if (minorStep * camera.scale >= 12) {
          ctx.beginPath();
          ctx.strokeStyle = bgPalette.gridMinor;
          ctx.lineWidth = 1;
          const startMinorX = Math.floor(minWX / minorStep) * minorStep;
          for (let gx = startMinorX; gx <= maxWX; gx += minorStep) {
            const sx = Math.round(camera.offsetX + gx * camera.scale) + 0.5;
            ctx.moveTo(sx, 0);
            ctx.lineTo(sx, h);
          }
          const startMinorY = Math.floor(minWY / minorStep) * minorStep;
          for (let gy = startMinorY; gy <= maxWY; gy += minorStep) {
            const sy = Math.round(camera.offsetY - gy * camera.scale) + 0.5;
            ctx.moveTo(0, sy);
            ctx.lineTo(w, sy);
          }
          ctx.stroke();
        }

        ctx.beginPath();
        ctx.strokeStyle = bgPalette.gridMajor;
        ctx.lineWidth = 1;
        const startMajorX = Math.floor(minWX / majorStep) * majorStep;
        for (let gx = startMajorX; gx <= maxWX; gx += majorStep) {
          const sx = Math.round(camera.offsetX + gx * camera.scale) + 0.5;
          ctx.moveTo(sx, 0);
          ctx.lineTo(sx, h);
        }
        const startMajorY = Math.floor(minWY / majorStep) * majorStep;
        for (let gy = startMajorY; gy <= maxWY; gy += majorStep) {
          const sy = Math.round(camera.offsetY - gy * camera.scale) + 0.5;
          ctx.moveTo(0, sy);
          ctx.lineTo(w, sy);
        }
        ctx.stroke();

        // World Origin (0, 0) X/Y axes
        const orig = worldToScreen(camera, 0, 0);
        if (orig.y >= -2 && orig.y <= h + 2) {
          ctx.beginPath();
          ctx.strokeStyle = bgPalette.axisX;
          ctx.lineWidth = 1;
          ctx.moveTo(0, Math.round(orig.y) + 0.5);
          ctx.lineTo(w, Math.round(orig.y) + 0.5);
          ctx.stroke();
        }
        if (orig.x >= -2 && orig.x <= w + 2) {
          ctx.beginPath();
          ctx.strokeStyle = bgPalette.axisY;
          ctx.lineWidth = 1;
          ctx.moveTo(Math.round(orig.x) + 0.5, 0);
          ctx.lineTo(Math.round(orig.x) + 0.5, h);
          ctx.stroke();
        }
      }

      // 3. Render CAD Primitives
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      for (const prim of drawing.primitives) {
        if (!visibleLayers.has(prim.layer)) continue;

        const color = resolvePrimitiveColor(prim, drawing.layerMap, bgPalette.isDark);
        const layerInfo = drawing.layerMap[prim.layer];
        const effLineType =
          'lineType' in prim && prim.lineType && prim.lineType.toUpperCase() !== 'BYLAYER'
            ? prim.lineType
            : layerInfo?.lineType;
        const dash =
          prim.kind === 'line' ||
          prim.kind === 'polyline' ||
          prim.kind === 'circle' ||
          prim.kind === 'arc'
            ? resolveLineDash(effLineType)
            : [];

        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = 1.25;
        ctx.setLineDash(dash);

        switch (prim.kind) {
          case 'line': {
            const sx1 = camera.offsetX + prim.x1 * camera.scale;
            const sy1 = camera.offsetY - prim.y1 * camera.scale;
            const sx2 = camera.offsetX + prim.x2 * camera.scale;
            const sy2 = camera.offsetY - prim.y2 * camera.scale;
            if (
              (sx1 < -20 && sx2 < -20) ||
              (sx1 > w + 20 && sx2 > w + 20) ||
              (sy1 < -20 && sy2 < -20) ||
              (sy1 > h + 20 && sy2 > h + 20)
            ) {
              break;
            }
            ctx.beginPath();
            ctx.moveTo(sx1, sy1);
            ctx.lineTo(sx2, sy2);
            ctx.stroke();
            break;
          }

          case 'polyline': {
            if (prim.points.length < 2) break;
            ctx.beginPath();
            const p0 = prim.points[0];
            ctx.moveTo(
              camera.offsetX + p0.x * camera.scale,
              camera.offsetY - p0.y * camera.scale
            );
            for (let idx = 1; idx < prim.points.length; idx++) {
              const pt = prim.points[idx];
              ctx.lineTo(
                camera.offsetX + pt.x * camera.scale,
                camera.offsetY - pt.y * camera.scale
              );
            }
            if (prim.closed) {
              ctx.closePath();
            }
            ctx.stroke();
            break;
          }

          case 'circle': {
            const scx = camera.offsetX + prim.cx * camera.scale;
            const scy = camera.offsetY - prim.cy * camera.scale;
            const sr = prim.r * camera.scale;
            if (
              scx + sr < -10 ||
              scx - sr > w + 10 ||
              scy + sr < -10 ||
              scy - sr > h + 10 ||
              sr < 0.35
            ) {
              break;
            }
            ctx.beginPath();
            ctx.arc(scx, scy, sr, 0, Math.PI * 2);
            ctx.stroke();
            break;
          }

          case 'arc': {
            const scx = camera.offsetX + prim.cx * camera.scale;
            const scy = camera.offsetY - prim.cy * camera.scale;
            const sr = prim.r * camera.scale;
            if (
              scx + sr < -10 ||
              scx - sr > w + 10 ||
              scy + sr < -10 ||
              scy - sr > h + 10 ||
              sr < 0.35
            ) {
              break;
            }
            const twoPi = Math.PI * 2;
            const normS = ((prim.startRad % twoPi) + twoPi) % twoPi;
            const normE = ((prim.endRad % twoPi) + twoPi) % twoPi;
            ctx.beginPath();
            if (Math.abs(normE - normS) < 1e-5 && Math.abs(prim.endRad - prim.startRad) >= twoPi - 1e-4) {
              ctx.arc(scx, scy, sr, 0, twoPi);
            } else {
              // CAD world Y-up CCW arc corresponds to Canvas2D Y-down anticlockwise (-start -> -end)
              ctx.arc(scx, scy, sr, -normS, -normE, true);
            }
            ctx.stroke();
            break;
          }

          case 'solid': {
            if (prim.points.length < 3) break;
            ctx.setLineDash([]);
            ctx.beginPath();
            ctx.moveTo(
              camera.offsetX + prim.points[0].x * camera.scale,
              camera.offsetY - prim.points[0].y * camera.scale
            );
            for (let idx = 1; idx < prim.points.length; idx++) {
              ctx.lineTo(
                camera.offsetX + prim.points[idx].x * camera.scale,
                camera.offsetY - prim.points[idx].y * camera.scale
              );
            }
            ctx.closePath();
            ctx.globalAlpha = 0.72;
            ctx.fill();
            ctx.globalAlpha = 1;
            ctx.stroke();
            break;
          }

          case 'point': {
            const sx = camera.offsetX + prim.x * camera.scale;
            const sy = camera.offsetY - prim.y * camera.scale;
            ctx.setLineDash([]);
            ctx.beginPath();
            ctx.moveTo(sx - 3.5, sy);
            ctx.lineTo(sx + 3.5, sy);
            ctx.moveTo(sx, sy - 3.5);
            ctx.lineTo(sx, sy + 3.5);
            ctx.stroke();
            break;
          }

          case 'text': {
            const pxHeight = prim.height * camera.scale;
            if (pxHeight < 2.2 || pxHeight > 1200) break;
            const sx = camera.offsetX + prim.x * camera.scale;
            const sy = camera.offsetY - prim.y * camera.scale;
            if (sx < -400 || sx > w + 400 || sy < -300 || sy > h + 300) break;

            ctx.save();
            ctx.setLineDash([]);
            ctx.translate(sx, sy);
            if (Math.abs(prim.rotationRad) > 1e-4) {
              ctx.rotate(-prim.rotationRad);
            }
            ctx.font = `500 ${Math.max(7, pxHeight).toFixed(1)}px "Plus Jakarta Sans", "PingFang SC", "Microsoft YaHei", sans-serif`;
            ctx.textAlign = prim.hAlign;
            ctx.textBaseline =
              prim.vAlign === 'baseline'
                ? 'alphabetic'
                : prim.vAlign === 'bottom'
                  ? 'bottom'
                  : prim.vAlign === 'middle'
                    ? 'middle'
                    : 'top';
            const lines = prim.text.split('\n');
            const lineStep = pxHeight * 1.28;
            for (let li = 0; li < lines.length; li++) {
              ctx.fillText(lines[li], 0, li * lineStep);
            }
            ctx.restore();
            break;
          }
        }
      }

      ctx.setLineDash([]);

      // 4. Interactive Two-Point CAD Distance Measurement Overlay
      const activeTargetPt =
        measureEnd ?? (measureActive && measureStart ? hoverSnap ?? hoverWorld : null);

      if (measureStart && activeTargetPt) {
        const aScr = worldToScreen(camera, measureStart.x, measureStart.y);
        const bScr = worldToScreen(camera, activeTargetPt.x, activeTargetPt.y);

        // Dashed orthogonal ΔX / ΔY helper legs
        ctx.save();
        ctx.strokeStyle = bgPalette.isDark
          ? 'rgba(56, 189, 248, 0.45)'
          : 'rgba(2, 132, 199, 0.45)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(aScr.x, aScr.y);
        ctx.lineTo(bScr.x, aScr.y);
        ctx.lineTo(bScr.x, bScr.y);
        ctx.stroke();

        // Main measurement vector
        ctx.setLineDash([]);
        ctx.strokeStyle = bgPalette.isDark ? '#38bdf8' : '#0284c7';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(aScr.x, aScr.y);
        ctx.lineTo(bScr.x, bScr.y);
        ctx.stroke();

        // Endpoints A & B
        for (const pt of [aScr, bScr]) {
          ctx.fillStyle = bgPalette.isDark ? '#38bdf8' : '#0284c7';
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
          ctx.fill();
        }

        // Floating distance callout at midpoint
        const dist = Math.hypot(
          activeTargetPt.x - measureStart.x,
          activeTargetPt.y - measureStart.y
        );
        const uLabel = drawing.unitLabel === '无单位' ? '' : ` ${drawing.unitLabel}`;
        const label = `L = ${formatCoord(dist)}${uLabel}`;
        const midX = (aScr.x + bScr.x) * 0.5;
        const midY = (aScr.y + bScr.y) * 0.5 - 12;
        ctx.font = '600 11.5px "JetBrains Mono", ui-monospace, monospace';
        const tw = ctx.measureText(label).width;
        const boxW = tw + 14;
        const boxH = 22;
        ctx.fillStyle = bgPalette.isDark
          ? 'rgba(15, 23, 42, 0.92)'
          : 'rgba(255, 255, 255, 0.95)';
        ctx.strokeStyle = bgPalette.isDark ? '#38bdf8' : '#0284c7';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(midX - boxW * 0.5, midY - boxH * 0.5, boxW, boxH, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = bgPalette.isDark ? '#e0f2fe' : '#0369a1';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, midX, midY + 0.5);
        ctx.restore();
      } else if (measureStart) {
        const aScr = worldToScreen(camera, measureStart.x, measureStart.y);
        ctx.fillStyle = bgPalette.isDark ? '#38bdf8' : '#0284c7';
        ctx.beginPath();
        ctx.arc(aScr.x, aScr.y, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // 5. Snap indicator (Endpoint = square, Center = circle+cross, Midpoint = triangle)
      if (measureActive && hoverSnap) {
        const sScr = worldToScreen(camera, hoverSnap.x, hoverSnap.y);
        ctx.save();
        ctx.strokeStyle = bgPalette.isDark ? '#4ade80' : '#16a34a';
        ctx.lineWidth = 1.6;
        if (hoverSnap.kind === 'center') {
          ctx.beginPath();
          ctx.arc(sScr.x, sScr.y, 5.5, 0, Math.PI * 2);
          ctx.moveTo(sScr.x - 8, sScr.y);
          ctx.lineTo(sScr.x + 8, sScr.y);
          ctx.moveTo(sScr.x, sScr.y - 8);
          ctx.lineTo(sScr.x, sScr.y + 8);
          ctx.stroke();
        } else if (hoverSnap.kind === 'midpoint') {
          ctx.beginPath();
          ctx.moveTo(sScr.x, sScr.y - 6);
          ctx.lineTo(sScr.x + 5.5, sScr.y + 4.5);
          ctx.lineTo(sScr.x - 5.5, sScr.y + 4.5);
          ctx.closePath();
          ctx.stroke();
        } else {
          ctx.strokeRect(sScr.x - 5, sScr.y - 5, 10, 10);
        }
        ctx.restore();
      }

      ctx.restore();
    });

    return () => window.cancelAnimationFrame(rafId);
  }, [
    viewMode,
    drawing,
    viewportSize,
    camera,
    visibleLayers,
    bgPalette,
    showGrid,
    measureActive,
    measureStart,
    measureEnd,
    hoverWorld,
    hoverSnap,
  ]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.button !== 1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      origOffsetX: camera.offsetX,
      origOffsetY: camera.offsetY,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      if (!dragRef.current.moved && Math.hypot(dx, dy) >= 4) {
        dragRef.current.moved = true;
      }
      if (dragRef.current.moved) {
        setCamera((prev) => ({
          ...prev,
          offsetX: dragRef.current.origOffsetX + dx,
          offsetY: dragRef.current.origOffsetY + dy,
        }));
        return;
      }
    }

    const wPt = screenToWorld(camera, sx, sy);
    setHoverWorld(wPt);

    if (measureActive && drawing) {
      const snap = findNearestSnapPoint({
        primitives: drawing.primitives,
        visibleLayers,
        cam: camera,
        screenX: sx,
        screenY: sy,
        snapRadiusPx: 14,
      });
      setHoverSnap(snap);
    } else if (hoverSnap) {
      setHoverSnap(null);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    dragRef.current.moved = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    // Place two-point CAD measurement anchor on crisp click
    if (!wasMoved && e.button === 0 && measureActive && drawing) {
      const rect = e.currentTarget.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const snap = findNearestSnapPoint({
        primitives: drawing.primitives,
        visibleLayers,
        cam: camera,
        screenX: sx,
        screenY: sy,
        snapRadiusPx: 14,
      });
      const picked: DxfPoint2D = snap
        ? { x: snap.x, y: snap.y }
        : screenToWorld(camera, sx, sy);

      if (!measureStart || (measureStart && measureEnd)) {
        setMeasureStart(picked);
        setMeasureEnd(null);
      } else {
        setMeasureEnd(picked);
      }
    }
  };

  const handleZoomStep = (factor: number) => {
    setCamera((prev) =>
      zoomCameraAtPoint(
        prev,
        factor,
        viewportSize.width * 0.5,
        viewportSize.height * 0.5
      )
    );
  };

  const handleToggleLayer = (layerName: string) => {
    setVisibleLayers((prev) => {
      const next = new Set(prev);
      if (next.has(layerName)) {
        next.delete(layerName);
      } else {
        next.add(layerName);
      }
      return next;
    });
  };

  const handleToggleAllLayers = (visible: boolean) => {
    if (!drawing) return;
    setVisibleLayers(
      visible ? new Set(drawing.layers.map((l) => l.name)) : new Set()
    );
  };

  const handleExportPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${title || 'CAD图纸'}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    onNotify?.(`已导出 PNG 快照：${title || 'CAD图纸'}.png`);
  };

  const handleExtractMarkdown = () => {
    if (!drawing || !onConvertToMarkdown) return;
    const md = buildDxfMarkdownSummary(drawing, title || 'CAD 工程图纸');
    onConvertToMarkdown(md, `${title || 'CAD图纸'} 图纸报告`);
  };

  const filteredLayers = useMemo(() => {
    if (!drawing) return [];
    const q = layerQuery.trim().toLowerCase();
    if (!q) return drawing.layers;
    return drawing.layers.filter((l) => l.name.toLowerCase().includes(q));
  }, [drawing, layerQuery]);

  const filteredSourceLines = useMemo(() => {
    if (!drawing) return [];
    const rawLines = drawing.sourcePreviewText.split('\n');
    const q = sourceQuery.trim().toLowerCase();
    const out: Array<{ lineNo: number; text: string; isCodeLine: boolean }> = [];
    for (let idx = 0; idx < rawLines.length; idx++) {
      const text = rawLines[idx];
      const isCodeLine = idx % 2 === 0 && /^\s*\d+\s*$/.test(text);
      if (!q || text.toLowerCase().includes(q)) {
        out.push({ lineNo: idx + 1, text, isCodeLine });
      }
      if (out.length >= 2500) break;
    }
    return out;
  }, [drawing, sourceQuery]);

  const zoomPercent = Math.max(
    1,
    Math.round((camera.scale / Math.max(1e-6, baseFitScaleRef.current)) * 100)
  );

  const measuredMetrics = useMemo(() => {
    const target =
      measureEnd ?? (measureActive && measureStart ? hoverSnap ?? hoverWorld : null);
    if (!measureStart || !target) return null;
    const dx = target.x - measureStart.x;
    const dy = target.y - measureStart.y;
    return {
      dx,
      dy,
      dist: Math.hypot(dx, dy),
      locked: Boolean(measureEnd),
    };
  }, [measureStart, measureEnd, measureActive, hoverSnap, hoverWorld]);

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center bg-canvas text-xs text-ink-muted">
        正在解析 2D DXF 工程图纸...
      </div>
    );
  }

  if (error || !drawing) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-3 px-6 bg-canvas text-center">
        <AlertCircle className="w-8 h-8 text-ink-muted" aria-hidden="true" />
        <div className="space-y-1 max-w-md">
          <p className="text-sm font-semibold text-ink">
            {error || '当前会话未找到 DXF 图纸数据缓存'}
          </p>
          <p className="text-xs text-ink-muted leading-relaxed">
            支持打开本地 ASCII / Binary DXF 工程图纸（自动识别 UTF-8 与 GB18030 中文图层标注），或一键载入内置机械零件示例图纸。
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleLoadSampleDxf()}
          className="h-8 px-4 rounded-lg bg-accent text-accent-fg text-xs font-medium hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap"
        >
          载入示例机械图纸
        </button>
      </div>
    );
  }

  const unitSuffix = drawing.unitLabel === '无单位' ? '' : ` ${drawing.unitLabel}`;

  return (
    <div
      className="flex-1 min-w-0 min-h-0 flex flex-col bg-canvas text-ink select-none"
      data-dxf-primitives={drawing.primitives.length}
      data-dxf-visible-layers={visibleLayers.size}
      data-dxf-bg-mode={bgMode}
    >
      {/* Top Viewer Toolbar */}
      <div className="h-10 px-3 border-b border-hairline bg-surface flex items-center justify-between gap-2 shrink-0 overflow-x-auto">
        <div className="flex items-center gap-1.5 shrink-0">
          {onViewModeChange && (
            <div
              role="group"
              aria-label="DXF 视图切换"
              className="flex items-center p-0.5 rounded-lg bg-subtle border border-hairline mr-1"
            >
              <button
                type="button"
                aria-pressed={viewMode === 'preview'}
                onClick={() => onViewModeChange('preview')}
                className={`h-6 px-2 rounded-md text-[11px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                  viewMode === 'preview'
                    ? 'bg-surface text-ink shadow-2xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                <span>2D 图纸</span>
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'source'}
                onClick={() => onViewModeChange('source')}
                className={`h-6 px-2 rounded-md text-[11px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                  viewMode === 'source'
                    ? 'bg-surface text-ink shadow-2xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Code2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>DXF 源码</span>
              </button>
            </div>
          )}

          {viewMode === 'preview' && (
            <>
              <button
                type="button"
                onClick={() => handleZoomStep(1 / 1.25)}
                title="缩小图纸"
                aria-label="缩小图纸"
                className="h-7 w-7 rounded-md hover:bg-subtle text-ink-secondary hover:text-ink inline-flex items-center justify-center transition-colors cursor-pointer"
              >
                <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <span className="min-w-[46px] text-center text-[11px] font-mono tabular-nums text-ink-secondary">
                {zoomPercent}%
              </span>
              <button
                type="button"
                onClick={() => handleZoomStep(1.25)}
                title="放大图纸"
                aria-label="放大图纸"
                className="h-7 w-7 rounded-md hover:bg-subtle text-ink-secondary hover:text-ink inline-flex items-center justify-center transition-colors cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => handleFitToDrawing()}
                title="适应窗口显示全部图纸 (双击画布)"
                aria-label="适应图纸"
                className="h-7 px-2 rounded-md hover:bg-subtle text-xs text-ink-secondary hover:text-ink inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>适应图纸</span>
              </button>

              <div className="h-4 w-px bg-hairline mx-0.5" aria-hidden="true" />

              {/* Background Switcher */}
              <div
                role="group"
                aria-label="图纸底色模式"
                className="flex items-center p-0.5 rounded-lg bg-subtle border border-hairline"
              >
                {(
                  [
                    { id: 'auto', label: '跟随主题' },
                    { id: 'blueprint', label: '工程蓝图' },
                    { id: 'dark', label: 'CAD 黑底' },
                    { id: 'light', label: '白底图纸' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={bgMode === opt.id}
                    onClick={() => setBgMode(opt.id)}
                    className={`h-6 px-2 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      bgMode === opt.id
                        ? 'bg-surface text-ink shadow-2xs'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                aria-pressed={showGrid}
                onClick={() => setShowGrid((v) => !v)}
                className={`h-7 px-2 rounded-md text-xs inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                  showGrid
                    ? 'bg-subtle text-ink font-medium'
                    : 'text-ink-muted hover:bg-subtle hover:text-ink'
                }`}
              >
                <span>网格</span>
              </button>

              <button
                type="button"
                aria-pressed={measureActive}
                onClick={() => {
                  setMeasureActive((prev) => {
                    if (prev) {
                      setMeasureStart(null);
                      setMeasureEnd(null);
                    }
                    return !prev;
                  });
                }}
                title="两点捕捉测距（自动吸附端点、圆心与中点，按 Esc 取消）"
                className={`h-7 px-2.5 rounded-md text-xs inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                  measureActive
                    ? 'bg-accent text-accent-fg font-medium'
                    : 'hover:bg-subtle text-ink-secondary hover:text-ink'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                <span>测距</span>
              </button>
              {measureActive && (measureStart || measureEnd) && (
                <button
                  type="button"
                  onClick={() => {
                    setMeasureStart(null);
                    setMeasureEnd(null);
                  }}
                  title="清除当前测距标注"
                  aria-label="清除测距"
                  className="h-7 px-2 rounded-md hover:bg-subtle text-xs text-ink-muted hover:text-ink inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  <span>清除</span>
                </button>
              )}
            </>
          )}
        </div>

        {/* Right Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          {onConvertToMarkdown && (
            <button
              type="button"
              onClick={handleExtractMarkdown}
              title="提取图层、尺寸范围与图面技术标注为 Markdown 报告"
              className="h-7 px-2.5 rounded-md hover:bg-subtle text-xs text-ink-secondary hover:text-ink inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              <span>提取摘要</span>
            </button>
          )}

          {viewMode === 'preview' && (
            <>
              <button
                type="button"
                onClick={handleExportPng}
                title="将当前画布视图导出为高清 PNG 图片"
                className="h-7 px-2.5 rounded-md hover:bg-subtle text-xs text-ink-secondary hover:text-ink inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>导出 PNG</span>
              </button>

              <button
                type="button"
                aria-pressed={layerPanelOpen}
                aria-label="切换图层面板"
                onClick={() => setLayerPanelOpen((v) => !v)}
                className={`h-7 px-2.5 rounded-md text-xs inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                  layerPanelOpen
                    ? 'bg-subtle text-ink font-medium border border-hairline'
                    : 'hover:bg-subtle text-ink-secondary hover:text-ink'
                }`}
              >
                <ListTree className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  图层 ({visibleLayers.size}/{drawing.layers.length})
                </span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Main Content Body */}
      {viewMode === 'preview' ? (
        <div className="flex-1 min-w-0 min-h-0 flex overflow-hidden">
          {/* 2D Vector Canvas Stage */}
          <div
            ref={containerRef}
            className="flex-1 min-w-0 min-h-0 relative overflow-hidden"
          >
            <canvas
              ref={canvasRef}
              data-testid="dxf-vector-canvas"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerLeave={() => {
                setHoverSnap(null);
              }}
              onDoubleClick={() => handleFitToDrawing()}
              className={`block w-full h-full touch-none ${
                measureActive ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
              }`}
            />

            {/* Compact Measurement Readout Banner (only when measurement is active) */}
            {measureActive && (
              <div className="absolute top-3 left-3 px-3 py-1.5 rounded-lg bg-surface/95 border border-hairline text-xs text-ink flex items-center gap-2 pointer-events-none">
                {measuredMetrics ? (
                  <span className="font-mono tabular-nums">
                    距离 L: <strong>{formatCoord(measuredMetrics.dist)}{unitSuffix}</strong>
                    {' · '}
                    ΔX: {formatCoord(measuredMetrics.dx)}
                    {' · '}
                    ΔY: {formatCoord(measuredMetrics.dy)}
                    {hoverSnap
                      ? ` · 吸附${
                          hoverSnap.kind === 'center'
                            ? '圆心'
                            : hoverSnap.kind === 'midpoint'
                              ? '中点'
                              : '端点'
                        }`
                      : ''}
                  </span>
                ) : (
                  <span className="text-ink-secondary">
                    {measureStart
                      ? '请点击第二个目标点完成测距（支持吸附端点 / 圆心 / 中点）'
                      : '点击图纸任意端点或圆心开始两点测距（拖拽仍可平移画布）'}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Collapsible Right Layer Inspector */}
          {layerPanelOpen && (
            <aside
              aria-label="DXF 图层控制面板"
              className="w-60 shrink-0 border-l border-hairline bg-surface flex flex-col min-h-0"
            >
              <div className="px-3 py-2 border-b border-hairline flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-ink">图层列表</span>
                <div className="flex items-center gap-1 text-[11px]">
                  <button
                    type="button"
                    onClick={() => handleToggleAllLayers(true)}
                    className="px-1.5 py-0.5 rounded hover:bg-subtle text-ink-secondary hover:text-ink transition-colors cursor-pointer"
                  >
                    全显
                  </button>
                  <span className="text-ink-muted" aria-hidden="true">
                    ·
                  </span>
                  <button
                    type="button"
                    onClick={() => handleToggleAllLayers(false)}
                    className="px-1.5 py-0.5 rounded hover:bg-subtle text-ink-secondary hover:text-ink transition-colors cursor-pointer"
                  >
                    全隐
                  </button>
                  <button
                    type="button"
                    aria-label="关闭图层面板"
                    onClick={() => setLayerPanelOpen(false)}
                    className="ml-0.5 h-5 w-5 rounded hover:bg-subtle text-ink-muted hover:text-ink inline-flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {drawing.layers.length > 5 && (
                <div className="px-2.5 py-2 border-b border-hairline">
                  <div className="relative flex items-center">
                    <Search
                      className="w-3.5 h-3.5 text-ink-muted absolute left-2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={layerQuery}
                      onChange={(e) => setLayerQuery(e.target.value)}
                      placeholder="筛选图层名称..."
                      aria-label="筛选图层名称"
                      className="w-full h-7 pl-7 pr-2 rounded-md border border-hairline bg-canvas text-xs text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent"
                    />
                  </div>
                </div>
              )}

              <div className="flex-1 overflow-y-auto py-1">
                {filteredLayers.map((layer) => {
                  const checked = visibleLayers.has(layer.name);
                  const swatch = resolveAciColorHex(
                    layer.colorIndex,
                    bgPalette.isDark,
                    layer.trueColor
                  );
                  return (
                    <button
                      key={layer.name}
                      type="button"
                      role="switch"
                      aria-checked={checked}
                      aria-label={`图层 ${layer.name}`}
                      onClick={() => handleToggleLayer(layer.name)}
                      className={`w-full h-8 px-3 flex items-center justify-between gap-2 text-left text-xs hover:bg-subtle transition-colors cursor-pointer ${
                        checked ? 'text-ink' : 'text-ink-muted opacity-65'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0 flex-1">
                        <span
                          className={`w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 ${
                            checked
                              ? 'border-accent bg-accent text-accent-fg'
                              : 'border-strong bg-canvas'
                          }`}
                        >
                          {checked && <Check className="w-2.5 h-2.5" aria-hidden="true" />}
                        </span>
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0 border border-black/15"
                          style={{ backgroundColor: swatch }}
                          aria-hidden="true"
                        />
                        <span className="truncate font-medium" title={layer.name}>
                          {layer.name}
                        </span>
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-ink-muted shrink-0">
                        {layer.entityCount}
                      </span>
                    </button>
                  );
                })}

                {filteredLayers.length === 0 && (
                  <div className="px-3 py-6 text-center text-xs text-ink-muted">
                    未匹配到相关图层
                  </div>
                )}
              </div>
            </aside>
          )}
        </div>
      ) : (
        /* Read-Only Windowed DXF Group-Code Source Inspector */
        <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-canvas select-text">
          <div className="h-9 px-3 border-b border-hairline bg-subtle/50 flex items-center justify-between gap-3 shrink-0">
            <div className="relative flex items-center w-64 max-w-full">
              <Search
                className="w-3.5 h-3.5 text-ink-muted absolute left-2.5 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={sourceQuery}
                onChange={(e) => setSourceQuery(e.target.value)}
                placeholder="搜索 DXF 组码、段名或图元 (如 LWPOLYLINE)..."
                aria-label="搜索 DXF 源码"
                className="w-full h-6.5 pl-8 pr-2 rounded border border-hairline bg-surface text-xs text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent"
              />
            </div>

            <div className="flex items-center gap-2 text-[11px] text-ink-muted shrink-0">
              <span className="font-mono tabular-nums">
                共 {drawing.sourceTotalLines.toLocaleString()} 行
                {drawing.sourceTruncated ? '（已截取前 4,000 行高速预览）' : ''}
              </span>
              <button
                type="button"
                onClick={() => {
                  void copyPlainText(drawing.sourcePreviewText).then((ok) => {
                    if (ok) onNotify?.('已复制 DXF 源码预览片段');
                  });
                }}
                className="h-6 px-2 rounded border border-hairline bg-surface hover:bg-subtle text-ink inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Copy className="w-3 h-3" aria-hidden="true" />
                <span>复制源码片段</span>
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-auto font-mono text-xs leading-5 px-4 py-3">
            {filteredSourceLines.map((row) => (
              <div key={row.lineNo} className="flex items-baseline gap-4 hover:bg-subtle/60 px-1">
                <span className="w-12 text-right text-[11px] text-ink-muted tabular-nums select-none shrink-0">
                  {row.lineNo}
                </span>
                <span
                  className={
                    row.isCodeLine
                      ? 'text-ink-muted'
                      : /^(SECTION|ENDSEC|EOF|HEADER|TABLES|BLOCKS|ENTITIES|LAYER|BLOCK|ENDBLK)$/.test(
                            row.text.trim()
                          )
                        ? 'text-accent font-semibold'
                        : /^(LINE|LWPOLYLINE|POLYLINE|VERTEX|CIRCLE|ARC|ELLIPSE|SPLINE|INSERT|DIMENSION|TEXT|MTEXT|SOLID)$/.test(
                              row.text.trim()
                            )
                          ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                          : 'text-ink'
                  }
                >
                  {row.text || ' '}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Quiet Unboxed CAD Coordinate & Metadata Footer Strip */}
      <div className="h-7 px-3 border-t border-hairline bg-surface flex items-center justify-between gap-4 text-[11px] text-ink-muted shrink-0 overflow-hidden">
        <div className="flex items-center gap-2 font-mono tabular-nums whitespace-nowrap min-w-0">
          <span>
            X: {hoverWorld ? formatCoord(hoverWorld.x) : formatCoord(drawing.bounds.centerX)}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Y: {hoverWorld ? formatCoord(hoverWorld.y) : formatCoord(drawing.bounds.centerY)}
            {unitSuffix}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            图幅 {formatCoord(drawing.bounds.width)} × {formatCoord(drawing.bounds.height)}
            {unitSuffix}
          </span>
        </div>

        <div className="flex items-center gap-2 font-mono tabular-nums whitespace-nowrap shrink-0">
          <span>{drawing.acadVersion}</span>
          <span aria-hidden="true">·</span>
          <span>
            {drawing.format === 'binary' ? 'Binary' : drawing.encoding}
          </span>
          <span aria-hidden="true">·</span>
          <span>{drawing.primitives.length} 渲染图元</span>
        </div>
      </div>
    </div>
  );
};

export default DxfViewer;

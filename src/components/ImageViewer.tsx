import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Crop,
  Download,
  Eraser,
  Eye,
  FileOutput,
  FlipHorizontal2,
  FolderOpen,
  Maximize2,
  Minimize2,
  Paintbrush,
  Redo2,
  RotateCw,
  Save,
  Sparkles,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from './ThemedIcons';
import {
  loadImageBytesForDoc,
  loadImageFileForDoc,
  saveImageBytesForDoc,
} from '../utils/docBinaryStore';
import { getMimeTypeFromImageName } from '../utils/docType';
import {
  buildExpandedCanvasSvgBytes,
  isSvgzFileName,
  loadSvgzStreamForDisplay,
  normalizeImageBytesForDisplay,
} from '../utils/svgz';
import {
  compressImageLosslessSmart,
  compressImageVisuallyLossless,
  convertImageToWebp,
  cropImageBytes,
  runBrushWatermarkRemovalOnBytes,
  runDocumentWatermarkRemovalOnBytes,
  type BrushStroke,
  type LosslessCompressionResult,
  type NormalizedCropRect,
} from '../utils/imageProcessor';
import {
  convertFileSrcNative,
  isTauriNativeClient,
  readLocalBinaryFile,
  saveImageBytesToLocal,
} from '../utils/localFileBridge';
import { computeImageFitScale } from '../utils/imageStageMath';
import { useI18n } from '../i18n';
import { FileTypeIcon } from './FileTypeIcon';

interface ImageViewerProps {
  docId: string;
  title: string;
  filePath?: string;
  siblingIndex?: number;
  siblingCount?: number;
  onNavigateSibling?: (delta: -1 | 1) => void;
  onRevealDoc?: (filePath: string) => void;
  onInsertIntoDocument?: (file: File) => void;
  onNotify: (msg: string) => void;
  /** Enable Tauri frameless window drag-region on empty toolbar space */
  windowDragRegion?: boolean;
  /** Double-click handler on empty toolbar space (e.g. toggle maximize) */
  onToolbarDoubleClick?: () => void;
  /** Optional pinned right-side controls (e.g. open-in-editor & native window buttons) */
  trailingSlot?: React.ReactNode;
}

interface ImageHistoryEntry {
  bytes: Uint8Array;
  mimeType: string;
}

type ActiveImageTool = 'none' | 'compress' | 'crop' | 'watermark';
type CompressMode = 'visual' | 'strict' | 'webp';
type CropAspect = 'free' | '1:1' | '4:3' | '16:9' | '3:2';
type CropDragHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function extFromMime(mimeType: string, fallbackPath?: string): string {
  if (mimeType === 'image/webp') return 'webp';
  if (mimeType === 'image/jpeg') return 'jpg';
  if (mimeType === 'image/png') return 'png';
  if (mimeType === 'image/gif') return 'gif';
  if (mimeType === 'image/svg+xml') return 'svg';
  const ext = fallbackPath?.split('.').pop()?.toLowerCase();
  return ext || 'png';
}

const ASPECT_RATIO_VALUES: Record<CropAspect, number | null> = {
  free: null,
  '1:1': 1,
  '4:3': 4 / 3,
  '16:9': 16 / 9,
  '3:2': 3 / 2,
};

export const ImageViewer: React.FC<ImageViewerProps> = ({
  docId,
  title,
  filePath,
  siblingIndex = -1,
  siblingCount = 0,
  onNavigateSibling,
  onRevealDoc,
  onInsertIntoDocument,
  onNotify,
  windowDragRegion = false,
  onToolbarDoubleClick,
  trailingSlot,
}) => {
  const { tr } = useI18n();
  const stageRef = useRef<HTMLDivElement>(null);
  const imgBoxRef = useRef<HTMLDivElement>(null);

  const [history, setHistory] = useState<ImageHistoryEntry[]>([]);
  const [historyIdx, setHistoryIdx] = useState<number>(-1);
  const [hasUnsavedEdit, setHasUnsavedEdit] = useState<boolean>(false);
  const [loading, setLoading] = useState(true);
  const [loadingStatusMsg, setLoadingStatusMsg] = useState<string | null>(null);
  const [svgzInfo, setSvgzInfo] = useState<{
    decompressedBytes: number;
    optimizedBytes: number;
    optimizedImageCount: number;
    embeddedImageCount: number;
    expandedCanvas: boolean;
    originalSvgBytes: Uint8Array;
    expandedSvgBytes: Uint8Array | null;
    origViewBox?: string | null;
    expandedViewBox?: string;
  } | null>(null);
  const [busyMsg, setBusyMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const currentEntry = historyIdx >= 0 ? history[historyIdx] ?? null : null;
  const fileBytes = currentEntry?.bytes ?? null;
  const mimeType = currentEntry?.mimeType ?? 'image/png';
  const isSvg = mimeType === 'image/svg+xml';

  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [fastAssetFailed, setFastAssetFailed] = useState<boolean>(false);
  const [previewOverrideUrl, setPreviewOverrideUrl] = useState<string | null>(null);
  const [previewPendingResult, setPreviewPendingResult] = useState<{
    bytes: Uint8Array;
    mimeType: string;
  } | null>(null);
  const [holdingCompare, setHoldingCompare] = useState<boolean>(false);

  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [fitMode, setFitMode] = useState<boolean>(true);
  const [scale, setScale] = useState<number>(1);
  const [rotation, setRotation] = useState<number>(0);
  const [flipX, setFlipX] = useState<boolean>(false);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDraggingStage, setIsDraggingStage] = useState<boolean>(false);
  const dragStartRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  // Active image processing tool state
  const [activeTool, setActiveTool] = useState<ActiveImageTool>('none');

  // 1. 3-Tier Compression state
  const [compressMode, setCompressMode] = useState<CompressMode>('visual');
  const [compressQuality, setCompressQuality] = useState<number>(82);
  const [compressOutcome, setCompressOutcome] = useState<LosslessCompressionResult | null>(
    null
  );

  // 2. Crop state
  const [cropRect, setCropRect] = useState<NormalizedCropRect>({
    x: 0.1,
    y: 0.1,
    w: 0.8,
    h: 0.8,
  });
  const [cropAspect, setCropAspect] = useState<CropAspect>('free');
  const cropDragRef = useRef<{
    handle: CropDragHandle;
    startX: number;
    startY: number;
    startRect: NormalizedCropRect;
    boxW: number;
    boxH: number;
  } | null>(null);

  // 3. Watermark removal state
  const [wmMode, setWmMode] = useState<'document' | 'brush'>('document');
  const [wmStrength, setWmStrength] = useState<number>(52);
  const [wmPreserveRed, setWmPreserveRed] = useState<boolean>(true);
  const [brushRadiusPx, setBrushRadiusPx] = useState<number>(22);
  const [brushStrokes, setBrushStrokes] = useState<BrushStroke[]>([]);
  const isPaintingRef = useRef<boolean>(false);

  const isNative = isTauriNativeClient();

  // Sync object URL from current history entry
  useEffect(() => {
    if (!fileBytes) {
      setObjectUrl(null);
      return;
    }
    const blob = new Blob([fileBytes.slice().buffer], { type: mimeType });
    const url = URL.createObjectURL(blob);
    setObjectUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [fileBytes, mimeType]);

  // Sync preview override URL (for watermark before/after comparison)
  useEffect(() => {
    if (!previewPendingResult) {
      setPreviewOverrideUrl(null);
      return;
    }
    const blob = new Blob([previewPendingResult.bytes.slice().buffer], {
      type: previewPendingResult.mimeType,
    });
    const url = URL.createObjectURL(blob);
    setPreviewOverrideUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [previewPendingResult]);

  // Load initial image bytes from cache or disk fallback (streaming for .svgz & large images)
  useEffect(() => {
    let disposed = false;
    const abortCtrl = new AbortController();

    setLoading(true);
    setLoadingStatusMsg(null);
    setSvgzInfo(null);
    setErrorMsg(null);
    setFastAssetFailed(false);
    setHistory([]);
    setHistoryIdx(-1);
    setHasUnsavedEdit(false);
    setNaturalSize(null);
    setFitMode(true);
    setScale(1);
    setRotation(0);
    setFlipX(false);
    setOffset({ x: 0, y: 0 });
    setActiveTool('none');
    setCompressOutcome(null);
    setPreviewPendingResult(null);
    setBrushStrokes([]);

    const load = async () => {
      try {
        const isSvgzTarget = isSvgzFileName(filePath || title);
        const browserFile = loadImageFileForDoc(docId);

        // Fast streaming path for `.svgz` (avoids IPC Base64 explosion, V8 string limits, and Chromium 10MB XML attribute limits)
        if (isSvgzTarget) {
          let stream: ReadableStream<Uint8Array> | null = null;
          if (browserFile && typeof browserFile.stream === 'function') {
            stream = browserFile.stream();
          } else if (isNative && filePath) {
            const assetUrl = convertFileSrcNative(filePath);
            if (assetUrl) {
              try {
                const resp = await fetch(assetUrl, { signal: abortCtrl.signal });
                if (resp.ok && resp.body) {
                  stream = resp.body;
                }
              } catch (fetchErr) {
                if (abortCtrl.signal.aborted) return;
                console.warn('[ImageViewer] asset:// stream fallback:', fetchErr);
              }
            }
          }

          if (!stream) {
            let stored = await loadImageBytesForDoc(docId);
            if (!stored && filePath) {
              const diskBytes = await readLocalBinaryFile(filePath);
              if (diskBytes) {
                stored = { bytes: diskBytes, mimeType: 'image/svg+xml' };
              }
            }
            if (stored) {
              stream = new Blob([stored.bytes.buffer as ArrayBuffer]).stream();
            }
          }

          if (!stream) {
            throw new Error(
              tr(
                '未在当前会话缓存中找到图片数据，请重新从本地打开该图片文件',
                'Image data not found in current session cache; please reopen the image file from disk'
              )
            );
          }

          setLoadingStatusMsg(tr('正在流式解压 SVGZ 文件...', 'Streaming & decompressing SVGZ...'));
          const streamResult = await loadSvgzStreamForDisplay(stream, {
            signal: abortCtrl.signal,
            onProgress: (p) => {
              if (disposed) return;
              const mb = (p.decompressedBytes / (1024 * 1024)).toFixed(1);
              if (p.optimizedImageCount > 0) {
                setLoadingStatusMsg(
                  tr(
                    `正在流式解析超大 SVGZ（已解压 ${mb} MB，已智能瘦身 ${p.optimizedImageCount} 张超大内嵌图）...`,
                    `Streaming large SVGZ (${mb} MB decompressed, optimized ${p.optimizedImageCount} oversized embedded images)...`
                  )
                );
              } else {
                setLoadingStatusMsg(
                  tr(
                    `正在流式解压 SVGZ（已读取 ${mb} MB）...`,
                    `Decompressing SVGZ stream (${mb} MB)...`
                  )
                );
              }
            },
          });

          if (disposed) return;
          const finalBytes = streamResult.bytes;
          await saveImageBytesForDoc(docId, finalBytes, 'image/svg+xml');
          if (disposed) return;

          setHistory([{ bytes: finalBytes, mimeType: 'image/svg+xml' }]);
          setHistoryIdx(0);
          setSvgzInfo({
            decompressedBytes: streamResult.decompressedBytes,
            optimizedBytes: finalBytes.byteLength,
            optimizedImageCount: streamResult.optimizedImageCount,
            embeddedImageCount: streamResult.embeddedImageCount,
            expandedCanvas: false,
            originalSvgBytes: finalBytes,
            expandedSvgBytes: null,
          });
          return;
        }

        let stored = await loadImageBytesForDoc(docId);
        if (!stored && browserFile) {
          const bytes = new Uint8Array(await browserFile.arrayBuffer());
          const mime = getMimeTypeFromImageName(browserFile.name);
          await saveImageBytesForDoc(docId, bytes, mime);
          stored = { bytes, mimeType: mime };
        }
        if (!stored && filePath) {
          // Prefer asset:// stream for large local images so we skip IPC binary transfer
          if (isNative) {
            const assetUrl = convertFileSrcNative(filePath);
            if (assetUrl) {
              try {
                const resp = await fetch(assetUrl, { signal: abortCtrl.signal });
                if (resp.ok) {
                  const buf = new Uint8Array(await resp.arrayBuffer());
                  const mime = getMimeTypeFromImageName(filePath);
                  await saveImageBytesForDoc(docId, buf, mime);
                  stored = { bytes: buf, mimeType: mime };
                }
              } catch {
                if (abortCtrl.signal.aborted) return;
              }
            }
          }
          if (!stored) {
            const diskBytes = await readLocalBinaryFile(filePath);
            if (diskBytes) {
              const mime = getMimeTypeFromImageName(filePath);
              await saveImageBytesForDoc(docId, diskBytes, mime);
              stored = { bytes: diskBytes, mimeType: mime };
            }
          }
        }
        if (!stored) {
          throw new Error(
            tr(
              '未在当前会话缓存中找到图片数据，请重新从本地打开该图片文件',
              'Image data not found in current session cache; please reopen the image file from disk'
            )
          );
        }
        const normalized = normalizeImageBytesForDisplay(
          stored.bytes,
          stored.mimeType,
          filePath || title
        );
        if (disposed) return;
        setHistory([{ bytes: normalized.bytes, mimeType: normalized.mimeType }]);
        setHistoryIdx(0);
      } catch (err) {
        if (abortCtrl.signal.aborted) return;
        if (!disposed) {
          setErrorMsg(
            err instanceof Error ? err.message : tr('图片加载失败', 'Failed to load image')
          );
        }
      } finally {
        if (!disposed) {
          setLoading(false);
          setLoadingStatusMsg(null);
        }
      }
    };

    void load();

    return () => {
      disposed = true;
      abortCtrl.abort();
    };
  }, [docId, filePath, isNative, title, tr]);

  const pushEditedEntry = useCallback(
    (nextBytes: Uint8Array, nextMime: string) => {
      setHistory((prev) => {
        const sliced = prev.slice(0, historyIdx + 1);
        const next = [...sliced, { bytes: nextBytes, mimeType: nextMime }].slice(-20);
        setHistoryIdx(next.length - 1);
        return next;
      });
      setHasUnsavedEdit(true);
      void saveImageBytesForDoc(docId, nextBytes, nextMime);
    },
    [docId, historyIdx]
  );

  const canUndo = historyIdx > 0;
  const canRedo = historyIdx >= 0 && historyIdx < history.length - 1;

  const handleUndo = useCallback(() => {
    if (!canUndo) return;
    const target = history[historyIdx - 1];
    setHistoryIdx(historyIdx - 1);
    setPreviewPendingResult(null);
    setCompressOutcome(null);
    if (target) {
      void saveImageBytesForDoc(docId, target.bytes, target.mimeType);
    }
  }, [canUndo, docId, history, historyIdx]);

  const handleRedo = useCallback(() => {
    if (!canRedo) return;
    const target = history[historyIdx + 1];
    setHistoryIdx(historyIdx + 1);
    setPreviewPendingResult(null);
    setCompressOutcome(null);
    if (target) {
      void saveImageBytesForDoc(docId, target.bytes, target.mimeType);
    }
  }, [canRedo, docId, history, historyIdx]);

  // Keyboard shortcuts for Undo / Redo / Escape / Left-Right Sibling Image Switch
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isFormControl =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      if (e.key === 'Escape' && activeTool !== 'none') {
        e.preventDefault();
        setActiveTool('none');
        setPreviewPendingResult(null);
        setBrushStrokes([]);
        return;
      }

      if (
        !isFormControl &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        activeTool === 'none' &&
        siblingCount > 1 &&
        onNavigateSibling
      ) {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          onNavigateSibling(-1);
          return;
        }
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          onNavigateSibling(1);
          return;
        }
      }

      const mod = e.metaKey || e.ctrlKey;
      if (mod && !e.altKey) {
        const lower = e.key.toLowerCase();
        if (lower === 'z' && !e.shiftKey && canUndo) {
          e.preventDefault();
          handleUndo();
        } else if ((lower === 'y' || (lower === 'z' && e.shiftKey)) && canRedo) {
          e.preventDefault();
          handleRedo();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    activeTool,
    canRedo,
    canUndo,
    handleRedo,
    handleUndo,
    onNavigateSibling,
    siblingCount,
  ]);

  const computeFitScale = useCallback((natW: number, natH: number, rot: number): number | null => {
    const stage = stageRef.current;
    if (!stage) return null;
    return computeImageFitScale(stage.clientWidth, stage.clientHeight, natW, natH, rot, 48);
  }, []);

  // Track stageRef dimensions and recompute fit scale & recenter whenever stage resizes, image loads, or rotation changes in fitMode
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    const recalc = () => {
      const w = stage.clientWidth;
      const h = stage.clientHeight;
      if (w > 0 && h > 0) {
        setStageSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      }
      if (fitMode && naturalSize) {
        const next = computeFitScale(naturalSize.w, naturalSize.h, rotation);
        if (next !== null) {
          setScale(next);
          setOffset({ x: 0, y: 0 });
        }
      }
    };

    recalc();

    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      recalc();
    });
    ro.observe(stage);
    return () => ro.disconnect();
  }, [computeFitScale, fitMode, naturalSize, rotation]);

  const handleResetFit = useCallback(() => {
    setFitMode(true);
    setOffset({ x: 0, y: 0 });
    if (naturalSize) {
      const next = computeFitScale(naturalSize.w, naturalSize.h, rotation);
      if (next !== null) {
        setScale(next);
      }
    } else {
      setScale(1);
    }
  }, [computeFitScale, naturalSize, rotation]);

  const handleZoomBy = useCallback((delta: number) => {
    setFitMode(false);
    setScale((prev) =>
      Math.max(0.05, Math.min(8, Math.round((prev + delta) * 100) / 100))
    );
  }, []);

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (activeTool === 'crop' || activeTool === 'watermark') return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    setFitMode(false);
    setScale((prev) =>
      Math.max(0.05, Math.min(8, Math.round(prev * factor * 100) / 100))
    );
  };

  // --- Tool 1: 3-Tier Compression (Visual Lossless / Strict Lossless / High-Quality WebP) ---
  const runCompressionFor = useCallback(
    async (mode: CompressMode, qualityPct: number) => {
      if (!fileBytes || isSvg) return;
      setBusyMsg(
        mode === 'visual'
          ? tr('正在执行视觉无损压缩...', 'Running visually lossless compression...')
          : mode === 'webp'
            ? tr('正在生成高画质 WebP...', 'Generating high-quality WebP...')
            : tr('正在执行严格无损压缩...', 'Running strict lossless compression...')
      );
      try {
        const res =
          mode === 'visual'
            ? await compressImageVisuallyLossless(fileBytes, mimeType, qualityPct / 100)
            : mode === 'webp'
              ? await convertImageToWebp(fileBytes, mimeType, qualityPct / 100)
              : await compressImageLosslessSmart(fileBytes, mimeType);
        setCompressOutcome(res);
        setPreviewPendingResult({ bytes: res.bytes, mimeType: res.mimeType });
      } catch (err) {
        onNotify(
          err instanceof Error ? err.message : tr('图片压缩失败', 'Image compression failed')
        );
      } finally {
        setBusyMsg(null);
      }
    },
    [fileBytes, isSvg, mimeType, onNotify, tr]
  );

  // Re-run compression reactively (debounced) whenever mode or quality slider changes while panel is open
  useEffect(() => {
    if (activeTool !== 'compress' || !fileBytes || isSvg) return;
    const timer = window.setTimeout(() => {
      void runCompressionFor(compressMode, compressQuality);
    }, 140);
    return () => window.clearTimeout(timer);
  }, [activeTool, compressMode, compressQuality, fileBytes, isSvg, runCompressionFor]);

  const openCompressTool = () => {
    if (!fileBytes || isSvg) {
      onNotify(tr('SVG 矢量图无需光栅压缩', 'SVG vector graphics do not require raster compression'));
      return;
    }
    if (activeTool === 'compress') {
      setActiveTool('none');
      setPreviewPendingResult(null);
      return;
    }
    setCompressOutcome(null);
    setPreviewPendingResult(null);
    setActiveTool('compress');
  };

  const handleApplyCompression = () => {
    if (!compressOutcome) return;
    if (compressOutcome.savedBytes === 0 && compressOutcome.mimeType === mimeType) {
      onNotify(tr('当前图片已是最优体积，无需替换', 'Image is already at optimal size'));
      setActiveTool('none');
      setPreviewPendingResult(null);
      return;
    }
    pushEditedEntry(compressOutcome.bytes, compressOutcome.mimeType);
    setActiveTool('none');
    setPreviewPendingResult(null);
    onNotify(
      tr(
        `已应用压缩：${formatBytes(compressOutcome.originalBytes)} → ${formatBytes(
          compressOutcome.compressedBytes
        )} (-${compressOutcome.savedPercent}%)`,
        `Compression applied: ${formatBytes(compressOutcome.originalBytes)} → ${formatBytes(
          compressOutcome.compressedBytes
        )} (-${compressOutcome.savedPercent}%)`
      )
    );
  };

  // --- Tool 2: Interactive Crop ---
  const openCropTool = () => {
    if (!fileBytes || isSvg) {
      onNotify(tr('暂不支持裁剪 SVG 矢量图', 'Cropping SVG vector graphics is not supported'));
      return;
    }
    if (activeTool === 'crop') {
      setActiveTool('none');
      return;
    }
    setPreviewPendingResult(null);
    setActiveTool('crop');
    setCropAspect('free');
    setCropRect({ x: 0.1, y: 0.1, w: 0.8, h: 0.8 });
    handleResetFit();
  };

  const applyAspectPreset = (aspect: CropAspect) => {
    setCropAspect(aspect);
    const ratio = ASPECT_RATIO_VALUES[aspect];
    if (!ratio || !naturalSize) return;
    const swapped = rotation % 180 !== 0;
    const imgW = swapped ? naturalSize.h : naturalSize.w;
    const imgH = swapped ? naturalSize.w : naturalSize.h;
    const imgAspect = imgW / imgH;

    let w = 0.8;
    let h = (w * imgAspect) / ratio;
    if (h > 0.85) {
      h = 0.85;
      w = (h * ratio) / imgAspect;
    }
    w = Math.min(1, Math.max(0.1, w));
    h = Math.min(1, Math.max(0.1, h));
    setCropRect({ x: (1 - w) / 2, y: (1 - h) / 2, w, h });
  };

  useEffect(() => {
    if (activeTool !== 'crop') return;
    const onMove = (e: MouseEvent) => {
      const drag = cropDragRef.current;
      if (!drag) return;
      const dx = (e.clientX - drag.startX) / Math.max(1, drag.boxW);
      const dy = (e.clientY - drag.startY) / Math.max(1, drag.boxH);
      const r = drag.startRect;
      const minSize = 0.06;

      if (drag.handle === 'move') {
        const nx = Math.max(0, Math.min(1 - r.w, r.x + dx));
        const ny = Math.max(0, Math.min(1 - r.h, r.y + dy));
        setCropRect({ ...r, x: nx, y: ny });
        return;
      }

      let x1 = r.x;
      let y1 = r.y;
      let x2 = r.x + r.w;
      let y2 = r.y + r.h;

      if (drag.handle === 'nw' || drag.handle === 'sw') {
        x1 = Math.max(0, Math.min(x2 - minSize, x1 + dx));
      }
      if (drag.handle === 'ne' || drag.handle === 'se') {
        x2 = Math.min(1, Math.max(x1 + minSize, x2 + dx));
      }
      if (drag.handle === 'nw' || drag.handle === 'ne') {
        y1 = Math.max(0, Math.min(y2 - minSize, y1 + dy));
      }
      if (drag.handle === 'sw' || drag.handle === 'se') {
        y2 = Math.min(1, Math.max(y1 + minSize, y2 + dy));
      }

      const ratio = ASPECT_RATIO_VALUES[cropAspect];
      if (ratio && naturalSize) {
        const swapped = rotation % 180 !== 0;
        const imgW = swapped ? naturalSize.h : naturalSize.w;
        const imgH = swapped ? naturalSize.w : naturalSize.h;
        const imgAspect = imgW / imgH;
        const desiredH = ((x2 - x1) * imgAspect) / ratio;
        if (drag.handle === 'nw' || drag.handle === 'ne') {
          y1 = Math.max(0, y2 - desiredH);
        } else {
          y2 = Math.min(1, y1 + desiredH);
        }
      }

      setCropRect({
        x: x1,
        y: y1,
        w: Math.max(minSize, x2 - x1),
        h: Math.max(minSize, y2 - y1),
      });
    };

    const onUp = () => {
      cropDragRef.current = null;
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [activeTool, cropAspect, naturalSize, rotation]);

  const handleApplyCrop = async () => {
    if (!fileBytes) return;
    setBusyMsg(tr('正在裁剪图片...', 'Cropping image...'));
    try {
      const res = await cropImageBytes(fileBytes, mimeType, cropRect, {
        rotation,
        flipX,
      });
      setRotation(0);
      setFlipX(false);
      pushEditedEntry(res.bytes, res.mimeType);
      setActiveTool('none');
      onNotify(
        tr(
          `已裁剪为 ${res.width} × ${res.height} px`,
          `Cropped to ${res.width} × ${res.height} px`
        )
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : tr('裁剪失败', 'Crop failed'));
    } finally {
      setBusyMsg(null);
    }
  };

  // --- Tool 3: Dual-Mode Offline Watermark Removal ---
  const openWatermarkTool = () => {
    if (!fileBytes || isSvg) {
      onNotify(
        tr('暂不支持对 SVG 矢量图执行去水印', 'Watermark removal is not supported for SVG')
      );
      return;
    }
    if (activeTool === 'watermark') {
      setActiveTool('none');
      setPreviewPendingResult(null);
      setBrushStrokes([]);
      return;
    }
    setRotation(0);
    setFlipX(false);
    setPreviewPendingResult(null);
    setBrushStrokes([]);
    setActiveTool('watermark');
    handleResetFit();
  };

  const handleRunDocumentWatermarkPreview = async () => {
    if (!fileBytes) return;
    setBusyMsg(tr('正在消除文档平铺水印...', 'Removing tiled document watermark...'));
    try {
      const res = await runDocumentWatermarkRemovalOnBytes(fileBytes, mimeType, {
        strength: wmStrength,
        preserveRedStamps: wmPreserveRed,
      });
      setPreviewPendingResult(res);
    } catch (err) {
      onNotify(
        err instanceof Error
          ? err.message
          : tr('文档去水印处理失败', 'Document watermark removal failed')
      );
    } finally {
      setBusyMsg(null);
    }
  };

  const handleRunBrushWatermarkRepair = async () => {
    if (!fileBytes || brushStrokes.length === 0) {
      onNotify(
        tr(
          '请先在图片上涂抹需要去除的水印区域',
          'Paint over the watermark area on the image first'
        )
      );
      return;
    }
    setBusyMsg(tr('正在智能修补涂抹区域...', 'Inpainting painted region...'));
    try {
      const baseBytes = previewPendingResult?.bytes ?? fileBytes;
      const baseMime = previewPendingResult?.mimeType ?? mimeType;
      const res = await runBrushWatermarkRemovalOnBytes(
        baseBytes,
        baseMime,
        brushStrokes
      );
      setPreviewPendingResult(res);
      setBrushStrokes([]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : tr('局部修补失败', 'Local repair failed'));
    } finally {
      setBusyMsg(null);
    }
  };

  const handleCommitWatermarkResult = () => {
    if (!previewPendingResult) return;
    pushEditedEntry(previewPendingResult.bytes, previewPendingResult.mimeType);
    setPreviewPendingResult(null);
    setBrushStrokes([]);
    setActiveTool('none');
    onNotify(
      tr(
        '已应用去水印结果，可点击「保存」写回文件',
        'Watermark removal applied; click Save to write to disk'
      )
    );
  };

  // --- Save / Copy ---
  const handleSaveImage = async (forceSaveAs: boolean) => {
    if (!fileBytes) return;
    const ext = extFromMime(mimeType, filePath);
    const sameFormatAsDisk =
      Boolean(filePath) &&
      filePath!.toLowerCase().endsWith(`.${ext}`);
    const shouldSaveAs = forceSaveAs || !sameFormatAsDisk;

    try {
      const res = await saveImageBytesToLocal({
        bytes: fileBytes,
        filePath,
        defaultName: title || 'image',
        ext,
        forceSaveAs: shouldSaveAs,
      });
      if (!res.saved) return;
      setHasUnsavedEdit(false);
      onNotify(
        res.path
          ? tr(`图片已保存：${res.path}`, `Image saved: ${res.path}`)
          : tr('图片已导出下载', 'Image downloaded')
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : tr('保存图片失败', 'Failed to save image'));
    }
  };

  const handleCopyImage = async () => {
    if (!fileBytes) return;
    try {
      if (
        typeof ClipboardItem !== 'undefined' &&
        navigator.clipboard &&
        typeof navigator.clipboard.write === 'function'
      ) {
        if (mimeType === 'image/png') {
          const blob = new Blob([fileBytes.slice().buffer], { type: 'image/png' });
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
          onNotify(tr('图片已复制到剪贴板', 'Image copied to clipboard'));
          return;
        }
        if (objectUrl && naturalSize) {
          const img = new Image();
          img.src = objectUrl;
          await img.decode();
          const canvas = document.createElement('canvas');
          canvas.width = naturalSize.w;
          canvas.height = naturalSize.h;
          const ctx = canvas.getContext('2d');
          ctx?.drawImage(img, 0, 0);
          const pngBlob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob(resolve, 'image/png')
          );
          if (pngBlob) {
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
            onNotify(tr('图片已复制到剪贴板', 'Image copied to clipboard'));
            return;
          }
        }
      }
      onNotify(
        tr('当前环境暂不支持直接写入图片剪贴板', 'Clipboard image write is not supported here')
      );
    } catch {
      onNotify(
        tr('复制图片失败，请检查剪贴板权限', 'Failed to copy image; check clipboard permissions')
      );
    }
  };

  const cropPixelDims = useMemo(() => {
    if (!naturalSize) return null;
    const swapped = rotation % 180 !== 0;
    const w = swapped ? naturalSize.h : naturalSize.w;
    const h = swapped ? naturalSize.w : naturalSize.h;
    return {
      w: Math.max(1, Math.round(cropRect.w * w)),
      h: Math.max(1, Math.round(cropRect.h * h)),
    };
  }, [cropRect.h, cropRect.w, naturalSize, rotation]);

  const fastAssetUrl = useMemo(() => {
    // `.svgz` requires client-side gunzip decompression before browser <img> can render it
    if (!isNative || !filePath || fastAssetFailed || isSvgzFileName(filePath)) return null;
    return convertFileSrcNative(filePath);
  }, [fastAssetFailed, filePath, isNative]);

  const displayedSrc =
    previewOverrideUrl && !holdingCompare
      ? previewOverrideUrl
      : objectUrl || (historyIdx <= 0 ? fastAssetUrl : null);

  const showFastStage = Boolean(!errorMsg && displayedSrc);

  const isOverlayEditMode = activeTool === 'crop' || activeTool === 'watermark';

  return (
    <div className="w-full h-full flex-1 flex flex-col min-w-0 min-h-0 bg-canvas select-none">
      {/* Main Image Viewer Toolbar (single unified bar in both embedded & standalone modes) */}
      <div
        data-testid="image-viewer-toolbar"
        data-tauri-drag-region={windowDragRegion ? '' : undefined}
        onDoubleClick={(e) => {
          if (!onToolbarDoubleClick) return;
          if ((e.target as HTMLElement).closest('button, input, a, [role="button"]')) {
            return;
          }
          onToolbarDoubleClick();
        }}
        className="no-print h-10 px-3 border-b border-hairline bg-surface flex items-center gap-2 text-xs shrink-0"
      >
        <div
          data-tauri-drag-region={windowDragRegion ? '' : undefined}
          className="flex-1 min-w-0 h-full flex items-center justify-between gap-2 overflow-x-auto"
        >
        <div
          data-tauri-drag-region={windowDragRegion ? '' : undefined}
          className="flex items-center gap-2 shrink-0"
        >
          <FileTypeIcon
            kind="image"
            fileName={filePath || title}
            className="w-4 h-4 shrink-0"
          />
          <span
            data-tauri-drag-region={windowDragRegion ? '' : undefined}
            title={filePath || title || tr('图片预览', 'Image View')}
            className="font-medium text-ink truncate max-w-[160px]"
          >
            {title || tr('图片预览', 'Image View')}
          </span>
          {hasUnsavedEdit && (
            <span className="px-1.5 py-0.5 rounded bg-accent/15 text-accent text-[10px] font-medium">
              {tr('已编辑', 'Edited')}
            </span>
          )}
          {naturalSize && (
            <span
              data-tauri-drag-region={windowDragRegion ? '' : undefined}
              className="hidden lg:inline text-[11px] text-ink-muted tabular-nums"
            >
              {naturalSize.w} × {naturalSize.h}
            </span>
          )}
          {fileBytes && (
            <span
              data-tauri-drag-region={windowDragRegion ? '' : undefined}
              className="hidden lg:inline text-[11px] text-ink-muted tabular-nums"
            >
              · {formatBytes(fileBytes.byteLength)}
            </span>
          )}
          {siblingCount > 1 && siblingIndex >= 0 && onNavigateSibling && (
            <div className="inline-flex items-center gap-0.5 ml-1 pl-2 border-l border-hairline">
              <button
                type="button"
                onClick={() => onNavigateSibling(-1)}
                aria-label={tr('上一张图片', 'Previous image')}
                title={tr('上一张图片 (←)', 'Previous image (←)')}
                className="p-0.5 rounded text-ink-secondary hover:text-ink hover:bg-subtle cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <span className="text-[11px] text-ink-muted tabular-nums px-0.5">
                {siblingIndex + 1}/{siblingCount}
              </span>
              <button
                type="button"
                onClick={() => onNavigateSibling(1)}
                aria-label={tr('下一张图片', 'Next image')}
                title={tr('下一张图片 (→)', 'Next image (→)')}
                className="p-0.5 rounded text-ink-secondary hover:text-ink hover:bg-subtle cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        {/* Center Controls: Zoom / Transform / Image Tools */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            disabled={isOverlayEditMode}
            onClick={() => handleZoomBy(-0.2)}
            aria-label={tr('缩小', 'Zoom out')}
            title={tr('缩小', 'Zoom out')}
            className="p-1 rounded-md text-ink-secondary hover:text-ink hover:bg-subtle disabled:opacity-35 cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <span className="text-xs text-ink-secondary tabular-nums w-10 text-center">
            {isOverlayEditMode ? tr('适配', 'Fit') : `${Math.round(scale * 100)}%`}
          </span>
          <button
            type="button"
            disabled={isOverlayEditMode}
            onClick={() => handleZoomBy(0.2)}
            aria-label={tr('放大', 'Zoom in')}
            title={tr('放大', 'Zoom in')}
            className="p-1 rounded-md text-ink-secondary hover:text-ink hover:bg-subtle disabled:opacity-35 cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={isOverlayEditMode}
            onClick={handleResetFit}
            aria-label={tr('适应窗口', 'Fit to window')}
            title={tr('适应窗口', 'Fit to window')}
            className={`p-1 rounded-md disabled:opacity-35 cursor-pointer ${
              fitMode && !isOverlayEditMode
                ? 'bg-subtle text-accent'
                : 'text-ink-secondary hover:text-ink hover:bg-subtle'
            }`}
          >
            <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={activeTool === 'watermark'}
            onClick={() => {
              const nextRot = (rotation + 90) % 360;
              setRotation(nextRot);
              if (fitMode) {
                setOffset({ x: 0, y: 0 });
                if (naturalSize) {
                  const next = computeFitScale(naturalSize.w, naturalSize.h, nextRot);
                  if (next !== null) setScale(next);
                }
              }
            }}
            aria-label={tr('旋转 90°', 'Rotate 90°')}
            title={tr('旋转 90°', 'Rotate 90°')}
            className="p-1 rounded-md text-ink-secondary hover:text-ink hover:bg-subtle disabled:opacity-35 cursor-pointer"
          >
            <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={activeTool === 'watermark'}
            onClick={() => setFlipX((f) => !f)}
            aria-label={tr('水平翻转', 'Flip horizontally')}
            title={tr('水平翻转', 'Flip horizontally')}
            aria-pressed={flipX}
            className={`p-1 rounded-md disabled:opacity-35 cursor-pointer ${
              flipX
                ? 'bg-subtle text-accent'
                : 'text-ink-secondary hover:text-ink hover:bg-subtle'
            }`}
          >
            <FlipHorizontal2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <div className="w-px h-4 bg-hairline mx-1" aria-hidden="true" />

          {/* 1. Smart Compress (Visual Lossless / Strict Lossless / WebP) */}
          <button
            type="button"
            disabled={!fileBytes || isSvg}
            onClick={openCompressTool}
            aria-pressed={activeTool === 'compress'}
            title={tr(
              '图片压缩（视觉无损 / 严格无损 / WebP）',
              'Compress image (Visually Lossless / Strict Lossless / WebP)'
            )}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md transition-colors disabled:opacity-35 cursor-pointer ${
              activeTool === 'compress'
                ? 'bg-accent text-white'
                : 'text-ink-secondary hover:text-ink hover:bg-subtle'
            }`}
          >
            <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{tr('压缩', 'Compress')}</span>
          </button>

          {/* 2. Crop */}
          <button
            type="button"
            disabled={!fileBytes || isSvg}
            onClick={openCropTool}
            aria-pressed={activeTool === 'crop'}
            title={tr('自由或按比例裁剪图片', 'Crop image freely or by aspect ratio')}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md transition-colors disabled:opacity-35 cursor-pointer ${
              activeTool === 'crop'
                ? 'bg-accent text-white'
                : 'text-ink-secondary hover:text-ink hover:bg-subtle'
            }`}
          >
            <Crop className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{tr('裁剪', 'Crop')}</span>
          </button>

          {/* 3. Watermark Removal */}
          <button
            type="button"
            disabled={!fileBytes || isSvg}
            onClick={openWatermarkTool}
            aria-pressed={activeTool === 'watermark'}
            title={tr(
              '离线去水印（文档平铺去水印 + 画笔涂抹局部修复）',
              'Offline watermark removal (Document de-watermark + Brush inpaint)'
            )}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md transition-colors disabled:opacity-35 cursor-pointer ${
              activeTool === 'watermark'
                ? 'bg-accent text-white'
                : 'text-ink-secondary hover:text-ink hover:bg-subtle'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{tr('去水印', 'Watermark')}</span>
          </button>

          {(canUndo || canRedo) && (
            <>
              <div className="w-px h-4 bg-hairline mx-1" aria-hidden="true" />
              <button
                type="button"
                disabled={!canUndo}
                onClick={handleUndo}
                aria-label={tr('撤销图片修改', 'Undo image edit')}
                title={tr('撤销图片修改 (Ctrl+Z)', 'Undo image edit (Ctrl+Z)')}
                className="p-1 rounded-md text-ink-secondary hover:text-ink hover:bg-subtle disabled:opacity-35 cursor-pointer"
              >
                <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={!canRedo}
                onClick={handleRedo}
                aria-label={tr('重做图片修改', 'Redo image edit')}
                title={tr('重做 (Ctrl+Y)', 'Redo (Ctrl+Y)')}
                className="p-1 rounded-md text-ink-secondary hover:text-ink hover:bg-subtle disabled:opacity-35 cursor-pointer"
              >
                <Redo2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </>
          )}
        </div>

        {/* Right Actions: Insert / Save / Copy / Reveal */}
        <div className="flex items-center gap-1.5 shrink-0">
          {onInsertIntoDocument && (
            <button
              type="button"
              disabled={!fileBytes}
              onClick={() => {
                if (!fileBytes) return;
                const ext = extFromMime(mimeType, filePath);
                const safeName = `${(title || 'image').replace(/\.[^.]+$/, '')}.${ext}`;
                const file = new File([fileBytes.slice().buffer], safeName, {
                  type: mimeType || 'image/png',
                });
                onInsertIntoDocument(file);
              }}
              title={tr(
                '将当前图片（含裁剪/压缩/去水印结果）一键插入最近编辑的 Markdown 文稿',
                'Insert current image (including edits) into active Markdown document'
              )}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-hairline bg-canvas text-ink-secondary hover:text-ink hover:bg-subtle disabled:opacity-40 cursor-pointer"
            >
              <FileOutput className="w-3 h-3" aria-hidden="true" />
              <span>{tr('插入文稿', 'Insert')}</span>
            </button>
          )}
          {hasUnsavedEdit && isNative && filePath && (
            <button
              type="button"
              onClick={() => void handleSaveImage(false)}
              title={tr('直接覆盖保存原图片文件', 'Overwrite original image file')}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-accent text-white hover:opacity-90 cursor-pointer"
            >
              <Save className="w-3 h-3" aria-hidden="true" />
              <span>{tr('覆盖保存', 'Save')}</span>
            </button>
          )}
          <button
            type="button"
            disabled={!fileBytes}
            onClick={() => void handleSaveImage(true)}
            title={tr('另存为新图片文件', 'Save as a new image file')}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-hairline bg-canvas text-ink-secondary hover:text-ink hover:bg-subtle disabled:opacity-40 cursor-pointer"
          >
            <Download className="w-3 h-3" aria-hidden="true" />
            <span>{tr('另存', 'Save As')}</span>
          </button>
          <button
            type="button"
            disabled={!fileBytes}
            onClick={() => void handleCopyImage()}
            aria-label={tr('复制图片到剪贴板', 'Copy image to clipboard')}
            title={tr('复制图片到剪贴板', 'Copy image to clipboard')}
            className="p-1.5 rounded-md border border-hairline bg-canvas text-ink-secondary hover:text-ink hover:bg-subtle disabled:opacity-40 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          {isNative && filePath && onRevealDoc && (
            <button
              type="button"
              onClick={() => onRevealDoc(filePath)}
              aria-label={tr('打开所在文件夹', 'Reveal in folder')}
              title={tr('打开所在文件夹', 'Reveal in folder')}
              className="p-1.5 rounded-md border border-hairline bg-canvas text-ink-secondary hover:text-ink hover:bg-subtle cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
        </div>

        {trailingSlot && (
          <div className="shrink-0 flex items-center gap-1 pl-2 border-l border-hairline">
            {trailingSlot}
          </div>
        )}
      </div>

      {/* Contextual Sub-Bar: 1. 3-Tier Compression */}
      {activeTool === 'compress' && (
        <div className="no-print px-4 py-2 border-b border-hairline bg-surface/95 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="inline-flex rounded-lg border border-hairline bg-canvas p-0.5">
              {(
                [
                  { id: 'visual', label: tr('视觉无损（推荐）', 'Visually Lossless') },
                  { id: 'strict', label: tr('严格无损', 'Strict Lossless') },
                  { id: 'webp', label: tr('高画质 WebP', 'High-Quality WebP') },
                ] as Array<{ id: CompressMode; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCompressMode(tab.id)}
                  className={`px-2 py-0.5 rounded-md transition-colors cursor-pointer ${
                    compressMode === tab.id
                      ? 'bg-surface text-accent font-medium shadow-2xs'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {compressMode !== 'strict' && (
              <label className="inline-flex items-center gap-1.5 text-ink-secondary">
                <span>{tr('画质', 'Quality')}</span>
                <input
                  type="range"
                  min={60}
                  max={95}
                  value={compressQuality}
                  onChange={(e) => setCompressQuality(Number(e.target.value))}
                  className="w-20 accent-accent cursor-pointer"
                />
                <span className="w-8 tabular-nums text-[11px]">{compressQuality}%</span>
              </label>
            )}

            {compressOutcome ? (
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-code text-ink-secondary">
                  {formatBytes(compressOutcome.originalBytes)} →{' '}
                  <strong className="text-emerald-600 dark:text-emerald-400">
                    {formatBytes(compressOutcome.compressedBytes)}
                  </strong>
                </span>
                <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-medium">
                  {compressOutcome.savedBytes > 0
                    ? tr(
                        `节省 ${formatBytes(compressOutcome.savedBytes)} (-${compressOutcome.savedPercent}%)`,
                        `Saved ${formatBytes(compressOutcome.savedBytes)} (-${compressOutcome.savedPercent}%)`
                      )
                    : tr('已是当前模式最优体积', 'Optimal size for this mode')}
                </span>
                <span className="text-[11px] text-ink-muted">
                  ({compressOutcome.engine})
                </span>
              </div>
            ) : (
              <span className="text-ink-muted">{busyMsg || tr('计算中...', 'Calculating...')}</span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {previewPendingResult && (
              <button
                type="button"
                onMouseDown={() => setHoldingCompare(true)}
                onMouseUp={() => setHoldingCompare(false)}
                onMouseLeave={() => setHoldingCompare(false)}
                title={tr('按住鼠标查看压缩前原图对比清晰度', 'Hold to compare with original image')}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-hairline bg-canvas text-ink-secondary hover:text-ink cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {holdingCompare ? tr('原图中', 'Original') : tr('按住对比', 'Hold to Compare')}
                </span>
              </button>
            )}
            <button
              type="button"
              disabled={!compressOutcome || Boolean(busyMsg)}
              onClick={handleApplyCompression}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-accent text-white hover:opacity-90 disabled:opacity-40 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{tr('应用压缩', 'Apply')}</span>
            </button>
            <button
              type="button"
              aria-label={tr('关闭压缩面板', 'Close compression bar')}
              onClick={() => {
                setActiveTool('none');
                setPreviewPendingResult(null);
              }}
              className="p-1 rounded-md text-ink-muted hover:text-ink hover:bg-subtle cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* SVGZ Smart Optimization / Canvas Expand Notice Bar */}
      {svgzInfo && (svgzInfo.optimizedImageCount > 0 || svgzInfo.expandedCanvas) && (
        <div className="no-print px-4 py-1.5 border-b border-hairline bg-surface/90 flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-secondary shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="px-1.5 py-0.5 rounded bg-accent/15 text-accent font-medium shrink-0">
              SVGZ 智能预览
            </span>
            <span className="truncate">
              {svgzInfo.optimizedImageCount > 0
                ? tr(
                    `解压原体积 ${formatBytes(svgzInfo.decompressedBytes)} → 预览 ${formatBytes(svgzInfo.optimizedBytes)}（已降采样 ${svgzInfo.optimizedImageCount}/${svgzInfo.embeddedImageCount} 张超大内嵌位图，突破浏览器 10MB XML 上限）`,
                    `Decompressed ${formatBytes(svgzInfo.decompressedBytes)} -> Preview ${formatBytes(svgzInfo.optimizedBytes)} (downsampled ${svgzInfo.optimizedImageCount}/${svgzInfo.embeddedImageCount} oversized embedded images)`
                  )
                : tr('已展开全部图层画布视图', 'Showing expanded full-canvas view')}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (!svgzInfo) return;
                if (svgzInfo.expandedCanvas) {
                  setHistory([{ bytes: svgzInfo.originalSvgBytes, mimeType: 'image/svg+xml' }]);
                  setHistoryIdx(0);
                  setFitMode(true);
                  setSvgzInfo({ ...svgzInfo, expandedCanvas: false });
                  return;
                }
                const cached = svgzInfo.expandedSvgBytes;
                if (cached) {
                  setHistory([{ bytes: cached, mimeType: 'image/svg+xml' }]);
                  setHistoryIdx(0);
                  setFitMode(true);
                  setSvgzInfo({ ...svgzInfo, expandedCanvas: true });
                  return;
                }
                const expanded = buildExpandedCanvasSvgBytes(svgzInfo.originalSvgBytes);
                if (!expanded) {
                  onNotify?.(
                    tr('当前 SVG 已完整显示全部图层内容', 'All SVG layers are already visible')
                  );
                  return;
                }
                setHistory([{ bytes: expanded.bytes, mimeType: 'image/svg+xml' }]);
                setHistoryIdx(0);
                setFitMode(true);
                setSvgzInfo({
                  ...svgzInfo,
                  expandedCanvas: true,
                  expandedSvgBytes: expanded.bytes,
                  origViewBox: expanded.origViewBox,
                  expandedViewBox: expanded.expandedViewBox,
                });
                onNotify?.(
                  tr(
                    `已展开全部画布内容（viewBox: ${expanded.expandedViewBox}）`,
                    `Expanded full canvas (viewBox: ${expanded.expandedViewBox})`
                  )
                );
              }}
              className="px-2 py-0.5 rounded-md border border-hairline bg-canvas text-ink hover:bg-subtle transition-colors cursor-pointer"
            >
              {svgzInfo.expandedCanvas
                ? tr('恢复原画板裁切', 'Restore Original Artboard')
                : tr('展开全部图层画布', 'Expand All Layers')}
            </button>
          </div>
        </div>
      )}

      {/* Contextual Sub-Bar: 2. Crop */}
      {activeTool === 'crop' && (
        <div className="no-print px-4 py-2 border-b border-hairline bg-surface/95 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="font-medium text-ink mr-1">{tr('裁剪比例:', 'Aspect Ratio:')}</span>
            {(['free', '1:1', '4:3', '16:9', '3:2'] as CropAspect[]).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => applyAspectPreset(preset)}
                className={`px-2 py-0.5 rounded-md border transition-colors cursor-pointer ${
                  cropAspect === preset
                    ? 'border-accent/50 bg-subtle text-accent font-medium'
                    : 'border-hairline bg-canvas text-ink-secondary hover:text-ink'
                }`}
              >
                {preset === 'free' ? tr('自由', 'Free') : preset}
              </button>
            ))}
            {cropPixelDims && (
              <span className="ml-2 text-[11px] text-ink-muted tabular-nums">
                {tr('输出：', 'Output: ')}
                {cropPixelDims.w} × {cropPixelDims.h} px
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={Boolean(busyMsg)}
              onClick={() => void handleApplyCrop()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-accent text-white hover:opacity-90 disabled:opacity-40 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{tr('确认裁剪', 'Apply Crop')}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTool('none')}
              className="px-2 py-1 rounded-md border border-hairline text-ink-secondary hover:text-ink hover:bg-subtle cursor-pointer"
            >
              {tr('取消', 'Cancel')}
            </button>
          </div>
        </div>
      )}

      {/* Contextual Sub-Bar: 3. Dual-Mode Watermark Removal */}
      {activeTool === 'watermark' && (
        <div className="no-print px-4 py-2 border-b border-hairline bg-surface/95 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex rounded-lg border border-hairline bg-canvas p-0.5">
              <button
                type="button"
                onClick={() => {
                  setWmMode('document');
                  setBrushStrokes([]);
                }}
                className={`px-2 py-0.5 rounded-md transition-colors cursor-pointer ${
                  wmMode === 'document'
                    ? 'bg-surface text-accent font-medium shadow-2xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {tr('文档/白底一键去水印', 'Document Auto De-watermark')}
              </button>
              <button
                type="button"
                onClick={() => setWmMode('brush')}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md transition-colors cursor-pointer ${
                  wmMode === 'brush'
                    ? 'bg-surface text-accent font-medium shadow-2xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Paintbrush className="w-3 h-3" aria-hidden="true" />
                <span>{tr('画笔涂抹去角标', 'Brush Inpaint')}</span>
              </button>
            </div>

            {wmMode === 'document' ? (
              <>
                <label className="inline-flex items-center gap-1.5 text-ink-secondary">
                  <span>{tr('强度', 'Strength')}</span>
                  <input
                    type="range"
                    min={10}
                    max={90}
                    value={wmStrength}
                    onChange={(e) => setWmStrength(Number(e.target.value))}
                    className="w-24 accent-accent cursor-pointer"
                  />
                  <span className="w-6 tabular-nums text-[11px]">{wmStrength}</span>
                </label>
                <label className="inline-flex items-center gap-1 text-ink-secondary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={wmPreserveRed}
                    onChange={(e) => setWmPreserveRed(e.target.checked)}
                    className="w-3.5 h-3.5 accent-accent cursor-pointer"
                  />
                  <span>{tr('保留红章', 'Keep Red Stamps')}</span>
                </label>
                <button
                  type="button"
                  disabled={Boolean(busyMsg)}
                  onClick={() => void handleRunDocumentWatermarkPreview()}
                  className="px-2.5 py-1 rounded-md border border-accent/40 bg-accent/10 text-accent font-medium hover:bg-accent/15 disabled:opacity-40 cursor-pointer"
                >
                  {tr('生成预览', 'Preview')}
                </button>
              </>
            ) : (
              <>
                <label className="inline-flex items-center gap-1.5 text-ink-secondary">
                  <span>{tr('画笔', 'Brush')}</span>
                  <input
                    type="range"
                    min={8}
                    max={60}
                    value={brushRadiusPx}
                    onChange={(e) => setBrushRadiusPx(Number(e.target.value))}
                    className="w-20 accent-accent cursor-pointer"
                  />
                  <span className="w-8 tabular-nums text-[11px]">{brushRadiusPx}px</span>
                </label>
                <button
                  type="button"
                  disabled={brushStrokes.length === 0}
                  onClick={() => setBrushStrokes((prev) => prev.slice(0, -1))}
                  className="px-2 py-1 rounded-md border border-hairline text-ink-secondary hover:text-ink hover:bg-subtle disabled:opacity-35 cursor-pointer"
                >
                  {tr('撤一笔', 'Undo Stroke')}
                </button>
                <button
                  type="button"
                  disabled={brushStrokes.length === 0}
                  onClick={() => setBrushStrokes([])}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-hairline text-ink-secondary hover:text-ink hover:bg-subtle disabled:opacity-35 cursor-pointer"
                >
                  <Eraser className="w-3 h-3" aria-hidden="true" />
                  <span>{tr('清空', 'Clear')}</span>
                </button>
                <button
                  type="button"
                  disabled={brushStrokes.length === 0 || Boolean(busyMsg)}
                  onClick={() => void handleRunBrushWatermarkRepair()}
                  className="px-2.5 py-1 rounded-md border border-accent/40 bg-accent/10 text-accent font-medium hover:bg-accent/15 disabled:opacity-40 cursor-pointer"
                >
                  {tr(`开始修复 (${brushStrokes.length})`, `Repair (${brushStrokes.length})`)}
                </button>
              </>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {previewPendingResult && (
              <button
                type="button"
                onMouseDown={() => setHoldingCompare(true)}
                onMouseUp={() => setHoldingCompare(false)}
                onMouseLeave={() => setHoldingCompare(false)}
                title={tr('按住鼠标查看原图对比', 'Hold to compare with original image')}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-hairline bg-canvas text-ink-secondary hover:text-ink cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {holdingCompare ? tr('原图中', 'Original') : tr('按住对比', 'Hold to Compare')}
                </span>
              </button>
            )}
            <button
              type="button"
              disabled={!previewPendingResult || Boolean(busyMsg)}
              onClick={handleCommitWatermarkResult}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-accent text-white hover:opacity-90 disabled:opacity-40 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{tr('应用', 'Apply')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTool('none');
                setPreviewPendingResult(null);
                setBrushStrokes([]);
              }}
              className="px-2 py-1 rounded-md border border-hairline text-ink-secondary hover:text-ink hover:bg-subtle cursor-pointer"
            >
              {tr('取消', 'Cancel')}
            </button>
          </div>
        </div>
      )}

      {/* Interactive Image Stage */}
      <div
        ref={stageRef}
        onWheel={handleWheel}
        onMouseDown={(e) => {
          if (isOverlayEditMode || e.button !== 0) return;
          setIsDraggingStage(true);
          dragStartRef.current = {
            x: e.clientX,
            y: e.clientY,
            ox: offset.x,
            oy: offset.y,
          };
        }}
        onMouseMove={(e) => {
          if (!isDraggingStage || !dragStartRef.current) return;
          setOffset({
            x: dragStartRef.current.ox + (e.clientX - dragStartRef.current.x),
            y: dragStartRef.current.oy + (e.clientY - dragStartRef.current.y),
          });
        }}
        onMouseUp={() => {
          setIsDraggingStage(false);
          dragStartRef.current = null;
        }}
        onMouseLeave={() => {
          setIsDraggingStage(false);
          dragStartRef.current = null;
        }}
        onDoubleClick={() => {
          if (!isOverlayEditMode) handleResetFit();
        }}
        className={`flex-1 min-w-0 min-h-0 overflow-hidden relative ${
          isOverlayEditMode
            ? 'cursor-default'
            : isDraggingStage
              ? 'cursor-grabbing'
              : 'cursor-grab'
        }`}
        style={{
          backgroundImage:
            'radial-gradient(circle at 1px 1px, rgba(128,128,128,0.16) 1px, transparent 0)',
          backgroundSize: '18px 18px',
        }}
      >
        {loading && !showFastStage && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center text-xs text-ink-muted">
            <div>{loadingStatusMsg || tr('正在加载图片...', 'Loading image...')}</div>
          </div>
        )}
        {!loading && errorMsg && (
          <div className="absolute inset-0 flex items-center justify-center p-6">
            <div className="max-w-md mx-auto p-5 rounded-xl border border-hairline bg-surface text-center space-y-2">
              <p className="text-sm font-medium text-ink">
                {tr('无法读取该图片文件', 'Unable to read image file')}
              </p>
              <p className="text-xs text-ink-muted leading-relaxed">{errorMsg}</p>
            </div>
          </div>
        )}
        {showFastStage && !isOverlayEditMode && (
          <img
            src={displayedSrc!}
            alt={title || tr('图片预览', 'Image View')}
            data-testid="image-viewer-img"
            draggable={false}
            onError={() => {
              if (!objectUrl && fastAssetUrl) {
                setFastAssetFailed(true);
              }
            }}
            onLoad={(e) => {
              const img = e.currentTarget;
              const w = img.naturalWidth || img.width;
              const h = img.naturalHeight || img.height;
              setNaturalSize({ w, h });
              if (fitMode) {
                const next = computeFitScale(w, h, rotation);
                if (next !== null) {
                  setScale(next);
                  setOffset({ x: 0, y: 0 });
                }
              }
            }}
            style={{
              position: 'absolute',
              left: '50%',
              top: '50%',
              transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px) scale(${
                flipX ? -scale : scale
              }, ${scale}) rotate(${rotation}deg)`,
              transformOrigin: 'center center',
            }}
            className="max-w-none shadow-md rounded-xs transition-transform duration-75 ease-out"
          />
        )}

        {/* Overlay Edit Container (Crop / Watermark Brush) */}
        {!loading && !errorMsg && displayedSrc && isOverlayEditMode && (
          <div className="absolute inset-0 p-6 flex items-center justify-center overflow-hidden">
          <div
            ref={imgBoxRef}
            className="relative inline-flex items-center justify-center max-w-full max-h-full shadow-lg"
          >
            <img
              src={displayedSrc}
              alt={title || tr('图片编辑预览', 'Image Edit Preview')}
              draggable={false}
              style={{
                maxWidth:
                  stageSize.w > 0 ? `${Math.max(40, stageSize.w - 48)}px` : '100%',
                maxHeight:
                  stageSize.h > 0 ? `${Math.max(40, stageSize.h - 48)}px` : '100%',
                transform:
                  activeTool === 'crop'
                    ? `scaleX(${flipX ? -1 : 1}) rotate(${rotation}deg)`
                    : undefined,
              }}
              className="block max-w-full max-h-full object-contain select-none"
            />

            {/* Interactive Crop Box */}
            {activeTool === 'crop' && (
              <div className="absolute inset-0">
                {/* Darkened masks outside crop box */}
                <div
                  className="absolute inset-x-0 top-0 bg-black/50 pointer-events-none"
                  style={{ height: `${cropRect.y * 100}%` }}
                />
                <div
                  className="absolute inset-x-0 bottom-0 bg-black/50 pointer-events-none"
                  style={{ height: `${Math.max(0, (1 - cropRect.y - cropRect.h) * 100)}%` }}
                />
                <div
                  className="absolute left-0 bg-black/50 pointer-events-none"
                  style={{
                    top: `${cropRect.y * 100}%`,
                    height: `${cropRect.h * 100}%`,
                    width: `${cropRect.x * 100}%`,
                  }}
                />
                <div
                  className="absolute right-0 bg-black/50 pointer-events-none"
                  style={{
                    top: `${cropRect.y * 100}%`,
                    height: `${cropRect.h * 100}%`,
                    width: `${Math.max(0, (1 - cropRect.x - cropRect.w) * 100)}%`,
                  }}
                />

                {/* Draggable Crop Frame */}
                <div
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    const box = imgBoxRef.current?.getBoundingClientRect();
                    if (!box) return;
                    cropDragRef.current = {
                      handle: 'move',
                      startX: e.clientX,
                      startY: e.clientY,
                      startRect: cropRect,
                      boxW: box.width,
                      boxH: box.height,
                    };
                  }}
                  style={{
                    left: `${cropRect.x * 100}%`,
                    top: `${cropRect.y * 100}%`,
                    width: `${cropRect.w * 100}%`,
                    height: `${cropRect.h * 100}%`,
                  }}
                  className="absolute border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.4)] cursor-move"
                >
                  {/* Rule-of-thirds grid */}
                  <div className="absolute inset-0 pointer-events-none">
                    <div className="absolute left-1/3 top-0 bottom-0 w-px bg-white/40" />
                    <div className="absolute left-2/3 top-0 bottom-0 w-px bg-white/40" />
                    <div className="absolute top-1/3 left-0 right-0 h-px bg-white/40" />
                    <div className="absolute top-2/3 left-0 right-0 h-px bg-white/40" />
                  </div>

                  {/* 4 Corner Resize Handles */}
                  {(
                    [
                      { id: 'nw', cls: '-left-1.5 -top-1.5 cursor-nwse-resize' },
                      { id: 'ne', cls: '-right-1.5 -top-1.5 cursor-nesw-resize' },
                      { id: 'sw', cls: '-left-1.5 -bottom-1.5 cursor-nesw-resize' },
                      { id: 'se', cls: '-right-1.5 -bottom-1.5 cursor-nwse-resize' },
                    ] as Array<{ id: CropDragHandle; cls: string }>
                  ).map((h) => (
                    <div
                      key={h.id}
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        const box = imgBoxRef.current?.getBoundingClientRect();
                        if (!box) return;
                        cropDragRef.current = {
                          handle: h.id,
                          startX: e.clientX,
                          startY: e.clientY,
                          startRect: cropRect,
                          boxW: box.width,
                          boxH: box.height,
                        };
                      }}
                      className={`absolute w-3.5 h-3.5 rounded-full bg-white border-2 border-accent shadow ${h.cls}`}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Interactive Brush Mask Overlay for Local Watermark Removal */}
            {activeTool === 'watermark' && wmMode === 'brush' && (
              <svg
                viewBox="0 0 1000 1000"
                preserveAspectRatio="none"
                onMouseDown={(e) => {
                  const box = imgBoxRef.current?.getBoundingClientRect();
                  if (!box || box.width <= 0 || box.height <= 0) return;
                  e.preventDefault();
                  isPaintingRef.current = true;
                  const x = Math.max(0, Math.min(1, (e.clientX - box.left) / box.width));
                  const y = Math.max(0, Math.min(1, (e.clientY - box.top) / box.height));
                  const radiusRatio = brushRadiusPx / Math.max(box.width, box.height);
                  setBrushStrokes((prev) => [
                    ...prev,
                    { points: [{ x, y }], radiusRatio },
                  ]);
                }}
                onMouseMove={(e) => {
                  if (!isPaintingRef.current) return;
                  const box = imgBoxRef.current?.getBoundingClientRect();
                  if (!box || box.width <= 0 || box.height <= 0) return;
                  const x = Math.max(0, Math.min(1, (e.clientX - box.left) / box.width));
                  const y = Math.max(0, Math.min(1, (e.clientY - box.top) / box.height));
                  setBrushStrokes((prev) => {
                    if (prev.length === 0) return prev;
                    const last = prev[prev.length - 1];
                    return [
                      ...prev.slice(0, -1),
                      { ...last, points: [...last.points, { x, y }] },
                    ];
                  });
                }}
                onMouseUp={() => {
                  isPaintingRef.current = false;
                }}
                onMouseLeave={() => {
                  isPaintingRef.current = false;
                }}
                className="absolute inset-0 w-full h-full cursor-crosshair"
              >
                {brushStrokes.map((stroke, sIdx) => {
                  const sw = Math.max(6, stroke.radiusRatio * 2000);
                  if (stroke.points.length === 1) {
                    const pt = stroke.points[0];
                    return (
                      <circle
                        key={sIdx}
                        cx={pt.x * 1000}
                        cy={pt.y * 1000}
                        r={sw / 2}
                        fill="rgba(239, 68, 68, 0.45)"
                      />
                    );
                  }
                  const d = stroke.points
                    .map(
                      (pt, idx) =>
                        `${idx === 0 ? 'M' : 'L'} ${(pt.x * 1000).toFixed(1)} ${(
                          pt.y * 1000
                        ).toFixed(1)}`
                    )
                    .join(' ');
                  return (
                    <path
                      key={sIdx}
                      d={d}
                      stroke="rgba(239, 68, 68, 0.45)"
                      strokeWidth={sw}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      fill="none"
                    />
                  );
                })}
              </svg>
            )}
          </div>
          </div>
        )}

        {/* Floating Left / Right Sibling Image Arrows */}
        {!isOverlayEditMode &&
          !loading &&
          siblingCount > 1 &&
          onNavigateSibling && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onNavigateSibling(-1);
                }}
                aria-label={tr('上一张图片', 'Previous image')}
                title={tr('上一张图片 (←)', 'Previous image (←)')}
                className="no-print absolute left-3 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full border border-hairline bg-surface/80 hover:bg-surface text-ink-secondary hover:text-ink shadow-md backdrop-blur-xs flex items-center justify-center opacity-55 hover:opacity-100 transition-all cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onNavigateSibling(1);
                }}
                aria-label={tr('下一张图片', 'Next image')}
                title={tr('下一张图片 (→)', 'Next image (→)')}
                className="no-print absolute right-3 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full border border-hairline bg-surface/80 hover:bg-surface text-ink-secondary hover:text-ink shadow-md backdrop-blur-xs flex items-center justify-center opacity-55 hover:opacity-100 transition-all cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" aria-hidden="true" />
              </button>
            </>
          )}

        {/* Busy Indicator Pill */}
        {busyMsg && (
          <div className="no-print absolute bottom-4 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-lg bg-surface/95 border border-hairline shadow-md text-xs text-ink">
            {busyMsg}
          </div>
        )}
      </div>
    </div>
  );
};

export default ImageViewer;

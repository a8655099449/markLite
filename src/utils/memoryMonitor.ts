import type { MarkdownDocument } from '../types/editor';
import type { DiskIndexStatus } from './diskSearch';
import type { InMemoryBinaryCacheByteStats } from './docBinaryStore';

export interface NativeAppMemoryStats {
  /** Working set (RSS) of the MarkLite Rust core process in bytes */
  mainProcessBytes: number;
  /** Combined working set (RSS) of child WebView2 / renderer processes in bytes */
  webviewProcessBytes: number;
  /** Combined total working set (main + child renderer processes, including shared OS/WebView2 DLLs) in bytes */
  totalWorkingSetBytes: number;
  /** True private physical RAM (Active Private Working Set, matching Windows Task Manager without shared DLL double-counting) */
  privateWorkingSetBytes?: number;
  /** Private committed virtual memory of the MarkLite process tree in bytes (when available) */
  privateBytes: number;
  /** Number of active WebView / renderer child processes */
  webviewProcessCount?: number;
  /** Total physical RAM on the machine in bytes */
  systemTotalBytes: number;
  /** Available physical RAM on the machine in bytes */
  systemAvailableBytes: number;
}

export interface BrowserJsHeapStats {
  usedJSHeapSize: number;
  totalJSHeapSize: number;
  jsHeapSizeLimit: number;
}

export interface MemoryTrendSample {
  timestamp: number;
  bytes: number;
}

export type MemoryHealthStatus = 'nominal' | 'moderate' | 'elevated';

export interface AppMemorySnapshot {
  sampledAt: number;
  source: 'native' | 'js-heap' | 'app-buffers';
  /** Primary headline memory footprint displayed at the top of the monitor */
  headlineBytes: number;
  /** Upper reference ceiling (system physical RAM on desktop, or JS heap limit in browser) */
  ceilingBytes: number;
  /** Percentage of ceiling (0 - 100), or null if ceiling is unknown */
  utilizationPercent: number | null;
  healthStatus: MemoryHealthStatus;
  native: NativeAppMemoryStats | null;
  jsHeap: BrowserJsHeapStats | null;
  breakdown: {
    openDocCount: number;
    dirtyDocCount: number;
    docTextBytes: number;
    imageAssetCount: number;
    imageAssetBytes: number;
    binaryCacheEntries: number;
    binaryCacheBytes: number;
    diskIndexFiles: number;
    diskIndexBytes: number;
    trackedAppBufferBytes: number;
  };
}

export function estimateUtf8ByteLength(text: string): number {
  if (!text) return 0;
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text).byteLength;
  }
  return Buffer.byteLength(text, 'utf8');
}

export function measureOpenDocumentsBytes(
  documents: readonly Pick<MarkdownDocument, 'id' | 'title' | 'content' | 'filePath' | 'isDirty'>[]
): {
  openDocCount: number;
  dirtyDocCount: number;
  docTextBytes: number;
} {
  let docTextBytes = 0;
  let dirtyDocCount = 0;
  for (const doc of documents) {
    if (doc.isDirty) dirtyDocCount += 1;
    docTextBytes +=
      estimateUtf8ByteLength(doc.content || '') +
      estimateUtf8ByteLength(doc.title || '') +
      estimateUtf8ByteLength(doc.filePath || '');
  }
  return {
    openDocCount: documents.length,
    dirtyDocCount,
    docTextBytes,
  };
}

export function measureImageAssetMapBytes(imageAssets: Record<string, string>): {
  uniqueCount: number;
  totalBytes: number;
} {
  // Multiple keys (e.g. `docPath::relSrc` and `relSrc`) often point to the exact same string reference.
  // Deduplicate identical dataURL values so we report true in-memory footprint without double-counting.
  const uniqueValues = new Set<string>();
  for (const val of Object.values(imageAssets)) {
    if (typeof val === 'string' && val.length > 0) {
      uniqueValues.add(val);
    }
  }
  let totalBytes = 0;
  for (const val of uniqueValues) {
    totalBytes += val.length;
  }
  return {
    uniqueCount: uniqueValues.size,
    totalBytes,
  };
}

export function readBrowserJsHeapStats(perfObj?: unknown): BrowserJsHeapStats | null {
  const target =
    perfObj ?? (typeof performance !== 'undefined' ? performance : undefined);
  if (!target || typeof target !== 'object') return null;
  const mem = (target as {
    memory?: {
      usedJSHeapSize?: unknown;
      totalJSHeapSize?: unknown;
      jsHeapSizeLimit?: unknown;
    };
  }).memory;
  if (!mem || typeof mem !== 'object') return null;
  const used = Number(mem.usedJSHeapSize);
  const total = Number(mem.totalJSHeapSize);
  const limit = Number(mem.jsHeapSizeLimit);
  if (!Number.isFinite(used) || used <= 0) return null;
  return {
    usedJSHeapSize: Math.max(0, Math.round(used)),
    totalJSHeapSize: Number.isFinite(total) && total > 0 ? Math.round(total) : Math.round(used),
    jsHeapSizeLimit: Number.isFinite(limit) && limit > 0 ? Math.round(limit) : 0,
  };
}

export function buildAppMemorySnapshot(params: {
  now?: number;
  nativeStats: NativeAppMemoryStats | null;
  jsHeapStats: BrowserJsHeapStats | null;
  documents: readonly Pick<MarkdownDocument, 'id' | 'title' | 'content' | 'filePath' | 'isDirty'>[];
  imageAssets: Record<string, string>;
  binaryStats: InMemoryBinaryCacheByteStats;
  diskIndexStatus?: DiskIndexStatus | null;
}): AppMemorySnapshot {
  const sampledAt = params.now ?? Date.now();
  const docMetrics = measureOpenDocumentsBytes(params.documents);
  const imgMetrics = measureImageAssetMapBytes(params.imageAssets);
  const diskIndexBytes = Math.max(0, Math.round(params.diskIndexStatus?.approxMemoryBytes ?? 0));
  const diskIndexFiles = Math.max(0, Math.round(params.diskIndexStatus?.indexedFiles ?? 0));
  const trackedAppBufferBytes =
    docMetrics.docTextBytes +
    imgMetrics.totalBytes +
    params.binaryStats.totalBytes +
    diskIndexBytes;

  let source: AppMemorySnapshot['source'] = 'app-buffers';
  let headlineBytes = trackedAppBufferBytes;
  let ceilingBytes = 0;

  if (params.nativeStats && params.nativeStats.totalWorkingSetBytes > 0) {
    source = 'native';
    const privWs = Number(params.nativeStats.privateWorkingSetBytes) || 0;
    headlineBytes = privWs > 0 ? privWs : params.nativeStats.totalWorkingSetBytes;
    ceilingBytes = params.nativeStats.systemTotalBytes;
  } else if (params.jsHeapStats && params.jsHeapStats.usedJSHeapSize > 0) {
    source = 'js-heap';
    headlineBytes = params.jsHeapStats.usedJSHeapSize;
    ceilingBytes = params.jsHeapStats.jsHeapSizeLimit;
  }

  const utilizationPercent =
    ceilingBytes > 0
      ? Math.min(100, Math.max(0, Number(((headlineBytes / ceilingBytes) * 100).toFixed(2))))
      : null;

  let healthStatus: MemoryHealthStatus = 'nominal';
  if (source === 'native') {
    const usingPrivateWs =
      Boolean(params.nativeStats?.privateWorkingSetBytes) &&
      (params.nativeStats?.privateWorkingSetBytes ?? 0) > 0;
    const elevatedThreshold = (usingPrivateWs ? 650 : 900) * 1024 * 1024;
    const moderateThreshold = (usingPrivateWs ? 320 : 450) * 1024 * 1024;
    if (headlineBytes >= elevatedThreshold || (utilizationPercent !== null && utilizationPercent >= 35)) {
      healthStatus = 'elevated';
    } else if (headlineBytes >= moderateThreshold || (utilizationPercent !== null && utilizationPercent >= 18)) {
      healthStatus = 'moderate';
    }
  } else if (source === 'js-heap') {
    if (headlineBytes >= 512 * 1024 * 1024 || (utilizationPercent !== null && utilizationPercent >= 65)) {
      healthStatus = 'elevated';
    } else if (headlineBytes >= 220 * 1024 * 1024 || (utilizationPercent !== null && utilizationPercent >= 35)) {
      healthStatus = 'moderate';
    }
  } else if (trackedAppBufferBytes >= 120 * 1024 * 1024) {
    healthStatus = 'elevated';
  } else if (trackedAppBufferBytes >= 48 * 1024 * 1024) {
    healthStatus = 'moderate';
  }

  return {
    sampledAt,
    source,
    headlineBytes,
    ceilingBytes,
    utilizationPercent,
    healthStatus,
    native: params.nativeStats,
    jsHeap: params.jsHeapStats,
    breakdown: {
      openDocCount: docMetrics.openDocCount,
      dirtyDocCount: docMetrics.dirtyDocCount,
      docTextBytes: docMetrics.docTextBytes,
      imageAssetCount: imgMetrics.uniqueCount,
      imageAssetBytes: imgMetrics.totalBytes,
      binaryCacheEntries: params.binaryStats.totalEntries,
      binaryCacheBytes: params.binaryStats.totalBytes,
      diskIndexFiles,
      diskIndexBytes,
      trackedAppBufferBytes,
    },
  };
}

export function formatMemoryBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const rounded = Math.round(bytes);
  if (rounded < 1024) return `${rounded} B`;
  const kb = rounded / 1024;
  if (kb < 1024) return `${kb >= 100 ? kb.toFixed(0) : kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb >= 100 ? mb.toFixed(0) : mb.toFixed(1)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

export function appendMemorySample(
  history: readonly MemoryTrendSample[],
  sample: MemoryTrendSample,
  maxSamples = 30
): MemoryTrendSample[] {
  const cap = Math.max(2, maxSamples);
  const next = [...history, sample];
  return next.length > cap ? next.slice(next.length - cap) : next;
}

export interface SparklineGeometry {
  linePoints: string;
  areaPath: string;
  minBytes: number;
  maxBytes: number;
  latestBytes: number;
}

export function buildMemorySparklineGeometry(
  samples: readonly MemoryTrendSample[],
  width = 320,
  height = 56
): SparklineGeometry {
  const padY = 5;
  const usableH = Math.max(8, height - padY * 2);
  if (samples.length === 0) {
    const midY = (height / 2).toFixed(1);
    return {
      linePoints: `0,${midY} ${width},${midY}`,
      areaPath: `M 0 ${midY} L ${width} ${midY} L ${width} ${height} L 0 ${height} Z`,
      minBytes: 0,
      maxBytes: 0,
      latestBytes: 0,
    };
  }

  let minBytes = samples[0].bytes;
  let maxBytes = samples[0].bytes;
  for (const s of samples) {
    if (s.bytes < minBytes) minBytes = s.bytes;
    if (s.bytes > maxBytes) maxBytes = s.bytes;
  }

  // Pad range slightly so steady memory plots as a calm centered line instead of jumping wildly on 1KB noise
  const floorSpan = Math.max(1024 * 1024, maxBytes * 0.08);
  const rawSpan = maxBytes - minBytes;
  const effectiveMin = rawSpan < floorSpan ? Math.max(0, minBytes - (floorSpan - rawSpan) / 2) : minBytes;
  const effectiveSpan = Math.max(rawSpan, floorSpan);

  const count = samples.length;
  const coords: Array<{ x: number; y: number }> = [];
  if (count === 1) {
    const y = padY + usableH / 2;
    coords.push({ x: 0, y }, { x: width, y });
  } else {
    for (let i = 0; i < count; i++) {
      const x = (i / (count - 1)) * width;
      const norm = (samples[i].bytes - effectiveMin) / effectiveSpan;
      const y = padY + (1 - Math.min(1, Math.max(0, norm))) * usableH;
      coords.push({ x, y });
    }
  }

  const linePoints = coords.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const first = coords[0];
  const last = coords[coords.length - 1];
  const areaSegments = coords.map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const areaPath = `M ${first.x.toFixed(1)} ${height} ${areaSegments} L ${last.x.toFixed(1)} ${height} Z`;

  return {
    linePoints,
    areaPath,
    minBytes,
    maxBytes,
    latestBytes: samples[samples.length - 1].bytes,
  };
}

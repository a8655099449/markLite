import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendMemorySample,
  buildAppMemorySnapshot,
  buildMemorySparklineGeometry,
  estimateUtf8ByteLength,
  formatMemoryBytes,
  measureImageAssetMapBytes,
  measureOpenDocumentsBytes,
  readBrowserJsHeapStats,
} from './memoryMonitor';

test('estimateUtf8ByteLength and measureOpenDocumentsBytes compute accurate UTF-8 buffer footprint', () => {
  assert.equal(estimateUtf8ByteLength(''), 0);
  assert.equal(estimateUtf8ByteLength('abc'), 3);
  assert.equal(estimateUtf8ByteLength('中文'), 6);

  const metrics = measureOpenDocumentsBytes([
    {
      id: 'doc-1',
      title: '笔记.md',
      content: '# 标题\n正文内容',
      filePath: '/docs/笔记.md',
      isDirty: true,
    },
    {
      id: 'doc-2',
      title: 'readme.md',
      content: 'hello',
      filePath: undefined,
      isDirty: false,
    },
  ]);

  assert.equal(metrics.openDocCount, 2);
  assert.equal(metrics.dirtyDocCount, 1);
  assert.ok(metrics.docTextBytes > 25);
});

test('measureImageAssetMapBytes deduplicates aliased dataURL references', () => {
  const sharedDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAUA';
  const secondDataUrl = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAv';
  const result = measureImageAssetMapBytes({
    'img.png': sharedDataUrl,
    'D:/notes/doc.md::img.png': sharedDataUrl,
    'D:/notes/doc.md::./img.png': sharedDataUrl,
    'cover.webp': secondDataUrl,
  });

  assert.equal(result.uniqueCount, 2);
  assert.equal(result.totalBytes, sharedDataUrl.length + secondDataUrl.length);
});

test('readBrowserJsHeapStats extracts Chromium performance.memory safely and handles missing fields', () => {
  assert.equal(readBrowserJsHeapStats({}), null);
  assert.equal(readBrowserJsHeapStats({ memory: { usedJSHeapSize: 0 } }), null);

  const stats = readBrowserJsHeapStats({
    memory: {
      usedJSHeapSize: 42_500_000,
      totalJSHeapSize: 64_000_000,
      jsHeapSizeLimit: 2_147_483_648,
    },
  });
  assert.deepEqual(stats, {
    usedJSHeapSize: 42_500_000,
    totalJSHeapSize: 64_000_000,
    jsHeapSizeLimit: 2_147_483_648,
  });
});

test('buildAppMemorySnapshot prioritizes native Tauri working set, falls back to JS heap, then app buffers', () => {
  const sampleDocs = [
    {
      id: 'd1',
      title: 'todo.todo',
      content: '{"format":"marklite-todo","version":2}',
      filePath: 'D:/todo.todo',
      isDirty: false,
    },
  ];
  const binaryStats = {
    totalBytes: 3072,
    totalEntries: 2,
    pdfBytes: 1024,
    epubBytes: 2048,
    imageBytes: 0,
    docxBytes: 0,
    appBytes: 0,
    dxfBytes: 0,
  };

  // 1. Native desktop stats available -> source = 'native'
  const nativeSnap = buildAppMemorySnapshot({
    now: 1700000000000,
    nativeStats: {
      mainProcessBytes: 28 * 1024 * 1024,
      webviewProcessBytes: 112 * 1024 * 1024,
      totalWorkingSetBytes: 140 * 1024 * 1024,
      privateBytes: 120 * 1024 * 1024,
      systemTotalBytes: 16 * 1024 * 1024 * 1024,
      systemAvailableBytes: 9 * 1024 * 1024 * 1024,
    },
    jsHeapStats: {
      usedJSHeapSize: 36 * 1024 * 1024,
      totalJSHeapSize: 50 * 1024 * 1024,
      jsHeapSizeLimit: 2048 * 1024 * 1024,
    },
    documents: sampleDocs,
    imageAssets: { a: 'data:image/png;base64,AAAA' },
    binaryStats,
    diskIndexStatus: {
      state: 'ready',
      indexedFiles: 120,
      indexedDirs: 12,
      approxMemoryBytes: 65536,
      durationMs: 18,
      roots: ['D:/notes'],
      includeAllFiles: false,
    },
  });

  assert.equal(nativeSnap.source, 'native');
  assert.equal(nativeSnap.headlineBytes, 140 * 1024 * 1024);
  assert.equal(nativeSnap.healthStatus, 'nominal');
  assert.ok(nativeSnap.utilizationPercent !== null && nativeSnap.utilizationPercent < 2);
  assert.equal(nativeSnap.breakdown.binaryCacheEntries, 2);
  assert.equal(nativeSnap.breakdown.diskIndexFiles, 120);
  assert.equal(nativeSnap.breakdown.diskIndexBytes, 65536);

  // 1b. Native desktop stats with Private Working Set -> uses privateWorkingSetBytes instead of inflated multi-process shared working set
  const privateWsSnap = buildAppMemorySnapshot({
    now: 1700000002000,
    nativeStats: {
      mainProcessBytes: 42 * 1024 * 1024,
      webviewProcessBytes: 480 * 1024 * 1024,
      totalWorkingSetBytes: 522 * 1024 * 1024,
      privateWorkingSetBytes: 138 * 1024 * 1024,
      privateBytes: 240 * 1024 * 1024,
      webviewProcessCount: 5,
      systemTotalBytes: 28 * 1024 * 1024 * 1024,
      systemAvailableBytes: 8 * 1024 * 1024 * 1024,
    },
    jsHeapStats: null,
    documents: sampleDocs,
    imageAssets: {},
    binaryStats,
  });
  assert.equal(privateWsSnap.source, 'native');
  assert.equal(privateWsSnap.headlineBytes, 138 * 1024 * 1024);
  assert.equal(privateWsSnap.healthStatus, 'nominal');

  // 2. Web environment with Chromium JS heap -> source = 'js-heap'
  const heapSnap = buildAppMemorySnapshot({
    nativeStats: null,
    jsHeapStats: {
      usedJSHeapSize: 260 * 1024 * 1024,
      totalJSHeapSize: 300 * 1024 * 1024,
      jsHeapSizeLimit: 2048 * 1024 * 1024,
    },
    documents: sampleDocs,
    imageAssets: {},
    binaryStats,
  });
  assert.equal(heapSnap.source, 'js-heap');
  assert.equal(heapSnap.healthStatus, 'moderate');

  // 3. Pure buffer fallback -> source = 'app-buffers'
  const bufferSnap = buildAppMemorySnapshot({
    nativeStats: null,
    jsHeapStats: null,
    documents: sampleDocs,
    imageAssets: {},
    binaryStats,
  });
  assert.equal(bufferSnap.source, 'app-buffers');
  assert.equal(bufferSnap.headlineBytes, bufferSnap.breakdown.trackedAppBufferBytes);
  assert.equal(bufferSnap.utilizationPercent, null);
});

test('formatMemoryBytes, appendMemorySample, and buildMemorySparklineGeometry produce stable telemetry output', () => {
  assert.equal(formatMemoryBytes(0), '0 B');
  assert.equal(formatMemoryBytes(512), '512 B');
  assert.equal(formatMemoryBytes(1536), '1.5 KB');
  assert.equal(formatMemoryBytes(142 * 1024 * 1024), '142 MB');
  assert.equal(formatMemoryBytes(1.5 * 1024 * 1024 * 1024), '1.50 GB');

  let samples = appendMemorySample([], { timestamp: 1, bytes: 100 * 1024 * 1024 }, 3);
  samples = appendMemorySample(samples, { timestamp: 2, bytes: 110 * 1024 * 1024 }, 3);
  samples = appendMemorySample(samples, { timestamp: 3, bytes: 105 * 1024 * 1024 }, 3);
  samples = appendMemorySample(samples, { timestamp: 4, bytes: 120 * 1024 * 1024 }, 3);
  assert.equal(samples.length, 3);
  assert.equal(samples[0].timestamp, 2);
  assert.equal(samples[2].bytes, 120 * 1024 * 1024);

  const geom = buildMemorySparklineGeometry(samples, 300, 50);
  assert.equal(geom.minBytes, 105 * 1024 * 1024);
  assert.equal(geom.maxBytes, 120 * 1024 * 1024);
  assert.equal(geom.latestBytes, 120 * 1024 * 1024);
  assert.ok(geom.linePoints.includes('0.0,'));
  assert.ok(geom.linePoints.includes('300.0,'));
  assert.ok(geom.areaPath.startsWith('M 0.0 50 L 0.0'));
});

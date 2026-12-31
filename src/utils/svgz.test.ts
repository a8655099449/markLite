import assert from 'node:assert/strict';
import test from 'node:test';
import { gzipSync, strFromU8, strToU8 } from 'fflate';
import {
  detectDocKindFromName,
  getMimeTypeFromImageName,
  isImageFileName,
  isSupportedDocFileName,
  stripDocExtension,
} from './docType';
import {
  isGzipBytes,
  isSvgzFileName,
  loadSvgzStreamForDisplay,
  normalizeImageBytesForDisplay,
  normalizeImageDataUrlForDisplay,
} from './svgz';

const SAMPLE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><circle cx="32" cy="32" r="24" fill="#2563eb"/></svg>';

test('docType recognizes .svgz as a supported image format', () => {
  assert.equal(isSvgzFileName('diagram.svgz'), true);
  assert.equal(isSvgzFileName('C:\\assets\\ICON.SVGZ'), true);
  assert.equal(isSvgzFileName('diagram.svg'), false);

  assert.equal(isImageFileName('diagram.svgz'), true);
  assert.equal(isSupportedDocFileName('diagram.svgz'), true);
  assert.equal(detectDocKindFromName('diagram.svgz'), 'image');
  assert.equal(getMimeTypeFromImageName('diagram.svgz'), 'image/svg+xml');
  assert.equal(stripDocExtension('arch-diagram.svgz'), 'arch-diagram');
});

test('normalizeImageBytesForDisplay decompresses gzip-compressed .svgz bytes', () => {
  const compressed = gzipSync(strToU8(SAMPLE_SVG));
  assert.equal(isGzipBytes(compressed), true);

  const res = normalizeImageBytesForDisplay(compressed, 'image/svg+xml', 'arch.svgz');
  assert.equal(res.wasSvgz, true);
  assert.equal(res.mimeType, 'image/svg+xml');
  assert.equal(isGzipBytes(res.bytes), false);
  assert.equal(strFromU8(res.bytes), SAMPLE_SVG);
});

test('normalizeImageBytesForDisplay gracefully passes through uncompressed .svgz and non-svg images', () => {
  const plainSvgBytes = strToU8(SAMPLE_SVG);
  const plainRes = normalizeImageBytesForDisplay(plainSvgBytes, 'application/octet-stream', 'fake.svgz');
  assert.equal(plainRes.wasSvgz, true);
  assert.equal(plainRes.mimeType, 'image/svg+xml');
  assert.equal(strFromU8(plainRes.bytes), SAMPLE_SVG);

  const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
  const pngRes = normalizeImageBytesForDisplay(pngHeader, 'image/png', 'photo.png');
  assert.equal(pngRes.wasSvgz, false);
  assert.equal(pngRes.mimeType, 'image/png');
  assert.deepEqual(pngRes.bytes, pngHeader);
});

test('normalizeImageDataUrlForDisplay decompresses gzipped svg data URLs for Markdown preview', () => {
  const compressed = gzipSync(strToU8(SAMPLE_SVG));
  const gzDataUrl = `data:image/svg+xml;base64,${Buffer.from(compressed).toString('base64')}`;

  const normalized = normalizeImageDataUrlForDisplay(gzDataUrl, './diagram.svgz');
  assert.ok(normalized.startsWith('data:image/svg+xml;base64,'));
  const decoded = Buffer.from(normalized.slice('data:image/svg+xml;base64,'.length), 'base64').toString('utf8');
  assert.equal(decoded, SAMPLE_SVG);
});

test('loadSvgzStreamForDisplay streams gzip SVG, preserves UTF-8, and downsamples oversized embedded bitmaps across chunk boundaries', async () => {
  const bigFakePngBytes = new Uint8Array(6000);
  for (let i = 0; i < bigFakePngBytes.length; i++) bigFakePngBytes[i] = i & 0xff;
  const bigBase64 = Buffer.from(bigFakePngBytes).toString('base64');
  const smallBase64 = Buffer.from(new Uint8Array([1, 2, 3, 4])).toString('base64');

  const rawSvg =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">` +
    `<g id="中文图层"><image href="data:image/png;base64,${bigBase64}"/><image href="data:image/png;base64,${smallBase64}"/></g>` +
    `</svg>`;
  const compressed = gzipSync(strToU8(rawSvg));

  // Feed in tiny 19-byte chunks to stress-test cross-chunk header & base64 boundaries
  const chunkedStream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < compressed.length; i += 19) {
        controller.enqueue(compressed.subarray(i, i + 19));
      }
      controller.close();
    },
  });

  const result = await loadSvgzStreamForDisplay(chunkedStream, {
    downsampleThresholdChars: 1024,
    downsampler: async (bytes, mime) => {
      assert.equal(mime, 'image/png');
      assert.equal(bytes.byteLength, bigFakePngBytes.byteLength);
      return { dataUrl: 'data:image/webp;base64,UklGRg==' };
    },
  });

  assert.equal(result.wasSvgz, true);
  assert.equal(result.embeddedImageCount, 2);
  assert.equal(result.optimizedImageCount, 1);
  assert.ok(result.savedBytes > 5000);

  const outText = strFromU8(result.bytes);
  assert.ok(outText.includes('id="中文图层"'), 'UTF-8 Chinese characters must remain intact');
  assert.ok(outText.includes('href="data:image/webp;base64,UklGRg=="'), 'oversized bitmap replaced');
  assert.ok(outText.includes(`href="data:image/png;base64,${smallBase64}"`), 'small bitmap preserved verbatim');
});

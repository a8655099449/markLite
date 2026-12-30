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

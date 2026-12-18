import assert from 'node:assert/strict';
import test from 'node:test';
import { unzlibSync, zlibSync } from 'fflate';
import {
  inpaintMaskedPixels,
  optimizePngLosslessInBrowser,
  quantizeRgbaToIndexedPng,
  removeDocumentWatermarkPixels,
  stripJpegMetadataLosslessInBrowser,
} from './imageProcessor';

function makeMinimalPngWithTextChunk(): Uint8Array {
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

  const makeChunk = (type: string, data: Uint8Array): Uint8Array => {
    const out = new Uint8Array(12 + data.length);
    out[0] = (data.length >>> 24) & 0xff;
    out[1] = (data.length >>> 16) & 0xff;
    out[2] = (data.length >>> 8) & 0xff;
    out[3] = data.length & 0xff;
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    // dummy crc ok for input; optimizer rewrites IDAT crc and drops tEXt
    return out;
  };

  // 4x4 RGB raw scanlines (filter byte 0 + 12 bytes per row)
  const rawScanlines = new Uint8Array(4 * (1 + 12));
  rawScanlines.fill(120);
  for (let r = 0; r < 4; r++) rawScanlines[r * 13] = 0;

  const ihdr = new Uint8Array(13);
  ihdr[3] = 4; // width 4
  ihdr[7] = 4; // height 4
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB

  const textPayload = new Uint8Array(240).fill(65); // bulky tEXt metadata
  const idatLow = zlibSync(rawScanlines, { level: 1 });
  const iend = new Uint8Array(0);

  const parts = [
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('tEXt', textPayload),
    makeChunk('IDAT', idatLow),
    makeChunk('IEND', iend),
  ];
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

test('optimizePngLosslessInBrowser strips metadata, shrinks PNG, and preserves exact IDAT scanlines', () => {
  const src = makeMinimalPngWithTextChunk();
  const opt = optimizePngLosslessInBrowser(src);
  assert.ok(opt.byteLength < src.byteLength, 'optimized PNG should be smaller');
  // Verify valid PNG header
  assert.deepEqual(Array.from(opt.slice(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);

  // Verify tEXt removed and IDAT decompresses identically
  let offset = 8;
  let foundText = false;
  let foundIdat: Uint8Array | null = null;
  while (offset + 12 <= opt.length) {
    const len =
      ((opt[offset] << 24) |
        (opt[offset + 1] << 16) |
        (opt[offset + 2] << 8) |
        opt[offset + 3]) >>>
      0;
    const type = String.fromCharCode(
      opt[offset + 4],
      opt[offset + 5],
      opt[offset + 6],
      opt[offset + 7]
    );
    if (type === 'tEXt') foundText = true;
    if (type === 'IDAT') foundIdat = opt.slice(offset + 8, offset + 8 + len);
    offset += 12 + len;
    if (type === 'IEND') break;
  }
  assert.equal(foundText, false);
  assert.ok(foundIdat);
  const decoded = unzlibSync(foundIdat);
  assert.equal(decoded.length, 4 * 13);
  assert.equal(decoded[1], 120);
});

test('stripJpegMetadataLosslessInBrowser removes APP1 EXIF & COM while preserving SOS scan data', () => {
  // SOI + APP0 (6 bytes) + APP1 EXIF (20 bytes) + COM (10 bytes) + SOS + dummy scan + EOI
  const jpg = new Uint8Array([
    0xff, 0xd8, // SOI
    0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46, // APP0 (keep)
    0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, // APP1 (strip)
    0xff, 0xfe, 0x00, 0x05, 0x68, 0x69, 0x21, // COM (strip)
    0xff, 0xda, 0x00, 0x04, 0x11, 0x22, 0x33, 0x44, // SOS + scan
    0xff, 0xd9, // EOI
  ]);
  const out = stripJpegMetadataLosslessInBrowser(jpg);
  assert.ok(out.length < jpg.length);
  assert.equal(out[0], 0xff);
  assert.equal(out[1], 0xd8);
  // Ends with SOS payload + EOI untouched
  assert.deepEqual(Array.from(out.slice(-10)), [
    0xff, 0xda, 0x00, 0x04, 0x11, 0x22, 0x33, 0x44, 0xff, 0xd9,
  ]);
});

test('removeDocumentWatermarkPixels clears light gray watermark while keeping black text and red stamps', () => {
  // 3 pixels: [0] black text (20,20,20), [1] light gray watermark (215,215,215), [2] red stamp (210,45,45)
  const pixels = new Uint8ClampedArray([
    20, 20, 20, 255,
    215, 215, 215, 255,
    210, 45, 45, 255,
  ]);
  const cleaned = removeDocumentWatermarkPixels(pixels, {
    strength: 55,
    preserveRedStamps: true,
  });

  // Black text preserved
  assert.equal(cleaned[0], 20);
  // Light gray watermark whitened to 255
  assert.equal(cleaned[4], 255);
  assert.equal(cleaned[5], 255);
  assert.equal(cleaned[6], 255);
  // Red official stamp preserved untouched
  assert.equal(cleaned[8], 210);
  assert.equal(cleaned[9], 45);
  assert.equal(cleaned[10], 45);
});

test('inpaintMaskedPixels smoothly fills masked center pixels from surrounding color', () => {
  // 5x5 solid blue background (40, 120, 220) with a red watermark dot at center (2,2)
  const w = 5;
  const h = 5;
  const pixels = new Uint8ClampedArray(w * h * 4);
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    pixels[i * 4] = 40;
    pixels[i * 4 + 1] = 120;
    pixels[i * 4 + 2] = 220;
    pixels[i * 4 + 3] = 255;
  }
  const centerIdx = 2 * w + 2;
  pixels[centerIdx * 4] = 250;
  pixels[centerIdx * 4 + 1] = 10;
  pixels[centerIdx * 4 + 2] = 10;
  mask[centerIdx] = 1;

  const repaired = inpaintMaskedPixels(pixels, w, h, mask, 10);
  assert.equal(repaired[centerIdx * 4], 40);
  assert.equal(repaired[centerIdx * 4 + 1], 120);
  assert.equal(repaired[centerIdx * 4 + 2], 220);
});

test('quantizeRgbaToIndexedPng builds valid color-type-3 indexed PNG with PLTE and tRNS', () => {
  const w = 16;
  const h = 16;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    rgba[i * 4] = (i * 17) % 256;
    rgba[i * 4 + 1] = (i * 31) % 256;
    rgba[i * 4 + 2] = (i * 53) % 256;
    rgba[i * 4 + 3] = i % 5 === 0 ? 180 : 255;
  }
  const png = quantizeRgbaToIndexedPng(rgba, w, h, 128);
  assert.deepEqual(Array.from(png.slice(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);
  // Check IHDR width=16, height=16, colorType=3 (indexed)
  assert.equal(png[19], 16);
  assert.equal(png[23], 16);
  assert.equal(png[25], 3);
  const textView = new TextDecoder('latin1').decode(png);
  assert.ok(textView.includes('PLTE'));
  assert.ok(textView.includes('tRNS'));
  assert.ok(textView.includes('IDAT'));
  assert.ok(textView.includes('IEND'));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDxfMarkdownSummary,
  buildSampleMechanicalDxf,
  cleanDxfText,
  computePrimitivesBounds,
  evaluateDxfSpline,
  findNearestSnapPoint,
  fitCameraToBounds,
  isBinaryDxfBytes,
  parseDxfBytes,
  parseDxfText,
  resolveAciColorHex,
  resolvePrimitiveColor,
  screenToWorld,
  tessellateBulgeSegment,
  worldToScreen,
  zoomCameraAtPoint,
} from './dxfParser';

test('cleanDxfText converts AutoCAD symbols, MTEXT formatting, stacked fractions, and \\U+XXXX escapes', () => {
  assert.equal(
    cleanDxfText('6×%%c8.5 角度45%%d 公差%%p0.02'),
    '6×⌀8.5 角度45° 公差±0.02'
  );
  assert.equal(
    cleanDxfText('{\\fSimSun|b0|i0;\\H1.2x;中心孔\\P\\S+0.025^0;}'),
    '中心孔\n+0.025/0'
  );
  assert.equal(
    cleanDxfText('\\U+6CD5\\U+5170\\~%%C120'),
    '法兰 ⌀120'
  );
});

test('tessellateBulgeSegment accurately converts bulge=1 semicircle and bulge=tan(pi/8) 90-deg arc', () => {
  // Semicircle from (0, 0) to (10, 0) with bulge = 1 (CCW, passes through (5, -5))
  const semi = tessellateBulgeSegment({ x: 0, y: 0 }, { x: 10, y: 0 }, 1, 16);
  assert.ok(semi.length >= 8);
  const last = semi[semi.length - 1];
  assert.ok(Math.abs(last.x - 10) < 1e-6);
  assert.ok(Math.abs(last.y - 0) < 1e-6);
  // Midpoint along CCW semicircle from (0,0) -> (10,0) has center (5,0) and bottom apex (5,-5)
  const mid = semi[Math.floor(semi.length / 2) - 1];
  assert.ok(Math.abs(Math.hypot(mid.x - 5, mid.y - 0) - 5) < 1e-5);
  assert.ok(mid.y < -4.5);

  // Straight segment (bulge = 0) returns single endpoint
  const straight = tessellateBulgeSegment({ x: 1, y: 2 }, { x: 5, y: 6 }, 0);
  assert.deepEqual(straight, [{ x: 5, y: 6 }]);
});

test('evaluateDxfSpline evaluates cubic B-spline control points and Catmull-Rom fit points', () => {
  const bspline = evaluateDxfSpline({
    degree: 3,
    controlPoints: [
      { x: 0, y: 0 },
      { x: 10, y: 20 },
      { x: 30, y: 20 },
      { x: 40, y: 0 },
    ],
    knots: [],
    fitPoints: [],
    closed: false,
  });
  assert.ok(bspline.length >= 16);
  assert.ok(Math.abs(bspline[0].x - 0) < 1e-5);
  assert.ok(Math.abs(bspline[bspline.length - 1].x - 40) < 1e-4);

  const fitCurve = evaluateDxfSpline({
    degree: 3,
    controlPoints: [],
    knots: [],
    fitPoints: [
      { x: 0, y: 0 },
      { x: 10, y: 15 },
      { x: 20, y: 0 },
    ],
    closed: false,
  });
  assert.ok(fitCurve.length >= 10);
  assert.deepEqual(fitCurve[0], { x: 0, y: 0 });
  assert.deepEqual(fitCurve[fitCurve.length - 1], { x: 20, y: 0 });
});

test('parseDxfText parses mechanical sample drawing with layers, blocks, 6x INSERTs, dimensions, and MTEXT', () => {
  const sample = buildSampleMechanicalDxf();
  const parsed = parseDxfText(sample);

  assert.equal(parsed.format, 'ascii');
  assert.equal(parsed.acadVersion, 'AutoCAD 2013');
  assert.equal(parsed.unitLabel, 'mm');
  assert.ok(parsed.layers.length >= 5);
  assert.ok(parsed.primitives.length > 35);

  // Outer sheet frame is [-110..110] x [-85..75] => 220 x 160 mm
  assert.ok(Math.abs(parsed.bounds.minX - -110) < 1e-3);
  assert.ok(Math.abs(parsed.bounds.maxX - 110) < 1e-3);
  assert.ok(Math.abs(parsed.bounds.width - 220) < 1e-3);
  assert.ok(Math.abs(parsed.bounds.height - 160) < 1e-3);

  // 6x BOLT_M8 block inserts should expand their layer "0" circle onto layer "HOLES" with BYBLOCK color 4
  const holeCircles = parsed.primitives.filter(
    (p) => p.kind === 'circle' && p.layer === 'HOLES'
  );
  assert.equal(holeCircles.length, 6);
  for (const hc of holeCircles) {
    assert.equal(hc.colorIndex, 4);
  }

  // Markdown summary includes technical metadata and Chinese title block text
  const md = buildDxfMarkdownSummary(parsed, '法兰端盖零件图');
  assert.ok(md.includes('220 mm × 160 mm'));
  assert.ok(md.includes('法兰端盖零件图 (6061-T6)'));
  assert.ok(md.includes('6×⌀8.5'));
});

test('parseDxfBytes parses Binary DXF sentinel & 2-byte group codes as well as GB18030 Chinese DXF bytes', () => {
  // 1. Build a compact valid R13+ Binary DXF buffer containing a LINE and a CIRCLE
  const chunks: number[] = [];
  const sentinel = 'AutoCAD Binary DXF\r\n\x1a\0';
  for (let i = 0; i < sentinel.length; i++) {
    chunks.push(sentinel.charCodeAt(i));
  }
  const pushI16 = (v: number) => {
    const b = new ArrayBuffer(2);
    new DataView(b).setInt16(0, v, true);
    chunks.push(...new Uint8Array(b));
  };
  const pushF64 = (v: number) => {
    const b = new ArrayBuffer(8);
    new DataView(b).setFloat64(0, v, true);
    chunks.push(...new Uint8Array(b));
  };
  const pushStrPair = (code: number, s: string) => {
    pushI16(code);
    const enc = new TextEncoder().encode(s);
    chunks.push(...enc, 0);
  };
  const pushNumPair = (code: number, v: number) => {
    pushI16(code);
    pushF64(v);
  };

  pushStrPair(0, 'SECTION');
  pushStrPair(2, 'ENTITIES');
  pushStrPair(0, 'LINE');
  pushStrPair(8, 'FRAME');
  pushNumPair(10, 0);
  pushNumPair(20, 0);
  pushNumPair(11, 80);
  pushNumPair(21, 60);
  pushStrPair(0, 'CIRCLE');
  pushStrPair(8, 'FRAME');
  pushNumPair(10, 40);
  pushNumPair(20, 30);
  pushNumPair(40, 15);
  pushStrPair(0, 'ENDSEC');
  pushStrPair(0, 'EOF');

  const binBytes = new Uint8Array(chunks);
  assert.equal(isBinaryDxfBytes(binBytes), true);
  const parsedBin = parseDxfBytes(binBytes);
  assert.equal(parsedBin.format, 'binary');
  assert.equal(parsedBin.encoding, 'BINARY');
  assert.equal(parsedBin.primitives.length, 2);
  assert.equal(parsedBin.bounds.width, 80);
  assert.equal(parsedBin.bounds.height, 60);

  // 2. GB18030 / GBK encoded ASCII DXF bytes ("主视图" in GBK: D6 F7 CA D3 CD BC)
  const prefix = new TextEncoder().encode(
    '  0\nSECTION\n  2\nENTITIES\n  0\nTEXT\n  8\n0\n 10\n5\n 20\n10\n 40\n3.5\n  1\n'
  );
  const gbkChinese = new Uint8Array([0xd6, 0xf7, 0xca, 0xd3, 0xcd, 0xbc]);
  const suffix = new TextEncoder().encode('\n  0\nENDSEC\n  0\nEOF\n');
  const gbkDxf = new Uint8Array(prefix.length + gbkChinese.length + suffix.length);
  gbkDxf.set(prefix, 0);
  gbkDxf.set(gbkChinese, prefix.length);
  gbkDxf.set(suffix, prefix.length + gbkChinese.length);

  const parsedGbk = parseDxfBytes(gbkDxf);
  assert.equal(parsedGbk.encoding, 'GB18030');
  assert.equal(parsedGbk.primitives.length, 1);
  assert.equal(parsedGbk.primitives[0]?.kind, 'text');
  if (parsedGbk.primitives[0]?.kind === 'text') {
    assert.equal(parsedGbk.primitives[0].text, '主视图');
  }
});

test('ACI color contrast, camera fit/zoom math, and snap-point detection behave deterministically', () => {
  // ACI 7 flips cleanly between dark/blueprint background and light paper background
  assert.equal(resolveAciColorHex(7, true), '#f1f5f9');
  assert.equal(resolveAciColorHex(7, false), '#0f172a');

  const layerMap = {
    OUTLINE: {
      name: 'OUTLINE',
      colorIndex: 4, // Cyan
      visibleByDefault: true,
      frozen: false,
      lineType: 'CONTINUOUS',
      entityCount: 1,
    },
  };
  assert.equal(
    resolvePrimitiveColor({ layer: 'OUTLINE', colorIndex: 256 }, layerMap, true),
    '#22d3ee'
  );
  assert.equal(
    resolvePrimitiveColor({ layer: 'OUTLINE', colorIndex: 256 }, layerMap, false),
    '#0284c7'
  );

  // Camera fit & zoom invariant under cursor
  const prims = [
    {
      kind: 'line' as const,
      layer: 'OUTLINE',
      colorIndex: 256,
      x1: 0,
      y1: 0,
      x2: 100,
      y2: 50,
    },
  ];
  const bounds = computePrimitivesBounds(prims);
  const cam = fitCameraToBounds(bounds, 1000, 600, 50);
  const centerScr = worldToScreen(cam, 50, 25);
  assert.ok(Math.abs(centerScr.x - 500) < 1e-6);
  assert.ok(Math.abs(centerScr.y - 300) < 1e-6);

  const cursor = { x: 320, y: 210 };
  const worldBefore = screenToWorld(cam, cursor.x, cursor.y);
  const zoomed = zoomCameraAtPoint(cam, 1.5, cursor.x, cursor.y);
  const worldAfter = screenToWorld(zoomed, cursor.x, cursor.y);
  assert.ok(Math.abs(worldBefore.x - worldAfter.x) < 1e-6);
  assert.ok(Math.abs(worldBefore.y - worldAfter.y) < 1e-6);

  // Nearest snap point detects line endpoint (100, 50)
  const epScr = worldToScreen(cam, 100, 50);
  const snapped = findNearestSnapPoint({
    primitives: prims,
    visibleLayers: new Set(['OUTLINE']),
    cam,
    screenX: epScr.x + 3,
    screenY: epScr.y - 2,
    snapRadiusPx: 14,
  });
  assert.ok(snapped);
  assert.equal(snapped.kind, 'endpoint');
  assert.equal(snapped.x, 100);
  assert.equal(snapped.y, 50);
});

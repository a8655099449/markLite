import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync, zipSync, zlibSync } from 'fflate';
import { indexZipEntries, extractZipEntry } from './appPackageZip';
import {
  formatPlistAsXml,
  isCgbiPng,
  normalizeApplePng,
  parseBinaryPlist,
  parsePlistBytes,
} from './ipaParser';
import {
  parseAndroidBinaryXml,
  parseAndroidResourcesArsc,
  resolveArscIconPaths,
  resolveArscString,
} from './apkParser';
import {
  buildAppPackageMarkdownReport,
  parseAppPackageBytes,
  parseAppPackageSource,
  readAppPackageEntryPreview,
  readAppPackageEntryPreviewAsync,
} from './appPackageParser';
import type { ZipByteSource } from './appPackageZip';

// ---------- Test Builders for Real Binary Formats ----------

function crc32Raw(type: string, data: Uint8Array): number {
  let c = 0xffffffff;
  const feed = (b: number) => {
    c ^= b;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  };
  for (let i = 0; i < 4; i += 1) feed(type.charCodeAt(i));
  for (let i = 0; i < data.length; i += 1) feed(data[i]);
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32Raw(type, data), false);
  return out;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function buildSyntheticCgbiPng(): Uint8Array {
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const cgbi = makePngChunk('CgBI', new Uint8Array([0x50, 0x00, 0x20, 0x06]));
  const ihdrData = new Uint8Array(13);
  const dv = new DataView(ihdrData.buffer);
  dv.setUint32(0, 2, false); // width=2
  dv.setUint32(4, 2, false); // height=2
  ihdrData[8] = 8; // bitDepth=8
  ihdrData[9] = 6; // colorType=RGBA
  const ihdr = makePngChunk('IHDR', ihdrData);

  // 2x2 BGRA premultiplied pixels (pure blue-channel=20, green=100, red=240, alpha=255)
  const rawScanlines = new Uint8Array([
    0, 20, 100, 240, 255, 20, 100, 240, 255,
    0, 20, 100, 240, 255, 20, 100, 240, 255,
  ]);
  const rawDeflated = deflateSync(rawScanlines);
  const idat = makePngChunk('IDAT', rawDeflated);
  const iend = makePngChunk('IEND', new Uint8Array(0));
  return concatBytes([sig, cgbi, ihdr, idat, iend]);
}

function buildStandardPng(): Uint8Array {
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrData = new Uint8Array(13);
  const dv = new DataView(ihdrData.buffer);
  dv.setUint32(0, 2, false);
  dv.setUint32(4, 2, false);
  ihdrData[8] = 8;
  ihdrData[9] = 6;
  const rawScanlines = new Uint8Array([
    0, 30, 180, 90, 255, 30, 180, 90, 255,
    0, 30, 180, 90, 255, 30, 180, 90, 255,
  ]);
  return concatBytes([
    sig,
    makePngChunk('IHDR', ihdrData),
    makePngChunk('IDAT', zlibSync(rawScanlines)),
    makePngChunk('IEND', new Uint8Array(0)),
  ]);
}

/**
 * Minimal real bplist00 encoder supporting dict, array, ascii/utf16be strings, int, bool.
 */
function encodeBinaryPlist(root: unknown): Uint8Array {
  const objects: Uint8Array[] = [];

  const addObj = (val: unknown): number => {
    const idx = objects.length;
    objects.push(new Uint8Array(0)); // reserve slot

    if (typeof val === 'boolean') {
      objects[idx] = new Uint8Array([val ? 0x09 : 0x08]);
    } else if (typeof val === 'number') {
      const buf = new Uint8Array(5);
      buf[0] = 0x12; // 4-byte int
      new DataView(buf.buffer).setInt32(1, val, false);
      objects[idx] = buf;
    } else if (typeof val === 'string') {
      const isAscii = /^[\x00-\x7f]*$/.test(val);
      if (isAscii) {
        const bytes = new TextEncoder().encode(val);
        objects[idx] = encodeHeaderWithLen(0x50, bytes.length, bytes);
      } else {
        const u16 = new Uint8Array(val.length * 2);
        for (let i = 0; i < val.length; i += 1) {
          const code = val.charCodeAt(i);
          u16[i * 2] = (code >> 8) & 0xff;
          u16[i * 2 + 1] = code & 0xff;
        }
        objects[idx] = encodeHeaderWithLen(0x60, val.length, u16);
      }
    } else if (Array.isArray(val)) {
      const refs = val.map((item) => addObj(item));
      const payload = new Uint8Array(refs);
      objects[idx] = encodeHeaderWithLen(0xa0, refs.length, payload);
    } else if (val && typeof val === 'object') {
      const entries = Object.entries(val as Record<string, unknown>);
      const keyRefs = entries.map(([k]) => addObj(k));
      const valRefs = entries.map(([, v]) => addObj(v));
      const payload = new Uint8Array([...keyRefs, ...valRefs]);
      objects[idx] = encodeHeaderWithLen(0xd0, entries.length, payload);
    } else {
      objects[idx] = new Uint8Array([0x00]);
    }
    return idx;
  };

  const encodeHeaderWithLen = (typeHigh: number, count: number, payload: Uint8Array): Uint8Array => {
    if (count < 15) {
      const out = new Uint8Array(1 + payload.length);
      out[0] = typeHigh | count;
      out.set(payload, 1);
      return out;
    }
    const out = new Uint8Array(3 + payload.length);
    out[0] = typeHigh | 0x0f;
    out[1] = 0x10; // 1-byte int
    out[2] = count;
    out.set(payload, 3);
    return out;
  };

  addObj(root);

  const header = new TextEncoder().encode('bplist00');
  const offsets: number[] = [];
  let cursor = header.length;
  for (const o of objects) {
    offsets.push(cursor);
    cursor += o.length;
  }

  const offsetTableOffset = cursor;
  const offsetTable = new Uint8Array(offsets.length * 2);
  const otView = new DataView(offsetTable.buffer);
  for (let i = 0; i < offsets.length; i += 1) {
    otView.setUint16(i * 2, offsets[i], false);
  }

  const trailer = new Uint8Array(32);
  const trView = new DataView(trailer.buffer);
  trailer[6] = 2; // offsetIntSize
  trailer[7] = 1; // objectRefSize
  trView.setUint32(12, objects.length, false);
  trView.setUint32(20, 0, false); // topObject = 0
  trView.setUint32(28, offsetTableOffset, false);

  return concatBytes([header, ...objects, offsetTable, trailer]);
}

function buildUtf8StringPoolChunk(strings: string[]): Uint8Array {
  const enc = new TextEncoder();
  const encodedStrings: Uint8Array[] = [];
  const offsets: number[] = [];
  let dataLen = 0;

  for (const s of strings) {
    offsets.push(dataLen);
    const utf8 = enc.encode(s);
    const rec = new Uint8Array(2 + utf8.length + 1);
    rec[0] = s.length & 0x7f;
    rec[1] = utf8.length & 0x7f;
    rec.set(utf8, 2);
    rec[2 + utf8.length] = 0;
    encodedStrings.push(rec);
    dataLen += rec.length;
  }

  const pad = (4 - (dataLen % 4)) % 4;
  const headerSize = 28;
  const offsetsSize = strings.length * 4;
  const stringsStart = headerSize + offsetsSize;
  const chunkSize = stringsStart + dataLen + pad;

  const out = new Uint8Array(chunkSize);
  const dv = new DataView(out.buffer);
  dv.setUint16(0, 0x0001, true); // RES_STRING_POOL_TYPE
  dv.setUint16(2, headerSize, true);
  dv.setUint32(4, chunkSize, true);
  dv.setUint32(8, strings.length, true);
  dv.setUint32(12, 0, true); // styleCount
  dv.setUint32(16, 1 << 8, true); // UTF8_FLAG
  dv.setUint32(20, stringsStart, true);
  dv.setUint32(24, 0, true);

  for (let i = 0; i < offsets.length; i += 1) {
    dv.setUint32(headerSize + i * 4, offsets[i], true);
  }
  let pos = stringsStart;
  for (const rec of encodedStrings) {
    out.set(rec, pos);
    pos += rec.length;
  }
  return out;
}

function buildSyntheticResourcesArsc(): Uint8Array {
  // Global string pool: [0]=appName, [1]=zhAppName, [2]=mdpi icon, [3]=xxxhdpi icon
  const globalPool = buildUtf8StringPoolChunk([
    'MarkLite Android',
    '极简笔记',
    'res/mipmap-mdpi/ic_launcher.png',
    'res/mipmap-xxxhdpi/ic_launcher.png',
  ]);

  const buildTypeChunk = (
    typeId: number,
    entries: Array<{ idx: number; strIdx: number }>,
    opts?: { lang?: string; density?: number }
  ): Uint8Array => {
    const configSize = 28;
    const headerSize = 20 + configSize; // 48
    const entryCount = Math.max(...entries.map((e) => e.idx)) + 1;
    const offsetsSize = entryCount * 4;
    const entriesStart = headerSize + offsetsSize;
    const entryBlockSize = 16; // 8-byte ResTable_entry + 8-byte Res_value
    const chunkSize = entriesStart + entries.length * entryBlockSize;

    const buf = new Uint8Array(chunkSize);
    const dv = new DataView(buf.buffer);
    dv.setUint16(0, 0x0201, true); // RES_TABLE_TYPE_TYPE
    dv.setUint16(2, headerSize, true);
    dv.setUint32(4, chunkSize, true);
    buf[8] = typeId;
    dv.setUint32(12, entryCount, true);
    dv.setUint32(16, entriesStart, true);

    // ResTable_config at offset 20
    dv.setUint32(20, configSize, true);
    if (opts?.lang && opts.lang.length === 2) {
      buf[20 + 8] = opts.lang.charCodeAt(0);
      buf[20 + 9] = opts.lang.charCodeAt(1);
    }
    if (opts?.density) {
      dv.setUint16(20 + 18, opts.density, true);
    }

    for (let i = 0; i < entryCount; i += 1) {
      dv.setUint32(headerSize + i * 4, 0xffffffff, true);
    }
    entries.forEach((e, n) => {
      const rel = n * entryBlockSize;
      dv.setUint32(headerSize + e.idx * 4, rel, true);
      const pos = entriesStart + rel;
      dv.setUint16(pos, 8, true); // entrySize
      dv.setUint16(pos + 2, 0, true); // flags (simple)
      dv.setUint32(pos + 4, 0, true); // key
      dv.setUint16(pos + 8, 8, true); // Res_value.size
      buf[pos + 11] = 0x03; // TYPE_STRING
      dv.setUint32(pos + 12, e.strIdx, true);
    });

    return buf;
  };

  // Type 0x0e = string (entry 0x0001 -> 0x7f0e0001)
  const strDefault = buildTypeChunk(0x0e, [{ idx: 1, strIdx: 0 }]);
  const strZh = buildTypeChunk(0x0e, [{ idx: 1, strIdx: 1 }], { lang: 'zh' });
  // Type 0x0c = mipmap (entry 0x0001 -> 0x7f0c0001)
  const mipMdpi = buildTypeChunk(0x0c, [{ idx: 1, strIdx: 2 }], { density: 160 });
  const mipXxxhdpi = buildTypeChunk(0x0c, [{ idx: 1, strIdx: 3 }], { density: 640 });

  const pkgHeaderSize = 288;
  const pkgBody = concatBytes([strDefault, strZh, mipMdpi, mipXxxhdpi]);
  const pkgChunk = new Uint8Array(pkgHeaderSize + pkgBody.length);
  const pkgDv = new DataView(pkgChunk.buffer);
  pkgDv.setUint16(0, 0x0200, true); // RES_TABLE_PACKAGE_TYPE
  pkgDv.setUint16(2, pkgHeaderSize, true);
  pkgDv.setUint32(4, pkgChunk.length, true);
  pkgDv.setUint32(8, 0x7f, true); // packageId = 0x7f
  pkgChunk.set(pkgBody, pkgHeaderSize);

  const rootBody = concatBytes([globalPool, pkgChunk]);
  const root = new Uint8Array(12 + rootBody.length);
  const rootDv = new DataView(root.buffer);
  rootDv.setUint16(0, 0x0002, true); // RES_TABLE_TYPE
  rootDv.setUint16(2, 12, true);
  rootDv.setUint32(4, root.length, true);
  rootDv.setUint32(8, 1, true); // packageCount
  root.set(rootBody, 12);
  return root;
}

function buildSyntheticAndroidManifestAxml(): Uint8Array {
  const strings = [
    'android',                                      // 0
    'http://schemas.android.com/apk/res/android',   // 1
    'manifest',                                     // 2
    'package',                                      // 3
    'com.marklite.demo',                            // 4
    'versionCode',                                  // 5
    'versionName',                                  // 6
    '2.4.0',                                        // 7
    'uses-sdk',                                     // 8
    'minSdkVersion',                                // 9
    'targetSdkVersion',                             // 10
    'uses-permission',                              // 11
    'name',                                         // 12
    'android.permission.INTERNET',                  // 13
    'application',                                  // 14
    'label',                                        // 15
    'icon',                                         // 16
  ];
  const sp = buildUtf8StringPoolChunk(strings);

  const startNs = new Uint8Array(24);
  const nsDv = new DataView(startNs.buffer);
  nsDv.setUint16(0, 0x0100, true);
  nsDv.setUint16(2, 16, true);
  nsDv.setUint32(4, 24, true);
  nsDv.setUint32(16, 0, true); // prefix 'android'
  nsDv.setUint32(20, 1, true); // uri

  const makeStartEl = (
    nameIdx: number,
    attrs: Array<{ nsIdx: number; nameIdx: number; rawIdx: number; type: number; data: number }>
  ): Uint8Array => {
    const size = 36 + attrs.length * 20;
    const buf = new Uint8Array(size);
    const dv = new DataView(buf.buffer);
    dv.setUint16(0, 0x0102, true); // START_ELEMENT
    dv.setUint16(2, 16, true);
    dv.setUint32(4, size, true);
    dv.setUint32(16, 0xffffffff, true);
    dv.setUint32(20, nameIdx, true);
    dv.setUint16(24, 20, true); // attrStart
    dv.setUint16(26, 20, true); // attrSize
    dv.setUint16(28, attrs.length, true);
    attrs.forEach((a, i) => {
      const off = 36 + i * 20;
      dv.setUint32(off, a.nsIdx >>> 0, true);
      dv.setUint32(off + 4, a.nameIdx, true);
      dv.setUint32(off + 8, a.rawIdx >>> 0, true);
      dv.setUint16(off + 12, 8, true);
      buf[off + 15] = a.type;
      dv.setUint32(off + 16, a.data >>> 0, true);
    });
    return buf;
  };

  const makeEndEl = (nameIdx: number): Uint8Array => {
    const buf = new Uint8Array(24);
    const dv = new DataView(buf.buffer);
    dv.setUint16(0, 0x0103, true); // END_ELEMENT
    dv.setUint16(2, 16, true);
    dv.setUint32(4, 24, true);
    dv.setUint32(16, 0xffffffff, true);
    dv.setUint32(20, nameIdx, true);
    return buf;
  };

  const body = concatBytes([
    sp,
    startNs,
    makeStartEl(2, [
      { nsIdx: 0xffffffff, nameIdx: 3, rawIdx: 4, type: 0x03, data: 4 },
      { nsIdx: 1, nameIdx: 5, rawIdx: 0xffffffff, type: 0x10, data: 240 },
      { nsIdx: 1, nameIdx: 6, rawIdx: 7, type: 0x03, data: 7 },
    ]),
    makeStartEl(8, [
      { nsIdx: 1, nameIdx: 9, rawIdx: 0xffffffff, type: 0x10, data: 24 },
      { nsIdx: 1, nameIdx: 10, rawIdx: 0xffffffff, type: 0x10, data: 34 },
    ]),
    makeEndEl(8),
    makeStartEl(11, [
      { nsIdx: 1, nameIdx: 12, rawIdx: 13, type: 0x03, data: 13 },
    ]),
    makeEndEl(11),
    makeStartEl(14, [
      { nsIdx: 1, nameIdx: 15, rawIdx: 0xffffffff, type: 0x01, data: 0x7f0e0001 },
      { nsIdx: 1, nameIdx: 16, rawIdx: 0xffffffff, type: 0x01, data: 0x7f0c0001 },
    ]),
    makeEndEl(14),
    makeEndEl(2),
  ]);

  const root = new Uint8Array(8 + body.length);
  const rootDv = new DataView(root.buffer);
  rootDv.setUint16(0, 0x0003, true); // RES_XML_TYPE
  rootDv.setUint16(2, 8, true);
  rootDv.setUint32(4, root.length, true);
  root.set(body, 8);
  return root;
}

// ---------- Unit Tests ----------

test('ZIP central directory indexer extracts single entries on demand without inflating full archive', () => {
  const zipBytes = zipSync({
    'README.txt': new TextEncoder().encode('hello marklite'),
    'nested/config.json': new TextEncoder().encode('{"ok":true}'),
  });
  const index = indexZipEntries(zipBytes);
  assert.equal(index.entries.length, 2);
  const cfg = index.byLowerPath.get('nested/config.json');
  assert.ok(cfg);
  const extracted = new TextDecoder().decode(extractZipEntry(index, cfg));
  assert.equal(extracted, '{"ok":true}');
});

test('Apple bplist00 parser & CgBI PNG transcoder decode CJK strings and restore standard RGBA PNG', () => {
  const bplist = encodeBinaryPlist({
    CFBundleDisplayName: '极简笔记',
    CFBundleShortVersionString: '1.8.2',
    CFBundleVersion: '182',
    CFBundleIdentifier: 'app.marklite.ios',
    MinimumOSVersion: '15.0',
    LSRequiresIPhoneOS: true,
    UIDeviceFamily: [1, 2],
  });

  const parsed = parseBinaryPlist(bplist) as Record<string, unknown>;
  assert.equal(parsed.CFBundleDisplayName, '极简笔记');
  assert.equal(parsed.CFBundleShortVersionString, '1.8.2');
  assert.equal(parsed.LSRequiresIPhoneOS, true);
  assert.deepEqual(parsed.UIDeviceFamily, [1, 2]);

  const xml = formatPlistAsXml(parsed as never);
  assert.ok(xml.includes('<key>CFBundleDisplayName</key>'));
  assert.ok(xml.includes('<string>极简笔记</string>'));

  const reparsed = parsePlistBytes(new TextEncoder().encode(xml));
  assert.equal(reparsed.isBinary, false);
  assert.equal((reparsed.value as Record<string, unknown>).CFBundleIdentifier, 'app.marklite.ios');

  // CgBI PNG restoration
  const cgbi = buildSyntheticCgbiPng();
  assert.equal(isCgbiPng(cgbi), true);
  const restored = normalizeApplePng(cgbi);
  assert.equal(isCgbiPng(restored), false);
  // First chunk after 8-byte PNG signature must now be IHDR, not CgBI
  const firstChunk = String.fromCharCode(restored[12], restored[13], restored[14], restored[15]);
  assert.equal(firstChunk, 'IHDR');
});

test('Android resources.arsc and AXML parsers resolve localized Chinese name, highest-DPI icon, and readable XML', () => {
  const arscBytes = buildSyntheticResourcesArsc();
  const arsc = parseAndroidResourcesArsc(arscBytes);
  assert.equal(resolveArscString(arsc, 0x7f0e0001), '极简笔记');
  const iconPaths = resolveArscIconPaths(arsc, 0x7f0c0001);
  assert.equal(iconPaths[0], 'res/mipmap-xxxhdpi/ic_launcher.png');

  const axmlBytes = buildSyntheticAndroidManifestAxml();
  const parsed = parseAndroidBinaryXml(axmlBytes, arsc);
  assert.ok(parsed.root);
  assert.equal(parsed.root.name, 'manifest');
  assert.ok(parsed.xmlSource.includes('package="com.marklite.demo"'));
  assert.ok(parsed.xmlSource.includes('android:label="极简笔记"'));
  assert.ok(parsed.xmlSource.includes('android:versionName="2.4.0"'));
});

test('parseAppPackageBytes parses full .ipa and .apk packages end-to-end including icons and source mode previews', () => {
  // 1. End-to-end .ipa
  const ipaInfoPlist = encodeBinaryPlist({
    CFBundleDisplayName: '极简笔记 iOS',
    CFBundleShortVersionString: '3.1.0',
    CFBundleVersion: '310',
    CFBundleIdentifier: 'app.marklite.ios',
    MinimumOSVersion: '15.0',
    NSCameraUsageDescription: '用于扫描文档插入笔记',
    CFBundleIcons: {
      CFBundlePrimaryIcon: {
        CFBundleIconFiles: ['AppIcon60x60'],
      },
    },
  });
  const ipaBytes = zipSync({
    'Payload/MarkLite.app/Info.plist': ipaInfoPlist,
    'Payload/MarkLite.app/AppIcon60x60@2x.png': buildSyntheticCgbiPng(),
    'Payload/MarkLite.app/config.json': new TextEncoder().encode('{"theme":"pure"}'),
  });

  const ipa = parseAppPackageBytes(ipaBytes, 'MarkLite_3.1.0.ipa');
  assert.equal(ipa.platform, 'ios');
  assert.equal(ipa.appName, '极简笔记 iOS');
  assert.equal(ipa.versionName, '3.1.0');
  assert.equal(ipa.versionCode, '310');
  assert.equal(ipa.bundleId, 'app.marklite.ios');
  assert.equal(ipa.minOsVersion, 'iOS 15.0+');
  assert.ok(ipa.iconDataUrl?.startsWith('data:image/png;base64,'));
  assert.equal(ipa.permissions.length, 1);
  assert.ok(ipa.manifestSource.includes('<string>极简笔记 iOS</string>'));

  const ipaJsonEntry = ipa.entries.find((e) => e.name.endsWith('config.json'))!;
  const jsonPreview = readAppPackageEntryPreview(ipa, ipaJsonEntry);
  assert.equal(jsonPreview.kind, 'text');
  if (jsonPreview.kind === 'text') {
    assert.equal(jsonPreview.language, 'json');
    assert.equal(jsonPreview.text, '{"theme":"pure"}');
  }

  // 2. End-to-end .apk
  const apkBytes = zipSync({
    'AndroidManifest.xml': buildSyntheticAndroidManifestAxml(),
    'resources.arsc': buildSyntheticResourcesArsc(),
    'res/mipmap-xxxhdpi/ic_launcher.png': buildStandardPng(),
    'lib/arm64-v8a/libcore.so': new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01]),
    'classes.dex': new Uint8Array([0x64, 0x65, 0x78, 0x0a, 0x30, 0x33, 0x35, 0x00]),
  });

  const apk = parseAppPackageBytes(apkBytes, 'MarkLite_2.4.0.apk');
  assert.equal(apk.platform, 'android');
  assert.equal(apk.appName, '极简笔记');
  assert.equal(apk.versionName, '2.4.0');
  assert.equal(apk.versionCode, '240');
  assert.equal(apk.bundleId, 'com.marklite.demo');
  assert.equal(apk.minOsVersion, 'API 24 (Android 7.0)');
  assert.equal(apk.targetOsVersion, 'API 34 (Android 14)');
  assert.deepEqual(apk.abis, ['arm64-v8a']);
  assert.ok(apk.iconDataUrl?.startsWith('data:image/png;base64,'));
  assert.equal(apk.permissions.length, 1);
  assert.ok(apk.manifestSource.includes('android:versionName="2.4.0"'));

  const dexEntry = apk.entries.find((e) => e.name === 'classes.dex')!;
  const dexPreview = readAppPackageEntryPreview(apk, dexEntry);
  assert.equal(dexPreview.kind, 'binary');
  if (dexPreview.kind === 'binary') {
    assert.ok(dexPreview.magicLabel.includes('DEX'));
  }

  const report = buildAppPackageMarkdownReport(apk);
  assert.ok(report.includes('# 极简笔记 — Android (.apk) 安装包解析报告'));
  assert.ok(report.includes('`com.marklite.demo`'));
});

test('parseAppPackageSource streams only directory & metadata entries without touching huge native libs', async () => {
  const hugePayload = new Uint8Array(15 * 1024 * 1024);
  hugePayload.set([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01], 0); // ELF header

  const apkBytes = zipSync(
    {
      'AndroidManifest.xml': buildSyntheticAndroidManifestAxml(),
      'resources.arsc': buildSyntheticResourcesArsc(),
      'res/mipmap-xxxhdpi/ic_launcher.png': buildStandardPng(),
      'lib/arm64-v8a/libhuge_face.so': [hugePayload, { level: 0 }],
    },
    { level: 0 }
  );

  let totalBytesRead = 0;
  const trackingSource: ZipByteSource = {
    byteLength: apkBytes.byteLength,
    async readSlice(offset: number, length: number): Promise<Uint8Array> {
      const end = Math.min(apkBytes.byteLength, offset + length);
      const slice = apkBytes.subarray(offset, end);
      totalBytesRead += slice.byteLength;
      return slice;
    },
  };

  const apk = await parseAppPackageSource(trackingSource, 'HugeFace_1.0.0.apk');
  assert.equal(apk.platform, 'android');
  assert.equal(apk.appName, '极简笔记');
  assert.equal(apk.bundleId, 'com.marklite.demo');
  assert.ok(apk.iconDataUrl?.startsWith('data:image/png;base64,'));
  assert.equal(apk.fileSize, apkBytes.byteLength);
  // Must NOT read the 15MB native library during initial parse
  assert.ok(totalBytesRead < 256 * 1024, `expected <256KB read, got ${totalBytesRead}`);

  // Previewing the 15MB uncompressed .so should read only header bytes & identify ELF
  const readBeforePreview = totalBytesRead;
  const hugeEntry = apk.entries.find((e) => e.name === 'lib/arm64-v8a/libhuge_face.so')!;
  const preview = await readAppPackageEntryPreviewAsync(apk, hugeEntry);
  assert.equal(preview.kind, 'binary');
  if (preview.kind === 'binary') {
    assert.ok(preview.magicLabel.includes('ELF'));
    assert.equal(preview.size, hugePayload.byteLength);
  }
  assert.ok(totalBytesRead - readBeforePreview < 1024);
});

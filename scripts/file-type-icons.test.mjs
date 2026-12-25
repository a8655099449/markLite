import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { FILE_TYPE_ICON_SPECS } from './file-type-icons.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const filetypesDir = path.join(rootDir, 'src-tauri', 'icons', 'filetypes');
const tauriConfPath = path.join(rootDir, 'src-tauri', 'tauri.conf.json');
const nsiPath = path.join(rootDir, 'src-tauri', 'windows', 'installer.nsi');
const mainRsPath = path.join(rootDir, 'src-tauri', 'src', 'main.rs');

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

test('FILE_TYPE_ICON_SPECS defines 14 unique icon categories and generated assets are valid & distinct', () => {
  assert.equal(FILE_TYPE_ICON_SPECS.length, 14);
  const ids = new Set();
  const icoHashes = new Set();
  const icnsHashes = new Set();

  for (const spec of FILE_TYPE_ICON_SPECS) {
    assert.ok(!ids.has(spec.id), `duplicate spec id: ${spec.id}`);
    ids.add(spec.id);

    const icoPath = path.join(filetypesDir, `filetype-${spec.id}.ico`);
    const icnsPath = path.join(filetypesDir, `filetype-${spec.id}.icns`);
    assert.ok(fs.existsSync(icoPath), `missing ICO: ${icoPath}`);
    assert.ok(fs.existsSync(icnsPath), `missing ICNS: ${icnsPath}`);

    const icoBuf = fs.readFileSync(icoPath);
    // Validate ICO header: reserved=0, type=1, count=4 (16, 32, 48, 256)
    assert.equal(icoBuf.readUInt16LE(0), 0);
    assert.equal(icoBuf.readUInt16LE(2), 1);
    const count = icoBuf.readUInt16LE(4);
    assert.equal(count, 4, `${spec.id}.ico should contain 4 sizes`);

    const sizes = [];
    for (let i = 0; i < count; i++) {
      const entryOff = 6 + i * 16;
      const w = icoBuf[entryOff] === 0 ? 256 : icoBuf[entryOff];
      const h = icoBuf[entryOff + 1] === 0 ? 256 : icoBuf[entryOff + 1];
      const imgSize = icoBuf.readUInt32LE(entryOff + 8);
      const imgOff = icoBuf.readUInt32LE(entryOff + 12);
      assert.equal(w, h);
      assert.ok(imgOff + imgSize <= icoBuf.length);
      sizes.push(w);
      assert.deepEqual(
        icoBuf.subarray(imgOff, imgOff + 8),
        PNG_SIG,
        `${spec.id}.ico ${w}px image must be PNG`
      );
      assert.equal(
        icoBuf.readUInt32BE(imgOff + 16),
        w,
        `${spec.id}.ico ${w}px PNG IHDR width mismatch`
      );
      assert.equal(
        icoBuf.readUInt32BE(imgOff + 20),
        h,
        `${spec.id}.ico ${h}px PNG IHDR height mismatch`
      );
    }
    assert.deepEqual(sizes, [16, 32, 48, 256]);
    icoHashes.add(crypto.createHash('sha256').update(icoBuf).digest('hex'));

    const icnsBuf = fs.readFileSync(icnsPath);
    assert.equal(icnsBuf.subarray(0, 4).toString('ascii'), 'icns');
    assert.equal(icnsBuf.readUInt32BE(4), icnsBuf.length);
    const chunkTypes = [];
    let pos = 8;
    while (pos < icnsBuf.length) {
      const type = icnsBuf.subarray(pos, pos + 4).toString('ascii');
      const len = icnsBuf.readUInt32BE(pos + 4);
      assert.ok(len > 8 && pos + len <= icnsBuf.length);
      assert.deepEqual(
        icnsBuf.subarray(pos + 8, pos + 16),
        PNG_SIG,
        `${spec.id}.icns chunk ${type} must contain PNG data`
      );
      chunkTypes.push(type);
      pos += len;
    }
    assert.deepEqual(chunkTypes, ['ic07', 'ic08', 'ic09']);
    icnsHashes.add(crypto.createHash('sha256').update(icnsBuf).digest('hex'));
  }

  assert.equal(icoHashes.size, 14, 'All 14 ICO files must be visually distinct');
  assert.equal(icnsHashes.size, 14, 'All 14 ICNS files must be visually distinct');
});

test('tauri.conf.json fileAssociations are Tauri v2 schema-valid and mapped to per-type icons', () => {
  const conf = JSON.parse(fs.readFileSync(tauriConfPath, 'utf8'));
  const associations = conf.bundle?.fileAssociations ?? [];
  assert.equal(associations.length, 14);

  const specExtSet = new Set(
    FILE_TYPE_ICON_SPECS.flatMap((s) => s.extensions.map((e) => e.toLowerCase()))
  );
  // .ico is also associated under Image File and keeps %1 on Windows / image icon on macOS
  specExtSet.add('ico');

  for (const assoc of associations) {
    assert.equal(
      Object.prototype.hasOwnProperty.call(assoc, 'icon'),
      false,
      `Tauri v2 schema forbids "icon" inside fileAssociations (${assoc.name})`
    );
    assert.ok(Array.isArray(assoc.ext) && assoc.ext.length > 0);
    for (const ext of assoc.ext) {
      assert.ok(
        specExtSet.has(String(ext).toLowerCase()),
        `Extension .${ext} in tauri.conf.json has no matching file-type icon spec`
      );
    }
  }
});

test('NSIS installer and Rust backend wire all 14 per-type ICOs and hotkey restart persistence', () => {
  const nsi = fs.readFileSync(nsiPath, 'utf8');
  const mainRs = fs.readFileSync(mainRsPath, 'utf8');

  for (const spec of FILE_TYPE_ICON_SPECS) {
    const icoName = `filetype-${spec.id}.ico`;
    assert.ok(nsi.includes(icoName), `installer.nsi missing ${icoName}`);
    assert.ok(mainRs.includes(icoName), `main.rs missing ${icoName}`);
  }

  // .ico keeps its own embedded icon via %1
  assert.ok(nsi.includes('MarkLite.Icon'));
  assert.ok(nsi.includes('"%1"'));
  assert.ok(mainRs.includes('MarkLite.Icon'));
  assert.ok(mainRs.includes('quick-launcher-hotkey.json'));
  assert.ok(mainRs.includes('get_quick_launcher_hotkey_config'));
  assert.ok(mainRs.includes('refresh_windows_file_type_icons'));
  assert.ok(mainRs.includes('CreateWindowExW'));
  assert.ok(mainRs.includes('GlobalHotkeyState>().shutdown()'));
});

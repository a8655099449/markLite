import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  classifyAssetPlatform,
  mergeLatestManifest,
  mergeSha256SumsForDir,
  mergeVersionsManifest,
} from './publish-selfhost-release.mjs';

test('classifyAssetPlatform 准确区分 Windows、macOS 与共享扩展包', () => {
  assert.equal(classifyAssetPlatform('MarkLite_0.7.1_x64-setup.exe'), 'windows');
  assert.equal(classifyAssetPlatform('MarkLite_0.7.1_x64_zh-CN.msi'), 'windows');
  assert.equal(classifyAssetPlatform('MarkLite_0.7.1_aarch64_lite.dmg'), 'macos');
  assert.equal(classifyAssetPlatform('MarkLite_pdf_runtime.zip'), 'shared');
  assert.equal(classifyAssetPlatform('SHA256SUMS.txt'), 'shared');
});

test('mergeLatestManifest 支持 Windows 先发、macOS 后补发合并与旧版回填不倒退', () => {
  const v070Legacy = {
    tag_name: 'v0.7.0',
    version: '0.7.0',
    name: 'marklite v0.7.0',
    published_at: '2026-12-23T14:00:00Z',
    release_url: 'https://github.com/a8655099449/markLite/releases/tag/v0.7.0',
    notes: 'v0.7.0 notes',
    assets: [
      { name: 'MarkLite_0.7.0_x64-setup.exe', download_url: 'https://releases.kkjss.top/marklite/MarkLite_0.7.0_x64-setup.exe', size: 2000, sha256: 'a'.repeat(64) },
      { name: 'MarkLite_0.7.0_aarch64_lite.dmg', download_url: 'https://releases.kkjss.top/marklite/MarkLite_0.7.0_aarch64_lite.dmg', size: 3000, sha256: 'b'.repeat(64) },
      { name: 'MarkLite_pdf_runtime.zip', download_url: 'https://releases.kkjss.top/marklite/MarkLite_pdf_runtime.zip', size: 2400, sha256: 'c'.repeat(64) },
    ],
  };

  // 1. Windows 先发 v0.7.1（macOS 尚未构建/失败）-> 顶层升级为 v0.7.1，但 platforms.macos 保留 v0.7.0
  const afterWin = mergeLatestManifest(v070Legacy, {
    tag_name: 'v0.7.1',
    version: '0.7.1',
    name: 'marklite v0.7.1',
    published_at: '2026-12-25T03:00:00Z',
    release_url: 'https://github.com/a8655099449/markLite/releases/tag/v0.7.1',
    notes: 'v0.7.1 notes',
    assets: [
      { name: 'MarkLite_0.7.1_x64-setup.exe', download_url: 'https://releases.kkjss.top/marklite/MarkLite_0.7.1_x64-setup.exe', size: 2100, sha256: 'd'.repeat(64) },
      { name: 'MarkLite_pdf_runtime.zip', download_url: 'https://releases.kkjss.top/marklite/MarkLite_pdf_runtime.zip', size: 2400, sha256: 'c'.repeat(64) },
    ],
  });

  assert.equal(afterWin.version, '0.7.1');
  assert.equal(afterWin.platforms.windows.version, '0.7.1');
  assert.equal(afterWin.platforms.macos.version, '0.7.0');
  assert.ok(afterWin.platforms.macos.assets.some((a) => a.name === 'MarkLite_0.7.0_aarch64_lite.dmg'));

  // 2. macOS 同版本补发 v0.7.1 -> 合并保留 Windows 资产，且 platforms.macos 升级至 v0.7.1
  const afterMac = mergeLatestManifest(afterWin, {
    tag_name: 'v0.7.1',
    version: '0.7.1',
    name: 'marklite v0.7.1',
    published_at: '2026-12-25T03:10:00Z',
    release_url: 'https://github.com/a8655099449/markLite/releases/tag/v0.7.1',
    notes: 'v0.7.1 notes',
    assets: [
      { name: 'MarkLite_0.7.1_aarch64_lite.dmg', download_url: 'https://releases.kkjss.top/marklite/MarkLite_0.7.1_aarch64_lite.dmg', size: 3200, sha256: 'e'.repeat(64) },
    ],
  });

  assert.equal(afterMac.version, '0.7.1');
  assert.equal(afterMac.platforms.windows.version, '0.7.1');
  assert.equal(afterMac.platforms.macos.version, '0.7.1');
  assert.deepEqual(
    afterMac.assets.map((a) => a.name),
    [
      'MarkLite_0.7.1_aarch64_lite.dmg',
      'MarkLite_0.7.1_x64-setup.exe',
      'MarkLite_pdf_runtime.zip',
    ]
  );

  // 3. 当已发布 v0.7.2（仅 Windows）后，再回来补发 v0.7.1 macOS -> 顶层保持 v0.7.2，不会倒退
  const afterWin072 = mergeLatestManifest(afterWin, {
    tag_name: 'v0.7.2',
    version: '0.7.2',
    name: 'marklite v0.7.2',
    published_at: '2026-12-26T03:00:00Z',
    release_url: 'https://github.com/a8655099449/markLite/releases/tag/v0.7.2',
    notes: 'v0.7.2 notes',
    assets: [
      { name: 'MarkLite_0.7.2_x64-setup.exe', download_url: 'https://releases.kkjss.top/marklite/MarkLite_0.7.2_x64-setup.exe', size: 2200, sha256: 'f'.repeat(64) },
    ],
  });
  const afterOldMacBackfill = mergeLatestManifest(afterWin072, {
    tag_name: 'v0.7.1',
    version: '0.7.1',
    name: 'marklite v0.7.1',
    published_at: '2026-12-26T03:05:00Z',
    release_url: 'https://github.com/a8655099449/markLite/releases/tag/v0.7.1',
    notes: 'v0.7.1 notes',
    assets: [
      { name: 'MarkLite_0.7.1_aarch64_lite.dmg', download_url: 'https://releases.kkjss.top/marklite/MarkLite_0.7.1_aarch64_lite.dmg', size: 3200, sha256: 'e'.repeat(64) },
    ],
  });
  assert.equal(afterOldMacBackfill.version, '0.7.2');
  assert.equal(afterOldMacBackfill.platforms.windows.version, '0.7.2');
  assert.equal(afterOldMacBackfill.platforms.macos.version, '0.7.1');
});

test('mergeVersionsManifest 合并同版本文件且保护活跃平台安装包不被清理', () => {
  const existing = [
    { version: '0.7.1', tag_name: 'v0.7.1', files: ['MarkLite_0.7.1_x64-setup.exe'] },
    { version: '0.7.0', tag_name: 'v0.7.0', files: ['MarkLite_0.7.0_x64-setup.exe', 'MarkLite_0.7.0_aarch64_lite.dmg'] },
    { version: '0.6.9', tag_name: 'v0.6.9', files: ['MarkLite_0.6.9_x64-setup.exe'] },
  ];

  // 同版本追加 macOS 文件
  const merged = mergeVersionsManifest(existing, {
    version: '0.7.1',
    tag: 'v0.7.1',
    publishedAt: '2026-12-25T03:10:00Z',
    files: ['MarkLite_0.7.1_aarch64_lite.dmg'],
    maxKeep: 2,
    protectedFiles: ['MarkLite_0.7.0_aarch64_lite.dmg'],
  });
  assert.equal(merged.keptVersions.length, 2);
  assert.deepEqual(merged.keptVersions[0].files, [
    'MarkLite_0.7.1_aarch64_lite.dmg',
    'MarkLite_0.7.1_x64-setup.exe',
  ]);
  assert.deepEqual(merged.staleFiles, ['MarkLite_0.6.9_x64-setup.exe']);

  // 即使 0.7.0 掉出 maxKeep，但 0.7.0 DMG 仍在 protectedFiles 中，也不能删除它
  const prunedWithProtection = mergeVersionsManifest(existing, {
    version: '0.7.2',
    tag: 'v0.7.2',
    publishedAt: '2026-12-26T03:00:00Z',
    files: ['MarkLite_0.7.2_x64-setup.exe'],
    maxKeep: 2,
    protectedFiles: ['MarkLite_0.7.0_aarch64_lite.dmg'],
  });
  assert.ok(!prunedWithProtection.staleFiles.includes('MarkLite_0.7.0_aarch64_lite.dmg'));
  assert.ok(prunedWithProtection.staleFiles.includes('MarkLite_0.7.0_x64-setup.exe'));
});

test('mergeSha256SumsForDir 合并已有 SHA256SUMS.txt 与新平台产物校验值', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'marklite-sums-'));
  try {
    const prevPath = path.join(tmpDir, 'prev.txt');
    const outDir = path.join(tmpDir, 'out');
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(prevPath, `${'1'.repeat(64)}  MarkLite_0.7.1_x64-setup.exe\n`, 'utf8');
    fs.writeFileSync(path.join(outDir, 'MarkLite_0.7.1_aarch64_lite.dmg'), 'dmg-binary', 'utf8');

    const res = mergeSha256SumsForDir(outDir, prevPath);
    assert.equal(res.localCount, 1);
    assert.equal(res.totalEntries, 2);
    const written = fs.readFileSync(res.outPath, 'utf8');
    assert.match(written, /MarkLite_0\.7\.1_x64-setup\.exe/);
    assert.match(written, /MarkLite_0\.7\.1_aarch64_lite\.dmg/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

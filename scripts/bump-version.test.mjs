import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  bumpVersionBase10,
  findHighestVersionTag,
  resolveNextVersion,
  syncVersionToFiles,
} from './bump-version.mjs';

test('bumpVersionBase10 按逢 10 进 1 规则正确递增与进位', () => {
  assert.equal(bumpVersionBase10('0.1.0'), '0.1.1');
  assert.equal(bumpVersionBase10('0.3.2'), '0.3.3');
  assert.equal(bumpVersionBase10('0.1.9'), '0.2.0');
  assert.equal(bumpVersionBase10('v0.3.9'), '0.4.0');
  assert.equal(bumpVersionBase10('0.9.9'), '1.0.0');
  assert.equal(bumpVersionBase10('1.9.9'), '2.0.0');
  assert.equal(bumpVersionBase10('2.4.9'), '2.5.0');
  assert.throws(() => bumpVersionBase10('invalid'), /非法版本号格式/);
});

test('findHighestVersionTag 从乱序标签中选出最高语义化版本', () => {
  const tags = ['v0.1.9', 'v0.3.2', 'v0.2.9', 'v0.10.0', 'release-old', 'v1.0.0'];
  assert.equal(findHighestVersionTag(tags), 'v1.0.0');
  assert.equal(findHighestVersionTag(['v0.3.2', 'v0.3.9']), 'v0.3.9');
  assert.equal(findHighestVersionTag([]), null);
});

test('resolveNextVersion 支持自动标签逢 10 进 1、首次发版及手动覆盖', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tauri-kit-ver-'));
  try {
    fs.writeFileSync(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({ name: 'demo', version: '0.1.0' }, null, 2),
      'utf8'
    );

    const fromTags = resolveNextVersion({
      rootDir: tmpDir,
      fromGitTags: true,
      tagsOverride: ['v0.1.0', 'v0.3.9'],
    });
    assert.equal(fromTags.version, '0.4.0');
    assert.equal(fromTags.tag, 'v0.4.0');
    assert.equal(fromTags.previousTag, 'v0.3.9');

    const firstRelease = resolveNextVersion({
      rootDir: tmpDir,
      fromGitTags: true,
      tagsOverride: [],
    });
    assert.equal(firstRelease.version, '0.1.0');
    assert.equal(firstRelease.tag, 'v0.1.0');

    const manual = resolveNextVersion({
      rootDir: tmpDir,
      fromGitTags: true,
      override: 'v2.0.0',
      tagsOverride: ['v0.3.9'],
    });
    assert.equal(manual.version, '2.0.0');
    assert.equal(manual.tag, 'v2.0.0');
    assert.equal(manual.source, 'override');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('syncVersionToFiles 同步写入四处版本号且不误改 Cargo 依赖版本', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tauri-kit-sync-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'src-tauri'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'src', 'constants'), { recursive: true });

    fs.writeFileSync(
      path.join(tmpDir, 'package.json'),
      '{\n  "name": "demo",\n  "version": "0.3.9"\n}\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'src-tauri', 'tauri.conf.json'),
      '{\n  "productName": "Demo",\n  "version": "0.3.9"\n}\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'src-tauri', 'Cargo.toml'),
      '[package]\nname = "demo"\nversion = "0.3.9"\n\n[dependencies]\nserde = { version = "1" }\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'src', 'constants', 'version.ts'),
      "export const APP_VERSION = '0.3.9';\n",
      'utf8'
    );

    const updated = syncVersionToFiles(tmpDir, '0.4.0');
    assert.deepEqual(updated, [
      'package.json',
      'src-tauri/tauri.conf.json',
      'src-tauri/Cargo.toml',
      'src/constants/version.ts',
    ]);

    const cargo = fs.readFileSync(path.join(tmpDir, 'src-tauri', 'Cargo.toml'), 'utf8');
    assert.match(cargo, /version = "0\.4\.0"/);
    assert.match(cargo, /serde = \{ version = "1" \}/);
    assert.match(
      fs.readFileSync(path.join(tmpDir, 'src', 'constants', 'version.ts'), 'utf8'),
      /APP_VERSION = '0\.4\.0'/
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

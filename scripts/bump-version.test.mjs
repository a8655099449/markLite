import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  advanceWorkspaceAfterRelease,
  bumpVersionBase10,
  ensureReleaseDoc,
  extractEffectiveReleaseBody,
  finalizeReleaseDoc,
  findHighestVersionTag,
  prependChangelogEntry,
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

test('版本文档溯源闭环：预创建模板、保留 AI 实写记录、空模板兜底、发布后自动滚动下一版本', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tauri-kit-doc-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'src-tauri'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'src', 'constants'), { recursive: true });

    fs.writeFileSync(
      path.join(tmpDir, 'package.json'),
      '{\n  "name": "demo",\n  "version": "0.4.9"\n}\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'src-tauri', 'tauri.conf.json'),
      '{\n  "productName": "Demo",\n  "version": "0.4.9"\n}\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'src-tauri', 'Cargo.toml'),
      '[package]\nname = "demo"\nversion = "0.4.9"\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'src', 'constants', 'version.ts'),
      "export const APP_VERSION = '0.4.9';\n",
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'CHANGELOG.md'),
      '# 更新日志 (Changelog)\n\n## v0.4.8 (2026-12-18)\n\n### 新增与优化\n- 历史版本记录\n',
      'utf8'
    );

    // 1. 预创建 v0.4.9 模板，确认空模板识别为无有效内容并触发兜底
    const created = ensureReleaseDoc(tmpDir, 'v0.4.9');
    assert.equal(created.created, true);
    const rawTpl = fs.readFileSync(path.join(tmpDir, 'docs', 'releases', 'v0.4.9.md'), 'utf8');
    assert.equal(extractEffectiveReleaseBody(rawTpl), null);

    const fallbackFin = finalizeReleaseDoc(tmpDir, 'v0.4.9', {
      fallbackCommits: ['- fix: 紧急修复快捷键冲突 (abc1234)'],
      writeToDisk: false,
    });
    assert.equal(fallbackFin.source, 'git-log-fallback');
    assert.match(fallbackFin.content, /紧急修复快捷键冲突/);

    // 2. 模拟 AI 修改完代码后写入 v0.4.9 文档
    fs.writeFileSync(
      path.join(tmpDir, 'docs', 'releases', 'v0.4.9.md'),
      '### 本次更新内容\n\n- **新增快捷键面板**：支持自定义全局快捷键映射。\n- **修复粘贴图片卡顿**：优化异步落盘队列。\n',
      'utf8'
    );

    // 3. 发布 v0.4.9 后自动滚动 -> 归档 v0.4.9、写入 CHANGELOG、逢 10 进 1 推进到 v0.5.0 并预创建 v0.5.0.md
    const rolled = advanceWorkspaceAfterRelease(tmpDir, 'v0.4.9', {
      dateStr: '2026-12-19',
    });
    assert.equal(rolled.releasedTag, 'v0.4.9');
    assert.equal(rolled.archivedSource, 'existing-doc');
    assert.equal(rolled.changelogUpdated, true);
    assert.equal(rolled.nextVersion, '0.5.0');
    assert.equal(rolled.nextTag, 'v0.5.0');
    assert.equal(rolled.nextDocCreated, true);
    assert.equal(
      fs.existsSync(path.join(tmpDir, 'docs', 'releases', 'v0.5.0.md')),
      true
    );

    // 4. 确认工作区四处版本号已全部推进至 0.5.0，且中英文下一版模板均已预创建
    assert.equal(rolled.nextEnDocCreated, true);
    assert.equal(
      fs.existsSync(path.join(tmpDir, 'docs', 'releases', 'v0.5.0.en.md')),
      true
    );
    assert.match(
      fs.readFileSync(path.join(tmpDir, 'package.json'), 'utf8'),
      /"version": "0\.5\.0"/
    );
    assert.match(
      fs.readFileSync(path.join(tmpDir, 'src', 'constants', 'version.ts'), 'utf8'),
      /APP_VERSION = '0\.5\.0'/
    );

    // 5. 确认 CHANGELOG 幂等性（再次调用不重复插入）
    const changelogText = fs.readFileSync(path.join(tmpDir, 'CHANGELOG.md'), 'utf8');
    assert.match(changelogText, /## v0\.4\.9 \(2026-12-19\)/);
    assert.match(changelogText, /新增快捷键面板/);
    const secondTry = prependChangelogEntry(tmpDir, 'v0.4.9', 'dup', '2026-12-19');
    assert.equal(secondTry.updated, false);

    // 6. 验证中英文双份发布文档定稿与双语 Release 正文合成 + CHANGELOG.en.md 同步
    fs.writeFileSync(
      path.join(tmpDir, 'CHANGELOG.en.md'),
      '# Changelog\n\n## v0.4.9 (2026-12-19)\n\n### Added & Improved\n- Previous release\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'docs', 'releases', 'v0.5.0.md'),
      '### 本次更新内容\n\n- **内存统计精准化**：按活动专用工作集展示独占物理内存。\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'docs', 'releases', 'v0.5.0.en.md'),
      "### What's New\n\n- **Accurate Memory Telemetry**: Display Active Private Working Set RAM.\n",
      'utf8'
    );
    const finBilingual = finalizeReleaseDoc(tmpDir, 'v0.5.0', { writeToDisk: false });
    assert.equal(finBilingual.source, 'existing-doc');
    assert.equal(finBilingual.enSource, 'existing-doc');
    assert.match(finBilingual.bilingualContent, /### 本次更新内容/);
    assert.match(finBilingual.bilingualContent, /### What's New/);
    assert.match(finBilingual.bilingualContent, /Accurate Memory Telemetry/);

    const rolledBilingual = advanceWorkspaceAfterRelease(tmpDir, 'v0.5.0', {
      dateStr: '2026-12-22',
    });
    assert.equal(rolledBilingual.enChangelogUpdated, true);
    assert.equal(rolledBilingual.versionAdvanced, true);
    const enChangelogText = fs.readFileSync(path.join(tmpDir, 'CHANGELOG.en.md'), 'utf8');
    assert.match(enChangelogText, /## v0\.5\.0 \(2026-12-22\)/);
    assert.match(enChangelogText, /Accurate Memory Telemetry/);

    // 7. 补发旧版本（例如工作区已是 0.5.1 时回填 v0.4.9）绝不倒退工作区版本号
    const backfillOld = advanceWorkspaceAfterRelease(tmpDir, 'v0.4.9', {
      dateStr: '2026-12-25',
    });
    assert.equal(backfillOld.versionAdvanced, false);
    assert.deepEqual(backfillOld.updatedVersionFiles, []);
    assert.equal(backfillOld.nextVersion, '0.5.1');
    assert.match(
      fs.readFileSync(path.join(tmpDir, 'package.json'), 'utf8'),
      /"version": "0\.5\.1"/
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

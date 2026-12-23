import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CREATABLE_FILE_TYPES,
  buildInitialContentForFileType,
  detectExplicitCreatableType,
  previewWorkspaceCreationTarget,
  replaceTypedExtensionForType,
  resolveDefaultCreatableTypeForFolder,
  resolveNewWorkspaceFileTarget,
} from './newFileTemplates';
import { parseDiaryJson } from './diaryCodec';
import { parseTodoJson } from './todoCodec';

test('resolveNewWorkspaceFileTarget appends selected extension when omitted and respects explicit extensions', () => {
  const todoTarget = resolveNewWorkspaceFileTarget('本周排期', 'todo');
  assert.equal(todoTarget.fileName, '本周排期.todo');
  assert.equal(todoTarget.stem, '本周排期');
  assert.equal(todoTarget.docKind, 'todo');
  assert.equal(todoTarget.typeId, 'todo');

  const diaryTarget = resolveNewWorkspaceFileTarget('2026手记', 'diary');
  assert.equal(diaryTarget.fileName, '2026手记.diary');
  assert.equal(diaryTarget.stem, '2026手记');
  assert.equal(diaryTarget.docKind, 'diary');
  assert.equal(diaryTarget.typeId, 'diary');

  const jsonTarget = resolveNewWorkspaceFileTarget('settings', 'json');
  assert.equal(jsonTarget.fileName, 'settings.json');
  assert.equal(jsonTarget.docKind, 'markdown');

  // Explicit typed extension overrides selected chip without double-suffixing
  const explicitOverride = resolveNewWorkspaceFileTarget('release.yaml', 'md');
  assert.equal(explicitOverride.fileName, 'release.yaml');
  assert.equal(explicitOverride.stem, 'release');
  assert.equal(explicitOverride.typeId, 'yaml');

  const docxTarget = resolveNewWorkspaceFileTarget('方案书', 'docx');
  assert.equal(docxTarget.fileName, '方案书.docx');
  assert.equal(docxTarget.docKind, 'docx');

  const xlsxTarget = resolveNewWorkspaceFileTarget('预算表', 'xlsx');
  assert.equal(xlsxTarget.fileName, '预算表.xlsx');
  assert.equal(xlsxTarget.docKind, 'sheet');
});

test('detectExplicitCreatableType & replaceTypedExtensionForType sync format chips and typed extensions bi-directionally', () => {
  assert.equal(detectExplicitCreatableType('接口设计'), null);
  assert.deepEqual(detectExplicitCreatableType('接口设计.DOCX'), {
    typeId: 'docx',
    ext: '.docx',
  });
  assert.deepEqual(detectExplicitCreatableType('sub/tasks.todo'), {
    typeId: 'todo',
    ext: '.todo',
  });
  assert.deepEqual(detectExplicitCreatableType('life/may.diary'), {
    typeId: 'diary',
    ext: '.diary',
  });

  // Bare stem stays bare when switching format pill
  assert.equal(replaceTypedExtensionForType('周报', 'docx'), '周报');
  // Explicit typed extension swaps cleanly to the newly clicked format pill
  assert.equal(replaceTypedExtensionForType('周报.md', 'docx'), '周报.docx');
  assert.equal(
    replaceTypedExtensionForType('docs/config.json', 'yaml'),
    'docs/config.yaml'
  );
});

test('previewWorkspaceCreationTarget supports auto-deduped default stems, nested subpaths, trailing-slash folders, and duplicate detection', () => {
  const siblings = ['新文稿.md', '新文稿 2.md', '1.docx', 'archive'];

  // Empty input auto-increments default stem so 1-click creation never collides
  const blankMd = previewWorkspaceCreationTarget({
    rawInput: '',
    mode: 'file',
    selectedType: 'md',
    existingSiblingNames: siblings,
  });
  assert.equal(blankMd.finalLeafName, '新文稿 3.md');
  assert.equal(blankMd.isDuplicate, false);

  // Typing an existing filename marks isDuplicate = true
  const dupDocx = previewWorkspaceCreationTarget({
    rawInput: '1',
    mode: 'file',
    selectedType: 'docx',
    existingSiblingNames: siblings,
  });
  assert.equal(dupDocx.finalLeafName, '1.docx');
  assert.equal(dupDocx.isDuplicate, true);

  // Nested path `v2/架构方案` resolves subDir + leaf file
  const nested = previewWorkspaceCreationTarget({
    rawInput: 'v2/架构方案',
    mode: 'file',
    selectedType: 'md',
    existingSiblingNames: siblings,
  });
  assert.equal(nested.subDir, 'v2');
  assert.equal(nested.finalLeafName, '架构方案.md');
  assert.equal(nested.displayPath, 'v2/架构方案.md');

  // Trailing slash `assets/` switches file mode seamlessly into folder mode
  const slashFolder = previewWorkspaceCreationTarget({
    rawInput: 'assets/',
    mode: 'file',
    selectedType: 'md',
    existingSiblingNames: siblings,
  });
  assert.equal(slashFolder.effectiveMode, 'dir');
  assert.equal(slashFolder.finalLeafName, 'assets');
  assert.equal(slashFolder.displayPath, 'assets/');
});

test('resolveDefaultCreatableTypeForFolder respects explicit per-project default format and allowed file types', () => {
  assert.equal(resolveDefaultCreatableTypeForFolder(undefined), 'md');
  assert.equal(resolveDefaultCreatableTypeForFolder(['markdown', 'docx']), 'md');
  assert.equal(resolveDefaultCreatableTypeForFolder(['md', 'docx']), 'md');
  assert.equal(resolveDefaultCreatableTypeForFolder(['docx']), 'docx');
  assert.equal(resolveDefaultCreatableTypeForFolder(['todo']), 'todo');
  assert.equal(resolveDefaultCreatableTypeForFolder(['diary']), 'diary');
  assert.equal(resolveDefaultCreatableTypeForFolder(['sheet']), 'xlsx');
  assert.equal(resolveDefaultCreatableTypeForFolder(['config']), 'json');

  // Explicit default format always takes precedence over allowedFileTypes fallback
  assert.equal(resolveDefaultCreatableTypeForFolder(undefined, 'todo'), 'todo');
  assert.equal(resolveDefaultCreatableTypeForFolder(['markdown', 'todo'], 'todo'), 'todo');
  assert.equal(resolveDefaultCreatableTypeForFolder(['markdown', 'diary'], 'diary'), 'diary');
  assert.equal(resolveDefaultCreatableTypeForFolder(['markdown'], 'yaml'), 'yaml');
});

test('buildInitialContentForFileType generates valid starter content for every creatable type', () => {
  for (const item of CREATABLE_FILE_TYPES) {
    const content = buildInitialContentForFileType(item.id, '示例文档');
    if (item.id === 'todo') {
      const parsed = parseTodoJson(content);
      assert.equal(parsed.parseError, null);
      assert.equal(parsed.board.version, 2);
      assert.equal(parsed.board.title, '示例文档');
      assert.equal(parsed.board.items.length, 1);
      assert.equal(parsed.board.items[0].kind, 'task');
      assert.equal(parsed.board.items[0].text, '');
    } else if (item.id === 'diary') {
      const parsed = parseDiaryJson(content);
      assert.equal(parsed.parseError, null);
      assert.equal(parsed.diary.format, 'marklite-diary');
      assert.equal(parsed.diary.title, '示例文档');
      assert.equal(parsed.diary.entries.length, 1);
    } else if (item.id === 'json') {
      const parsed = JSON.parse(content);
      assert.equal(parsed.name, '示例文档');
    } else if (item.id === 'md') {
      assert.ok(content.startsWith('# 示例文档'));
    } else if (item.id === 'txt') {
      assert.equal(content, '');
    } else {
      assert.ok(content.length > 0);
    }
  }
});

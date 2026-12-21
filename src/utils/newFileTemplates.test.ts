import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CREATABLE_FILE_TYPES,
  buildInitialContentForFileType,
  resolveNewWorkspaceFileTarget,
} from './newFileTemplates';
import { parseTodoJson } from './todoCodec';

test('resolveNewWorkspaceFileTarget appends selected extension when omitted and respects explicit extensions', () => {
  const todoTarget = resolveNewWorkspaceFileTarget('本周排期', 'todo');
  assert.equal(todoTarget.fileName, '本周排期.todo');
  assert.equal(todoTarget.stem, '本周排期');
  assert.equal(todoTarget.docKind, 'todo');
  assert.equal(todoTarget.typeId, 'todo');

  const jsonTarget = resolveNewWorkspaceFileTarget('settings', 'json');
  assert.equal(jsonTarget.fileName, 'settings.json');
  assert.equal(jsonTarget.docKind, 'markdown');

  // Explicit typed extension overrides dropdown selection without double-suffixing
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

test('buildInitialContentForFileType generates valid starter content for every creatable type', () => {
  for (const item of CREATABLE_FILE_TYPES) {
    const content = buildInitialContentForFileType(item.id, '示例文档');
    if (item.id === 'todo') {
      const parsed = parseTodoJson(content);
      assert.equal(parsed.parseError, null);
      assert.equal(parsed.board.title, '示例文档');
      assert.ok(parsed.board.cards.length > 0);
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

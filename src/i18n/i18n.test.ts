import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getCurrentLanguage,
  isEnglishLanguage,
  normalizeAppLanguage,
  setCurrentLanguage,
  trText,
} from './index';
import {
  CREATABLE_FILE_TYPES,
  localizeCreatableFileType,
  previewWorkspaceCreationTarget,
} from '../utils/newFileTemplates';
import {
  PROJECT_FILE_TYPES,
  PROJECT_TYPE_PRESETS,
  SIDEBAR_FILTER_CATEGORIES,
} from '../utils/projectFilter';
import { formatMarkdownDocument } from '../utils/markdownFormat';
import { resolveEditorContextMenuStates } from '../utils/editorContextMenuHelpers';

test('normalizeAppLanguage maps English variants to en-US and defaults to zh-CN', () => {
  assert.equal(normalizeAppLanguage('en'), 'en-US');
  assert.equal(normalizeAppLanguage('en-US'), 'en-US');
  assert.equal(normalizeAppLanguage('en-GB'), 'en-US');
  assert.equal(normalizeAppLanguage('zh-CN'), 'zh-CN');
  assert.equal(normalizeAppLanguage(undefined), 'zh-CN');
});

test('setCurrentLanguage switches trText, newFileTemplates, markdownFormat, and context menu helpers', () => {
  try {
    setCurrentLanguage('zh-CN');
    assert.equal(getCurrentLanguage(), 'zh-CN');
    assert.equal(isEnglishLanguage(), false);
    assert.equal(trText('格式整理', 'Format Document'), '格式整理');

    const zhPreview = previewWorkspaceCreationTarget({
      rawInput: '',
      mode: 'file',
      selectedType: 'md',
    });
    assert.equal(zhPreview.defaultPlaceholderStem, '新文稿');
    assert.equal(zhPreview.extBadge, '.md');

    setCurrentLanguage('en-US');
    assert.equal(getCurrentLanguage(), 'en-US');
    assert.equal(isEnglishLanguage(), true);
    assert.equal(trText('格式整理', 'Format Document'), 'Format Document');

    const enPreview = previewWorkspaceCreationTarget({
      rawInput: '',
      mode: 'file',
      selectedType: 'md',
    });
    assert.equal(enPreview.defaultPlaceholderStem, 'New Note');
    assert.equal(enPreview.extBadge, '.md');

    const enFolderPreview = previewWorkspaceCreationTarget({
      rawInput: '',
      mode: 'dir',
      selectedType: 'md',
    });
    assert.equal(enFolderPreview.defaultPlaceholderStem, 'New Folder');

    const localizedMd = localizeCreatableFileType(CREATABLE_FILE_TYPES[0], 'en-US');
    assert.equal(localizedMd.label, 'Markdown Note');

    const enFmt = formatMarkdownDocument('# Title\n');
    assert.equal(enFmt.summary, 'Document is already well-formatted');

    const enMenu = resolveEditorContextMenuStates({
      readOnly: true,
      editable: false,
      hasSelection: false,
      canFormatMarkdown: true,
    });
    assert.match(enMenu.formatDisabledReason || '', /read-only/i);
  } finally {
    setCurrentLanguage('zh-CN');
  }
});

test('project filter types and presets provide complete English labels', () => {
  for (const ft of PROJECT_FILE_TYPES) {
    assert.ok(ft.labelEn.length > 0);
  }
  for (const preset of PROJECT_TYPE_PRESETS) {
    assert.ok(preset.labelEn.length > 0);
  }
  for (const cat of SIDEBAR_FILTER_CATEGORIES) {
    assert.ok(cat.labelEn.length > 0);
    assert.ok(cat.shortLabelEn.length > 0);
  }
});

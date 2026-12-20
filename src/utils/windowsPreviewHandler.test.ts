import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_WINDOWS_PREVIEW_STATUS,
  WINDOWS_PREVIEW_GROUPS,
  WINDOWS_PREVIEW_HANDLER_CLSID,
  countEnabledWindowsPreviewGroups,
  getWindowsPreviewGroupTitle,
  isAnyWindowsPreviewGroupEnabled,
  normalizeWindowsPreviewStatus,
} from './windowsPreviewHandler';

test('WINDOWS_PREVIEW_HANDLER_CLSID uses canonical braced GUID format', () => {
  assert.match(
    WINDOWS_PREVIEW_HANDLER_CLSID,
    /^\{[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}\}$/
  );
  assert.equal(
    WINDOWS_PREVIEW_HANDLER_CLSID,
    '{8F4B9A2C-6E31-4D7A-9C52-7B1E4F8A2D60}'
  );
});

test('WINDOWS_PREVIEW_GROUPS exposes 3 unique groups with non-overlapping extensions', () => {
  assert.equal(WINDOWS_PREVIEW_GROUPS.length, 3);
  const ids = new Set(WINDOWS_PREVIEW_GROUPS.map((g) => g.id));
  assert.deepEqual(ids, new Set(['markdown', 'images', 'structured']));

  const seenExts = new Set<string>();
  for (const group of WINDOWS_PREVIEW_GROUPS) {
    assert.ok(group.title.length > 0);
    assert.ok(group.description.length > 0);
    assert.ok(group.extensions.length >= 2);
    for (const ext of group.extensions) {
      assert.match(ext, /^\.[a-z0-9]+$/);
      assert.equal(seenExts.has(ext), false, `duplicate extension ${ext}`);
      seenExts.add(ext);
    }
  }

  for (const expected of ['.md', '.png', '.jpg', '.gif', '.json', '.yaml', '.log']) {
    assert.ok(seenExts.has(expected), `missing expected extension ${expected}`);
  }
});

test('normalizeWindowsPreviewStatus handles nullish and partial payloads safely', () => {
  const fromNull = normalizeWindowsPreviewStatus(null);
  assert.deepEqual(fromNull, DEFAULT_WINDOWS_PREVIEW_STATUS);
  assert.notEqual(fromNull, DEFAULT_WINDOWS_PREVIEW_STATUS);
  assert.notEqual(fromNull.enabledGroups, DEFAULT_WINDOWS_PREVIEW_STATUS.enabledGroups);

  const normalized = normalizeWindowsPreviewStatus({
    supported: true,
    dllInstalled: true,
    dllPath: '   ',
    enabledGroups: {
      markdown: true,
      images: false,
      structured: true,
    },
  });
  assert.equal(normalized.supported, true);
  assert.equal(normalized.dllInstalled, true);
  assert.equal(normalized.dllPath, null);
  assert.deepEqual(normalized.enabledGroups, {
    markdown: true,
    images: false,
    structured: true,
  });

  const withPath = normalizeWindowsPreviewStatus({
    supported: true,
    dllInstalled: true,
    dllPath: 'C:\\Program Files\\MarkLite\\marklite_preview.dll',
  });
  assert.equal(withPath.dllPath, 'C:\\Program Files\\MarkLite\\marklite_preview.dll');
  assert.deepEqual(withPath.enabledGroups, {
    markdown: false,
    images: false,
    structured: false,
  });
});

test('countEnabledWindowsPreviewGroups and isAnyWindowsPreviewGroupEnabled compute counts accurately', () => {
  assert.equal(countEnabledWindowsPreviewGroups(null), 0);
  assert.equal(isAnyWindowsPreviewGroupEnabled(undefined), false);

  const none = normalizeWindowsPreviewStatus({
    supported: true,
    dllInstalled: true,
    enabledGroups: { markdown: false, images: false, structured: false },
  });
  assert.equal(countEnabledWindowsPreviewGroups(none), 0);
  assert.equal(isAnyWindowsPreviewGroupEnabled(none), false);

  const two = normalizeWindowsPreviewStatus({
    supported: true,
    dllInstalled: true,
    enabledGroups: { markdown: true, images: true, structured: false },
  });
  assert.equal(countEnabledWindowsPreviewGroups(two), 2);
  assert.equal(isAnyWindowsPreviewGroupEnabled(two), true);

  const all = normalizeWindowsPreviewStatus({
    supported: true,
    dllInstalled: true,
    enabledGroups: { markdown: true, images: true, structured: true },
  });
  assert.equal(countEnabledWindowsPreviewGroups(all), 3);
  assert.equal(isAnyWindowsPreviewGroupEnabled(all), true);
});

test('getWindowsPreviewGroupTitle resolves display titles', () => {
  assert.equal(getWindowsPreviewGroupTitle('markdown'), 'Markdown 文档预览');
  assert.equal(getWindowsPreviewGroupTitle('images'), '图片文件预览');
  assert.equal(getWindowsPreviewGroupTitle('structured'), '配置与日志预览');
});

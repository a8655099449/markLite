import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createSafeStorage,
  isCrossOriginSubframe,
  isEmbeddedIframe,
  isWebCompatibilityMode,
  shouldFallbackFromBrowserPickerError,
} from './safeStorage';

test('createSafeStorage falls back cleanly when localStorage getter throws SecurityError', () => {
  const storage = createSafeStorage(() => {
    const err = new Error('Access is denied for this document');
    err.name = 'SecurityError';
    throw err;
  });

  assert.equal(storage.isUsingMemoryFallback(), true);
  assert.equal(storage.getItem('theme'), null);

  storage.setItem('theme', 'obsidian');
  assert.equal(storage.getItem('theme'), 'obsidian');

  storage.removeItem('theme');
  assert.equal(storage.getItem('theme'), null);
});

test('createSafeStorage falls back to memory when setItem throws QuotaExceededError', () => {
  const backing = new Map<string, string>();
  const storage = createSafeStorage(() => ({
    getItem: (k) => backing.get(k) ?? null,
    setItem: () => {
      const err = new Error('Quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    },
    removeItem: (k) => {
      backing.delete(k);
    },
  }));

  storage.setItem('draft_key', '# Hello AI Studio');
  assert.equal(storage.getItem('draft_key'), '# Hello AI Studio');
  assert.equal(storage.isUsingMemoryFallback(), true);
});

test('isEmbeddedIframe and isCrossOriginSubframe detect cross-origin AI Studio iframe', () => {
  const fakeCrossOriginWin = {
    self: {},
    get top(): Window {
      const err = new Error('Blocked a frame with origin from accessing a cross-origin frame.');
      err.name = 'SecurityError';
      throw err;
    },
    location: { origin: 'https://ais-dev.run.app', search: '' },
  } as unknown as Window;

  assert.equal(isEmbeddedIframe(fakeCrossOriginWin), true);
  assert.equal(isCrossOriginSubframe(fakeCrossOriginWin), true);
  assert.equal(isWebCompatibilityMode(fakeCrossOriginWin), true);
});

test('isWebCompatibilityMode respects ?compat=1 and ignores Tauri native window', () => {
  const topWinWithCompatFlag = {} as Record<string, unknown>;
  topWinWithCompatFlag.self = topWinWithCompatFlag;
  topWinWithCompatFlag.top = topWinWithCompatFlag;
  topWinWithCompatFlag.location = { origin: 'http://localhost:3000', search: '?compat=1' };

  assert.equal(isEmbeddedIframe(topWinWithCompatFlag as unknown as Window), false);
  assert.equal(isWebCompatibilityMode(topWinWithCompatFlag as unknown as Window), true);

  const tauriWin = {
    ...topWinWithCompatFlag,
    __TAURI_INTERNALS__: {},
  } as unknown as Window;
  assert.equal(isWebCompatibilityMode(tauriWin), false);
});

test('shouldFallbackFromBrowserPickerError distinguishes AbortError from SecurityError', () => {
  const abortErr = Object.assign(new Error('The user aborted a request.'), {
    name: 'AbortError',
  });
  assert.equal(shouldFallbackFromBrowserPickerError(abortErr), false);

  const iframePickerErr = Object.assign(
    new Error(
      "Failed to execute 'showOpenFilePicker' on 'Window': Cross origin sub frames aren't allowed to show a file picker."
    ),
    { name: 'SecurityError' }
  );
  assert.equal(shouldFallbackFromBrowserPickerError(iframePickerErr), true);

  const permErr = Object.assign(new Error('Permission denied'), {
    name: 'NotAllowedError',
  });
  assert.equal(shouldFallbackFromBrowserPickerError(permErr), true);
});

test('buildVirtualWorkspaceFromFileList constructs nested workspace tree and filters ignored dirs', async () => {
  const {
    buildVirtualWorkspaceFromFileList,
    createWorkspaceMarkdownFile,
    createWorkspaceSubfolder,
    isVirtualWorkspaceRoot,
  } = await import('./localFileBridge');

  const makeMockFile = (name: string, relPath: string, body: string): File => {
    const f = new File([body], name, { type: 'text/markdown' });
    Object.defineProperty(f, 'webkitRelativePath', {
      value: relPath,
      configurable: true,
    });
    return f;
  };

  const files = [
    makeMockFile('README.md', 'my-notes/README.md', '# Hello'),
    makeMockFile('guide.md', 'my-notes/docs/guide.md', '## Guide'),
    makeMockFile('ignored.md', 'my-notes/node_modules/pkg/ignored.md', 'skip'),
    makeMockFile('diagram.png', 'my-notes/docs/assets/diagram.png', 'png'),
  ];

  const built = buildVirtualWorkspaceFromFileList(files);
  assert.ok(built);
  assert.equal(built.folderName, 'my-notes');
  assert.equal(isVirtualWorkspaceRoot(built.rootDirHandle), true);
  assert.equal(built.entries.length, 2);
  assert.equal(built.entries[0].isDir, true);
  assert.equal(built.entries[0].name, 'docs');
  assert.equal(built.entries[1].isDir, false);
  assert.equal(built.entries[1].name, 'README.md');

  const created = await createWorkspaceMarkdownFile({
    rootDirHandle: built.rootDirHandle,
    targetDir: 'docs',
    fileName: 'todo',
  });
  assert.equal(created.opened.name, 'todo');
  assert.equal(created.opened.path, 'docs/todo.md');

  const withSub = await createWorkspaceSubfolder(
    { dirHandle: built.rootDirHandle },
    'docs',
    'archive'
  );
  const docsEntry = withSub.entries.find((e) => e.isDir && e.name === 'docs');
  assert.ok(docsEntry?.children?.some((c) => c.isDir && c.name === 'archive'));
});


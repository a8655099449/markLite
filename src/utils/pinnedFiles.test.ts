import assert from 'node:assert/strict';
import test from 'node:test';
import type { MarkdownDocument, PinnedFileEntry } from '../types/editor';
import {
  isFilePathPinned,
  mergeInitialPinnedFiles,
  mergeSidebarPinnedItems,
  parsePinnedFiles,
  removePinnedFile,
  renamePinnedFile,
  upsertPinnedFile,
} from './pinnedFiles';

test('pinned file persists in sidebar even after its tab is closed', () => {
  const openDoc: MarkdownDocument = {
    id: 'doc-1',
    title: '本地项目启动台',
    docKind: 'launch',
    content: '{}',
    filePath: 'C:\\Users\\86550\\Desktop\\待办任务\\本地项目启动台.launch',
    isPinned: true,
    updatedAt: 1000,
  };

  let pinnedFiles = upsertPinnedFile([], {
    filePath: openDoc.filePath!,
    title: openDoc.title,
    docKind: openDoc.docKind,
    pinnedAt: 1000,
  });

  // Tab is open: appears once as an open pinned item
  const whileOpen = mergeSidebarPinnedItems([openDoc], pinnedFiles);
  assert.equal(whileOpen.length, 1);
  assert.equal(whileOpen[0].kind, 'open');

  // Tab is closed (removed from documents): still appears as a closed-file pinned item
  const afterClose = mergeSidebarPinnedItems([], pinnedFiles);
  assert.equal(afterClose.length, 1);
  assert.equal(afterClose[0].kind, 'closed-file');
  if (afterClose[0].kind === 'closed-file') {
    assert.equal(afterClose[0].entry.filePath, openDoc.filePath);
  }

  // Case-insensitive & slash-normalized path matching when reopening
  assert.equal(
    isFilePathPinned(pinnedFiles, 'c:/users/86550/desktop/待办任务/本地项目启动台.launch'),
    true
  );

  // Explicit unpin removes it
  pinnedFiles = removePinnedFile(pinnedFiles, openDoc.filePath!);
  assert.equal(mergeSidebarPinnedItems([], pinnedFiles).length, 0);
});

test('mergeInitialPinnedFiles migrates already-pinned open docs and rename/parse work', () => {
  const docs: MarkdownDocument[] = [
    {
      id: 'doc-1',
      title: 'Note A',
      content: '# A',
      filePath: 'D:\\docs\\a.md',
      isPinned: true,
      updatedAt: 2000,
    },
    {
      id: 'doc-2',
      title: 'Draft B',
      content: '# B',
      isPinned: true,
      updatedAt: 2001,
    },
  ];

  const migrated = mergeInitialPinnedFiles([], docs);
  assert.equal(migrated.length, 1);
  assert.equal(migrated[0].filePath, 'D:\\docs\\a.md');

  const renamed = renamePinnedFile(migrated, 'd:/docs/a.md', 'D:\\docs\\a-new.md', 'Note A New');
  assert.equal(renamed[0].filePath, 'D:\\docs\\a-new.md');
  assert.equal(renamed[0].title, 'Note A New');

  const serialized = JSON.stringify(renamed);
  const parsed: PinnedFileEntry[] = parsePinnedFiles(serialized);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].title, 'Note A New');

  // Unsaved pinned draft still shows alongside persisted pinned file
  const sidebarItems = mergeSidebarPinnedItems(docs, parsed);
  assert.equal(sidebarItems.length, 3);
});

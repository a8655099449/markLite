import test from 'node:test';
import assert from 'node:assert/strict';
import type { WorkspaceTreeEntry } from './localFileBridge';
import {
  WORKSPACE_OPEN_MIME,
  collectSiblingNamesInTree,
  extractSidebarDragPayload,
  findWorkspaceEntryInFolders,
  getSidebarDragDisplayLabel,
  getSidebarDragFileNameHint,
  hasExceededPointerDragThreshold,
  hasSidebarOpenDrag,
  isSameParentDirectory,
  parseSidebarDragPayload,
  resolvePointerDropTargetFromDescriptors,
  resolveSmartNewFileTarget,
  resolveViewportDropZone,
  serializeSidebarDragPayload,
  setActiveSidebarDragPayload,
  shouldRecoverSwallowedDragClick,
  type WorkspaceFolderTargetSource,
} from './workspaceDragDrop';

const SAMPLE_TREE: WorkspaceTreeEntry[] = [
  {
    name: '111.md',
    relativePath: '111.md',
    fullPath: 'D:/projects/问题记录/111.md',
    isDir: false,
  },
  {
    name: '新文稿.md',
    relativePath: '新文稿.md',
    fullPath: 'D:/projects/问题记录/新文稿.md',
    isDir: false,
  },
  {
    name: '巡检记录',
    relativePath: '巡检记录',
    fullPath: 'D:/projects/问题记录/巡检记录',
    isDir: true,
    children: [
      {
        name: '巡检任务记录修复.md',
        relativePath: '巡检记录/巡检任务记录修复.md',
        fullPath: 'D:/projects/问题记录/巡检记录/巡检任务记录修复.md',
        isDir: false,
      },
      {
        name: '年度盘点.md',
        relativePath: '巡检记录/年度盘点.md',
        fullPath: 'D:/projects/问题记录/巡检记录/年度盘点.md',
        isDir: false,
      },
    ],
  },
];

const SAMPLE_FOLDERS: WorkspaceFolderTargetSource[] = [
  {
    id: 'f-1',
    folderName: '问题记录',
    rootPath: 'D:\\projects\\问题记录',
    entries: SAMPLE_TREE,
  },
  {
    id: 'f-2',
    folderName: 'Word与项目文档',
    entries: [
      {
        name: '1.docx',
        relativePath: '1.docx',
        isDir: false,
      },
    ],
    allowedFileTypes: ['docx'],
  },
];

test('serialize and parse sidebar drag payloads across workspace, open-doc, and recent-file', () => {
  const wsRaw = serializeSidebarDragPayload({
    kind: 'workspace-entry',
    folderId: 'f-1',
    relativePath: '巡检记录/年度盘点.md',
    fullPath: 'D:/projects/问题记录/巡检记录/年度盘点.md',
    name: '年度盘点.md',
  });
  const wsParsed = parseSidebarDragPayload(wsRaw);
  assert.deepEqual(wsParsed, {
    kind: 'workspace-entry',
    folderId: 'f-1',
    relativePath: '巡检记录/年度盘点.md',
    fullPath: 'D:/projects/问题记录/巡检记录/年度盘点.md',
    name: '年度盘点.md',
  });

  const docParsed = parseSidebarDragPayload(
    serializeSidebarDragPayload({
      kind: 'open-doc',
      docId: 'doc-42',
      title: '极简写作',
    })
  );
  assert.deepEqual(docParsed, {
    kind: 'open-doc',
    docId: 'doc-42',
    title: '极简写作',
  });

  assert.equal(parseSidebarDragPayload('invalid-json'), null);
  assert.equal(parseSidebarDragPayload('{"kind":"unknown"}'), null);
});

test('hasSidebarOpenDrag and extractSidebarDragPayload support both DataTransfer MIME and active drag fallback', () => {
  setActiveSidebarDragPayload(null);
  assert.equal(hasSidebarOpenDrag({ types: ['text/plain'] }), false);
  assert.equal(hasSidebarOpenDrag({ types: [WORKSPACE_OPEN_MIME] }), true);

  const fallbackPayload = {
    kind: 'workspace-entry' as const,
    folderId: 'f-2',
    relativePath: '1.docx',
    name: '1.docx',
  };
  setActiveSidebarDragPayload(fallbackPayload);
  assert.equal(hasSidebarOpenDrag({ types: [] }), true);
  assert.deepEqual(
    extractSidebarDragPayload({ getData: () => '' }),
    fallbackPayload
  );
  setActiveSidebarDragPayload(null);
});

test('resolveViewportDropZone splits single-pane viewport into primary and right secondary zones', () => {
  const rect = { left: 240, width: 1000 };
  // Center / left 72% -> primary view
  assert.equal(resolveViewportDropZone(rect, 240 + 350, false), 'primary');
  assert.equal(resolveViewportDropZone(rect, 240 + 719, false), 'primary');
  // Rightmost 28% -> secondary comparison split view
  assert.equal(resolveViewportDropZone(rect, 240 + 720, false), 'secondary');
  assert.equal(resolveViewportDropZone(rect, 240 + 960, false), 'secondary');
  // When SecondarySplitPane is already mounted, <main> always resolves to primary
  assert.equal(resolveViewportDropZone(rect, 240 + 960, true), 'primary');
});

test('findWorkspaceEntryInFolders locates nested entry with live handle reference', () => {
  const hit = findWorkspaceEntryInFolders(SAMPLE_FOLDERS, {
    kind: 'workspace-entry',
    folderId: 'f-1',
    relativePath: '巡检记录\\年度盘点.md',
    name: '年度盘点.md',
  });
  assert.ok(hit);
  assert.equal(hit.name, '年度盘点.md');
  assert.equal(hit.fullPath, 'D:/projects/问题记录/巡检记录/年度盘点.md');
});

test('collectSiblingNamesInTree lists root or nested directory sibling names', () => {
  assert.deepEqual(collectSiblingNamesInTree(SAMPLE_TREE), [
    '111.md',
    '新文稿.md',
    '巡检记录',
  ]);
  assert.deepEqual(collectSiblingNamesInTree(SAMPLE_TREE, '巡检记录'), [
    '巡检任务记录修复.md',
    '年度盘点.md',
  ]);
});

test('resolveSmartNewFileTarget targets active file parent folder/subfolder when inside workspace', () => {
  const nestedTarget = resolveSmartNewFileTarget({
    activeDocFilePath: 'D:\\projects\\问题记录\\巡检记录\\巡检任务记录修复.md',
    workspaceFolders: SAMPLE_FOLDERS,
  });
  assert.equal(nestedTarget.kind, 'workspace-folder');
  if (nestedTarget.kind === 'workspace-folder') {
    assert.equal(nestedTarget.folderId, 'f-1');
    assert.equal(nestedTarget.relativeSubDir, '巡检记录');
    assert.equal(nestedTarget.targetDir, 'D:\\projects\\问题记录\\巡检记录');
    assert.equal(nestedTarget.locationLabel, '问题记录/巡检记录');
    assert.deepEqual(nestedTarget.siblingNames, [
      '巡检任务记录修复.md',
      '年度盘点.md',
    ]);
  }

  // Virtual workspace relative filePath match
  const virtualTarget = resolveSmartNewFileTarget({
    activeDocFilePath: '1.docx',
    workspaceFolders: SAMPLE_FOLDERS,
  });
  assert.equal(virtualTarget.kind, 'workspace-folder');
  if (virtualTarget.kind === 'workspace-folder') {
    assert.equal(virtualTarget.folderId, 'f-2');
    assert.equal(virtualTarget.relativeSubDir, undefined);
    assert.deepEqual(virtualTarget.allowedFileTypes, ['docx']);
  }
});

test('resolveSmartNewFileTarget falls back to first mounted folder, defaultDocDir, or draft', () => {
  // Active doc is an unbound welcome tab, but user has mounted project folder `问题记录`
  const firstMounted = resolveSmartNewFileTarget({
    activeDocFilePath: undefined,
    workspaceFolders: SAMPLE_FOLDERS,
  });
  assert.equal(firstMounted.kind, 'workspace-folder');
  if (firstMounted.kind === 'workspace-folder') {
    assert.equal(firstMounted.folderId, 'f-1');
    assert.equal(firstMounted.locationLabel, '问题记录');
  }

  // No workspace folders mounted, native defaultDocDir configured
  const defaultDirTarget = resolveSmartNewFileTarget({
    workspaceFolders: [],
    defaultDocDir: 'C:\\Users\\Demo\\Documents\\Notes',
    canWriteDefaultDocDir: true,
  });
  assert.deepEqual(defaultDirTarget, {
    kind: 'default-doc-dir',
    dirPath: 'C:\\Users\\Demo\\Documents\\Notes',
    locationLabel: 'Notes',
  });

  // Pure web scratchpad with no project folder
  const draftTarget = resolveSmartNewFileTarget({
    workspaceFolders: [],
  });
  assert.deepEqual(draftTarget, { kind: 'draft' });
});

test('shouldRecoverSwallowedDragClick recovers micro-jitter clicks swallowed by HTML5 draggable without firing on real drags or drops', () => {
  // 4px pointer jitter during a normal 110ms click with no drop -> recover click!
  assert.equal(
    shouldRecoverSwallowedDragClick({
      dropped: false,
      maxDisplacementPx: 4.2,
      elapsedMs: 110,
    }),
    true
  );

  // Real drag beyond 10px threshold -> do NOT treat as click
  assert.equal(
    shouldRecoverSwallowedDragClick({
      dropped: false,
      maxDisplacementPx: 24,
      elapsedMs: 180,
    }),
    false
  );

  // Completed drop onto target -> do NOT fire duplicate click
  assert.equal(
    shouldRecoverSwallowedDragClick({
      dropped: true,
      maxDisplacementPx: 2,
      elapsedMs: 90,
    }),
    false
  );

  // Long press hold (> 450ms) -> cancelled drag, not a normal click
  assert.equal(
    shouldRecoverSwallowedDragClick({
      dropped: false,
      maxDisplacementPx: 3,
      elapsedMs: 620,
    }),
    false
  );
});

test('hasExceededPointerDragThreshold activates drag only at or above 8px displacement', () => {
  assert.equal(hasExceededPointerDragThreshold(100, 200, 104, 203), false); // 5px < 8px -> normal click
  assert.equal(hasExceededPointerDragThreshold(100, 200, 106, 205), false); // 7.81px < 8px
  assert.equal(hasExceededPointerDragThreshold(100, 200, 108, 200), true); // 8px >= 8px -> drag
  assert.equal(hasExceededPointerDragThreshold(100, 200, 340, 260), true);
});

test('isSameParentDirectory prevents dropping a file onto its current parent directory', () => {
  assert.equal(
    isSameParentDirectory(
      'D:\\projects\\images\\img-mxsl3en3-itjp4.webp',
      'D:/projects/images/'
    ),
    true
  );
  assert.equal(
    isSameParentDirectory(
      'D:\\projects\\images\\img-mxsl3en3-itjp4.webp',
      'D:\\projects\\archive'
    ),
    false
  );
});

test('resolvePointerDropTargetFromDescriptors resolves primary viewport, right split zone, secondary pane, tabs, and cross-folder moves', () => {
  const mainRect = { left: 240, width: 1000 };

  // 1. Center of <main> -> primary active pane
  assert.deepEqual(
    resolvePointerDropTargetFromDescriptors(
      [{ dropTarget: 'main-viewport', rect: mainRect }],
      240 + 400,
      { hasSecondarySplit: false }
    ),
    { kind: 'main-viewport', zone: 'primary' }
  );

  // 2. Rightmost 28% of <main> when single-pane -> side-by-side secondary split pane
  assert.deepEqual(
    resolvePointerDropTargetFromDescriptors(
      [{ dropTarget: 'main-viewport', rect: mainRect }],
      240 + 820,
      { hasSecondarySplit: false }
    ),
    { kind: 'main-viewport', zone: 'secondary' }
  );

  // 3. Direct drop onto SecondarySplitPane -> secondary-pane
  assert.deepEqual(
    resolvePointerDropTargetFromDescriptors(
      [
        { dropTarget: 'secondary-pane' },
        { dropTarget: 'main-viewport', rect: mainRect },
      ],
      950,
      { hasSecondarySplit: true }
    ),
    { kind: 'secondary-pane' }
  );

  // 4. Direct drop onto TopHeader tab strip -> header-tabs
  assert.deepEqual(
    resolvePointerDropTargetFromDescriptors(
      [{ dropTarget: 'header-tabs' }],
      480,
      { hasSecondarySplit: false }
    ),
    { kind: 'header-tabs' }
  );

  // 5. Hovering a different Sidebar folder with nativeMoveFilePath -> folder-move
  assert.deepEqual(
    resolvePointerDropTargetFromDescriptors(
      [
        {
          folderDropKey: 'sub:f-1:巡检记录',
          folderId: 'f-1',
          folderTargetDir: 'D:/projects/问题记录/巡检记录',
        },
      ],
      120,
      {
        hasSecondarySplit: false,
        nativeMoveFilePath: 'D:/projects/问题记录/111.md',
      }
    ),
    {
      kind: 'folder-move',
      folderKey: 'sub:f-1:巡检记录',
      folderId: 'f-1',
      sourcePath: 'D:/projects/问题记录/111.md',
      targetDir: 'D:/projects/问题记录/巡检记录',
    }
  );

  // 6. Hovering the file's OWN parent folder does NOT trigger a redundant folder-move
  assert.equal(
    resolvePointerDropTargetFromDescriptors(
      [
        {
          folderDropKey: 'root:f-1',
          folderId: 'f-1',
          folderTargetDir: 'D:/projects/问题记录',
        },
      ],
      120,
      {
        hasSecondarySplit: false,
        nativeMoveFilePath: 'D:/projects/问题记录/111.md',
      }
    ),
    null
  );
});

test('getSidebarDragDisplayLabel and getSidebarDragFileNameHint format payloads cleanly', () => {
  assert.equal(
    getSidebarDragDisplayLabel({
      kind: 'workspace-entry',
      folderId: 'f-1',
      relativePath: 'images/demo.webp',
      name: 'demo.webp',
    }),
    'demo.webp'
  );
  assert.equal(
    getSidebarDragFileNameHint({
      kind: 'recent-file',
      filePath: 'C:/Docs/report.pdf',
      title: 'report',
    }),
    'C:/Docs/report.pdf'
  );
});


import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_PROJECT_FILE_TYPE_IDS,
  countTreeFilesByProjectType,
  countTreeFilesBySidebarCategory,
  detectProjectFileType,
  detectSidebarFilterCategory,
  filterTreeByProjectAllowedTypes,
  filterTreeByQuickCriteria,
  getSubDirPersistKey,
  getWorkspaceFolderPersistKey,
  isProjectTypeRestricted,
  normalizeAllowedFileTypes,
  parseProjectSettingsMap,
  parseSidebarTreeState,
  resolveFolderExpanded,
  serializeProjectSettingsMap,
  serializeSidebarTreeState,
  type FilterableTreeNode,
} from './projectFilter';

const SAMPLE_TREE: FilterableTreeNode[] = [
  { name: 'README.md', relativePath: 'README.md', isDir: false },
  { name: 'notes.txt', relativePath: 'notes.txt', isDir: false },
  { name: 'package.json', relativePath: 'package.json', isDir: false },
  { name: 'server.log', relativePath: 'server.log', isDir: false },
  { name: 'roadmap.todo', relativePath: 'roadmap.todo', isDir: false },
  {
    name: 'docs',
    relativePath: 'docs',
    isDir: true,
    children: [
      { name: 'spec.docx', relativePath: 'docs/spec.docx', isDir: false },
      { name: 'manual.pdf', relativePath: 'docs/manual.pdf', isDir: false },
      { name: 'guide.epub', relativePath: 'docs/guide.epub', isDir: false },
    ],
  },
  {
    name: 'data',
    relativePath: 'data',
    isDir: true,
    children: [
      { name: 'q4.xlsx', relativePath: 'data/q4.xlsx', isDir: false },
      { name: 'raw.csv', relativePath: 'data/raw.csv', isDir: false },
    ],
  },
  {
    name: 'assets',
    relativePath: 'assets',
    isDir: true,
    children: [
      { name: 'hero.png', relativePath: 'assets/hero.png', isDir: false },
      { name: 'app-release.apk', relativePath: 'assets/app-release.apk', isDir: false },
    ],
  },
  {
    name: 'empty-drafts',
    relativePath: 'empty-drafts',
    isDir: true,
    children: [],
  },
];

test('detectProjectFileType & detectSidebarFilterCategory distinguish all 11 file types accurately', () => {
  assert.equal(detectProjectFileType('README.md'), 'markdown');
  assert.equal(detectProjectFileType('chapter.markdown'), 'markdown');
  assert.equal(detectProjectFileType('memo.txt'), 'txt');
  assert.equal(detectProjectFileType('contract.docx'), 'docx');
  assert.equal(detectProjectFileType('finance.xlsx'), 'sheet');
  assert.equal(detectProjectFileType('table.tsv'), 'sheet');
  assert.equal(detectProjectFileType('whitepaper.pdf'), 'pdf');
  assert.equal(detectProjectFileType('novel.epub'), 'epub');
  assert.equal(detectProjectFileType('tsconfig.json'), 'config');
  assert.equal(detectProjectFileType('docker-compose.yml'), 'config');
  assert.equal(detectProjectFileType('error.log'), 'log');
  assert.equal(detectProjectFileType('sprint.todo'), 'todo');
  assert.equal(detectProjectFileType('2026.diary'), 'diary');
  assert.equal(detectProjectFileType('flange.dxf'), 'dxf');
  assert.equal(detectProjectFileType('icon.svg'), 'image');
  assert.equal(detectProjectFileType('client.ipa'), 'app');
  assert.equal(detectProjectFileType('unknown.psd'), null);

  // Crucial fix: .json and .log map to 'config', NOT 'markdown' or 'docx'
  assert.equal(detectSidebarFilterCategory('package.json'), 'config');
  assert.equal(detectSidebarFilterCategory('server.log'), 'config');
  assert.equal(detectSidebarFilterCategory('README.md'), 'markdown');
  assert.equal(detectSidebarFilterCategory('notes.txt'), 'markdown');
  assert.equal(detectSidebarFilterCategory('spec.docx'), 'docx');
  assert.equal(detectSidebarFilterCategory('manual.pdf'), 'books');
  assert.equal(detectSidebarFilterCategory('guide.epub'), 'books');
  assert.equal(detectSidebarFilterCategory('sprint.todo'), 'todo');
  assert.equal(detectSidebarFilterCategory('2026.diary'), 'diary');
  assert.equal(detectSidebarFilterCategory('flange.dxf'), 'cad');
  assert.equal(detectSidebarFilterCategory('build.apk'), 'app');
});

test('countTreeFilesByProjectType and countTreeFilesBySidebarCategory compute exact counts', () => {
  const fine = countTreeFilesByProjectType(SAMPLE_TREE);
  assert.equal(fine.total, 12);
  assert.equal(fine.byType.markdown, 1);
  assert.equal(fine.byType.txt, 1);
  assert.equal(fine.byType.config, 1);
  assert.equal(fine.byType.log, 1);
  assert.equal(fine.byType.todo, 1);
  assert.equal(fine.byType.docx, 1);
  assert.equal(fine.byType.pdf, 1);
  assert.equal(fine.byType.epub, 1);
  assert.equal(fine.byType.sheet, 2);
  assert.equal(fine.byType.image, 1);
  assert.equal(fine.byType.app, 1);

  const quick = countTreeFilesBySidebarCategory([SAMPLE_TREE]);
  assert.equal(quick.total, 12);
  assert.equal(quick.byCategory.markdown, 2);
  assert.equal(quick.byCategory.config, 2);
  assert.equal(quick.byCategory.books, 2);
  assert.equal(quick.byCategory.sheet, 2);
  assert.equal(quick.byCategory.docx, 1);
  assert.equal(quick.byCategory.todo, 1);
  assert.equal(quick.byCategory.image, 1);
  assert.equal(quick.byCategory.app, 1);
});

test('filterTreeByProjectAllowedTypes filters files, prunes excluded dirs, and preserves genuinely empty dirs', () => {
  assert.equal(normalizeAllowedFileTypes(ALL_PROJECT_FILE_TYPE_IDS), undefined);
  assert.equal(isProjectTypeRestricted(ALL_PROJECT_FILE_TYPE_IDS), false);
  assert.equal(isProjectTypeRestricted(['markdown', 'sheet']), true);

  const filtered = filterTreeByProjectAllowedTypes(SAMPLE_TREE, ['markdown', 'sheet']);
  const names = filtered.map((n) => n.name);
  // README.md kept; data/ kept (2 sheets); empty-drafts/ kept (genuinely empty dir on disk);
  // docs/ and assets/ pruned because all their children were excluded!
  assert.deepEqual(names, ['README.md', 'data', 'empty-drafts']);
  const dataDir = filtered.find((n) => n.name === 'data');
  assert.equal(dataDir?.children?.length, 2);
});

test('filterTreeByQuickCriteria supports multi-category selection and query filtering', () => {
  const onlyConfig = filterTreeByQuickCriteria(SAMPLE_TREE, '', ['config']);
  assert.equal(onlyConfig.matchedFileCount, 2);
  assert.deepEqual(
    onlyConfig.entries.map((e) => e.name),
    ['package.json', 'server.log']
  );

  const multi = filterTreeByQuickCriteria(SAMPLE_TREE, '', ['sheet', 'todo']);
  assert.equal(multi.matchedFileCount, 3);
  assert.deepEqual(
    multi.entries.map((e) => e.name),
    ['roadmap.todo', 'data']
  );

  const combined = filterTreeByQuickCriteria(SAMPLE_TREE, 'q4', ['sheet', 'todo']);
  assert.equal(combined.matchedFileCount, 1);
  assert.equal(combined.entries[0]?.name, 'data');
  assert.equal(combined.entries[0]?.children?.[0]?.name, 'q4.xlsx');
});

test('folder expansion defaults to collapsed on startup, persists expanded keys, and allows collapsing while filtering', () => {
  // 1. Fresh app launch: nothing expanded by default
  const initial = parseSidebarTreeState(null);
  const keyA = getWorkspaceFolderPersistKey({
    id: 'ws-1',
    folderName: 'Alpha',
    rootPath: 'D:\\Projects\\Alpha\\',
  });
  const keyB = getWorkspaceFolderPersistKey({
    id: 'ws-2',
    folderName: 'Beta',
    rootPath: 'D:\\Projects\\Beta',
  });
  const subDocsKey = getSubDirPersistKey(keyA, 'docs/');

  assert.equal(
    resolveFolderExpanded({
      key: keyA,
      persistedExpanded: initial.expandedFolders,
      isFiltering: false,
      hasFilterMatches: false,
      filterOverrides: {},
    }),
    false
  );

  // 2. User expands Alpha and Alpha/docs, leaves Beta collapsed -> round-trip serialize/parse
  const savedRaw = serializeSidebarTreeState({
    expandedFolders: { [keyA]: true, [keyB]: false },
    expandedSubDirs: { [subDocsKey]: true },
  });
  const restored = parseSidebarTreeState(savedRaw);
  assert.equal(
    resolveFolderExpanded({
      key: keyA,
      persistedExpanded: restored.expandedFolders,
      isFiltering: false,
      hasFilterMatches: false,
      filterOverrides: {},
    }),
    true
  );
  assert.equal(
    resolveFolderExpanded({
      key: keyB,
      persistedExpanded: restored.expandedFolders,
      isFiltering: false,
      hasFilterMatches: false,
      filterOverrides: {},
    }),
    false
  );
  assert.equal(
    resolveFolderExpanded({
      key: subDocsKey,
      persistedExpanded: restored.expandedSubDirs,
      isFiltering: false,
      hasFilterMatches: false,
      filterOverrides: {},
    }),
    true
  );

  // 3. During active type filtering: folders with matches open initially, AND clicking collapses them!
  assert.equal(
    resolveFolderExpanded({
      key: keyB,
      persistedExpanded: restored.expandedFolders,
      isFiltering: true,
      hasFilterMatches: true,
      filterOverrides: {},
    }),
    true
  );
  // User clicks Beta to collapse while filter is active
  assert.equal(
    resolveFolderExpanded({
      key: keyB,
      persistedExpanded: restored.expandedFolders,
      isFiltering: true,
      hasFilterMatches: true,
      filterOverrides: { [keyB]: false },
    }),
    false
  );
});

test('ProjectSettingsMap serializes and restores per-project allowed file types, defaultFileType, and githubSync cleanly', () => {
  const key = getWorkspaceFolderPersistKey({
    id: 'ws-1',
    folderName: 'Vault',
    rootPath: '/Users/demo/Vault',
  });
  const raw = serializeProjectSettingsMap({
    [key]: {
      allowedFileTypes: ['sheet', 'markdown'],
      defaultFileType: 'todo',
      githubSync: {
        repo: 'octocat/marklite-vault',
        branch: 'main',
        mode: 'github-api',
        lastSyncedAt: 1735000000000,
      },
    },
    'path:/unrestricted': { allowedFileTypes: [...ALL_PROJECT_FILE_TYPE_IDS] },
    'name:only-default': { defaultFileType: 'diary' },
  });
  const parsed = parseProjectSettingsMap(raw);
  // Canonical order preserved; unrestricted entry without other settings omitted
  assert.deepEqual(parsed[key]?.allowedFileTypes, ['markdown', 'sheet']);
  assert.equal(parsed[key]?.defaultFileType, 'todo');
  assert.deepEqual(parsed[key]?.githubSync, {
    repo: 'octocat/marklite-vault',
    branch: 'main',
    mode: 'github-api',
    lastSyncedAt: 1735000000000,
  });
  assert.equal(parsed['path:/unrestricted'], undefined);
  assert.equal(parsed['name:only-default']?.defaultFileType, 'diary');
  assert.equal(parsed['name:only-default']?.allowedFileTypes, undefined);
});

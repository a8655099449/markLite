import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractMatchedSnippetWindow,
  formatMemoryBytes,
  formatScanDuration,
  normalizeDiskSearchConfig,
  parseEverythingQuery,
  scoreEverythingPathMatch,
} from './diskSearch.ts';
import { searchOpenDocumentClean } from './multiFormatUtils.ts';

describe('diskSearch utilities', () => {
  it('parses Everything-style multi-token queries with ext: filters', () => {
    const parsed = parseEverythingQuery('project ext:md;todo 2026');
    assert.deepEqual(parsed.textTokens, ['project', '2026']);
    assert.deepEqual(parsed.extFilters, ['md', 'todo']);
  });

  it('scores filename prefix and exact matches higher than deep path matches', () => {
    const exact = scoreEverythingPathMatch('notes.md', 'D:/Docs/notes.md', 'notes.md');
    const prefix = scoreEverythingPathMatch('notes-2026.md', 'D:/Docs/notes-2026.md', 'notes');
    const pathOnly = scoreEverythingPathMatch('index.md', 'D:/notes/archive/index.md', 'notes');
    const miss = scoreEverythingPathMatch('readme.md', 'D:/Docs/readme.md', 'notes');

    assert.ok(exact > prefix);
    assert.ok(prefix > pathOnly);
    assert.ok(pathOnly > 0);
    assert.equal(miss, -1);
  });

  it('enforces multi-token AND matching and ext filter cleanly', () => {
    assert.ok(
      scoreEverythingPathMatch('roadmap-q4.todo', 'D:/Work/roadmap-q4.todo', 'work roadmap ext:todo') >
        0
    );
    assert.equal(
      scoreEverythingPathMatch('roadmap-q4.md', 'D:/Work/roadmap-q4.md', 'work roadmap ext:todo'),
      -1
    );
    assert.equal(
      scoreEverythingPathMatch('roadmap-q4.todo', 'D:/Work/roadmap-q4.todo', 'work missing'),
      -1
    );
  });

  it('normalizes disk search settings with safe defaults and deduplicates custom dirs', () => {
    const defaults = normalizeDiskSearchConfig(undefined);
    assert.equal(defaults.enabled, true);
    assert.equal(defaults.scope, 'all-drives');
    assert.deepEqual(defaults.customDirs, []);
    assert.equal(defaults.includeAllFiles, false);

    const custom = normalizeDiskSearchConfig({
      diskSearchEnabled: false,
      diskSearchScope: 'custom',
      diskSearchCustomDirs: ['D:\\Notes\\', 'd:/notes', '  ', 'E:/Docs'],
      diskSearchIncludeAllFiles: true,
    });
    assert.equal(custom.enabled, false);
    assert.equal(custom.scope, 'custom');
    assert.deepEqual(custom.customDirs, ['D:\\Notes\\', 'E:/Docs']);
    assert.equal(custom.includeAllFiles, true);
  });

  it('formats memory sizes, scan durations, and centered snippet windows', () => {
    assert.equal(formatMemoryBytes(512 * 1024), '512 KB');
    assert.equal(formatMemoryBytes(2.5 * 1024 * 1024), '2.5 MB');
    assert.equal(formatScanDuration(320), '320 ms');
    assert.equal(formatScanDuration(1650), '1.7 s');

    const longLine = `${'a'.repeat(80)}MarkLiteSearch${'b'.repeat(80)}`;
    const win = extractMatchedSnippetWindow(longLine, 80, 94, 60);
    assert.equal(win.match, 'MarkLiteSearch');
    assert.ok(win.before.startsWith('…'));
    assert.ok(win.after.endsWith('…'));
  });

  it('searches .todo card board titles, descriptions, tags, and subtasks cleanly', () => {
    const todoDoc = {
      id: 'todo-1',
      title: '发版清单',
      docKind: 'todo' as const,
      filePath: 'D:/Work/release.todo',
      content: JSON.stringify({
        version: 1,
        boardTitle: '发版清单',
        columns: [{ id: 'doing', title: '进行中' }],
        cards: [
          {
            id: 'c1',
            columnId: 'doing',
            title: '实现全磁盘 Everything 搜索',
            description: '支持文件名和文件内容双重检索',
            tags: ['性能', '检索'],
            subtasks: [{ id: 's1', text: '优化标签右键菜单延迟', done: false }],
          },
        ],
      }),
    };

    const res = searchOpenDocumentClean(todoDoc, '双重检索', { caseSensitive: false }, 10);
    assert.equal(res.totalMatches, 1);
    assert.equal(res.hits[0].locationLabel, '进行中 · 描述');

    const subRes = searchOpenDocumentClean(todoDoc, '右键菜单', { caseSensitive: false }, 10);
    assert.equal(subRes.totalMatches, 1);
    assert.equal(subRes.hits[0].locationLabel, '进行中 · 子任务');
  });
});

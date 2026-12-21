import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTodoStats,
  createInitialTodoBoard,
  createTodoCard,
  filterTodoCards,
  parseTodoJson,
  serializeTodoBoard,
  todoBoardToMarkdown,
} from './todoCodec';

test('serializeTodoBoard and parseTodoJson round-trip cards with descriptions, images, and checklists', () => {
  const board = createInitialTodoBoard('Q4 发布清单');
  board.cards.push(
    createTodoCard({
      title: '核对 iOS 与 Android 图标',
      description: '确保 .ipa 为苹果图标，.apk 为安卓图标。',
      status: 'done',
      priority: 'high',
      tags: ['视觉', '图标'],
      dueDate: '2026-12-30',
      images: [
        {
          id: 'img-1',
          src: 'data:image/png;base64,iVBORw0KGgo=',
          alt: '图标预览',
        },
      ],
      checklist: [
        { id: 'c1', text: '校验暗色主题', done: true },
        { id: 'c2', text: '校验亮色主题', done: true },
      ],
    })
  );

  const json = serializeTodoBoard(board);
  assert.ok(json.includes('"format": "marklite-todo"'));

  const parsed = parseTodoJson(json);
  assert.equal(parsed.parseError, null);
  assert.equal(parsed.board.title, 'Q4 发布清单');
  assert.equal(parsed.board.cards.length, 3);
  const last = parsed.board.cards[2];
  assert.equal(last.title, '核对 iOS 与 Android 图标');
  assert.equal(last.images.length, 1);
  assert.equal(last.images[0].alt, '图标预览');
  assert.equal(last.checklist.length, 2);

  const stats = computeTodoStats(parsed.board.cards);
  assert.equal(stats.total, 3);
  assert.equal(stats.done, 1);
  assert.equal(stats.completionPercent, 33);
});

test('parseTodoJson tolerates hand-written JSON arrays and reports syntax errors gracefully', () => {
  const handWritten = JSON.stringify([
    { title: '修 Bug', done: true, priority: 'high' },
    { title: '写测试', status: 'doing' },
  ]);
  const res = parseTodoJson(handWritten, '快捷清单');
  assert.equal(res.parseError, null);
  assert.equal(res.board.cards.length, 2);
  assert.equal(res.board.cards[0].status, 'done');
  assert.equal(res.board.cards[1].status, 'doing');

  const broken = parseTodoJson('{ invalid json');
  assert.ok(broken.parseError !== null);
  assert.equal(broken.board.cards.length, 0);
});

test('filterTodoCards and todoBoardToMarkdown produce expected outputs', () => {
  const board = createInitialTodoBoard('迭代看板');
  const highOnly = filterTodoCards(board.cards, { priority: 'high' });
  assert.equal(highOnly.length, 1);

  const byQuery = filterTodoCards(board.cards, { query: 'json' });
  assert.equal(byQuery.length, 1);
  assert.ok(byQuery[0].title.includes('JSON'));

  const md = todoBoardToMarkdown(board);
  assert.ok(md.includes('# 迭代看板'));
  assert.ok(md.includes('## 待办 (1)'));
  assert.ok(md.includes('- [ ] **整理本周核心任务目标**'));
  assert.ok(md.includes('- [x] 拆分关键里程碑'));
});

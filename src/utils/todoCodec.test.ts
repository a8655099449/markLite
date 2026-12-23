import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PRIMARY_TODO_SPLIT_ID,
  addBoardSplitPane,
  addInlineTagToText,
  computeBoardAggregateStats,
  computeCollapsedState,
  computeTodoFilePendingBadge,
  computeTodoStats,
  createInitialTodoBoard,
  createTodoOutlineItem,
  extractBoardAggregateMetadata,
  extractCleanTaskTitle,
  extractKanbanCards,
  extractOutlineMetadata,
  filterOutlineItems,
  getBoardSplitPanes,
  getItemTaskStatus,
  getSubtreeRange,
  getTaskChildProgress,
  indentItemSubtree,
  isBlankPlaceholderBoard,
  isEmptyTodoTask,
  isOutlineEffectivelyEmpty,
  moveItemSubtree,
  moveItemSubtreeToIndex,
  moveKanbanCardSubtree,
  moveOutlineSubtreeAcrossSplits,
  outdentItemSubtree,
  parseInlineTokens,
  parseMultiLinePaste,
  parseTodoFilePendingBadge,
  parseTodoJson,
  removeBoardSplitPane,
  removeInlineTagFromText,
  renameBoardSplitPane,
  reorderBoardSplitPanes,
  replaceCleanTaskTitle,
  serializeTodoBoard,
  setAllBoardSplitsCollapsed,
  setInlineDueInText,
  setInlinePriorityInText,
  setOutlineItemStatus,
  todoBoardToMarkdown,
  todoItemsToMarkdown,
  todoSplitsToMarkdown,
  toggleBoardSplitArchived,
  toggleBoardSplitCollapsed,
  updateBoardDocumentMeta,
  updateBoardSplitItems,
  updateBoardSplitMeta,
} from './todoCodec';

test('createInitialTodoBoard generates version 2 outline with 1 empty task row and zero sample junk', () => {
  const board = createInitialTodoBoard('今日速记');
  assert.equal(board.format, 'marklite-todo');
  assert.equal(board.version, 2);
  assert.equal(board.title, '今日速记');
  assert.equal(board.items.length, 1);
  assert.equal(board.items[0].kind, 'task');
  assert.equal(board.items[0].text, '');
  assert.equal(board.items[0].done, false);
  assert.equal(board.items[0].depth, 0);
  assert.deepEqual(board.items[0].images, []);
  assert.equal(isBlankPlaceholderBoard(board.items), true);
  assert.deepEqual(extractKanbanCards(board.items), []);
});

test('serializeTodoBoard and parseTodoJson round-trip v2 sections, nested tasks, notes, images, and collapsed state', () => {
  const board = createInitialTodoBoard('Q4 发布大纲');
  board.items = [
    createTodoOutlineItem({
      id: 'sec-1',
      kind: 'section',
      text: '视觉与交互',
    }),
    createTodoOutlineItem({
      id: 't-1',
      kind: 'task',
      text: '重构大纲待办视图 #视觉 !高优 @今天',
      done: false,
      depth: 0,
      collapsed: true,
      note: '保持居中纸面布局，零卡片边框。',
      images: [
        {
          id: 'img-1',
          src: 'data:image/png;base64,iVBORw0KGgo=',
          alt: '纸面草图',
        },
      ],
    }),
    createTodoOutlineItem({
      id: 't-2',
      kind: 'task',
      text: '校验亮暗主题对比度 #视觉',
      done: true,
      depth: 1,
    }),
  ];

  const json = serializeTodoBoard(board);
  assert.ok(json.includes('"format": "marklite-todo"'));
  assert.ok(json.includes('"version": 2'));
  assert.equal(json.includes('"status": "doing"'), false);

  const parsed = parseTodoJson(json);
  assert.equal(parsed.parseError, null);
  assert.equal(parsed.board.version, 2);
  assert.equal(parsed.board.title, 'Q4 发布大纲');
  assert.equal(parsed.board.items.length, 3);

  const [sec, parent, child] = parsed.board.items;
  assert.equal(sec.kind, 'section');
  assert.equal(sec.depth, 0);
  assert.equal(parent.text, '重构大纲待办视图 #视觉 !高优 @今天');
  assert.equal(getItemTaskStatus(parent), 'todo');
  assert.equal(parent.collapsed, true);
  assert.equal(parent.note, '保持居中纸面布局，零卡片边框。');
  assert.equal(parent.images.length, 1);
  assert.equal(parent.images[0].alt, '纸面草图');
  assert.equal(child.depth, 1);
  assert.equal(child.done, true);

  const stats = computeTodoStats(parsed.board.items);
  assert.equal(stats.total, 2);
  assert.equal(stats.todo, 1);
  assert.equal(stats.done, 1);
  assert.equal(stats.remaining, 1);
  assert.equal(stats.completionPercent, 50);

  const collapsed = computeCollapsedState(parsed.board.items);
  assert.equal(collapsed.anyCollapsed, true);
  assert.equal(collapsed.hiddenCountByIndex.get(1), 1);
  assert.equal(collapsed.hiddenIndices.has(2), true);
});

test('parseTodoJson normalizes legacy v1/v2 doing tasks into 2-state todo/done without losing items, and handles invalid JSON safely', () => {
  const legacyV1Json = JSON.stringify({
    format: 'marklite-todo',
    version: 1,
    title: '历史迭代看板',
    cards: [
      {
        id: 'c-todo',
        title: '整理发布日志',
        description: '核对版本号与变更摘要',
        status: 'todo',
        priority: 'medium',
        tags: ['文档'],
        dueDate: '2026-12-30',
        images: [{ id: 'img-9', src: 'data:image/png;base64,AAAA', alt: '截图' }],
        checklist: [
          { id: 'chk-1', text: '检查版本号', done: true },
          { id: 'chk-2', text: '检查构建产物', done: false },
        ],
      },
      {
        id: 'c-doing',
        title: '修复输入法回车',
        status: 'doing',
        priority: 'urgent',
        tags: ['键盘流', 'IME'],
        images: [],
        checklist: [],
      },
      {
        id: 'c-done',
        title: '清理旧版三栏抽屉',
        status: 'done',
        priority: 'high',
        tags: [],
        images: [],
        checklist: [],
      },
    ],
  });

  const migrated = parseTodoJson(legacyV1Json);
  assert.equal(migrated.parseError, null);
  assert.equal(migrated.board.version, 2);
  assert.equal(migrated.board.title, '历史迭代看板');

  // Legacy 'doing' normalizes cleanly into '未完成' ('todo'), yielding 2 sections: 未完成 -> 已完成
  const sectionTitles = migrated.board.items
    .filter((it) => it.kind === 'section')
    .map((it) => it.text);
  assert.deepEqual(sectionTitles, ['未完成', '已完成']);

  const doingTask = migrated.board.items.find((it) => it.id === 'c-doing');
  assert.ok(doingTask);
  assert.equal(doingTask.done, false);
  assert.equal(getItemTaskStatus(doingTask), 'todo');
  assert.ok(doingTask.text.includes('!!紧急'));
  assert.ok(doingTask.text.includes('#键盘流'));
  assert.ok(doingTask.text.includes('#IME'));

  const todoTaskIndex = migrated.board.items.findIndex((it) => it.id === 'c-todo');
  assert.ok(todoTaskIndex >= 0);
  const todoTask = migrated.board.items[todoTaskIndex];
  assert.equal(todoTask.note, '核对版本号与变更摘要');
  assert.equal(todoTask.images.length, 1);
  assert.ok(todoTask.text.includes('#文档'));
  assert.ok(todoTask.text.includes('@2026-12-30'));

  // Legacy checklist items become depth: 1 child tasks immediately below parent
  assert.equal(migrated.board.items[todoTaskIndex + 1].depth, 1);
  assert.equal(migrated.board.items[todoTaskIndex + 1].text, '检查版本号');
  assert.equal(migrated.board.items[todoTaskIndex + 1].done, true);
  assert.equal(migrated.board.items[todoTaskIndex + 2].depth, 1);
  assert.equal(migrated.board.items[todoTaskIndex + 2].done, false);

  const doneTask = migrated.board.items.find((it) => it.id === 'c-done');
  assert.ok(doneTask);
  assert.equal(doneTask.done, true);
  assert.ok(doneTask.text.includes('!高优'));

  // Hand-written JSON array
  const handWritten = JSON.stringify([
    { title: '修 Bug', done: true, priority: 'high' },
    { title: '写测试', status: 'todo' },
  ]);
  const arrayParsed = parseTodoJson(handWritten, '快捷清单');
  assert.equal(arrayParsed.parseError, null);
  assert.equal(arrayParsed.board.title, '快捷清单');
  assert.ok(arrayParsed.board.items.some((it) => it.text.includes('修 Bug') && it.done));

  // Malformed JSON returns non-destructive parseError
  const broken = parseTodoJson('{ invalid json');
  assert.ok(broken.parseError !== null);
  assert.equal(broken.board.items.length, 0);
});

test('parseInlineTokens extracts #tags, !priority, and @due tokens without false positives on URLs, hex codes, or emails', () => {
  const parsed = parseInlineTokens(
    '联调登录接口 #后端 #Auth，修复 !高优 @2026-12-30 详见 https://example.com/a#sec color:#fff dev@marklite.app'
  );
  assert.deepEqual(parsed.tags, ['后端', 'Auth']);
  assert.equal(parsed.priority, 'high');
  assert.equal(parsed.dueLabel, '2026-12-30');

  // Reconstructed raw segments must match original text 100% character-for-character
  const joined = parsed.segments.map((s) => s.raw).join('');
  assert.equal(
    joined,
    '联调登录接口 #后端 #Auth，修复 !高优 @2026-12-30 详见 https://example.com/a#sec color:#fff dev@marklite.app'
  );

  const urgent = parseInlineTokens('线上回滚 !!紧急 @今天');
  assert.equal(urgent.priority, 'urgent');
  assert.equal(urgent.dueLabel, '今天');

  const enThisWeek = parseInlineTokens('Ship release @this-week !high');
  assert.equal(enThisWeek.dueLabel, 'this-week');
  assert.equal(enThisWeek.priority, 'high');
});

test('parseMultiLinePaste converts headings, GFM checkboxes, bullets, numbered lists, and leading indents cleanly', () => {
  const pasted = [
    '## 今日重点',
    '- [ ] 完成大纲重构 #视觉 !高优',
    '  - [x] 数据层 codec 与迁移',
    '  - [ ] 键盘流组件验证',
    '    * 深度嵌套三级子项',
    '1. 回归所有单元测试',
  ].join('\n');

  const items = parseMultiLinePaste(pasted, 0);
  assert.equal(items.length, 6);
  assert.equal(items[0].kind, 'section');
  assert.equal(items[0].text, '今日重点');
  assert.equal(items[0].depth, 0);

  assert.equal(items[1].kind, 'task');
  assert.equal(items[1].text, '完成大纲重构 #视觉 !高优');
  assert.equal(items[1].depth, 0);
  assert.equal(items[1].done, false);

  assert.equal(items[2].depth, 1);
  assert.equal(items[2].done, true);
  assert.equal(items[2].text, '数据层 codec 与迁移');

  assert.equal(items[3].depth, 1);
  assert.equal(items[4].depth, 2);
  assert.equal(items[4].text, '深度嵌套三级子项');

  assert.equal(items[5].depth, 0);
  assert.equal(items[5].text, '回归所有单元测试');
});

test('subtree indent, outdent, move, drag-reorder, child progress, ancestor-retaining filter, and Markdown export work accurately', () => {
  let items = [
    createTodoOutlineItem({ id: 'sec-a', kind: 'section', text: '研发模块' }),
    createTodoOutlineItem({ id: 'a1', kind: 'task', text: '父任务 A #架构', depth: 0 }),
    createTodoOutlineItem({ id: 'a2', kind: 'task', text: '兄弟任务 B', depth: 0 }),
    createTodoOutlineItem({ id: 'a2-sub', kind: 'task', text: 'B 的子任务 #单测 !高优', depth: 1, done: true }),
  ];

  // Indent 'a2' (along with 'a2-sub') under 'a1' -> depths become 1 and 2
  items = indentItemSubtree(items, 2);
  assert.equal(items[2].depth, 1);
  assert.equal(items[3].depth, 2);
  assert.deepEqual(getSubtreeRange(items, 1), { start: 1, end: 3 });
  assert.deepEqual(getTaskChildProgress(items, 1), { total: 2, done: 1 });

  // Outdent 'a2' back to depth 0 -> 'a2-sub' returns to depth 1
  items = outdentItemSubtree(items, 2);
  assert.equal(items[2].depth, 0);
  assert.equal(items[3].depth, 1);

  // Move 'a2' subtree up above 'a1'
  const movedUp = moveItemSubtree(items, 2, 'up');
  assert.deepEqual(
    movedUp.map((it) => it.id),
    ['sec-a', 'a2', 'a2-sub', 'a1']
  );

  // Reject dropping 'a2' inside its own subtree (index 2)
  const rejectedSelfDrop = moveItemSubtreeToIndex(movedUp, 1, 2);
  assert.deepEqual(
    rejectedSelfDrop.map((it) => it.id),
    ['sec-a', 'a2', 'a2-sub', 'a1']
  );

  // Filter by '#单测' on deep child 'a2-sub': must retain owning section 'sec-a' and parent task 'a2', excluding unrelated 'a1'
  const visibleByTag = filterOutlineItems(movedUp, { tag: '单测' });
  assert.deepEqual(
    Array.from(visibleByTag).sort((x, y) => x - y),
    [0, 1, 2]
  );

  const meta = extractOutlineMetadata(movedUp);
  assert.deepEqual(meta.tags, ['单测', '架构']);
  assert.equal(meta.hasHighPriority, true);

  const md = todoBoardToMarkdown({
    format: 'marklite-todo',
    version: 2,
    title: '冲刺清单',
    items: movedUp,
    updatedAt: Date.now(),
  });
  assert.ok(md.includes('# 冲刺清单'));
  assert.ok(md.includes('## 研发模块'));
  assert.ok(md.includes('- [ ] 兄弟任务 B'));
  assert.ok(md.includes('  - [x] B 的子任务 #单测 !高优'));
  assert.ok(md.includes('- [ ] 父任务 A #架构'));
});

test('bi-directional Outline <-> Kanban helpers synchronize clean titles, tags, priorities, due dates, subtasks, and drag status transitions', () => {
  let raw = '完成双视图融合 #体验 !高优 @今天';
  assert.equal(extractCleanTaskTitle(raw), '完成双视图融合');

  raw = replaceCleanTaskTitle(raw, '完成大纲与看板融合');
  assert.equal(extractCleanTaskTitle(raw), '完成大纲与看板融合');
  assert.deepEqual(parseInlineTokens(raw).tags, ['体验']);
  assert.equal(parseInlineTokens(raw).priority, 'high');
  assert.equal(parseInlineTokens(raw).dueLabel, '今天');

  raw = setInlinePriorityInText(raw, 'urgent', false);
  assert.equal(parseInlineTokens(raw).priority, 'urgent');
  assert.equal(extractCleanTaskTitle(raw), '完成大纲与看板融合');

  raw = setInlineDueInText(raw, '2026-12-31');
  assert.equal(parseInlineTokens(raw).dueLabel, '2026-12-31');

  raw = addInlineTagToText(raw, '看板');
  assert.deepEqual(parseInlineTokens(raw).tags, ['体验', '看板']);

  raw = removeInlineTagFromText(raw, '体验');
  assert.deepEqual(parseInlineTokens(raw).tags, ['看板']);

  raw = setInlinePriorityInText(raw, null, false);
  raw = setInlineDueInText(raw, null);
  assert.equal(parseInlineTokens(raw).priority, null);
  assert.equal(parseInlineTokens(raw).dueLabel, null);

  let items = [
    createTodoOutlineItem({ id: 'sec-1', kind: 'section', text: '本周冲刺' }),
    createTodoOutlineItem({ id: 'card-1', kind: 'task', text: '完成双视图 #看板 !高优 @今天', depth: 0 }),
    createTodoOutlineItem({ id: 'sub-1', kind: 'task', text: '子任务一', depth: 1, done: true }),
    createTodoOutlineItem({ id: 'sub-2', kind: 'task', text: '子任务二', depth: 1, done: false }),
    createTodoOutlineItem({ id: 'card-2', kind: 'task', text: '移除多余JSON模式', depth: 0, done: false }),
  ];

  const cards = extractKanbanCards(items);
  assert.equal(cards.length, 2);
  assert.equal(cards[0].cleanTitle, '完成双视图');
  assert.equal(cards[0].sectionTitle, '本周冲刺');
  assert.equal(cards[0].status, 'todo');
  assert.equal(cards[0].priority, 'high');
  assert.equal(cards[0].dueLabel, '今天');
  assert.deepEqual(cards[0].tags, ['看板']);
  assert.equal(cards[0].subtasks.length, 2);
  assert.equal(cards[0].subtasks[0].item.done, true);
  assert.equal(cards[1].status, 'todo');

  // Move card-1 subtree into 'done' before card-2
  items = moveKanbanCardSubtree(items, cards[0].itemIndex, 'done', cards[1].itemIndex);
  const movedCards = extractKanbanCards(items);
  assert.equal(movedCards[0].item.id, 'card-1');
  assert.equal(movedCards[0].status, 'done');
  assert.equal(movedCards[0].subtasks.length, 2);

  // Set card-2 to 'done', then back to 'todo'
  const card2Idx = items.findIndex((it) => it.id === 'card-2');
  items = setOutlineItemStatus(items, card2Idx, 'done');
  assert.equal(items[card2Idx].done, true);
  assert.equal(getItemTaskStatus(items[card2Idx]), 'done');
  items = setOutlineItemStatus(items, card2Idx, 'todo');
  assert.equal(items[card2Idx].done, false);
  assert.equal(getItemTaskStatus(items[card2Idx]), 'todo');
});

test('multi-split .todo panes support independent editing, single-split Markdown copy, aggregate stats, round-trip JSON, and lossless merge/discard close', () => {
  let board = createInitialTodoBoard('github');
  board = updateBoardSplitItems(board, PRIMARY_TODO_SPLIT_ID, () => [
    createTodoOutlineItem({ id: 'm1', kind: 'task', text: '修复切换文件双击 #核心', done: false }),
    createTodoOutlineItem({ id: 'm2', kind: 'task', text: '旧任务归档', done: true }),
  ]);

  // Single-pane serialization omits `splits` for 100% backward compatibility
  const singleJson = serializeTodoBoard(board);
  assert.equal(singleJson.includes('"splits"'), false);

  // Add a new Split pane
  const added = addBoardSplitPane(board, '监控面板分栏', '核心修复');
  board = added.board;
  const split2Id = added.createdSplit.id;

  board = updateBoardSplitItems(board, split2Id, () => [
    createTodoOutlineItem({ id: 's1', kind: 'task', text: '设置页增加应用内存占用监控 !高优', done: false }),
  ]);
  board = renameBoardSplitPane(board, split2Id, '内存监控专项');

  const panes = getBoardSplitPanes(board);
  assert.equal(panes.length, 2);
  assert.equal(panes[0].id, PRIMARY_TODO_SPLIT_ID);
  assert.equal(panes[0].title, '核心修复');
  assert.equal(panes[1].id, split2Id);
  assert.equal(panes[1].title, '内存监控专项');

  // Aggregate stats & metadata across all splits
  const aggStats = computeBoardAggregateStats(board);
  assert.equal(aggStats.total, 3);
  assert.equal(aggStats.done, 1);
  assert.equal(aggStats.remaining, 2);

  const aggMeta = extractBoardAggregateMetadata(board);
  assert.deepEqual(aggMeta.tags, ['核心']);
  assert.equal(aggMeta.hasHighPriority, true);

  // Copy SINGLE split content only (e.g. Split 2 filtered by 未完成)
  const singleSplitMd = todoItemsToMarkdown(panes[1].title, panes[1].items, {
    filterSummary: '未完成',
  });
  assert.ok(singleSplitMd.includes('# 内存监控专项'));
  assert.ok(singleSplitMd.includes('> 筛选条件：未完成'));
  assert.ok(singleSplitMd.includes('- [ ] 设置页增加应用内存占用监控 !高优'));
  assert.equal(singleSplitMd.includes('修复切换文件双击'), false);

  // Copy ALL splits filtered by 未完成
  const multiSplitMd = todoSplitsToMarkdown(
    board.title,
    panes.map((p) => ({
      title: p.title,
      items: p.items.filter((it) => !it.done),
    })),
    { filterSummary: '未完成' }
  );
  assert.ok(multiSplitMd.includes('# github'));
  assert.ok(multiSplitMd.includes('## 核心修复'));
  assert.ok(multiSplitMd.includes('## 内存监控专项'));
  assert.equal(multiSplitMd.includes('旧任务归档'), false);

  // Round-trip JSON with splits
  const multiJson = serializeTodoBoard(board);
  assert.ok(multiJson.includes('"splits"'));
  const reparsed = parseTodoJson(multiJson);
  assert.equal(reparsed.parseError, null);
  assert.equal(getBoardSplitPanes(reparsed.board).length, 2);
  assert.equal(getBoardSplitPanes(reparsed.board)[1].title, '内存监控专项');

  // Close Split 2 with 'merge' -> tasks merge into Split 1 and document collapses cleanly back to single-pane
  const mergedClose = removeBoardSplitPane(reparsed.board, split2Id, 'merge');
  assert.equal(mergedClose.nextActiveSplitId, PRIMARY_TODO_SPLIT_ID);
  assert.equal(mergedClose.board.splits, undefined);
  assert.equal(mergedClose.board.items.length, 3);
  assert.ok(mergedClose.board.items.some((it) => it.text.includes('设置页增加应用内存占用监控')));
});

test('splits support per-split folding, cross-split task subtree dragging, and split drag reordering', () => {
  let board = createInitialTodoBoard('迭代排期');
  board = updateBoardSplitItems(board, PRIMARY_TODO_SPLIT_ID, () => [
    createTodoOutlineItem({ id: 'p1', kind: 'task', text: '主任务 1', depth: 0 }),
    createTodoOutlineItem({ id: 'p1-sub', kind: 'task', text: '主任务 1 子项', depth: 1 }),
    createTodoOutlineItem({ id: 'p2', kind: 'task', text: '主任务 2', depth: 0 }),
  ]);

  const s2 = addBoardSplitPane(board, '第二分栏', '第一分栏');
  board = s2.board;
  const split2Id = s2.createdSplit.id;

  const s3 = addBoardSplitPane(board, '第三分栏', '第一分栏');
  board = s3.board;
  const split3Id = s3.createdSplit.id;

  // 1. Fold Split 2 and verify JSON round-trip preserves collapsed state
  board = toggleBoardSplitCollapsed(board, split2Id);
  assert.equal(getBoardSplitPanes(board)[1].collapsed, true);
  const roundTripped = parseTodoJson(serializeTodoBoard(board)).board;
  assert.equal(getBoardSplitPanes(roundTripped)[1].collapsed, true);

  // 2. Drag 'p1' (together with 'p1-sub') from Split 1 onto collapsed Split 2 (`targetIndex: null`)
  //    -> Split 2 receives both items, auto-expands, and Split 1 retains 'p2'
  board = moveOutlineSubtreeAcrossSplits(roundTripped, PRIMARY_TODO_SPLIT_ID, 0, split2Id, null);
  const panesAfterMove = getBoardSplitPanes(board);
  assert.deepEqual(
    panesAfterMove[0].items.map((it) => it.id),
    ['p2']
  );
  assert.deepEqual(
    panesAfterMove[1].items.map((it) => ({ id: it.id, depth: it.depth })),
    [
      { id: 'p1', depth: 0 },
      { id: 'p1-sub', depth: 1 },
    ]
  );
  assert.equal(panesAfterMove[1].collapsed, undefined);

  // 3. Drag 'p2' (the last item in Split 1) into Split 3 -> Split 1 resets cleanly to 1 blank placeholder row
  board = moveOutlineSubtreeAcrossSplits(board, PRIMARY_TODO_SPLIT_ID, 0, split3Id, 0);
  const panesAfterEmptySource = getBoardSplitPanes(board);
  assert.equal(isBlankPlaceholderBoard(panesAfterEmptySource[0].items), true);
  assert.deepEqual(
    panesAfterEmptySource[2].items.map((it) => it.id),
    ['p2']
  );

  // 4. Collapse all splits, then expand all splits
  board = setAllBoardSplitsCollapsed(board, true);
  assert.ok(getBoardSplitPanes(board).every((p) => p.collapsed === true));
  board = setAllBoardSplitsCollapsed(board, false);
  assert.ok(getBoardSplitPanes(board).every((p) => !p.collapsed));

  // 5. Drag Split 3 before Split 1 ('main') -> Split 3 becomes index 0 ('main'), preserving titles & items
  const reordered = reorderBoardSplitPanes(board, split3Id, PRIMARY_TODO_SPLIT_ID, 'before');
  board = reordered.board;
  assert.equal(reordered.nextActiveSplitId, PRIMARY_TODO_SPLIT_ID);
  const orderedPanes = getBoardSplitPanes(board);
  assert.deepEqual(
    orderedPanes.map((p) => p.title),
    ['第三分栏', '第一分栏', '第二分栏']
  );
  assert.deepEqual(
    orderedPanes[0].items.map((it) => it.id),
    ['p2']
  );
  assert.deepEqual(
    orderedPanes[2].items.map((it) => it.id),
    ['p1', 'p1-sub']
  );
});

test('first split title can be cleared/edited without resetting to default 分栏 1, and deleting Split 1 preserves surviving Split 2 title', () => {
  let board = createInitialTodoBoard('迭代2');
  const added = addBoardSplitPane(board, '第二分栏', '分栏 1');
  board = added.board;
  const split2Id = added.createdSplit.id;

  // Clearing Split 1 title to empty string must NOT snap back to '分栏 1'
  board = renameBoardSplitPane(board, PRIMARY_TODO_SPLIT_ID, '');
  assert.equal(getBoardSplitPanes(board, '分栏 1')[0].title, '');

  // JSON round-trip preserves empty explicit Split 1 title instead of resetting
  const reparsedEmpty = parseTodoJson(serializeTodoBoard(board)).board;
  assert.equal(getBoardSplitPanes(reparsedEmpty, '分栏 1')[0].title, '');

  // Trailing whitespace while typing must also be preserved (not trimmed away mid-edit)
  board = renameBoardSplitPane(reparsedEmpty, PRIMARY_TODO_SPLIT_ID, '迭代 ');
  assert.equal(getBoardSplitPanes(board, '分栏 1')[0].title, '迭代 ');

  // Clearing Split 2 title also survives JSON round-trip
  board = renameBoardSplitPane(board, split2Id, '');
  const reparsedSplit2Empty = parseTodoJson(serializeTodoBoard(board)).board;
  assert.equal(getBoardSplitPanes(reparsedSplit2Empty, '分栏 1')[1].title, '');

  // Deleting Split 1 ('main') promotes Split 2 and preserves Split 2's custom title even when re-splitting later
  board = renameBoardSplitPane(reparsedSplit2Empty, split2Id, '保留分栏');
  board = updateBoardSplitItems(board, split2Id, () => [
    createTodoOutlineItem({ id: 'keep-1', kind: 'task', text: '保留任务' }),
  ]);
  const closedMain = removeBoardSplitPane(board, PRIMARY_TODO_SPLIT_ID, 'discard');
  assert.equal(closedMain.nextActiveSplitId, PRIMARY_TODO_SPLIT_ID);
  assert.equal(closedMain.board.splits, undefined);
  assert.equal(getBoardSplitPanes(closedMain.board, '分栏 1')[0].title, '保留分栏');
  const reparsedSingle = parseTodoJson(serializeTodoBoard(closedMain.board)).board;
  const resplit = addBoardSplitPane(reparsedSingle, '新分栏', '分栏 1');
  assert.equal(getBoardSplitPanes(resplit.board, '分栏 1')[0].title, '保留分栏');
});

test('completely empty todo items are excluded from computeTodoStats, aggregate stats, child progress, Kanban, and Markdown export', () => {
  const emptyTask = createTodoOutlineItem({ id: 'e1', kind: 'task', text: '' });
  const whitespaceDoneTask = createTodoOutlineItem({ id: 'e2', kind: 'task', text: '   ', done: true });
  const noteOnlyTask = createTodoOutlineItem({ id: 'n1', kind: 'task', text: '', note: '只有备注也算待办' });
  const imageOnlyTask = createTodoOutlineItem({
    id: 'img1',
    kind: 'task',
    text: '',
    images: [{ id: 'i1', src: 'data:image/png;base64,AAA' }],
  });
  const realTodo = createTodoOutlineItem({ id: 't1', kind: 'task', text: '修复空待办统计', depth: 0, done: false });
  const emptyChild = createTodoOutlineItem({ id: 'c-empty', kind: 'task', text: '', depth: 1, done: false });
  const realDoneChild = createTodoOutlineItem({ id: 'c-done', kind: 'task', text: '补齐单测', depth: 1, done: true });

  assert.equal(isEmptyTodoTask(emptyTask), true);
  assert.equal(isEmptyTodoTask(whitespaceDoneTask), true);
  assert.equal(isEmptyTodoTask(noteOnlyTask), false);
  assert.equal(isEmptyTodoTask(imageOnlyTask), false);
  assert.equal(isOutlineEffectivelyEmpty([emptyTask, whitespaceDoneTask]), true);
  assert.equal(isOutlineEffectivelyEmpty([emptyTask, realTodo]), false);

  // Multiple completely empty tasks -> 0/0
  const allEmptyStats = computeTodoStats([emptyTask, whitespaceDoneTask]);
  assert.deepEqual(allEmptyStats, {
    total: 0,
    done: 0,
    todo: 0,
    remaining: 0,
    completionPercent: 0,
  });

  // Real tasks + trailing/nested completely empty rows -> empty rows NOT counted
  const mixedItems = [realTodo, emptyChild, realDoneChild, emptyTask, whitespaceDoneTask];
  const mixedStats = computeTodoStats(mixedItems);
  assert.equal(mixedStats.total, 2);
  assert.equal(mixedStats.done, 1);
  assert.equal(mixedStats.todo, 1);
  assert.equal(mixedStats.remaining, 1);
  assert.equal(mixedStats.completionPercent, 50);

  // Child progress ignores completely empty child row
  const childProg = getTaskChildProgress(mixedItems, 0);
  assert.deepEqual(childProg, { total: 1, done: 1 });

  // Kanban subtasks ignore empty child row
  const cards = extractKanbanCards(mixedItems);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].subtasks.length, 1);
  assert.equal(cards[0].subtasks[0].item.id, 'c-done');

  // Markdown export skips completely empty trailing `- [ ] ` lines
  const md = todoItemsToMarkdown('测试清单', mixedItems);
  assert.ok(md.includes('- [ ] 修复空待办统计'));
  assert.ok(md.includes('  - [x] 补齐单测'));
  assert.equal(md.split('\n').some((line) => /^\s*- \[[ x]\]\s*$/.test(line)), false);

  // Tasks with only a note or image are NOT completely empty and ARE counted
  const richStats = computeTodoStats([noteOnlyTask, imageOnlyTask, emptyTask]);
  assert.equal(richStats.total, 2);
  assert.equal(richStats.remaining, 2);

  // Multi-split aggregate stats also exclude completely empty rows across all splits
  let multiBoard = createInitialTodoBoard('多栏统计');
  multiBoard = updateBoardSplitItems(multiBoard, PRIMARY_TODO_SPLIT_ID, () => [realTodo, emptyTask]);
  const s2 = addBoardSplitPane(multiBoard, '分栏 2');
  multiBoard = updateBoardSplitItems(s2.board, s2.createdSplit.id, () => [emptyTask, whitespaceDoneTask]);
  const agg = computeBoardAggregateStats(multiBoard);
  assert.equal(agg.total, 1);
  assert.equal(agg.remaining, 1);
  assert.equal(agg.done, 0);
});

test('toggleBoardSplitArchived marks split tasks done, collapses split, preserves state across JSON/reorder/remove, and restores cleanly', () => {
  let board = createInitialTodoBoard('迭代分栏');
  board = updateBoardSplitItems(board, PRIMARY_TODO_SPLIT_ID, () => [
    createTodoOutlineItem({ id: 'm1', kind: 'task', text: '旧迭代任务 A', done: false }),
    createTodoOutlineItem({ id: 'm2', kind: 'task', text: '旧迭代任务 B', done: true }),
    createTodoOutlineItem({ id: 'm-empty', kind: 'task', text: '', done: false }),
  ]);

  const s2 = addBoardSplitPane(board, '新迭代分栏', '旧迭代分栏');
  board = s2.board;
  const split2Id = s2.createdSplit.id;
  board = updateBoardSplitItems(board, split2Id, () => [
    createTodoOutlineItem({ id: 'n1', kind: 'task', text: '进行中任务 C', done: false }),
  ]);

  // 1. Archive primary split -> non-empty tasks become done, empty row stays untouched, archived+collapsed set
  board = toggleBoardSplitArchived(board, PRIMARY_TODO_SPLIT_ID);
  const panesAfterArchive = getBoardSplitPanes(board);
  assert.equal(panesAfterArchive[0].archived, true);
  assert.equal(typeof panesAfterArchive[0].archivedAt, 'number');
  assert.equal(panesAfterArchive[0].collapsed, true);
  assert.equal(panesAfterArchive[0].items[0].done, true);
  assert.equal(panesAfterArchive[0].items[1].done, true);
  assert.equal(panesAfterArchive[0].items[2].done, false);
  assert.equal(panesAfterArchive[1].archived, undefined);
  assert.equal(panesAfterArchive[1].items[0].done, false);

  // Aggregate stats reflect archived split's tasks as completed (2 done + 1 todo = 3 total)
  const aggStats = computeBoardAggregateStats(board);
  assert.equal(aggStats.total, 3);
  assert.equal(aggStats.done, 2);
  assert.equal(aggStats.remaining, 1);

  // 2. JSON round-trip preserves archived & archivedAt on primary and secondary splits
  board = toggleBoardSplitArchived(board, split2Id, true);
  const reparsed = parseTodoJson(serializeTodoBoard(board)).board;
  const reparsedPanes = getBoardSplitPanes(reparsed);
  assert.equal(reparsedPanes[0].archived, true);
  assert.equal(typeof reparsedPanes[0].archivedAt, 'number');
  assert.equal(reparsedPanes[1].archived, true);
  assert.equal(reparsedPanes[1].items[0].done, true);

  // 3. Unarchive split 2 -> clears archived, archivedAt, and collapsed; tasks remain done
  let restored = toggleBoardSplitArchived(reparsed, split2Id, false);
  assert.equal(getBoardSplitPanes(restored)[1].archived, undefined);
  assert.equal(getBoardSplitPanes(restored)[1].archivedAt, undefined);
  assert.equal(getBoardSplitPanes(restored)[1].collapsed, undefined);
  assert.equal(getBoardSplitPanes(restored)[1].items[0].done, true);

  // 4. setAllBoardSplitsCollapsed(false) only expands active splits, leaving archived split collapsed
  restored = setAllBoardSplitsCollapsed(restored, true);
  assert.equal(getBoardSplitPanes(restored)[1].collapsed, true);
  restored = setAllBoardSplitsCollapsed(restored, false);
  assert.equal(getBoardSplitPanes(restored)[0].collapsed, true);
  assert.equal(getBoardSplitPanes(restored)[1].collapsed, undefined);

  // 5. Reordering splits preserves archive flags onto the promoted main slot
  const reordered = reorderBoardSplitPanes(restored, split2Id, PRIMARY_TODO_SPLIT_ID, 'before');
  const orderedPanes = getBoardSplitPanes(reordered.board);
  assert.equal(orderedPanes[0].title, '新迭代分栏');
  assert.equal(orderedPanes[0].archived, undefined);
  assert.equal(orderedPanes[1].title, '旧迭代分栏');
  assert.equal(orderedPanes[1].archived, true);

  // 6. Removing active split promotes remaining archived split with its archived flag intact
  const afterRemove = removeBoardSplitPane(reordered.board, PRIMARY_TODO_SPLIT_ID, 'discard');
  assert.equal(afterRemove.board.mainSplitArchived, true);
  assert.equal(getBoardSplitPanes(afterRemove.board)[0].archived, true);
});

test('splits support description and priority metadata, survive JSON/reorder/remove, and include them in Markdown copy/export', () => {
  let board = createInitialTodoBoard('split文件优化');
  board = updateBoardSplitItems(board, PRIMARY_TODO_SPLIT_ID, () => [
    createTodoOutlineItem({ id: 'a1', kind: 'task', text: '接口联调', done: false }),
    createTodoOutlineItem({ id: 'a2', kind: 'task', text: '已完成任务', done: true }),
  ]);

  const s2 = addBoardSplitPane(board, '次要调研', '核心开发');
  board = s2.board;
  const split2Id = s2.createdSplit.id;
  board = updateBoardSplitItems(board, split2Id, () => [
    createTodoOutlineItem({ id: 'b1', kind: 'task', text: '竞品分析', done: false }),
  ]);

  // Set description + priority on both primary and secondary splits
  board = updateBoardSplitMeta(board, PRIMARY_TODO_SPLIT_ID, {
    description: '本周期聚焦核心架构与鉴权改造',
    priority: 'high',
  });
  board = updateBoardSplitMeta(board, split2Id, {
    description: '低优调研事项，不阻塞发版',
    priority: 'low',
  });

  // JSON round-trip preserves split descriptions & priorities
  const reparsed = parseTodoJson(serializeTodoBoard(board)).board;
  const panes = getBoardSplitPanes(reparsed);
  assert.equal(panes[0].description, '本周期聚焦核心架构与鉴权改造');
  assert.equal(panes[0].priority, 'high');
  assert.equal(panes[1].description, '低优调研事项，不阻塞发版');
  assert.equal(panes[1].priority, 'low');

  // Single-split Markdown copy directly includes priority and description
  const singleCopyMd = todoItemsToMarkdown(
    panes[0].title,
    panes[0].items.filter((it) => !it.done),
    {
      filterSummary: '未完成',
      description: panes[0].description,
      priority: panes[0].priority,
    }
  );
  assert.ok(singleCopyMd.includes('# 核心开发'));
  assert.ok(singleCopyMd.includes('> 优先级：高优'));
  assert.ok(singleCopyMd.includes('> 筛选条件：未完成'));
  assert.ok(singleCopyMd.includes('本周期聚焦核心架构与鉴权改造'));
  assert.ok(singleCopyMd.includes('- [ ] 接口联调'));

  // Multi-split Markdown copy & full board export also carry split priority & description
  const multiCopyMd = todoSplitsToMarkdown(
    reparsed.title,
    panes.map((p) => ({
      title: p.title,
      description: p.description,
      priority: p.priority,
      items: p.items.filter((it) => !it.done),
    })),
    { filterSummary: '未完成' }
  );
  assert.ok(multiCopyMd.includes('## 核心开发'));
  assert.ok(multiCopyMd.includes('> 优先级：高优'));
  assert.ok(multiCopyMd.includes('本周期聚焦核心架构与鉴权改造'));
  assert.ok(multiCopyMd.includes('## 次要调研'));
  assert.ok(multiCopyMd.includes('> 优先级：低'));
  assert.ok(multiCopyMd.includes('低优调研事项，不阻塞发版'));

  const exportedEn = todoBoardToMarkdown(reparsed, { isEn: true });
  assert.ok(exportedEn.includes('> Priority: High'));
  assert.ok(exportedEn.includes('> Priority: Low'));

  // Reordering & removing primary split preserve split metadata onto promoted main split
  const reordered = reorderBoardSplitPanes(reparsed, split2Id, PRIMARY_TODO_SPLIT_ID, 'before');
  const orderedPanes = getBoardSplitPanes(reordered.board);
  assert.equal(orderedPanes[0].priority, 'low');
  assert.equal(orderedPanes[0].description, '低优调研事项，不阻塞发版');
  assert.equal(orderedPanes[1].priority, 'high');
  assert.equal(orderedPanes[1].description, '本周期聚焦核心架构与鉴权改造');

  const removedMain = removeBoardSplitPane(reordered.board, PRIMARY_TODO_SPLIT_ID, 'discard');
  assert.equal(removedMain.board.mainSplitPriority, 'high');
  assert.equal(removedMain.board.mainSplitDescription, '本周期聚焦核心架构与鉴权改造');
});

test('computeTodoFilePendingBadge & parseTodoFilePendingBadge count unfinished tasks while excluding low priority splits/items, archived splits, and opted-out files', () => {
  // Inline !low / !低 token parsing & round-trip
  assert.equal(parseInlineTokens('顺手看下文档 !low').priority, 'low');
  assert.equal(parseInlineTokens('顺手看下文档 !低').priority, 'low');
  assert.equal(parseInlineTokens('顺手看下文档 !低优').priority, 'low');
  const setLow = setInlinePriorityInText('顺手看下文档 !高优', 'low', false);
  assert.equal(parseInlineTokens(setLow).priority, 'low');

  let board = createInitialTodoBoard('待办角标测试');
  board = updateBoardSplitItems(board, PRIMARY_TODO_SPLIT_ID, () => [
    createTodoOutlineItem({ id: 't1', kind: 'task', text: '普通任务 A', done: false }),
    createTodoOutlineItem({ id: 't2', kind: 'task', text: '高优任务 B !高优', done: false }),
    createTodoOutlineItem({ id: 't3', kind: 'task', text: '低优任务 C !low', done: false }),
    createTodoOutlineItem({ id: 't4', kind: 'task', text: '已完成任务 D', done: true }),
    createTodoOutlineItem({ id: 't-empty', kind: 'task', text: '', done: false }),
  ]);

  const s2 = addBoardSplitPane(board, '低优池', '主力');
  board = s2.board;
  const split2Id = s2.createdSplit.id;
  board = updateBoardSplitItems(board, split2Id, () => [
    createTodoOutlineItem({ id: 'l1', kind: 'task', text: '低优分栏任务 1', done: false }),
    createTodoOutlineItem({ id: 'l2', kind: 'task', text: '低优分栏任务 2', done: false }),
  ]);
  board = updateBoardSplitMeta(board, split2Id, { priority: 'low' });

  const s3 = addBoardSplitPane(board, '已归档分栏', '主力');
  board = s3.board;
  const split3Id = s3.createdSplit.id;
  board = updateBoardSplitItems(board, split3Id, () => [
    createTodoOutlineItem({ id: 'arc1', kind: 'task', text: '旧任务', done: false }),
  ]);
  board = toggleBoardSplitArchived(board, split3Id, true);

  // Active unfinished non-low tasks = t1 + t2 = 2; excludedLowCount = t3 + l1 + l2 = 3
  const badge1 = computeTodoFilePendingBadge(board);
  assert.equal(badge1.badgeCount, 2);
  assert.equal(badge1.totalRemaining, 5);
  assert.equal(badge1.excludedLowCount, 3);
  assert.equal(badge1.showBadge, true);
  assert.equal(badge1.highestPriority, 'high');

  // Urgent split escalates highestPriority to 'urgent'
  board = updateBoardSplitMeta(board, PRIMARY_TODO_SPLIT_ID, { priority: 'urgent' });
  const badgeUrgent = parseTodoFilePendingBadge(serializeTodoBoard(board));
  assert.ok(badgeUrgent);
  assert.equal(badgeUrgent.badgeCount, 2);
  assert.equal(badgeUrgent.highestPriority, 'urgent');
  assert.equal(badgeUrgent.showBadge, true);

  // Explicit per-file opt-out (`hidePendingBadge: true`) hides badge even when tasks remain
  const hiddenBoard = updateBoardDocumentMeta(board, { hidePendingBadge: true });
  const hiddenParsed = parseTodoFilePendingBadge(serializeTodoBoard(hiddenBoard));
  assert.ok(hiddenParsed);
  assert.equal(hiddenParsed.badgeCount, 0);
  assert.equal(hiddenParsed.totalRemaining, 5);
  assert.equal(hiddenParsed.showBadge, false);
  assert.equal(hiddenParsed.hiddenReason, 'disabled');

  // File-level priority 'low' also hides filename badge
  const lowFileBoard = updateBoardDocumentMeta(board, { priority: 'low' });
  const lowFileParsed = parseTodoFilePendingBadge(serializeTodoBoard(lowFileBoard));
  assert.ok(lowFileParsed);
  assert.equal(lowFileParsed.showBadge, false);
  assert.equal(lowFileParsed.hiddenReason, 'file-low');

  // Non-JSON / broken text returns null safely
  assert.equal(parseTodoFilePendingBadge('{ broken'), null);
});





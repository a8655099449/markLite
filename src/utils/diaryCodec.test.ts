import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMonthCalendarGrid,
  computeDiaryStats,
  countDiaryTextUnits,
  createDiaryEntry,
  createInitialDiaryDocument,
  diaryDocumentToMarkdown,
  diaryEntryToMarkdown,
  extractDiaryImageSources,
  extractDiaryPlainSearchText,
  filterDiaryEntries,
  findOrCreateEntryForDate,
  parseDiaryJson,
  serializeDiaryDocument,
} from './diaryCodec';

test('initial diary document creates today entry and round-trips through JSON', () => {
  const fixedNow = new Date(2026, 4, 18, 21, 35, 0); // 2026-05-18 21:35
  const doc = createInitialDiaryDocument('2026 生活日记.diary', fixedNow);
  assert.equal(doc.format, 'marklite-diary');
  assert.equal(doc.version, 1);
  assert.equal(doc.title, '2026 生活日记');
  assert.equal(doc.entries.length, 1);
  assert.equal(doc.entries[0].date, '2026-05-18');
  assert.equal(doc.entries[0].time, '21:35');

  doc.entries[0].title = '初夏晚风';
  doc.entries[0].content = '今天完成了 MarkLite 日记本的设计与验证。';
  doc.entries[0].mood = 'calm';
  doc.entries[0].weather = 'windy';
  doc.entries[0].location = '杭州';
  doc.entries[0].tags = ['#日常', '开发', '日常'];

  const json = serializeDiaryDocument(doc);
  const parsed = parseDiaryJson(json, '备用名', fixedNow);
  assert.equal(parsed.parseError, null);
  assert.equal(parsed.diary.title, '2026 生活日记');
  assert.equal(parsed.diary.entries.length, 1);
  assert.equal(parsed.diary.entries[0].title, '初夏晚风');
  assert.equal(parsed.diary.entries[0].mood, 'calm');
  assert.equal(parsed.diary.entries[0].weather, 'windy');
  assert.equal(parsed.diary.entries[0].location, '杭州');
  assert.deepEqual(parsed.diary.entries[0].tags, ['日常', '开发']);
});

test('parseDiaryJson handles plain-text fallback and detects broken JSON safely', () => {
  const fixedNow = new Date(2026, 4, 18, 9, 0, 0);
  const plain = parseDiaryJson('# 晨间随笔\n\n喝了一杯手冲咖啡。', '随笔', fixedNow);
  assert.equal(plain.parseError, null);
  assert.equal(plain.diary.entries.length, 1);
  assert.equal(plain.diary.entries[0].title, '晨间随笔');
  assert.equal(plain.diary.entries[0].content, '喝了一杯手冲咖啡。');

  const broken = parseDiaryJson('{ "format": "marklite-diary", broken', '随笔', fixedNow);
  assert.notEqual(broken.parseError, null);
});

test('countDiaryTextUnits counts mixed CJK characters and English words accurately', () => {
  assert.equal(countDiaryTextUnits(''), 0);
  assert.equal(countDiaryTextUnits('今天写下 3 篇 MarkLite 日记'), 9);
  assert.equal(countDiaryTextUnits('Quiet morning coffee'), 3);
});

test('filterDiaryEntries filters by query, tag, mood, and month and prioritizes pinned entries', () => {
  const e1 = createDiaryEntry({
    id: 'e1',
    date: '2026-05-16',
    time: '20:00',
    title: '雨夜读书',
    content: '读完了第三章',
    mood: 'reflective',
    weather: 'rainy',
    tags: ['阅读'],
  });
  const e2 = createDiaryEntry({
    id: 'e2',
    date: '2026-05-15',
    time: '19:30',
    title: '年度复盘',
    content: '整理上半年目标',
    mood: 'focused',
    tags: ['复盘', '阅读'],
    pinned: true,
  });
  const e3 = createDiaryEntry({
    id: 'e3',
    date: '2026-04-28',
    time: '22:10',
    title: '春游西湖',
    content: '阳光很好',
    mood: 'joy',
    tags: ['旅行'],
  });

  const allSorted = filterDiaryEntries([e1, e2, e3], {});
  assert.deepEqual(
    allSorted.map((e) => e.id),
    ['e2', 'e1', 'e3']
  );

  const byTag = filterDiaryEntries([e1, e2, e3], { tag: '阅读' });
  assert.deepEqual(
    byTag.map((e) => e.id),
    ['e2', 'e1']
  );

  const byMood = filterDiaryEntries([e1, e2, e3], { mood: 'joy' });
  assert.deepEqual(
    byMood.map((e) => e.id),
    ['e3']
  );

  const byMonth = filterDiaryEntries([e1, e2, e3], { monthPrefix: '2026-05' });
  assert.deepEqual(
    byMonth.map((e) => e.id),
    ['e2', 'e1']
  );

  const byQuery = filterDiaryEntries([e1, e2, e3], { query: '西湖' });
  assert.deepEqual(
    byQuery.map((e) => e.id),
    ['e3']
  );
});

test('computeDiaryStats and buildMonthCalendarGrid calculate streak, active days, and 42 Monday-first cells', () => {
  const doc = {
    format: 'marklite-diary' as const,
    version: 1 as const,
    title: '测试日记',
    updatedAt: 1000,
    entries: [
      createDiaryEntry({
        id: 'd1',
        date: '2026-05-18',
        content: '今天记录',
        tags: ['生活'],
      }),
      createDiaryEntry({
        id: 'd2',
        date: '2026-05-17',
        content: '昨天记录',
        tags: ['工作'],
      }),
      createDiaryEntry({
        id: 'd3',
        date: '2026-05-16',
        content: '前天记录',
      }),
      createDiaryEntry({
        id: 'd4',
        date: '2026-05-10',
        content: '上周记录',
      }),
    ],
  };

  const stats = computeDiaryStats(doc, '2026-05-18');
  assert.equal(stats.totalEntries, 4);
  assert.equal(stats.activeDays, 4);
  assert.equal(stats.currentStreak, 3);
  assert.deepEqual(stats.tags, ['生活', '工作']);

  // May 2026: 2026-05-01 is Friday -> Monday-first offset = 4 (starts 2026-04-27)
  const grid = buildMonthCalendarGrid(2026, 5, stats.entriesByDate, '2026-05-18');
  assert.equal(grid.length, 42);
  assert.equal(grid[0].dateStr, '2026-04-27');
  assert.equal(grid[0].inCurrentMonth, false);
  const may1 = grid.find((c) => c.dateStr === '2026-05-01');
  assert.ok(may1?.inCurrentMonth);
  const may18 = grid.find((c) => c.dateStr === '2026-05-18');
  assert.equal(may18?.isToday, true);
  assert.equal(may18?.entryCount, 1);
});

test('findOrCreateEntryForDate reuses existing date entry or appends new date entry', () => {
  const fixedNow = new Date(2026, 4, 18, 10, 0, 0);
  const doc = createInitialDiaryDocument('日记', fixedNow);
  const todayId = doc.entries[0].id;

  const existingRes = findOrCreateEntryForDate(doc, '2026-05-18', fixedNow);
  assert.equal(existingRes.created, false);
  assert.equal(existingRes.entryId, todayId);

  const createdRes = findOrCreateEntryForDate(doc, '2026-05-12', fixedNow);
  assert.equal(createdRes.created, true);
  assert.equal(createdRes.diary.entries.length, 2);
  assert.ok(createdRes.diary.entries.some((e) => e.date === '2026-05-12'));
});

test('extractDiaryImageSources, extractDiaryPlainSearchText, and Markdown export work cleanly', () => {
  const entry = createDiaryEntry({
    id: 'm1',
    date: '2026-05-18',
    time: '21:15',
    title: '湖畔散步',
    content: '傍晚沿着湖边走了五公里。',
    mood: 'joy',
    weather: 'sunny',
    location: '西湖',
    tags: ['散步', '夏天'],
    images: [{ id: 'img1', src: './assets/lake.png', alt: '湖面夕阳' }],
  });
  const doc = {
    format: 'marklite-diary' as const,
    version: 1 as const,
    title: '生活手记',
    entries: [entry],
    updatedAt: 2000,
  };
  const json = serializeDiaryDocument(doc);
  assert.deepEqual(extractDiaryImageSources(json), ['./assets/lake.png']);

  const searchText = extractDiaryPlainSearchText(json);
  assert.ok(searchText.includes('湖畔散步'));
  assert.ok(searchText.includes('西湖'));

  const entryMd = diaryEntryToMarkdown(entry, false);
  assert.ok(entryMd.includes('## 2026-05-18 周一 · 湖畔散步'));
  assert.ok(entryMd.includes('> 21:15 · 晴 · 愉悦 · 西湖 · #散步 #夏天'));
  assert.ok(entryMd.includes('![湖面夕阳](./assets/lake.png)'));

  const fullMd = diaryDocumentToMarkdown(doc, false);
  assert.ok(fullMd.startsWith('# 生活手记\n'));
  assert.ok(fullMd.includes('傍晚沿着湖边走了五公里。'));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDailyMonthGrid,
  carryPlansToDate,
  computeDayHours,
  computeRangeSummary,
  computeYearMonthBadges,
  createEmptyDailyDocument,
  exportRangeToCsv,
  findCarryablePreviousPlans,
  formatRangeReportMarkdown,
  formatSingleDayReportText,
  getWeekDates,
  parseDailyDocument,
  serializeDailyDocument,
  upsertDayRecord,
} from './dailyCodec';

test('parseDailyDocument & serializeDailyDocument round-trip cleanly and prune empty days', () => {
  let doc = createEmptyDailyDocument('2026 工作日报');
  doc = upsertDayRecord(doc, '2026-12-28', (cur) => ({
    ...cur,
    done: [
      { id: 'd1', project: 'MarkLite', text: '新增 .launch 项目启动台', hours: 4.5, status: 'done' },
      { id: 'd2', project: 'yeshe.booking', text: '排查小程序 Less 远程字体 502', hours: 1.5, status: 'done' },
    ],
    plans: [{ id: 'p1', project: 'MarkLite', text: '实现 .daily 日报总面板' }],
    blockers: '等待 CI 发包',
  }));
  // Empty day should be omitted automatically
  doc = upsertDayRecord(doc, '2026-12-27', (cur) => cur);

  const json = serializeDailyDocument(doc);
  const parsed = parseDailyDocument(json);
  assert.equal(parsed.parseError, null);
  assert.equal(parsed.doc.title, '2026 工作日报');
  assert.equal(Object.keys(parsed.doc.days).length, 1);
  assert.equal(computeDayHours(parsed.doc.days['2026-12-28']), 6);
  assert.equal(parsed.doc.projects.length, 2);

  const bad = parseDailyDocument('{broken json');
  assert.ok(bad.parseError);
});

test('hours floating-point precision, cross-month week range, and month grid work accurately', () => {
  let doc = createEmptyDailyDocument('2026 工作日报');
  // Cross-month week: 2026-12-28 (Mon) .. 2027-01-03 (Sun)
  const weekDates = getWeekDates('2026-12-30');
  assert.equal(weekDates[0], '2026-12-28');
  assert.equal(weekDates[6], '2027-01-03');

  doc = upsertDayRecord(doc, '2026-12-28', (cur) => ({
    ...cur,
    done: [
      { id: 'a', project: 'MarkLite', text: '任务 A', hours: 0.1, status: 'done' },
      { id: 'b', project: 'MarkLite', text: '任务 B', hours: 0.2, status: 'done' },
    ],
  }));
  doc = upsertDayRecord(doc, '2027-01-02', (cur) => ({
    ...cur,
    done: [{ id: 'c', project: 'ys-workplace', text: '任务 C', hours: 2.5, status: 'wip' }],
  }));

  assert.equal(computeDayHours(doc.days['2026-12-28']), 0.3);

  const weekSummary = computeRangeSummary(doc, weekDates[0], weekDates[6]);
  assert.equal(weekSummary.activeDays, 2);
  assert.equal(weekSummary.totalHours, 2.8);
  assert.equal(weekSummary.byProject[0].project, 'ys-workplace');
  assert.equal(weekSummary.byProject[1].hours, 0.3);

  const badges2026 = computeYearMonthBadges(doc, 2026);
  assert.equal(badges2026[11].activeDays, 1);
  assert.equal(badges2026[11].totalHours, 0.3);

  const grid = buildDailyMonthGrid(doc, 2026, 12, '2026-12-28');
  assert.ok(grid.length === 35 || grid.length === 42);
  const dec28 = grid.find((c) => c.date === '2026-12-28');
  assert.ok(dec28);
  assert.equal(dec28?.isToday, true);
  assert.equal(dec28?.hours, 0.3);
});

test('carryPlansToDate prevents duplicate carry-over and exports clean reports & CSV', () => {
  let doc = createEmptyDailyDocument('2026 工作日报');
  doc = upsertDayRecord(doc, '2026-12-27', (cur) => ({
    ...cur,
    plans: [{ id: 'pl-1', project: 'MarkLite', text: '完成日报三视图' }],
  }));

  const carryable = findCarryablePreviousPlans(doc, '2026-12-28');
  assert.ok(carryable);
  assert.equal(carryable?.sourceDate, '2026-12-27');
  assert.equal(carryable?.plans.length, 1);

  doc = carryPlansToDate(doc, '2026-12-28', carryable!.plans);
  assert.equal(doc.days['2026-12-28'].done.length, 1);
  assert.equal(doc.days['2026-12-28'].done[0].status, 'wip');

  // Re-running carry-over must be idempotent
  assert.equal(findCarryablePreviousPlans(doc, '2026-12-28'), null);
  doc = carryPlansToDate(doc, '2026-12-28', carryable!.plans);
  assert.equal(doc.days['2026-12-28'].done.length, 1);

  const dayText = formatSingleDayReportText(doc.days['2026-12-28'], '2026-12-28');
  assert.ok(dayText.includes('【今日完成】'));
  assert.ok(dayText.includes('完成日报三视图'));

  const weekMd = formatRangeReportMarkdown(doc, '2026-12-28', '2027-01-03', '本周周报', 'project');
  assert.ok(weekMd.includes('## MarkLite'));

  const csv = exportRangeToCsv(doc, '2026-12-28', '2027-01-03');
  assert.ok(csv.startsWith('日期,星期,项目,事项,状态,工时(h)'));
  assert.ok(csv.includes('完成日报三视图'));
});

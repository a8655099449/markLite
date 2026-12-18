import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearDocumentSearchTextCache,
  computeNumericStats,
  convertJsonToYaml,
  countLogLevels,
  detectLogLineLevel,
  evaluateSheetFormula,
  filterLogLines,
  parseClipboardGrid,
  searchOpenDocumentClean,
  setDocumentSearchTextCache,
  sortSheetRows,
  validateJsonWithLocation,
} from './multiFormatUtils';
import {
  clearInMemoryBinaryCache,
  getInMemoryBinaryCacheStats,
  loadPdfBytesForDoc,
  loadReadingProgress,
  MAX_IN_MEMORY_BINARIES_PER_KIND,
  savePdfBytesForDoc,
  saveReadingProgress,
} from './docBinaryStore';
import { serializeWorkbookState } from './sheetCodec';

test('evaluateSheetFormula computes aggregates, arithmetic, nested formulas, and error guards', () => {
  const rows = [
    ['项目', '数值', '备注'],
    ['A', '10', '=B2*2'],
    ['B', '20', '=(B2+B3)/2'],
    ['C', '30', '=SUM(B2:B4)/3'],
    ['汇总', '=SUM(B2:B4)', '=AVG(B2:B4)'],
    ['极值', '=MIN(B2:B4)', '=MAX(B2:B4)'],
    ['计数', '=COUNT(B2:B4)', '=B2/0'],
    ['自环', '=B8', '=C8+1'],
  ];

  assert.equal(evaluateSheetFormula('普通文本', rows, 0, 0), '普通文本');
  assert.equal(evaluateSheetFormula('=SUM(B2:B4)', rows, 4, 1), '60');
  assert.equal(evaluateSheetFormula('=AVG(B2:B4)', rows, 4, 2), '20');
  assert.equal(evaluateSheetFormula('=AVERAGE(B2:B4)', rows, 4, 2), '20');
  assert.equal(evaluateSheetFormula('=MIN(B2:B4)', rows, 5, 1), '10');
  assert.equal(evaluateSheetFormula('=MAX(B2:B4)', rows, 5, 2), '30');
  assert.equal(evaluateSheetFormula('=COUNT(B2:B4)', rows, 6, 1), '3');
  assert.equal(evaluateSheetFormula('=B2*2', rows, 1, 2), '20');
  assert.equal(evaluateSheetFormula('=(B2+B3)/2', rows, 2, 2), '15');
  assert.equal(evaluateSheetFormula('=SUM(B2:B4)/3', rows, 3, 2), '20');
  assert.equal(evaluateSheetFormula('=B2/0', rows, 6, 2), '#DIV/0!');
  assert.equal(evaluateSheetFormula('=B8', rows, 7, 1), '#CYCLE!');
  assert.equal(evaluateSheetFormula('=SUM(B2:B8)', rows, 7, 1), '#CYCLE!');
});

test('computeNumericStats, sortSheetRows, and parseClipboardGrid handle real-world data', () => {
  const stats = computeNumericStats(['10', '20,000', '50%', '非数字', '']);
  assert.equal(stats.count, 3);
  assert.equal(stats.sum, 20010.5);
  assert.equal(stats.min, 0.5);
  assert.equal(stats.max, 20000);

  const rows = [
    ['名称', '金额'],
    ['香蕉', '100'],
    ['苹果', '25'],
    ['空行', ''],
    ['樱桃', '8'],
  ];
  const asc = sortSheetRows(rows, 1, 'asc');
  assert.deepEqual(
    asc.map((r) => r[0]),
    ['名称', '樱桃', '苹果', '香蕉', '空行']
  );
  const desc = sortSheetRows(rows, 1, 'desc');
  assert.deepEqual(
    desc.map((r) => r[0]),
    ['名称', '香蕉', '苹果', '樱桃', '空行']
  );

  const tsv = 'A\tB\r\n1\t"hello\tworld"\r\n2\t3\r\n';
  assert.deepEqual(parseClipboardGrid(tsv), [
    ['A', 'B'],
    ['1', 'hello\tworld'],
    ['2', '3'],
  ]);

  const multiLine = '第一行\n第二行\n第三行';
  assert.deepEqual(parseClipboardGrid(multiLine), [['第一行'], ['第二行'], ['第三行']]);
});

test('JSON validation reports line/column and JSON->YAML produces clean output', () => {
  assert.deepEqual(validateJsonWithLocation('{"name":"MarkLite","ok":true}'), { valid: true });

  const broken = '{\n  "a": 1,\n  "b": \n}';
  const res = validateJsonWithLocation(broken);
  assert.equal(res.valid, false);
  assert.ok(typeof res.errorMessage === 'string' && res.errorMessage.length > 0);
  if (res.line !== undefined) {
    assert.ok(res.line >= 3);
  }

  const yaml = convertJsonToYaml(
    JSON.stringify({
      app: 'MarkLite',
      version: 4,
      enabled: true,
      tags: ['markdown', 'sheet'],
      nested: { host: 'localhost:3000', emptyList: [] },
    })
  );
  assert.match(yaml, /^app: MarkLite/m);
  assert.match(yaml, /version: 4/);
  assert.match(yaml, /enabled: true/);
  assert.match(yaml, /tags:\n  - markdown\n  - sheet/);
  assert.match(yaml, /host: localhost:3000|host: "localhost:3000"/);
  assert.match(yaml, /emptyList: \[\]/);
});

test('log level detection, counting, and filtering work accurately', () => {
  const sampleLog = [
    '2026-05-01 10:00:00 [INFO] Server booted on port 3000',
    '2026-05-01 10:01:02 [WARN] Slow query detected (420ms)',
    '2026-05-01 10:02:15 [ERROR] Failed to connect database timeout',
    '2026-05-01 10:02:18 [DEBUG] Retrying connection #1',
    'plain note without level',
  ].join('\n');

  assert.equal(detectLogLineLevel(sampleLog.split('\n')[0]), 'INFO');
  assert.equal(detectLogLineLevel(sampleLog.split('\n')[2]), 'ERROR');

  const counts = countLogLevels(sampleLog);
  assert.equal(counts.total, 5);
  assert.equal(counts.INFO, 1);
  assert.equal(counts.WARN, 1);
  assert.equal(counts.ERROR, 1);
  assert.equal(counts.DEBUG, 1);
  assert.equal(counts.OTHER, 1);

  const errHits = filterLogLines(sampleLog, 'ERROR', 'timeout');
  assert.equal(errHits.length, 1);
  assert.equal(errHits[0].lineNumber, 3);
});

test('searchOpenDocumentClean searches cleanly across Word, Sheet, PDF, and EPUB', () => {
  const opts = { caseSensitive: false, wholeWord: false, useRegex: false };

  // 1. Word (.docx): must NOT match HTML tag names/attributes like "span" or "color"
  const wordDoc = {
    id: 'doc-word',
    title: 'report.docx',
    docKind: 'docx' as const,
    content: '<p><span style="color:red">季度营收增长显著</span></p><p>第二段结论</p>',
  };
  assert.equal(searchOpenDocumentClean(wordDoc, 'span', opts).totalMatches, 0);
  const wordRes = searchOpenDocumentClean(wordDoc, '营收', opts);
  assert.equal(wordRes.totalMatches, 1);
  assert.equal(wordRes.hits[0].locationLabel, '第 1 段');

  // 2. Sheet (.xlsx): returns SheetName!Coord and matches evaluated formula result
  const sheetContent = serializeWorkbookState({
    format: 'xlsx',
    activeSheetIndex: 0,
    sheets: [
      {
        id: 'sheet-1',
        name: '财务表',
        rows: [
          ['项目', '金额'],
          ['收入', '120'],
          ['补贴', '80'],
          ['合计', '=SUM(B2:B3)'],
        ],
      },
    ],
  });
  const sheetDoc = {
    id: 'doc-sheet',
    title: 'budget.xlsx',
    docKind: 'sheet' as const,
    content: sheetContent,
  };
  const sheetRes = searchOpenDocumentClean(sheetDoc, '200', opts);
  assert.equal(sheetRes.totalMatches, 1);
  assert.equal(sheetRes.hits[0].locationLabel, '财务表!B4');
  assert.equal(sheetRes.hits[0].sheetRow, 3);
  assert.equal(sheetRes.hits[0].sheetCol, 1);

  // 3. PDF & EPUB cached text search
  setDocumentSearchTextCache('doc-pdf', [
    { label: '第 1 页', text: 'MarkLite 轻量编辑器概览', pageNumber: 1 },
    { label: '第 5 页', text: '这里介绍分布式存储架构细节', pageNumber: 5 },
  ]);
  const pdfRes = searchOpenDocumentClean(
    { id: 'doc-pdf', title: 'arch.pdf', docKind: 'pdf', content: '' },
    '分布式存储',
    opts
  );
  assert.equal(pdfRes.totalMatches, 1);
  assert.equal(pdfRes.hits[0].pageNumber, 5);
  assert.equal(pdfRes.hits[0].locationLabel, '第 5 页');

  setDocumentSearchTextCache('doc-epub', [
    { label: '第 2 章 · 深入原理', text: '索引缓存让电子书全文检索更快', chapterIndex: 1 },
  ]);
  const epubRes = searchOpenDocumentClean(
    { id: 'doc-epub', title: 'book.epub', docKind: 'epub', content: '' },
    '全文检索',
    opts
  );
  assert.equal(epubRes.totalMatches, 1);
  assert.equal(epubRes.hits[0].chapterIndex, 1);
  clearDocumentSearchTextCache();
});

test('docBinaryStore bounds in-memory binary LRU cache and persists reading progress', async () => {
  clearInMemoryBinaryCache();
  for (let i = 1; i <= 6; i++) {
    await savePdfBytesForDoc(`pdf-${i}`, new Uint8Array([i]));
  }
  const stats = getInMemoryBinaryCacheStats();
  assert.equal(stats.pdf, MAX_IN_MEMORY_BINARIES_PER_KIND);

  // Oldest entries (pdf-1, pdf-2) were evicted from memory (and Node has no IndexedDB)
  assert.equal(await loadPdfBytesForDoc('pdf-1'), null);
  const newest = await loadPdfBytesForDoc('pdf-6');
  assert.ok(newest && newest[0] === 6);

  await saveReadingProgress('doc-book-1', {
    chapterIndex: 3,
    scrollRatio: 0.42,
    fontSize: 18,
    twoColumn: true,
  });
  const prog = await loadReadingProgress('doc-book-1');
  assert.ok(prog);
  assert.equal(prog.chapterIndex, 3);
  assert.equal(prog.fontSize, 18);
  assert.equal(prog.twoColumn, true);

  clearInMemoryBinaryCache();
});

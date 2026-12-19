import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatMarkdownDocument,
  getDisplayWidth,
  summarizeFormatStats,
} from './markdownFormat';

test('formatMarkdownDocument normalizes headings, lists, blockquotes, rules, and blank lines', () => {
  const messy = [
    '#标题一 ##',
    '正文行   ',
    '',
    '',
    '',
    '##二级标题',
    '* 第一项',
    '+ 第二项',
    '-[X]已完成',
    '1. 第一步',
    '9. 第二步',
    '3. 第三步',
    '>引用文字',
    '***',
    '',
    '',
  ].join('\r\n');

  const res = formatMarkdownDocument(messy);
  assert.equal(res.changed, true);
  assert.equal(
    res.formatted,
    [
      '# 标题一',
      '',
      '正文行',
      '',
      '## 二级标题',
      '',
      '- 第一项',
      '- 第二项',
      '- [x] 已完成',
      '1. 第一步',
      '2. 第二步',
      '3. 第三步',
      '> 引用文字',
      '---',
      '',
    ].join('\n')
  );
  assert.ok(res.stats.headingsFixed >= 2);
  assert.ok(res.stats.listsFixed >= 4);
  assert.ok(res.stats.quotesFixed >= 1);
  assert.ok(res.stats.rulesNormalized >= 1);
  assert.ok(summarizeFormatStats(res.stats).startsWith('已整理：'));

  // Idempotence: formatting again yields no further changes
  const second = formatMarkdownDocument(res.formatted);
  assert.equal(second.changed, false);
  assert.equal(second.formatted, res.formatted);
});

test('formatMarkdownDocument preserves frontmatter, fenced code, math blocks, URLs, and WikiLinks', () => {
  const protectedDoc = [
    '---',
    'title:测试文档',
    'tags: [a,b]',
    '---',
    '',
    '# 标题',
    '',
    '```ts',
    'const x = "#notHeading";',
    '* keep   trailing   ',
    '```',
    '',
    '$$',
    'E=mc^2',
    '$$',
    '',
    '行内代码`使用Markdown`和链接[文档](https://example.com/使用测试)与[[双向链接]]以及$a+b$保持原样。',
    '',
  ].join('\n');

  const res = formatMarkdownDocument(protectedDoc, { panguSpacing: true });
  assert.ok(res.formatted.includes('title:测试文档'));
  assert.ok(res.formatted.includes('const x = "#notHeading";'));
  assert.ok(res.formatted.includes('* keep   trailing   '));
  assert.ok(res.formatted.includes('E=mc^2'));
  assert.ok(res.formatted.includes('`使用Markdown`'));
  assert.ok(res.formatted.includes('(https://example.com/使用测试)'));
  assert.ok(res.formatted.includes('[[双向链接]]'));
  assert.ok(res.formatted.includes('$a+b$'));
  assert.ok(res.formatted.includes('行内代码 `使用Markdown`') === false);
});

test('formatMarkdownDocument aligns GFM tables with CJK display widths and keeps inline code pipes', () => {
  assert.equal(getDisplayWidth('中文ab'), 6);
  const raw = [
    '| 名称 | 说明 | 体积 |',
    '|:---|:---:|---:|',
    '| MarkLite | 轻量编辑器 | 1.4MB |',
    '| A | 支持 `a\\|b` 符号 | 10KB |',
    '',
  ].join('\n');

  const res = formatMarkdownDocument(raw, { alignTables: true });
  assert.equal(res.changed, true);
  assert.equal(res.stats.tablesAligned, 1);

  const lines = res.formatted.trimEnd().split('\n');
  assert.equal(lines.length, 4);
  const widths = lines.map((l) => getDisplayWidth(l));
  assert.equal(new Set(widths).size, 1, `expected equal visual widths, got ${widths}`);

  const second = formatMarkdownDocument(res.formatted, { alignTables: true });
  assert.equal(second.changed, false);
});

test('formatMarkdownDocument applies pangu spacing only when enabled', () => {
  const sample = '使用MarkLite写100字Markdown文档。\n';
  const withoutPangu = formatMarkdownDocument(sample, { panguSpacing: false });
  assert.equal(withoutPangu.formatted, sample);

  const withPangu = formatMarkdownDocument(sample, { panguSpacing: true });
  assert.equal(withPangu.formatted, '使用 MarkLite 写 100 字 Markdown 文档。\n');
  assert.ok(withPangu.stats.panguSpacesAdded >= 4);
});

test('formatMarkdownDocument keeps emphasis lines and negative numbers intact', () => {
  const sample = '**重点提示**：不要误拆星号。\n*斜体内容*也保持不变。\n-10 摄氏度\n';
  const res = formatMarkdownDocument(sample);
  assert.equal(res.formatted, sample);
  assert.equal(res.changed, false);
});

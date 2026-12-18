import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyFormatAction,
  calculateStats,
  exportStandaloneHtml,
  extractHeadings,
  handleSmartEnter,
  parseInlineTokens,
  parseMarkdownBlocks,
  replaceBlockLines,
  sanitizeUrl,
  toggleTaskAtLine,
} from './markdown';

test('parseMarkdownBlocks parses headings, paragraphs, code blocks, lists, and tables', () => {
  const md = [
    '# 极简编辑器',
    '',
    '支持 **加粗** 与 `行内代码` 以及 [链接](https://example.com)。',
    '',
    '- [ ] 完成预览模式',
    '- [x] 完成源代码模式',
    '',
    '| 模式 | 特点 |',
    '| :--- | :---: |',
    '| 直接预览 | 即点即改 |',
    '',
    '```ts',
    'const size = 1.6;',
    '```',
  ].join('\n');

  const blocks = parseMarkdownBlocks(md);
  assert.equal(blocks.length, 5);
  assert.equal(blocks[0].type, 'heading');
  assert.equal(blocks[1].type, 'paragraph');
  assert.equal(blocks[2].type, 'list');
  if (blocks[2].type === 'list') {
    assert.equal(blocks[2].items.length, 2);
    assert.equal(blocks[2].items[0].isTask, true);
    assert.equal(blocks[2].items[0].checked, false);
    assert.equal(blocks[2].items[1].checked, true);
  }
  assert.equal(blocks[3].type, 'table');
  if (blocks[3].type === 'table') {
    assert.deepEqual(blocks[3].alignments, ['left', 'center']);
    assert.equal(blocks[3].rows.length, 1);
  }
  assert.equal(blocks[4].type, 'code');
  if (blocks[4].type === 'code') {
    assert.equal(blocks[4].language, 'ts');
    assert.equal(blocks[4].code, 'const size = 1.6;');
  }
});

test('toggleTaskAtLine toggles unchecked and checked tasks accurately', () => {
  const md = '- [ ] 第一项\n- [x] 第二项';
  const afterFirst = toggleTaskAtLine(md, 0);
  assert.equal(afterFirst, '- [x] 第一项\n- [x] 第二项');
  const afterSecond = toggleTaskAtLine(afterFirst, 1);
  assert.equal(afterSecond, '- [x] 第一项\n- [ ] 第二项');
});

test('replaceBlockLines updates specific multi-line block in Direct Preview inline editing', () => {
  const md = '# 标题\n\n第一段第一行\n第一段第二行\n\n## 结尾';
  const updated = replaceBlockLines(md, 2, 3, '修改后的段落内容');
  assert.equal(updated, '# 标题\n\n修改后的段落内容\n\n## 结尾');
});

test('calculateStats counts CJK characters, English words, and task progress accurately', () => {
  const md = '# 你好 World\n- [x] Task one\n- [ ] 任务二';
  const stats = calculateStats(md);
  assert.equal(stats.cjkChars, 5); // 你好任务二
  assert.equal(stats.latinWords, 3); // World, Task, one
  assert.equal(stats.totalUnits, 8);
  assert.equal(stats.taskTotal, 2);
  assert.equal(stats.taskDone, 1);
});

test('extractHeadings returns hierarchical outline items with 1-based line numbers', () => {
  const md = '# 概览\n正文\n## 三种模式\n### 双屏对照';
  const headings = extractHeadings(md);
  assert.equal(headings.length, 3);
  assert.equal(headings[0].level, 1);
  assert.equal(headings[0].text, '概览');
  assert.equal(headings[0].line, 1);
  assert.equal(headings[1].level, 2);
  assert.equal(headings[1].line, 3);
  assert.equal(headings[2].level, 3);
});

test('applyFormatAction wraps and unwraps bold formatting cleanly', () => {
  const wrapped = applyFormatAction('极简编辑器', 0, 2, 'bold');
  assert.equal(wrapped.value, '**极简**编辑器');
  const unwrapped = applyFormatAction(wrapped.value, 0, 6, 'bold');
  assert.equal(unwrapped.value, '极简编辑器');
});

test('handleSmartEnter continues task lists and exits on empty item', () => {
  const cont = handleSmartEnter('- [ ] 写文档', 9);
  assert.ok(cont);
  assert.equal(cont.value, '- [ ] 写文档\n- [ ] ');

  const exit = handleSmartEnter('- [ ] ', 6);
  assert.ok(exit);
  assert.equal(exit.value, '\n');
});

test('sanitizeUrl and exportStandaloneHtml prevent XSS and javascript: URLs', () => {
  assert.equal(sanitizeUrl('javascript:alert(1)'), '#');
  const tokens = parseInlineTokens('[危险](javascript:alert(1)) <script>alert(1)</script>');
  assert.equal(tokens[0].type, 'link');
  if (tokens[0].type === 'link') {
    assert.equal(tokens[0].href, '#');
  }
  const html = exportStandaloneHtml('<script>x</script>', '# <img src=x onerror=alert(1)>');
  assert.ok(!html.includes('<script>x</script>'));
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
});

test('typing incomplete headings like "#", "##", "## ", "###   " never hangs and parses cleanly', () => {
  for (const input of ['#', '# ', '##', '## ', '###   ', '###### ', '#hashtag', '正文\n## \n下一段']) {
    const blocks = parseMarkdownBlocks(input);
    assert.ok(blocks.length >= 1);
  }
  const emptyH2 = parseMarkdownBlocks('## ');
  assert.equal(emptyH2.length, 1);
  assert.equal(emptyH2[0].type, 'heading');
  if (emptyH2[0].type === 'heading') {
    assert.equal(emptyH2[0].level, 2);
    assert.equal(emptyH2[0].text, '');
  }
  // Empty heading should not pollute outline
  assert.equal(extractHeadings('## ').length, 0);
});

test('character-by-character incremental typing across all Markdown syntax completes instantaneously', () => {
  const fullDoc = [
    '# 一级标题',
    '## ',
    '## 二级标题',
    '### 三级 #',
    '> 引用',
    '> ',
    '- ',
    '- [ ] ',
    '- [x] 完成',
    '1. ',
    '---',
    '| A | B |',
    '| --- | --- |',
    '| 1 | 2 |',
    '```ts',
    'const x = 1;',
    '```',
  ].join('\n');

  for (let k = 0; k <= fullDoc.length; k++) {
    const slice = fullDoc.slice(0, k);
    const blocks = parseMarkdownBlocks(slice);
    assert.ok(Array.isArray(blocks));
  }
});

test('image assets resolve asset:// URIs safely, block svg/html data URIs, and embed in HTML export', async () => {
  const { insertImageMarkdown, resolveImageSrc } = await import('./markdown');
  const samplePng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const assets = { 'img-demo': samplePng };

  assert.equal(resolveImageSrc('asset://img-demo', assets), samplePng);
  assert.equal(resolveImageSrc('asset://missing', assets), '');
  assert.equal(sanitizeUrl('data:image/svg+xml;base64,PHN2Zz4='), '#');
  assert.equal(sanitizeUrl(samplePng), samplePng);

  const inserted = insertImageMarkdown('# 标题\n正文', 7, 7, '示意图', 'asset://img-demo');
  assert.equal(inserted.value, '# 标题\n正文\n![示意图](asset://img-demo)\n');

  const exported = exportStandaloneHtml('图文测试', inserted.value, assets);
  assert.ok(exported.includes(`src="${samplePng}"`));
  assert.ok(exported.includes('alt="示意图"'));
});

test('local relative image paths resolve per document filePath and extractImageSources collects all image refs', async () => {
  const { extractImageSources, resolveImageSrc } = await import('./markdown');
  const samplePng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const assets = {
    'D:\\Notes\\docA.md::images/pic.png': samplePng,
  };

  assert.equal(
    resolveImageSrc('images/pic.png', assets, 'D:\\Notes\\docA.md'),
    samplePng
  );
  assert.equal(
    resolveImageSrc('images/pic.png', assets, 'D:\\Notes\\docB.md'),
    'images/pic.png'
  );

  const md = '# 标题\n\n![a](images/pic.png)\n\n- 列表图 ![b](D:/Custom/b.webp)\n';
  assert.deepEqual(extractImageSources(md), ['images/pic.png', 'D:/Custom/b.webp']);
});



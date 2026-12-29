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

test('findTextMatches, replaceTextMatch, and replaceAllTextMatches handle case sensitivity and empty queries', async () => {
  const { findTextMatches, replaceAllTextMatches, replaceTextMatch } = await import('./markdown');
  const src = 'MarkLite is lite and MARKLITE works.';

  const insensitive = findTextMatches(src, 'marklite');
  assert.equal(insensitive.length, 2);
  assert.deepEqual(insensitive[0], { start: 0, end: 8 });
  assert.deepEqual(insensitive[1], { start: 21, end: 29 });

  const sensitive = findTextMatches(src, 'MarkLite', { caseSensitive: true });
  assert.equal(sensitive.length, 1);
  assert.deepEqual(sensitive[0], { start: 0, end: 8 });

  assert.deepEqual(findTextMatches(src, ''), []);

  const one = replaceTextMatch(src, insensitive[0], 'Editor');
  assert.equal(one.value, 'Editor is lite and MARKLITE works.');
  assert.equal(one.selectionStart, 6);

  const all = replaceAllTextMatches(src, 'marklite', 'ML', { caseSensitive: false });
  assert.equal(all.count, 2);
  assert.equal(all.value, 'ML is lite and ML works.');
});

test('indentLines indents and outdents single and multi-line selections cleanly', async () => {
  const { indentLines } = await import('./markdown');

  const single = indentLines('hello', 2, 2, false);
  assert.equal(single.value, 'he  llo');
  assert.equal(single.selectionStart, 4);

  const doc = '- item 1\n- item 2\n- item 3';
  const indented = indentLines(doc, 2, 14, false);
  assert.equal(indented.value, '  - item 1\n  - item 2\n- item 3');

  const outdented = indentLines(indented.value, indented.selectionStart, indented.selectionEnd, true);
  assert.equal(outdented.value, doc);
});

test('exportRichTextHtml renders safe semantic HTML with inline formatting', async () => {
  const { exportRichTextHtml } = await import('./markdown');
  const html = exportRichTextHtml('# 标题\n\n> 引用\n\n| A | B |\n| :--- | ---: |\n| 1 | [x](javascript:alert(1)) |');
  assert.ok(html.includes('<h1>标题</h1>'));
  assert.ok(html.includes('<blockquote'));
  assert.ok(html.includes('<table'));
  assert.ok(!html.includes('javascript:'));
});

test('YAML frontmatter parses at document start and omits raw YAML in exported HTML', async () => {
  const md = '---\ntitle: 测试文档\ntags: demo\n---\n\n# 正文标题';
  const blocks = parseMarkdownBlocks(md);
  assert.equal(blocks[0]?.type, 'frontmatter');
  if (blocks[0]?.type === 'frontmatter') {
    assert.deepEqual(blocks[0].entries, [
      { key: 'title', value: '测试文档' },
      { key: 'tags', value: 'demo' },
    ]);
  }
  assert.equal(blocks[1]?.type, 'heading');

  const html = exportStandaloneHtml('测试', md);
  assert.ok(html.includes('正文标题'));
  assert.ok(!html.includes('tags: demo'));
});

test('buildListTree nests mixed ordered and unordered lists cleanly', async () => {
  const { buildListTree } = await import('./markdown');
  const md = '- 外层无序\n  1. 内层有序A\n  2. 内层有序B\n- 外层第二';
  const blocks = parseMarkdownBlocks(md);
  assert.equal(blocks[0]?.type, 'list');
  if (blocks[0]?.type === 'list') {
    const tree = buildListTree(blocks[0].items);
    assert.equal(tree.length, 1);
    assert.equal(tree[0].ordered, false);
    assert.equal(tree[0].nodes.length, 2);
    assert.equal(tree[0].nodes[0].children.length, 1);
    assert.equal(tree[0].nodes[0].children[0].ordered, true);
    assert.equal(tree[0].nodes[0].children[0].nodes.length, 2);
  }
});

test('table row/col helpers and cell Tab navigation work accurately', async () => {
  const { appendTableColumn, appendTableRow, navigateTableCell } = await import('./markdown');
  const tbl = '| A | B |\n| :--- | :--- |\n| 1 | 2 |';

  const withRow = appendTableRow(tbl, 0, 2);
  assert.equal(withRow.split('\n').length, 4);

  const withCol = appendTableColumn(tbl, 0, 2);
  assert.ok(withCol.includes('| A | B | 新列 |'));

  const jump = navigateTableCell(tbl, 2, false);
  assert.ok(jump !== null);
  if (jump) {
    assert.equal(tbl.slice(jump.selectionStart, jump.selectionEnd), 'B');
  }
});

test('resolveRelativeMarkdownPath handles Windows and POSIX relative paths', async () => {
  const { isRelativeMarkdownHref, resolveRelativeMarkdownPath } = await import('./markdown');
  assert.equal(isRelativeMarkdownHref('./next.md'), true);
  assert.equal(isRelativeMarkdownHref('https://example.com/a.md'), false);
  assert.equal(isRelativeMarkdownHref('#heading'), false);

  assert.equal(
    resolveRelativeMarkdownPath('D:\\Notes\\guide\\intro.md', '../chapter2.md'),
    'D:\\Notes\\chapter2.md'
  );
  assert.equal(
    resolveRelativeMarkdownPath('/home/user/docs/a.md', './sub/b.md'),
    '/home/user/docs/sub/b.md'
  );
});

test('deriveDocumentFileStem prefers first meaningful heading for untitled drafts', async () => {
  const { deriveDocumentFileStem } = await import('./markdown');
  assert.equal(deriveDocumentFileStem('新文稿', '# 项目周报: Q4/总结\n\n内容'), '项目周报_ Q4_总结');
  assert.equal(deriveDocumentFileStem('自定义名称', '# 其他标题\n\n内容'), '自定义名称');
  assert.equal(deriveDocumentFileStem('新文稿 2', '# 新文稿 2\n\n正文'), '新文稿 2');
});

test('GFM Callout, details collapsible block, and footnotes parse and export cleanly', () => {
  const md = [
    '> [!WARNING] 注意事项',
    '> 请先备份本地文件。',
    '',
    '<details>',
    '<summary>展开查看日志</summary>',
    '第一行详情',
    '</details>',
    '',
    '这是带脚注的句子[^1]。',
    '',
    '[^1]: 脚注说明内容',
  ].join('\n');

  const blocks = parseMarkdownBlocks(md);
  assert.equal(blocks[0]?.type, 'callout');
  if (blocks[0]?.type === 'callout') {
    assert.equal(blocks[0].variant, 'warning');
    assert.equal(blocks[0].title, '注意事项');
  }
  assert.equal(blocks[1]?.type, 'details');
  if (blocks[1]?.type === 'details') {
    assert.equal(blocks[1].summary, '展开查看日志');
    assert.equal(blocks[1].paragraphs.length, 1);
  }
  assert.equal(blocks[2]?.type, 'paragraph');
  assert.equal(blocks[3]?.type, 'footnoteDef');
  if (blocks[3]?.type === 'footnoteDef') {
    assert.equal(blocks[3].footnoteId, '1');
  }

  const inline = parseInlineTokens('参考说明[^ref-1] 与 $E=mc^2$');
  assert.ok(inline.some((t) => t.type === 'footnoteRef' && t.id === 'ref-1'));
  assert.ok(inline.some((t) => t.type === 'math' && t.value === 'E=mc^2'));

  const html = exportStandaloneHtml('技术文档', md);
  assert.ok(html.includes('callout-warning'));
  assert.ok(html.includes('<details><summary>展开查看日志</summary>'));
  assert.ok(html.includes('id="fn-1"'));
});

test('offline LaTeX math AST and Mermaid diagram parser handle core syntax', async () => {
  const { parseLatexToMathAst } = await import('./mathRender');
  const { parseMermaidLight } = await import('./mermaidLight');

  const ast = parseLatexToMathAst('\\frac{\\alpha + \\sqrt{x}}{2^n}');
  assert.equal(ast.kind, 'mfrac');
  if (ast.kind === 'mfrac') {
    assert.equal(ast.num.kind, 'mrow');
  }

  const blocks = parseMarkdownBlocks('$$\nx = \\pi r^2\n$$');
  assert.equal(blocks[0]?.type, 'math');

  const flow = parseMermaidLight('flowchart LR\nA[开始] --> B{判断}\nB -->|是| C((结束))');
  assert.ok(flow && flow.kind === 'flowchart');
  if (flow && flow.kind === 'flowchart') {
    assert.equal(flow.direction, 'LR');
    assert.equal(flow.nodes.length, 3);
    assert.equal(flow.edges.length, 2);
    assert.equal(flow.edges[1].label, '是');
    assert.equal(flow.nodes[2].shape, 'circle');
    assert.equal(flow.nodes[2].label, '结束');
  }

  const singleDetails = parseMarkdownBlocks('<details><summary>单行标题</summary>单行内容</details>');
  assert.equal(singleDetails[0]?.type, 'details');
  if (singleDetails[0]?.type === 'details') {
    assert.equal(singleDetails[0].summary, '单行标题');
    assert.equal(singleDetails[0].body, '单行内容');
  }

  const seq = parseMermaidLight('sequenceDiagram\nClient->>Server: 请求数据\nServer-->>Client: 返回 JSON');
  assert.ok(seq && seq.kind === 'sequence');
  if (seq && seq.kind === 'sequence') {
    assert.equal(seq.actors.length, 2);
    assert.equal(seq.messages.length, 2);
  }
});

test('highlightCodeTokens and tokenizeStructuredSourceLine distinguish JSON keys, strings, numbers, booleans, null, and punctuation', async () => {
  const { highlightCodeTokens, tokenizeStructuredSourceLine } = await import('./markdown');

  const sampleJson = '{\n  "name": "MarkLite",\n  "count": 42,\n  "enabled": true,\n  "extra": null\n}';
  const tokens = highlightCodeTokens(sampleJson, 'json');
  // Reconstruct lossless original text
  assert.equal(tokens.map((t) => t.value).join(''), sampleJson);

  const props = tokens.filter((t) => t.type === 'property').map((t) => t.value);
  const strings = tokens.filter((t) => t.type === 'string').map((t) => t.value);
  const numbers = tokens.filter((t) => t.type === 'number').map((t) => t.value);
  const keywords = tokens.filter((t) => t.type === 'keyword').map((t) => t.value);

  assert.deepEqual(props, ['"name"', '"count"', '"enabled"', '"extra"']);
  assert.deepEqual(strings, ['"MarkLite"']);
  assert.deepEqual(numbers, ['42']);
  assert.deepEqual(keywords, ['true', 'null']);

  const lineSpans = tokenizeStructuredSourceLine('  "name": "MarkLite", "port": 3000, "ok": false', 'json');
  assert.ok(lineSpans.some((s) => s.cls.includes('text-sky-700')));
  assert.ok(lineSpans.some((s) => s.cls.includes('text-emerald-700')));
  assert.ok(lineSpans.some((s) => s.cls.includes('text-amber-700')));
  assert.ok(lineSpans.some((s) => s.cls.includes('text-violet-700')));
});

test('nested blockquotes parse recursively and export as nested <blockquote> HTML', () => {
  const md = [
    '> Standard blockquote.',
    '>',
    '> > Nested blockquote with **formatting**.',
  ].join('\n');

  const blocks = parseMarkdownBlocks(md);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].type, 'blockquote');
  if (blocks[0].type === 'blockquote') {
    assert.equal(blocks[0].children?.length, 2);
    assert.equal(blocks[0].children?.[0].type, 'paragraph');
    assert.equal(blocks[0].children?.[1].type, 'blockquote');
  }

  const standalone = exportStandaloneHtml('Quote Test', md);
  assert.ok(
    standalone.includes(
      '<blockquote><p>Standard blockquote.</p>\n<blockquote><p>Nested blockquote with <strong>formatting</strong>.</p></blockquote></blockquote>'
    )
  );
});

test('carousel fenced blocks split slides cleanly, ignore nested fenced markers, and expose images to extractImageSources', async () => {
  const { extractImageSources, splitCarouselSlides } = await import('./markdown');
  const md = [
    '### 对比展示',
    '````carousel',
    '![改造前](C:/Users/86550/audit/before.png)',
    '<!-- slide -->',
    '![改造后](images/after.png)',
    '<!-- slide -->',
    '```html',
    '<!-- slide -->',
    '<div>keep inside code fence</div>',
    '```',
    '````',
  ].join('\n');

  const blocks = parseMarkdownBlocks(md);
  assert.equal(blocks.length, 2);
  assert.equal(blocks[1].type, 'code');
  if (blocks[1].type === 'code') {
    assert.equal(blocks[1].language, 'carousel');
    const slides = splitCarouselSlides(blocks[1].code);
    assert.equal(slides.length, 3);
    assert.equal(slides[0], '![改造前](C:/Users/86550/audit/before.png)');
    assert.equal(slides[1], '![改造后](images/after.png)');
    assert.ok(slides[2].includes('<!-- slide -->'));
    assert.ok(slides[2].includes('<div>keep inside code fence</div>'));
  }

  assert.deepEqual(extractImageSources(md), [
    'C:/Users/86550/audit/before.png',
    'images/after.png',
  ]);
});

test('container directive blocks (::: info/warning/danger/details) parse cleanly and round-trip in WYSIWYG codec', async () => {
  const { proseBlocksToWysiwygHtml, wysiwygHtmlToMarkdown } = await import(
    './wysiwygMarkdownCodec'
  );

  const md = [
    '::: info',
    '**文档版本**: V2.1',
    '**更新日期**: 2026-12-29',
    '**所属项目**: 壹号会 (项目 ID: `14`)',
    ':::',
    '',
    '::: warning 特别说明',
    '本期不支持短信通知。',
    ':::',
    '',
    '::: details 展开查看日志',
    '第一行日志',
    ':::',
  ].join('\n');

  const blocks = parseMarkdownBlocks(md);
  assert.equal(blocks.length, 3);

  assert.equal(blocks[0].type, 'callout');
  if (blocks[0].type === 'callout') {
    assert.equal(blocks[0].variant, 'note');
    assert.equal(blocks[0].title, '信息');
    assert.equal(blocks[0].syntax, 'container');
    assert.equal(blocks[0].containerKind, 'info');
    assert.equal(blocks[0].paragraphs.length, 3);
  }

  assert.equal(blocks[1].type, 'callout');
  if (blocks[1].type === 'callout') {
    assert.equal(blocks[1].variant, 'warning');
    assert.equal(blocks[1].title, '特别说明');
    assert.equal(blocks[1].syntax, 'container');
    assert.equal(blocks[1].containerKind, 'warning');
  }

  assert.equal(blocks[2].type, 'details');
  if (blocks[2].type === 'details') {
    assert.equal(blocks[2].summary, '展开查看日志');
    assert.equal(blocks[2].paragraphs.length, 1);
  }

  const wysiwygHtml = proseBlocksToWysiwygHtml([blocks[0], blocks[1]]);
  const roundTripped = wysiwygHtmlToMarkdown(wysiwygHtml);
  assert.ok(roundTripped.includes('::: info\n'));
  assert.ok(roundTripped.includes('::: warning 特别说明\n'));
  assert.ok(roundTripped.includes('**文档版本**: V2.1'));

  const html = exportStandaloneHtml('Container Test', md);
  assert.ok(html.includes('文档版本'));
  assert.ok(html.includes('特别说明'));
  assert.ok(!html.includes('::: info'));
});

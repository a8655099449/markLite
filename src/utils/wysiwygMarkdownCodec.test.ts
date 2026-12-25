import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMarkdownBlocks } from './markdown';
import {
  cellMarkdownToWysiwygHtml,
  groupBlocksForWysiwyg,
  proseBlocksToWysiwygHtml,
  wysiwygCellHtmlToMarkdown,
  wysiwygHtmlToMarkdown,
} from './wysiwygMarkdownCodec';

test('round-trips headings, formatted paragraphs, wikilinks, inline math, and hr', () => {
  const md = [
    '# 接口对接说明',
    '',
    '响应 `data.content` 包含 **必填**、*可选*、~~废弃~~ 与 ==重点高亮== 字段，参见 [[空间模型|Space 文档]] 与公式 $E=mc^2$。',
    '',
    '---',
    '',
    '## 1.2 面向第三方的两种典型对接模式',
  ].join('\n');

  const blocks = parseMarkdownBlocks(md);
  const html = proseBlocksToWysiwygHtml(blocks);

  assert.ok(html.includes('<h1'), 'renders h1 tag');
  assert.ok(html.includes('<code>data.content</code>'), 'renders inline code tag');
  assert.ok(html.includes('<strong>必填</strong>'), 'renders strong tag');
  assert.ok(html.includes('<mark>重点高亮</mark>'), 'renders mark tag');
  assert.ok(html.includes('data-md-wikilink="空间模型"'), 'preserves wikilink target');
  assert.ok(html.includes('data-md-math="E=mc^2"'), 'preserves inline math');

  const roundTripped = wysiwygHtmlToMarkdown(html);
  assert.equal(roundTripped, md);
});

test('round-trips unordered, ordered, nested, and task lists accurately', () => {
  const md = [
    '- 第一项 `projectId`',
    '  - 子项 **嵌套**',
    '- 第二项',
    '',
    '1. 步骤一',
    '2. 步骤二',
    '',
    '- [ ] 待完成联调',
    '- [x] 已完成鉴权配置',
  ].join('\n');

  const blocks = parseMarkdownBlocks(md);
  const html = proseBlocksToWysiwygHtml(blocks);
  assert.ok(html.includes('data-task-item="1"'));
  assert.ok(html.includes('data-task-checked="true"'));

  const roundTripped = wysiwygHtmlToMarkdown(html);
  assert.equal(roundTripped, md);
});

test('round-trips blockquotes, nested blockquotes, and GFM callouts', () => {
  const md = [
    '> 引用第一段 `token`',
    '>',
    '> 引用第二段',
    '',
    '> Standard blockquote.',
    '>',
    '> > Nested blockquote with **formatting**.',
    '',
    '> [!WARNING] 鉴权安全提醒',
    '> 请勿在客户端硬编码密钥。',
  ].join('\n');

  const blocks = parseMarkdownBlocks(md);
  const html = proseBlocksToWysiwygHtml(blocks);
  assert.ok(html.includes('data-md-callout="warning"'));
  assert.ok(
    html.includes(
      '<p>Standard blockquote.</p><blockquote><p>Nested blockquote with <strong>formatting</strong>.</p></blockquote>'
    ),
    'nested blockquote should render as nested <blockquote> HTML instead of literal ">"'
  );

  const roundTripped = wysiwygHtmlToMarkdown(html);
  assert.equal(roundTripped, md);

  // Also test 3-level deep nested blockquote and >> compact syntax
  const deepMd = '> Level 1\n>> Level 2\n>>> Level 3 with `code`';
  const deepBlocks = parseMarkdownBlocks(deepMd);
  const deepHtml = proseBlocksToWysiwygHtml(deepBlocks);
  assert.ok(
    deepHtml.includes(
      '<p>Level 1</p><blockquote><p>Level 2</p><blockquote><p>Level 3 with <code>code</code></p></blockquote></blockquote></blockquote>'
    )
  );
});

test('preserves original relative image paths even when resolved to blob/data URLs in preview', () => {
  const md = '架构示意图：\n\n![系统拓扑](./assets/arch.png)';
  const blocks = parseMarkdownBlocks(md);
  const html = proseBlocksToWysiwygHtml(blocks, {
    imageAssets: { './assets/arch.png': 'data:image/png;base64,iVBORw0KGgo=' },
  });

  assert.ok(html.includes('src="data:image/png;base64,iVBORw0KGgo="'));
  assert.ok(html.includes('data-md-image-src="./assets/arch.png"'));

  const roundTripped = wysiwygHtmlToMarkdown(html);
  assert.equal(roundTripped, md);
});

test('handles browser contentEditable quirks: div lines, trailing <br>, zero-width spaces', () => {
  const browserEditedHtml =
    '<h2>1.2 对接模式<br></h2>' +
    '<div>第一段包含 <code>projectId</code>\u200B 新增文字<br></div>' +
    '<div>第二段 <b>加粗</b> 内容</div>' +
    '<div><br></div>';

  const md = wysiwygHtmlToMarkdown(browserEditedHtml);
  assert.equal(
    md,
    [
      '## 1.2 对接模式',
      '',
      '第一段包含 `projectId` 新增文字',
      '',
      '第二段 **加粗** 内容',
    ].join('\n')
  );
});

test('round-trips WYSIWYG table cells with inline code, formatting, and multi-line breaks', () => {
  const cell1 = '`projectId`';
  const html1 = cellMarkdownToWysiwygHtml(cell1);
  assert.equal(html1, '<code>projectId</code>');
  assert.equal(wysiwygCellHtmlToMarkdown(html1), '`projectId`');

  const cell2 = '空间业务类型：\n`0` 平铺模式\n`1` **标准预约**模式';
  const html2 = cellMarkdownToWysiwygHtml(cell2);
  assert.ok(html2.includes('<br>'));
  assert.equal(wysiwygCellHtmlToMarkdown(html2), cell2);
});

test('groupBlocksForWysiwyg groups contiguous prose blocks and isolates widget islands', () => {
  const md = [
    '# 标题',
    '',
    '导语段落。',
    '',
    '```mermaid',
    'flowchart LR',
    '  A --> B',
    '```',
    '',
    '## 字段表',
    '',
    '- 说明列表',
    '',
    '| 字段 | 类型 |',
    '| --- | --- |',
    '| `id` | `Long` |',
  ].join('\n');

  const blocks = parseMarkdownBlocks(md);
  const segments = groupBlocksForWysiwyg(md, blocks);

  assert.equal(segments.length, 4);
  assert.equal(segments[0].kind, 'prose');
  assert.equal(segments[1].kind, 'widget');
  assert.equal(segments[2].kind, 'prose');
  assert.equal(segments[3].kind, 'widget');
});

test('round-trips single-file embedded comment anchors cleanly and isolates trailing commentStore', () => {
  const md = [
    '# 方案评审',
    '',
    '建议将 <!--ml-c:c1-->**超时时间**改为 `10s`<!--/ml-c:c1--> 以适应弱网场景。',
    '',
    '<!--marklite-comments',
    '{"version":1,"threads":[{"id":"c1","quote":"超时时间改为 10s","status":"open","createdAt":"2026-12-25T10:00:00.000Z","entries":[{"id":"m1","author":"我","content":"弱网容易失败","createdAt":"2026-12-25T10:00:00.000Z"}]}]}',
    '-->',
  ].join('\n');

  const blocks = parseMarkdownBlocks(md);
  const segments = groupBlocksForWysiwyg(md, blocks);
  assert.equal(segments.length, 2);
  assert.equal(segments[0].kind, 'prose');
  assert.equal(segments[1].kind, 'widget');
  if (segments[1].kind === 'widget') {
    assert.equal(segments[1].block.type, 'commentStore');
  }

  if (segments[0].kind === 'prose') {
    const html = proseBlocksToWysiwygHtml(segments[0].blocks);
    assert.ok(html.includes('data-md-comment-id="c1"'));
    assert.ok(html.includes('<strong>超时时间</strong>'));
    const roundTripped = wysiwygHtmlToMarkdown(html);
    assert.equal(
      roundTripped,
      '# 方案评审\n\n建议将 <!--ml-c:c1-->**超时时间**改为 `10s`<!--/ml-c:c1--> 以适应弱网场景。'
    );
  }
});

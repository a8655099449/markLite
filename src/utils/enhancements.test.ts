import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractMarkdownTags,
  extractWikiLinks,
  findTextMatches,
  parseInlineTokens,
  replaceAllTextMatches,
  validateSearchRegex,
} from './markdown';
import { computeSimpleLineDiff } from './localHistory';
import { exportWeChatHtml } from './wechatExport';
import {
  detectDocKindFromName,
  getMimeTypeFromImageName,
  isSupportedDocFileName,
  stripDocExtension,
} from './docType';

test('findTextMatches supports wholeWord and regex matching with validation', () => {
  const sample = 'cat scatter Cat cat_1 CAT';
  const whole = findTextMatches(sample, 'cat', { wholeWord: true });
  assert.equal(whole.length, 3);
  assert.deepEqual(
    whole.map((m) => sample.slice(m.start, m.end)),
    ['cat', 'Cat', 'CAT']
  );

  const regexMatches = findTextMatches('v0.2.1 and v1.12.3', 'v\\d+\\.\\d+\\.\\d+', {
    useRegex: true,
  });
  assert.equal(regexMatches.length, 2);
  assert.equal(validateSearchRegex('[unclosed', true) !== null, true);
  assert.equal(validateSearchRegex('foo+bar', true), null);

  const replaced = replaceAllTextMatches('foo foo_bar FOO', 'foo', 'baz', {
    wholeWord: true,
    caseSensitive: false,
  });
  assert.equal(replaced.count, 2);
  assert.equal(replaced.value, 'baz foo_bar baz');
});

test('parseInlineTokens, extractWikiLinks, and extractMarkdownTags handle wikilinks and #tags', () => {
  const md = [
    '# 标题不应误识别',
    '关联 [[架构设计]] 和 [[需求清单|PRD]]，标签 #前端 #MarkLite/v2',
    '```ts',
    '// #代码块内忽略 [[不提取]]',
    '```',
  ].join('\n');

  const links = extractWikiLinks(md);
  assert.deepEqual(links, ['架构设计', '需求清单']);

  const tags = extractMarkdownTags(md);
  assert.deepEqual(tags, ['前端', 'MarkLite/v2']);

  const inline = parseInlineTokens('查看 [[架构设计|系统图]] 详情');
  const linkTok = inline.find((t) => t.type === 'link');
  assert.ok(linkTok && linkTok.type === 'link');
  assert.equal(linkTok.href, '#wikilink:%E6%9E%B6%E6%9E%84%E8%AE%BE%E8%AE%A1');
});

test('computeSimpleLineDiff summarizes added and removed lines accurately', () => {
  const diff = computeSimpleLineDiff('line1\nold2\nline3', 'line1\nnew2\nline3\nline4');
  assert.equal(diff.addedLines, 2);
  assert.equal(diff.removedLines, 1);
  assert.ok(diff.previewLines.some((l) => l.type === 'remove' && l.text === 'old2'));
  assert.ok(diff.previewLines.some((l) => l.type === 'add' && l.text === 'new2'));
});

test('exportWeChatHtml outputs inline-styled WeChat MP compatible HTML', () => {
  const html = exportWeChatHtml(
    '## 小节标题\n\n正文含 **加粗** 和 `code`。\n\n> [!TIP]\n> 提示内容\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n'
  );
  assert.ok(html.includes('<section style="font-family:'));
  assert.ok(html.includes('<h2 style='));
  assert.ok(html.includes('<strong style='));
  assert.ok(html.includes('<code style='));
  assert.ok(html.includes('<table style='));
});

test('docType detects image files and resolves MIME types accurately', () => {
  assert.equal(detectDocKindFromName('diagram.PNG'), 'image');
  assert.equal(detectDocKindFromName('photo.jpeg'), 'image');
  assert.equal(detectDocKindFromName('vector.svg'), 'image');
  assert.equal(detectDocKindFromName('contract.pdf'), 'pdf');
  assert.equal(isSupportedDocFileName('screenshot.webp'), true);
  assert.equal(stripDocExtension('arch-diagram.png'), 'arch-diagram');
  assert.equal(getMimeTypeFromImageName('icon.svg'), 'image/svg+xml');
  assert.equal(getMimeTypeFromImageName('scan.jpg'), 'image/jpeg');
});

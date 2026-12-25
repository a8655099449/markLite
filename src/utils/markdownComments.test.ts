import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendCommentThread,
  deleteCommentThread,
  extractMarkdownComments,
  formatCommentsReviewChecklist,
  generateNextCommentId,
  replyToCommentThread,
  setCommentThreadStatus,
  wrapQuoteWithCommentAnchor,
} from './markdownComments';
import {
  calculateStats,
  exportStandaloneHtml,
  parseInlineTokens,
  parseMarkdownBlocks,
} from './markdown';
import { exportWeChatHtml } from './wechatExport';

test('single-file embedded comments support add, reply, resolve, reopen, delete & anchor unwrap', () => {
  const baseMd = [
    '# 接口方案',
    '',
    '请求支持 S2S 签名鉴权，默认超时时间为 5 秒。',
    '',
    '```ts',
    'const timeout = 5; // 5 秒',
    '```',
  ].join('\n');

  // 1. Add comment wrapping quote in prose (skipping fenced code block)
  const added = appendCommentThread(baseMd, {
    quote: '5 秒',
    content: '建议放宽到 10 秒以兼容弱网环境',
    author: '老匡',
    wrapInBody: true,
    nowIso: '2026-12-25T10:00:00.000Z',
  });
  assert.equal(added.thread.id, 'c1');
  assert.ok(added.markdown.includes('<!--ml-c:c1-->5 秒<!--/ml-c:c1-->'));
  assert.ok(
    added.markdown.includes('const timeout = 5; // 5 秒'),
    'fenced code block should remain untouched'
  );
  assert.ok(added.markdown.includes('<!--marklite-comments\n'));

  // 2. Extract comments & verify parser hides store block and parses commentMark
  const extracted = extractMarkdownComments(added.markdown);
  assert.equal(extracted.hasStoreBlock, true);
  assert.equal(extracted.threads.length, 1);
  assert.equal(extracted.threads[0].quote, '5 秒');
  assert.equal(generateNextCommentId(extracted.threads), 'c2');

  const blocks = parseMarkdownBlocks(added.markdown);
  assert.equal(blocks[blocks.length - 1]?.type, 'commentStore');
  const para = blocks.find((b) => b.type === 'paragraph');
  assert.ok(para && para.type === 'paragraph');
  assert.ok(
    para.lines[0].some((t) => t.type === 'commentMark' && t.id === 'c1'),
    'inline parser should produce commentMark token'
  );

  // 3. Stats exclude hidden comment JSON store and inline markers
  const statsBase = calculateStats(baseMd);
  const statsCommented = calculateStats(added.markdown);
  assert.equal(statsCommented.cjkChars, statsBase.cjkChars);
  assert.equal(statsCommented.latinWords, statsBase.latinWords);
  assert.equal(statsCommented.charCount, statsBase.charCount);

  // 4. HTML & WeChat exports strip comment tags & JSON cleanly while preserving prose
  const html = exportStandaloneHtml('接口方案', added.markdown);
  assert.ok(html.includes('默认超时时间为 5 秒'));
  assert.ok(!html.includes('marklite-comments'));
  assert.ok(!html.includes('ml-c:c1'));
  const wechat = exportWeChatHtml(added.markdown);
  assert.ok(wechat.includes('默认超时时间为 5 秒'));
  assert.ok(!wechat.includes('marklite-comments'));

  // 5. Reply & resolve & reopen
  const replied = replyToCommentThread(
    added.markdown,
    'c1',
    '已确认，下一版改为 10 秒',
    '后端同学',
    '2026-12-25T10:15:00.000Z'
  );
  const afterReply = extractMarkdownComments(replied).threads;
  assert.equal(afterReply[0].entries.length, 2);

  const checklist = formatCommentsReviewChecklist(afterReply, '接口方案', true);
  assert.ok(checklist.includes('原文：「5 秒」'));
  assert.ok(checklist.includes('建议放宽到 10 秒'));
  assert.ok(checklist.includes('回复（后端同学）'));

  const resolved = setCommentThreadStatus(replied, 'c1', 'resolved');
  assert.equal(extractMarkdownComments(resolved).threads[0].status, 'resolved');
  assert.equal(
    formatCommentsReviewChecklist(
      extractMarkdownComments(resolved).threads,
      '接口方案',
      true
    ),
    ''
  );

  // 6. Delete removes both store block (when last thread) and inline anchor cleanly
  const deleted = deleteCommentThread(resolved, 'c1');
  assert.equal(deleted, baseMd);
});

test('wrapQuoteWithCommentAnchor ignores fenced code blocks and parseInlineTokens supports nested formatting inside commentMark', () => {
  const md = '```\nalpha\n```\n\n正文里的 alpha 需要调整。';
  const wrapped = wrapQuoteWithCommentAnchor(md, 'alpha', 'c9');
  assert.equal(wrapped.wrapped, true);
  assert.ok(wrapped.markdown.startsWith('```\nalpha\n```'));
  assert.ok(wrapped.markdown.includes('正文里的 <!--ml-c:c9-->alpha<!--/ml-c:c9--> 需要调整。'));

  const tokens = parseInlineTokens('支持 <!--ml-c:c2-->**联合免密登录**与 `SSO`<!--/ml-c:c2--> 能力');
  const mark = tokens.find((t) => t.type === 'commentMark');
  assert.ok(mark && mark.type === 'commentMark');
  assert.equal(mark.id, 'c2');
  assert.ok(mark.children.some((c) => c.type === 'bold'));
  assert.ok(mark.children.some((c) => c.type === 'code' && c.value === 'SSO'));
});

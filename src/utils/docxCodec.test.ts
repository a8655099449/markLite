import assert from 'node:assert/strict';
import test from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import {
  buildDocxBytes,
  createBlankDocxHtml,
  extractPlainTextFromHtml,
  parseDocxBytes,
  sanitizeRichWordHtml,
  wordHtmlToMarkdown,
} from './docxCodec';

// Minimal 1x1 PNG base64
const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

test('buildDocxBytes produces valid OOXML package compatible with WPS/Office and round-trips via parseDocxBytes', () => {
  const inputHtml = `
    <h1 style="text-align:center">项目周报（测试）</h1>
    <p style="text-indent:2em;line-height:1.5">这是<strong style="color:#DC2626">加粗红色</strong>与<em>斜体</em>以及<u>下划线</u>和<s>删除线</s>，还有<span style="font-family:宋体;font-size:14pt;background-color:#FEF08A">宋体高亮</span>。</p>
    <ul><li>无序条目 A</li><li>无序条目 B</li></ul>
    <ol><li>有序步骤 1</li><li>有序步骤 2</li></ol>
    <blockquote>引用说明文本</blockquote>
    <p><a href="https://example.com/docs">参考链接</a></p>
    <p><img src="${TINY_PNG_DATA_URL}" alt="示例图" style="width:120px" /></p>
    <table>
      <tbody>
        <tr><th colspan="2">汇总表头</th></tr>
        <tr><td rowspan="2">合并行</td><td>单元 1</td></tr>
        <tr><td>单元 2</td></tr>
      </tbody>
    </table>
    <hr data-page-break="true" />
    <h2>第二页标题</h2>
  `;

  const bytes = buildDocxBytes(inputHtml, '项目周报');
  assert.ok(bytes instanceof Uint8Array && bytes.length > 500);

  const zip = unzipSync(bytes);
  assert.ok(zip['[Content_Types].xml']);
  assert.ok(zip['_rels/.rels']);
  assert.ok(zip['word/document.xml']);
  assert.ok(zip['word/_rels/document.xml.rels']);
  assert.ok(zip['word/styles.xml']);
  assert.ok(zip['word/numbering.xml']);
  assert.ok(zip['word/media/image1.png']);

  const docXml = strFromU8(zip['word/document.xml']);
  assert.ok(docXml.includes('w:eastAsia="宋体"'), 'Should emit w:eastAsia for Chinese fonts');
  assert.ok(docXml.includes('w:sz w:val="28"'), '14pt should encode as 28 half-points');
  assert.ok(docXml.includes('w:firstLineChars="200"'), 'Should preserve Chinese 2-char first line indent');
  assert.ok(docXml.includes('w:gridSpan w:val="2"'), 'Should encode colspan');
  assert.ok(docXml.includes('w:vMerge w:val="restart"'), 'Should encode rowspan');
  assert.ok(docXml.includes('w:type="page"'), 'Should encode page break');
  assert.ok(docXml.includes('w:pgSz w:w="11906" w:h="16838"'), 'Should include A4 page dimensions');

  const parsed = parseDocxBytes(bytes);
  assert.ok(parsed.html.includes('<h1'));
  assert.ok(parsed.html.includes('项目周报（测试）'));
  assert.ok(parsed.html.includes('<strong>'));
  assert.ok(parsed.html.includes('<em>'));
  assert.ok(parsed.html.includes('<u>'));
  assert.ok(parsed.html.includes('<s>'));
  assert.ok(parsed.html.includes('<ul>'));
  assert.ok(parsed.html.includes('<ol>'));
  assert.ok(parsed.html.includes('<blockquote'));
  assert.ok(parsed.html.includes('https://example.com/docs'));
  assert.ok(parsed.html.includes('data:image/png;base64,'));
  assert.ok(parsed.html.includes('colspan="2"'));
  assert.ok(parsed.html.includes('rowspan="2"'));
  assert.ok(parsed.html.includes('data-page-break="true"'));
  assert.ok(parsed.plainText.includes('第二页标题'));
});

test('sanitizeRichWordHtml strips XSS payloads and dangerous URLs', () => {
  const dirty =
    '<p onclick="alert(1)">安全正文<script>alert(2)</script><a href="javascript:alert(3)">坏链接</a><img src="data:image/svg+xml;base64,PHN2Zz4=" /></p>';
  const clean = sanitizeRichWordHtml(dirty);
  assert.ok(!clean.includes('<script'));
  assert.ok(!clean.includes('onclick'));
  assert.ok(!clean.includes('javascript:'));
  assert.ok(clean.includes('href="#"'));
  assert.ok(clean.includes('src="#"'));
  assert.ok(clean.includes('安全正文'));
});

test('wordHtmlToMarkdown and createBlankDocxHtml produce clean outputs', () => {
  const blank = createBlankDocxHtml('会议纪要');
  assert.ok(blank.includes('会议纪要'));
  assert.ok(extractPlainTextFromHtml(blank).includes('会议纪要'));

  const md = wordHtmlToMarkdown(
    '<h1>标题</h1><p>正文<strong>加粗</strong></p><ul><li>条目一</li></ul><table><tr><th>列A</th><th>列B</th></tr><tr><td>1</td><td>2</td></tr></table>'
  );
  assert.ok(md.includes('# 标题'));
  assert.ok(md.includes('正文**加粗**'));
  assert.ok(md.includes('- 条目一'));
  assert.ok(md.includes('| 列A | 列B |'));
});

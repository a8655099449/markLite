import test from 'node:test';
import assert from 'node:assert/strict';
import {
  convertClipboardHtmlToMarkdown,
  shouldConvertClipboardHtml,
} from './richPasteToMarkdown';

test('converts Feishu Docs (飞书文档) HTML with headings, callout, todos, code block, and table', () => {
  const feishuHtml = `
    <div data-lark-record-data="1" class="lark-record-clipboard">
      <div class="docx-heading1-block"><span class="ace-line">季度产品规划\u200B</span></div>
      <div class="ace-line">重点推进 <span style="font-weight: 700">MarkLite</span> 的 <span style="font-style: italic">多格式支持</span> 与 <code>.todo</code> 卡片。</div>
      <div class="docx-todo-block" data-checked="true">完成 IPA / APK 解析器</div>
      <div class="docx-todo-block" data-checked="false">上线飞书与钉钉文档粘贴兼容</div>
      <div class="docx-callout-block"><p>注意：粘贴后自动保留表格与代码块语言。</p></div>
      <div class="docx-code-block" data-language="typescript">
        <div class="code-block-header">TypeScript</div>
        <div class="ace-line">const ok = true;</div>
        <div class="ace-line">console.log(ok);</div>
      </div>
      <table>
        <colgroup><col /><col /></colgroup>
        <tbody>
          <tr><th><p>功能</p></th><th><p>状态</p></th></tr>
          <tr><td><p>飞书粘贴</p></td><td><p>已完成</p></td></tr>
        </tbody>
      </table>
    </div>
  `;

  assert.equal(shouldConvertClipboardHtml(feishuHtml), true);
  const md = convertClipboardHtmlToMarkdown(feishuHtml);
  assert.ok(md);
  assert.ok(md.includes('# 季度产品规划'));
  assert.ok(!md.includes('\u200B'), 'must strip Feishu zero-width spaces');
  assert.ok(md.includes('**MarkLite**'));
  assert.ok(md.includes('*多格式支持*'));
  assert.ok(md.includes('`.todo`'));
  assert.ok(md.includes('- [x] 完成 IPA / APK 解析器'));
  assert.ok(md.includes('- [ ] 上线飞书与钉钉文档粘贴兼容'));
  assert.ok(md.includes('> 注意：粘贴后自动保留表格与代码块语言。'));
  assert.ok(md.includes('```typescript\nconst ok = true;\nconsole.log(ok);\n```'));
  assert.ok(md.includes('| 功能 | 状态 |\n| --- | --- |\n| 飞书粘贴 | 已完成 |'));
});

test('converts DingTalk Docs (钉钉文档 / Lake) HTML with ne-* headings, quote, todolist, codeblock, link, and image', () => {
  const dingTalkHtml = `
    <div data-lake-id="dingtalk-doc">
      <div class="ne-h2"><span class="ne-text">钉钉周报同步</span></div>
      <p class="ne-p">参考 <a href="https://alidocs.dingtalk.com/i/demo">设计评审</a>，删除 <span class="ne-del">旧图标</span>，启用 <span class="ne-strong">单色线性图标</span>。</p>
      <div class="ne-todolist ne-todolist-checked" data-checked="true">清理文件夹箭头图标</div>
      <div class="ne-todolist" data-checked="false">优化长文档编辑性能</div>
      <div class="ne-quote"><p>本版本零新增体积依赖。</p></div>
      <div class="ne-codeblock" data-language="json">
        <div class="cm-line">{ "format": "todo" }</div>
      </div>
      <img data-src="https://example.com/preview.png" alt="界面预览" />
    </div>
  `;

  assert.equal(shouldConvertClipboardHtml(dingTalkHtml), true);
  const md = convertClipboardHtmlToMarkdown(dingTalkHtml);
  assert.ok(md);
  assert.ok(md.includes('## 钉钉周报同步'));
  assert.ok(md.includes('[设计评审](https://alidocs.dingtalk.com/i/demo)'));
  assert.ok(md.includes('~~旧图标~~'));
  assert.ok(md.includes('**单色线性图标**'));
  assert.ok(md.includes('- [x] 清理文件夹箭头图标'));
  assert.ok(md.includes('- [ ] 优化长文档编辑性能'));
  assert.ok(md.includes('> 本版本零新增体积依赖。'));
  assert.ok(md.includes('```json\n{ "format": "todo" }\n```'));
  assert.ok(md.includes('![界面预览](https://example.com/preview.png)'));
});

test('preserves raw IDE code paste and sanitizes javascript: links', () => {
  const vsCodeHtml = `<meta charset='utf-8'><div style="color: #d4d4d4; font-family: Consolas, monospace;"><div><span>const x = 1;</span></div></div>`;
  assert.equal(shouldConvertClipboardHtml(vsCodeHtml, 'const x = 1;'), false);
  assert.equal(convertClipboardHtmlToMarkdown(vsCodeHtml, 'const x = 1;'), null);

  const unsafeHtml = `<p><a href="javascript:alert(1)">点击</a> 与 <strong>安全文本</strong></p>`;
  const md = convertClipboardHtmlToMarkdown(unsafeHtml);
  assert.ok(md);
  assert.ok(!md.includes('javascript:'));
  assert.ok(md.includes('点击') && md.includes('**安全文本**'));
});

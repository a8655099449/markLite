import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeTextBufferWithEncoding,
  encodeTextWithEncoding,
  formatJsonContent,
} from './encodingDetect';
import {
  buildXlsxBytes,
  colIndexToLetters,
  colLettersToIndex,
  markdownTablesToWorkbook,
  parseDelimitedRows,
  parseXlsxBytes,
  serializeDelimitedRows,
  sheetToMarkdownTable,
  type WorkbookData,
} from './sheetCodec';
import { buildEpubBytes, epubBookToMarkdown, parseEpubBytes } from './epubCodec';
import {
  buildMarkdownBundleZip,
  computeBacklinksForDocument,
  extractFilesFromZipArchive,
} from './knowledgeBundle';
import { detectDocKindFromName, isSupportedDocFileName } from './docType';
import { buildWebDavTargetUrl } from './syncBridge';

test('docType recognizes sheet, epub, and structured config/log extensions', () => {
  assert.equal(detectDocKindFromName('report.xlsx'), 'sheet');
  assert.equal(detectDocKindFromName('metrics.csv'), 'sheet');
  assert.equal(detectDocKindFromName('data.tsv'), 'sheet');
  assert.equal(detectDocKindFromName('book.epub'), 'epub');
  assert.equal(detectDocKindFromName('config.json'), 'markdown');
  assert.equal(detectDocKindFromName('Cargo.toml'), 'markdown');
  assert.equal(detectDocKindFromName('app.yaml'), 'markdown');
  assert.equal(detectDocKindFromName('server.log'), 'markdown');

  assert.equal(isSupportedDocFileName('report.xlsx'), true);
  assert.equal(isSupportedDocFileName('book.epub'), true);
  assert.equal(isSupportedDocFileName('settings.toml'), true);
  assert.equal(isSupportedDocFileName('trace.log'), true);
});

test('encodingDetect auto-detects UTF-8, UTF-8 BOM, UTF-16LE, and GB18030/GBK bytes', () => {
  // 1. Standard UTF-8
  const utf8Bytes = new TextEncoder().encode('你好 MarkLite 极简写作');
  const utf8Res = decodeTextBufferWithEncoding(utf8Bytes);
  assert.equal(utf8Res.encoding, 'UTF-8');
  assert.equal(utf8Res.text, '你好 MarkLite 极简写作');

  // 2. UTF-8 with BOM
  const bomBytes = encodeTextWithEncoding('带 BOM 的文本', 'UTF-8 BOM');
  const bomRes = decodeTextBufferWithEncoding(bomBytes);
  assert.equal(bomRes.encoding, 'UTF-8 BOM');
  assert.equal(bomRes.text, '带 BOM 的文本');

  // 3. UTF-16LE with BOM
  const u16Bytes = encodeTextWithEncoding('Windows 日志记录 2026', 'UTF-16LE');
  const u16Res = decodeTextBufferWithEncoding(u16Bytes);
  assert.equal(u16Res.encoding, 'UTF-16LE');
  assert.equal(u16Res.text, 'Windows 日志记录 2026');

  // 4. Raw GBK bytes for "中文表格测试" (D6 D0 CE C4 B1 ED B8 F1 B2 E2 CA D4)
  const gbkRaw = new Uint8Array([
    0xd6, 0xd0, 0xce, 0xc4, 0xb1, 0xed, 0xb8, 0xf1, 0xb2, 0xe2, 0xca, 0xd4,
  ]);
  const gbkRes = decodeTextBufferWithEncoding(gbkRaw);
  assert.equal(gbkRes.encoding, 'GB18030');
  assert.equal(gbkRes.text, '中文表格测试');

  // 5. Large log truncation guard
  const bigBytes = new TextEncoder().encode('A'.repeat(2048));
  const truncRes = decodeTextBufferWithEncoding(bigBytes, { maxBytes: 512 });
  assert.equal(truncRes.text.length, 512);
  assert.equal(truncRes.truncatedBytes, 2048);
});

test('formatJsonContent pretty-prints and minifies valid JSON and rejects invalid JSON', () => {
  const pretty = formatJsonContent('{"name":"MarkLite","size":1.7}');
  assert.equal(pretty, '{\n  "name": "MarkLite",\n  "size": 1.7\n}\n');
  const compact = formatJsonContent(pretty, true);
  assert.equal(compact, '{"name":"MarkLite","size":1.7}\n');
  assert.throws(() => formatJsonContent('{bad json}'), /JSON 解析失败/);
});

test('sheetCodec handles Excel column letters, CSV/TSV quotes, XLSX round-trip, and Markdown conversion', () => {
  assert.equal(colIndexToLetters(0), 'A');
  assert.equal(colIndexToLetters(25), 'Z');
  assert.equal(colIndexToLetters(26), 'AA');
  assert.equal(colLettersToIndex('AA'), 26);

  const csvRaw = '名称,金额,说明\n"笔记本, Pro",8999,"含 ""税"" 报价"\n配件,199,正常';
  const rows = parseDelimitedRows(csvRaw, ',');
  assert.equal(rows.length, 3);
  assert.equal(rows[1][0], '笔记本, Pro');
  assert.equal(rows[1][2], '含 "税" 报价');
  const csvRoundTrip = serializeDelimitedRows(rows, ',');
  assert.deepEqual(parseDelimitedRows(csvRoundTrip, ','), rows);

  // Multi-sheet XLSX build & parse round-trip
  const wb: WorkbookData = {
    format: 'xlsx',
    activeSheetIndex: 0,
    sheets: [
      {
        id: 's1',
        name: '季度营收',
        rows: [
          ['季度', '收入', '增长'],
          ['Q1', '12500', '12%'],
          ['Q2', '15800', '26.4%'],
        ],
      },
      {
        id: 's2',
        name: '明细',
        rows: [
          ['编号', '状态'],
          ['0012', '已完成'],
        ],
      },
    ],
  };

  const xlsxBytes = buildXlsxBytes(wb);
  assert.ok(xlsxBytes.length > 200);
  const parsedWb = parseXlsxBytes(xlsxBytes);
  assert.equal(parsedWb.sheets.length, 2);
  assert.equal(parsedWb.sheets[0].name, '季度营收');
  assert.deepEqual(parsedWb.sheets[0].rows, wb.sheets[0].rows);
  // Leading zero string "0012" must be preserved intact!
  assert.equal(parsedWb.sheets[1].rows[1][0], '0012');

  // Sheet -> Markdown table -> Workbook round-trip
  const mdTable = sheetToMarkdownTable(parsedWb.sheets[0]);
  assert.ok(mdTable.includes('| 季度 | 收入 | 增长 |'));
  assert.ok(mdTable.includes('---:')); // numeric columns right-aligned
  const extractedWb = markdownTablesToWorkbook(`## 季度营收\n\n${mdTable}`);
  assert.ok(extractedWb);
  assert.equal(extractedWb!.sheets[0].name, '季度营收');
  assert.deepEqual(extractedWb!.sheets[0].rows, wb.sheets[0].rows);
});

test('epubCodec builds OCF-compliant EPUB and parses chapters, metadata, and embedded images', () => {
  const tinyPngDataUrl =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const epubBytes = buildEpubBytes({
    title: '极简写作指南',
    author: 'MarkLite Team',
    chapters: [
      {
        title: '第一章 留白的力量',
        htmlContent: `<h1>第一章 留白的力量</h1><p>把注意力交还给文字本身。</p><img src="${tinyPngDataUrl}" alt="cover">`,
      },
      {
        title: '第二章 双链知识库',
        htmlContent: `<h1>第二章 双链知识库</h1><p>支持离线阅读与一键提取为 Markdown。</p>`,
      },
    ],
  });

  // First entry in EPUB ZIP must contain uncompressed 'mimetype' header near offset 30
  const headerAscii = new TextDecoder().decode(epubBytes.subarray(0, 80));
  assert.ok(headerAscii.includes('mimetypeapplication/epub+zip'));

  const parsed = parseEpubBytes(epubBytes);
  assert.equal(parsed.title, '极简写作指南');
  assert.equal(parsed.author, 'MarkLite Team');
  assert.equal(parsed.chapters.length, 2);
  assert.equal(parsed.chapters[0].title, '第一章 留白的力量');
  assert.ok(parsed.chapters[0].html.includes('data:image/png;base64,'));

  const md = epubBookToMarkdown(parsed, 0);
  assert.ok(md.includes('留白的力量'));
  assert.ok(md.includes('把注意力交还给文字本身'));
});

test('knowledgeBundle discovers [[WikiLink]] backlinks and bundles/extracts portable .zip archives', () => {
  const target = {
    id: 'doc-target',
    title: '架构设计规范',
    filePath: 'docs/架构设计规范.md',
  };
  const backlinks = computeBacklinksForDocument(target, [
    {
      docId: 'doc-1',
      title: '开发路线图',
      filePath: 'docs/开发路线图.md',
      content: '# 路线图\n请先阅读 [[架构设计规范]] 了解核心原则。',
    },
    {
      docId: 'doc-2',
      title: '发布清单',
      filePath: 'release/发布清单.md',
      content: '详见 [设计文档](../docs/架构设计规范.md) 的第二小节。',
    },
    {
      docId: 'doc-3',
      title: '会议纪要',
      content: '今天讨论了架构设计规范的落地细节。',
    },
  ]);

  assert.equal(backlinks.length, 3);
  assert.equal(backlinks[0].kind, 'wikilink');
  assert.equal(backlinks[1].kind, 'markdown-link');
  assert.equal(backlinks[2].kind, 'mention');

  // Portable .zip bundle & extraction
  const tinyPngDataUrl =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const zipBytes = buildMarkdownBundleZip({
    docs: [
      {
        id: 'd1',
        title: '笔记一',
        content: '# 笔记一\n\n![示意图](asset://img_demo_1)\n',
        updatedAt: Date.now(),
      },
    ],
    imageAssets: {
      img_demo_1: tinyPngDataUrl,
    },
  });

  const extracted = extractFilesFromZipArchive(zipBytes, '我的知识库.zip');
  assert.equal(extracted.folderName, '我的知识库');
  assert.equal(extracted.files.length, 2);
  const fileNames = extracted.files.map((f) => f.name).sort();
  assert.deepEqual(fileNames, ['img_demo_1.png', '笔记一.md']);

  const davUrl = buildWebDavTargetUrl(
    { endpoint: 'https://dav.jianguoyun.com/dav/', remoteDir: 'MarkLite/Notes' },
    'backup.zip'
  );
  assert.equal(davUrl, 'https://dav.jianguoyun.com/dav/MarkLite/Notes/backup.zip');
});

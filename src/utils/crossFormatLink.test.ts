import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCrossFormatWikiLink } from './crossFormatLink';

test('parseCrossFormatWikiLink parses PDF page, XLSX sheet/cell, EPUB chapter, and Markdown heading anchors', () => {
  const pdf = parseCrossFormatWikiLink('架构白皮书.pdf#p5|第5页架构图');
  assert.ok(pdf);
  assert.equal(pdf.docKind, 'pdf');
  assert.equal(pdf.anchorType, 'pdf-page');
  assert.equal(pdf.pdfPage, 5);
  assert.equal(pdf.alias, '第5页架构图');

  const pdfLong = parseCrossFormatWikiLink('合同.pdf#page=12');
  assert.equal(pdfLong?.pdfPage, 12);

  const sheet = parseCrossFormatWikiLink('财务表.xlsx#Q4明细!b14');
  assert.ok(sheet);
  assert.equal(sheet.docKind, 'sheet');
  assert.equal(sheet.anchorType, 'sheet-cell');
  assert.equal(sheet.sheetName, 'Q4明细');
  assert.equal(sheet.cellRef, 'B14');

  const epub = parseCrossFormatWikiLink('设计心理学.epub#c3');
  assert.ok(epub);
  assert.equal(epub.docKind, 'epub');
  assert.equal(epub.anchorType, 'epub-chapter');
  assert.equal(epub.epubChapter, 3);

  const md = parseCrossFormatWikiLink('项目总览.md#路线图');
  assert.ok(md);
  assert.equal(md.docKind, 'markdown');
  assert.equal(md.anchorType, 'heading');
  assert.equal(md.heading, '路线图');
});

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_SETTINGS_CATEGORY,
  resolveInitialSettingsCategory,
} from './settingsCategory';
import {
  computeImageFitScale,
  normalizeRotationDeg,
} from './imageStageMath';
import {
  applyPanguSpacingLine,
  formatMarkdownDocument,
  isFormattableMarkdownDoc,
} from './markdownFormat';
import fs from 'node:fs';
import path from 'node:path';
import {
  clampContextMenuPosition,
  formatImageMarkdown,
  resolveEditorContextMenuStates,
} from './editorContextMenuHelpers';
import {
  computeRelativeImagePathFromDoc,
  isRelativeOrTemplateImageDir,
  previewImageDirExample,
  resolveDesktopImageSaveTarget,
  resolveDesktopMarkdownImageSrc,
} from './localFileBridge';
import {
  extractImageSources,
  insertImageMarkdown,
  parseInlineTokens,
} from './markdown';
import { getThemeById, getThemeCssVariables } from '../constants/themes';

// ---------------------------------------------------------------------------
// Issue 1: SettingsModal initialCategory resolution
// ---------------------------------------------------------------------------

test('resolveInitialSettingsCategory defaults to appearance when omitted or invalid', () => {
  assert.equal(resolveInitialSettingsCategory(undefined), DEFAULT_SETTINGS_CATEGORY);
  assert.equal(resolveInitialSettingsCategory(undefined), 'appearance');
  // @ts-expect-error testing invalid runtime category value
  assert.equal(resolveInitialSettingsCategory('unknown'), 'appearance');
});

test('resolveInitialSettingsCategory preserves all valid categories including about', () => {
  assert.equal(resolveInitialSettingsCategory('about'), 'about');
  assert.equal(resolveInitialSettingsCategory('appearance'), 'appearance');
  assert.equal(resolveInitialSettingsCategory('editor'), 'editor');
  assert.equal(resolveInitialSettingsCategory('storage'), 'storage');
  assert.equal(resolveInitialSettingsCategory('sync'), 'sync');
});

// ---------------------------------------------------------------------------
// Issue 2: ImageViewer fit-to-stage scale & rotation geometry
// ---------------------------------------------------------------------------

test('normalizeRotationDeg normalizes negative and >360 angles', () => {
  assert.equal(normalizeRotationDeg(0), 0);
  assert.equal(normalizeRotationDeg(90), 90);
  assert.equal(normalizeRotationDeg(450), 90);
  assert.equal(normalizeRotationDeg(-90), 270);
});

test('computeImageFitScale guards unmeasured or zero dimensions', () => {
  assert.equal(computeImageFitScale(0, 600, 800, 600, 0), null);
  assert.equal(computeImageFitScale(800, 0, 800, 600, 0), null);
  assert.equal(computeImageFitScale(800, 600, 0, 600, 0), null);
  assert.equal(computeImageFitScale(800, 600, 800, -10, 0), null);
  assert.equal(computeImageFitScale(Number.NaN, 600, 800, 600, 0), null);
});

test('computeImageFitScale keeps tiny images at 1x and fits tall/wide images inside stage', () => {
  // Tiny 64x64 image in 1000x700 stage -> stays 1.0 (never upscales)
  const tinyScale = computeImageFitScale(1000, 700, 64, 64, 0);
  assert.equal(tinyScale, 1);

  // Tall 400x3000 image in 1000x700 stage (availH = 652) -> 652 / 3000 ≈ 0.2173
  const tallScale = computeImageFitScale(1000, 700, 400, 3000, 0);
  assert.ok(tallScale !== null);
  assert.ok(tallScale > 0.2 && tallScale < 0.25, `unexpected tall scale: ${tallScale}`);
  assert.ok(3000 * tallScale <= 700 - 48 + 0.01);

  // Wide 4000x1000 image in 1000x700 stage (availW = 952) -> 952 / 4000 = 0.238
  const wideScale = computeImageFitScale(1000, 700, 4000, 1000, 0);
  assert.ok(wideScale !== null);
  assert.ok(Math.abs(wideScale - 952 / 4000) < 0.001);
});

test('computeImageFitScale swaps effective width and height at 90 and 270 degrees', () => {
  // 400x2000 image in 1000x600 stage:
  // 0 deg -> limited by height (552/2000 = 0.276)
  // 90 deg -> becomes 2000x400, limited by width (952/2000 = 0.476)
  const s0 = computeImageFitScale(1000, 600, 400, 2000, 0);
  const s90 = computeImageFitScale(1000, 600, 400, 2000, 90);
  const s270 = computeImageFitScale(1000, 600, 400, 2000, 270);
  assert.ok(s0 !== null && s90 !== null && s270 !== null);
  assert.ok(Math.abs(s0 - 552 / 2000) < 0.001);
  assert.ok(Math.abs(s90 - 952 / 2000) < 0.001);
  assert.equal(s90, s270);
});

// ---------------------------------------------------------------------------
// Issue 3: Markdown eligibility, formatting engine, and EditorContextMenu helpers
// ---------------------------------------------------------------------------

test('isFormattableMarkdownDoc accepts real Markdown and excludes structured/binary formats', () => {
  assert.equal(isFormattableMarkdownDoc({ title: '笔记.md', docKind: 'markdown' }), true);
  assert.equal(isFormattableMarkdownDoc({ title: '未命名文档', docKind: 'markdown' }), true);
  assert.equal(
    isFormattableMarkdownDoc({ title: 'README.markdown', filePath: '/repo/README.markdown' }),
    true
  );

  // Structured text files must NOT be formatted as Markdown
  assert.equal(isFormattableMarkdownDoc({ title: 'config.json', docKind: 'markdown' }), false);
  assert.equal(isFormattableMarkdownDoc({ title: 'ci.yaml', docKind: 'markdown' }), false);
  assert.equal(isFormattableMarkdownDoc({ title: 'ci.yml', docKind: 'markdown' }), false);
  assert.equal(isFormattableMarkdownDoc({ title: 'Cargo.toml', docKind: 'markdown' }), false);
  assert.equal(isFormattableMarkdownDoc({ title: 'settings.ini', docKind: 'markdown' }), false);
  assert.equal(isFormattableMarkdownDoc({ title: 'app.log', docKind: 'markdown' }), false);

  // Non-markdown document kinds
  assert.equal(isFormattableMarkdownDoc({ title: 'photo.png', docKind: 'image' }), false);
  assert.equal(isFormattableMarkdownDoc({ title: 'paper.pdf', docKind: 'pdf' }), false);
  assert.equal(isFormattableMarkdownDoc({ title: 'report.docx', docKind: 'docx' }), false);
  assert.equal(isFormattableMarkdownDoc({ title: 'data.xlsx', docKind: 'sheet' }), false);
  assert.equal(isFormattableMarkdownDoc({ title: 'book.epub', docKind: 'epub' }), false);
  assert.equal(isFormattableMarkdownDoc(null), false);
});

test('applyPanguSpacingLine adds CJK/Latin spaces while preserving code, URLs, math, wikilinks and HTML', () => {
  const res = applyPanguSpacingLine(
    '使用MarkLite编写Markdown文档，参考`const中文Test=1`和[中文Link标签](https://example.com/中文Path123)以及$x_1中文$与[[内部Wiki1]]还有<span data-id="中文1">文本2</span>。'
  );
  assert.equal(
    res.text,
    '使用 MarkLite 编写 Markdown 文档，参考`const中文Test=1`和[中文 Link 标签](https://example.com/中文Path123)以及$x_1中文$与[[内部Wiki1]]还有<span data-id="中文1">文本 2</span>。'
  );
  assert.ok(res.adjustments >= 5);
});

test('formatMarkdownDocument aligns CJK tables, fixes headings/lists/spacing, preserves frontmatter & code blocks, and is idempotent', () => {
  const input = [
    '---',
    'title: 测试Frontmatter123',
    'tags: [demo]',
    '---',
    '',
    '##快速开始',
    '这是中文English123混合段落。',
    '#todo',
    '',
    '* 第一项item1',
    '+   第二项item2',
    '',
    '',
    '',
    '|名称|数值|说明|',
    '|:---|---:|:---:|',
    '|项目A|100|中文Text|',
    '|短|2|OK|',
    '',
    '```ts',
    'const 中文Code=123;',
    '##NotAHeading',
    '```',
  ].join('\n');

  const first = formatMarkdownDocument(input);
  assert.equal(first.changed, true);
  assert.ok(first.stats.headingsFixed >= 1);
  assert.ok(first.stats.listsNormalized >= 2);
  assert.ok(first.stats.tablesAligned === 1);
  assert.ok(first.stats.spacingAdjusted >= 4);
  assert.ok(first.stats.blankLinesNormalized >= 1);

  // Frontmatter preserved verbatim
  assert.ok(first.formatted.startsWith('---\ntitle: 测试Frontmatter123\ntags: [demo]\n---\n'));
  // Heading fixed, single-word #todo tag preserved
  assert.ok(first.formatted.includes('## 快速开始'));
  assert.ok(first.formatted.includes('\n#todo\n'));
  // Pangu spacing applied
  assert.ok(first.formatted.includes('这是中文 English123 混合段落。'));
  // Unordered list normalized to '-'
  assert.ok(first.formatted.includes('- 第一项 item1'));
  assert.ok(first.formatted.includes('- 第二项 item2'));
  // Table aligned with preserved alignment markers
  assert.ok(first.formatted.includes('| 项目 A |'));
  assert.ok(first.formatted.includes(':---'));
  assert.ok(first.formatted.includes('---:'));
  // Fenced code block preserved verbatim
  assert.ok(first.formatted.includes('```ts\nconst 中文Code=123;\n##NotAHeading\n```'));

  // Idempotency check
  const second = formatMarkdownDocument(first.formatted);
  assert.equal(second.changed, false);
  assert.equal(second.formatted, first.formatted);
});

test('formatMarkdownDocument respects alignTables: false and panguSpacing: false options', () => {
  const input = '|名称|值|\n|---|---|\n|项目A|1|\n\n中文Test';
  const res = formatMarkdownDocument(input, {
    alignTables: false,
    panguSpacing: false,
  });
  assert.equal(res.changed, false);
  assert.equal(res.formatted, input);
});

test('clampContextMenuPosition keeps menu inside viewport edges', () => {
  const pos = clampContextMenuPosition(1400, 880, 236, 260, 1440, 900, 8);
  assert.equal(pos.x, 1440 - 236 - 8);
  assert.equal(pos.y, 900 - 260 - 8);

  const topLeft = clampContextMenuPosition(-20, 2, 236, 260, 1440, 900, 8);
  assert.equal(topLeft.x, 8);
  assert.equal(topLeft.y, 8);
});

test('resolveEditorContextMenuStates computes disabled states for readOnly and preview modes', () => {
  const ro = resolveEditorContextMenuStates({
    readOnly: true,
    editable: true,
    hasSelection: true,
    canFormatMarkdown: true,
  });
  assert.equal(ro.formatDisabled, true);
  assert.ok(ro.formatDisabledReason?.includes('只读'));
  assert.equal(ro.cutDisabled, true);
  assert.equal(ro.pasteDisabled, true);
  assert.equal(ro.copyDisabled, false);
  assert.equal(ro.selectAllDisabled, false);

  const preview = resolveEditorContextMenuStates({
    readOnly: false,
    editable: false,
    hasSelection: false,
    canFormatMarkdown: true,
  });
  assert.equal(preview.formatDisabled, false);
  assert.equal(preview.cutDisabled, true);
  assert.equal(preview.copyDisabled, true);
  assert.equal(preview.pasteDisabled, true);
  assert.equal(preview.selectAllDisabled, false);
});

// ---------------------------------------------------------------------------
// Follow-up fixes: Desktop image save target, preview image copy Markdown,
// CSP-safe theme CSS variables & index.html inline <style> guard
// ---------------------------------------------------------------------------

test('resolveDesktopImageSaveTarget prioritizes customImageDir > docFilePath > defaultDocDir > app-default and defaults to full local paths', () => {
  assert.deepEqual(
    resolveDesktopImageSaveTarget({
      docFilePath: 'D:\\Notes\\a.md',
      customImageDir: 'D:\\ImgStore',
      defaultDocDir: 'D:\\DefaultDocs',
    }),
    {
      docFilePath: 'D:\\Notes\\a.md',
      customImageDir: 'D:\\ImgStore',
      storageKind: 'custom',
      preferRelativePath: false,
    }
  );

  assert.deepEqual(
    resolveDesktopImageSaveTarget({
      docFilePath: 'D:\\Notes\\a.md',
      customImageDir: '   ',
      defaultDocDir: 'D:\\DefaultDocs',
    }),
    {
      docFilePath: 'D:\\Notes\\a.md',
      customImageDir: null,
      storageKind: 'doc-sibling',
      preferRelativePath: false,
    }
  );

  assert.deepEqual(
    resolveDesktopImageSaveTarget({
      docFilePath: 'D:\\Notes\\a.md',
      customImageDir: '',
      defaultDocDir: 'D:\\DefaultDocs',
      imagePathStyle: 'relative',
    }),
    {
      docFilePath: 'D:\\Notes\\a.md',
      customImageDir: null,
      storageKind: 'doc-sibling',
      preferRelativePath: true,
    }
  );

  // Unsaved drafts with defaultDocDir must still use full local paths so Save As elsewhere never breaks images
  assert.deepEqual(
    resolveDesktopImageSaveTarget({
      docFilePath: undefined,
      customImageDir: '',
      defaultDocDir: 'D:\\DefaultDocs',
      imagePathStyle: 'relative',
    }),
    {
      docFilePath: 'D:\\DefaultDocs\\_draft.md',
      customImageDir: null,
      storageKind: 'default-doc-sibling',
      preferRelativePath: false,
    }
  );

  assert.deepEqual(
    resolveDesktopImageSaveTarget({
      docFilePath: undefined,
      customImageDir: '',
      defaultDocDir: '',
    }),
    {
      docFilePath: null,
      customImageDir: null,
      storageKind: 'app-default',
      preferRelativePath: false,
    }
  );
});

test('resolveDesktopMarkdownImageSrc always resolves full local disk path in absolute mode and honors relative mode when requested', () => {
  assert.equal(
    resolveDesktopMarkdownImageSrc(
      {
        filePath: 'D:\\Notes\\images\\img-abc.webp',
        markdownSrc: 'images/img-abc.webp',
      },
      false
    ),
    'D:/Notes/images/img-abc.webp'
  );

  assert.equal(
    resolveDesktopMarkdownImageSrc(
      {
        filePath: 'D:\\Notes\\images\\img-abc.webp',
        markdownSrc: './images/img-abc.webp',
      },
      true
    ),
    './images/img-abc.webp'
  );

  // Relative path computation across sibling/parent directories when Rust returns absolute fallback
  assert.equal(
    resolveDesktopMarkdownImageSrc(
      {
        filePath: 'D:\\Notes\\assets\\aaa\\img-abc.webp',
        markdownSrc: 'D:/Notes/assets/aaa/img-abc.webp',
      },
      true,
      'D:\\Notes\\sub\\aaa.md'
    ),
    '../assets/aaa/img-abc.webp'
  );
});

test('Typora-style image directory templates (${filename}, ${filename}.assets, relative paths) resolve accurately on Windows and macOS', () => {
  assert.equal(isRelativeOrTemplateImageDir('./${filename}'), true);
  assert.equal(isRelativeOrTemplateImageDir('./${filename}.assets'), true);
  assert.equal(isRelativeOrTemplateImageDir('D:\\ImgStore'), false);
  assert.equal(isRelativeOrTemplateImageDir('D:\\ImgStore\\${filename}'), true);
  assert.equal(previewImageDirExample('./${filename}'), 'aaa.md → ./aaa/image.png');
  assert.equal(
    previewImageDirExample('./${filename}.assets'),
    'aaa.md → ./aaa.assets/image.png'
  );

  // Windows Typora same-name folder: aaa.md -> D:\Notes\aaa
  assert.deepEqual(
    resolveDesktopImageSaveTarget({
      docFilePath: 'D:\\Notes\\aaa.md',
      customImageDir: './${filename}',
      imagePathStyle: 'relative',
    }),
    {
      docFilePath: 'D:\\Notes\\aaa.md',
      customImageDir: 'D:\\Notes\\aaa',
      storageKind: 'doc-template',
      preferRelativePath: true,
    }
  );

  // macOS Typora .assets folder: /Users/alice/notes/架构设计.md -> /Users/alice/notes/架构设计.assets
  assert.deepEqual(
    resolveDesktopImageSaveTarget({
      docFilePath: '/Users/alice/notes/架构设计.md',
      customImageDir: './${filename}.assets',
      imagePathStyle: 'relative',
    }),
    {
      docFilePath: '/Users/alice/notes/架构设计.md',
      customImageDir: '/Users/alice/notes/架构设计.assets',
      storageKind: 'doc-template',
      preferRelativePath: true,
    }
  );

  // Parent-level relative template with ${dirname} and ${filename}
  assert.deepEqual(
    resolveDesktopImageSaveTarget({
      docFilePath: 'D:\\Vault\\Blog\\post-1.md',
      customImageDir: '../assets/${dirname}/${filename}',
      imagePathStyle: 'relative',
    }),
    {
      docFilePath: 'D:\\Vault\\Blog\\post-1.md',
      customImageDir: 'D:\\Vault\\assets\\Blog\\post-1',
      storageKind: 'doc-template',
      preferRelativePath: true,
    }
  );

  // Unsaved draft with template falls back safely to defaultDocDir without relative link
  assert.deepEqual(
    resolveDesktopImageSaveTarget({
      docFilePath: undefined,
      docTitle: '未命名文稿',
      customImageDir: './${filename}',
      defaultDocDir: 'D:\\DefaultDocs',
      imagePathStyle: 'relative',
    }),
    {
      docFilePath: 'D:\\DefaultDocs\\_draft.md',
      customImageDir: 'D:\\DefaultDocs\\images',
      storageKind: 'default-doc-sibling',
      preferRelativePath: false,
    }
  );

  assert.equal(
    computeRelativeImagePathFromDoc('D:\\Notes\\aaa.md', 'D:\\Notes\\aaa\\pic.png'),
    './aaa/pic.png'
  );
  assert.equal(
    computeRelativeImagePathFromDoc('C:\\Notes\\aaa.md', 'D:\\Other\\pic.png'),
    null
  );
});

test('insertImageMarkdown & parseInlineTokens handle local paths with spaces and parentheses cleanly', () => {
  const insertedSimple = insertImageMarkdown(
    '1、',
    2,
    2,
    'image',
    'D:/Notes/images/img-1.webp'
  );
  assert.equal(insertedSimple.value, '1、\n![image](D:/Notes/images/img-1.webp)\n');

  const pathWithSpaces = 'C:/Users/Zhang San/Documents/MarkLite/images/img (1).webp';
  const insertedSpaced = insertImageMarkdown('', 0, 0, 'image', pathWithSpaces);
  assert.equal(insertedSpaced.value, `![image](<${pathWithSpaces}>)\n`);

  const tokens = parseInlineTokens(insertedSpaced.value.trim());
  assert.deepEqual(tokens, [
    { type: 'image', alt: 'image', src: pathWithSpaces },
  ]);
  assert.deepEqual(extractImageSources(insertedSpaced.value), [pathWithSpaces]);
});

test('formatImageMarkdown outputs clean Markdown syntax and handles special characters', () => {
  assert.equal(
    formatImageMarkdown('架构图', 'images/arch.webp'),
    '![架构图](images/arch.webp)'
  );
  assert.equal(formatImageMarkdown('', 'https://example.com/a.png'), '![](https://example.com/a.png)');
  assert.equal(
    formatImageMarkdown('图[1]\n说明', 'images/my photo (1).png'),
    '![图\\[1\\] 说明](<images/my photo (1).png>)'
  );
  assert.equal(formatImageMarkdown('ignored', '   '), '');
});

test('getThemeCssVariables exposes full theme palette and structural tokens for direct CSSOM application', () => {
  const obsidianVars = getThemeCssVariables(getThemeById('obsidian'));
  assert.equal(obsidianVars['--bg-canvas'], '#111215');
  assert.equal(obsidianVars['--text-primary'], '#e6e8ec');
  assert.equal(obsidianVars['--style-clip'], 'none');

  const cyberVars = getThemeCssVariables(getThemeById('cyberpunk'));
  assert.equal(cyberVars['--bg-canvas'], '#080911');
  assert.notEqual(cyberVars['--style-pattern'], 'none');
  assert.ok(cyberVars['--style-clip'].startsWith('polygon('));
});

test('index.html contains no inline <style> tags that would disable Tauri CSP unsafe-inline', () => {
  const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
  assert.equal(/<style[\s>]/i.test(html), false, 'index.html must not contain inline <style> tags');
});


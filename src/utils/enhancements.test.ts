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
import {
  buildAllThemesStylesheet,
  CORE_THEMES,
  EXTENDED_THEMES,
  getActiveThemeId,
  getThemeById,
  MINIMALIST_THEMES,
  setActiveThemeId,
  subscribeActiveTheme,
} from '../constants/themes';
import {
  buildBrandMarkSvgMarkup,
  resolveStyledFileColors,
} from './styleIcons';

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

function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const n = Number.parseInt(clean, 16);
  const toLinear = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const r = toLinear((n >> 16) & 255);
  const g = toLinear((n >> 8) & 255);
  const b = toLinear(n & 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

test('theme system provides 4 core themes + 20 creative structural UI styles with WCAG AA contrast and compact CSS output', () => {
  assert.equal(CORE_THEMES.length, 4);
  assert.equal(EXTENDED_THEMES.length, 20);
  assert.equal(MINIMALIST_THEMES.length, 24);

  const ids = new Set(MINIMALIST_THEMES.map((t) => t.id));
  assert.equal(ids.size, 24);
  for (const requiredId of [
    'pure',
    'paper',
    'mist',
    'obsidian',
    'pixel',
    'cartoon',
    'toy',
    'clay',
    'cyberpunk',
    'win98',
    'notebook',
    'blueprint',
  ] as const) {
    assert.ok(ids.has(requiredId), `missing required style ${requiredId}`);
  }

  const archetypes = new Set(EXTENDED_THEMES.map((t) => t.style.archetype));
  assert.ok(archetypes.size >= 10, `expected diverse structural archetypes, got ${archetypes.size}`);

  for (const theme of MINIMALIST_THEMES) {
    for (const [key, val] of Object.entries(theme.palette)) {
      assert.match(val, /^#[0-9a-fA-F]{6}$/, `${theme.id}.${key} invalid hex ${val}`);
    }
    const inkOnCanvas = contrastRatio(theme.palette.ink, theme.palette.canvas);
    const inkOnSurface = contrastRatio(theme.palette.ink, theme.palette.surface);
    assert.ok(
      inkOnCanvas >= 4.5,
      `${theme.id} ink/canvas contrast ${inkOnCanvas.toFixed(2)} < 4.5`
    );
    assert.ok(
      inkOnSurface >= 4.5,
      `${theme.id} ink/surface contrast ${inkOnSurface.toFixed(2)} < 4.5`
    );
  }

  const css = buildAllThemesStylesheet();
  assert.ok(css.startsWith('@media screen{'));
  assert.ok(css.includes('[data-theme="pixel"]'));
  assert.ok(css.includes('[data-theme="cyberpunk"]'));
  assert.ok(css.includes('[data-theme="cartoon"]'));
  assert.ok(css.includes('[data-theme="toy"]'));
  assert.ok(css.includes('--style-ctrl-shadow:'));
  assert.ok(css.includes('--style-clip:polygon('));
  assert.ok(css.length < 24000, `stylesheet unexpectedly large: ${css.length} chars`);
});

test('style-adaptive icons produce distinct valid SVGs and harmonized file palettes across styles', () => {
  const svgsByArchetype = new Set<string>();
  for (const t of MINIMALIST_THEMES) {
    const svg = buildBrandMarkSvgMarkup(t.id);
    assert.ok(svg.startsWith('<svg ') && svg.endsWith('</svg>'), `${t.id} invalid brand SVG`);
    svgsByArchetype.add(`${t.style.archetype}:${svg}`);

    const mdPalette = resolveStyledFileColors('markdown', t);
    assert.match(mdPalette.base, /^#[0-9a-fA-F]{6}$/);
    assert.match(mdPalette.glyph, /^#[0-9a-fA-F]{6}$/);
  }
  assert.ok(svgsByArchetype.size >= 14, 'expected distinct brand icon designs across archetypes');
  assert.ok(buildBrandMarkSvgMarkup('pixel').includes('shape-rendering="crispEdges"'));
  assert.ok(buildBrandMarkSvgMarkup('win98').includes('#000080'));
  assert.equal(resolveStyledFileColors('pdf', getThemeById('gameboy')).outline, '#0f380f');
  assert.equal(resolveStyledFileColors('docx', getThemeById('manga')).glyph, '#111111');

  let notified = 0;
  const unsub = subscribeActiveTheme(() => {
    notified += 1;
  });
  setActiveThemeId('cyberpunk');
  assert.equal(getActiveThemeId(), 'cyberpunk');
  assert.equal(notified, 1);
  setActiveThemeId('pure');
  unsub();
});


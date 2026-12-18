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
  EXTENDED_THEME_FILTERS,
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
import {
  adaptLucideNodesToSpec,
  buildStyleIconSpec,
  buildStyleIconSvgMarkup,
  serializeStyleIconSpec,
  STYLE_ICON_NAMES,
} from './styleIconEngine';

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

test('theme system provides 4 core themes + 100 creative structural UI styles with WCAG AA contrast and compact CSS output', () => {
  assert.equal(CORE_THEMES.length, 4);
  assert.equal(EXTENDED_THEMES.length, 100);
  assert.equal(MINIMALIST_THEMES.length, 104);

  const ids = new Set(MINIMALIST_THEMES.map((t) => t.id));
  assert.equal(ids.size, 104);
  for (const requiredId of [
    'pure',
    'paper',
    'mist',
    'obsidian',
    'pixel',
    'gameboy',
    'famicom',
    'dos_blue',
    'casio_watch',
    'cartoon',
    'toy',
    'clay',
    'candy',
    'american_comic',
    'plush_cloud',
    'cyberpunk',
    'vaporwave_95',
    'starship_bridge',
    'radar_sonar',
    'win98',
    'macos_platinum',
    'mini_disc',
    'notebook',
    'blueprint',
    'kraft_notebook',
    'darkroom_silver',
    'scroll',
    'blue_porcelain',
    'huizhou_ink',
    'nordic_pine',
    'moonlit_lake',
    'bauhaus_primary',
    'velvet_opera',
  ] as const) {
    assert.ok(ids.has(requiredId), `missing required style ${requiredId}`);
  }

  const expectedCreativeCategories = [
    'pixel',
    'playful',
    'scifi',
    'retro',
    'paperart',
    'oriental',
    'nature',
    'avant',
  ] as const;
  assert.equal(EXTENDED_THEME_FILTERS.length, 9);
  for (const cat of expectedCreativeCategories) {
    assert.ok(
      EXTENDED_THEME_FILTERS.some((f) => f.id === cat),
      `missing filter category ${cat}`
    );
    const catCount = EXTENDED_THEMES.filter((t) => t.category === cat).length;
    assert.ok(catCount >= 10, `expected at least 10 themes in ${cat}, got ${catCount}`);
  }

  const darkCount = EXTENDED_THEMES.filter((t) => t.isDark).length;
  const lightCount = EXTENDED_THEMES.length - darkCount;
  assert.ok(darkCount >= 30 && lightCount >= 30, `expected balanced light/dark mix, got ${lightCount} light / ${darkCount} dark`);

  const archetypes = new Set(MINIMALIST_THEMES.map((t) => t.style.archetype));
  assert.equal(archetypes.size, 14, `expected all 14 structural archetypes, got ${archetypes.size}`);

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
  assert.ok(css.includes('[data-theme="blue_porcelain"]'));
  assert.ok(css.includes('[data-theme="bauhaus_primary"]'));
  assert.ok(css.includes('[data-theme="dos_blue"]'));
  assert.ok(css.includes('[data-theme="nordic_pine"]'));
  assert.ok(css.includes('--style-ctrl-shadow:'));
  assert.ok(css.includes('--style-clip:polygon('));
  assert.ok(css.length < 95000, `stylesheet unexpectedly large: ${css.length} chars`);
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

test('StyleIcon engine renders valid and structurally distinct SVGs across all 14 ThemeArchetypes and 22 icons', () => {
  assert.ok(STYLE_ICON_NAMES.length >= 20, `expected at least 20 style icons, got ${STYLE_ICON_NAMES.length}`);

  // Verify every icon across all 24 themes renders valid SVG with non-empty primitives
  for (const name of STYLE_ICON_NAMES) {
    const archetypeOutputs = new Map<string, string>();
    for (const theme of MINIMALIST_THEMES) {
      const spec = buildStyleIconSpec(name, theme.id, false);
      assert.ok(spec.elements.length > 0, `${name}@${theme.id} should produce SVG primitives`);
      const svg = buildStyleIconSvgMarkup(name, theme.id, false);
      assert.ok(
        svg.startsWith('<svg ') && svg.endsWith('</svg>'),
        `${name}@${theme.id} produced invalid SVG markup`
      );
      if (!archetypeOutputs.has(theme.style.archetype)) {
        archetypeOutputs.set(theme.style.archetype, svg);
      }
    }
    // All 14 archetypes must exist and produce genuinely distinct SVG structures
    assert.equal(archetypeOutputs.size, 14, `${name} should cover all 14 ThemeArchetypes`);
    const uniqueSvgs = new Set(archetypeOutputs.values());
    assert.equal(
      uniqueSvgs.size,
      14,
      `${name} should produce 14 distinct SVG structures across archetypes, got ${uniqueSvgs.size}`
    );
  }

  // Pixel & Win98 must use integer crispEdges pixel art
  const pixelPalette = buildStyleIconSvgMarkup('appearance', 'pixel');
  assert.ok(pixelPalette.includes('shape-rendering="crispEdges"'));
  assert.ok(pixelPalette.includes('viewBox="0 0 16 16"'));
  assert.ok(pixelPalette.includes('<rect '));

  const win98Folder = buildStyleIconSvgMarkup('storage', 'win98');
  assert.ok(win98Folder.includes('shape-rendering="crispEdges"'));
  assert.ok(win98Folder.includes('#f5d033'), 'win98 folder should use classic yellow bevel fill');

  // Gameboy must strictly use DMG 4-shade olive green palette
  const gbPalette = buildStyleIconSvgMarkup('appearance', 'gameboy');
  assert.ok(gbPalette.includes('shape-rendering="crispEdges"'));
  assert.ok(gbPalette.includes('#0f380f'));
  assert.ok(gbPalette.includes('#8bac0f'));
  assert.ok(!gbPalette.includes('#ef4444'), 'gameboy icon must not leak non-DMG red');

  // Cartoon vs Manga vs Toy vs Cyber vs Clay vs Candy vs Scroll visual signatures
  const cartoonEdit = buildStyleIconSvgMarkup('editor', 'cartoon');
  assert.ok(cartoonEdit.includes('translate(1.15 1.15)'), 'cartoon icon should include crisp offset shadow');
  assert.ok(cartoonEdit.includes('stroke-width="1.85"'));

  const mangaEdit = buildStyleIconSvgMarkup('editor', 'manga');
  assert.ok(mangaEdit.includes('#111111'));
  assert.ok(!mangaEdit.includes('#f59e0b'), 'manga icon should stay monochrome ink');

  const toySync = buildStyleIconSvgMarkup('sync', 'toy');
  assert.ok(toySync.includes('translate(0 1.45)'), 'toy icon should include 3D plastic lower extrusion');
  assert.ok(toySync.includes('stroke="#ffffff"'), 'toy icon should include glossy top sheen');

  const cyberAbout = buildStyleIconSvgMarkup('about', 'cyberpunk');
  assert.ok(cyberAbout.includes('#00e5ff'), 'cyber icon should use neon cyan stroke');
  assert.ok(cyberAbout.includes('stroke-linejoin="miter"'), 'cyber icon should use crisp angular joints');

  const clayStorage = buildStyleIconSvgMarkup('storage', 'clay');
  assert.ok(clayStorage.includes('translate(0 1.4)'), 'clay icon should have soft pillow drop cushion');
  assert.ok(!clayStorage.includes('#111111'), 'clay icon should avoid harsh black strokes');

  const candyStorage = buildStyleIconSvgMarkup('storage', 'candy');
  assert.ok(candyStorage.includes('stroke="#ffffff" stroke-width="4.1"'), 'candy icon should have die-cut white vinyl sticker halo');

  const scrollInactive = buildStyleIconSvgMarkup('appearance', 'scroll', false);
  const scrollActive = buildStyleIconSvgMarkup('appearance', 'scroll', true);
  assert.ok(scrollInactive.includes('#a82c1c'), 'scroll icon should use cinnabar red seal ink');
  assert.ok(scrollActive.includes('fill="#a82c1c"'), 'active scroll icon should render solid cinnabar seal');
  assert.notEqual(scrollInactive, scrollActive, 'scroll active and inactive seal styles should differ');

  // Universal Lucide adapter must also produce distinct valid SVGs across all 14 archetypes
  const sampleLucideNode = [
    ['path', { d: 'M12 7v14' }],
    ['path', { d: 'M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z' }],
  ] as const;
  const adaptedByArchetype = new Map<string, string>();
  for (const theme of MINIMALIST_THEMES) {
    const svg = serializeStyleIconSpec(adaptLucideNodesToSpec(sampleLucideNode, theme.id, 'amber'));
    assert.ok(svg.startsWith('<svg ') && svg.endsWith('</svg>'));
    if (!adaptedByArchetype.has(theme.style.archetype)) {
      adaptedByArchetype.set(theme.style.archetype, svg);
    }
  }
  assert.equal(new Set(adaptedByArchetype.values()).size, 14, 'universal icon adapter should distinguish all 14 archetypes');
});



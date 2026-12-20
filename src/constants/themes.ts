import type {
  MarkdownDocument,
  ThemeArchetype,
  ThemeCategory,
  ThemeConfig,
  ThemeId,
  ThemePalette,
  ThemeStyleSpec,
} from '../types/editor';

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = Number.parseInt(full, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r},${g},${b},${alpha})`;
}

function parseRgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHexByte(v: number): string {
  return Math.max(0, Math.min(255, Math.round(v)))
    .toString(16)
    .padStart(2, '0');
}

function mixHex(hexA: string, hexB: string, ratioB: number): string {
  const [r1, g1, b1] = parseRgb(hexA);
  const [r2, g2, b2] = parseRgb(hexB);
  const w = Math.max(0, Math.min(1, ratioB));
  return `#${toHexByte(r1 + (r2 - r1) * w)}${toHexByte(g1 + (g2 - g1) * w)}${toHexByte(b1 + (b2 - b1) * w)}`;
}

function relLuminance(hex: string): number {
  const [r, g, b] = parseRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function pickReadableFg(bgHex: string, darkCandidate = '#111318'): string {
  const lumBg = relLuminance(bgHex);
  const cWhite = 1.05 / (lumBg + 0.05);
  const cDark = (lumBg + 0.05) / (relLuminance(darkCandidate) + 0.05);
  return cWhite >= cDark ? '#ffffff' : darkCandidate;
}

type StyleRecipeId =
  | 'minimal'
  | 'pixel_dot'
  | 'pixel_lcd'
  | 'cartoon_pop'
  | 'toy_stud'
  | 'clay_puff'
  | 'candy_dash'
  | 'cyber_chamfer'
  | 'mecha_chamfer'
  | 'synth_laser'
  | 'crt_scan'
  | 'holo_glass'
  | 'win98_bevel'
  | 'brutal_block'
  | 'typewriter_rule'
  | 'journal_grid'
  | 'blueprint_grid'
  | 'oriental_scroll'
  | 'dot_grid'
  | 'linen_weave'
  | 'chalk_board'
  | 'porcelain_frame'
  | 'deco_double'
  | 'swiss_rule'
  | 'soft_nature'
  | 'diagonal_hatch';

function buildStyleRecipe(
  recipe: StyleRecipeId,
  badge: string,
  strong: string,
  accent: string,
  isDark: boolean
): ThemeStyleSpec {
  const accentTint = hexToRgba(accent, isDark ? 0.16 : 0.14);

  switch (recipe) {
    case 'pixel_dot':
      return {
        archetype: 'pixel',
        styleBadge: badge,
        radiusScale: 'none',
        borderWidth: '2px',
        borderStyle: 'solid',
        controlShadow: `2px 2px 0 ${strong}`,
        cardShadow: `4px 4px 0 ${strong}`,
        canvasPattern: `radial-gradient(${hexToRgba(strong, isDark ? 0.24 : 0.16)} 1px,transparent 1px)`,
        canvasPatternSize: '12px 12px',
      };
    case 'pixel_lcd':
      return {
        archetype: 'pixel',
        styleBadge: badge,
        radiusScale: 'none',
        borderWidth: '2px',
        borderStyle: 'solid',
        controlShadow: `2px 2px 0 ${strong}`,
        cardShadow: `4px 4px 0 ${strong}`,
        canvasPattern: `linear-gradient(${hexToRgba(strong, 0.09)} 1px,transparent 1px),linear-gradient(90deg,${hexToRgba(strong, 0.09)} 1px,transparent 1px)`,
        canvasPatternSize: '6px 6px',
      };
    case 'cartoon_pop':
      return {
        archetype: 'cartoon',
        styleBadge: badge,
        radiusScale: 'bubbly',
        borderWidth: '2px',
        borderStyle: 'solid',
        controlShadow: `2px 2px 0 ${strong}`,
        cardShadow: `4px 4px 0 ${strong}`,
        canvasPattern: `radial-gradient(${hexToRgba(strong, 0.13)} 1.25px,transparent 1.25px)`,
        canvasPatternSize: '14px 14px',
      };
    case 'toy_stud':
      return {
        archetype: 'toy',
        styleBadge: badge,
        radiusScale: 'bubbly',
        borderWidth: '2px',
        borderStyle: 'solid',
        controlShadow: `0 3px 0 ${strong},inset 0 1.5px 0 rgba(255,255,255,.65)`,
        cardShadow: `0 5px 0 ${strong},inset 0 2px 0 rgba(255,255,255,.75)`,
        canvasPattern: `radial-gradient(circle,${hexToRgba(strong, 0.15)} 2px,transparent 2.5px)`,
        canvasPatternSize: '18px 18px',
      };
    case 'clay_puff':
      return {
        archetype: 'clay',
        styleBadge: badge,
        radiusScale: 'pill',
        borderWidth: '1.5px',
        borderStyle: 'solid',
        controlShadow: `4px 4px 10px ${hexToRgba(accent, 0.15)},-3px -3px 8px rgba(255,255,255,${isDark ? '.07' : '.88'}),inset 0 2px 3px rgba(255,255,255,${isDark ? '.12' : '.88'})`,
        cardShadow: `8px 8px 18px ${hexToRgba(accent, 0.16)},-5px -5px 14px rgba(255,255,255,${isDark ? '.06' : '.92'}),inset 0 2px 4px rgba(255,255,255,${isDark ? '.12' : '.88'})`,
        canvasPattern: `radial-gradient(at 20% 20%,${accentTint} 0,transparent 55%)`,
        canvasPatternSize: '100% 100%',
      };
    case 'candy_dash':
      return {
        archetype: 'candy',
        styleBadge: badge,
        radiusScale: 'pill',
        borderWidth: '2px',
        borderStyle: 'dashed',
        controlShadow: `0 3px 0 ${strong}`,
        cardShadow: `0 5px 0 ${strong}`,
        canvasPattern: `radial-gradient(${hexToRgba(accent, 0.15)} 1.75px,transparent 1.75px)`,
        canvasPatternSize: '16px 16px',
      };
    case 'cyber_chamfer':
      return {
        archetype: 'cyber',
        styleBadge: badge,
        radiusScale: 'none',
        chamfer: true,
        borderWidth: '1.5px',
        borderStyle: 'solid',
        controlShadow: `0 0 10px ${hexToRgba(strong, 0.34)},inset 0 0 6px ${hexToRgba(strong, 0.15)}`,
        cardShadow: `0 0 18px ${hexToRgba(strong, 0.25)},inset 0 0 10px ${hexToRgba(accent, 0.1)}`,
        canvasPattern: `linear-gradient(${hexToRgba(strong, 0.08)} 1px,transparent 1px),linear-gradient(90deg,${hexToRgba(strong, 0.08)} 1px,transparent 1px)`,
        canvasPatternSize: '24px 24px',
      };
    case 'mecha_chamfer':
      return {
        archetype: 'cyber',
        styleBadge: badge,
        radiusScale: 'none',
        chamfer: true,
        borderWidth: '1.5px',
        borderStyle: 'solid',
        controlShadow: `2px 2px 0 ${hexToRgba(accent, 0.5)}`,
        cardShadow: `0 0 15px ${hexToRgba(accent, 0.18)}`,
        canvasPattern: `linear-gradient(${hexToRgba(accent, 0.07)} 1px,transparent 1px),linear-gradient(90deg,${hexToRgba(accent, 0.07)} 1px,transparent 1px)`,
        canvasPatternSize: '30px 30px',
      };
    case 'synth_laser':
      return {
        archetype: 'synthwave',
        styleBadge: badge,
        radiusScale: 'crisp',
        borderWidth: '1.5px',
        borderStyle: 'solid',
        controlShadow: `0 0 12px ${hexToRgba(accent, 0.35)}`,
        cardShadow: `0 0 20px ${hexToRgba(strong, 0.28)}`,
        canvasPattern: `linear-gradient(${hexToRgba(strong, 0.1)} 1px,transparent 1px),linear-gradient(90deg,${hexToRgba(accent, 0.08)} 1px,transparent 1px)`,
        canvasPatternSize: '28px 28px',
      };
    case 'crt_scan':
      return {
        archetype: 'terminal',
        styleBadge: badge,
        radiusScale: 'crisp',
        borderWidth: '1.5px',
        borderStyle: 'solid',
        controlShadow: `0 0 9px ${hexToRgba(strong, 0.3)}`,
        cardShadow: `0 0 16px ${hexToRgba(strong, 0.22)}`,
        canvasPattern: `repeating-linear-gradient(0deg,${hexToRgba(strong, 0.06)} 0,${hexToRgba(strong, 0.06)} 1px,transparent 1px,transparent 4px)`,
        canvasPatternSize: '100% 4px',
      };
    case 'holo_glass':
      return {
        archetype: 'glass',
        styleBadge: badge,
        radiusScale: 'bubbly',
        borderWidth: '1px',
        borderStyle: 'solid',
        controlShadow: `0 4px 12px ${hexToRgba(accent, 0.14)},inset 0 1px 0 rgba(255,255,255,${isDark ? '.2' : '.92'})`,
        cardShadow: `0 10px 26px ${hexToRgba(accent, 0.16)},inset 0 1px 0 rgba(255,255,255,${isDark ? '.2' : '.92'})`,
        canvasPattern: `radial-gradient(at 15% 15%,${hexToRgba(accent, 0.2)} 0,transparent 52%),radial-gradient(at 85% 82%,${hexToRgba(strong, 0.18)} 0,transparent 52%)`,
        canvasPatternSize: '100% 100%',
      };
    case 'win98_bevel':
      return {
        archetype: 'win98',
        styleBadge: badge,
        radiusScale: 'none',
        borderWidth: '1px',
        borderStyle: 'solid',
        controlShadow:
          'inset 1.5px 1.5px 0 #fff,inset -1.5px -1.5px 0 #404040,inset 2.5px 2.5px 0 #dfdfdf,inset -2.5px -2.5px 0 #808080',
        cardShadow:
          'inset 1.5px 1.5px 0 #fff,inset -1.5px -1.5px 0 #404040,2px 2px 0 #000',
      };
    case 'brutal_block':
      return {
        archetype: 'cartoon',
        styleBadge: badge,
        radiusScale: 'none',
        borderWidth: '2px',
        borderStyle: 'solid',
        controlShadow: `3px 3px 0 ${strong}`,
        cardShadow: `5px 5px 0 ${strong}`,
        canvasPattern: `radial-gradient(${hexToRgba(strong, 0.14)} 1px,transparent 1px)`,
        canvasPatternSize: '16px 16px',
      };
    case 'typewriter_rule':
      return {
        archetype: 'editorial',
        styleBadge: badge,
        radiusScale: 'crisp',
        borderWidth: '3px',
        borderStyle: 'double',
        controlShadow: `0 2px 0 ${strong}`,
        cardShadow: `0 3px 0 ${hexToRgba(strong, 0.55)}`,
        canvasPattern: `repeating-linear-gradient(0deg,transparent 0,transparent 27px,${hexToRgba(strong, 0.16)} 27px,${hexToRgba(strong, 0.16)} 28px)`,
        canvasPatternSize: '100% 28px',
      };
    case 'journal_grid':
      return {
        archetype: 'notebook',
        styleBadge: badge,
        radiusScale: 'standard',
        borderWidth: '1.5px',
        borderStyle: 'dashed',
        controlShadow: `1px 2px 0 ${hexToRgba(strong, 0.3)}`,
        cardShadow: `2px 3px 0 ${hexToRgba(strong, 0.3)}`,
        canvasPattern: `linear-gradient(${hexToRgba(accent, 0.1)} 1px,transparent 1px),linear-gradient(90deg,${hexToRgba(accent, 0.1)} 1px,transparent 1px)`,
        canvasPatternSize: '18px 18px',
      };
    case 'blueprint_grid':
      return {
        archetype: 'blueprint',
        styleBadge: badge,
        radiusScale: 'none',
        borderWidth: '1.5px',
        borderStyle: 'solid',
        controlShadow: '2px 2px 0 rgba(5,25,46,.55)',
        cardShadow: '4px 4px 0 rgba(5,25,46,.55)',
        canvasPattern: `linear-gradient(${hexToRgba(strong, 0.17)} 1px,transparent 1px),linear-gradient(90deg,${hexToRgba(strong, 0.17)} 1px,transparent 1px)`,
        canvasPatternSize: '20px 20px',
      };
    case 'oriental_scroll':
      return {
        archetype: 'editorial',
        styleBadge: badge,
        radiusScale: 'crisp',
        borderWidth: '3px',
        borderStyle: 'double',
        controlShadow: 'none',
        cardShadow: `0 2px 10px ${hexToRgba(accent, 0.12)}`,
        canvasPattern: `repeating-linear-gradient(90deg,transparent 0,transparent 47px,${hexToRgba(strong, 0.13)} 47px,${hexToRgba(strong, 0.13)} 48px)`,
        canvasPatternSize: '48px 100%',
      };
    case 'dot_grid':
      return {
        archetype: 'notebook',
        styleBadge: badge,
        radiusScale: 'standard',
        borderWidth: '1.5px',
        borderStyle: 'dotted',
        controlShadow: `0 2px 0 ${hexToRgba(strong, 0.28)}`,
        cardShadow: `0 4px 12px ${hexToRgba(strong, 0.14)}`,
        canvasPattern: `radial-gradient(${hexToRgba(strong, isDark ? 0.25 : 0.22)} 1.1px,transparent 1.1px)`,
        canvasPatternSize: '15px 15px',
      };
    case 'linen_weave':
      return {
        archetype: 'notebook',
        styleBadge: badge,
        radiusScale: 'crisp',
        borderWidth: '1.5px',
        borderStyle: 'solid',
        controlShadow: `1px 1px 0 ${hexToRgba(strong, 0.26)}`,
        cardShadow: `0 4px 14px ${hexToRgba(strong, 0.14)}`,
        canvasPattern: `repeating-linear-gradient(45deg,${hexToRgba(strong, 0.05)} 0,${hexToRgba(strong, 0.05)} 1px,transparent 1px,transparent 7px),repeating-linear-gradient(-45deg,${hexToRgba(strong, 0.04)} 0,${hexToRgba(strong, 0.04)} 1px,transparent 1px,transparent 7px)`,
        canvasPatternSize: '14px 14px',
      };
    case 'chalk_board':
      return {
        archetype: 'blueprint',
        styleBadge: badge,
        radiusScale: 'crisp',
        borderWidth: '2px',
        borderStyle: 'dashed',
        controlShadow: `0 2px 0 ${hexToRgba(strong, 0.35)}`,
        cardShadow: `0 6px 18px rgba(0,0,0,.35)`,
        canvasPattern: `radial-gradient(${hexToRgba(strong, 0.08)} 1px,transparent 1px)`,
        canvasPatternSize: '10px 10px',
      };
    case 'porcelain_frame':
      return {
        archetype: 'editorial',
        styleBadge: badge,
        radiusScale: 'standard',
        borderWidth: '3px',
        borderStyle: 'double',
        controlShadow: `0 2px 6px ${hexToRgba(accent, 0.14)}`,
        cardShadow: `0 8px 22px ${hexToRgba(accent, 0.14)}`,
        canvasPattern: `radial-gradient(at 85% 12%,${hexToRgba(accent, 0.11)} 0,transparent 48%)`,
        canvasPatternSize: '100% 100%',
      };
    case 'deco_double':
      return {
        archetype: 'editorial',
        styleBadge: badge,
        radiusScale: 'none',
        borderWidth: '3px',
        borderStyle: 'double',
        controlShadow: `0 0 0 1px ${hexToRgba(accent, 0.45)}`,
        cardShadow: `0 10px 26px rgba(0,0,0,${isDark ? '.45' : '.14'})`,
        canvasPattern: `repeating-linear-gradient(135deg,${hexToRgba(strong, 0.07)} 0,${hexToRgba(strong, 0.07)} 1px,transparent 1px,transparent 18px)`,
        canvasPatternSize: '26px 26px',
      };
    case 'swiss_rule':
      return {
        archetype: 'minimal',
        styleBadge: badge,
        radiusScale: 'none',
        borderWidth: '2px',
        borderStyle: 'solid',
        controlShadow: `2px 2px 0 ${hexToRgba(strong, 0.35)}`,
        cardShadow: `4px 4px 0 ${hexToRgba(strong, 0.22)}`,
        canvasPattern: `linear-gradient(90deg,${hexToRgba(strong, 0.08)} 1px,transparent 1px)`,
        canvasPatternSize: '40px 100%',
      };
    case 'soft_nature':
      return {
        archetype: 'glass',
        styleBadge: badge,
        radiusScale: 'bubbly',
        borderWidth: '1px',
        borderStyle: 'solid',
        controlShadow: `0 3px 10px ${hexToRgba(accent, 0.14)}`,
        cardShadow: `0 10px 24px ${hexToRgba(accent, isDark ? 0.22 : 0.12)}`,
        canvasPattern: `radial-gradient(at 12% 18%,${hexToRgba(accent, isDark ? 0.18 : 0.12)} 0,transparent 56%),radial-gradient(at 88% 84%,${hexToRgba(strong, isDark ? 0.15 : 0.1)} 0,transparent 50%)`,
        canvasPatternSize: '100% 100%',
      };
    case 'diagonal_hatch':
      return {
        archetype: 'cartoon',
        styleBadge: badge,
        radiusScale: 'crisp',
        borderWidth: '2px',
        borderStyle: 'solid',
        controlShadow: `2px 2px 0 ${strong}`,
        cardShadow: `4px 4px 0 ${strong}`,
        canvasPattern: `repeating-linear-gradient(-45deg,${hexToRgba(strong, isDark ? 0.1 : 0.06)} 0,${hexToRgba(strong, isDark ? 0.1 : 0.06)} 1px,transparent 1px,transparent 10px)`,
        canvasPatternSize: '14px 14px',
      };
    default:
      return {
        archetype: 'minimal',
        styleBadge: badge,
        radiusScale: 'standard',
        borderWidth: '1px',
        borderStyle: 'solid',
        controlShadow: 'none',
        cardShadow: 'none',
      };
  }
}

interface CompactStyleEntry {
  id: ThemeId;
  name: string;
  subtitle: string;
  category: ThemeCategory;
  isDark: boolean;
  font: 'sans' | 'serif' | 'mono';
  recipe: StyleRecipeId;
  badge: string;
  canvas: string;
  surface: string;
  ink: string;
  strong: string;
  accent: string;
  archetypeOverride?: ThemeArchetype;
}

function synthesizeTheme(spec: CompactStyleEntry): ThemeConfig {
  const { canvas, surface, ink, strong, accent, isDark } = spec;
  const highBorderContrast =
    spec.recipe === 'cartoon_pop' ||
    spec.recipe === 'brutal_block' ||
    spec.recipe === 'pixel_dot' ||
    spec.recipe === 'diagonal_hatch';

  const subtle = mixHex(canvas, ink, isDark ? 0.08 : 0.06);
  const hover = mixHex(canvas, ink, isDark ? 0.14 : 0.105);
  const inkSecondary = mixHex(ink, canvas, 0.24);
  const inkMuted = mixHex(ink, canvas, 0.4);
  const hairline = highBorderContrast
    ? mixHex(canvas, strong, 0.72)
    : mixHex(canvas, strong, isDark ? 0.42 : 0.32);
  const codeBg = mixHex(canvas, ink, isDark ? 0.045 : 0.035);
  const codeBorder = highBorderContrast
    ? strong
    : mixHex(canvas, strong, isDark ? 0.58 : 0.48);

  const palette: ThemePalette = {
    canvas,
    surface,
    subtle,
    hover,
    ink,
    inkSecondary,
    inkMuted,
    hairline,
    strong,
    accent,
    accentFg: pickReadableFg(accent),
    codeBg,
    codeBorder,
    kw: isDark ? '#f472b6' : '#be185d',
    prop: isDark ? '#38bdf8' : '#0369a1',
    str: isDark ? '#4ade80' : '#15803d',
    num: isDark ? '#fbbf24' : '#b45309',
  };

  if (spec.id === 'gameboy' || spec.id === 'tamagotchi' || spec.id === 'casio_watch') {
    palette.kw = ink;
    palette.prop = strong;
    palette.str = inkSecondary;
    palette.num = strong;
  } else if (spec.id === 'manga' || spec.id === 'kinetic_mono' || spec.id === 'nextstep_mono') {
    palette.kw = ink;
    palette.prop = inkSecondary;
    palette.str = inkMuted;
    palette.num = ink;
  }

  const style = buildStyleRecipe(spec.recipe, spec.badge, strong, accent, isDark);
  if (spec.archetypeOverride) {
    style.archetype = spec.archetypeOverride;
  }

  return {
    id: spec.id,
    name: spec.name,
    subtitle: spec.subtitle,
    category: spec.category,
    isDark,
    defaultFont: spec.font,
    palette,
    style,
  };
}

/**
 * 4 Core Minimalist Baseline Themes (主推四款极简基准)
 */
export const CORE_THEMES: ThemeConfig[] = [
  {
    id: 'pure',
    name: '素白',
    subtitle: '纯净白纸 · 现代无衬线',
    category: 'core',
    isDark: false,
    defaultFont: 'sans',
    palette: {
      canvas: '#fafafa',
      surface: '#ffffff',
      subtle: '#f3f4f6',
      hover: '#eef0f3',
      ink: '#18181b',
      inkSecondary: '#52525b',
      inkMuted: '#71717a',
      hairline: '#e4e4e7',
      strong: '#d4d4d8',
      accent: '#2563eb',
      accentFg: '#ffffff',
      codeBg: '#f4f4f5',
      codeBorder: '#e4e4e7',
      kw: '#7c3aed',
      prop: '#0369a1',
      str: '#047857',
      num: '#b45309',
    },
    style: buildStyleRecipe('minimal', '极简基准', '#d4d4d8', '#2563eb', false),
  },
  {
    id: 'paper',
    name: '宣纸',
    subtitle: '温润书卷 · 人文衬线',
    category: 'core',
    isDark: false,
    defaultFont: 'serif',
    palette: {
      canvas: '#f6f4ef',
      surface: '#fbfaf7',
      subtle: '#edeae2',
      hover: '#e5e1d7',
      ink: '#1f1e1b',
      inkSecondary: '#57534e',
      inkMuted: '#78716c',
      hairline: '#e2ddd3',
      strong: '#d0c9bc',
      accent: '#9a3412',
      accentFg: '#ffffff',
      codeBg: '#efece4',
      codeBorder: '#dfd9cc',
      kw: '#9a3412',
      prop: '#075985',
      str: '#166534',
      num: '#854d0e',
    },
    style: buildStyleRecipe('minimal', '温润书卷', '#d0c9bc', '#9a3412', false),
  },
  {
    id: 'mist',
    name: '雾灰',
    subtitle: '柔和天光 · 护眼低对比',
    category: 'core',
    isDark: false,
    defaultFont: 'sans',
    palette: {
      canvas: '#f1f4f6',
      surface: '#f8fafb',
      subtle: '#e6ebef',
      hover: '#dce3e8',
      ink: '#1b232a',
      inkSecondary: '#4a5865',
      inkMuted: '#64748b',
      hairline: '#d8e0e6',
      strong: '#c2ced7',
      accent: '#0f766e',
      accentFg: '#ffffff',
      codeBg: '#e8edf1',
      codeBorder: '#d5dee5',
      kw: '#6d28d9',
      prop: '#0f766e',
      str: '#15803d',
      num: '#b45309',
    },
    style: buildStyleRecipe('minimal', '柔和天光', '#c2ced7', '#0f766e', false),
  },
  {
    id: 'obsidian',
    name: '曜石',
    subtitle: '极简碳黑 · 暗夜专注',
    category: 'core',
    isDark: true,
    defaultFont: 'sans',
    palette: {
      canvas: '#111215',
      surface: '#17191d',
      subtle: '#1f2228',
      hover: '#272b33',
      ink: '#e6e8ec',
      inkSecondary: '#a1a7b3',
      inkMuted: '#7e8696',
      hairline: '#262930',
      strong: '#363b45',
      accent: '#3b82f6',
      accentFg: '#ffffff',
      codeBg: '#181b20',
      codeBorder: '#262a32',
      kw: '#c084fc',
      prop: '#38bdf8',
      str: '#34d399',
      num: '#fbbf24',
    },
    style: buildStyleRecipe('minimal', '极简碳黑', '#363b45', '#3b82f6', true),
  },
];

/**
 * 100 Curated Creative Structural Visual Styles across 8 Style Families
 * (20 original styles re-homed + 80 new distinct themes = exact 100 creative styles)
 */
const CREATIVE_STYLE_SPECS: readonly CompactStyleEntry[] = [
  // ==================== 1. 像素电玩 pixel (12 款: 2 原有 + 10 新增) ====================
  { id: 'pixel', name: '像素街机', subtitle: '8-Bit 直角像素框 · 阶梯硬阴影', category: 'pixel', isDark: false, font: 'mono', recipe: 'pixel_dot', badge: '8-Bit 像素', canvas: '#f0ede4', surface: '#faf8f2', ink: '#1d1b27', strong: '#1d1b27', accent: '#dc2626' },
  { id: 'gameboy', name: '掌机童年', subtitle: '四阶橄榄绿液晶屏 · 点阵颗粒', category: 'pixel', isDark: false, font: 'mono', recipe: 'pixel_lcd', badge: 'DMG 液晶', canvas: '#c4d69b', surface: '#d3e3ad', ink: '#0f380f', strong: '#0f380f', accent: '#1e4d1e' },
  { id: 'famicom', name: '红白机卡带', subtitle: '经典酒红鎏金机身 · 8-Bit 复古白', category: 'pixel', isDark: false, font: 'mono', recipe: 'pixel_dot', badge: 'FC 卡带', canvas: '#f4efe6', surface: '#fdfaf3', ink: '#261414', strong: '#7f1d1d', accent: '#b91c1c' },
  { id: 'gbc_berry', name: '掌机莓果', subtitle: '透明莓果粉紫机身 · 像素格栅', category: 'pixel', isDark: false, font: 'mono', recipe: 'pixel_lcd', badge: 'GBC 莓果', canvas: '#f7ebf2', surface: '#fff7fb', ink: '#2c1022', strong: '#9d174d', accent: '#db2777' },
  { id: 'pico8_dark', name: 'PICO-8 暗夜', subtitle: '16 色幻想主机 · 深蓝像素夜空', category: 'pixel', isDark: true, font: 'mono', recipe: 'pixel_dot', badge: 'PICO-8', canvas: '#1d2b53', surface: '#121c38', ink: '#fff1e8', strong: '#ff004d', accent: '#29adff' },
  { id: 'arcade_crt', name: '霓虹街机厅', subtitle: '深夜投币机台 · 紫青像素电光', category: 'pixel', isDark: true, font: 'mono', recipe: 'crt_scan', badge: '街机机台', canvas: '#0d091f', surface: '#161033', ink: '#f5f3ff', strong: '#c026d3', accent: '#22d3ee', archetypeOverride: 'pixel' },
  { id: 'dos_blue', name: '经典 DOS 蓝屏', subtitle: 'Turbo Pascal 深蓝命令行 · 明黄高亮', category: 'pixel', isDark: true, font: 'mono', recipe: 'pixel_lcd', badge: 'DOS 蓝屏', canvas: '#000084', surface: '#0000a8', ink: '#f8fafc', strong: '#55ffff', accent: '#facc15', archetypeOverride: 'terminal' },
  { id: 'c64_retro', name: 'C64 蓝紫终端', subtitle: 'Commodore 64 经典紫蓝屏幕框', category: 'pixel', isDark: true, font: 'mono', recipe: 'pixel_dot', badge: 'C64 终端', canvas: '#352879', surface: '#281d60', ink: '#e0e7ff', strong: '#6c5eb5', accent: '#a5b4fc' },
  { id: 'pixel_rpg', name: '勇者像素卷轴', subtitle: 'JRPG 对话框蓝底白边 · 羊皮纸感', category: 'pixel', isDark: false, font: 'mono', recipe: 'pixel_dot', badge: 'RPG 卷轴', canvas: '#f3e8d2', surface: '#fbf4e4', ink: '#291e12', strong: '#4c351e', accent: '#2563eb' },
  { id: 'dungeon_8bit', name: '地牢火把像素', subtitle: '石砖暗堡微光 · 琥珀火把高反差', category: 'pixel', isDark: true, font: 'mono', recipe: 'pixel_dot', badge: '像素地牢', canvas: '#18141c', surface: '#231d29', ink: '#f4ecd8', strong: '#d97706', accent: '#f97316' },
  { id: 'tamagotchi', name: '电子宠物液晶', subtitle: '淡青灰单色像素屏 · 童年掌心机', category: 'pixel', isDark: false, font: 'mono', recipe: 'pixel_lcd', badge: '电子宠物', canvas: '#cdd8ce', surface: '#dbe5dc', ink: '#18261b', strong: '#2c4230', accent: '#2c4230' },
  { id: 'casio_watch', name: '卡西欧复古表', subtitle: '经典电子表冷灰液晶 · 极简方格', category: 'pixel', isDark: false, font: 'mono', recipe: 'pixel_lcd', badge: '电子表屏', canvas: '#c9cfd4', surface: '#d8dee3', ink: '#12181f', strong: '#27313d', accent: '#1e3a5f' },

  // ==================== 2. 玩具次元 playful (14 款: 4 原有 + 10 新增) ====================
  { id: 'cartoon', name: '卡通漫画', subtitle: '粗黑描边网点 · 波普弹跳圆角', category: 'playful', isDark: false, font: 'sans', recipe: 'cartoon_pop', badge: '波普漫画', canvas: '#fff9db', surface: '#ffffff', ink: '#18181b', strong: '#18181b', accent: '#0284c7' },
  { id: 'toy', name: '积木玩具', subtitle: '3D 立体按键底座 · 高饱和拼搭', category: 'playful', isDark: false, font: 'sans', recipe: 'toy_stud', badge: '立体玩具', canvas: '#f1f6fd', surface: '#ffffff', ink: '#162033', strong: '#3b6fc4', accent: '#ef4444' },
  { id: 'clay', name: '奶油黏土', subtitle: '蓬松软雕塑微立体 · 云朵触感', category: 'playful', isDark: false, font: 'sans', recipe: 'clay_puff', badge: '软萌黏土', canvas: '#f3effc', surface: '#fbfaff', ink: '#261c3d', strong: '#c8bbed', accent: '#7c3aed' },
  { id: 'candy', name: '甜心贴纸', subtitle: '虚线糖果贴纸边 · 马卡龙波点', category: 'playful', isDark: false, font: 'sans', recipe: 'candy_dash', badge: '糖果贴纸', canvas: '#fff1f6', surface: '#ffffff', ink: '#3b1525', strong: '#ec6fa1', accent: '#db2777' },
  { id: 'american_comic', name: '美漫英雄分镜', subtitle: '红蓝黄金网点纸 · 强对比画框', category: 'playful', isDark: false, font: 'sans', recipe: 'cartoon_pop', badge: '美漫网点', canvas: '#fff5e6', surface: '#ffffff', ink: '#111827', strong: '#111827', accent: '#e11d48' },
  { id: 'lego_bright', name: '乐高明黄积木', subtitle: '经典积木明黄底板 · 凸点立体槽', category: 'playful', isDark: false, font: 'sans', recipe: 'toy_stud', badge: '明黄积木', canvas: '#fef9c3', surface: '#fffef0', ink: '#1c1917', strong: '#ca8a04', accent: '#2563eb' },
  { id: 'gummy_bear', name: '小熊软糖果冻', subtitle: '半透明糖霜质感 · 甜橙薄荷撞色', category: 'playful', isDark: false, font: 'sans', recipe: 'clay_puff', badge: '果冻软糖', canvas: '#ecfdf5', surface: '#ffffff', ink: '#064e3b', strong: '#6ee7b7', accent: '#f97316' },
  { id: 'bubble_tea', name: '焦糖波霸奶茶', subtitle: '烤奶温润米棕 · 黑糖圆润卡片', category: 'playful', isDark: false, font: 'sans', recipe: 'clay_puff', badge: '焦糖奶茶', canvas: '#f7ede2', surface: '#fffaf5', ink: '#332014', strong: '#c9a687', accent: '#b45309' },
  { id: 'matcha_mochi', name: '抹茶大福黏土', subtitle: '浅翠抹茶软糯触感 · 红豆点缀', category: 'playful', isDark: false, font: 'sans', recipe: 'clay_puff', badge: '抹茶大福', canvas: '#eef6ee', surface: '#f9fcf9', ink: '#1a3320', strong: '#9bc4a4', accent: '#15803d' },
  { id: 'strawberry_milk', name: '草莓牛奶贴纸', subtitle: '淡粉手账虚线裁切 · 甜美圆角', category: 'playful', isDark: false, font: 'sans', recipe: 'candy_dash', badge: '草莓牛奶', canvas: '#ffeef2', surface: '#fff9fb', ink: '#4a1525', strong: '#f472b6', accent: '#e11d48' },
  { id: 'doodle_crayon', name: '儿童蜡笔涂鸦', subtitle: '暖白画纸斜线影 · 稚趣粗墨边', category: 'playful', isDark: false, font: 'sans', recipe: 'diagonal_hatch', badge: '蜡笔涂鸦', canvas: '#fefce8', surface: '#ffffff', ink: '#1e1b4b', strong: '#4338ca', accent: '#ea580c' },
  { id: 'kawaii_cloud', name: '粉蓝棉花糖云', subtitle: '天空浅蓝配蜜桃粉 · 软萌漂浮感', category: 'playful', isDark: false, font: 'sans', recipe: 'candy_dash', badge: '棉花糖云', canvas: '#edf7ff', surface: '#ffffff', ink: '#16304b', strong: '#7dd3fc', accent: '#ec4899' },
  { id: 'soda_pop', name: '气泡橘子汽水', subtitle: '冰爽气泡波点 · 活力鲜橙蓝撞色', category: 'playful', isDark: false, font: 'sans', recipe: 'toy_stud', badge: '橘子汽水', canvas: '#fff4e8', surface: '#ffffff', ink: '#2b180a', strong: '#fb923c', accent: '#ea580c' },
  { id: 'plush_cloud', name: '绒绒云朵玩偶', subtitle: '深夜薰衣草毛绒 · 柔光立体暗色', category: 'playful', isDark: true, font: 'sans', recipe: 'clay_puff', badge: '夜间云朵', canvas: '#1c182c', surface: '#25203a', ink: '#f3efff', strong: '#7c6aa8', accent: '#c084fc' },

  // ==================== 3. 科幻未来 scifi (15 款: 5 原有 + 10 新增) ====================
  { id: 'cyberpunk', name: '赛博朋克', subtitle: '45° 战术切角装甲 · 霓虹电光网格', category: 'scifi', isDark: true, font: 'sans', recipe: 'cyber_chamfer', badge: '霓虹切角', canvas: '#080911', surface: '#101322', ink: '#ecf6ff', strong: '#00d2eb', accent: '#00b8d4' },
  { id: 'synthwave', name: '落日合成波', subtitle: '80s 霓虹激光网格 · 紫霞电音光泽', category: 'scifi', isDark: true, font: 'sans', recipe: 'synth_laser', badge: '合成激光', canvas: '#140a24', surface: '#1d1033', ink: '#f8eaff', strong: '#d946ef', accent: '#f43f5e' },
  { id: 'mecha', name: '机甲战舱', subtitle: '工业切角准星面板 · 警戒琥珀HUD', category: 'scifi', isDark: true, font: 'mono', recipe: 'mecha_chamfer', badge: '战术装甲', canvas: '#111518', surface: '#181e22', ink: '#e6edf2', strong: '#d97706', accent: '#f59e0b' },
  { id: 'matrix', name: '黑客矩阵', subtitle: '荧光绿扫描线终端 · 代码雨沉浸', category: 'scifi', isDark: true, font: 'mono', recipe: 'crt_scan', badge: '矩阵终端', canvas: '#050b06', surface: '#0a140c', ink: '#bbf7d0', strong: '#22c55e', accent: '#16a34a' },
  { id: 'hologram', name: '全息玻璃', subtitle: '流光极光渐变底 · 悬浮磨砂高光', category: 'scifi', isDark: false, font: 'sans', recipe: 'holo_glass', badge: '空间玻璃', canvas: '#ebf3fc', surface: '#f8fbff', ink: '#0f2138', strong: '#99c0eb', accent: '#0284c7' },
  { id: 'starship_bridge', name: '星舰舰桥', subtitle: '星际巡洋舰控制台 · 湛蓝光弧面板', category: 'scifi', isDark: true, font: 'sans', recipe: 'cyber_chamfer', badge: '星舰控制', canvas: '#07111e', surface: '#0e1d30', ink: '#e0f2fe', strong: '#38bdf8', accent: '#f59e0b' },
  { id: 'vaporwave_95', name: '千禧蒸汽波', subtitle: '粉青雕塑电波网格 · 复古未来梦境', category: 'scifi', isDark: false, font: 'sans', recipe: 'synth_laser', badge: '蒸汽波', canvas: '#f7ecff', surface: '#ffffff', ink: '#25103d', strong: '#a855f7', accent: '#ec4899' },
  { id: 'eva_unit01', name: '初号机紫绿', subtitle: '紫甲荧光绿警戒框 · 高能战术终端', category: 'scifi', isDark: true, font: 'mono', recipe: 'mecha_chamfer', badge: '初号机甲', canvas: '#160d24', surface: '#211436', ink: '#f3e8ff', strong: '#84cc16', accent: '#a855f7' },
  { id: 'quantum_void', name: '量子深空', subtitle: '暗物质深黑底色 · 靛蓝粒子微光', category: 'scifi', isDark: true, font: 'sans', recipe: 'holo_glass', badge: '量子深空', canvas: '#070812', surface: '#101224', ink: '#e2e8ff', strong: '#6366f1', accent: '#818cf8' },
  { id: 'solar_punk', name: '太阳朋克绿能', subtitle: '玻璃温室生态光感 · 暖阳翡翠配色', category: 'scifi', isDark: false, font: 'sans', recipe: 'holo_glass', badge: '太阳朋克', canvas: '#edf8f2', surface: '#f9fffb', ink: '#0f2e22', strong: '#34d399', accent: '#059669' },
  { id: 'laser_grid', name: '激光全息矩阵', subtitle: '赤红激光扫描网 · 暗黑高精度界面', category: 'scifi', isDark: true, font: 'mono', recipe: 'synth_laser', badge: '激光矩阵', canvas: '#12070c', surface: '#1d0c14', ink: '#ffe4e6', strong: '#f43f5e', accent: '#fb7185' },
  { id: 'orbit_station', name: '近地空间站', subtitle: '宇航舱洁白仪器板 · 工业橘红标尺', category: 'scifi', isDark: false, font: 'mono', recipe: 'mecha_chamfer', badge: '空间站舱', canvas: '#edf1f5', surface: '#f8fafc', ink: '#111827', strong: '#475569', accent: '#ea580c' },
  { id: 'neon_tokyo', name: '霓虹涩谷雨夜', subtitle: '雨夜蓝紫霓虹招牌 · 赛博切角玻璃', category: 'scifi', isDark: true, font: 'sans', recipe: 'cyber_chamfer', badge: '霓虹雨夜', canvas: '#0b0a1a', surface: '#14132e', ink: '#f1f5ff', strong: '#ec4899', accent: '#38bdf8' },
  { id: 'cryo_lab', name: '极寒低温舱', subtitle: '冰晶冷白悬浮窗 · 零下青蓝光晕', category: 'scifi', isDark: false, font: 'sans', recipe: 'holo_glass', badge: '低温实验室', canvas: '#e8f6fb', surface: '#f5fcff', ink: '#0b2533', strong: '#38bdf8', accent: '#0369a1' },
  { id: 'radar_sonar', name: '深海雷达声呐', subtitle: '潜艇深青磷光扫频 · 精密刻度终端', category: 'scifi', isDark: true, font: 'mono', recipe: 'crt_scan', badge: '声呐雷达', canvas: '#041417', surface: '#082126', ink: '#ccfbf1', strong: '#14b8a6', accent: '#2dd4bf' },

  // ==================== 4. 复古数码 retro (14 款: 4 原有 + 10 新增) ====================
  { id: 'win98', name: '复古系统', subtitle: '经典 Win98 凹凸浮雕 · 银灰窗体', category: 'retro', isDark: false, font: 'sans', recipe: 'win98_bevel', badge: '经典浮雕', canvas: '#d4d0c8', surface: '#ffffff', ink: '#111111', strong: '#404040', accent: '#000080' },
  { id: 'crt', name: '琥珀显像管', subtitle: '80 年代暖橙荧光屏 · 横向扫描纹', category: 'retro', isDark: true, font: 'mono', recipe: 'crt_scan', badge: 'CRT 荧光', canvas: '#130f08', surface: '#1b150b', ink: '#ffd88a', strong: '#d97706', accent: '#f59e0b' },
  { id: 'brutalist', name: '新粗野波普', subtitle: '包豪斯锋利几何块 · 纯黑高反差硬影', category: 'retro', isDark: false, font: 'sans', recipe: 'brutal_block', badge: '粗野主义', canvas: '#f2efe9', surface: '#ffffff', ink: '#111111', strong: '#111111', accent: '#ea580c' },
  { id: 'typewriter', name: '老式打字机', subtitle: '机械铅字等宽横格 · 双线印章边框', category: 'retro', isDark: false, font: 'mono', recipe: 'typewriter_rule', badge: '机械铅字', canvas: '#f2ede1', surface: '#faf6ec', ink: '#1c1917', strong: '#57534e', accent: '#991b1b' },
  { id: 'macos_platinum', name: '经典白金 MacOS', subtitle: 'Mac OS 8 银白浮雕条纹 · 复古蓝紫', category: 'retro', isDark: false, font: 'sans', recipe: 'win98_bevel', badge: '白金 OS8', canvas: '#dddddd', surface: '#f5f5f5', ink: '#141414', strong: '#666666', accent: '#4f46e5' },
  { id: 'win95_teal', name: 'Win95 经典青绿', subtitle: '经典桌面青绿底色 · 立体灰窗框', category: 'retro', isDark: false, font: 'sans', recipe: 'win98_bevel', badge: 'Win95 青绿', canvas: '#c8dede', surface: '#f2f7f7', ink: '#0d1f1f', strong: '#006666', accent: '#008080' },
  { id: 'nextstep_mono', name: 'NeXTSTEP 灰阶', subtitle: '乔布斯极简深浅灰 · 锐利立体按钮', category: 'retro', isDark: false, font: 'sans', recipe: 'win98_bevel', badge: 'NeXT 灰阶', canvas: '#c4c4c4', surface: '#e6e6e6', ink: '#111111', strong: '#333333', accent: '#27272a' },
  { id: 'amiga_wb', name: 'Amiga 工作台', subtitle: '经典蓝橙黑白工作台 · 复古图形机', category: 'retro', isDark: true, font: 'mono', recipe: 'pixel_dot', badge: 'Amiga WB', canvas: '#004884', surface: '#003868', ink: '#ffffff', strong: '#ff8800', accent: '#ff8800', archetypeOverride: 'win98' },
  { id: 'cassette_tape', name: '磁带随身听', subtitle: '黑金磁带壳纹理 · 橙白模拟刻度', category: 'retro', isDark: true, font: 'mono', recipe: 'crt_scan', badge: '复古磁带', canvas: '#171513', surface: '#221e1b', ink: '#f5efe6', strong: '#ea580c', accent: '#f97316' },
  { id: 'vhs_glitch', name: '录像带噪点', subtitle: '模拟磁头蓝紫扫描 · 怀旧录影机', category: 'retro', isDark: true, font: 'mono', recipe: 'crt_scan', badge: 'VHS 录影', canvas: '#0f1024', surface: '#181a38', ink: '#e0e7ff', strong: '#f43f5e', accent: '#38bdf8', archetypeOverride: 'synthwave' },
  { id: 'floppy_disk', name: '3.5 寸软盘', subtitle: '经典钴蓝塑料软盘 · 金属滑片银灰', category: 'retro', isDark: false, font: 'mono', recipe: 'brutal_block', badge: '软盘时代', canvas: '#e6edf8', surface: '#f8fbff', ink: '#10203a', strong: '#1d4ed8', accent: '#2563eb' },
  { id: 'polaroid_70s', name: '70s 宝丽来相纸', subtitle: '暖白相纸宽边框 · 彩虹胶片色调', category: 'retro', isDark: false, font: 'sans', recipe: 'typewriter_rule', badge: '宝丽来 70s', canvas: '#f5f0e6', surface: '#fffdf8', ink: '#241e18', strong: '#9a6b4c', accent: '#d97706' },
  { id: 'teletext_tv', name: '图文电视广播', subtitle: '80s 电视黑底明黄青字 · 像素广播', category: 'retro', isDark: true, font: 'mono', recipe: 'pixel_dot', badge: '图文电视', canvas: '#0a0a0a', surface: '#141414', ink: '#fef08a', strong: '#22d3ee', accent: '#facc15', archetypeOverride: 'terminal' },
  { id: 'mini_disc', name: '千禧 MD 金属', subtitle: 'Y2K 拉丝银蓝透明壳 · 金属冷光', category: 'retro', isDark: false, font: 'sans', recipe: 'holo_glass', badge: 'Y2K 金属', canvas: '#e7edf4', surface: '#f5f8fc', ink: '#142030', strong: '#64748b', accent: '#2563eb' },

  // ==================== 5. 纸本手账 paperart (14 款: 4 原有 + 10 新增) ====================
  { id: 'notebook', name: '手账方格本', subtitle: '5mm 精细方格底纹 · 胶带缝线虚线框', category: 'paperart', isDark: false, font: 'sans', recipe: 'journal_grid', badge: '方格手账', canvas: '#fbf9f2', surface: '#ffffff', ink: '#22201c', strong: '#8c8370', accent: '#0f766e' },
  { id: 'blueprint', name: '工程蓝图', subtitle: '建筑晒图坐标双网格 · 制图白线边框', category: 'paperart', isDark: true, font: 'mono', recipe: 'blueprint_grid', badge: '制图晒蓝', canvas: '#0c355c', surface: '#104170', ink: '#f0f7ff', strong: '#93c5fd', accent: '#38bdf8' },
  { id: 'manga', name: '黑白漫格', subtitle: '日式网点纸纯墨分镜 · 锋利画格硬边', category: 'paperart', isDark: false, font: 'sans', recipe: 'brutal_block', badge: '漫画分镜', canvas: '#f4f4f2', surface: '#ffffff', ink: '#111111', strong: '#111111', accent: '#18181b' },
  { id: 'newspaper', name: '复古头版', subtitle: '老报刊双线刊头栏 · 经典铅印衬线', category: 'paperart', isDark: false, font: 'serif', recipe: 'typewriter_rule', badge: '报刊双线', canvas: '#eae5da', surface: '#f3efe6', ink: '#191816', strong: '#292724', accent: '#7f1d1d' },
  { id: 'kraft_notebook', name: '牛皮纸手账', subtitle: '温润原浆牛皮纸 · 棕褐缝线贴纸', category: 'paperart', isDark: false, font: 'sans', recipe: 'journal_grid', badge: '原浆牛皮', canvas: '#e7d7be', surface: '#f2e6d2', ink: '#2b1e12', strong: '#785636', accent: '#9a3412' },
  { id: 'dot_journal', name: '点阵子弹笔记', subtitle: '极简点阵页边距 · 莫兰迪绿标', category: 'paperart', isDark: false, font: 'sans', recipe: 'dot_grid', badge: '子弹笔记', canvas: '#faf9f5', surface: '#ffffff', ink: '#1f2924', strong: '#6b7f73', accent: '#047857' },
  { id: 'watercolor_wash', name: '水彩晕染画纸', subtitle: '300g 棉浆水彩纸 · 淡蓝紫湿画光晕', category: 'paperart', isDark: false, font: 'serif', recipe: 'soft_nature', badge: '水彩画纸', canvas: '#f5f3fa', surface: '#fcfbfe', ink: '#231f33', strong: '#9a8ec4', accent: '#6d28d9', archetypeOverride: 'notebook' },
  { id: 'linen_sketch', name: '亚麻布素描本', subtitle: '细密亚麻布交叉纹 · 炭笔暖灰调', category: 'paperart', isDark: false, font: 'serif', recipe: 'linen_weave', badge: '亚麻素描', canvas: '#f0ece3', surface: '#f8f5ee', ink: '#24211c', strong: '#7c7365', accent: '#44403c' },
  { id: 'vintage_letter', name: '泛黄航空信笺', subtitle: '旧时光横线信纸 · 航空红蓝邮戳', category: 'paperart', isDark: false, font: 'serif', recipe: 'typewriter_rule', badge: '航空信笺', canvas: '#f7f1e1', surface: '#fdf9ee', ink: '#262018', strong: '#8c6d46', accent: '#b91c1c' },
  { id: 'architect_vellum', name: '硫酸纸描图', subtitle: '半透明建筑描图纸 · 精密灰色制图格', category: 'paperart', isDark: false, font: 'mono', recipe: 'blueprint_grid', badge: '描图硫酸纸', canvas: '#eef2f5', surface: '#f8fafc', ink: '#16202a', strong: '#64748b', accent: '#0369a1', archetypeOverride: 'notebook' },
  { id: 'chalkboard_green', name: '教室墨绿黑板', subtitle: '磨砂黑板粉笔虚线 · 柔和粉笔白字', category: 'paperart', isDark: true, font: 'sans', recipe: 'chalk_board', badge: '粉笔黑板', canvas: '#162d24', surface: '#1c382d', ink: '#f2f7f3', strong: '#94b8a5', accent: '#facc15' },
  { id: 'risograph_red', name: '孔版油印红蓝', subtitle: 'Riso 专色套印网点 · 朱红钴蓝撞色', category: 'paperart', isDark: false, font: 'sans', recipe: 'diagonal_hatch', badge: 'Riso 油印', canvas: '#f9f5eb', surface: '#fffdf7', ink: '#172554', strong: '#1d4ed8', accent: '#e11d48' },
  { id: 'wax_seal_parchment', name: '火漆羊皮卷', subtitle: '中世纪手抄羊皮纸 · 勃艮第火漆印', category: 'paperart', isDark: false, font: 'serif', recipe: 'linen_weave', badge: '火漆羊皮', canvas: '#eee3cb', surface: '#f6eedb', ink: '#291c12', strong: '#8a5a3b', accent: '#881337', archetypeOverride: 'editorial' },
  { id: 'darkroom_silver', name: '暗房银盐相纸', subtitle: '胶片暗房安全红光 · 银盐高对比暗色', category: 'paperart', isDark: true, font: 'mono', recipe: 'dot_grid', badge: '暗房银盐', canvas: '#130b0c', surface: '#1d1112', ink: '#f5e6e8', strong: '#be123c', accent: '#fb7185', archetypeOverride: 'editorial' },

  // ==================== 6. 东方风雅 oriental (11 款: 1 原有 + 10 新增) ====================
  { id: 'scroll', name: '古籍线装', subtitle: '朱砂乌丝栏竖纹笺 · 传统双框书卷', category: 'oriental', isDark: false, font: 'serif', recipe: 'oriental_scroll', badge: '线装乌丝', canvas: '#f2eadb', surface: '#f9f3e6', ink: '#241a14', strong: '#9e4737', accent: '#a82c1c' },
  { id: 'blue_porcelain', name: '景德镇青花瓷', subtitle: '釉白素胎钴蓝纹 · 经典双线瓷框', category: 'oriental', isDark: false, font: 'serif', recipe: 'porcelain_frame', badge: '青花釉白', canvas: '#f2f6fb', surface: '#ffffff', ink: '#102446', strong: '#2b5797', accent: '#1d4ed8' },
  { id: 'celadon_jade', name: '龙泉青瓷釉', subtitle: '天青梅子青温润釉 · 素雅书卷框', category: 'oriental', isDark: false, font: 'serif', recipe: 'porcelain_frame', badge: '龙泉青瓷', canvas: '#ebf2ee', surface: '#f6faf7', ink: '#182b24', strong: '#5d8a7a', accent: '#0f766e' },
  { id: 'cinnabar_lacquer', name: '故宫朱漆描金', subtitle: '深红雕漆暗夜宫墙 · 鎏金双线纹饰', category: 'oriental', isDark: true, font: 'serif', recipe: 'deco_double', badge: '朱漆描金', canvas: '#240b0b', surface: '#301010', ink: '#faecd6', strong: '#d4a353', accent: '#eab308' },
  { id: 'bamboo_ink', name: '潇湘竹韵水墨', subtitle: '淡墨宣纸竖格竹影 · 清雅墨绿点缀', category: 'oriental', isDark: false, font: 'serif', recipe: 'oriental_scroll', badge: '竹韵水墨', canvas: '#f1f3ee', surface: '#f8faf6', ink: '#1a241e', strong: '#4d6b57', accent: '#166534' },
  { id: 'kyoto_matcha', name: '京都宇治茶室', subtitle: '榻榻米暖草绿格 · 静谧禅意书桌', category: 'oriental', isDark: false, font: 'serif', recipe: 'linen_weave', badge: '宇治茶室', canvas: '#eef1e4', surface: '#f7f9f0', ink: '#23291b', strong: '#6b7a4f', accent: '#4d7c0f', archetypeOverride: 'editorial' },
  { id: 'ukiyo_wave', name: '浮世绘靛蓝浪', subtitle: '葛饰北斋普鲁士蓝 · 暖米和纸浪纹', category: 'oriental', isDark: false, font: 'serif', recipe: 'porcelain_frame', badge: '浮世靛蓝', canvas: '#f2ede0', surface: '#faf6ec', ink: '#12263a', strong: '#1e4e79', accent: '#0369a1' },
  { id: 'sakura_washi', name: '樱花和纸手抄', subtitle: '微粉手抄和纸肌理 · 绯红落樱印记', category: 'oriental', isDark: false, font: 'serif', recipe: 'oriental_scroll', badge: '樱花和纸', canvas: '#faf1f2', surface: '#fff9fa', ink: '#301b20', strong: '#c97a8b', accent: '#be123c' },
  { id: 'dunhuang_ochre', name: '敦煌飞天石绿', subtitle: '大漠赭黄壁画质感 · 矿彩石绿朱砂', category: 'oriental', isDark: false, font: 'serif', recipe: 'linen_weave', badge: '敦煌矿彩', canvas: '#f2e7d2', surface: '#faf3e4', ink: '#2c1d11', strong: '#9c5a2d', accent: '#0f766e', archetypeOverride: 'editorial' },
  { id: 'tea_ceremony', name: '宋代点茶建盏', subtitle: '黑釉兔毫暗茶盏 · 温润茶沫金棕', category: 'oriental', isDark: true, font: 'serif', recipe: 'porcelain_frame', badge: '宋韵建盏', canvas: '#171311', surface: '#221c18', ink: '#f2e8dc', strong: '#a67c52', accent: '#d97706' },
  { id: 'huizhou_ink', name: '徽派粉墙黛瓦', subtitle: '水墨白墙青黑马头墙 · 留白极简韵', category: 'oriental', isDark: false, font: 'serif', recipe: 'oriental_scroll', badge: '粉墙黛瓦', canvas: '#f3f4f2', surface: '#ffffff', ink: '#181c20', strong: '#475569', accent: '#334155' },

  // ==================== 7. 自然秘境 nature (10 款: 全新增) ====================
  { id: 'nordic_pine', name: '北欧迷雾冷杉', subtitle: '晨雾松针冷灰绿 · 极简呼吸感玻璃', category: 'nature', isDark: false, font: 'sans', recipe: 'soft_nature', badge: '北欧冷杉', canvas: '#ebf2ef', surface: '#f7fbf9', ink: '#132a23', strong: '#6c9487', accent: '#0f766e' },
  { id: 'alpine_snow', name: '阿尔卑斯雪原', subtitle: '冰川晴雪晶莹蓝白 · 清冽透亮视感', category: 'nature', isDark: false, font: 'sans', recipe: 'holo_glass', badge: '冰川晴雪', canvas: '#eff6fc', surface: '#ffffff', ink: '#0f253a', strong: '#93c5fd', accent: '#0284c7' },
  { id: 'desert_dusk', name: '撒哈拉落日沙', subtitle: '绯红沙丘暖金余晖 · 细腻沙粒肌理', category: 'nature', isDark: false, font: 'serif', recipe: 'linen_weave', badge: '落日沙丘', canvas: '#f7ece0', surface: '#fff8f0', ink: '#331c10', strong: '#c48157', accent: '#c2410c', archetypeOverride: 'minimal' },
  { id: 'coral_reef', name: '珊瑚浅海礁石', subtitle: '热带碧蓝泻湖底 · 珊瑚暖橘清透感', category: 'nature', isDark: false, font: 'sans', recipe: 'soft_nature', badge: '珊瑚浅海', canvas: '#eaf7f8', surface: '#f7fdfe', ink: '#0f2d33', strong: '#5bb8c2', accent: '#ea580c' },
  { id: 'volcanic_basalt', name: '冰岛玄武岩夜', subtitle: '深黑火山岩肌理 · 熔岩余烬橘红光', category: 'nature', isDark: true, font: 'sans', recipe: 'soft_nature', badge: '玄武岩夜', canvas: '#121316', surface: '#1b1d22', ink: '#eceff4', strong: '#525866', accent: '#f97316' },
  { id: 'autumn_maple', name: '京都深秋红枫', subtitle: '暖杏秋光枫叶红 · 温柔书卷衬线', category: 'nature', isDark: false, font: 'serif', recipe: 'soft_nature', badge: '深秋红枫', canvas: '#faf0e8', surface: '#fff9f5', ink: '#331610', strong: '#d98a6c', accent: '#c2410c', archetypeOverride: 'editorial' },
  { id: 'rainforest_moss', name: '热带雨林苔藓', subtitle: '深邃幽绿林荫暗色 · 莹润苔藓嫩绿', category: 'nature', isDark: true, font: 'sans', recipe: 'soft_nature', badge: '雨林苔藓', canvas: '#0c1a13', surface: '#13261d', ink: '#e5f5ec', strong: '#2e6b4e', accent: '#10b981' },
  { id: 'lavender_field', name: '普罗旺斯薰衣草', subtitle: '梦幻浅紫花田微风 · 柔光舒缓护眼', category: 'nature', isDark: false, font: 'sans', recipe: 'soft_nature', badge: '薰衣草田', canvas: '#f3effa', surface: '#fbf9ff', ink: '#261a3b', strong: '#a78bfa', accent: '#7c3aed' },
  { id: 'aurora_borealis', name: '极地北极光幕', subtitle: '极夜深蓝星空底 · 翠绿紫罗兰极光', category: 'nature', isDark: true, font: 'sans', recipe: 'holo_glass', badge: '极地极光', canvas: '#09111f', surface: '#101d33', ink: '#e6f4ff', strong: '#2dd4bf', accent: '#34d399' },
  { id: 'moonlit_lake', name: '月光静谧湖面', subtitle: '静夜银蓝湖面倒影 · 低刺激沉浸暗色', category: 'nature', isDark: true, font: 'serif', recipe: 'soft_nature', badge: '月光静湖', canvas: '#0e1726', surface: '#152238', ink: '#e5eefc', strong: '#4b6891', accent: '#60a5fa' },

  // ==================== 8. 先锋艺术 avant (10 款: 全新增) ====================
  { id: 'bauhaus_primary', name: '包豪斯构成派', subtitle: '红黄蓝三原色几何 · 理性现代主义框', category: 'avant', isDark: false, font: 'sans', recipe: 'brutal_block', badge: '包豪斯', canvas: '#f4f1ea', surface: '#ffffff', ink: '#111111', strong: '#111111', accent: '#dc2626' },
  { id: 'swiss_grid', name: '瑞士国际网格', subtitle: '精确垂直网格栏线 · 瑞士红理性排版', category: 'avant', isDark: false, font: 'sans', recipe: 'swiss_rule', badge: '瑞士网格', canvas: '#f6f6f4', surface: '#ffffff', ink: '#121212', strong: '#18181b', accent: '#dc2626' },
  { id: 'memphis_80s', name: '孟菲斯几何浪', subtitle: '80s 活力粉黄青几何 · 俏皮波点描边', category: 'avant', isDark: false, font: 'sans', recipe: 'cartoon_pop', badge: '孟菲斯 80s', canvas: '#fef7ff', surface: '#ffffff', ink: '#181024', strong: '#181024', accent: '#ec4899' },
  { id: 'de_stijl', name: '风格派蒙德里安', subtitle: '纯黑直线分割网格 · 原色块视觉张力', category: 'avant', isDark: false, font: 'sans', recipe: 'brutal_block', badge: '蒙德里安', canvas: '#f8f8f6', surface: '#ffffff', ink: '#0a0a0a', strong: '#0a0a0a', accent: '#2563eb' },
  { id: 'art_deco_gold', name: '装饰艺术鎏金', subtitle: '盖茨比黑金对称双框 · 复古奢华几何', category: 'avant', isDark: true, font: 'serif', recipe: 'deco_double', badge: 'Art Deco', canvas: '#12110e', surface: '#1b1914', ink: '#f7edd5', strong: '#d4af37', accent: '#eab308' },
  { id: 'brutal_concrete', name: '清水混凝土', subtitle: '安藤忠雄建筑冷灰 · 粗犷直角体块', category: 'avant', isDark: false, font: 'sans', recipe: 'swiss_rule', badge: '清水建筑', canvas: '#e5e7e6', surface: '#f2f3f2', ink: '#171918', strong: '#3f4543', accent: '#0f172a' },
  { id: 'kinetic_mono', name: '欧普极简黑白', subtitle: 'Op-Art 纯粹黑白斜纹 · 极高反差秩序', category: 'avant', isDark: false, font: 'mono', recipe: 'diagonal_hatch', badge: '欧普黑白', canvas: '#f5f5f5', surface: '#ffffff', ink: '#09090b', strong: '#09090b', accent: '#18181b' },
  { id: 'pop_warhol', name: '波普丝网撞色', subtitle: '安迪沃霍尔鲜黄品红 · 丝网印刷硬影', category: 'avant', isDark: false, font: 'sans', recipe: 'cartoon_pop', badge: '波普丝网', canvas: '#fef08a', surface: '#fffbeb', ink: '#111111', strong: '#111111', accent: '#db2777' },
  { id: 'cyber_swiss', name: '未来瑞士排版', subtitle: '暗夜冷峻瑞士网格 · 荧光酸绿锐利线', category: 'avant', isDark: true, font: 'mono', recipe: 'swiss_rule', badge: '未来瑞士', canvas: '#0d0e11', surface: '#15171c', ink: '#f1f5f9', strong: '#a3e635', accent: '#84cc16', archetypeOverride: 'cyber' },
  { id: 'velvet_opera', name: '丝绒歌剧院红', subtitle: '巴洛克深酒红幕布 · 典雅香槟金衬线', category: 'avant', isDark: true, font: 'serif', recipe: 'deco_double', badge: '丝绒剧院', canvas: '#1e0b11', surface: '#2b1019', ink: '#fceef2', strong: '#d4a373', accent: '#e11d48' },
];

export const EXTENDED_THEMES: ThemeConfig[] = CREATIVE_STYLE_SPECS.map(synthesizeTheme);

export const MINIMALIST_THEMES: ThemeConfig[] = [
  ...CORE_THEMES,
  ...EXTENDED_THEMES,
];

export const EXTENDED_THEME_FILTERS: ReadonlyArray<{
  id: 'all' | Exclude<ThemeCategory, 'core'>;
  label: string;
}> = [
  { id: 'all', label: '全部' },
  { id: 'pixel', label: '像素电玩' },
  { id: 'playful', label: '玩具次元' },
  { id: 'scifi', label: '科幻未来' },
  { id: 'retro', label: '复古数码' },
  { id: 'paperart', label: '纸本手账' },
  { id: 'oriental', label: '东方风雅' },
  { id: 'nature', label: '自然秘境' },
  { id: 'avant', label: '先锋艺术' },
];

const RADIUS_SCALE_MAP: Record<ThemeStyleSpec['radiusScale'], Record<string, string>> = {
  none: {
    '--radius-xs': '0',
    '--radius-sm': '0',
    '--radius-md': '0',
    '--radius-lg': '0',
    '--radius-xl': '0',
    '--radius-2xl': '0',
    '--style-prose-radius': '0',
  },
  crisp: {
    '--radius-xs': '2px',
    '--radius-sm': '3px',
    '--radius-md': '4px',
    '--radius-lg': '5px',
    '--radius-xl': '6px',
    '--radius-2xl': '8px',
    '--style-prose-radius': '4px',
  },
  standard: {
    '--radius-xs': '2px',
    '--radius-sm': '4px',
    '--radius-md': '6px',
    '--radius-lg': '8px',
    '--radius-xl': '12px',
    '--radius-2xl': '16px',
    '--style-prose-radius': '10px',
  },
  bubbly: {
    '--radius-xs': '6px',
    '--radius-sm': '8px',
    '--radius-md': '12px',
    '--radius-lg': '14px',
    '--radius-xl': '18px',
    '--radius-2xl': '22px',
    '--style-prose-radius': '16px',
  },
  pill: {
    '--radius-xs': '8px',
    '--radius-sm': '10px',
    '--radius-md': '14px',
    '--radius-lg': '18px',
    '--radius-xl': '22px',
    '--radius-2xl': '26px',
    '--style-prose-radius': '20px',
  },
};

const CHAMFER_CLIP =
  'polygon(0 0,calc(100% - 8px) 0,100% 8px,100% 100%,8px 100%,0 calc(100% - 8px))';

export function getThemeCssVariables(t: ThemeConfig): Record<string, string> {
  const { palette: p, isDark, style: s } = t;
  const accentSoft = hexToRgba(p.accent, isDark ? 0.16 : 0.11);
  const selectionBg = hexToRgba(p.accent, isDark ? 0.25 : 0.16);
  return {
    '--bg-canvas': p.canvas,
    '--bg-surface': p.surface,
    '--bg-subtle': p.subtle,
    '--bg-hover': p.hover,
    '--text-primary': p.ink,
    '--text-secondary': p.inkSecondary,
    '--text-muted': p.inkMuted,
    '--border-hairline': p.hairline,
    '--border-strong': p.strong,
    '--accent': p.accent,
    '--accent-soft': accentSoft,
    '--accent-fg': p.accentFg,
    '--code-bg': p.codeBg,
    '--code-border': p.codeBorder,
    '--selection-bg': selectionBg,
    '--token-keyword': p.kw,
    '--token-property': p.prop,
    '--token-string': p.str,
    '--token-comment': p.inkMuted,
    '--token-number': p.num,
    ...RADIUS_SCALE_MAP[s.radiusScale],
    '--style-border-w': s.borderWidth || '1px',
    '--style-border-style': s.borderStyle || 'solid',
    '--style-ctrl-shadow': s.controlShadow || 'none',
    '--style-card-shadow': s.cardShadow || 'none',
    '--style-pattern': s.canvasPattern || 'none',
    '--style-pattern-size': s.canvasPatternSize || 'auto',
    '--style-clip': s.chamfer ? CHAMFER_CLIP : 'none',
  };
}

const BASE_STYLE_DEFAULTS: Readonly<Record<string, string>> = {
  '--style-border-w': '1px',
  '--style-border-style': 'solid',
  '--style-ctrl-shadow': 'none',
  '--style-card-shadow': 'none',
  '--style-pattern': 'none',
  '--style-pattern-size': 'auto',
  '--style-clip': 'none',
};

export function buildAllThemesStylesheet(
  themes: readonly ThemeConfig[] = MINIMALIST_THEMES
): string {
  const rules = themes.map((t) => {
    const vars = getThemeCssVariables(t);
    const body = Object.entries(vars)
      .filter(([k, v]) => BASE_STYLE_DEFAULTS[k] !== v)
      .map(([k, v]) => `${k}:${v}`)
      .join(';');
    return `[data-theme="${t.id}"]{${body};}`;
  });
  const baseReset =
    '[data-theme]{--style-border-w:1px;--style-border-style:solid;--style-ctrl-shadow:none;--style-card-shadow:none;--style-pattern:none;--style-pattern-size:auto;--style-clip:none;}';
  return `@media screen{${baseReset}${rules.join('')}}`;
}

const THEME_MAP = new Map<ThemeId, ThemeConfig>(
  MINIMALIST_THEMES.map((t) => [t.id, t])
);

export function getThemeById(id?: ThemeId | string | null): ThemeConfig {
  if (id && THEME_MAP.has(id as ThemeId)) {
    return THEME_MAP.get(id as ThemeId)!;
  }
  return MINIMALIST_THEMES[0];
}

let activeThemeIdState: ThemeId = (() => {
  if (typeof window !== 'undefined') {
    try {
      const saved =
        window.localStorage.getItem('marklite_theme_v2') ||
        window.localStorage.getItem('marklite:theme');
      if (saved && THEME_MAP.has(saved as ThemeId)) {
        return saved as ThemeId;
      }
    } catch {
      // ignore storage errors in sandboxed iframes
    }
  }
  return 'pure';
})();

const activeThemeListeners = new Set<() => void>();

export function getActiveThemeId(): ThemeId {
  return activeThemeIdState;
}

export function setActiveThemeId(nextId: ThemeId): void {
  const resolved = getThemeById(nextId).id;
  if (activeThemeIdState === resolved) return;
  activeThemeIdState = resolved;
  activeThemeListeners.forEach((fn) => fn());
}

export function subscribeActiveTheme(listener: () => void): () => void {
  activeThemeListeners.add(listener);
  return () => {
    activeThemeListeners.delete(listener);
  };
}

const THEME_STYLE_EL_ID = 'marklite-theme-sheet';
let adoptedThemeSheet: CSSStyleSheet | null = null;
let adoptedThemeCssCache = '';

export function ensureThemeStylesheet(): void {
  if (typeof document === 'undefined') return;
  const css = buildAllThemesStylesheet();

  // Constructable Stylesheet (immune to inline <style> CSP restrictions in modern Chromium / WebView2)
  try {
    if (
      typeof CSSStyleSheet !== 'undefined' &&
      'adoptedStyleSheets' in document &&
      typeof CSSStyleSheet.prototype.replaceSync === 'function'
    ) {
      if (!adoptedThemeSheet) {
        adoptedThemeSheet = new CSSStyleSheet();
        adoptedThemeSheet.replaceSync(css);
        adoptedThemeCssCache = css;
        document.adoptedStyleSheets = [
          ...document.adoptedStyleSheets,
          adoptedThemeSheet,
        ];
      } else if (adoptedThemeCssCache !== css) {
        adoptedThemeSheet.replaceSync(css);
        adoptedThemeCssCache = css;
      }
      return;
    }
  } catch {
    // Fall back to classic <style> tag below
  }

  let el = document.getElementById(THEME_STYLE_EL_ID) as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement('style');
    el.id = THEME_STYLE_EL_ID;
    el.textContent = css;
    document.head.appendChild(el);
  } else if (el.textContent !== css) {
    el.textContent = css;
  }
}

/**
 * Apply the active theme cleanly onto <html> via both data-* attributes and direct
 * CSSOM custom properties (`style.setProperty`), guaranteeing theme switching works
 * even under strict desktop WebView2 CSP policies.
 */
export function applyThemeToDocument(themeMeta: ThemeConfig): void {
  if (typeof document === 'undefined') return;
  ensureThemeStylesheet();
  const root = document.documentElement;
  root.style.removeProperty('background-color');
  root.setAttribute('data-theme', themeMeta.id);
  root.setAttribute('data-archetype', themeMeta.style.archetype);
  root.setAttribute('data-corners', themeMeta.style.radiusScale);

  const vars = getThemeCssVariables(themeMeta);
  for (const [key, value] of Object.entries(vars)) {
    root.style.setProperty(key, value);
  }

  if (themeMeta.isDark) {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
}

export const INITIAL_DOCUMENTS: MarkdownDocument[] = [
  {
    id: 'doc-welcome',
    title: '极简写作',
    updatedAt: 1765958400000,
    content: `# 极简写作

留下一张干净的纸，把注意力完全交还给文字。

## 三种模式

- **直接预览**：纯粹阅读排版，点击任意段落即可原地修改
- **源代码**：干净的等宽源码画布，支持列表自动续行
- **双屏**：左侧写 Markdown，右侧实时同步预览

## 待办示例

- [x] 零冗余工具栏，只保留最核心的写作体验
- [x] 四款极简基准与 100 款创意视觉风格（像素 · 赛博 · 东方 · 先锋）
- [ ] 封装为 2MB 以内的原生桌面客户端

> 少即是多。当界面退隐，思考才会浮现。
`,
  },
  {
    id: 'doc-tauri-arch',
    title: '2MB 轻量客户端方案',
    updatedAt: 1765954800000,
    content: `# 2MB 轻量客户端打包方案

依托系统原生 WebView 与零重型依赖的自研解析器，最终安装包体积可稳定控制在 **1.3 MB ~ 1.8 MB**。

| 模块 | 选型 | 体积预估 |
| :--- | :--- | :---: |
| 原生宿主 | Tauri v2 (Rust) | ~1.1 MB |
| 视图与风格 | 极简前端壳 + 结构化风格引擎 | ~48 KB |
| 解析引擎 | 自研 \`markdown.ts\` | ~4.2 KB |

\`\`\`toml
[profile.release]
opt-level = "z"
lto = true
codegen-units = 1
strip = true
\`\`\`
`,
  },
];

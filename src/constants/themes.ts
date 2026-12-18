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
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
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
  const cWhite = (1.05) / (lumBg + 0.05);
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
  | 'oriental_scroll';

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
        controlShadow: `2px 2px 0px ${strong}`,
        cardShadow: `4px 4px 0px ${strong}`,
        canvasPattern: `radial-gradient(${hexToRgba(strong, isDark ? 0.24 : 0.16)} 1px, transparent 1px)`,
        canvasPatternSize: '12px 12px',
      };
    case 'pixel_lcd':
      return {
        archetype: 'pixel',
        styleBadge: badge,
        radiusScale: 'none',
        borderWidth: '2px',
        borderStyle: 'solid',
        controlShadow: `2px 2px 0px ${strong}`,
        cardShadow: `4px 4px 0px ${strong}`,
        canvasPattern: `linear-gradient(${hexToRgba(strong, 0.09)} 1px, transparent 1px), linear-gradient(90deg, ${hexToRgba(strong, 0.09)} 1px, transparent 1px)`,
        canvasPatternSize: '6px 6px',
      };
    case 'cartoon_pop':
      return {
        archetype: 'cartoon',
        styleBadge: badge,
        radiusScale: 'bubbly',
        borderWidth: '2px',
        borderStyle: 'solid',
        controlShadow: `2px 2px 0px ${strong}`,
        cardShadow: `4px 4px 0px ${strong}`,
        canvasPattern: `radial-gradient(${hexToRgba(strong, 0.13)} 1.25px, transparent 1.25px)`,
        canvasPatternSize: '14px 14px',
      };
    case 'toy_stud':
      return {
        archetype: 'toy',
        styleBadge: badge,
        radiusScale: 'bubbly',
        borderWidth: '2px',
        borderStyle: 'solid',
        controlShadow: `0 3px 0 ${strong}, inset 0 1.5px 0 rgba(255,255,255,0.65)`,
        cardShadow: `0 5px 0 ${strong}, inset 0 2px 0 rgba(255,255,255,0.75)`,
        canvasPattern: `radial-gradient(circle, ${hexToRgba(strong, 0.15)} 2px, transparent 2.5px)`,
        canvasPatternSize: '18px 18px',
      };
    case 'clay_puff':
      return {
        archetype: 'clay',
        styleBadge: badge,
        radiusScale: 'pill',
        borderWidth: '1.5px',
        borderStyle: 'solid',
        controlShadow: `4px 4px 10px ${hexToRgba(accent, 0.15)}, -3px -3px 8px rgba(255,255,255,${isDark ? '0.07' : '0.88'}), inset 0 2px 3px rgba(255,255,255,${isDark ? '0.12' : '0.88'})`,
        cardShadow: `8px 8px 18px ${hexToRgba(accent, 0.16)}, -5px -5px 14px rgba(255,255,255,${isDark ? '0.06' : '0.92'}), inset 0 2px 4px rgba(255,255,255,${isDark ? '0.12' : '0.88'})`,
        canvasPattern: `radial-gradient(at 20% 20%, ${accentTint} 0px, transparent 55%)`,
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
        canvasPattern: `radial-gradient(${hexToRgba(accent, 0.15)} 1.75px, transparent 1.75px)`,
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
        controlShadow: `0 0 10px ${hexToRgba(strong, 0.34)}, inset 0 0 6px ${hexToRgba(strong, 0.15)}`,
        cardShadow: `0 0 18px ${hexToRgba(strong, 0.25)}, inset 0 0 10px ${hexToRgba(accent, 0.1)}`,
        canvasPattern: `linear-gradient(${hexToRgba(strong, 0.08)} 1px, transparent 1px), linear-gradient(90deg, ${hexToRgba(strong, 0.08)} 1px, transparent 1px)`,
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
        controlShadow: `2px 2px 0px ${hexToRgba(accent, 0.5)}`,
        cardShadow: `0 0 15px ${hexToRgba(accent, 0.18)}`,
        canvasPattern: `linear-gradient(${hexToRgba(accent, 0.07)} 1px, transparent 1px), linear-gradient(90deg, ${hexToRgba(accent, 0.07)} 1px, transparent 1px)`,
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
        canvasPattern: `linear-gradient(${hexToRgba(strong, 0.1)} 1px, transparent 1px), linear-gradient(90deg, ${hexToRgba(accent, 0.08)} 1px, transparent 1px)`,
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
        canvasPattern: `repeating-linear-gradient(0deg, ${hexToRgba(strong, 0.06)} 0px, ${hexToRgba(strong, 0.06)} 1px, transparent 1px, transparent 4px)`,
        canvasPatternSize: '100% 4px',
      };
    case 'holo_glass':
      return {
        archetype: 'glass',
        styleBadge: badge,
        radiusScale: 'bubbly',
        borderWidth: '1px',
        borderStyle: 'solid',
        controlShadow: `0 4px 12px ${hexToRgba(accent, 0.14)}, inset 0 1px 0 rgba(255,255,255,${isDark ? '0.2' : '0.92'})`,
        cardShadow: `0 10px 26px ${hexToRgba(accent, 0.16)}, inset 0 1px 0 rgba(255,255,255,${isDark ? '0.2' : '0.92'})`,
        canvasPattern: `radial-gradient(at 15% 15%, ${hexToRgba(accent, 0.2)} 0px, transparent 52%), radial-gradient(at 85% 82%, ${hexToRgba(strong, 0.18)} 0px, transparent 52%)`,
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
          'inset 1.5px 1.5px 0 #ffffff, inset -1.5px -1.5px 0 #404040, inset 2.5px 2.5px 0 #dfdfdf, inset -2.5px -2.5px 0 #808080',
        cardShadow:
          'inset 1.5px 1.5px 0 #ffffff, inset -1.5px -1.5px 0 #404040, 2px 2px 0 #000000',
      };
    case 'brutal_block':
      return {
        archetype: 'cartoon',
        styleBadge: badge,
        radiusScale: 'none',
        borderWidth: '2px',
        borderStyle: 'solid',
        controlShadow: `3px 3px 0px ${strong}`,
        cardShadow: `5px 5px 0px ${strong}`,
        canvasPattern: `radial-gradient(${hexToRgba(strong, 0.14)} 1px, transparent 1px)`,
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
        canvasPattern: `repeating-linear-gradient(0deg, transparent 0px, transparent 27px, ${hexToRgba(strong, 0.16)} 27px, ${hexToRgba(strong, 0.16)} 28px)`,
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
        canvasPattern: `linear-gradient(${hexToRgba(accent, 0.1)} 1px, transparent 1px), linear-gradient(90deg, ${hexToRgba(accent, 0.1)} 1px, transparent 1px)`,
        canvasPatternSize: '18px 18px',
      };
    case 'blueprint_grid':
      return {
        archetype: 'blueprint',
        styleBadge: badge,
        radiusScale: 'none',
        borderWidth: '1.5px',
        borderStyle: 'solid',
        controlShadow: '2px 2px 0 rgba(5,25,46,0.55)',
        cardShadow: '4px 4px 0 rgba(5,25,46,0.55)',
        canvasPattern: `linear-gradient(${hexToRgba(strong, 0.17)} 1px, transparent 1px), linear-gradient(90deg, ${hexToRgba(strong, 0.17)} 1px, transparent 1px)`,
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
        canvasPattern: `repeating-linear-gradient(90deg, transparent 0px, transparent 47px, ${hexToRgba(strong, 0.13)} 47px, ${hexToRgba(strong, 0.13)} 48px)`,
        canvasPatternSize: '48px 100%',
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
    spec.recipe === 'pixel_dot';

  const subtle = mixHex(canvas, ink, isDark ? 0.08 : 0.06);
  const hover = mixHex(canvas, ink, isDark ? 0.14 : 0.105);
  const inkSecondary = mixHex(ink, canvas, 0.25);
  const inkMuted = mixHex(ink, canvas, 0.42);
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

  if (spec.id === 'gameboy') {
    palette.kw = ink;
    palette.prop = strong;
    palette.str = inkSecondary;
    palette.num = strong;
  } else if (spec.id === 'manga') {
    palette.kw = '#111111';
    palette.prop = '#27272a';
    palette.str = '#3f3f46';
    palette.num = '#18181b';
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
 * 20 Curated Creative Structural Visual Styles across 4 Style Families
 */
const CREATIVE_STYLE_SPECS: readonly CompactStyleEntry[] = [
  // ==================== 1. 趣味次元 (5 款) ====================
  { id: 'pixel', name: '像素街机', subtitle: '8-Bit 直角像素框 · 阶梯硬阴影', category: 'playful', isDark: false, font: 'mono', recipe: 'pixel_dot', badge: '8-Bit 像素', canvas: '#f0ede4', surface: '#faf8f2', ink: '#1d1b27', strong: '#1d1b27', accent: '#dc2626' },
  { id: 'cartoon', name: '卡通漫画', subtitle: '粗黑描边网点 · 波普弹跳圆角', category: 'playful', isDark: false, font: 'sans', recipe: 'cartoon_pop', badge: '波普漫画', canvas: '#fff9db', surface: '#ffffff', ink: '#18181b', strong: '#18181b', accent: '#0284c7' },
  { id: 'toy', name: '积木玩具', subtitle: '3D 立体按键底座 · 高饱和拼搭', category: 'playful', isDark: false, font: 'sans', recipe: 'toy_stud', badge: '立体玩具', canvas: '#f1f6fd', surface: '#ffffff', ink: '#162033', strong: '#3b6fc4', accent: '#ef4444' },
  { id: 'clay', name: '奶油黏土', subtitle: '蓬松软雕塑微立体 · 云朵触感', category: 'playful', isDark: false, font: 'sans', recipe: 'clay_puff', badge: '软萌黏土', canvas: '#f3effc', surface: '#fbfaff', ink: '#261c3d', strong: '#c8bbed', accent: '#7c3aed' },
  { id: 'candy', name: '甜心贴纸', subtitle: '虚线糖果贴纸边 · 马卡龙波点', category: 'playful', isDark: false, font: 'sans', recipe: 'candy_dash', badge: '糖果贴纸', canvas: '#fff1f6', surface: '#ffffff', ink: '#3b1525', strong: '#ec6fa1', accent: '#db2777' },

  // ==================== 2. 科幻未来 (5 款) ====================
  { id: 'cyberpunk', name: '赛博朋克', subtitle: '45° 战术切角装甲 · 霓虹电光网格', category: 'scifi', isDark: true, font: 'sans', recipe: 'cyber_chamfer', badge: '霓虹切角', canvas: '#080911', surface: '#101322', ink: '#ecf6ff', strong: '#00d2eb', accent: '#00b8d4' },
  { id: 'synthwave', name: '落日合成波', subtitle: '80s 霓虹激光网格 · 紫霞电音光泽', category: 'scifi', isDark: true, font: 'sans', recipe: 'synth_laser', badge: '合成激光', canvas: '#140a24', surface: '#1d1033', ink: '#f8eaff', strong: '#d946ef', accent: '#f43f5e' },
  { id: 'mecha', name: '机甲战舱', subtitle: '工业切角准星面板 · 警戒琥珀HUD', category: 'scifi', isDark: true, font: 'mono', recipe: 'mecha_chamfer', badge: '战术装甲', canvas: '#111518', surface: '#181e22', ink: '#e6edf2', strong: '#d97706', accent: '#f59e0b' },
  { id: 'matrix', name: '黑客矩阵', subtitle: '荧光绿扫描线终端 · 代码雨沉浸', category: 'scifi', isDark: true, font: 'mono', recipe: 'crt_scan', badge: '矩阵终端', canvas: '#050b06', surface: '#0a140c', ink: '#bbf7d0', strong: '#22c55e', accent: '#16a34a' },
  { id: 'hologram', name: '全息玻璃', subtitle: '流光极光渐变底 · 悬浮磨砂高光', category: 'scifi', isDark: false, font: 'sans', recipe: 'holo_glass', badge: '空间玻璃', canvas: '#ebf3fc', surface: '#f8fbff', ink: '#0f2138', strong: '#99c0eb', accent: '#0284c7' },

  // ==================== 3. 复古怀旧 (5 款) ====================
  { id: 'win98', name: '复古系统', subtitle: '经典 Win98 凹凸浮雕 · 银灰窗体', category: 'retro', isDark: false, font: 'sans', recipe: 'win98_bevel', badge: '经典浮雕', canvas: '#d4d0c8', surface: '#ffffff', ink: '#111111', strong: '#404040', accent: '#000080' },
  { id: 'gameboy', name: '掌机童年', subtitle: '四阶橄榄绿液晶屏 · 点阵颗粒', category: 'retro', isDark: false, font: 'mono', recipe: 'pixel_lcd', badge: 'DMG 液晶', canvas: '#c4d69b', surface: '#d3e3ad', ink: '#0f380f', strong: '#0f380f', accent: '#1e4d1e' },
  { id: 'crt', name: '琥珀显像管', subtitle: '80 年代暖橙荧光屏 · 横向扫描纹', category: 'retro', isDark: true, font: 'mono', recipe: 'crt_scan', badge: 'CRT 荧光', canvas: '#130f08', surface: '#1b150b', ink: '#ffd88a', strong: '#d97706', accent: '#f59e0b' },
  { id: 'brutalist', name: '新粗野波普', subtitle: '包豪斯锋利几何块 · 纯黑高反差硬影', category: 'retro', isDark: false, font: 'sans', recipe: 'brutal_block', badge: '粗野主义', canvas: '#f2efe9', surface: '#ffffff', ink: '#111111', strong: '#111111', accent: '#ea580c' },
  { id: 'typewriter', name: '老式打字机', subtitle: '机械铅字等宽横格 · 双线印章边框', category: 'retro', isDark: false, font: 'mono', recipe: 'typewriter_rule', badge: '机械铅字', canvas: '#f2ede1', surface: '#faf6ec', ink: '#1c1917', strong: '#57534e', accent: '#991b1b' },

  // ==================== 4. 纸本艺术 (5 款) ====================
  { id: 'notebook', name: '手账方格本', subtitle: '5mm 精细方格底纹 · 胶带缝线虚线框', category: 'paperart', isDark: false, font: 'sans', recipe: 'journal_grid', badge: '方格手账', canvas: '#fbf9f2', surface: '#ffffff', ink: '#22201c', strong: '#8c8370', accent: '#0f766e' },
  { id: 'blueprint', name: '工程蓝图', subtitle: '建筑晒图坐标双网格 · 制图白线边框', category: 'paperart', isDark: true, font: 'mono', recipe: 'blueprint_grid', badge: '制图晒蓝', canvas: '#0c355c', surface: '#104170', ink: '#f0f7ff', strong: '#93c5fd', accent: '#38bdf8' },
  { id: 'manga', name: '黑白漫格', subtitle: '日式网点纸纯墨分镜 · 锋利画格硬边', category: 'paperart', isDark: false, font: 'sans', recipe: 'brutal_block', badge: '漫画分镜', canvas: '#f4f4f2', surface: '#ffffff', ink: '#111111', strong: '#111111', accent: '#18181b' },
  { id: 'newspaper', name: '复古头版', subtitle: '老报刊双线刊头栏 · 经典铅印衬线', category: 'paperart', isDark: false, font: 'serif', recipe: 'typewriter_rule', badge: '报刊双线', canvas: '#eae5da', surface: '#f3efe6', ink: '#191816', strong: '#292724', accent: '#7f1d1d' },
  { id: 'scroll', name: '古籍线装', subtitle: '朱砂乌丝栏竖纹笺 · 传统双框书卷', category: 'paperart', isDark: false, font: 'serif', recipe: 'oriental_scroll', badge: '线装乌丝', canvas: '#f2eadb', surface: '#f9f3e6', ink: '#241a14', strong: '#9e4737', accent: '#a82c1c' },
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
  { id: 'playful', label: '趣味次元' },
  { id: 'scifi', label: '科幻未来' },
  { id: 'retro', label: '复古怀旧' },
  { id: 'paperart', label: '纸本艺术' },
];

const RADIUS_SCALE_VARS: Record<ThemeStyleSpec['radiusScale'], string> = {
  none: '--radius-xs:0px;--radius-sm:0px;--radius-md:0px;--radius-lg:0px;--radius-xl:0px;--radius-2xl:0px;--style-prose-radius:0px;',
  crisp:
    '--radius-xs:2px;--radius-sm:3px;--radius-md:4px;--radius-lg:5px;--radius-xl:6px;--radius-2xl:8px;--style-prose-radius:4px;',
  standard:
    '--radius-xs:2px;--radius-sm:4px;--radius-md:6px;--radius-lg:8px;--radius-xl:12px;--radius-2xl:16px;--style-prose-radius:10px;',
  bubbly:
    '--radius-xs:6px;--radius-sm:8px;--radius-md:12px;--radius-lg:14px;--radius-xl:18px;--radius-2xl:22px;--style-prose-radius:16px;',
  pill: '--radius-xs:8px;--radius-sm:10px;--radius-md:14px;--radius-lg:18px;--radius-xl:22px;--radius-2xl:26px;--style-prose-radius:20px;',
};

const CHAMFER_CLIP =
  'polygon(0 0, calc(100% - 8px) 0, 100% 8px, 100% 100%, 8px 100%, 0 calc(100% - 8px))';

export function buildAllThemesStylesheet(
  themes: readonly ThemeConfig[] = MINIMALIST_THEMES
): string {
  const rules = themes.map((t) => {
    const { palette: p, isDark, style: s } = t;
    const accentSoft = hexToRgba(p.accent, isDark ? 0.16 : 0.11);
    const selectionBg = hexToRgba(p.accent, isDark ? 0.25 : 0.16);
    const radiusVars = RADIUS_SCALE_VARS[s.radiusScale];
    const clipVal = s.chamfer ? CHAMFER_CLIP : 'none';
    const patternVal = s.canvasPattern || 'none';
    const patternSizeVal = s.canvasPatternSize || 'auto';
    const borderStyleVal = s.borderStyle || 'solid';
    return `[data-theme="${t.id}"]{--bg-canvas:${p.canvas};--bg-surface:${p.surface};--bg-subtle:${p.subtle};--bg-hover:${p.hover};--text-primary:${p.ink};--text-secondary:${p.inkSecondary};--text-muted:${p.inkMuted};--border-hairline:${p.hairline};--border-strong:${p.strong};--accent:${p.accent};--accent-soft:${accentSoft};--accent-fg:${p.accentFg};--code-bg:${p.codeBg};--code-border:${p.codeBorder};--selection-bg:${selectionBg};--token-keyword:${p.kw};--token-property:${p.prop};--token-string:${p.str};--token-comment:${p.inkMuted};--token-number:${p.num};${radiusVars}--style-border-w:${s.borderWidth};--style-border-style:${borderStyleVal};--style-ctrl-shadow:${s.controlShadow};--style-card-shadow:${s.cardShadow};--style-pattern:${patternVal};--style-pattern-size:${patternSizeVal};--style-clip:${clipVal};}`;
  });
  return `@media screen{${rules.join('')}}`;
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
      const saved = window.localStorage.getItem('marklite:theme');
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

export function ensureThemeStylesheet(): void {
  if (typeof document === 'undefined') return;
  let el = document.getElementById(THEME_STYLE_EL_ID) as HTMLStyleElement | null;
  const css = buildAllThemesStylesheet();
  if (!el) {
    el = document.createElement('style');
    el.id = THEME_STYLE_EL_ID;
    el.textContent = css;
    document.head.appendChild(el);
  } else if (el.textContent !== css) {
    el.textContent = css;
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
- [x] 四款极简基准与 20 款创意视觉风格（像素 · 赛博 · 卡通 · 玩具）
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

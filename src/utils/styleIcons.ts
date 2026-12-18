import { getThemeById } from '../constants/themes';
import type { DocKind, ThemeConfig, ThemeId } from '../types/editor';

export interface StyledFileColors {
  base: string;
  fold: string;
  glyph: string;
  outline: string;
  shadow: string;
}

const BASE_KIND_COLORS: Record<
  'markdown' | 'docx' | 'sheet' | 'epub' | 'pdf' | 'image' | 'config',
  { base: string; fold: string }
> = {
  markdown: { base: '#0EA5E9', fold: '#BAE6FD' },
  docx: { base: '#2563EB', fold: '#93C5FD' },
  sheet: { base: '#16A34A', fold: '#86EFAC' },
  epub: { base: '#D97706', fold: '#FDE68A' },
  pdf: { base: '#DC2626', fold: '#FCA5A5' },
  image: { base: '#059669', fold: '#A7F3D0' },
  config: { base: '#475569', fold: '#CBD5E1' },
};

export type NormalizedFileIconKind = keyof typeof BASE_KIND_COLORS;

export function resolveStyledFileColors(
  kind: NormalizedFileIconKind,
  theme: ThemeConfig
): StyledFileColors {
  const semantic = BASE_KIND_COLORS[kind];
  const { palette: p, style } = theme;

  if (theme.id === 'gameboy') {
    return {
      base: '#306230',
      fold: '#8bac0f',
      glyph: '#d3e3ad',
      outline: '#0f380f',
      shadow: '#0f380f',
    };
  }

  if (theme.id === 'manga') {
    return {
      base: '#ffffff',
      fold: '#d4d4d4',
      glyph: '#111111',
      outline: '#111111',
      shadow: '#111111',
    };
  }

  if (theme.id === 'blueprint') {
    return {
      base: '#104170',
      fold: '#38bdf8',
      glyph: '#f0f7ff',
      outline: '#93c5fd',
      shadow: '#062038',
    };
  }

  if (style.archetype === 'terminal') {
    return {
      base: p.surface,
      fold: p.strong,
      glyph: p.ink,
      outline: p.strong,
      shadow: p.accent,
    };
  }

  if (style.archetype === 'cyber' || style.archetype === 'synthwave') {
    const neonMap: Record<NormalizedFileIconKind, string> = {
      markdown: theme.id === 'mecha' ? '#f59e0b' : '#00e5ff',
      docx: '#38bdf8',
      sheet: '#4ade80',
      epub: '#facc15',
      pdf: '#ff2a85',
      image: '#2dd4bf',
      config: '#c084fc',
    };
    const neon = neonMap[kind];
    return {
      base: p.surface,
      fold: neon,
      glyph: neon,
      outline: neon,
      shadow: neon,
    };
  }

  return {
    base: semantic.base,
    fold: semantic.fold,
    glyph: '#FFFFFF',
    outline: p.strong,
    shadow: p.strong,
  };
}

/**
 * Pure SVG string generator for the active style's BrandMark (used for dynamic <link rel="icon">
 * favicon updates and deterministic unit tests).
 */
export function buildBrandMarkSvgMarkup(themeId?: ThemeId | string): string {
  const theme = getThemeById(themeId);
  const { palette: p, style } = theme;
  const arch = style.archetype;

  let inner = '';
  let extraAttrs = '';

  if (arch === 'pixel') {
    extraAttrs = ' shape-rendering="crispEdges"';
    const bodyFill = theme.id === 'gameboy' ? '#8bac0f' : p.accent;
    const fg = theme.id === 'gameboy' ? '#0f380f' : '#ffffff';
    inner = [
      `<rect x="10" y="10" width="48" height="48" fill="${p.strong}"/>`,
      `<rect x="8" y="4" width="44" height="52" fill="${p.strong}"/>`,
      `<rect x="4" y="8" width="52" height="44" fill="${p.strong}"/>`,
      `<rect x="8" y="8" width="44" height="44" fill="${bodyFill}"/>`,
      `<rect x="8" y="8" width="44" height="4" fill="#ffffff" fill-opacity="0.35"/>`,
      `<rect x="8" y="8" width="4" height="44" fill="#ffffff" fill-opacity="0.25"/>`,
      `<path d="M16 18h6v24h-6V18Zm26 0h6v24h-6V18ZM22 22h4v6h-4v-6Zm14 0h4v6h-4v-6Zm-8 6h6v8h-6v-8Z" fill="${fg}"/>`,
    ].join('');
  } else if (arch === 'cartoon') {
    const rx = style.radiusScale === 'none' ? 0 : 14;
    const cardFill =
      theme.id === 'manga'
        ? '#ffffff'
        : theme.id === 'cartoon'
          ? '#fde047'
          : p.accent;
    const glyphFill =
      theme.id === 'manga'
        ? '#111111'
        : theme.id === 'cartoon'
          ? '#0284c7'
          : '#ffffff';
    inner = [
      `<rect x="9" y="9" width="50" height="50" rx="${rx}" fill="${p.strong}"/>`,
      `<rect x="4" y="4" width="50" height="50" rx="${rx}" fill="${cardFill}" stroke="${p.strong}" stroke-width="4.2"/>`,
      `<circle cx="44" cy="13" r="2.6" fill="${theme.id === 'manga' ? '#111111' : '#ffffff'}" fill-opacity="0.85"/>`,
      `<path d="M14 41V17h7.2l7.8 10.5L36.8 17H44v24h-6.8V28.2L29 38.5 20.8 28.2V41H14Z" fill="${glyphFill}" stroke="${p.strong}" stroke-width="${theme.id === 'cartoon' ? '2.2' : '0'}" stroke-linejoin="round"/>`,
    ].join('');
  } else if (arch === 'toy') {
    inner = [
      `<rect x="13" y="3" width="14" height="9" rx="3" fill="${p.accent}" stroke="#162033" stroke-width="3"/>`,
      `<rect x="37" y="3" width="14" height="9" rx="3" fill="${p.accent}" stroke="#162033" stroke-width="3"/>`,
      `<rect x="5" y="11" width="54" height="47" rx="12" fill="#b91c1c" stroke="#162033" stroke-width="3.2"/>`,
      `<rect x="6.6" y="12.6" width="50.8" height="37" rx="9.5" fill="${p.accent}"/>`,
      `<rect x="12" y="16" width="22" height="4" rx="2" fill="#ffffff" fill-opacity="0.55"/>`,
      `<path d="M16 44V23h7l9 10.8L41 23h7v21h-6.8V33.2L32 43.2l-9.2-10V44H16Z" fill="#ffffff"/>`,
    ].join('');
  } else if (arch === 'clay') {
    inner = [
      `<rect x="4" y="5" width="56" height="55" rx="22" fill="#5b21b6" fill-opacity="0.35"/>`,
      `<rect x="4" y="4" width="56" height="55" rx="22" fill="${p.accent}"/>`,
      `<path d="M15 16c4-4 11-5.5 20-5" stroke="#ffffff" stroke-width="4.2" stroke-linecap="round" stroke-opacity="0.55"/>`,
      `<path d="M17 44V21h6.8L32 31.2 40.2 21H47v23h-6.6V31.5L32 41.2l-8.4-9.7V44H17Z" fill="#ffffff"/>`,
    ].join('');
  } else if (arch === 'candy') {
    inner = [
      `<rect x="5" y="7" width="54" height="53" rx="20" fill="#f4a7c5"/>`,
      `<rect x="4" y="4" width="56" height="54" rx="20" fill="#ffffff" stroke="#ec6fa1" stroke-width="2.5"/>`,
      `<rect x="9" y="9" width="46" height="44" rx="15" fill="${p.accent}"/>`,
      `<rect x="12" y="12" width="40" height="38" rx="12" stroke="#ffffff" stroke-width="1.8" stroke-dasharray="4 3" stroke-opacity="0.8"/>`,
      `<path d="M18 42V21h6.4L32 30.5 39.6 21H46v21h-6.2V30.8L32 39.8l-7.8-9V42H18Z" fill="#ffffff"/>`,
    ].join('');
  } else if (arch === 'cyber') {
    const spark = theme.id === 'cyberpunk' ? '#ff2a85' : p.accent;
    inner = [
      `<path d="M4 4H48L60 16V60H16L4 48V4Z" fill="${p.surface}" stroke="${p.strong}" stroke-width="3.4"/>`,
      `<path d="M4 17V4H17M60 47V60H47" stroke="${spark}" stroke-width="3.8"/>`,
      `<path d="M15 44V19h6.6L32 31l10.4-12H49v25h-6.6V29.8L32 41.5 21.6 29.8V44H15Z" fill="${p.ink}"/>`,
      `<path d="M32 33.5 36 38l-4 6-4-6 4-4.5Z" fill="${spark}"/>`,
    ].join('');
  } else if (arch === 'synthwave') {
    inner = [
      `<rect x="4" y="4" width="56" height="56" rx="11" fill="#170a2c" stroke="#d946ef" stroke-width="3"/>`,
      `<circle cx="32" cy="29" r="16" fill="#f43f5e"/>`,
      `<rect x="12" y="31" width="40" height="2.4" fill="#170a2c"/>`,
      `<rect x="12" y="36" width="40" height="3" fill="#170a2c"/>`,
      `<path d="M7 46h50" stroke="#22d3ee" stroke-width="2.4"/>`,
      `<path d="M16 44V20h6.6L32 31.2 41.4 20H48v24h-6.6V30.4L32 41.2l-9.4-10.8V44H16Z" fill="#ffffff"/>`,
    ].join('');
  } else if (arch === 'terminal') {
    const rx = theme.id === 'crt' ? 8 : 0;
    inner = [
      `<rect x="4" y="5" width="56" height="54" rx="${rx}" fill="${p.canvas}" stroke="${p.strong}" stroke-width="3.4"/>`,
      `<path d="M11 25l8 7-8 7" stroke="${p.strong}" stroke-width="3.4" stroke-linecap="square" stroke-linejoin="miter"/>`,
      `<path d="M23 42V22h5.5L34 30l5.5-8H45v20h-5.2V31L34 39l-5.8-8v11H23Z" fill="${p.ink}"/>`,
      `<rect x="47" y="38" width="8" height="4.5" fill="${p.strong}"/>`,
    ].join('');
  } else if (arch === 'win98') {
    extraAttrs = ' shape-rendering="crispEdges"';
    inner = [
      `<rect x="3" y="3" width="58" height="58" fill="#d4d0c8"/>`,
      `<path d="M3 60V3h57" stroke="#ffffff" stroke-width="3"/>`,
      `<path d="M60 3v57H3" stroke="#404040" stroke-width="3"/>`,
      `<rect x="7" y="7" width="50" height="12" fill="#000080"/>`,
      `<rect x="47" y="9" width="8" height="8" fill="#d4d0c8"/>`,
      `<path d="M49 11l4 4m0-4-4 4" stroke="#111111" stroke-width="1.6"/>`,
      `<rect x="8" y="22" width="48" height="33" fill="#ffffff" stroke="#808080" stroke-width="2"/>`,
      `<path d="M17 48V28h6.4L32 38l8.6-10H47v20h-6.2V36.8L32 46.5l-8.8-9.7V48H17Z" fill="#000080"/>`,
    ].join('');
  } else if (arch === 'glass') {
    inner = [
      `<rect x="4" y="4" width="56" height="56" rx="18" fill="#d8ecff" stroke="#7dd3fc" stroke-width="2.5"/>`,
      `<rect x="8" y="8" width="48" height="48" rx="14" fill="#ffffff" fill-opacity="0.78"/>`,
      `<path d="M12 18L26 8h12L12 28V18Z" fill="#ffffff" fill-opacity="0.7"/>`,
      `<path d="M16 44V20h6.6L32 30.8 41.4 20H48v24h-6.6V30.4L32 40.8l-9.4-10.4V44H16Z" fill="#0f2138"/>`,
      `<path d="M32 32.5 35.6 36.5 32 42.5 28.4 36.5 32 32.5Z" fill="#0284c7"/>`,
    ].join('');
  } else if (arch === 'notebook') {
    inner = [
      `<rect x="5" y="8" width="54" height="52" rx="9" fill="#fffdf7" stroke="#8c8370" stroke-width="2.6"/>`,
      `<rect x="9.5" y="13" width="45" height="42.5" rx="6" stroke="#0f766e" stroke-width="1.8" stroke-dasharray="4 3"/>`,
      `<rect x="16" y="3" width="5" height="10" rx="2.5" fill="#0f766e"/>`,
      `<rect x="29.5" y="3" width="5" height="10" rx="2.5" fill="#0f766e"/>`,
      `<rect x="43" y="3" width="5" height="10" rx="2.5" fill="#0f766e"/>`,
      `<path d="M17 46V23h6.4L32 33.2 40.6 23H47v23h-6.2V33L32 43l-8.8-10v13H17Z" fill="#22201c"/>`,
    ].join('');
  } else if (arch === 'blueprint') {
    inner = [
      `<rect x="4" y="4" width="56" height="56" fill="#104170" stroke="#93c5fd" stroke-width="3"/>`,
      `<rect x="10" y="10" width="44" height="44" stroke="#f0f7ff" stroke-width="1.2" stroke-opacity="0.6"/>`,
      `<path d="M4 14h8M14 4v8M52 14h8M50 4v8M4 50h8M14 52v8M52 50h8M50 52v8" stroke="#38bdf8" stroke-width="1.8"/>`,
      `<path d="M16 44V20h6.4L32 31.2 41.6 20H48v24h-6.2V30.4L32 41l-9.8-10.6V44H16Z" fill="#f0f7ff"/>`,
    ].join('');
  } else if (arch === 'editorial') {
    if (theme.id === 'typewriter') {
      inner = [
        `<circle cx="32" cy="33" r="27" fill="#44403c"/>`,
        `<circle cx="32" cy="31" r="24" fill="#faf6ec" stroke="#bfb6a4" stroke-width="3.2"/>`,
        `<circle cx="32" cy="31" r="19.5" stroke="#78716c" stroke-width="1.3"/>`,
        `<path d="M18 41V21h6L32 30.8 40 21h6v20h-5.6V29.8L32 39.5l-8.4-9.7V41H18Z" fill="#1c1917"/>`,
        `<circle cx="32" cy="44" r="2.2" fill="#991b1b"/>`,
      ].join('');
    } else {
      const rx = theme.id === 'scroll' ? 6 : 0;
      const sealColor = theme.id === 'scroll' ? '#a82c1c' : '#292724';
      inner = [
        `<rect x="4" y="4" width="56" height="56" rx="${rx}" fill="${p.surface}" stroke="${sealColor}" stroke-width="3.5"/>`,
        `<rect x="9.5" y="9.5" width="45" height="45" rx="${rx > 0 ? 3 : 0}" stroke="${sealColor}" stroke-width="1.5"/>`,
        `<path d="M16 44V20h6.6L32 31.2 41.4 20H48v24h-6.4V30.2L32 41l-9.6-10.8V44H16Z" fill="${sealColor}"/>`,
      ].join('');
    }
  } else {
    // Minimalist baseline (4 core themes) with accent-tinted fountain nib
    const bg = theme.id === 'obsidian' ? '#1e2128' : '#18181B';
    inner = [
      `<rect x="3" y="3" width="58" height="58" rx="14" fill="${bg}"/>`,
      `<rect x="3.5" y="3.5" width="57" height="57" rx="13.5" stroke="#FFFFFF" stroke-opacity="0.14"/>`,
      `<path d="M16 44V20h6.6v24H16Zm25.4 0V20H48v24h-6.6Z" fill="#ECEAE2"/>`,
      `<path d="M16 20h6.6L32 30.8 41.4 20H48L32 37.8 16 20Z" fill="#FAF9F6"/>`,
      `<path d="M32 31.6 35.6 35.6 32 41.8 28.4 35.6 32 31.6Z" fill="${p.accent}"/>`,
      `<circle cx="32" cy="36.1" r="1.15" fill="${bg}"/>`,
      `<rect x="31.55" y="36.8" width="0.9" height="4.8" fill="${bg}"/>`,
    ].join('');
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none"${extraAttrs}>${inner}</svg>`;
}

export function syncThemeFavicon(themeId: ThemeId): void {
  if (typeof document === 'undefined') return;
  const svg = buildBrandMarkSvgMarkup(themeId);
  const dataUrl = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'icon';
    document.head.appendChild(link);
  }
  link.type = 'image/svg+xml';
  link.href = dataUrl;
}

export function normalizeFileIconKind(
  resolvedKind: DocKind,
  isStructuredConfig: boolean
): NormalizedFileIconKind {
  if (resolvedKind === 'docx') return 'docx';
  if (resolvedKind === 'sheet') return 'sheet';
  if (resolvedKind === 'epub') return 'epub';
  if (resolvedKind === 'pdf') return 'pdf';
  if (resolvedKind === 'image') return 'image';
  if (isStructuredConfig) return 'config';
  return 'markdown';
}

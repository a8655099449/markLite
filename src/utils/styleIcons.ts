import { getThemeById } from '../constants/themes';
import type { DocKind, ThemeConfig, ThemeId } from '../types/editor';
import {
  getArchetypeLinearProfile,
  type SvgPrimitive,
} from './styleIconEngine';

export interface StyledFileColors {
  base: string;
  fold: string;
  glyph: string;
  outline: string;
  shadow: string;
}

/**
 * Harmonious, recognizable semantic hues per file kind (light & dark tuned).
 * Used as linear strokes + subtle translucent tints — colorful and unmistakable
 * without heavy opaque solid blocks.
 */
const LIGHT_KIND_COLORS: Record<
  'markdown' | 'docx' | 'sheet' | 'epub' | 'pdf' | 'image' | 'config' | 'apk' | 'ipa' | 'app' | 'todo' | 'diary' | 'daily' | 'launch' | 'dxf',
  { base: string; fold: string; glyph: string }
> = {
  markdown: { base: '#0284c7', fold: '#7dd3fc', glyph: '#0369a1' },
  docx: { base: '#2563eb', fold: '#93c5fd', glyph: '#1d4ed8' },
  sheet: { base: '#16a34a', fold: '#86efac', glyph: '#15803d' },
  epub: { base: '#d97706', fold: '#fcd34d', glyph: '#b45309' },
  pdf: { base: '#dc2626', fold: '#fca5a5', glyph: '#b91c1c' },
  image: { base: '#0d9488', fold: '#5eead4', glyph: '#0f766e' },
  config: { base: '#6366f1', fold: '#c7d2fe', glyph: '#4f46e5' },
  apk: { base: '#16a34a', fold: '#86efac', glyph: '#15803d' },
  ipa: { base: '#0284c7', fold: '#7dd3fc', glyph: '#0369a1' },
  app: { base: '#7c3aed', fold: '#c4b5fd', glyph: '#6d28d9' },
  todo: { base: '#059669', fold: '#6ee7b7', glyph: '#047857' },
  diary: { base: '#e11d48', fold: '#fda4af', glyph: '#be123c' },
  daily: { base: '#4f46e5', fold: '#a5b4fc', glyph: '#4338ca' },
  launch: { base: '#ea580c', fold: '#fdba74', glyph: '#c2410c' },
  dxf: { base: '#0369a1', fold: '#7dd3fc', glyph: '#075985' },
};

const DARK_KIND_COLORS: Record<
  'markdown' | 'docx' | 'sheet' | 'epub' | 'pdf' | 'image' | 'config' | 'apk' | 'ipa' | 'app' | 'todo' | 'diary' | 'daily' | 'launch' | 'dxf',
  { base: string; fold: string; glyph: string }
> = {
  markdown: { base: '#38bdf8', fold: '#0ea5e9', glyph: '#7dd3fc' },
  docx: { base: '#60a5fa', fold: '#3b82f6', glyph: '#93c5fd' },
  sheet: { base: '#4ade80', fold: '#22c55e', glyph: '#86efac' },
  epub: { base: '#fbbf24', fold: '#f59e0b', glyph: '#fde68a' },
  pdf: { base: '#f87171', fold: '#ef4444', glyph: '#fca5a5' },
  image: { base: '#2dd4bf', fold: '#14b8a6', glyph: '#5eead4' },
  config: { base: '#a5b4fc', fold: '#818cf8', glyph: '#c7d2fe' },
  apk: { base: '#3ddc84', fold: '#22c55e', glyph: '#86efac' },
  ipa: { base: '#38bdf8', fold: '#0ea5e9', glyph: '#bae6fd' },
  app: { base: '#a78bfa', fold: '#8b5cf6', glyph: '#c4b5fd' },
  todo: { base: '#34d399', fold: '#10b981', glyph: '#6ee7b7' },
  diary: { base: '#fb7185', fold: '#f43f5e', glyph: '#fda4af' },
  daily: { base: '#818cf8', fold: '#6366f1', glyph: '#c7d2fe' },
  launch: { base: '#fb923c', fold: '#f97316', glyph: '#fdba74' },
  dxf: { base: '#38bdf8', fold: '#0284c7', glyph: '#bae6fd' },
};

export type NormalizedFileIconKind = keyof typeof LIGHT_KIND_COLORS;

export function resolveStyledFileColors(
  kind: NormalizedFileIconKind,
  theme: ThemeConfig
): StyledFileColors {
  const { palette: p, style } = theme;
  const semantic = theme.isDark ? DARK_KIND_COLORS[kind] : LIGHT_KIND_COLORS[kind];

  if (theme.id === 'gameboy') {
    return {
      base: '#306230',
      fold: '#8bac0f',
      glyph: '#0f380f',
      outline: '#0f380f',
      shadow: '#0f380f',
    };
  }

  if (theme.id === 'manga') {
    return {
      base: '#404040',
      fold: '#a3a3a3',
      glyph: '#111111',
      outline: '#111111',
      shadow: '#111111',
    };
  }

  if (theme.id === 'blueprint') {
    return {
      base: '#38bdf8',
      fold: '#7dd3fc',
      glyph: '#e0f2fe',
      outline: '#93c5fd',
      shadow: '#062038',
    };
  }

  if (style.archetype === 'terminal') {
    return {
      base: p.accent,
      fold: p.strong,
      glyph: p.ink,
      outline: p.strong,
      shadow: p.accent,
    };
  }

  if (style.archetype === 'cyber' || style.archetype === 'synthwave') {
    const techMap: Record<NormalizedFileIconKind, string> = {
      markdown: theme.id === 'mecha' ? '#f59e0b' : '#22d3ee',
      docx: '#60a5fa',
      sheet: '#4ade80',
      epub: '#facc15',
      pdf: '#fb7185',
      image: '#2dd4bf',
      config: '#c084fc',
      apk: '#3ddc84',
      ipa: '#38bdf8',
      app: '#e879f9',
      todo: '#34d399',
      diary: '#fb7185',
      daily: '#818cf8',
      launch: '#fb923c',
      dxf: '#38bdf8',
    };
    const accent = techMap[kind];
    return {
      base: accent,
      fold: accent,
      glyph: accent,
      outline: accent,
      shadow: p.strong,
    };
  }

  if (theme.id === 'scroll') {
    return {
      base: semantic.base,
      fold: '#a82c1c',
      glyph: semantic.glyph,
      outline: p.strong,
      shadow: p.strong,
    };
  }

  return {
    base: semantic.base,
    fold: semantic.fold,
    glyph: semantic.glyph,
    outline: semantic.base,
    shadow: p.strong,
  };
}

export interface BrandMarkSpec {
  viewBox: string;
  shapeRendering?: 'crispEdges' | 'geometricPrecision';
  elements: SvgPrimitive[];
}

/**
 * Builds a refined linear-plus-tint BrandMark SVG spec that preserves every single
 * archetype's unmistakable character (pixel stepped frame, Win98 titlebar, cartoon pop tint,
 * toy twin studs, clay gloss, candy delicate stitch, cyber chamfered brackets, synthwave horizon,
 * terminal prompt, glass sheen, notebook binding ticks, blueprint crosshairs, editorial seal/keycap)
 * without heavy solid blocks or harsh drop shadows.
 */
export function buildBrandMarkSpec(themeId?: ThemeId | string): BrandMarkSpec {
  const theme = getThemeById(themeId);
  const { palette: p, style } = theme;
  const arch = style.archetype;
  const linear = getArchetypeLinearProfile(theme);
  const elements: SvgPrimitive[] = [];

  if (arch === 'pixel') {
    const accent = theme.id === 'gameboy' ? '#8bac0f' : p.accent;
    const stroke = theme.id === 'gameboy' ? '#0f380f' : p.ink;
    elements.push(
      {
        tag: 'rect',
        attrs: {
          x: 7,
          y: 7,
          width: 50,
          height: 50,
          fill: accent,
          fillOpacity: 0.22,
          stroke,
          strokeWidth: 3.8,
        },
      },
      {
        tag: 'path',
        attrs: {
          d: 'M18 44V20h6v6h4v6h8v-6h4v-6h6v24',
          fill: 'none',
          stroke,
          strokeWidth: 4.2,
          strokeLinecap: 'square',
          strokeLinejoin: 'miter',
        },
      },
      {
        tag: 'rect',
        attrs: { x: 29, y: 39, width: 6, height: 6, fill: accent },
      }
    );
  } else if (arch === 'win98') {
    elements.push(
      {
        tag: 'rect',
        attrs: {
          x: 6,
          y: 6,
          width: 52,
          height: 52,
          fill: '#ffffff',
          fillOpacity: 0.75,
          stroke: '#404040',
          strokeWidth: 3.2,
        },
      },
      {
        tag: 'rect',
        attrs: { x: 8, y: 8, width: 48, height: 10, fill: '#000080', fillOpacity: 0.88 },
      },
      {
        tag: 'path',
        attrs: {
          d: 'M18 48V26L32 38L46 26V48',
          fill: 'none',
          stroke: '#000080',
          strokeWidth: 4.2,
          strokeLinecap: 'square',
          strokeLinejoin: 'miter',
        },
      }
    );
  } else if (arch === 'cartoon') {
    const rx = style.radiusScale === 'none' ? 0 : 14;
    const isManga = theme.id === 'manga';
    const wash = isManga ? '#a3a3a3' : theme.id === 'cartoon' ? '#fde047' : p.accent;
    const nib = isManga ? '#111111' : p.accent;
    elements.push(
      {
        tag: 'rect',
        attrs: {
          x: 7,
          y: 7,
          width: 50,
          height: 50,
          rx,
          fill: wash,
          fillOpacity: isManga ? 0.14 : 0.28,
          stroke: p.strong,
          strokeWidth: 3.8,
        },
      },
      {
        tag: 'path',
        attrs: {
          d: 'M18 44V21L32 34L46 21V44',
          fill: 'none',
          stroke: p.strong,
          strokeWidth: 4.4,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        },
      },
      {
        tag: 'path',
        attrs: {
          d: 'M32 39L35.4 43L32 47L28.6 43Z',
          fill: nib,
          fillOpacity: 0.85,
        },
      }
    );
  } else if (arch === 'toy') {
    elements.push(
      {
        tag: 'path',
        attrs: {
          d: 'M16 12V7.5a2.5 2.5 0 0 1 2.5-2.5h7a2.5 2.5 0 0 1 2.5 2.5V12M36 12V7.5a2.5 2.5 0 0 1 2.5-2.5h7a2.5 2.5 0 0 1 2.5 2.5V12',
          fill: p.accent,
          fillOpacity: 0.2,
          stroke: p.accent,
          strokeWidth: 3.2,
          strokeLinecap: 'round',
        },
      },
      {
        tag: 'rect',
        attrs: {
          x: 7,
          y: 12,
          width: 50,
          height: 45,
          rx: 12,
          fill: p.accent,
          fillOpacity: 0.18,
          stroke: p.ink,
          strokeWidth: 3.6,
        },
      },
      {
        tag: 'path',
        attrs: {
          d: 'M19 46V24L32 36L45 24V46',
          fill: 'none',
          stroke: p.ink,
          strokeWidth: 4.3,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        },
      },
      {
        tag: 'circle',
        attrs: { cx: 32, cy: 44, r: 2.6, fill: p.accent },
      }
    );
  } else if (arch === 'clay') {
    elements.push(
      {
        tag: 'rect',
        attrs: {
          x: 6,
          y: 6,
          width: 52,
          height: 52,
          rx: 20,
          fill: p.accent,
          fillOpacity: 0.18,
          stroke: p.accent,
          strokeWidth: 3.5,
        },
      },
      {
        tag: 'path',
        attrs: {
          d: 'M17 15c3.5-2.8 9-4 16-3.8',
          fill: 'none',
          stroke: p.accent,
          strokeOpacity: 0.45,
          strokeWidth: 2.8,
          strokeLinecap: 'round',
        },
      },
      {
        tag: 'path',
        attrs: {
          d: 'M19 44V22L32 34L45 22V44',
          fill: 'none',
          stroke: p.ink,
          strokeWidth: 4.3,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        },
      }
    );
  } else if (arch === 'candy') {
    elements.push(
      {
        tag: 'rect',
        attrs: {
          x: 6,
          y: 6,
          width: 52,
          height: 52,
          rx: 19,
          fill: p.accent,
          fillOpacity: 0.16,
          stroke: p.accent,
          strokeWidth: 3.2,
        },
      },
      {
        tag: 'rect',
        attrs: {
          x: 11.5,
          y: 11.5,
          width: 41,
          height: 41,
          rx: 14,
          fill: 'none',
          stroke: p.accent,
          strokeOpacity: 0.5,
          strokeWidth: 1.6,
          strokeDasharray: '4 3',
        },
      },
      {
        tag: 'path',
        attrs: {
          d: 'M19 43V22L32 33.5L45 22V43',
          fill: 'none',
          stroke: p.ink,
          strokeWidth: 4.1,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        },
      }
    );
  } else if (arch === 'cyber' || arch === 'synthwave') {
    const spark = theme.id === 'cyberpunk' ? '#f472b6' : arch === 'synthwave' ? '#22d3ee' : p.accent;
    elements.push(
      {
        tag: 'path',
        attrs: {
          d: 'M7 7H46L57 18V57H18L7 46V7Z',
          fill: p.accent,
          fillOpacity: 0.14,
          stroke: p.accent,
          strokeWidth: 3.2,
          strokeLinejoin: 'miter',
        },
      },
      {
        tag: 'path',
        attrs: {
          d: 'M7 18V7H18M57 46V57H46',
          fill: 'none',
          stroke: spark,
          strokeWidth: 3.6,
          strokeLinecap: 'square',
        },
      },
      {
        tag: 'path',
        attrs: {
          d: 'M19 44V21L32 34L45 21V44',
          fill: 'none',
          stroke: p.ink,
          strokeWidth: 4.1,
          strokeLinecap: 'square',
          strokeLinejoin: 'miter',
        },
      },
      {
        tag: 'path',
        attrs: {
          d: 'M32 39L35.4 43L32 47L28.6 43Z',
          fill: spark,
          fillOpacity: 0.9,
        },
      }
    );
  } else if (arch === 'terminal') {
    const rx = theme.id === 'crt' ? 8 : 0;
    elements.push(
      {
        tag: 'rect',
        attrs: {
          x: 6,
          y: 7,
          width: 52,
          height: 50,
          rx,
          fill: p.accent,
          fillOpacity: 0.12,
          stroke: p.strong,
          strokeWidth: 3.4,
        },
      },
      {
        tag: 'path',
        attrs: {
          d: 'M13 26l6 6-6 6',
          fill: 'none',
          stroke: p.accent,
          strokeWidth: 3.2,
          strokeLinecap: 'square',
          strokeLinejoin: 'miter',
        },
      },
      {
        tag: 'path',
        attrs: {
          d: 'M24 42V23L34 33L44 23V42',
          fill: 'none',
          stroke: p.ink,
          strokeWidth: 3.8,
          strokeLinecap: 'square',
          strokeLinejoin: 'miter',
        },
      },
      {
        tag: 'line',
        attrs: { x1: 48, y1: 41, x2: 53, y2: 41, stroke: p.accent, strokeWidth: 3.5 },
      }
    );
  } else if (arch === 'glass') {
    elements.push(
      {
        tag: 'rect',
        attrs: {
          x: 6,
          y: 6,
          width: 52,
          height: 52,
          rx: 17,
          fill: p.accent,
          fillOpacity: 0.16,
          stroke: p.accent,
          strokeOpacity: 0.75,
          strokeWidth: 3.0,
        },
      },
      {
        tag: 'path',
        attrs: {
          d: 'M14 22L28 10',
          fill: 'none',
          stroke: '#ffffff',
          strokeOpacity: 0.65,
          strokeWidth: 2.6,
          strokeLinecap: 'round',
        },
      },
      {
        tag: 'path',
        attrs: {
          d: 'M19 44V21L32 34L45 21V44',
          fill: 'none',
          stroke: p.ink,
          strokeWidth: 4.0,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        },
      },
      {
        tag: 'path',
        attrs: { d: 'M32 39.5L35 43L32 46.5L29 43Z', fill: p.accent, fillOpacity: 0.85 },
      }
    );
  } else if (arch === 'notebook') {
    elements.push(
      {
        tag: 'rect',
        attrs: {
          x: 7,
          y: 10,
          width: 50,
          height: 48,
          rx: 10,
          fill: p.accent,
          fillOpacity: 0.12,
          stroke: p.ink,
          strokeWidth: 3.1,
        },
      },
      {
        tag: 'path',
        attrs: {
          d: 'M19 5v9M32 5v9M45 5v9',
          fill: 'none',
          stroke: p.accent,
          strokeWidth: 3.4,
          strokeLinecap: 'round',
        },
      },
      {
        tag: 'path',
        attrs: {
          d: 'M19 46V24L32 36L45 24V46',
          fill: 'none',
          stroke: p.ink,
          strokeWidth: 4.0,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        },
      }
    );
  } else if (arch === 'blueprint') {
    elements.push(
      {
        tag: 'rect',
        attrs: {
          x: 7,
          y: 7,
          width: 50,
          height: 50,
          fill: '#38bdf8',
          fillOpacity: 0.14,
          stroke: '#93c5fd',
          strokeWidth: 3.0,
        },
      },
      {
        tag: 'path',
        attrs: {
          d: 'M4 15h6M15 4v6M54 15h6M49 4v6M4 49h6M15 54v6M54 49h6M49 54v6',
          fill: 'none',
          stroke: '#38bdf8',
          strokeWidth: 2.0,
        },
      },
      {
        tag: 'path',
        attrs: {
          d: 'M19 44V21L32 34L45 21V44',
          fill: 'none',
          stroke: '#f0f7ff',
          strokeWidth: 3.9,
          strokeLinecap: 'square',
          strokeLinejoin: 'miter',
        },
      }
    );
  } else if (arch === 'editorial') {
    if (theme.id === 'typewriter') {
      elements.push(
        {
          tag: 'circle',
          attrs: {
            cx: 32,
            cy: 32,
            r: 25,
            fill: p.accent,
            fillOpacity: 0.1,
            stroke: p.ink,
            strokeWidth: 3.2,
          },
        },
        {
          tag: 'circle',
          attrs: {
            cx: 32,
            cy: 32,
            r: 20,
            fill: 'none',
            stroke: p.inkMuted,
            strokeWidth: 1.4,
          },
        },
        {
          tag: 'path',
          attrs: {
            d: 'M20 42V22L32 34L44 22V42',
            fill: 'none',
            stroke: p.ink,
            strokeWidth: 3.9,
            strokeLinecap: 'butt',
            strokeLinejoin: 'miter',
          },
        },
        { tag: 'circle', attrs: { cx: 32, cy: 45, r: 2.3, fill: '#991b1b' } }
      );
    } else {
      const rx = theme.id === 'scroll' ? 6 : 0;
      const seal = theme.id === 'scroll' ? '#a82c1c' : p.ink;
      elements.push(
        {
          tag: 'rect',
          attrs: {
            x: 7,
            y: 7,
            width: 50,
            height: 50,
            rx,
            fill: seal,
            fillOpacity: theme.id === 'scroll' ? 0.1 : 0.08,
            stroke: seal,
            strokeWidth: 3.2,
          },
        },
        {
          tag: 'rect',
          attrs: {
            x: 12,
            y: 12,
            width: 40,
            height: 40,
            rx: rx > 2 ? rx - 2 : 0,
            fill: 'none',
            stroke: seal,
            strokeOpacity: 0.5,
            strokeWidth: 1.4,
          },
        },
        {
          tag: 'path',
          attrs: {
            d: 'M19 44V21L32 34L45 21V44',
            fill: 'none',
            stroke: seal,
            strokeWidth: 4.0,
            strokeLinecap: 'butt',
            strokeLinejoin: 'miter',
          },
        }
      );
    }
  } else {
    // Minimalist core themes (素白 / 宣纸 / 雾灰 / 曜石): refined linear frame with accent wash & fountain nib
    elements.push(
      {
        tag: 'rect',
        attrs: {
          x: 6,
          y: 6,
          width: 52,
          height: 52,
          rx: 15,
          fill: p.accent,
          fillOpacity: 0.12,
          stroke: p.ink,
          strokeWidth: 3.3,
        },
      },
      {
        tag: 'path',
        attrs: {
          d: 'M19 43V21L32 33.5L45 21V43',
          fill: 'none',
          stroke: p.ink,
          strokeWidth: 4.1,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        },
      },
      {
        tag: 'path',
        attrs: {
          d: 'M32 38.5L35.4 42.5L32 46.5L28.6 42.5Z',
          fill: p.accent,
          fillOpacity: 0.92,
        },
      }
    );
  }

  return {
    viewBox: '0 0 64 64',
    shapeRendering: linear.shapeRendering,
    elements,
  };
}

function escapeXmlAttr(value: string | number): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function toSvgAttrName(key: string): string {
  return key.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`);
}

/**
 * Pure SVG string generator for the active style's BrandMark (used for dynamic <link rel="icon">
 * favicon updates and deterministic unit tests).
 */
export function buildBrandMarkSvgMarkup(themeId?: ThemeId | string): string {
  const spec = buildBrandMarkSpec(themeId);
  const extraAttrs = spec.shapeRendering
    ? ` shape-rendering="${spec.shapeRendering}"`
    : '';
  const inner = spec.elements
    .map((el) => {
      const attrs = Object.entries(el.attrs)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => `${toSvgAttrName(k)}="${escapeXmlAttr(v as string | number)}"`)
        .join(' ');
      return `<${el.tag}${attrs ? ` ${attrs}` : ''} />`;
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${spec.viewBox}" fill="none"${extraAttrs}>${inner}</svg>`;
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
  isStructuredConfig: boolean,
  fileName?: string
): NormalizedFileIconKind {
  if (resolvedKind === 'docx') return 'docx';
  if (resolvedKind === 'sheet') return 'sheet';
  if (resolvedKind === 'epub') return 'epub';
  if (resolvedKind === 'todo') return 'todo';
  if (resolvedKind === 'diary') return 'diary';
  if (resolvedKind === 'daily') return 'daily';
  if (resolvedKind === 'launch') return 'launch';
  if (resolvedKind === 'dxf') return 'dxf';
  if (resolvedKind === 'app') {
    const lower = (fileName || '').trim().toLowerCase();
    if (lower.endsWith('.apk')) return 'apk';
    if (lower.endsWith('.ipa')) return 'ipa';
    return 'app';
  }
  if (resolvedKind === 'pdf') return 'pdf';
  if (resolvedKind === 'image') return 'image';
  if (isStructuredConfig) return 'config';
  return 'markdown';
}

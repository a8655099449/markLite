import { getThemeById } from '../constants/themes';
import type { DocKind, ThemeArchetype, ThemeConfig, ThemeId } from '../types/editor';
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
 * Restrained, desaturated linear ink accents per file kind.
 * Tuned for calm visual legibility without bright saturated blocks.
 */
const LIGHT_KIND_INK: Record<
  'markdown' | 'docx' | 'sheet' | 'epub' | 'pdf' | 'image' | 'config',
  { glyph: string; subtle: string }
> = {
  markdown: { glyph: '#4b749f', subtle: '#8fa9c4' },
  docx: { glyph: '#526fa3', subtle: '#93a6c9' },
  sheet: { glyph: '#4a856b', subtle: '#8eb8a5' },
  epub: { glyph: '#9a7343', subtle: '#c7ae8d' },
  pdf: { glyph: '#a35b5b', subtle: '#cca0a0' },
  image: { glyph: '#498084', subtle: '#8db4b7' },
  config: { glyph: '#64748b', subtle: '#94a3b8' },
};

const DARK_KIND_INK: Record<
  'markdown' | 'docx' | 'sheet' | 'epub' | 'pdf' | 'image' | 'config',
  { glyph: string; subtle: string }
> = {
  markdown: { glyph: '#7ea6cf', subtle: '#5b7ea3' },
  docx: { glyph: '#85a1d4', subtle: '#6079a8' },
  sheet: { glyph: '#78b498', subtle: '#558770' },
  epub: { glyph: '#caa26e', subtle: '#997a52' },
  pdf: { glyph: '#d48989', subtle: '#a36565' },
  image: { glyph: '#7ab2b6', subtle: '#58868a' },
  config: { glyph: '#94a3b8', subtle: '#64748b' },
};

export type NormalizedFileIconKind = keyof typeof LIGHT_KIND_INK;

export function resolveStyledFileColors(
  kind: NormalizedFileIconKind,
  theme: ThemeConfig
): StyledFileColors {
  const { palette: p, style } = theme;
  const semantic = theme.isDark ? DARK_KIND_INK[kind] : LIGHT_KIND_INK[kind];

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
      base: '#111111',
      fold: '#525252',
      glyph: '#111111',
      outline: '#111111',
      shadow: '#111111',
    };
  }

  if (theme.id === 'blueprint') {
    return {
      base: '#93c5fd',
      fold: '#38bdf8',
      glyph: '#e0f2fe',
      outline: '#93c5fd',
      shadow: '#062038',
    };
  }

  if (style.archetype === 'terminal') {
    return {
      base: p.ink,
      fold: p.strong,
      glyph: p.ink,
      outline: p.strong,
      shadow: p.accent,
    };
  }

  if (theme.id === 'scroll') {
    return {
      base: '#8c3b2b',
      fold: '#b57b6c',
      glyph: '#8c3b2b',
      outline: p.inkMuted,
      shadow: p.strong,
    };
  }

  return {
    base: semantic.glyph,
    fold: semantic.subtle,
    glyph: semantic.glyph,
    outline: p.inkMuted,
    shadow: p.strong,
  };
}

export interface BrandMarkSpec {
  viewBox: string;
  shapeRendering?: 'crispEdges' | 'geometricPrecision';
  elements: SvgPrimitive[];
}

interface BrandFrameProfile {
  kind: 'rounded' | 'chamfer' | 'double' | 'sharp';
  rx: number;
  strokeWidth: number;
  mStrokeWidth: number;
}

const BRAND_FRAME_BY_ARCHETYPE: Record<ThemeArchetype, BrandFrameProfile> = {
  minimal: { kind: 'rounded', rx: 14, strokeWidth: 3.4, mStrokeWidth: 4.2 },
  editorial: { kind: 'double', rx: 4, strokeWidth: 3.1, mStrokeWidth: 3.9 },
  blueprint: { kind: 'double', rx: 0, strokeWidth: 3.0, mStrokeWidth: 3.8 },
  glass: { kind: 'rounded', rx: 16, strokeWidth: 3.1, mStrokeWidth: 3.9 },
  notebook: { kind: 'rounded', rx: 10, strokeWidth: 3.2, mStrokeWidth: 4.0 },
  clay: { kind: 'rounded', rx: 18, strokeWidth: 3.8, mStrokeWidth: 4.4 },
  candy: { kind: 'rounded', rx: 17, strokeWidth: 3.6, mStrokeWidth: 4.2 },
  toy: { kind: 'rounded', rx: 12, strokeWidth: 4.0, mStrokeWidth: 4.6 },
  cartoon: { kind: 'rounded', rx: 13, strokeWidth: 4.1, mStrokeWidth: 4.6 },
  cyber: { kind: 'chamfer', rx: 0, strokeWidth: 3.4, mStrokeWidth: 4.2 },
  synthwave: { kind: 'chamfer', rx: 0, strokeWidth: 3.3, mStrokeWidth: 4.1 },
  terminal: { kind: 'sharp', rx: 0, strokeWidth: 3.5, mStrokeWidth: 4.2 },
  pixel: { kind: 'sharp', rx: 0, strokeWidth: 4.0, mStrokeWidth: 4.6 },
  win98: { kind: 'sharp', rx: 0, strokeWidth: 3.6, mStrokeWidth: 4.2 },
};

/**
 * Builds a clean, understated linear SVG BrandMark spec harmonized with the active theme.
 * Zero heavy fills, zero drop shadows, zero neon blooms — pure architectural linework.
 */
export function buildBrandMarkSpec(themeId?: ThemeId | string): BrandMarkSpec {
  const theme = getThemeById(themeId);
  const { palette: p, style } = theme;
  const arch = style.archetype;
  const linear = getArchetypeLinearProfile(theme);
  const frame = BRAND_FRAME_BY_ARCHETYPE[arch] ?? BRAND_FRAME_BY_ARCHETYPE.minimal;
  const ink = p.ink;
  const accent = p.accent;
  const elements: SvgPrimitive[] = [];

  if (frame.kind === 'chamfer') {
    elements.push({
      tag: 'path',
      attrs: {
        d: 'M7 7H46L57 18V57H18L7 46V7Z',
        fill: 'none',
        stroke: ink,
        strokeWidth: frame.strokeWidth,
        strokeLinejoin: linear.linejoin,
      },
    });
  } else if (frame.kind === 'double') {
    const rx = theme.id === 'scroll' ? 6 : frame.rx;
    elements.push({
      tag: 'rect',
      attrs: {
        x: 7,
        y: 7,
        width: 50,
        height: 50,
        rx,
        fill: 'none',
        stroke: ink,
        strokeWidth: frame.strokeWidth,
      },
    });
    elements.push({
      tag: 'rect',
      attrs: {
        x: 12,
        y: 12,
        width: 40,
        height: 40,
        rx: rx > 2 ? rx - 2 : 0,
        fill: 'none',
        stroke: accent,
        strokeWidth: 1.5,
        strokeOpacity: 0.65,
      },
    });
  } else {
    const rx = style.radiusScale === 'none' ? 0 : frame.rx;
    elements.push({
      tag: 'rect',
      attrs: {
        x: 7,
        y: 7,
        width: 50,
        height: 50,
        rx,
        fill: 'none',
        stroke: ink,
        strokeWidth: frame.strokeWidth,
      },
    });
  }

  // Crisp linear geometric "M" monogram
  elements.push({
    tag: 'path',
    attrs: {
      d: 'M19 44V21L32 34L45 21V44',
      fill: 'none',
      stroke: ink,
      strokeWidth: frame.mStrokeWidth,
      strokeLinecap: linear.linecap,
      strokeLinejoin: linear.linejoin,
    },
  });

  // Understated linear fountain-nib / focal accent mark
  elements.push({
    tag: 'path',
    attrs: {
      d: 'M32 39.5L35 43L32 46.5L29 43Z',
      fill: 'none',
      stroke: accent,
      strokeWidth: 2.4,
      strokeLinejoin: linear.linejoin,
    },
  });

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

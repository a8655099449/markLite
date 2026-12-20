import { getThemeById } from '../constants/themes';
import type { ThemeArchetype, ThemeConfig, ThemeId } from '../types/editor';

export const STYLE_ICON_NAMES = [
  // Settings modal left navigation (5)
  'appearance',
  'editor',
  'storage',
  'sync',
  'about',
  // TopHeader persistent toolbar (10)
  'sidebar',
  'search',
  'plus',
  'preview',
  'source',
  'split',
  'history',
  'outline',
  'zen',
  'settings',
  // Sidebar workspace tree & footer (7)
  'folder',
  'folder-open',
  'folder-plus',
  'file-plus',
  'clock',
  'tag',
  'trash',
] as const;

export type StyleIconName = (typeof STYLE_ICON_NAMES)[number];

export type IconToneKey =
  | 'accent'
  | 'amber'
  | 'emerald'
  | 'sky'
  | 'violet'
  | 'rose'
  | 'orange'
  | 'indigo'
  | 'slate';

export type LucideIconNode = readonly (readonly [
  string,
  Record<string, string | number>,
])[];

export interface SvgPrimitive {
  tag: 'path' | 'rect' | 'circle' | 'ellipse' | 'line' | 'polyline' | 'polygon';
  attrs: Record<string, string | number | undefined>;
}

export interface StyleIconSpec {
  viewBox: string;
  shapeRendering?: 'crispEdges' | 'geometricPrecision';
  elements: SvgPrimitive[];
}

export interface ArchetypeLinearProfile {
  strokeWidth: number;
  linecap: 'round' | 'square' | 'butt';
  linejoin: 'round' | 'miter' | 'bevel';
  shapeRendering?: 'crispEdges' | 'geometricPrecision';
  activeFillOpacity: number;
}

/**
 * Restrained, editorial-grade linear stroke profiles across all 14 ThemeArchetypes.
 * Every archetype stays 100% understated monochrome/accent linear SVG (no rainbow fills,
 * no drop shadows, no neon blooms, no sticker halos), differing only in subtle stroke
 * weight, terminal cap/join geometry, and crisp-edge rendering.
 */
export const ARCHETYPE_LINEAR_PROFILES: Record<ThemeArchetype, ArchetypeLinearProfile> = {
  minimal: {
    strokeWidth: 1.6,
    linecap: 'round',
    linejoin: 'round',
    activeFillOpacity: 0.08,
  },
  editorial: {
    strokeWidth: 1.5,
    linecap: 'butt',
    linejoin: 'miter',
    activeFillOpacity: 0.06,
  },
  blueprint: {
    strokeWidth: 1.45,
    linecap: 'square',
    linejoin: 'miter',
    activeFillOpacity: 0.07,
  },
  glass: {
    strokeWidth: 1.48,
    linecap: 'round',
    linejoin: 'round',
    activeFillOpacity: 0.09,
  },
  notebook: {
    strokeWidth: 1.54,
    linecap: 'round',
    linejoin: 'round',
    activeFillOpacity: 0.07,
  },
  clay: {
    strokeWidth: 1.74,
    linecap: 'round',
    linejoin: 'round',
    activeFillOpacity: 0.09,
  },
  candy: {
    strokeWidth: 1.68,
    linecap: 'round',
    linejoin: 'round',
    activeFillOpacity: 0.09,
  },
  toy: {
    strokeWidth: 1.8,
    linecap: 'round',
    linejoin: 'round',
    activeFillOpacity: 0.08,
  },
  cartoon: {
    strokeWidth: 1.84,
    linecap: 'round',
    linejoin: 'round',
    activeFillOpacity: 0.08,
  },
  cyber: {
    strokeWidth: 1.62,
    linecap: 'square',
    linejoin: 'miter',
    activeFillOpacity: 0.09,
  },
  synthwave: {
    strokeWidth: 1.56,
    linecap: 'butt',
    linejoin: 'miter',
    activeFillOpacity: 0.09,
  },
  terminal: {
    strokeWidth: 1.66,
    linecap: 'square',
    linejoin: 'miter',
    activeFillOpacity: 0.07,
  },
  pixel: {
    strokeWidth: 1.76,
    linecap: 'square',
    linejoin: 'miter',
    shapeRendering: 'crispEdges',
    activeFillOpacity: 0.08,
  },
  win98: {
    strokeWidth: 1.64,
    linecap: 'square',
    linejoin: 'miter',
    shapeRendering: 'crispEdges',
    activeFillOpacity: 0.06,
  },
};

export function getArchetypeLinearProfile(theme: ThemeConfig): ArchetypeLinearProfile {
  return ARCHETYPE_LINEAR_PROFILES[theme.style.archetype] ?? ARCHETYPE_LINEAR_PROFILES.minimal;
}

interface CoreNodeDef {
  tag: SvgPrimitive['tag'];
  attrs: Record<string, string | number>;
  fillable?: boolean;
  secondary?: boolean;
}

/**
 * Clean, unified 24x24 linear SVG geometry for the 22 core UI slots.
 * All shapes are drawn cleanly for pure outline rendering with crisp optical balance.
 */
const CORE_GEOMETRY: Record<StyleIconName, CoreNodeDef[]> = {
  appearance: [
    {
      tag: 'path',
      attrs: {
        d: 'M12 2.75C6.9 2.75 2.75 6.9 2.75 12c0 5.1 4.05 9.25 9.15 9.25 1.65 0 2.6-1.05 2.6-2.3 0-.6-.2-1.1-.6-1.5-.35-.35-.55-.85-.55-1.35 0-1.05.85-1.9 1.9-1.9h2.25c2.1 0 3.75-1.65 3.75-3.75 0-4.3-4.1-7.7-9.25-7.7Z',
      },
      fillable: true,
    },
    { tag: 'circle', attrs: { cx: 7.5, cy: 11.2, r: 0.7 }, secondary: true },
    { tag: 'circle', attrs: { cx: 10.5, cy: 7.6, r: 0.7 }, secondary: true },
    { tag: 'circle', attrs: { cx: 14.9, cy: 8.0, r: 0.7 }, secondary: true },
    { tag: 'circle', attrs: { cx: 17.2, cy: 11.2, r: 0.7 }, secondary: true },
  ],
  editor: [
    {
      tag: 'path',
      attrs: {
        d: 'M16.8 3.6a2.3 2.3 0 0 1 3.3 3.3L8.2 18.8 3.5 20.5l1.7-4.7Z',
      },
      fillable: true,
    },
    { tag: 'path', attrs: { d: 'm14.2 6.2 3.3 3.3' } },
    { tag: 'path', attrs: { d: 'M12.5 20.5h8' } },
  ],
  storage: [
    {
      tag: 'path',
      attrs: {
        d: 'M3 6.5a2 2 0 0 1 2-2h4.2l2 2.3H19a2 2 0 0 1 2 2v8.7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z',
      },
      fillable: true,
    },
    { tag: 'path', attrs: { d: 'M3 10.2h18' } },
  ],
  sync: [
    {
      tag: 'path',
      attrs: {
        d: 'M6.8 18.5h10.7a4 4 0 0 0 .6-7.9A5.5 5.5 0 0 0 7.4 8.7 4.2 4.2 0 0 0 6.8 18.5Z',
      },
      fillable: true,
    },
    { tag: 'path', attrs: { d: 'M9.8 13.5 12 11.3l2.2 2.2' } },
    { tag: 'path', attrs: { d: 'M12 11.3v4.5' } },
  ],
  about: [
    { tag: 'circle', attrs: { cx: 12, cy: 12, r: 9.2 }, fillable: true },
    { tag: 'line', attrs: { x1: 12, y1: 11.2, x2: 12, y2: 16.5 } },
    { tag: 'circle', attrs: { cx: 12, cy: 8, r: 0.65 }, secondary: true },
  ],
  sidebar: [
    {
      tag: 'rect',
      attrs: { x: 3, y: 3.5, width: 18, height: 17, rx: 2.2 },
      fillable: true,
    },
    { tag: 'line', attrs: { x1: 9.2, y1: 3.5, x2: 9.2, y2: 20.5 } },
    { tag: 'line', attrs: { x1: 5.4, y1: 8, x2: 7, y2: 8 } },
    { tag: 'line', attrs: { x1: 5.4, y1: 11.5, x2: 7, y2: 11.5 } },
  ],
  search: [
    { tag: 'circle', attrs: { cx: 10.6, cy: 10.6, r: 6.8 }, fillable: true },
    { tag: 'line', attrs: { x1: 15.6, y1: 15.6, x2: 20.6, y2: 20.6 } },
  ],
  plus: [
    { tag: 'line', attrs: { x1: 12, y1: 4.5, x2: 12, y2: 19.5 } },
    { tag: 'line', attrs: { x1: 4.5, y1: 12, x2: 19.5, y2: 12 } },
  ],
  preview: [
    {
      tag: 'path',
      attrs: {
        d: 'M2.3 12C4.4 7.7 7.9 5.5 12 5.5S19.6 7.7 21.7 12c-2.1 4.3-5.6 6.5-9.7 6.5S4.4 16.3 2.3 12Z',
      },
      fillable: true,
    },
    { tag: 'circle', attrs: { cx: 12, cy: 12, r: 2.8 }, secondary: true },
  ],
  source: [
    { tag: 'polyline', attrs: { points: '8 7 3 12 8 17' } },
    { tag: 'polyline', attrs: { points: '16 7 21 12 16 17' } },
    { tag: 'line', attrs: { x1: 14.2, y1: 5.2, x2: 9.8, y2: 18.8 } },
  ],
  split: [
    {
      tag: 'rect',
      attrs: { x: 3, y: 3.5, width: 18, height: 17, rx: 2.2 },
      fillable: true,
    },
    { tag: 'line', attrs: { x1: 12, y1: 3.5, x2: 12, y2: 20.5 } },
  ],
  history: [
    { tag: 'path', attrs: { d: 'M3.5 12a8.5 8.5 0 1 0 2.5-6L3.5 8.4' } },
    { tag: 'polyline', attrs: { points: '3.5 4.2 3.5 8.4 7.7 8.4' } },
    { tag: 'polyline', attrs: { points: '12 7.5 12 12.2 15.2 14' } },
  ],
  outline: [
    { tag: 'line', attrs: { x1: 9.5, y1: 6.5, x2: 20, y2: 6.5 } },
    { tag: 'line', attrs: { x1: 12, y1: 12, x2: 20, y2: 12 } },
    { tag: 'line', attrs: { x1: 12, y1: 17.5, x2: 20, y2: 17.5 } },
    { tag: 'circle', attrs: { cx: 5.5, cy: 6.5, r: 1 }, secondary: true },
    { tag: 'circle', attrs: { cx: 8, cy: 12, r: 0.9 }, secondary: true },
    { tag: 'circle', attrs: { cx: 8, cy: 17.5, r: 0.9 }, secondary: true },
  ],
  zen: [
    { tag: 'polyline', attrs: { points: '4 9 4 4 9 4' } },
    { tag: 'polyline', attrs: { points: '15 4 20 4 20 9' } },
    { tag: 'polyline', attrs: { points: '20 15 20 20 15 20' } },
    { tag: 'polyline', attrs: { points: '9 20 4 20 4 15' } },
    { tag: 'circle', attrs: { cx: 12, cy: 12, r: 2.1 }, fillable: true },
  ],
  settings: [
    {
      tag: 'path',
      attrs: {
        d: 'M12 2.8l1.6.3.6 2.1a6.9 6.9 0 0 1 1.9.8l1.9-1 2.2 2.2-1 1.9c.3.6.6 1.2.8 1.9l2.1.6v3.1l-2.1.6a6.9 6.9 0 0 1-.8 1.9l1 1.9-2.2 2.2-1.9-1a6.9 6.9 0 0 1-1.9.8l-.6 2.1h-3.1l-.6-2.1a6.9 6.9 0 0 1-1.9-.8l-1.9 1-2.2-2.2 1-1.9a6.9 6.9 0 0 1-.8-1.9l-2.1-.6v-3.1l2.1-.6a6.9 6.9 0 0 1 .8-1.9l-1-1.9L6 5l1.9 1a6.9 6.9 0 0 1 1.9-.8l.6-2.1Z',
      },
      fillable: true,
    },
    { tag: 'circle', attrs: { cx: 12, cy: 12, r: 3 }, secondary: true },
  ],
  folder: [
    {
      tag: 'path',
      attrs: {
        d: 'M3 6.5a2 2 0 0 1 2-2h4.2l2 2.3H19a2 2 0 0 1 2 2v8.7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z',
      },
      fillable: true,
    },
  ],
  'folder-open': [
    {
      tag: 'path',
      attrs: {
        d: 'M6 14l1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2',
      },
      fillable: true,
    },
  ],
  'folder-plus': [
    {
      tag: 'path',
      attrs: {
        d: 'M3 6.5a2 2 0 0 1 2-2h4.2l2 2.3H19a2 2 0 0 1 2 2v8.7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z',
      },
      fillable: true,
    },
    { tag: 'line', attrs: { x1: 12, y1: 10.5, x2: 12, y2: 16.5 } },
    { tag: 'line', attrs: { x1: 9, y1: 13.5, x2: 15, y2: 13.5 } },
  ],
  'file-plus': [
    {
      tag: 'path',
      attrs: {
        d: 'M6 3h8l5 5v12a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 20V4.5A1.5 1.5 0 0 1 6 3Z',
      },
      fillable: true,
    },
    { tag: 'polyline', attrs: { points: '14 3 14 8 19 8' } },
    { tag: 'line', attrs: { x1: 12, y1: 11.5, x2: 12, y2: 17.5 } },
    { tag: 'line', attrs: { x1: 9, y1: 14.5, x2: 15, y2: 14.5 } },
  ],
  clock: [
    { tag: 'circle', attrs: { cx: 12, cy: 12, r: 9 }, fillable: true },
    { tag: 'polyline', attrs: { points: '12 7 12 12 15.8 14' } },
  ],
  tag: [
    { tag: 'line', attrs: { x1: 4.5, y1: 9, x2: 19.5, y2: 9 } },
    { tag: 'line', attrs: { x1: 4.5, y1: 15, x2: 19.5, y2: 15 } },
    { tag: 'line', attrs: { x1: 10, y1: 4, x2: 8, y2: 20 } },
    { tag: 'line', attrs: { x1: 16, y1: 4, x2: 14, y2: 20 } },
  ],
  trash: [
    { tag: 'line', attrs: { x1: 4, y1: 6.5, x2: 20, y2: 6.5 } },
    { tag: 'path', attrs: { d: 'M9 6.5V4.5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2' } },
    {
      tag: 'path',
      attrs: { d: 'M6 6.5 7 19.5a1.5 1.5 0 0 0 1.5 1.5h7a1.5 1.5 0 0 0 1.5-1.5l1-13' },
      fillable: true,
    },
    { tag: 'line', attrs: { x1: 10.2, y1: 10.5, x2: 10.2, y2: 17 } },
    { tag: 'line', attrs: { x1: 13.8, y1: 10.5, x2: 13.8, y2: 17 } },
  ],
};

function isNodeFillable(tag: string, attrs: Record<string, string | number>): boolean {
  if (tag === 'rect' || tag === 'circle' || tag === 'ellipse' || tag === 'polygon') {
    return true;
  }
  if (tag === 'path' && typeof attrs.d === 'string') {
    return /[zZ]\s*$/.test(attrs.d.trim());
  }
  return false;
}

function normalizeLucideNodes(nodes: LucideIconNode): CoreNodeDef[] {
  return nodes
    .filter(
      ([tag]) =>
        tag === 'path' ||
        tag === 'rect' ||
        tag === 'circle' ||
        tag === 'ellipse' ||
        tag === 'line' ||
        tag === 'polyline' ||
        tag === 'polygon'
    )
    .map(([tag, attrs]) => {
      const cleanAttrs: Record<string, string | number> = {};
      for (const [k, v] of Object.entries(attrs)) {
        if (k !== 'key') cleanAttrs[k] = v;
      }
      return {
        tag: tag as SvgPrimitive['tag'],
        attrs: cleanAttrs,
        fillable: isNodeFillable(tag, cleanAttrs),
      };
    });
}

function renderLinearNodes(
  nodes: CoreNodeDef[],
  theme: ThemeConfig,
  active: boolean
): StyleIconSpec {
  const profile = getArchetypeLinearProfile(theme);
  const stroke = active ? theme.palette.accent : 'currentColor';
  const elements: SvgPrimitive[] = nodes.map((n) => {
    const applyActiveWash = active && Boolean(n.fillable) && !n.secondary;
    return {
      tag: n.tag,
      attrs: {
        ...n.attrs,
        fill: applyActiveWash ? theme.palette.accent : 'none',
        fillOpacity: applyActiveWash ? profile.activeFillOpacity : undefined,
        stroke,
        strokeWidth: profile.strokeWidth,
        strokeLinecap: profile.linecap,
        strokeLinejoin: profile.linejoin,
      },
    };
  });

  return {
    viewBox: '0 0 24 24',
    shapeRendering: profile.shapeRendering,
    elements,
  };
}

/**
 * Builds the restrained linear SVG spec for any of the 22 core UI icon slots.
 */
export function buildStyleIconSpec(
  name: StyleIconName,
  themeId: ThemeId,
  active = false
): StyleIconSpec {
  const theme = getThemeById(themeId);
  return renderLinearNodes(CORE_GEOMETRY[name], theme, active);
}

/**
 * Universal transformer that renders ANY Lucide icon's raw 24x24 `iconNode` geometry
 * using the active theme's restrained linear stroke profile.
 */
export function adaptLucideNodesToSpec(
  nodes: LucideIconNode,
  themeId: ThemeId,
  _toneKey: IconToneKey = 'accent',
  active = false,
  _isFolder = false
): StyleIconSpec {
  const theme = getThemeById(themeId);
  return renderLinearNodes(normalizeLucideNodes(nodes), theme, active);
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

export function serializeStyleIconSpec(spec: StyleIconSpec): string {
  const srAttr = spec.shapeRendering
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
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${spec.viewBox}" fill="none"${srAttr}>${inner}</svg>`;
}

export function buildStyleIconSvgMarkup(
  name: StyleIconName,
  themeId: ThemeId,
  active = false
): string {
  return serializeStyleIconSpec(buildStyleIconSpec(name, themeId, active));
}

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
  fillOpacity: number;
  activeFillOpacity: number;
}

/**
 * Refined linear stroke profiles across all 14 ThemeArchetypes.
 * Preserves each archetype's unmistakable stroke geometry, warmth, and visual craft
 * while keeping every icon a crisp, understated, multi-color linear SVG
 * (no heavy offset shadows, no thick white sticker halos, no clunky 3D blocks).
 */
export const ARCHETYPE_LINEAR_PROFILES: Record<ThemeArchetype, ArchetypeLinearProfile> = {
  minimal: {
    strokeWidth: 1.6,
    linecap: 'round',
    linejoin: 'round',
    fillOpacity: 0.12,
    activeFillOpacity: 0.2,
  },
  editorial: {
    strokeWidth: 1.52,
    linecap: 'butt',
    linejoin: 'miter',
    fillOpacity: 0.1,
    activeFillOpacity: 0.18,
  },
  blueprint: {
    strokeWidth: 1.45,
    linecap: 'square',
    linejoin: 'miter',
    fillOpacity: 0.14,
    activeFillOpacity: 0.24,
  },
  glass: {
    strokeWidth: 1.5,
    linecap: 'round',
    linejoin: 'round',
    fillOpacity: 0.18,
    activeFillOpacity: 0.26,
  },
  notebook: {
    strokeWidth: 1.55,
    linecap: 'round',
    linejoin: 'round',
    fillOpacity: 0.16,
    activeFillOpacity: 0.24,
  },
  clay: {
    strokeWidth: 1.74,
    linecap: 'round',
    linejoin: 'round',
    fillOpacity: 0.2,
    activeFillOpacity: 0.3,
  },
  candy: {
    strokeWidth: 1.7,
    linecap: 'round',
    linejoin: 'round',
    fillOpacity: 0.2,
    activeFillOpacity: 0.3,
  },
  toy: {
    strokeWidth: 1.8,
    linecap: 'round',
    linejoin: 'round',
    fillOpacity: 0.2,
    activeFillOpacity: 0.3,
  },
  cartoon: {
    strokeWidth: 1.82,
    linecap: 'round',
    linejoin: 'round',
    fillOpacity: 0.22,
    activeFillOpacity: 0.32,
  },
  cyber: {
    strokeWidth: 1.62,
    linecap: 'square',
    linejoin: 'miter',
    fillOpacity: 0.14,
    activeFillOpacity: 0.24,
  },
  synthwave: {
    strokeWidth: 1.58,
    linecap: 'butt',
    linejoin: 'miter',
    fillOpacity: 0.16,
    activeFillOpacity: 0.26,
  },
  terminal: {
    strokeWidth: 1.65,
    linecap: 'square',
    linejoin: 'miter',
    fillOpacity: 0.12,
    activeFillOpacity: 0.22,
  },
  pixel: {
    strokeWidth: 1.75,
    linecap: 'square',
    linejoin: 'miter',
    shapeRendering: 'crispEdges',
    fillOpacity: 0.2,
    activeFillOpacity: 0.3,
  },
  win98: {
    strokeWidth: 1.65,
    linecap: 'square',
    linejoin: 'miter',
    shapeRendering: 'crispEdges',
    fillOpacity: 0.22,
    activeFillOpacity: 0.3,
  },
};

export function getArchetypeLinearProfile(theme: ThemeConfig): ArchetypeLinearProfile {
  return ARCHETYPE_LINEAR_PROFILES[theme.style.archetype] ?? ARCHETYPE_LINEAR_PROFILES.minimal;
}

interface RefinedToneSwatch {
  /** Refined light-mode linear stroke & tint */
  lightStroke: string;
  lightWash: string;
  /** Luminous, non-glaring dark-mode linear stroke & tint */
  darkStroke: string;
  darkWash: string;
  /** Playful pastel/pop wash for clay / candy / cartoon / toy */
  pastelWash: string;
  /** Classic Win98 heritage tint */
  win: string;
  /** Crisp cyber / synthwave tech accent */
  cyber: string;
}

/**
 * Curated, harmonious semantic tone swatches.
 * Gives every UI icon calm, distinctive multi-color life without harsh oversaturation.
 */
const REFINED_TONES: Record<IconToneKey, RefinedToneSwatch> = {
  accent: {
    lightStroke: '#3b6ea5',
    lightWash: '#60a5fa',
    darkStroke: '#7db4f0',
    darkWash: '#60a5fa',
    pastelWash: '#93c5fd',
    win: '#006680',
    cyber: '#38bdf8',
  },
  amber: {
    lightStroke: '#b7791f',
    lightWash: '#f59e0b',
    darkStroke: '#e6b45c',
    darkWash: '#f59e0b',
    pastelWash: '#fcd34d',
    win: '#c89b1e',
    cyber: '#fbbf24',
  },
  emerald: {
    lightStroke: '#1e8a64',
    lightWash: '#10b981',
    darkStroke: '#5cc8a1',
    darkWash: '#34d399',
    pastelWash: '#6ee7b7',
    win: '#1e7f54',
    cyber: '#34d399',
  },
  sky: {
    lightStroke: '#1d7aa8',
    lightWash: '#0ea5e9',
    darkStroke: '#63bce6',
    darkWash: '#38bdf8',
    pastelWash: '#7dd3fc',
    win: '#007c8c',
    cyber: '#22d3ee',
  },
  violet: {
    lightStroke: '#6d54b8',
    lightWash: '#8b5cf6',
    darkStroke: '#a993e8',
    darkWash: '#a78bfa',
    pastelWash: '#c4b5fd',
    win: '#6b3fa0',
    cyber: '#c084fc',
  },
  rose: {
    lightStroke: '#c24d66',
    lightWash: '#f43f5e',
    darkStroke: '#e68398',
    darkWash: '#fb7185',
    pastelWash: '#fda4af',
    win: '#b03a48',
    cyber: '#f472b6',
  },
  orange: {
    lightStroke: '#c46528',
    lightWash: '#f97316',
    darkStroke: '#e89b66',
    darkWash: '#fb923c',
    pastelWash: '#fdba74',
    win: '#c46820',
    cyber: '#fb923c',
  },
  indigo: {
    lightStroke: '#4c5bb8',
    lightWash: '#6366f1',
    darkStroke: '#8d9ae6',
    darkWash: '#818cf8',
    pastelWash: '#a5b4fc',
    win: '#000080',
    cyber: '#818cf8',
  },
  slate: {
    lightStroke: '#526075',
    lightWash: '#64748b',
    darkStroke: '#94a3b8',
    darkWash: '#94a3b8',
    pastelWash: '#94a3b8',
    win: '#555d66',
    cyber: '#94a3b8',
  },
};

const CORE_ICON_TONE: Record<StyleIconName, IconToneKey> = {
  appearance: 'rose',
  editor: 'orange',
  storage: 'amber',
  sync: 'sky',
  about: 'indigo',
  sidebar: 'indigo',
  search: 'sky',
  plus: 'emerald',
  preview: 'sky',
  source: 'violet',
  split: 'indigo',
  history: 'orange',
  outline: 'emerald',
  zen: 'violet',
  settings: 'slate',
  folder: 'amber',
  'folder-open': 'amber',
  'folder-plus': 'amber',
  'file-plus': 'emerald',
  clock: 'orange',
  tag: 'rose',
  trash: 'rose',
};

interface CoreNodeDef {
  tag: SvgPrimitive['tag'];
  attrs: Record<string, string | number>;
  fillable?: boolean;
  /** Detail/accent stroke rendered in semantic tone (creating refined two-tone/multi-color linear icons) */
  accent?: boolean;
  /** Optional override semantic tone for multi-color details (e.g., palette paint dots, folder+ emerald plus) */
  detailTone?: IconToneKey;
}

/**
 * Clean, balanced 24x24 linear SVG geometry for the 22 core UI slots.
 * Each icon pairs a crisp primary linear contour with subtle duotone/multi-color accents
 * so icons stay airy and understated while retaining clear semantic color and charm.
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
    { tag: 'circle', attrs: { cx: 7.5, cy: 11.2, r: 0.85 }, accent: true, detailTone: 'rose' },
    { tag: 'circle', attrs: { cx: 10.5, cy: 7.6, r: 0.85 }, accent: true, detailTone: 'amber' },
    { tag: 'circle', attrs: { cx: 14.9, cy: 8.0, r: 0.85 }, accent: true, detailTone: 'emerald' },
    { tag: 'circle', attrs: { cx: 17.2, cy: 11.2, r: 0.85 }, accent: true, detailTone: 'sky' },
  ],
  editor: [
    {
      tag: 'path',
      attrs: {
        d: 'M16.8 3.6a2.3 2.3 0 0 1 3.3 3.3L8.2 18.8 3.5 20.5l1.7-4.7Z',
      },
      fillable: true,
    },
    { tag: 'path', attrs: { d: 'm14.2 6.2 3.3 3.3' }, accent: true, detailTone: 'orange' },
    { tag: 'path', attrs: { d: 'M12.5 20.5h8' }, accent: true, detailTone: 'amber' },
  ],
  storage: [
    {
      tag: 'path',
      attrs: {
        d: 'M3 6.5a2 2 0 0 1 2-2h4.2l2 2.3H19a2 2 0 0 1 2 2v8.7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z',
      },
      fillable: true,
    },
    { tag: 'path', attrs: { d: 'M3 10.2h18' }, accent: true, detailTone: 'amber' },
  ],
  sync: [
    {
      tag: 'path',
      attrs: {
        d: 'M6.8 18.5h10.7a4 4 0 0 0 .6-7.9A5.5 5.5 0 0 0 7.4 8.7 4.2 4.2 0 0 0 6.8 18.5Z',
      },
      fillable: true,
    },
    { tag: 'path', attrs: { d: 'M9.8 13.5 12 11.3l2.2 2.2' }, accent: true, detailTone: 'sky' },
    { tag: 'path', attrs: { d: 'M12 11.3v4.5' }, accent: true, detailTone: 'sky' },
  ],
  about: [
    { tag: 'circle', attrs: { cx: 12, cy: 12, r: 9.2 }, fillable: true },
    { tag: 'line', attrs: { x1: 12, y1: 11.2, x2: 12, y2: 16.5 }, accent: true, detailTone: 'indigo' },
    { tag: 'circle', attrs: { cx: 12, cy: 8, r: 0.7 }, accent: true, detailTone: 'indigo' },
  ],
  sidebar: [
    {
      tag: 'rect',
      attrs: { x: 3, y: 3.5, width: 18, height: 17, rx: 2.2 },
      fillable: true,
    },
    { tag: 'line', attrs: { x1: 9.2, y1: 3.5, x2: 9.2, y2: 20.5 }, accent: true, detailTone: 'indigo' },
    { tag: 'line', attrs: { x1: 5.4, y1: 8, x2: 7, y2: 8 }, accent: true, detailTone: 'indigo' },
    { tag: 'line', attrs: { x1: 5.4, y1: 11.5, x2: 7, y2: 11.5 }, accent: true, detailTone: 'indigo' },
  ],
  search: [
    { tag: 'circle', attrs: { cx: 10.6, cy: 10.6, r: 6.8 }, fillable: true },
    { tag: 'line', attrs: { x1: 15.6, y1: 15.6, x2: 20.6, y2: 20.6 }, accent: true, detailTone: 'sky' },
  ],
  plus: [
    { tag: 'line', attrs: { x1: 12, y1: 4.5, x2: 12, y2: 19.5 }, accent: true, detailTone: 'emerald' },
    { tag: 'line', attrs: { x1: 4.5, y1: 12, x2: 19.5, y2: 12 }, accent: true, detailTone: 'emerald' },
  ],
  preview: [
    {
      tag: 'path',
      attrs: {
        d: 'M2.3 12C4.4 7.7 7.9 5.5 12 5.5S19.6 7.7 21.7 12c-2.1 4.3-5.6 6.5-9.7 6.5S4.4 16.3 2.3 12Z',
      },
      fillable: true,
    },
    { tag: 'circle', attrs: { cx: 12, cy: 12, r: 2.8 }, accent: true, detailTone: 'sky' },
  ],
  source: [
    { tag: 'polyline', attrs: { points: '8 7 3 12 8 17' } },
    { tag: 'polyline', attrs: { points: '16 7 21 12 16 17' } },
    { tag: 'line', attrs: { x1: 14.2, y1: 5.2, x2: 9.8, y2: 18.8 }, accent: true, detailTone: 'violet' },
  ],
  split: [
    {
      tag: 'rect',
      attrs: { x: 3, y: 3.5, width: 18, height: 17, rx: 2.2 },
      fillable: true,
    },
    { tag: 'line', attrs: { x1: 12, y1: 3.5, x2: 12, y2: 20.5 }, accent: true, detailTone: 'indigo' },
  ],
  history: [
    { tag: 'path', attrs: { d: 'M3.5 12a8.5 8.5 0 1 0 2.5-6L3.5 8.4' } },
    { tag: 'polyline', attrs: { points: '3.5 4.2 3.5 8.4 7.7 8.4' } },
    { tag: 'polyline', attrs: { points: '12 7.5 12 12.2 15.2 14' }, accent: true, detailTone: 'orange' },
  ],
  outline: [
    { tag: 'line', attrs: { x1: 9.5, y1: 6.5, x2: 20, y2: 6.5 } },
    { tag: 'line', attrs: { x1: 12, y1: 12, x2: 20, y2: 12 } },
    { tag: 'line', attrs: { x1: 12, y1: 17.5, x2: 20, y2: 17.5 } },
    { tag: 'circle', attrs: { cx: 5.5, cy: 6.5, r: 1 }, accent: true, detailTone: 'emerald' },
    { tag: 'circle', attrs: { cx: 8, cy: 12, r: 0.9 }, accent: true, detailTone: 'sky' },
    { tag: 'circle', attrs: { cx: 8, cy: 17.5, r: 0.9 }, accent: true, detailTone: 'indigo' },
  ],
  zen: [
    { tag: 'polyline', attrs: { points: '4 9 4 4 9 4' } },
    { tag: 'polyline', attrs: { points: '15 4 20 4 20 9' } },
    { tag: 'polyline', attrs: { points: '20 15 20 20 15 20' } },
    { tag: 'polyline', attrs: { points: '9 20 4 20 4 15' } },
    { tag: 'circle', attrs: { cx: 12, cy: 12, r: 2.2 }, fillable: true, accent: true, detailTone: 'violet' },
  ],
  settings: [
    {
      tag: 'path',
      attrs: {
        d: 'M12 2.8l1.6.3.6 2.1a6.9 6.9 0 0 1 1.9.8l1.9-1 2.2 2.2-1 1.9c.3.6.6 1.2.8 1.9l2.1.6v3.1l-2.1.6a6.9 6.9 0 0 1-.8 1.9l1 1.9-2.2 2.2-1.9-1a6.9 6.9 0 0 1-1.9.8l-.6 2.1h-3.1l-.6-2.1a6.9 6.9 0 0 1-1.9-.8l-1.9 1-2.2-2.2 1-1.9a6.9 6.9 0 0 1-.8-1.9l-2.1-.6v-3.1l2.1-.6a6.9 6.9 0 0 1 .8-1.9l-1-1.9L6 5l1.9 1a6.9 6.9 0 0 1 1.9-.8l.6-2.1Z',
      },
      fillable: true,
    },
    { tag: 'circle', attrs: { cx: 12, cy: 12, r: 3 }, accent: true, detailTone: 'accent' },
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
    { tag: 'line', attrs: { x1: 12, y1: 10.5, x2: 12, y2: 16.5 }, accent: true, detailTone: 'emerald' },
    { tag: 'line', attrs: { x1: 9, y1: 13.5, x2: 15, y2: 13.5 }, accent: true, detailTone: 'emerald' },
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
    { tag: 'line', attrs: { x1: 12, y1: 11.5, x2: 12, y2: 17.5 }, accent: true, detailTone: 'emerald' },
    { tag: 'line', attrs: { x1: 9, y1: 14.5, x2: 15, y2: 14.5 }, accent: true, detailTone: 'emerald' },
  ],
  clock: [
    { tag: 'circle', attrs: { cx: 12, cy: 12, r: 9 }, fillable: true },
    { tag: 'polyline', attrs: { points: '12 7 12 12 15.8 14' }, accent: true, detailTone: 'orange' },
  ],
  tag: [
    { tag: 'line', attrs: { x1: 4.5, y1: 9, x2: 19.5, y2: 9 } },
    { tag: 'line', attrs: { x1: 4.5, y1: 15, x2: 19.5, y2: 15 } },
    { tag: 'line', attrs: { x1: 10, y1: 4, x2: 8, y2: 20 }, accent: true, detailTone: 'rose' },
    { tag: 'line', attrs: { x1: 16, y1: 4, x2: 14, y2: 20 }, accent: true, detailTone: 'rose' },
  ],
  trash: [
    { tag: 'line', attrs: { x1: 4, y1: 6.5, x2: 20, y2: 6.5 } },
    { tag: 'path', attrs: { d: 'M9 6.5V4.5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2' } },
    {
      tag: 'path',
      attrs: { d: 'M6 6.5 7 19.5a1.5 1.5 0 0 0 1.5 1.5h7a1.5 1.5 0 0 0 1.5-1.5l1-13' },
      fillable: true,
    },
    { tag: 'line', attrs: { x1: 10.2, y1: 10.5, x2: 10.2, y2: 17 }, accent: true, detailTone: 'rose' },
    { tag: 'line', attrs: { x1: 13.8, y1: 10.5, x2: 13.8, y2: 17 }, accent: true, detailTone: 'rose' },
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
  const normalized = nodes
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
    .map(([tag, attrs], idx, arr) => {
      const cleanAttrs: Record<string, string | number> = {};
      for (const [k, v] of Object.entries(attrs)) {
        if (k !== 'key') cleanAttrs[k] = v;
      }
      const fillable = isNodeFillable(tag, cleanAttrs);
      // Give secondary non-fillable detail lines in multi-primitive icons a subtle two-tone accent
      const accent = arr.length > 1 && idx > 0 && !fillable;
      return {
        tag: tag as SvgPrimitive['tag'],
        attrs: cleanAttrs,
        fillable,
        accent,
      };
    });
  return normalized;
}

interface ResolvedIconColors {
  primaryStroke: string;
  accentStroke: string;
  washFill: string;
  resolveDetailStroke: (detailTone?: IconToneKey) => string;
}

/**
 * Resolves harmonized multi-color / duotone linear colors tailored to each theme's
 * specific archetype and color mode (light/dark/monochrome-heritage).
 */
function resolveThemeLinearColors(
  theme: ThemeConfig,
  toneKey: IconToneKey,
  active: boolean,
  isFolder: boolean
): ResolvedIconColors {
  const arch = theme.style.archetype;
  const p = theme.palette;
  const tone = REFINED_TONES[toneKey];
  const baseToneStroke = theme.isDark ? tone.darkStroke : tone.lightStroke;
  const baseToneWash = theme.isDark ? tone.darkWash : tone.lightWash;

  const defaultDetail = (dt?: IconToneKey) => {
    if (!dt) return active ? p.accent : baseToneStroke;
    if (dt === 'accent') return p.accent;
    const sw = REFINED_TONES[dt];
    return theme.isDark ? sw.darkStroke : sw.lightStroke;
  };

  // 1. Authentic monochrome / single-ink heritage themes keep their iconic restrained ink
  if (theme.id === 'gameboy') {
    return {
      primaryStroke: '#0f380f',
      accentStroke: active ? '#0f380f' : '#306230',
      washFill: '#8bac0f',
      resolveDetailStroke: () => '#0f380f',
    };
  }
  if (theme.id === 'manga') {
    return {
      primaryStroke: '#111111',
      accentStroke: '#111111',
      washFill: '#a3a3a3',
      resolveDetailStroke: () => '#111111',
    };
  }
  if (arch === 'blueprint') {
    return {
      primaryStroke: active ? '#38bdf8' : '#dbeafe',
      accentStroke: '#38bdf8',
      washFill: '#38bdf8',
      resolveDetailStroke: () => '#38bdf8',
    };
  }
  if (arch === 'terminal') {
    return {
      primaryStroke: active ? p.accent : p.ink,
      accentStroke: p.strong,
      washFill: p.accent,
      resolveDetailStroke: () => p.strong,
    };
  }

  // 2. Classic Win98: heritage warm gold folders + classic teal/navy crisp lines
  if (arch === 'win98') {
    const winTone = isFolder ? '#b8860b' : active ? '#000080' : tone.win;
    return {
      primaryStroke: winTone,
      accentStroke: active ? '#000080' : tone.win,
      washFill: isFolder ? '#f5d033' : tone.lightWash,
      resolveDetailStroke: (dt) => (dt ? REFINED_TONES[dt].win : winTone),
    };
  }

  // 3. Pixel 8-bit: crisp stepped colorful linear icons
  if (arch === 'pixel') {
    const stroke = active ? p.accent : isFolder ? REFINED_TONES.amber.lightStroke : baseToneStroke;
    return {
      primaryStroke: theme.isDark ? (active ? p.accent : tone.darkStroke) : stroke,
      accentStroke: active ? p.accent : baseToneStroke,
      washFill: isFolder ? '#f59e0b' : baseToneWash,
      resolveDetailStroke: defaultDetail,
    };
  }

  // 4. Cartoon / Pop-Art: crisp ink primary outline + cheerful pop-pastel translucent fill + colored accents
  if (arch === 'cartoon') {
    return {
      primaryStroke: active ? p.accent : p.strong,
      accentStroke: active ? p.accent : baseToneStroke,
      washFill: tone.pastelWash,
      resolveDetailStroke: defaultDetail,
    };
  }

  // 5. Clay / Candy / Toy: soft harmonious colored strokes + pastel/cheerful translucent wash
  if (arch === 'clay' || arch === 'candy' || arch === 'toy') {
    return {
      primaryStroke: active ? p.accent : baseToneStroke,
      accentStroke: active ? p.accent : baseToneStroke,
      washFill: tone.pastelWash,
      resolveDetailStroke: defaultDetail,
    };
  }

  // 6. Cyber / Synthwave: sharp tech linear strokes with luminous refined accents (no muddy blur)
  if (arch === 'cyber' || arch === 'synthwave') {
    const cyberStroke = active ? p.accent : tone.cyber;
    return {
      primaryStroke: cyberStroke,
      accentStroke: active ? p.accent : theme.id === 'cyberpunk' ? '#f472b6' : p.accent,
      washFill: tone.cyber,
      resolveDetailStroke: (dt) => (dt ? REFINED_TONES[dt].cyber : cyberStroke),
    };
  }

  // 7. Editorial (Scroll cinnabar seal / Typewriter / Newspaper)
  if (arch === 'editorial') {
    if (theme.id === 'scroll') {
      return {
        primaryStroke: active ? '#a82c1c' : p.ink,
        accentStroke: '#a82c1c',
        washFill: active ? '#a82c1c' : baseToneWash,
        resolveDetailStroke: (dt) =>
          dt && dt !== 'slate' ? REFINED_TONES[dt].lightStroke : '#a82c1c',
      };
    }
    return {
      primaryStroke: active ? p.accent : p.ink,
      accentStroke: active ? p.accent : baseToneStroke,
      washFill: baseToneWash,
      resolveDetailStroke: defaultDetail,
    };
  }

  // 8. Notebook (colored stationery pen accents + gentle ink contour)
  if (arch === 'notebook') {
    return {
      primaryStroke: active ? p.accent : p.ink,
      accentStroke: active ? p.accent : baseToneStroke,
      washFill: tone.pastelWash,
      resolveDetailStroke: defaultDetail,
    };
  }

  // 9. Glass (crystalline airy duotone linear)
  if (arch === 'glass') {
    return {
      primaryStroke: active ? p.accent : baseToneStroke,
      accentStroke: active ? p.accent : baseToneStroke,
      washFill: baseToneWash,
      resolveDetailStroke: defaultDetail,
    };
  }

  // 10. Minimalist core themes (素白 / 宣纸 / 雾灰 / 曜石):
  // Calm ink contour paired with understated semantic duotone wash & colorful micro-accents.
  // Folders and semantic status icons carry their gentle semantic hue directly so the UI feels alive yet serene.
  const minimalPrimary = active
    ? p.accent
    : isFolder
      ? baseToneStroke
      : toneKey === 'slate'
        ? 'currentColor'
        : p.ink;
  return {
    primaryStroke: minimalPrimary,
    accentStroke: active ? p.accent : baseToneStroke,
    washFill: active ? p.accent : baseToneWash,
    resolveDetailStroke: defaultDetail,
  };
}

function renderLinearNodes(
  nodes: CoreNodeDef[],
  theme: ThemeConfig,
  toneKey: IconToneKey,
  active: boolean,
  isFolder = false
): StyleIconSpec {
  const profile = getArchetypeLinearProfile(theme);
  const colors = resolveThemeLinearColors(theme, toneKey, active, isFolder);

  const elements: SvgPrimitive[] = nodes.map((n) => {
    const stroke = n.accent
      ? colors.resolveDetailStroke(n.detailTone)
      : colors.primaryStroke;
    const shouldWash = Boolean(n.fillable);
    const fillOpacity = active ? profile.activeFillOpacity : profile.fillOpacity;

    // For tiny paint-palette / info dots (r <= 0.9), keep them crisp colorful micro-dots
    const isTinyDot =
      n.tag === 'circle' &&
      typeof n.attrs.r === 'number' &&
      n.attrs.r <= 0.9;

    return {
      tag: n.tag,
      attrs: {
        ...n.attrs,
        fill: isTinyDot
          ? stroke
          : shouldWash
            ? n.accent
              ? stroke
              : colors.washFill
            : 'none',
        fillOpacity: isTinyDot ? 0.9 : shouldWash ? fillOpacity : undefined,
        stroke: isTinyDot ? 'none' : stroke,
        strokeWidth: isTinyDot ? undefined : profile.strokeWidth,
        strokeLinecap: isTinyDot ? undefined : profile.linecap,
        strokeLinejoin: isTinyDot ? undefined : profile.linejoin,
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
 * Builds the refined multi-color linear SVG spec for any of the 22 core UI icon slots.
 */
export function buildStyleIconSpec(
  name: StyleIconName,
  themeId: ThemeId,
  active = false
): StyleIconSpec {
  const theme = getThemeById(themeId);
  const isFolder =
    name === 'storage' ||
    name === 'folder' ||
    name === 'folder-open' ||
    name === 'folder-plus';
  return renderLinearNodes(
    CORE_GEOMETRY[name],
    theme,
    CORE_ICON_TONE[name],
    active,
    isFolder
  );
}

/**
 * Universal transformer that adapts ANY Lucide icon's raw 24x24 `iconNode` geometry
 * into the active theme's refined multi-color / duotone linear style.
 */
export function adaptLucideNodesToSpec(
  nodes: LucideIconNode,
  themeId: ThemeId,
  toneKey: IconToneKey = 'accent',
  active = false,
  isFolder = false
): StyleIconSpec {
  const theme = getThemeById(themeId);
  return renderLinearNodes(
    normalizeLucideNodes(nodes),
    theme,
    toneKey,
    active,
    isFolder
  );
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

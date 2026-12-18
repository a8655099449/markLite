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

interface ToneColors {
  main: string;
  light: string;
  dark: string;
  clay: string;
  candy: string;
  win: string;
}

const TONE_PALETTE: Record<IconToneKey, ToneColors> = {
  accent: {
    main: '#3b82f6',
    light: '#dbeafe',
    dark: '#1d4ed8',
    clay: '#93c5fd',
    candy: '#fbcfe8',
    win: '#008080',
  },
  amber: {
    main: '#f59e0b',
    light: '#fde047',
    dark: '#b45309',
    clay: '#fcd34d',
    candy: '#fde68a',
    win: '#f5d033',
  },
  emerald: {
    main: '#10b981',
    light: '#a7f3d0',
    dark: '#047857',
    clay: '#6ee7b7',
    candy: '#bbf7d0',
    win: '#00a050',
  },
  sky: {
    main: '#0ea5e9',
    light: '#bae6fd',
    dark: '#0369a1',
    clay: '#7dd3fc',
    candy: '#bae6fd',
    win: '#008080',
  },
  violet: {
    main: '#8b5cf6',
    light: '#ddd6fe',
    dark: '#6d28d9',
    clay: '#c4b5fd',
    candy: '#e9d5ff',
    win: '#800080',
  },
  rose: {
    main: '#f43f5e',
    light: '#fecdd3',
    dark: '#be123c',
    clay: '#fda4af',
    candy: '#fbcfe8',
    win: '#c82829',
  },
  orange: {
    main: '#f97316',
    light: '#fed7aa',
    dark: '#c2410c',
    clay: '#fdba74',
    candy: '#fed7aa',
    win: '#e07020',
  },
  indigo: {
    main: '#6366f1',
    light: '#c7d2fe',
    dark: '#4338ca',
    clay: '#a5b4fc',
    candy: '#ddd6fe',
    win: '#000080',
  },
  slate: {
    main: '#64748b',
    light: '#cbd5e1',
    dark: '#334155',
    clay: '#94a3b8',
    candy: '#e2e8f0',
    win: '#808080',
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

/**
 * Clean, iconic, full-bleed 24x24 Lucide-grade SVG geometry for the 22 core UI slots.
 * Each primitive carries an optional `_fill: 'primary' | 'secondary' | 'none'` hint so
 * duotone, comic, clay, candy, toy, glass, and notebook renderers apply fills ONLY to
 * meaningful enclosed shapes (never turning open strokes into muddy blobs).
 */
interface CoreNodeDef {
  tag: SvgPrimitive['tag'];
  attrs: Record<string, string | number>;
  fillable?: boolean;
  secondary?: boolean;
}

const CORE_GEOMETRY: Record<StyleIconName, CoreNodeDef[]> = {
  appearance: [
    {
      tag: 'path',
      attrs: {
        d: 'M12 2.5C6.8 2.5 2.5 6.7 2.5 12c0 5.2 4.1 9.5 9.3 9.5 1.7 0 2.7-1.1 2.7-2.4 0-.6-.2-1.1-.6-1.5-.4-.4-.6-.9-.6-1.4 0-1.1.9-2 2-2h2.3c2.2 0 3.9-1.7 3.9-3.9 0-4.4-4.2-7.8-9.5-7.8Z',
      },
      fillable: true,
    },
    { tag: 'circle', attrs: { cx: 7.5, cy: 11, r: 1.1 }, secondary: true },
    { tag: 'circle', attrs: { cx: 10.5, cy: 7.3, r: 1.1 }, secondary: true },
    { tag: 'circle', attrs: { cx: 15, cy: 7.8, r: 1.1 }, secondary: true },
    { tag: 'circle', attrs: { cx: 17.5, cy: 11.2, r: 1.1 }, secondary: true },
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
    { tag: 'circle', attrs: { cx: 12, cy: 7.8, r: 0.9 }, secondary: true },
  ],
  sidebar: [
    {
      tag: 'rect',
      attrs: { x: 3, y: 3.5, width: 18, height: 17, rx: 2.4 },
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
    { tag: 'circle', attrs: { cx: 12, cy: 12, r: 3 }, secondary: true },
  ],
  source: [
    { tag: 'polyline', attrs: { points: '8 7 3 12 8 17' } },
    { tag: 'polyline', attrs: { points: '16 7 21 12 16 17' } },
    { tag: 'line', attrs: { x1: 14.2, y1: 5.2, x2: 9.8, y2: 18.8 } },
  ],
  split: [
    {
      tag: 'rect',
      attrs: { x: 3, y: 3.5, width: 18, height: 17, rx: 2.4 },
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
    { tag: 'line', attrs: { x1: 9, y1: 6, x2: 20, y2: 6 } },
    { tag: 'line', attrs: { x1: 12, y1: 12, x2: 20, y2: 12 } },
    { tag: 'line', attrs: { x1: 12, y1: 18, x2: 20, y2: 18 } },
    { tag: 'circle', attrs: { cx: 5, cy: 6, r: 1.4 }, fillable: true },
    { tag: 'circle', attrs: { cx: 8, cy: 12, r: 1.3 }, secondary: true },
    { tag: 'circle', attrs: { cx: 8, cy: 18, r: 1.3 }, secondary: true },
  ],
  zen: [
    { tag: 'polyline', attrs: { points: '4 9 4 4 9 4' } },
    { tag: 'polyline', attrs: { points: '15 4 20 4 20 9' } },
    { tag: 'polyline', attrs: { points: '20 15 20 20 15 20' } },
    { tag: 'polyline', attrs: { points: '9 20 4 20 4 15' } },
    { tag: 'circle', attrs: { cx: 12, cy: 12, r: 2.3 }, fillable: true },
  ],
  settings: [
    {
      tag: 'path',
      attrs: {
        d: 'M12 2.8l1.6.3.6 2.1a6.9 6.9 0 0 1 1.9.8l1.9-1 2.2 2.2-1 1.9c.3.6.6 1.2.8 1.9l2.1.6v3.1l-2.1.6a6.9 6.9 0 0 1-.8 1.9l1 1.9-2.2 2.2-1.9-1a6.9 6.9 0 0 1-1.9.8l-.6 2.1h-3.1l-.6-2.1a6.9 6.9 0 0 1-1.9-.8l-1.9 1-2.2-2.2 1-1.9a6.9 6.9 0 0 1-.8-1.9l-2.1-.6v-3.1l2.1-.6a6.9 6.9 0 0 1 .8-1.9l-1-1.9L6 5l1.9 1a6.9 6.9 0 0 1 1.9-.8l.6-2.1Z',
      },
      fillable: true,
    },
    { tag: 'circle', attrs: { cx: 12, cy: 12, r: 3.1 }, secondary: true },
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
        d: 'M3 6.5a2 2 0 0 1 2-2h4l2 2.3H18.5a2 2 0 0 1 2 2v1.6H6.2a1.8 1.8 0 0 0-1.7 1.3L3 17.8Z',
      },
      fillable: true,
    },
    {
      tag: 'path',
      attrs: {
        d: 'M4.5 11.7a1.8 1.8 0 0 1 1.7-1.3h14.4a1.4 1.4 0 0 1 1.3 1.8l-1.7 6a2 2 0 0 1-1.9 1.4H4.6a1.6 1.6 0 0 1-1.6-1.8Z',
      },
      fillable: true,
      secondary: true,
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

/**
 * Clean, high-legibility 16x16 borderless/light-bevel pixel art sprites for `pixel`, `gameboy`, and `win98`.
 * Legend: '.' transparent, 'B' main body, 'L' light highlight, 'S' shade/border, 'A' accent, 'W' crisp white/cutout.
 * Deliberately avoids heavy all-around black outlines so every sprite is unmistakable at 14px-16px!
 */
const PIXEL_SPRITES: Record<StyleIconName, readonly string[]> = {
  appearance: [
    '................',
    '.....LLLLLL.....',
    '...LLBBBBBBLL...',
    '..LBBWWBBWWBBL..',
    '.LBBBWWBBWWBBBL.',
    '.LBBBBBBBBBBBBL.',
    '.LBBWWBBBBAABBL.',
    '.LBBWWBBBBAABBL.',
    '.LBBBBBBBBBBBS..',
    '.LBBBBBBSSSSSS..',
    '..LBBBBBS.......',
    '..LBBWWBS.......',
    '...LBBBBS.......',
    '....SSSS........',
    '................',
    '................',
  ],
  editor: [
    '................',
    '...........LL...',
    '..........LWWL..',
    '.........LWAAL..',
    '........LBBBL...',
    '.......LBBBS....',
    '......LBBBS.....',
    '.....LBBBS......',
    '....LBBBS.......',
    '...LBBBS........',
    '..LWWBS.........',
    '..LWWS..........',
    '..LSS...........',
    '..SS....SSSSSS..',
    '................',
    '................',
  ],
  storage: [
    '................',
    '................',
    '..LLLLLL........',
    '.LBBBBBBLLLLLL..',
    '.LBBBBBBBBBBBBL.',
    '.SSSSSSSSSSSSSS.',
    '.LLLLLLLLLLLLLL.',
    '.LBBBBBBBBBBBBS.',
    '.LBBBBBBBBBBBBS.',
    '.LBBBBBBBBBBBBS.',
    '.LBBBBBBBBBBBBS.',
    '.LBBBBBBBBBBBBS.',
    '.SSSSSSSSSSSSSS.',
    '................',
    '................',
    '................',
  ],
  sync: [
    '................',
    '................',
    '......LLLL......',
    '....LLBBBBLL....',
    '...LBBBBBBBBL...',
    '..LLBBBBBBBBLL..',
    '.LBBBBWWWWBBBBL.',
    '.LBBBWWAAWWBBBS.',
    '.LBBBBWAAWBBBBS.',
    '.LBBBBWAAWBBBBS.',
    '.LBBBBBBBBBBBBS.',
    '..SSSSSSSSSSSS..',
    '................',
    '................',
    '................',
    '................',
  ],
  about: [
    '................',
    '.....LLLLLL.....',
    '...LLBBBBBBLL...',
    '..LBBBBBBBBBB...',
    '..LBBBBWWBBBBS..',
    '.LBBBBBWWBBBBBS.',
    '.LBBBBBBBBBBBBS.',
    '.LBBBBBWWBBBBBS.',
    '.LBBBBBWWBBBBBS.',
    '.LBBBBBWWBBBBBS.',
    '.LBBBBBWWBBBBBS.',
    '..LBBBBWWBBBBS..',
    '..SBBBBBBBBBBS..',
    '...SSBBBBBBSS...',
    '.....SSSSSS.....',
    '................',
  ],
  sidebar: [
    '................',
    '.LLLLLLLLLLLLLL.',
    '.LBBBSWWWWWWWWS.',
    '.LBBBSWWWWWWWWS.',
    '.LWWBSWWWWWWWWS.',
    '.LBBBSWWWWWWWWS.',
    '.LWWBSWWWWWWWWS.',
    '.LBBBSWWWWWWWWS.',
    '.LWWBSWWWWWWWWS.',
    '.LBBBSWWWWWWWWS.',
    '.LBBBSWWWWWWWWS.',
    '.LBBBSWWWWWWWWS.',
    '.LBBBSWWWWWWWWS.',
    '.SSSSSSSSSSSSSS.',
    '................',
    '................',
  ],
  search: [
    '................',
    '....LLLLLL......',
    '..LLBBBBBBLL....',
    '..LBBWWWWBBL....',
    '.LBBWWWWWWBBL...',
    '.LBBWWWWWWBBL...',
    '.LBBWWWWWWBBL...',
    '.LBBWWWWWWBBL...',
    '..LBBWWWWBBL....',
    '..SSBBBBBBSS....',
    '....SSSSSSBB....',
    '..........SBB...',
    '...........SBB..',
    '............SBB.',
    '.............SS.',
    '................',
  ],
  plus: [
    '................',
    '................',
    '.......LL.......',
    '.......BB.......',
    '.......BB.......',
    '.......BB.......',
    '.......BB.......',
    '..LLLLLBBLLLLL..',
    '..BBBBBBBBBBBS..',
    '..SSSSSBBSSSSS..',
    '.......BB.......',
    '.......BB.......',
    '.......BB.......',
    '.......SS.......',
    '................',
    '................',
  ],
  preview: [
    '................',
    '................',
    '................',
    '.....LLLLLL.....',
    '...LLWWWWWWLL...',
    '..LWWWSBBBSWWL..',
    '.LWWWBBWWBBWWWL.',
    '.LWWWBBWWBBWWWS.',
    '.LWWWBBSSBBWWWS.',
    '..LWWWSBBBSWWS..',
    '...SSWWWWWWSS...',
    '.....SSSSSS.....',
    '................',
    '................',
    '................',
    '................',
  ],
  source: [
    '................',
    '................',
    '.........BB.....',
    '........BB......',
    '....LL..BB..LL..',
    '...LL..BB....LL.',
    '..LL...BB.....LL',
    '.LL...BB.......L',
    '..BB..BB......BB',
    '...BB.BB.....BB.',
    '....BB..BB..BB..',
    '.......BB.......',
    '......SS........',
    '................',
    '................',
    '................',
  ],
  split: [
    '................',
    '.LLLLLLLLLLLLLL.',
    '.LWWWWWSBBBBBB..',
    '.LWWWWWSBBBBBBS.',
    '.LWWWWWSBBBBBBS.',
    '.LWWWWWSBBBBBBS.',
    '.LWWWWWSBBBBBBS.',
    '.LWWWWWSBBBBBBS.',
    '.LWWWWWSBBBBBBS.',
    '.LWWWWWSBBBBBBS.',
    '.LWWWWWSBBBBBBS.',
    '.LWWWWWSBBBBBBS.',
    '.LWWWWWSBBBBBBS.',
    '.SSSSSSSSSSSSSS.',
    '................',
    '................',
  ],
  history: [
    '................',
    '.....LLLLLL.....',
    '...LLBBBBBBLL...',
    '..BB........BBL.',
    '.BB....BB....BB.',
    '.BB....BB....BB.',
    '.BB....BB....BB.',
    '.BBBB..BB....BB.',
    '.......BBB...BB.',
    '..BB....BBB..BB.',
    '..BB.....BB..BB.',
    '...BB.......BB..',
    '....SSSSSSSS....',
    '................',
    '................',
    '................',
  ],
  outline: [
    '................',
    '................',
    '.AA..LLLLLLLLLL.',
    '.AA..BBBBBBBBBS.',
    '................',
    '...AA..LLLLLLLL.',
    '...AA..BBBBBBBS.',
    '................',
    '...AA..LLLLLLLL.',
    '...AA..BBBBBBBS.',
    '................',
    '...AA..LLLLLLLL.',
    '...AA..BBBBBBBS.',
    '................',
    '................',
    '................',
  ],
  zen: [
    '................',
    '.LLLLL....LLLLL.',
    '.LBBBS....SBBBL.',
    '.LB.........BBL.',
    '.LB.........BBL.',
    '.LS.........SSL.',
    '......AAAA......',
    '.....AAWWAA.....',
    '.....AAWWAA.....',
    '......AAAA......',
    '.LB.........BBL.',
    '.LB.........BBL.',
    '.LB.........BBL.',
    '.LBBBS....SBBBL.',
    '.SSSSS....SSSSS.',
    '................',
  ],
  settings: [
    '................',
    '......LLLL......',
    '......BBBB......',
    '..LL.LBBBBL.LL..',
    '..BBBBBWWBBBBB..',
    '...BBBBWWBBBB...',
    '.LLBBBWWWWBBBLL.',
    '.BBBBWWWWWWBBBB.',
    '.BBBBWWWWWWBBBB.',
    '.SSBBBWWWWBBBSS.',
    '...BBBBWWBBBB...',
    '..BBBBBWWBBBBB..',
    '..SS.SBBBBS.SS..',
    '......SSSS......',
    '......SSSS......',
    '................',
  ],
  folder: [
    '................',
    '................',
    '..LLLLLL........',
    '.LBBBBBBLLLLLL..',
    '.LBBBBBBBBBBBBL.',
    '.LLLLLLLLLLLLLL.',
    '.LBBBBBBBBBBBBS.',
    '.LBBBBBBBBBBBBS.',
    '.LBBBBBBBBBBBBS.',
    '.LBBBBBBBBBBBBS.',
    '.LBBBBBBBBBBBBS.',
    '.LBBBBBBBBBBBBS.',
    '.SSSSSSSSSSSSSS.',
    '................',
    '................',
    '................',
  ],
  'folder-open': [
    '................',
    '................',
    '..SSSSSS........',
    '.SBBBBBBSSSSSS..',
    '.SBBBBBBBBBBBBS.',
    '.SLLLLLLLLLLLLL.',
    '.SLBBBBBBBBBBBL.',
    '.SLBBBBBBBBBBBS.',
    '.SLBBBBBBBBBBBS.',
    '.SLBBBBBBBBBBBS.',
    '.SLBBBBBBBBBBBS.',
    '.SSBBBBBBBBBBBS.',
    '..SSSSSSSSSSSS..',
    '................',
    '................',
    '................',
  ],
  'folder-plus': [
    '................',
    '................',
    '..LLLLLL........',
    '.LBBBBBBLLLLLL..',
    '.LBBBBBBBBBBBBL.',
    '.LLLLLLLLLLLLLL.',
    '.LBBBBBBBBBBBBS.',
    '.LBBBBBBAAABBS..',
    '.LBBBBBAWWABBS..',
    '.LBBBBAAWWAABS..',
    '.LBBBBBAWWABBS..',
    '.LBBBBBBAAABBS..',
    '.SSSSSSSSSSSSSS.',
    '................',
    '................',
    '................',
  ],
  'file-plus': [
    '................',
    '..LLLLLLLLL.....',
    '..LWWWWWWWLL....',
    '..LWWWWWWWSBL...',
    '..LWWWWWWWSSBL..',
    '..LWWWWWWWWWBS..',
    '..LWWWWWWWWWBS..',
    '..LWWWWAAAWWBS..',
    '..LWWWAWWAAWBS..',
    '..LWWAAWWAAABS..',
    '..LWWWAWWAAWBS..',
    '..LWWWWAAAWWBS..',
    '..LWWWWWWWWWBS..',
    '..SSSSSSSSSSSS..',
    '................',
    '................',
  ],
  clock: [
    '................',
    '.....LLLLLL.....',
    '...LLBBBBBBLL...',
    '..LBBWWWWWWBBL..',
    '.LBBWWWSWWWWBBL.',
    '.LBBWWWSWWWWBBS.',
    '.LBBWWWSWWWWBBS.',
    '.LBBWWWSSWWWBBS.',
    '.LBBWWWWSSWWBBS.',
    '.LBBWWWWWSSWBBS.',
    '.LBBWWWWWWWWBBS.',
    '..LBBWWWWWWBBS..',
    '...SSBBBBBBSS...',
    '.....SSSSSS.....',
    '................',
    '................',
  ],
  tag: [
    '................',
    '................',
    '.....BB...BB....',
    '.....BB...BB....',
    '..LLLLLLLLLLLL..',
    '..BBBBBBBBBBBS..',
    '....BB...BB.....',
    '....BB...BB.....',
    '....BB...BB.....',
    '.LLLLLLLLLLLL...',
    '.BBBBBBBBBBBS...',
    '...BB...BB......',
    '...BB...BB......',
    '...SS...SS......',
    '................',
    '................',
  ],
  trash: [
    '................',
    '.....LLLLLL.....',
    '..LLLLLLLLLLLL..',
    '..SSSSSSSSSSSS..',
    '...LBBBBBBBBS...',
    '...LBBWBBWBBS...',
    '...LBBWBBWBBS...',
    '...LBBWBBWBBS...',
    '...LBBWBBWBBS...',
    '...LBBWBBWBBS...',
    '...LBBWBBWBBS...',
    '...LBBWBBWBBS...',
    '...LBBBBBBBBS...',
    '....SSSSSSSS....',
    '................',
    '................',
  ],
};

function compilePixelSprite(
  grid: readonly string[],
  colors: Record<string, string>
): SvgPrimitive[] {
  const rects: SvgPrimitive[] = [];
  for (let y = 0; y < grid.length; y += 1) {
    const row = grid[y];
    let x = 0;
    while (x < row.length) {
      const ch = row[x];
      if (ch === '.' || !colors[ch]) {
        x += 1;
        continue;
      }
      let end = x + 1;
      while (end < row.length && row[end] === ch) {
        end += 1;
      }
      rects.push({
        tag: 'rect',
        attrs: {
          x,
          y,
          width: end - x,
          height: 1,
          fill: colors[ch],
        },
      });
      x = end;
    }
  }
  return rects;
}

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
    .filter(([tag]) =>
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

function renderAdaptiveNodes(
  nodes: CoreNodeDef[],
  theme: ThemeConfig,
  toneKey: IconToneKey,
  active: boolean,
  isFolder = false
): StyleIconSpec {
  const arch: ThemeArchetype = theme.style.archetype;
  const tone = TONE_PALETTE[toneKey];
  const elements: SvgPrimitive[] = [];

  // 1. Minimal (素白 / 宣纸 / 雾灰 / 曜石): crisp duotone
  if (arch === 'minimal') {
    const stroke = active ? theme.palette.accent : 'currentColor';
    for (const n of nodes) {
      const fill = n.secondary
        ? theme.palette.accent
        : n.fillable
          ? theme.palette.accent
          : 'none';
      const fillOpacity = n.secondary ? (active ? 0.55 : 0.35) : n.fillable ? (active ? 0.24 : 0.12) : undefined;
      elements.push({
        tag: n.tag,
        attrs: {
          ...n.attrs,
          fill,
          fillOpacity,
          stroke,
          strokeWidth: active ? 1.85 : 1.65,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        },
      });
    }
    return { viewBox: '0 0 24 24', elements };
  }

  // 2. Pixel / Gameboy (fallback for non-core Lucide icons — crisp stepped pixel vectors)
  if (arch === 'pixel') {
    const isGb = theme.id === 'gameboy';
    const ink = isGb ? '#0f380f' : active ? theme.palette.accent : theme.palette.ink;
    const fillCol = isGb
      ? active
        ? '#306230'
        : '#8bac0f'
      : isFolder
        ? '#facc15'
        : active
          ? theme.palette.accent
          : tone.main;
    const shadowCol = isGb ? '#306230' : theme.isDark ? '#000000' : '#0f172a';
    for (const n of nodes) {
      elements.push({
        tag: n.tag,
        attrs: {
          ...n.attrs,
          fill: 'none',
          stroke: shadowCol,
          strokeWidth: 2,
          strokeLinecap: 'square',
          strokeLinejoin: 'miter',
          strokeOpacity: 0.35,
          transform: 'translate(1 1)',
        },
      });
    }
    for (const n of nodes) {
      elements.push({
        tag: n.tag,
        attrs: {
          ...n.attrs,
          fill: n.fillable ? fillCol : 'none',
          fillOpacity: n.fillable ? (isGb ? 0.55 : 0.32) : undefined,
          stroke: ink,
          strokeWidth: 1.9,
          strokeLinecap: 'square',
          strokeLinejoin: 'miter',
        },
      });
    }
    return { viewBox: '0 0 24 24', shapeRendering: 'crispEdges', elements };
  }

  // 3. Win98 (fallback for non-core Lucide icons — crisp 16-color + white/gray 3D bevel)
  if (arch === 'win98') {
    const fillCol = isFolder ? '#f5d033' : active ? '#000080' : tone.win;
    for (const n of nodes) {
      elements.push({
        tag: n.tag,
        attrs: {
          ...n.attrs,
          fill: 'none',
          stroke: '#ffffff',
          strokeWidth: 1.8,
          strokeLinecap: 'square',
          strokeLinejoin: 'miter',
          transform: 'translate(-0.7 -0.7)',
        },
      });
    }
    for (const n of nodes) {
      elements.push({
        tag: n.tag,
        attrs: {
          ...n.attrs,
          fill: n.fillable ? fillCol : 'none',
          fillOpacity: n.fillable ? (active ? 0.35 : 0.45) : undefined,
          stroke: '#111111',
          strokeWidth: 1.65,
          strokeLinecap: 'square',
          strokeLinejoin: 'miter',
        },
      });
    }
    return { viewBox: '0 0 24 24', shapeRendering: 'crispEdges', elements };
  }

  // 4. Cartoon / Manga / Brutalist: full-bleed bold ink + crisp flat comic fill + clean subtle offset shadow
  if (arch === 'cartoon') {
    const isManga = theme.id === 'manga';
    const isBrutalist = theme.id === 'brutalist';
    const ink = '#111111';
    const fillCol = isManga
      ? active
        ? '#18181b'
        : '#ffffff'
      : isFolder
        ? '#fde047'
        : active
          ? theme.palette.accent
          : tone.light;
    const secCol = isManga ? '#a1a1aa' : tone.main;
    const cap = isBrutalist ? 'square' : 'round';
    const join = isBrutalist ? 'miter' : 'round';

    // Crisp subtle hard offset shadow (1.1px — clean, never muddy)
    for (const n of nodes) {
      elements.push({
        tag: n.tag,
        attrs: {
          ...n.attrs,
          fill: n.fillable ? ink : 'none',
          stroke: ink,
          strokeWidth: 1.75,
          strokeLinecap: cap,
          strokeLinejoin: join,
          opacity: isManga ? 0.28 : 0.85,
          transform: 'translate(1.15 1.15)',
        },
      });
    }
    for (const n of nodes) {
      elements.push({
        tag: n.tag,
        attrs: {
          ...n.attrs,
          fill: n.secondary ? secCol : n.fillable ? fillCol : 'none',
          stroke: isManga && active && !n.fillable ? '#ffffff' : ink,
          strokeWidth: 1.85,
          strokeLinecap: cap,
          strokeLinejoin: join,
        },
      });
    }
    return { viewBox: '0 0 24 24', elements };
  }

  // 5. Toy (积木玩具): full-bleed molded 3D plastic icon with lower extrusion bevel + bright plastic fill + top sheen
  if (arch === 'toy') {
    const face = isFolder ? '#facc15' : active ? theme.palette.accent : tone.main;
    const base = isFolder ? '#b45309' : active ? '#991b1b' : tone.dark;
    // Lower 3D plastic extrusion
    for (const n of nodes) {
      elements.push({
        tag: n.tag,
        attrs: {
          ...n.attrs,
          fill: n.fillable ? base : 'none',
          stroke: base,
          strokeWidth: 2.2,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          transform: 'translate(0 1.45)',
        },
      });
    }
    // Bright plastic body
    for (const n of nodes) {
      elements.push({
        tag: n.tag,
        attrs: {
          ...n.attrs,
          fill: n.secondary ? '#fef08a' : n.fillable ? face : 'none',
          stroke: '#1e293b',
          strokeWidth: 1.75,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        },
      });
    }
    // Subtle glossy top specular glint
    for (const n of nodes) {
      if (n.fillable) {
        elements.push({
          tag: n.tag,
          attrs: {
            ...n.attrs,
            fill: 'none',
            stroke: '#ffffff',
            strokeWidth: 0.9,
            strokeOpacity: 0.55,
            transform: 'translate(0 -0.45)',
          },
        });
      }
    }
    return { viewBox: '0 0 24 24', elements };
  }

  // 6. Clay (奶油黏土): soft sculpted pillowy pastel icon — zero black borders!
  if (arch === 'clay') {
    const clayBody = active ? theme.palette.accent : tone.clay;
    const clayEdge = active ? theme.palette.accent : tone.dark;
    // Soft lower pillow shadow
    for (const n of nodes) {
      elements.push({
        tag: n.tag,
        attrs: {
          ...n.attrs,
          fill: n.fillable ? tone.dark : 'none',
          stroke: tone.dark,
          strokeWidth: 2.3,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          opacity: 0.22,
          transform: 'translate(0 1.4)',
        },
      });
    }
    // Plump soft clay fill + colored soft rim
    for (const n of nodes) {
      elements.push({
        tag: n.tag,
        attrs: {
          ...n.attrs,
          fill: n.fillable ? clayBody : 'none',
          fillOpacity: n.fillable ? 0.9 : undefined,
          stroke: active && !n.fillable ? '#ffffff' : clayEdge,
          strokeWidth: 1.9,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          strokeOpacity: active && !n.fillable ? 0.95 : 0.85,
        },
      });
    }
    // Delicate inner top-left cream sheen
    for (const n of nodes) {
      if (n.fillable) {
        elements.push({
          tag: n.tag,
          attrs: {
            ...n.attrs,
            fill: 'none',
            stroke: '#ffffff',
            strokeWidth: 1.0,
            strokeOpacity: 0.65,
            transform: 'translate(-0.4 -0.45)',
          },
        });
      }
    }
    return { viewBox: '0 0 24 24', elements };
  }

  // 7. Candy (甜心贴纸): full-bleed die-cut white vinyl sticker halo + macaron pastel fill + berry ink
  if (arch === 'candy') {
    const candyFill = active ? '#f472b6' : tone.candy;
    const berryInk = active ? '#be185d' : '#db2777';
    // Die-cut white sticker backing halo
    for (const n of nodes) {
      elements.push({
        tag: n.tag,
        attrs: {
          ...n.attrs,
          fill: n.fillable ? '#ffffff' : 'none',
          stroke: '#ffffff',
          strokeWidth: 4.1,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        },
      });
    }
    // Macaron pastel sticker art
    for (const n of nodes) {
      elements.push({
        tag: n.tag,
        attrs: {
          ...n.attrs,
          fill: n.secondary ? '#fef08a' : n.fillable ? candyFill : 'none',
          stroke: berryInk,
          strokeWidth: 1.75,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        },
      });
    }
    return { viewBox: '0 0 24 24', elements };
  }

  // 8. Cyber & Synthwave: razor-sharp angular neon vector + subtle neon glow halo (NO shrinking box!)
  if (arch === 'cyber' || arch === 'synthwave') {
    const isMecha = theme.id === 'mecha';
    const isSynth = arch === 'synthwave';
    const primary = isSynth
      ? active
        ? '#22d3ee'
        : '#fb7185'
      : isMecha
        ? active
          ? '#fde047'
          : '#f59e0b'
        : active
          ? '#ff2a85'
          : '#00e5ff';
    const secondary = isSynth ? '#22d3ee' : isMecha ? '#fde047' : '#ff2a85';
    const coreBg = isSynth ? '#2d104a' : isMecha ? '#261e12' : '#091a2e';

    // Outer neon bloom halo
    for (const n of nodes) {
      elements.push({
        tag: n.tag,
        attrs: {
          ...n.attrs,
          fill: 'none',
          stroke: primary,
          strokeWidth: 3.4,
          strokeLinecap: 'square',
          strokeLinejoin: 'miter',
          strokeOpacity: 0.24,
        },
      });
    }
    // Sharp angular HUD silhouette
    for (const n of nodes) {
      elements.push({
        tag: n.tag,
        attrs: {
          ...n.attrs,
          fill: n.secondary ? secondary : n.fillable ? coreBg : 'none',
          fillOpacity: n.fillable ? 0.65 : undefined,
          stroke: n.secondary ? secondary : primary,
          strokeWidth: 1.75,
          strokeLinecap: 'square',
          strokeLinejoin: 'miter',
        },
      });
    }
    return { viewBox: '0 0 24 24', elements };
  }

  // 9. Terminal (黑客矩阵 / 琥珀显像管): sharp square-corner phosphor vector + soft bloom
  if (arch === 'terminal') {
    const phosphor = active ? theme.palette.ink : theme.palette.accent;
    for (const n of nodes) {
      elements.push({
        tag: n.tag,
        attrs: {
          ...n.attrs,
          fill: 'none',
          stroke: phosphor,
          strokeWidth: 3.2,
          strokeLinecap: 'square',
          strokeLinejoin: 'miter',
          strokeOpacity: 0.2,
        },
      });
    }
    for (const n of nodes) {
      elements.push({
        tag: n.tag,
        attrs: {
          ...n.attrs,
          fill: n.fillable ? phosphor : 'none',
          fillOpacity: n.fillable ? (active ? 0.26 : 0.14) : undefined,
          stroke: phosphor,
          strokeWidth: 1.75,
          strokeLinecap: 'square',
          strokeLinejoin: 'miter',
        },
      });
    }
    return { viewBox: '0 0 24 24', elements };
  }

  // 10. Glass (全息玻璃): dual-layer frosted translucent spatial depth
  if (arch === 'glass') {
    const tint = active ? theme.palette.accent : tone.main;
    // Offset frosted back-pane
    for (const n of nodes) {
      elements.push({
        tag: n.tag,
        attrs: {
          ...n.attrs,
          fill: n.fillable ? tint : 'none',
          fillOpacity: n.fillable ? 0.16 : undefined,
          stroke: tint,
          strokeWidth: 1.5,
          strokeOpacity: 0.34,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          transform: 'translate(1.2 1.1)',
        },
      });
    }
    // Crisp luminous front pane
    for (const n of nodes) {
      elements.push({
        tag: n.tag,
        attrs: {
          ...n.attrs,
          fill: n.fillable ? '#ffffff' : 'none',
          fillOpacity: n.fillable ? 0.45 : undefined,
          stroke: active ? theme.palette.accent : theme.palette.ink,
          strokeWidth: 1.65,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        },
      });
    }
    return { viewBox: '0 0 24 24', elements };
  }

  // 11. Notebook (手账方格本): warm offset colored-pencil wash + sepia ink pen sketch
  if (arch === 'notebook') {
    const wash = isFolder ? '#fde68a' : active ? theme.palette.accent : tone.clay;
    for (const n of nodes) {
      if (n.fillable) {
        elements.push({
          tag: n.tag,
          attrs: {
            ...n.attrs,
            fill: wash,
            fillOpacity: active ? 0.42 : 0.52,
            stroke: 'none',
            transform: 'translate(1.25 1.15)',
          },
        });
      }
    }
    for (const n of nodes) {
      elements.push({
        tag: n.tag,
        attrs: {
          ...n.attrs,
          fill: 'none',
          stroke: active ? theme.palette.accent : '#3b332b',
          strokeWidth: 1.7,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        },
      });
    }
    return { viewBox: '0 0 24 24', elements };
  }

  // 12. Blueprint (工程蓝图): technical white/cyanotype drafting lines + faint drafting offset
  if (arch === 'blueprint') {
    const lineCol = active ? '#ffffff' : '#e0f2fe';
    for (const n of nodes) {
      elements.push({
        tag: n.tag,
        attrs: {
          ...n.attrs,
          fill: 'none',
          stroke: '#38bdf8',
          strokeWidth: 1.4,
          strokeOpacity: 0.35,
          strokeLinecap: 'square',
          strokeLinejoin: 'miter',
          transform: 'translate(1 1)',
        },
      });
    }
    for (const n of nodes) {
      elements.push({
        tag: n.tag,
        attrs: {
          ...n.attrs,
          fill: n.fillable ? '#38bdf8' : 'none',
          fillOpacity: n.fillable ? (active ? 0.28 : 0.15) : undefined,
          stroke: lineCol,
          strokeWidth: 1.6,
          strokeLinecap: 'square',
          strokeLinejoin: 'miter',
        },
      });
    }
    return { viewBox: '0 0 24 24', elements };
  }

  // 13. Editorial (古籍线装 / 复古头版 / 老式打字机)
  const isScroll = theme.id === 'scroll';
  if (isScroll) {
    if (active) {
      // Refined cinnabar vermilion carved seal (generous 0.78x scale, crisp ivory glyph)
      elements.push({
        tag: 'rect',
        attrs: {
          x: 1.5,
          y: 1.5,
          width: 21,
          height: 21,
          rx: 3.2,
          fill: '#a82c1c',
        },
      });
      for (const n of nodes) {
        elements.push({
          tag: n.tag,
          attrs: {
            ...n.attrs,
            fill: 'none',
            stroke: '#f6efe2',
            strokeWidth: 2.05,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
            transform: 'translate(2.64 2.64) scale(0.78)',
          },
        });
      }
      return { viewBox: '0 0 24 24', elements };
    }
    // Inactive classical ink + vermilion woodblock tint
    for (const n of nodes) {
      elements.push({
        tag: n.tag,
        attrs: {
          ...n.attrs,
          fill: n.fillable ? '#a82c1c' : 'none',
          fillOpacity: n.fillable ? 0.14 : undefined,
          stroke: n.secondary ? '#a82c1c' : '#2e261d',
          strokeWidth: 1.7,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        },
      });
    }
    return { viewBox: '0 0 24 24', elements };
  }

  // Newspaper / Typewriter: letterpress woodcut ink + subtle paper offset shadow
  const inkCol = active ? theme.palette.accent : theme.palette.ink;
  for (const n of nodes) {
    elements.push({
      tag: n.tag,
      attrs: {
        ...n.attrs,
        fill: 'none',
        stroke: theme.palette.strong,
        strokeWidth: 1.6,
        strokeOpacity: 0.3,
        strokeLinecap: 'square',
        strokeLinejoin: 'miter',
        transform: 'translate(0.9 0.9)',
      },
    });
  }
  for (const n of nodes) {
    elements.push({
      tag: n.tag,
      attrs: {
        ...n.attrs,
        fill: n.fillable ? theme.palette.accent : 'none',
        fillOpacity: n.fillable ? (active ? 0.24 : 0.12) : undefined,
        stroke: inkCol,
        strokeWidth: 1.7,
        strokeLinecap: 'square',
        strokeLinejoin: 'miter',
      },
    });
  }
  return { viewBox: '0 0 24 24', elements };
}

function buildCorePixelSpec(
  name: StyleIconName,
  theme: ThemeConfig,
  active: boolean
): StyleIconSpec {
  const isGb = theme.id === 'gameboy';
  const isWin98 = theme.style.archetype === 'win98';
  const tone = TONE_PALETTE[CORE_ICON_TONE[name]];
  const isFolder =
    name === 'storage' ||
    name === 'folder' ||
    name === 'folder-open' ||
    name === 'folder-plus';

  let colors: Record<string, string>;
  if (isGb) {
    // Authentic DMG GameBoy 4-shade olive green palette
    colors = {
      B: active ? '#0f380f' : '#306230',
      L: active ? '#306230' : '#8bac0f',
      S: '#0f380f',
      A: active ? '#8bac0f' : '#0f380f',
      W: '#d3e3ad',
    };
  } else if (isWin98) {
    colors = {
      B: isFolder ? '#f5d033' : active ? '#000080' : tone.win,
      L: isFolder ? '#fff3a1' : '#ffffff',
      S: isFolder ? '#806000' : '#404040',
      A: name === 'folder-plus' || name === 'file-plus' ? '#008000' : '#000080',
      W: '#ffffff',
    };
  } else {
    // Vibrant 8-bit arcade pixel palette
    colors = {
      B: isFolder ? '#f59e0b' : active ? theme.palette.accent : tone.main,
      L: isFolder ? '#fef08a' : tone.light,
      S: isFolder ? '#92400e' : tone.dark,
      A: name === 'folder-plus' || name === 'file-plus' ? '#22c55e' : '#38bdf8',
      W: '#ffffff',
    };
  }

  return {
    viewBox: '0 0 16 16',
    shapeRendering: 'crispEdges',
    elements: compilePixelSprite(PIXEL_SPRITES[name], colors),
  };
}

/**
 * Builds the adaptive SVG spec for any of the 22 core UI icon slots.
 */
export function buildStyleIconSpec(
  name: StyleIconName,
  themeId: ThemeId,
  active = false
): StyleIconSpec {
  const theme = getThemeById(themeId);
  if (theme.style.archetype === 'pixel' || theme.style.archetype === 'win98') {
    return buildCorePixelSpec(name, theme, active);
  }
  const isFolder =
    name === 'storage' ||
    name === 'folder' ||
    name === 'folder-open' ||
    name === 'folder-plus';
  return renderAdaptiveNodes(
    CORE_GEOMETRY[name],
    theme,
    CORE_ICON_TONE[name],
    active,
    isFolder
  );
}

/**
 * Universal transformer that adapts ANY Lucide icon's raw 24x24 `iconNode` geometry
 * into the active theme's visual archetype (all 24 themes / 14 archetypes).
 */
export function adaptLucideNodesToSpec(
  nodes: LucideIconNode,
  themeId: ThemeId,
  toneKey: IconToneKey = 'accent',
  active = false,
  isFolder = false
): StyleIconSpec {
  const theme = getThemeById(themeId);
  return renderAdaptiveNodes(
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

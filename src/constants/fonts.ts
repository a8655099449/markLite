import type { ProseFontMode } from '../types/editor';

export interface ProseFontOption {
  id: ProseFontMode;
  label: string;
  labelEn: string;
  desc: string;
  descEn: string;
  sample: string;
  className: string;
  previewFamily: string;
}

export const PROSE_FONT_OPTIONS: ReadonlyArray<ProseFontOption> = [
  {
    id: 'auto',
    label: '跟随主题',
    labelEn: 'Match Theme',
    desc: '按当前视觉主题自动匹配',
    descEn: 'Follows active visual theme automatically',
    sample: '清风徐来 Abc 123',
    className: '',
    previewFamily: 'inherit',
  },
  {
    id: 'sans',
    label: '系统黑体',
    labelEn: 'System Sans',
    desc: '跨平台原生无衬线，清晰锐利',
    descEn: 'Crisp native cross-platform sans-serif',
    sample: '简洁流畅 Abc 123',
    className: 'font-prose-sans',
    previewFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei UI", "Microsoft YaHei", sans-serif',
  },
  {
    id: 'hei',
    label: '雅黑 / 苹方',
    labelEn: 'PingFang / YaHei',
    desc: '中文屏显经典，长文不累眼',
    descEn: 'Comfortable CJK screen reading face',
    sample: '清晰耐读 Abc 123',
    className: 'font-prose-hei',
    previewFamily:
      '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei UI", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif',
  },
  {
    id: 'serif',
    label: '人文宋体',
    labelEn: 'Classic Serif',
    desc: '书刊纸媒质感，适合随笔与长文',
    descEn: 'Book-grade editorial serif for long prose',
    sample: '纸墨生香 Abc 123',
    className: 'font-prose-serif',
    previewFamily:
      '"Songti SC", "STSong", "Noto Serif SC", "SimSun", Georgia, serif',
  },
  {
    id: 'kai',
    label: '书卷楷体',
    labelEn: 'Calligraphic Kai',
    desc: '温润手写笔意，适合日记与摘抄',
    descEn: 'Warm brush-inspired script for journals',
    sample: '见字如面 Abc 123',
    className: 'font-prose-kai',
    previewFamily:
      '"Kaiti SC", "STKaiti", "KaiTi", "BiauKai", "Noto Serif SC", Georgia, serif',
  },
  {
    id: 'fangsong',
    label: '公文仿宋',
    labelEn: 'Formal FangSong',
    desc: '端庄秀丽，适合正式报告与文稿',
    descEn: 'Formal typographic style for reports',
    sample: '端正严谨 Abc 123',
    className: 'font-prose-fangsong',
    previewFamily:
      '"FangSong", "STFangsong", "FangSong_GB2312", "Songti SC", Georgia, serif',
  },
  {
    id: 'georgia',
    label: 'Georgia',
    labelEn: 'Georgia',
    desc: '经典英文衬线搭配中文宋体',
    descEn: 'Classic Western serif paired with Songti',
    sample: 'Editorial Type 2026',
    className: 'font-prose-georgia',
    previewFamily:
      'Georgia, "Palatino Linotype", "Book Antiqua", "Songti SC", "STSong", serif',
  },
  {
    id: 'mono',
    label: '等宽字体',
    labelEn: 'Monospace',
    desc: '代码与技术笔记整齐对齐',
    descEn: 'Aligned monospace for technical notes',
    sample: 'const ok = true;',
    className: 'font-prose-mono',
    previewFamily:
      '"Cascadia Code", "SFMono-Regular", Menlo, Consolas, "PingFang SC", "Microsoft YaHei UI", monospace',
  },
];

export const VALID_PROSE_FONT_MODES: ReadonlySet<string> = new Set(
  PROSE_FONT_OPTIONS.map((o) => o.id)
);

export function resolveProseFontClass(
  mode: ProseFontMode,
  themeDefaultFont?: 'sans' | 'serif' | 'mono'
): string {
  const matched = PROSE_FONT_OPTIONS.find((o) => o.id === mode);
  if (mode !== 'auto' && matched?.className) {
    return matched.className;
  }
  if (themeDefaultFont === 'mono') return 'font-prose-mono';
  return themeDefaultFont === 'serif' ? 'font-prose-serif' : 'font-prose-sans';
}

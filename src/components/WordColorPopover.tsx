import React from 'react';
import { Check, Eraser } from './ThemedIcons';

export const WORD_TEXT_COLORS: Array<{ label: string; value: string }> = [
  { label: '炭黑', value: '#18181B' },
  { label: '石板灰', value: '#52525B' },
  { label: '朱红', value: '#DC2626' },
  { label: '橘橙', value: '#EA580C' },
  { label: '琥珀', value: '#D97706' },
  { label: '翠绿', value: '#16A34A' },
  { label: '青绿', value: '#0D9488' },
  { label: '深蓝', value: '#2563EB' },
  { label: '紫罗兰', value: '#7C3AED' },
];

export const WORD_BG_COLORS: Array<{ label: string; value: string }> = [
  { label: '浅黄高亮', value: '#FEF08A' },
  { label: '浅绿高亮', value: '#BBF7D0' },
  { label: '浅青高亮', value: '#A5F3FC' },
  { label: '浅蓝高亮', value: '#BFDBFE' },
  { label: '浅紫高亮', value: '#E9D5FF' },
  { label: '浅粉高亮', value: '#FECDD3' },
  { label: '浅橙高亮', value: '#FED7AA' },
  { label: '浅灰底纹', value: '#E4E4E7' },
  { label: '柔白底纹', value: '#F4F4F5' },
];

interface WordColorPopoverProps {
  mode: 'text' | 'bg' | 'combined';
  activeTextColor?: string | null;
  activeBgColor?: string | null;
  onSelectTextColor: (color: string | null) => void;
  onSelectBgColor: (color: string | null) => void;
}

/**
 * Popover color swatch picker for WordEditor toolbar and selection bubble.
 * Uses onMouseDown preventDefault on every swatch so the editor selection never collapses.
 */
export const WordColorPopover: React.FC<WordColorPopoverProps> = ({
  mode,
  activeTextColor,
  activeBgColor,
  onSelectTextColor,
  onSelectBgColor,
}) => {
  const showText = mode === 'text' || mode === 'combined';
  const showBg = mode === 'bg' || mode === 'combined';

  return (
    <div
      role="dialog"
      aria-label="颜色选择面板"
      onMouseDown={(e) => e.preventDefault()}
      className="w-56 rounded-xl border border-hairline bg-surface p-2.5 shadow-xl text-xs text-ink space-y-2.5 z-50"
    >
      {showText && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-ink-muted">
            <span>文字颜色</span>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onSelectTextColor(null)}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-subtle text-ink-secondary hover:text-ink cursor-pointer"
            >
              <Eraser className="w-3 h-3" aria-hidden="true" />
              <span>默认</span>
            </button>
          </div>
          <div className="grid grid-cols-9 gap-1.5">
            {WORD_TEXT_COLORS.map((swatch) => {
              const selected = activeTextColor?.toUpperCase() === swatch.value;
              return (
                <button
                  key={swatch.value}
                  type="button"
                  title={swatch.label}
                  aria-label={`文字颜色 ${swatch.label}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onSelectTextColor(swatch.value)}
                  style={{ backgroundColor: swatch.value }}
                  className={`w-5 h-5 rounded-md border border-black/15 flex items-center justify-center cursor-pointer transition-transform hover:scale-110 ${
                    selected ? 'ring-2 ring-accent ring-offset-1 ring-offset-surface' : ''
                  }`}
                >
                  {selected && <Check className="w-3 h-3 text-white" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {showText && showBg && <div className="h-px bg-hairline" aria-hidden="true" />}

      {showBg && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-ink-muted">
            <span>背景高亮</span>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onSelectBgColor(null)}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-subtle text-ink-secondary hover:text-ink cursor-pointer"
            >
              <Eraser className="w-3 h-3" aria-hidden="true" />
              <span>无背景</span>
            </button>
          </div>
          <div className="grid grid-cols-9 gap-1.5">
            {WORD_BG_COLORS.map((swatch) => {
              const selected = activeBgColor?.toUpperCase() === swatch.value;
              return (
                <button
                  key={swatch.value}
                  type="button"
                  title={swatch.label}
                  aria-label={`背景高亮 ${swatch.label}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onSelectBgColor(swatch.value)}
                  style={{ backgroundColor: swatch.value }}
                  className={`w-5 h-5 rounded-md border border-black/15 flex items-center justify-center cursor-pointer transition-transform hover:scale-110 ${
                    selected ? 'ring-2 ring-accent ring-offset-1 ring-offset-surface' : ''
                  }`}
                >
                  {selected && <Check className="w-3 h-3 text-zinc-900" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

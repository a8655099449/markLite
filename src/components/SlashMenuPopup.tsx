import React, { useEffect, useRef } from 'react';
import {
  CheckSquare,
  Code2,
  Heading1,
  Heading2,
  Heading3,
  Image as ImageIcon,
  Link2,
  List,
  ListOrdered,
  Minus,
  Quote,
  SeparatorHorizontal,
  Table,
} from './ThemedIcons';
import type { FormatActionType } from '../types/editor';
import type { SlashCommandItem } from '../utils/multiCursor';

interface SlashMenuPopupProps {
  items: SlashCommandItem[];
  activeIndex: number;
  position: { left: number; top: number };
  onSelect: (item: SlashCommandItem) => void;
  onHover: (index: number) => void;
}

const SLASH_ICONS: Partial<Record<FormatActionType, React.ComponentType<{ className?: string }>>> = {
  h1: Heading1,
  h2: Heading2,
  h3: Heading3,
  table: Table,
  codeblock: Code2,
  task: CheckSquare,
  ul: List,
  ol: ListOrdered,
  quote: Quote,
  hr: Minus,
  link: Link2,
  image: ImageIcon,
  pagebreak: SeparatorHorizontal,
};

export const SlashMenuPopup: React.FC<SlashMenuPopupProps> = ({
  items,
  activeIndex,
  position,
  onSelect,
  onHover,
}) => {
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    const el = itemRefs.current[activeIndex];
    if (el) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex]);

  if (items.length === 0) return null;

  return (
    <div
      role="listbox"
      aria-label="快捷插入菜单"
      style={{ left: position.left, top: position.top }}
      className="no-print absolute z-30 w-52 max-h-[400px] overflow-y-auto rounded-xl border border-hairline bg-surface/95 backdrop-blur-sm p-1 shadow-xl text-xs text-ink"
    >
      {items.map((item, idx) => {
        const active = idx === activeIndex;
        const Icon = SLASH_ICONS[item.action] || Code2;
        return (
          <button
            key={item.id}
            ref={(el) => {
              itemRefs.current[idx] = el;
            }}
            type="button"
            role="option"
            aria-selected={active}
            onMouseDown={(e) => {
              e.preventDefault();
              onSelect(item);
            }}
            onMouseEnter={() => onHover(idx)}
            className={`w-full flex items-center justify-between gap-2 px-1.5 py-1 rounded-lg text-left transition-colors cursor-pointer ${
              active
                ? 'bg-subtle text-ink font-medium'
                : 'text-ink-secondary hover:bg-subtle/60'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              <span
                className={`w-6 h-6 rounded-md flex items-center justify-center border shrink-0 transition-colors ${
                  active
                    ? 'bg-surface border-hairline text-accent shadow-2xs'
                    : 'bg-canvas border-hairline/70 text-ink-muted'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
              <span className="truncate">{item.label}</span>
            </span>
            <span className="font-code text-[10px] text-ink-muted/80 px-1.5 py-0.5 rounded bg-canvas/80 border border-hairline/50 shrink-0">
              {item.hint}
            </span>
          </button>
        );
      })}
    </div>
  );
};

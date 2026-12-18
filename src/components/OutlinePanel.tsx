import React from 'react';
import { ListTree, X } from 'lucide-react';

export interface OutlineNodeItem {
  id: string;
  level: number;
  text: string;
  line?: number;
  pageNumber?: number;
  headingIndex?: number;
}

interface OutlinePanelProps {
  open: boolean;
  items: OutlineNodeItem[];
  activeId?: string | null;
  emptyHint?: string;
  onSelect: (item: OutlineNodeItem) => void;
  onClose: () => void;
}

export const OutlinePanel: React.FC<OutlinePanelProps> = ({
  open,
  items,
  activeId,
  emptyHint = '当前文档暂无标题大纲',
  onSelect,
  onClose,
}) => {
  if (!open) return null;

  const minLevel = items.reduce((min, item) => Math.min(min, item.level), 6);

  return (
    <aside
      aria-label="文档大纲导航"
      className="no-print w-56 xl:w-60 shrink-0 h-full border-l border-hairline bg-surface/95 flex flex-col select-none z-10"
    >
      <div className="h-9 px-3 border-b border-hairline/80 flex items-center justify-between gap-2 shrink-0">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink">
          <ListTree className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
          <span>大纲</span>
          {items.length > 0 && (
            <span className="text-[10px] text-ink-muted font-normal">({items.length})</span>
          )}
        </span>
        <button
          type="button"
          onClick={onClose}
          title="收起大纲"
          aria-label="收起大纲面板"
          className="w-5 h-5 rounded flex items-center justify-center text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-2 py-2">
        {items.length === 0 ? (
          <div className="px-2 py-8 text-center text-[11px] text-ink-muted leading-relaxed">
            {emptyHint}
          </div>
        ) : (
          <nav aria-label="章节目录" className="space-y-0.5">
            {items.map((item) => {
              const indentDepth = Math.max(0, Math.min(4, item.level - minLevel));
              const isActive = Boolean(activeId && activeId === item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelect(item)}
                  title={item.text}
                  style={{ paddingLeft: `${indentDepth * 12 + 8}px` }}
                  className={`w-full pr-2 py-1.5 rounded-md text-left text-xs transition-colors flex items-center justify-between gap-1.5 cursor-pointer ${
                    isActive
                      ? 'bg-subtle text-accent font-medium'
                      : 'text-ink-secondary hover:text-ink hover:bg-hover/70'
                  }`}
                >
                  <span className="truncate leading-snug">{item.text}</span>
                  {typeof item.pageNumber === 'number' && (
                    <span className="text-[10px] text-ink-muted shrink-0">
                      P{item.pageNumber}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        )}
      </div>
    </aside>
  );
};

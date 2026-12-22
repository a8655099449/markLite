import React, { useState } from 'react';
import { Link2, ListTree, X } from './ThemedIcons';
import { useI18n } from '../i18n';
import type { BacklinkReference } from '../utils/knowledgeBundle';

export interface OutlineNodeItem {
  id: string;
  level: number;
  text: string;
  line?: number;
  pageNumber?: number;
  headingIndex?: number;
  chapterIndex?: number;
}

interface OutlinePanelProps {
  open: boolean;
  items: OutlineNodeItem[];
  activeId?: string | null;
  emptyHint?: string;
  showBacklinksTab?: boolean;
  backlinks?: BacklinkReference[];
  onSelect: (item: OutlineNodeItem) => void;
  onSelectBacklink?: (ref: BacklinkReference) => void;
  onClose: () => void;
}

export const OutlinePanel: React.FC<OutlinePanelProps> = React.memo(({
  open,
  items,
  activeId,
  emptyHint,
  showBacklinksTab = false,
  backlinks = [],
  onSelect,
  onSelectBacklink,
  onClose,
}) => {
  const { tr } = useI18n();
  const [activeTab, setActiveTab] = useState<'outline' | 'backlinks'>('outline');

  if (!open) return null;

  const resolvedEmptyHint =
    emptyHint || tr('当前文档暂无标题大纲', 'No headings in current document');
  const effectiveTab = showBacklinksTab ? activeTab : 'outline';
  const minLevel = items.reduce((min, item) => Math.min(min, item.level), 6);

  const getBacklinkKindLabel = (kind: BacklinkReference['kind']) => {
    if (kind === 'wikilink') return tr('双链', 'WikiLink');
    if (kind === 'markdown-link') return tr('链接', 'Link');
    return tr('提及', 'Mention');
  };

  return (
    <aside
      aria-label={tr('文档大纲与反向链接', 'Document outline and backlinks')}
      className="no-print w-60 xl:w-64 shrink-0 h-full border-l border-hairline bg-surface/95 flex flex-col select-none z-10"
    >
      <div className="h-9 px-2.5 border-b border-hairline/80 flex items-center justify-between gap-1.5 shrink-0">
        {showBacklinksTab ? (
          <div
            role="tablist"
            aria-label={tr('大纲与反向链接切换', 'Outline and backlinks tabs')}
            className="flex items-center gap-0.5 p-0.5 rounded-md bg-subtle border border-hairline/70"
          >
            <button
              type="button"
              role="tab"
              aria-selected={effectiveTab === 'outline'}
              onClick={() => setActiveTab('outline')}
              className={`px-2 py-0.5 rounded text-[11px] inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                effectiveTab === 'outline'
                  ? 'bg-surface text-ink font-medium'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <ListTree className="w-3 h-3" aria-hidden="true" />
              <span>{tr('大纲', 'Outline')}</span>
              {items.length > 0 && (
                <span className="text-[10px] text-ink-muted tabular-nums">
                  {items.length}
                </span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={effectiveTab === 'backlinks'}
              onClick={() => setActiveTab('backlinks')}
              className={`px-2 py-0.5 rounded text-[11px] inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                effectiveTab === 'backlinks'
                  ? 'bg-surface text-ink font-medium'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <Link2 className="w-3 h-3" aria-hidden="true" />
              <span>{tr('反向链接', 'Backlinks')}</span>
              {backlinks.length > 0 && (
                <span className="text-[10px] text-ink-muted tabular-nums">
                  {backlinks.length}
                </span>
              )}
            </button>
          </div>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink">
            <ListTree className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
            <span>{tr('目录', 'Outline')}</span>
            {items.length > 0 && (
              <span className="text-[10px] text-ink-muted font-normal tabular-nums">
                ({items.length})
              </span>
            )}
          </span>
        )}

        <button
          type="button"
          onClick={onClose}
          title={tr('收起面板', 'Collapse panel')}
          aria-label={tr('收起大纲面板', 'Collapse outline panel')}
          className="w-5 h-5 rounded flex items-center justify-center text-ink-muted hover:text-ink hover:bg-subtle transition-colors shrink-0 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-2 py-2">
        {effectiveTab === 'outline' ? (
          items.length === 0 ? (
            <div className="px-2 py-8 text-center text-[11px] text-ink-muted leading-relaxed">
              {resolvedEmptyHint}
            </div>
          ) : (
            <nav aria-label={tr('章节目录', 'Table of contents')} className="space-y-0.5">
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
                      <span className="text-[10px] text-ink-muted shrink-0 tabular-nums">
                        P{item.pageNumber}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          )
        ) : backlinks.length === 0 ? (
          <div className="px-2.5 py-8 text-center text-[11px] text-ink-muted leading-relaxed space-y-1.5">
            <p>{tr('暂无引用当前文档的反向链接', 'No backlinks referencing this document')}</p>
            <p className="text-[10px] opacity-80">
              {tr(
                '在其他文稿中使用 [[当前标题]] 或相对路径链接即可自动关联',
                'Link with [[Document Title]] or a relative path in other notes'
              )}
            </p>
          </div>
        ) : (
          <nav aria-label={tr('反向链接列表', 'Backlinks list')} className="space-y-1">
            {backlinks.map((ref, idx) => (
              <button
                key={`${ref.sourceDocId || ref.sourceFilePath || ref.sourceTitle}-${ref.line}-${idx}`}
                type="button"
                onClick={() => onSelectBacklink?.(ref)}
                className="w-full p-2 rounded-lg text-left hover:bg-subtle/85 border border-transparent hover:border-hairline transition-colors space-y-1 cursor-pointer"
              >
                <div className="flex items-center justify-between gap-1.5 text-xs">
                  <span className="font-medium text-ink truncate">
                    {ref.sourceTitle}
                  </span>
                  <span className="text-[10px] text-ink-muted whitespace-nowrap shrink-0 tabular-nums">
                    {getBacklinkKindLabel(ref.kind)} · {tr(`第 ${ref.line} 行`, `L${ref.line}`)}
                  </span>
                </div>
                <p className="text-[11px] text-ink-muted line-clamp-2 leading-snug break-all">
                  {ref.snippet}
                </p>
              </button>
            ))}
          </nav>
        )}
      </div>
    </aside>
  );
});
OutlinePanel.displayName = 'OutlinePanel';

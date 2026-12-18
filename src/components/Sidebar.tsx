import React, { useState } from 'react';
import { FolderOpen, Plus, Trash2, X } from 'lucide-react';
import type { HeadingItem, MarkdownDocument } from '../types/editor';

interface SidebarProps {
  open: boolean;
  onClose: () => void;
  documents: MarkdownDocument[];
  activeDocId: string;
  onSelectDoc: (id: string) => void;
  onCreateDoc: () => void;
  onDeleteDoc: (id: string) => void;
  headings: HeadingItem[];
  onJumpToHeading: (heading: HeadingItem) => void;
  onOpenLocalFile: () => void;
}

const HEADING_INDENT_CLASSES = ['pl-2.5', 'pl-5', 'pl-8', 'pl-10'] as const;

export const Sidebar: React.FC<SidebarProps> = ({
  open,
  onClose,
  documents,
  activeDocId,
  onSelectDoc,
  onCreateDoc,
  onDeleteDoc,
  headings,
  onJumpToHeading,
  onOpenLocalFile,
}) => {
  const [activeTab, setActiveTab] = useState<'docs' | 'outline'>('docs');

  if (!open) return null;

  return (
    <aside
      aria-label="文稿与大纲侧栏"
      className="w-60 border-r border-hairline bg-surface flex flex-col shrink-0 h-full select-none z-20 fixed md:static inset-y-0 left-12 md:left-0"
    >
      {/* Minimalist Drawer Header */}
      <div className="h-11 px-3.5 border-b border-hairline flex items-center justify-between">
        <div role="tablist" aria-label="侧栏切换" className="flex items-center gap-3 text-xs">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'docs'}
            onClick={() => setActiveTab('docs')}
            className={`py-1 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'docs'
                ? 'text-ink font-semibold'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            文稿
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'outline'}
            onClick={() => setActiveTab('outline')}
            className={`py-1 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'outline'
                ? 'text-ink font-semibold'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            大纲
          </button>
        </div>

        <div className="flex items-center gap-1">
          {activeTab === 'docs' && (
            <button
              type="button"
              onClick={onCreateDoc}
              aria-label="新建文稿"
              title="新建文稿 (Ctrl+N)"
              className="p-1.5 rounded-md text-ink-secondary hover:text-ink hover:bg-hover transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭侧栏"
            className="p-1.5 rounded-md text-ink-muted hover:text-ink hover:bg-hover transition-colors cursor-pointer md:hidden"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Body List */}
      <div className="flex-1 overflow-y-auto p-2">
        {activeTab === 'docs' ? (
          <div className="space-y-0.5">
            {documents.map((doc) => {
              const isActive = doc.id === activeDocId;
              return (
                <div
                  key={doc.id}
                  title={doc.filePath || doc.title || '无标题'}
                  className={`group flex items-center justify-between gap-1 rounded-md px-2.5 py-1.5 transition-colors ${
                    isActive ? 'bg-subtle text-ink' : 'text-ink-secondary hover:bg-hover/70'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectDoc(doc.id)}
                    className="flex-1 min-w-0 text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-accent rounded"
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`text-xs truncate ${
                          isActive ? 'font-semibold text-ink' : 'font-normal'
                        }`}
                      >
                        {doc.title || '无标题'}
                      </span>
                      {doc.isDirty && (
                        <span
                          aria-label="未保存"
                          className="w-1.5 h-1.5 rounded-full bg-accent shrink-0"
                        />
                      )}
                    </div>
                    {doc.filePath && (
                      <div className="text-[10px] text-ink-muted truncate mt-0.5">
                        {doc.filePath}
                      </div>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => onDeleteDoc(doc.id)}
                    aria-label={`关闭文稿 ${doc.title || '无标题'}`}
                    className="opacity-60 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100 p-1 rounded text-ink-muted hover:text-ink transition-opacity cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3 h-3" aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        ) : headings.length === 0 ? (
          <p className="px-3 py-8 text-xs text-ink-muted text-center">
            暂无章节标题
          </p>
        ) : (
          <ul className="space-y-0.5">
            {headings.map((h) => {
              const indentCls = HEADING_INDENT_CLASSES[Math.min(h.level - 1, 3)];
              return (
                <li key={`${h.id}-${h.line}`}>
                  <button
                    type="button"
                    onClick={() => onJumpToHeading(h)}
                    className={`w-full pr-2.5 py-1.5 ${indentCls} rounded-md text-left text-xs truncate hover:bg-hover transition-colors cursor-pointer ${
                      h.level === 1
                        ? 'font-semibold text-ink'
                        : 'font-normal text-ink-secondary'
                    }`}
                  >
                    {h.text}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Quiet Drawer Footer: Open local .md & New doc (Export hidden) */}
      <div className="p-2.5 border-t border-hairline flex items-center justify-between gap-2 text-xs">
        <button
          type="button"
          onClick={onOpenLocalFile}
          className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 rounded-md text-ink-secondary hover:text-ink hover:bg-hover transition-colors whitespace-nowrap cursor-pointer"
        >
          <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
          <span>打开本地</span>
        </button>
        <button
          type="button"
          onClick={onCreateDoc}
          className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 rounded-md text-ink-secondary hover:text-ink hover:bg-hover transition-colors whitespace-nowrap cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>新建文件</span>
        </button>
      </div>
    </aside>
  );
};

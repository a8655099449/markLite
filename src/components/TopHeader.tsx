import React, { useEffect, useRef, useState } from 'react';
import { Copy, FileText, Minus, Plus, Square, X } from 'lucide-react';
import type { EditorMode, MarkdownDocument } from '../types/editor';
import {
  closeNativeWindow,
  isTauriNativeClient,
  minimizeNativeWindow,
  subscribeNativeWindowMaximized,
  toggleMaximizeNativeWindow,
} from '../utils/localFileBridge';

interface TopHeaderProps {
  documents: MarkdownDocument[];
  activeDocId: string;
  onSelectDoc: (id: string) => void;
  onCreateDoc: () => void;
  onCloseDoc: (id: string) => void;
  onTitleChange: (id: string, nextTitle: string) => void;
  mode: EditorMode;
  onModeChange: (nextMode: EditorMode) => void;
}

export const TopHeader: React.FC<TopHeaderProps> = ({
  documents,
  activeDocId,
  onSelectDoc,
  onCreateDoc,
  onCloseDoc,
  onTitleChange,
  mode,
  onModeChange,
}) => {
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [isMaximized, setIsMaximized] = useState(false);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const isNativeDesktop = isTauriNativeClient();

  useEffect(() => {
    if (!isNativeDesktop) return;
    return subscribeNativeWindowMaximized(setIsMaximized);
  }, [isNativeDesktop]);

  useEffect(() => {
    if (editingTabId) {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    }
  }, [editingTabId]);

  const commitRename = (docId: string) => {
    const trimmed = draftTitle.trim();
    if (trimmed) {
      onTitleChange(docId, trimmed);
    }
    setEditingTabId(null);
  };

  const handleToggleMaximize = () => {
    if (!isNativeDesktop) return;
    void toggleMaximizeNativeWindow().then(setIsMaximized);
  };

  return (
    <header className="h-11 pl-2.5 pr-0 border-b border-hairline bg-canvas flex items-center justify-between gap-2 select-none shrink-0">
      {/* Left: Multi-Document Tabs + Draggable Window Region */}
      <div className="flex-1 min-w-0 h-full flex items-center gap-1">
        <div
          role="tablist"
          aria-label="已打开文档标签页"
          className="flex items-center gap-1 min-w-0 overflow-x-auto py-1"
        >
          {documents.map((doc) => {
            const isActive = doc.id === activeDocId;
            const isEditing = editingTabId === doc.id;
            const displayTitle = doc.title || '无标题';

            return (
              <div
                key={doc.id}
                role="tab"
                aria-selected={isActive}
                title={
                  doc.filePath
                    ? `${displayTitle} (${doc.filePath})`
                    : `${displayTitle}（双击可重命名）`
                }
                onClick={() => {
                  if (!isActive) onSelectDoc(doc.id);
                }}
                onDoubleClick={() => {
                  if (!doc.filePath) {
                    setEditingTabId(doc.id);
                    setDraftTitle(doc.title);
                  }
                }}
                onMouseDown={(e) => {
                  if (e.button === 1) {
                    e.preventDefault();
                    onCloseDoc(doc.id);
                  }
                }}
                className={`group flex items-center gap-1.5 h-8 pl-2.5 pr-1.5 rounded-lg border text-xs max-w-[190px] shrink-0 transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-surface border-hairline text-ink font-medium'
                    : 'bg-transparent border-transparent text-ink-muted hover:text-ink hover:bg-subtle/70'
                }`}
              >
                <FileText
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isActive ? 'text-accent' : 'text-ink-muted/70'
                  }`}
                  aria-hidden="true"
                />

                {isEditing ? (
                  <input
                    ref={renameInputRef}
                    type="text"
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    onBlur={() => commitRename(doc.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitRename(doc.id);
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        setEditingTabId(null);
                      }
                    }}
                    onClick={(e) => e.stopPropagation()}
                    className="w-24 bg-subtle text-ink text-xs px-1 py-0.5 rounded focus:outline-none"
                  />
                ) : (
                  <span className="truncate min-w-0">{displayTitle}</span>
                )}

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCloseDoc(doc.id);
                  }}
                  aria-label={`关闭标签 ${displayTitle}`}
                  title="关闭标签 (Ctrl+W)"
                  className="w-4 h-4 rounded flex items-center justify-center shrink-0 text-ink-muted hover:text-ink hover:bg-hover transition-colors cursor-pointer"
                >
                  {doc.isDirty ? (
                    <>
                      <span
                        aria-hidden="true"
                        className="w-1.5 h-1.5 rounded-full bg-accent group-hover:hidden"
                      />
                      <X
                        className="w-3 h-3 hidden group-hover:block"
                        aria-hidden="true"
                      />
                    </>
                  ) : (
                    <X
                      className={`w-3 h-3 ${
                        isActive
                          ? 'opacity-70 hover:opacity-100'
                          : 'opacity-0 group-hover:opacity-80'
                      }`}
                      aria-hidden="true"
                    />
                  )}
                </button>
              </div>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onCreateDoc}
          aria-label="新建标签页"
          title="新建文件 (Ctrl+N)"
          className="w-7 h-7 rounded-lg flex items-center justify-center text-ink-muted hover:text-ink hover:bg-subtle transition-colors shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-accent"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
        </button>

        {/* Empty Flexible Drag Region for Custom Window Header */}
        <div
          data-tauri-drag-region
          onDoubleClick={handleToggleMaximize}
          className="flex-1 h-full min-w-[20px]"
          aria-hidden="true"
        />
      </div>

      {/* Right: 3 Core Modes + Native Custom Window Controls */}
      <div className="flex items-center h-full shrink-0">
        <div
          role="tablist"
          aria-label="编辑模式"
          className={`flex items-center gap-0.5 p-0.5 rounded-lg bg-subtle border border-hairline shrink-0 ${
            isNativeDesktop ? 'mr-1.5' : 'mr-2.5'
          }`}
        >
          {(
            [
              { id: 'preview', label: '直接预览' },
              { id: 'source', label: '源代码' },
              { id: 'split', label: '双屏' },
            ] as const
          ).map((item) => {
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onModeChange(item.id)}
                className={`px-2.5 py-1 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-accent ${
                  active
                    ? 'bg-surface text-ink font-semibold'
                    : 'text-ink-muted hover:text-ink font-normal'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {isNativeDesktop && (
          <div className="flex items-center h-full border-l border-hairline/70">
            <button
              type="button"
              onClick={() => void minimizeNativeWindow()}
              aria-label="最小化窗口"
              title="最小化"
              className="w-10 h-full flex items-center justify-center text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer"
            >
              <Minus className="w-3.5 h-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={handleToggleMaximize}
              aria-label={isMaximized ? '还原窗口' : '最大化窗口'}
              title={isMaximized ? '还原' : '最大化'}
              className="w-10 h-full flex items-center justify-center text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer"
            >
              {isMaximized ? (
                <Copy className="w-3 h-3" aria-hidden="true" />
              ) : (
                <Square className="w-3 h-3" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void closeNativeWindow()}
              aria-label="关闭窗口"
              title="关闭"
              className="w-10 h-full flex items-center justify-center text-ink-muted hover:bg-red-500 hover:text-white transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </header>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import { FileText, ImagePlus, Plus, X } from 'lucide-react';
import type { EditorMode, MarkdownDocument } from '../types/editor';

interface TopHeaderProps {
  documents: MarkdownDocument[];
  activeDocId: string;
  onSelectDoc: (id: string) => void;
  onCreateDoc: () => void;
  onCloseDoc: (id: string) => void;
  onTitleChange: (id: string, nextTitle: string) => void;
  mode: EditorMode;
  onModeChange: (nextMode: EditorMode) => void;
  onUploadImages: (files: File[]) => void;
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
  onUploadImages,
}) => {
  const imageInputRef = useRef<HTMLInputElement>(null);
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const renameInputRef = useRef<HTMLInputElement>(null);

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

  return (
    <header className="h-11 px-2.5 border-b border-hairline bg-canvas flex items-center justify-between gap-2 select-none shrink-0">
      {/* Left: Multi-Document Tabs */}
      <div className="flex-1 min-w-0 flex items-center gap-1 overflow-x-auto py-1">
        <div role="tablist" aria-label="已打开文档标签页" className="flex items-center gap-1 min-w-0">
          {documents.map((doc) => {
            const isActive = doc.id === activeDocId;
            const isEditing = editingTabId === doc.id;
            const displayTitle = doc.title || '无标题';

            return (
              <div
                key={doc.id}
                role="tab"
                aria-selected={isActive}
                title={doc.filePath ? `${displayTitle} (${doc.filePath})` : `${displayTitle}（双击可重命名）`}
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
      </div>

      {/* Right: 3 Core Modes + Image Upload (Export hidden, Settings moved to bottom-left) */}
      <div className="flex items-center gap-2 shrink-0">
        <div
          role="tablist"
          aria-label="编辑模式"
          className="flex items-center gap-0.5 p-0.5 rounded-lg bg-subtle border border-hairline shrink-0"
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

        <button
          type="button"
          onClick={() => imageInputRef.current?.click()}
          aria-label="插入图片"
          title="插入图片（亦支持粘贴或拖拽图片到画布）"
          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md border border-hairline text-ink-secondary hover:text-ink hover:bg-subtle transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-accent"
        >
          <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">图片</span>
        </button>

        <input
          ref={imageInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          multiple
          aria-label="选择本地图片上传"
          className="hidden"
          onChange={(e) => {
            const list = e.target.files ? Array.from(e.target.files) : [];
            if (list.length > 0) {
              onUploadImages(list);
              e.target.value = '';
            }
          }}
        />
      </div>
    </header>
  );
};

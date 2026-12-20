import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  CheckSquare,
  ClipboardPaste,
  Copy,
  FileText,
  Image,
  Link2,
  MessageSquareShare,
  Scissors,
  Sparkles,
} from './ThemedIcons';
import {
  clampContextMenuPosition,
  resolveEditorContextMenuStates,
  type EditorContextMenuImageTarget,
} from '../utils/editorContextMenuHelpers';

export interface EditorContextMenuProps {
  position: { x: number; y: number };
  readOnly: boolean;
  editable: boolean;
  hasSelection: boolean;
  canFormatMarkdown: boolean;
  imageTarget?: EditorContextMenuImageTarget | null;
  onClose: () => void;
  onFormatMarkdown: () => void;
  onCopyImageMarkdown?: (target: EditorContextMenuImageTarget) => void;
  onCopyImageSrc?: (target: EditorContextMenuImageTarget) => void;
  onCut: () => void;
  onCopy: () => void;
  onPaste: () => void;
  onSelectAll: () => void;
  onCopyRichText: () => void;
  onCopyWeChatHtml?: () => void;
}

export const EditorContextMenu: React.FC<EditorContextMenuProps> = ({
  position,
  readOnly,
  editable,
  hasSelection,
  canFormatMarkdown,
  imageTarget,
  onClose,
  onFormatMarkdown,
  onCopyImageMarkdown,
  onCopyImageSrc,
  onCut,
  onCopy,
  onPaste,
  onSelectAll,
  onCopyRichText,
  onCopyWeChatHtml,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState(() =>
    clampContextMenuPosition(
      position.x,
      position.y,
      260,
      296,
      typeof window !== 'undefined' ? window.innerWidth : 1280,
      typeof window !== 'undefined' ? window.innerHeight : 800
    )
  );

  useLayoutEffect(() => {
    const el = menuRef.current;
    const width = el?.offsetWidth || 260;
    const height = el?.offsetHeight || 296;
    setCoords(
      clampContextMenuPosition(
        position.x,
        position.y,
        width,
        height,
        window.innerWidth,
        window.innerHeight
      )
    );
  }, [position.x, position.y]);

  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    const handleDismiss = () => onClose();

    window.addEventListener('mousedown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleDismiss, true);
    window.addEventListener('blur', handleDismiss);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleDismiss, true);
      window.removeEventListener('blur', handleDismiss);
    };
  }, [onClose]);

  const itemStates = resolveEditorContextMenuStates({
    readOnly,
    editable,
    hasSelection,
    canFormatMarkdown,
  });

  const keepSelectionFocus = (e: React.MouseEvent) => {
    e.preventDefault();
  };

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label="Markdown 正文右键菜单"
      onContextMenu={(e) => e.preventDefault()}
      style={{ left: coords.x, top: coords.y }}
      className="no-print fixed z-50 min-w-[252px] w-max max-w-[300px] rounded-xl border border-hairline bg-surface p-1 shadow-lg text-xs text-ink select-none"
    >
      {/* Image-specific quick copy actions in Preview mode */}
      {imageTarget && onCopyImageMarkdown && (
        <>
          <button
            type="button"
            role="menuitem"
            onMouseDown={keepSelectionFocus}
            onClick={() => {
              onClose();
              onCopyImageMarkdown(imageTarget);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left font-medium text-ink hover:bg-subtle transition-colors cursor-pointer"
          >
            <Image className="w-3.5 h-3.5 text-accent shrink-0" aria-hidden="true" />
            <span>复制图片 Markdown</span>
          </button>
          {onCopyImageSrc && (
            <button
              type="button"
              role="menuitem"
              onMouseDown={keepSelectionFocus}
              onClick={() => {
                onClose();
                onCopyImageSrc(imageTarget);
              }}
              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
            >
              <Link2 className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
              <span>复制图片链接</span>
            </button>
          )}
          <div className="my-1 h-px bg-hairline" aria-hidden="true" />
        </>
      )}

      {/* Prominent Markdown Formatting Action */}
      <button
        type="button"
        role="menuitem"
        disabled={itemStates.formatDisabled}
        title={itemStates.formatDisabledReason || '整理 Markdown 格式（Shift+Alt+F）'}
        onMouseDown={keepSelectionFocus}
        onClick={() => {
          onClose();
          onFormatMarkdown();
        }}
        className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left transition-colors ${
          itemStates.formatDisabled
            ? 'text-ink-muted/50 cursor-not-allowed'
            : 'hover:bg-subtle font-medium text-ink cursor-pointer'
        }`}
      >
        <span className="flex items-center gap-2 min-w-0">
          <Sparkles
            className={`w-3.5 h-3.5 shrink-0 ${
              itemStates.formatDisabled ? 'text-ink-muted/50' : 'text-accent'
            }`}
            aria-hidden="true"
          />
          <span className="truncate">
            {readOnly ? '整理 Markdown 格式（只读）' : '整理 Markdown 格式'}
          </span>
        </span>
        <span className="text-[10px] text-ink-muted shrink-0">Shift+Alt+F</span>
      </button>

      <div className="my-1 h-px bg-hairline" aria-hidden="true" />

      {/* Basic Edit / Read Actions */}
      <button
        type="button"
        role="menuitem"
        disabled={itemStates.cutDisabled}
        onMouseDown={keepSelectionFocus}
        onClick={() => {
          onClose();
          onCut();
        }}
        className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left transition-colors ${
          itemStates.cutDisabled
            ? 'text-ink-muted/50 cursor-not-allowed'
            : 'hover:bg-subtle cursor-pointer'
        }`}
      >
        <span className="flex items-center gap-2">
          <Scissors className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
          <span>剪切</span>
        </span>
        <span className="text-[10px] text-ink-muted">Ctrl+X</span>
      </button>

      <button
        type="button"
        role="menuitem"
        disabled={itemStates.copyDisabled}
        onMouseDown={keepSelectionFocus}
        onClick={() => {
          onClose();
          onCopy();
        }}
        className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left transition-colors ${
          itemStates.copyDisabled
            ? 'text-ink-muted/50 cursor-not-allowed'
            : 'hover:bg-subtle cursor-pointer'
        }`}
      >
        <span className="flex items-center gap-2">
          <Copy className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
          <span>复制</span>
        </span>
        <span className="text-[10px] text-ink-muted">Ctrl+C</span>
      </button>

      <button
        type="button"
        role="menuitem"
        disabled={itemStates.pasteDisabled}
        onMouseDown={keepSelectionFocus}
        onClick={() => {
          onClose();
          onPaste();
        }}
        className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left transition-colors ${
          itemStates.pasteDisabled
            ? 'text-ink-muted/50 cursor-not-allowed'
            : 'hover:bg-subtle cursor-pointer'
        }`}
      >
        <span className="flex items-center gap-2">
          <ClipboardPaste className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
          <span>粘贴</span>
        </span>
        <span className="text-[10px] text-ink-muted">Ctrl+V</span>
      </button>

      <button
        type="button"
        role="menuitem"
        disabled={itemStates.selectAllDisabled}
        onMouseDown={keepSelectionFocus}
        onClick={() => {
          onClose();
          onSelectAll();
        }}
        className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
      >
        <span className="flex items-center gap-2">
          <CheckSquare className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
          <span>全选</span>
        </span>
        <span className="text-[10px] text-ink-muted">Ctrl+A</span>
      </button>

      <div className="my-1 h-px bg-hairline" aria-hidden="true" />

      {/* Rich Copy Actions */}
      <button
        type="button"
        role="menuitem"
        onMouseDown={keepSelectionFocus}
        onClick={() => {
          onClose();
          onCopyRichText();
        }}
        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
      >
        <FileText className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
        <span>复制为富文本格式</span>
      </button>

      {onCopyWeChatHtml && (
        <button
          type="button"
          role="menuitem"
          onMouseDown={keepSelectionFocus}
          onClick={() => {
            onClose();
            onCopyWeChatHtml();
          }}
          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
        >
          <MessageSquareShare className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
          <span>复制为公众号排版</span>
        </button>
      )}
    </div>
  );
};

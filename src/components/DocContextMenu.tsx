import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Copy,
  FileCode,
  FileText,
  FolderOpen,
  History,
  MessageSquareShare,
  Pencil,
  Pin,
  PinOff,
  Printer,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  X,
} from './ThemedIcons';
import type { DocKind } from '../types/editor';

export interface DocContextMenuTarget {
  docId?: string;
  title: string;
  filePath?: string;
  docKind?: DocKind;
  isPinned: boolean;
}

interface DocContextMenuProps {
  target: DocContextMenuTarget;
  position: { x: number; y: number };
  isNativeDesktop: boolean;
  canCloseOthers?: boolean;
  canCloseRight?: boolean;
  canReopenClosedTab?: boolean;
  onClose: () => void;
  onTogglePin: () => void;
  onRename?: () => void;
  onCopyPath: () => void;
  onSave?: () => void;
  onReveal?: () => void;
  onExportHtml: () => void;
  onConvertToMarkdown?: () => void;
  onPrintPdf: () => void;
  onFormatMarkdown?: () => void;
  onCopyRichText: () => void;
  onCopyWeChatHtml?: () => void;
  onOpenHistory?: () => void;
  onTrashFile?: () => void;
  onCloseTab?: () => void;
  onCloseOtherTabs?: () => void;
  onCloseRightTabs?: () => void;
  onReopenClosedTab?: () => void;
}

export const DocContextMenu: React.FC<DocContextMenuProps> = React.memo(({
  target,
  position,
  isNativeDesktop,
  canCloseOthers = false,
  canCloseRight = false,
  canReopenClosedTab = false,
  onClose,
  onTogglePin,
  onRename,
  onCopyPath,
  onSave,
  onReveal,
  onExportHtml,
  onConvertToMarkdown,
  onPrintPdf,
  onFormatMarkdown,
  onCopyRichText,
  onCopyWeChatHtml,
  onOpenHistory,
  onTrashFile,
  onCloseTab,
  onCloseOtherTabs,
  onCloseRightTabs,
  onReopenClosedTab,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      const targetNode = e.target as HTMLElement | null;
      if (menuRef.current && targetNode && menuRef.current.contains(targetNode)) {
        return;
      }
      // When right-clicking another tab directly, let its onContextMenu reposition
      // the menu in-place without an unnecessary close+remount cycle.
      if (e.button === 2 && targetNode?.closest?.('[data-tab-context-target="1"]')) {
        return;
      }
      onCloseRef.current();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseRef.current();
      }
    };
    window.addEventListener('mousedown', handlePointerDown, { capture: true });
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown, { capture: true });
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const menuContent = (
    <div
      ref={menuRef}
      role="menu"
      aria-label="文档操作菜单"
      onMouseDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
      style={{
        left: position.x,
        top: position.y,
        contain: 'layout style',
      }}
      className="fixed z-50 w-48 rounded-xl border border-hairline bg-surface p-1 shadow-lg text-xs text-ink select-none"
    >
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onClose();
          onTogglePin();
        }}
        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
      >
        {target.isPinned ? (
          <>
            <PinOff className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
            <span>取消置顶</span>
          </>
        ) : (
          <>
            <Pin className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
            <span>置顶文稿</span>
          </>
        )}
      </button>

      {onRename && (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onClose();
            onRename();
          }}
          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
        >
          <Pencil className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
          <span>重命名</span>
        </button>
      )}

      <button
        type="button"
        role="menuitem"
        disabled={!target.filePath}
        onClick={() => {
          onClose();
          onCopyPath();
        }}
        className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left transition-colors ${
          target.filePath
            ? 'hover:bg-subtle cursor-pointer'
            : 'text-ink-muted/50 cursor-not-allowed'
        }`}
      >
        <Copy className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
        <span>{target.filePath ? '复制路径' : '复制路径（未保存）'}</span>
      </button>

      {onSave && (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onClose();
            onSave();
          }}
          className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <Save className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
            <span>保存</span>
          </span>
          <span className="text-[10px] text-ink-muted">Ctrl+S</span>
        </button>
      )}

      {isNativeDesktop && target.filePath && onReveal && (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onClose();
            onReveal();
          }}
          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
        >
          <FolderOpen className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
          <span>打开所在文件夹</span>
        </button>
      )}

      <div className="my-1 h-px bg-hairline" aria-hidden="true" />

      {onFormatMarkdown && (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onClose();
            onFormatMarkdown();
          }}
          className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <Sparkles className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
            <span>整理 Markdown 格式</span>
          </span>
          <span className="text-[10px] text-ink-muted">Shift+Alt+F</span>
        </button>
      )}

      {target.docKind === 'docx' && onConvertToMarkdown && (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onClose();
            onConvertToMarkdown();
          }}
          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
        >
          <FileText className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
          <span>转为 Markdown</span>
        </button>
      )}

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onClose();
          onExportHtml();
        }}
        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
      >
        <FileCode className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
        <span>导出独立 HTML</span>
      </button>

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onClose();
          onPrintPdf();
        }}
        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
      >
        <Printer className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
        <span>打印 / 导出 PDF</span>
      </button>

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onClose();
          onCopyRichText();
        }}
        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
      >
        <Copy className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
        <span>复制为富文本格式</span>
      </button>

      {onCopyWeChatHtml && target.docKind !== 'pdf' && target.docKind !== 'image' && (
        <button
          type="button"
          role="menuitem"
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

      {onOpenHistory && target.docKind !== 'pdf' && target.docKind !== 'image' && (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onClose();
            onOpenHistory();
          }}
          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
        >
          <History className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
          <span>本地历史快照</span>
        </button>
      )}

      {onTrashFile && isNativeDesktop && target.filePath && (
        <>
          <div className="my-1 h-px bg-hairline" aria-hidden="true" />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose();
              onTrashFile();
            }}
            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-rose-600 dark:text-rose-400 hover:bg-subtle transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>移至回收站</span>
          </button>
        </>
      )}

      {(onCloseTab || canCloseOthers) && (
        <>
          <div className="my-1 h-px bg-hairline" aria-hidden="true" />

          {onCloseTab && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onClose();
                onCloseTab();
              }}
              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
              <span>关闭标签</span>
            </button>
          )}

          {canCloseRight && onCloseRightTabs && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onClose();
                onCloseRightTabs();
              }}
              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
            >
              <span className="w-3.5 h-3.5" aria-hidden="true" />
              <span>关闭右侧标签</span>
            </button>
          )}

          {canCloseOthers && onCloseOtherTabs && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onClose();
                onCloseOtherTabs();
              }}
              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
            >
              <span className="w-3.5 h-3.5" aria-hidden="true" />
              <span>关闭其他标签</span>
            </button>
          )}

          {canReopenClosedTab && onReopenClosedTab && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onClose();
                onReopenClosedTab();
              }}
              className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <RotateCcw className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                <span>恢复刚关闭标签</span>
              </span>
              <span className="text-[10px] text-ink-muted">Ctrl+Shift+T</span>
            </button>
          )}
        </>
      )}
    </div>
  );

  if (typeof document === 'undefined') return menuContent;
  return createPortal(menuContent, document.body);
});
DocContextMenu.displayName = 'DocContextMenu';

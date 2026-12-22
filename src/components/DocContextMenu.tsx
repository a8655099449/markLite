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
import { useI18n } from '../i18n';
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
  const { tr } = useI18n();
  const menuRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      const targetNode = e.target as HTMLElement | null;
      if (menuRef.current && targetNode && menuRef.current.contains(targetNode)) {
        return;
      }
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
      aria-label={tr('文档操作菜单', 'Document actions')}
      onMouseDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
      style={{
        left: position.x,
        top: position.y,
        contain: 'layout style',
      }}
      className="fixed z-50 min-w-[200px] w-max max-w-[272px] rounded-xl border border-hairline bg-surface p-1 shadow-lg text-xs text-ink select-none"
    >
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onClose();
          onTogglePin();
        }}
        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
      >
        {target.isPinned ? (
          <>
            <PinOff className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
            <span>{tr('取消置顶', 'Unpin')}</span>
          </>
        ) : (
          <>
            <Pin className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
            <span>{tr('置顶文稿', 'Pin Document')}</span>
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
          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
        >
          <Pencil className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
          <span>{tr('重命名', 'Rename')}</span>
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
        className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left transition-colors whitespace-nowrap ${
          target.filePath
            ? 'hover:bg-subtle cursor-pointer'
            : 'text-ink-muted/50 cursor-not-allowed'
        }`}
      >
        <Copy className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
        <span>
          {target.filePath
            ? tr('复制路径', 'Copy Path')
            : tr('复制路径（未保存）', 'Copy Path (Unsaved)')}
        </span>
      </button>

      {onSave && (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onClose();
            onSave();
          }}
          className="w-full flex items-center justify-between gap-4 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
        >
          <span className="flex items-center gap-2">
            <Save className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
            <span>{tr('保存', 'Save')}</span>
          </span>
          <span className="text-[10px] text-ink-muted shrink-0">Ctrl+S</span>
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
          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
        >
          <FolderOpen className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
          <span>{tr('打开所在文件夹', 'Reveal in Folder')}</span>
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
          className="w-full flex items-center justify-between gap-4 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
        >
          <span className="flex items-center gap-2">
            <Sparkles className="w-3.5 h-3.5 text-accent shrink-0" aria-hidden="true" />
            <span>{tr('格式整理', 'Format Document')}</span>
          </span>
          <span className="text-[10px] text-ink-muted shrink-0">Shift+Alt+F</span>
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
          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
        >
          <FileText className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
          <span>{tr('转为 Markdown', 'Convert to Markdown')}</span>
        </button>
      )}

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onClose();
          onExportHtml();
        }}
        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
      >
        <FileCode className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
        <span>{tr('导出独立 HTML', 'Export Standalone HTML')}</span>
      </button>

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onClose();
          onPrintPdf();
        }}
        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
      >
        <Printer className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
        <span>{tr('打印 / 导出 PDF', 'Print / Export PDF')}</span>
      </button>

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onClose();
          onCopyRichText();
        }}
        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
      >
        <Copy className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
        <span>{tr('复制为富文本格式', 'Copy as Rich Text')}</span>
      </button>

      {onCopyWeChatHtml && target.docKind !== 'pdf' && target.docKind !== 'image' && (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onClose();
            onCopyWeChatHtml();
          }}
          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
        >
          <MessageSquareShare className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
          <span>{tr('复制为公众号排版', 'Copy for WeChat')}</span>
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
          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
        >
          <History className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
          <span>{tr('本地历史快照', 'Local History')}</span>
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
            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-rose-600 dark:text-rose-400 hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{tr('移至回收站', 'Move to Trash')}</span>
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
              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
            >
              <X className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
              <span>{tr('关闭标签', 'Close Tab')}</span>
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
              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
            >
              <span className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{tr('关闭右侧标签', 'Close Tabs to the Right')}</span>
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
              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
            >
              <span className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{tr('关闭其他标签', 'Close Other Tabs')}</span>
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
              className="w-full flex items-center justify-between gap-4 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
            >
              <span className="flex items-center gap-2">
                <RotateCcw className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
                <span>{tr('恢复刚关闭标签', 'Reopen Closed Tab')}</span>
              </span>
              <span className="text-[10px] text-ink-muted shrink-0">Ctrl+Shift+T</span>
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

import React, { useEffect } from 'react';
import { Keyboard, X } from './ThemedIcons';
import { useI18n } from '../i18n';

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUT_GROUPS: Array<{
  titleZh: string;
  titleEn: string;
  items: Array<{ keys: string; keysEn?: string; descZh: string; descEn: string }>;
}> = [
  {
    titleZh: '模式与界面',
    titleEn: 'Modes & Workspace',
    items: [
      {
        keys: 'Ctrl/Cmd + 1 / 2 / 3',
        descZh: '切换直接预览 / 源代码 / 双屏',
        descEn: 'Switch Preview / Source / Split mode',
      },
      {
        keys: 'Ctrl/Cmd + \\',
        descZh: '展开/收起左侧文件与项目栏',
        descEn: 'Toggle left files & projects sidebar',
      },
      {
        keys: 'Ctrl/Cmd + Shift + O',
        descZh: '展开/收起右侧文档大纲目录',
        descEn: 'Toggle right document outline',
      },
      {
        keys: 'Alt + Z',
        descZh: '切换全屏禅模式（纯写作画布）',
        descEn: 'Toggle distraction-free Zen Mode',
      },
      {
        keys: 'Ctrl/Cmd + ,',
        descZh: '打开偏好设置',
        descEn: 'Open Preferences',
      },
      {
        keys: 'Ctrl/Cmd + /',
        descZh: '打开快捷键速查',
        descEn: 'Open Keyboard Shortcuts',
      },
    ],
  },
  {
    titleZh: '写作与多光标',
    titleEn: 'Writing & Multi-Cursor',
    items: [
      {
        keys: '/',
        descZh: '行首或空白处输入 / 呼出快捷插入菜单',
        descEn: 'Type / at line start to open quick insert menu',
      },
      {
        keys: 'Alt + 点击',
        keysEn: 'Alt + Click',
        descZh: '源码/双屏区添加多个光标同时编辑',
        descEn: 'Add multiple cursors in Source / Split mode',
      },
      {
        keys: 'Ctrl/Cmd + D',
        descZh: '源码模式下选中下一个相同词',
        descEn: 'Select next occurrence in Source mode',
      },
      {
        keys: 'Esc',
        descZh: '退出多光标 / 退出禅模式 / 取消编辑',
        descEn: 'Exit multi-cursor / exit Zen Mode / cancel edit',
      },
      {
        keys: 'Ctrl/Cmd + B / I / E / K',
        descZh: '加粗 / 斜体 / 行内代码 / 链接',
        descEn: 'Bold / Italic / Inline Code / Link',
      },
      {
        keys: 'Shift + Alt + F',
        descZh: '格式整理（表格对齐 / 中英文空格）',
        descEn: 'Format Document (align tables & CJK spacing)',
      },
      {
        keys: 'Tab / Shift + Tab',
        descZh: '表格跳格 / 多行批量缩进与反缩进',
        descEn: 'Table cell jump / multi-line indent & outdent',
      },
      {
        keys: 'Ctrl/Cmd + Z / Y',
        descZh: '撤销 / 重做（源码多光标与 Word 独立栈）',
        descEn: 'Undo / Redo (independent history stacks)',
      },
    ],
  },
  {
    titleZh: '超级面板、查找与文件',
    titleEn: 'Super Panel, Search & Files',
    items: [
      {
        keys: 'Ctrl/Cmd + P / Alt + Space',
        descZh: '呼出超级面板（找文件 / 粘贴智能识别 / 百宝箱 / 剪贴板 / todo 速记）',
        descEn: 'Open Super Panel (Files / Smart Match / Toolkit / Clipboard / Quick Todo)',
      },
      {
        keys: 'Ctrl/Cmd + Shift + P',
        descZh: '打开全局命令面板',
        descEn: 'Open Command Palette',
      },
      {
        keys: 'Ctrl/Cmd + F / H',
        descZh: '文内查找与替换（全词 / 正则 / PDF 检索）',
        descEn: 'Find & Replace in document (regex / whole word / PDF)',
      },
      {
        keys: 'Ctrl/Cmd + Shift + F',
        descZh: '全库搜索（已打开 + 磁盘工作区）与批量替换',
        descEn: 'Global Search across open tabs & workspace',
      },
      {
        keys: 'Ctrl/Cmd + N / O / W',
        descZh: '新建 / 打开本地文件 / 关闭标签',
        descEn: 'New file / Open local file / Close tab',
      },
      {
        keys: 'Ctrl/Cmd + Shift + T',
        descZh: '重新打开最近关闭的标签页',
        descEn: 'Reopen last closed tab',
      },
      {
        keys: 'Ctrl/Cmd + S / Shift + S',
        descZh: '保存 / 另存为（同时记录本地历史快照）',
        descEn: 'Save / Save As (records local history snapshot)',
      },
      {
        keys: 'Alt + 1~9',
        descZh: '快速切换第 1~9 个打开的标签页',
        descEn: 'Switch directly to open tab 1–9',
      },
    ],
  },
];

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ open, onClose }) => {
  const { isEn, tr } = useI18n();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-black/35 flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-modal-title"
        className="w-full max-w-md max-h-[85vh] rounded-2xl bg-surface border border-hairline text-ink flex flex-col overflow-hidden shadow-xl"
      >
        <div className="px-5 py-3.5 border-b border-hairline flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-accent" aria-hidden="true" />
            <h2 id="shortcuts-modal-title" className="text-sm font-semibold">
              {tr('快捷键速查', 'Keyboard Shortcuts')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr('关闭快捷键面板', 'Close keyboard shortcuts')}
            className="w-7 h-7 rounded-lg flex items-center justify-center text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 text-xs">
          {SHORTCUT_GROUPS.map((group) => (
            <section key={group.titleEn} className="space-y-2">
              <h3 className="text-[11px] font-semibold text-ink-muted tracking-wide">
                {isEn ? group.titleEn : group.titleZh}
              </h3>
              <div className="space-y-1.5">
                {group.items.map((item) => (
                  <div
                    key={item.keys}
                    className="flex items-center justify-between gap-3 py-1 border-b border-hairline/50 last:border-b-0"
                  >
                    <span className="text-ink-secondary">
                      {isEn ? item.descEn : item.descZh}
                    </span>
                    <kbd className="font-code text-[11px] px-2 py-0.5 rounded-md bg-canvas border border-hairline text-ink shrink-0 whitespace-nowrap">
                      {isEn && item.keysEn ? item.keysEn : item.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
};

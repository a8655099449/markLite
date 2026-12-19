import React, { useEffect } from 'react';
import { Keyboard, X } from './ThemedIcons';

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUT_GROUPS: Array<{
  title: string;
  items: Array<{ keys: string; desc: string }>;
}> = [
  {
    title: '模式与界面',
    items: [
      { keys: 'Ctrl/Cmd + 1 / 2 / 3', desc: '切换直接预览 / 源代码 / 双屏' },
      { keys: 'Ctrl/Cmd + \\', desc: '展开/收起左侧文件与项目栏' },
      { keys: 'Ctrl/Cmd + Shift + O', desc: '展开/收起右侧文档大纲目录' },
      { keys: 'Alt + Z', desc: '切换全屏禅模式（纯写作画布）' },
      { keys: 'Ctrl/Cmd + ,', desc: '打开偏好设置' },
      { keys: 'Ctrl/Cmd + /', desc: '打开快捷键速查' },
    ],
  },
  {
    title: '写作与多光标',
    items: [
      { keys: '/', desc: '行首或空白处输入 / 呼出快捷插入菜单' },
      { keys: 'Alt + 点击', desc: '源码/双屏区添加多个光标同时编辑' },
      { keys: 'Ctrl/Cmd + D', desc: '源码模式下选中下一个相同词' },
      { keys: 'Esc', desc: '退出多光标 / 退出禅模式 / 取消编辑' },
      { keys: 'Ctrl/Cmd + B / I / E / K', desc: '加粗 / 斜体 / 行内代码 / 链接' },
      { keys: 'Shift + Alt + F', desc: '一键整理当前 Markdown 格式与表格对齐' },
      { keys: 'Tab / Shift + Tab', desc: '表格跳格 / 多行批量缩进与反缩进' },
      { keys: 'Shift + Alt + F', desc: '整理当前 Markdown 文档格式（表格对齐 / 中英文空格）' },
      { keys: 'Ctrl/Cmd + Z / Y', desc: '撤销 / 重做（源码多光标与 Word 独立栈）' },
    ],
  },
  {
    title: '查找、导航与文件',
    items: [
      { keys: 'Ctrl/Cmd + P', desc: '快速模糊打开文件（支持工作区全目录）' },
      { keys: 'Ctrl/Cmd + Shift + P', desc: '打开全局命令面板' },
      { keys: 'Ctrl/Cmd + F / H', desc: '文内查找与替换（全词 / 正则 / PDF 检索）' },
      { keys: 'Ctrl/Cmd + Shift + F', desc: '全库搜索（已打开 + 磁盘工作区）与批量替换' },
      { keys: 'Ctrl/Cmd + N / O / W', desc: '新建 / 打开本地文件 / 关闭标签' },
      { keys: 'Ctrl/Cmd + Shift + T', desc: '重新打开最近关闭的标签页' },
      { keys: 'Ctrl/Cmd + S / Shift + S', desc: '保存 / 另存为（同时记录本地历史快照）' },
      { keys: 'Alt + 1~9', desc: '快速切换第 1~9 个打开的标签页' },
    ],
  },
];

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ open, onClose }) => {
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
              快捷键速查
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭快捷键面板"
            className="w-7 h-7 rounded-lg flex items-center justify-center text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 text-xs">
          {SHORTCUT_GROUPS.map((group) => (
            <section key={group.title} className="space-y-2">
              <h3 className="text-[11px] font-semibold text-ink-muted uppercase tracking-wider">
                {group.title}
              </h3>
              <div className="space-y-1.5">
                {group.items.map((item) => (
                  <div
                    key={item.keys}
                    className="flex items-center justify-between gap-3 py-1 border-b border-hairline/50 last:border-b-0"
                  >
                    <span className="text-ink-secondary">{item.desc}</span>
                    <kbd className="font-code text-[11px] px-2 py-0.5 rounded-md bg-canvas border border-hairline text-ink shrink-0">
                      {item.keys}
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

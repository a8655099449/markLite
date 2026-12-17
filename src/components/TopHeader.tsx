import React, { useRef } from 'react';
import { Download, ImagePlus, PanelLeft } from 'lucide-react';
import { MINIMALIST_THEMES } from '../constants/themes';
import type { EditorMode, ThemeId } from '../types/editor';

interface TopHeaderProps {
  title: string;
  onTitleChange: (nextTitle: string) => void;
  mode: EditorMode;
  onModeChange: (nextMode: EditorMode) => void;
  theme: ThemeId;
  onThemeChange: (nextTheme: ThemeId) => void;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onUploadImages: (files: File[]) => void;
  onExportMarkdown: () => void;
}

export const TopHeader: React.FC<TopHeaderProps> = ({
  title,
  onTitleChange,
  mode,
  onModeChange,
  theme,
  onThemeChange,
  sidebarOpen,
  onToggleSidebar,
  onUploadImages,
  onExportMarkdown,
}) => {
  const imageInputRef = useRef<HTMLInputElement>(null);
  const currentThemeObj =
    MINIMALIST_THEMES.find((t) => t.id === theme) || MINIMALIST_THEMES[0];

  const cycleTheme = () => {
    const idx = MINIMALIST_THEMES.findIndex((t) => t.id === theme);
    const next = MINIMALIST_THEMES[(idx + 1) % MINIMALIST_THEMES.length];
    onThemeChange(next.id);
  };

  return (
    <header className="h-12 px-4 md:px-6 border-b border-hairline bg-canvas flex items-center justify-between gap-3 select-none shrink-0">
      {/* Left: Quiet Drawer Toggle + Clean Inline Title */}
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <button
          type="button"
          onClick={onToggleSidebar}
          aria-pressed={sidebarOpen}
          aria-label="打开或收起文稿侧栏"
          title="文稿与大纲 (Ctrl+\)"
          className={`p-1.5 rounded-md transition-colors cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-accent ${
            sidebarOpen
              ? 'bg-subtle text-ink'
              : 'text-ink-muted hover:text-ink hover:bg-subtle'
          }`}
        >
          <PanelLeft className="w-4 h-4" aria-hidden="true" />
        </button>

        <input
          type="text"
          aria-label="文档标题"
          value={title}
          onChange={(e) => onTitleChange(e.target.value)}
          placeholder="无标题"
          className="text-sm font-medium text-ink bg-transparent px-1.5 py-1 rounded min-w-0 w-24 sm:w-40 md:w-52 truncate hover:bg-subtle/60 focus:bg-subtle focus:outline-none transition-colors"
        />
      </div>

      {/* Center: The 3 Core Modes — Pure Typography Switch */}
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
              className={`px-3 py-1 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-accent ${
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

      {/* Right: Quiet Minimalist Style Picker + Image Upload + Export */}
      <div className="flex items-center justify-end gap-1.5 flex-1 min-w-0">
        {/* Desktop 5-Style Text Selector */}
        <div
          role="group"
          aria-label="极简主题风格"
          className="hidden lg:flex items-center gap-0.5 mr-1 shrink-0"
        >
          {MINIMALIST_THEMES.map((t) => {
            const active = theme === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onThemeChange(t.id)}
                aria-pressed={active}
                title={t.subtitle}
                className={`px-2 py-1 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-accent ${
                  active
                    ? 'bg-subtle text-ink font-semibold'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {t.name}
              </button>
            );
          })}
        </div>

        {/* Compact Mobile/Tablet Style Cycle Button */}
        <button
          type="button"
          onClick={cycleTheme}
          aria-label={`切换主题风格，当前为${currentThemeObj.name}`}
          title="点击切换极简风格"
          className="lg:hidden px-2 py-1 text-xs rounded-md text-ink-secondary hover:text-ink hover:bg-subtle transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {currentThemeObj.name}
        </button>

        {/* Quiet Image Upload Button */}
        <button
          type="button"
          onClick={() => imageInputRef.current?.click()}
          aria-label="插入图片"
          title="上传图片（亦支持直接粘贴或拖拽图片到画布）"
          className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded-md text-ink-secondary hover:text-ink hover:bg-subtle transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-accent"
        >
          <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="hidden xl:inline">图片</span>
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

        {/* Quiet Export Action */}
        <button
          type="button"
          onClick={onExportMarkdown}
          aria-label="导出 Markdown"
          title="导出当前 .md 文件"
          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md border border-hairline text-ink-secondary hover:text-ink hover:bg-subtle transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-accent"
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">导出</span>
        </button>
      </div>
    </header>
  );
};

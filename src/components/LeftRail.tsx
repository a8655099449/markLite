import React from 'react';
import { FilePlus, FolderOpen, PanelLeft, Save, Settings } from 'lucide-react';
import { BrandMark } from './BrandMark';

interface LeftRailProps {
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onCreateNewFile: () => void;
  onOpenLocalFile: () => void;
  onSaveCurrentFile: () => void;
  onOpenSettings: () => void;
  isDirty?: boolean;
  hasUpdateAvailable?: boolean;
}

export const LeftRail: React.FC<LeftRailProps> = ({
  sidebarOpen,
  onToggleSidebar,
  onCreateNewFile,
  onOpenLocalFile,
  onSaveCurrentFile,
  onOpenSettings,
  isDirty = false,
  hasUpdateAvailable = false,
}) => {
  return (
    <nav
      aria-label="主功能侧边栏"
      className="w-12 border-r border-hairline bg-surface flex flex-col items-center justify-between py-2.5 select-none shrink-0 z-30"
    >
      {/* Top: Brand Logo + Core File Actions */}
      <div className="flex flex-col items-center gap-1.5">
        <span
          title="MarkLite"
          className="inline-flex items-center justify-center w-8 h-8 mb-0.5"
        >
          <BrandMark className="w-6 h-6" />
        </span>

        <div className="w-5 h-px bg-hairline mb-0.5" aria-hidden="true" />

        <button
          type="button"
          onClick={onToggleSidebar}
          aria-pressed={sidebarOpen}
          aria-label="文稿与大纲侧栏"
          title="文稿与大纲 (Ctrl+\)"
          className={`w-9 h-9 rounded-lg flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-accent ${
            sidebarOpen
              ? 'bg-subtle text-ink'
              : 'text-ink-muted hover:text-ink hover:bg-subtle/80'
          }`}
        >
          <PanelLeft className="w-4 h-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onCreateNewFile}
          aria-label="新建文件"
          title="新建文件 (Ctrl+N)"
          className="w-9 h-9 rounded-lg flex items-center justify-center text-ink-muted hover:text-ink hover:bg-subtle/80 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-accent"
        >
          <FilePlus className="w-4 h-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onOpenLocalFile}
          aria-label="打开本地文件"
          title="打开本地文件 (Ctrl+O)"
          className="w-9 h-9 rounded-lg flex items-center justify-center text-ink-muted hover:text-ink hover:bg-subtle/80 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-accent"
        >
          <FolderOpen className="w-4 h-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onSaveCurrentFile}
          aria-label="保存文件"
          title={isDirty ? '保存本地文件 (有未保存修改 · Ctrl+S)' : '保存文件 (Ctrl+S)'}
          className={`relative w-9 h-9 rounded-lg flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-accent ${
            isDirty
              ? 'text-ink hover:bg-subtle/80'
              : 'text-ink-muted hover:text-ink hover:bg-subtle/80'
          }`}
        >
          <Save className="w-4 h-4" aria-hidden="true" />
          {isDirty && (
            <span
              aria-hidden="true"
              className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-accent"
            />
          )}
        </button>
      </div>

      {/* Bottom-left: Settings Button */}
      <div className="flex flex-col items-center">
        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="设置"
          title="偏好设置与图片路径 (Ctrl+,)"
          className="relative w-10 py-1.5 rounded-lg flex flex-col items-center justify-center gap-0.5 text-ink-muted hover:text-ink hover:bg-subtle/80 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-accent"
        >
          <Settings className="w-4 h-4" aria-hidden="true" />
          <span className="text-[10px] leading-none">设置</span>
          {hasUpdateAvailable && (
            <span
              aria-hidden="true"
              className="absolute top-1 right-2 w-1.5 h-1.5 rounded-full bg-accent"
            />
          )}
        </button>
      </div>
    </nav>
  );
};

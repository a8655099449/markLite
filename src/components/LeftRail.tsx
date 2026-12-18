import React from 'react';
import { Keyboard, PanelLeft, Settings } from 'lucide-react';
import { BrandMark } from './BrandMark';

interface LeftRailProps {
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onOpenSettings: () => void;
  onOpenShortcuts: () => void;
  hasUpdateAvailable?: boolean;
}

export const LeftRail: React.FC<LeftRailProps> = ({
  sidebarOpen,
  onToggleSidebar,
  onOpenSettings,
  onOpenShortcuts,
  hasUpdateAvailable = false,
}) => {
  return (
    <nav
      aria-label="主功能侧边栏"
      className="no-print w-12 border-r border-hairline bg-surface flex flex-col items-center justify-between py-2.5 select-none shrink-0 z-30"
    >
      {/* Top: Brand Logo + Sidebar Drawer Toggle */}
      <div className="flex flex-col items-center gap-1.5 w-full">
        <div
          data-tauri-drag-region
          title="MarkLite"
          className="w-full flex items-center justify-center py-0.5"
        >
          <BrandMark className="w-6 h-6 pointer-events-none" />
        </div>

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
      </div>

      {/* Bottom-left: Shortcuts & Settings */}
      <div className="flex flex-col items-center gap-1">
        <button
          type="button"
          onClick={onOpenShortcuts}
          aria-label="快捷键速查"
          title="快捷键速查 (Ctrl+/)"
          className="w-9 h-9 rounded-lg flex items-center justify-center text-ink-muted hover:text-ink hover:bg-subtle/80 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-accent"
        >
          <Keyboard className="w-4 h-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="设置"
          title="偏好设置与图片路径 (Ctrl+,)"
          className="relative w-9 h-9 rounded-lg flex items-center justify-center text-ink-muted hover:text-ink hover:bg-subtle/80 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-accent"
        >
          <Settings className="w-4 h-4" aria-hidden="true" />
          {hasUpdateAvailable && (
            <span
              aria-hidden="true"
              className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-accent"
            />
          )}
        </button>
      </div>
    </nav>
  );
};

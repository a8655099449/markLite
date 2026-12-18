import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  ExternalLink,
  FolderOpen,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { MINIMALIST_THEMES } from '../constants/themes';
import {
  APP_VERSION,
  DEFAULT_GITHUB_REPO,
  OPEN_SOURCE_LICENSE,
} from '../constants/version';
import type { DesktopUpdateController } from '../hooks/useDesktopUpdate';
import type {
  CanvasWidthMode,
  EditorSettings,
  ProseFontMode,
  SaveMode,
  ThemeId,
} from '../types/editor';
import {
  getPdfRuntimeStatus,
  hasBrowserDirectoryPicker,
  installPdfRuntime,
  isImageContextMenuRegistered,
  isMarkdownContextMenuRegistered,
  isTauriNativeClient,
  openWindowsDefaultApps,
  removePdfRuntime,
  setImageContextMenu,
  setMarkdownContextMenu,
  type PdfRuntimeStatus,
} from '../utils/localFileBridge';
import { detectClientOs, parseGitHubRepo } from '../utils/updater';
import { BrandMark } from './BrandMark';
import { ReleaseNotes } from './ReleaseNotes';
import { UpdateControls } from './UpdateControls';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  theme: ThemeId;
  onThemeChange: (nextTheme: ThemeId) => void;
  settings: EditorSettings;
  onUpdateSettings: (patch: Partial<EditorSettings>) => void;
  onPickCustomImageDir: () => void;
  onResetCustomImageDir: () => void;
  onPickDefaultDocDir: () => void;
  onResetDefaultDocDir: () => void;
  updateController: DesktopUpdateController;
}

const THEME_SWATCH_CLASSES: Record<ThemeId, string> = {
  pure: 'bg-[#fafafa] border-[#d4d4d8]',
  paper: 'bg-[#f6f4ef] border-[#d0c9bc]',
  mist: 'bg-[#e6ebef] border-[#c2ced7]',
  obsidian: 'bg-[#17191d] border-[#363b45]',
  pine: 'bg-[#171e1c] border-[#33423e]',
};

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  theme,
  onThemeChange,
  settings,
  onUpdateSettings,
  onPickCustomImageDir,
  onResetCustomImageDir,
  onPickDefaultDocDir,
  onResetDefaultDocDir,
  updateController,
}) => {
  const { updateResult, checking: checkingUpdate, installer, check } =
    updateController;
  const updateResultRef = useRef<HTMLDivElement>(null);
  const isNative = isTauriNativeClient();
  const isWindowsNative = isNative && detectClientOs() === 'windows';

  const [contextMenuEnabled, setContextMenuEnabled] = useState(false);
  const [contextMenuBusy, setContextMenuBusy] = useState(false);
  const [imageMenuEnabled, setImageMenuEnabled] = useState(false);
  const [imageMenuBusy, setImageMenuBusy] = useState(false);
  const [integrationHint, setIntegrationHint] = useState<string | null>(null);
  const [pdfExtStatus, setPdfExtStatus] = useState<PdfRuntimeStatus | null>(null);
  const [pdfExtBusy, setPdfExtBusy] = useState(false);
  const [pdfExtHint, setPdfExtHint] = useState<string | null>(null);
  const [showRepoEditor, setShowRepoEditor] = useState(false);

  useEffect(() => {
    if (!open || !isNative) return;
    void getPdfRuntimeStatus().then(setPdfExtStatus);
  }, [open, isNative]);

  useEffect(() => {
    if (!open || !isWindowsNative) return;
    void isMarkdownContextMenuRegistered().then(setContextMenuEnabled);
    void isImageContextMenuRegistered().then(setImageMenuEnabled);
  }, [open, isWindowsNative]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (open && updateResult && updateResultRef.current) {
      updateResultRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    }
  }, [open, updateResult]);

  if (!open) return null;

  const activeRepoSlug =
    parseGitHubRepo(settings.githubRepo)?.slug || DEFAULT_GITHUB_REPO;

  const handleCheckUpdates = () => {
    void check(true, true);
  };

  return (
    <div
      className="fixed inset-0 z-40 bg-black/35 flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
        className="w-full max-w-lg max-h-[88vh] rounded-2xl bg-surface border border-hairline text-ink flex flex-col overflow-hidden shadow-xl"
      >
        {/* Minimalist Header */}
        <div className="px-5 py-3.5 border-b border-hairline flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandMark className="w-7 h-7 shrink-0" />
            <div className="min-w-0">
              <h2
                id="settings-modal-title"
                className="text-sm font-semibold text-ink tracking-tight"
              >
                偏好设置
              </h2>
              <p className="text-[11px] text-ink-muted tabular-nums flex items-center gap-1.5">
                <span>v{APP_VERSION}</span>
                <span aria-hidden="true">·</span>
                <span>{OPEN_SOURCE_LICENSE}</span>
                <span aria-hidden="true">·</span>
                <a
                  href={`https://github.com/${activeRepoSlug}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-ink underline underline-offset-2"
                >
                  GitHub
                </a>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭设置"
            className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Compact Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {/* 1. Appearance */}
          <section aria-labelledby="settings-appearance-heading" className="space-y-3">
            <h3
              id="settings-appearance-heading"
              className="text-xs font-semibold text-ink-secondary"
            >
              外观与阅读
            </h3>

            <div
              role="group"
              aria-label="主题风格"
              className="grid grid-cols-5 gap-1.5"
            >
              {MINIMALIST_THEMES.map((item) => {
                const active = theme === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onThemeChange(item.id)}
                    aria-pressed={active}
                    title={item.subtitle}
                    className={`flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'border-accent bg-accent-soft text-ink font-semibold'
                        : 'border-hairline bg-canvas text-ink-secondary hover:text-ink hover:bg-subtle'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`w-2.5 h-2.5 rounded-full border shrink-0 ${THEME_SWATCH_CLASSES[item.id]}`}
                    />
                    <span>{item.name}</span>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <div className="text-[11px] text-ink-muted">正文字体</div>
                <div
                  role="group"
                  aria-label="正文字体"
                  className="flex items-center p-0.5 rounded-lg bg-subtle border border-hairline"
                >
                  {(
                    [
                      { id: 'auto', label: '默认' },
                      { id: 'sans', label: '无衬线' },
                      { id: 'serif', label: '衬线' },
                    ] as ReadonlyArray<{ id: ProseFontMode; label: string }>
                  ).map((opt) => {
                    const active = settings.proseFont === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onUpdateSettings({ proseFont: opt.id })}
                        className={`flex-1 py-1 text-[11px] rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                          active
                            ? 'bg-surface text-ink font-semibold'
                            : 'text-ink-muted hover:text-ink'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1">
                <div className="text-[11px] text-ink-muted">页面宽度</div>
                <div
                  role="group"
                  aria-label="页面宽度"
                  className="flex items-center p-0.5 rounded-lg bg-subtle border border-hairline"
                >
                  {(
                    [
                      { id: 'narrow', label: '窄版' },
                      { id: 'standard', label: '标准' },
                      { id: 'wide', label: '宽屏' },
                    ] as ReadonlyArray<{ id: CanvasWidthMode; label: string }>
                  ).map((opt) => {
                    const active = settings.canvasWidth === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onUpdateSettings({ canvasWidth: opt.id })}
                        className={`flex-1 py-1 text-[11px] rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                          active
                            ? 'bg-surface text-ink font-semibold'
                            : 'text-ink-muted hover:text-ink'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <label className="inline-flex items-center gap-2 text-xs text-ink-secondary cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={settings.showWordCount}
                  onChange={(e) =>
                    onUpdateSettings({ showWordCount: e.target.checked })
                  }
                  className="w-3.5 h-3.5 rounded accent-accent cursor-pointer"
                />
                <span>显示右下角字数统计</span>
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-ink-secondary cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={Boolean(settings.typewriterScroll)}
                  onChange={(e) =>
                    onUpdateSettings({ typewriterScroll: e.target.checked })
                  }
                  className="w-3.5 h-3.5 rounded accent-accent cursor-pointer"
                />
                <span>打字机居中滚动</span>
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-ink-secondary cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={Boolean(settings.showLineNumbers)}
                  onChange={(e) =>
                    onUpdateSettings({ showLineNumbers: e.target.checked })
                  }
                  className="w-3.5 h-3.5 rounded accent-accent cursor-pointer"
                />
                <span>源码显示行号与当前行高亮</span>
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-ink-secondary cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={settings.enableRichDiagrams !== false}
                  onChange={(e) =>
                    onUpdateSettings({ enableRichDiagrams: e.target.checked })
                  }
                  className="w-3.5 h-3.5 rounded accent-accent cursor-pointer"
                />
                <span>离线数学公式与 Mermaid 图表</span>
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-ink-secondary cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={Boolean(settings.focusMode)}
                  onChange={(e) =>
                    onUpdateSettings({ focusMode: e.target.checked })
                  }
                  className="w-3.5 h-3.5 rounded accent-accent cursor-pointer"
                />
                <span>专注写作模式（柔化非当前段落）</span>
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-ink-secondary cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={Boolean(settings.outlineOpen)}
                  onChange={(e) =>
                    onUpdateSettings({ outlineOpen: e.target.checked })
                  }
                  className="w-3.5 h-3.5 rounded accent-accent cursor-pointer"
                />
                <span>展开右侧大纲目录面板</span>
              </label>
            </div>
          </section>

          {/* 2. Files & Images */}
          <section
            aria-labelledby="settings-files-heading"
            className="pt-4 border-t border-hairline space-y-3"
          >
            <h3
              id="settings-files-heading"
              className="text-xs font-semibold text-ink-secondary"
            >
              文件与图片
            </h3>

            {/* Default New Document Save Directory */}
            <div className="space-y-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[11px] text-ink-muted">默认新文稿保存目录</span>
                <span className="text-[10px] text-ink-muted">
                  {settings.defaultDocDir ? '新文稿自动落盘' : '按 Ctrl+S 时选择路径'}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <div
                  title={
                    settings.defaultDocDir ||
                    '未设置：新建文稿先存草稿，首次 Ctrl+S 时选择位置'
                  }
                  className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-code rounded-lg bg-canvas border border-hairline text-ink-secondary truncate"
                >
                  {settings.defaultDocDir || '未设置（新建先暂存草稿）'}
                </div>

                {(isNative || hasBrowserDirectoryPicker()) && (
                  <button
                    type="button"
                    onClick={onPickDefaultDocDir}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-xs text-ink transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>选择</span>
                  </button>
                )}

                {settings.defaultDocDir && (
                  <button
                    type="button"
                    onClick={onResetDefaultDocDir}
                    title="清除默认文稿目录"
                    className="p-1.5 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-ink-secondary hover:text-ink transition-colors shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            {/* Image Save Directory */}
            <div className="space-y-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[11px] text-ink-muted">图片保存目录</span>
                <span className="text-[10px] text-ink-muted">
                  {settings.customImageDir ? '自定义目录' : '同级 /images'}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <div
                  title={settings.customImageDir || '默认：保存在当前文档同级 /images 目录'}
                  className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-code rounded-lg bg-canvas border border-hairline text-ink-secondary truncate"
                >
                  {settings.customImageDir ||
                    (isNative
                      ? '默认：文档同级 /images 目录'
                      : '默认：浏览器本地存储')}
                </div>

                {(isNative || hasBrowserDirectoryPicker()) && (
                  <button
                    type="button"
                    onClick={onPickCustomImageDir}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-xs text-ink transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>更改</span>
                  </button>
                )}

                {settings.customImageDir && (
                  <button
                    type="button"
                    onClick={onResetCustomImageDir}
                    title="恢复默认（文档同级 /images）"
                    className="p-1.5 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-ink-secondary hover:text-ink transition-colors shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-1.5 pt-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[11px] text-ink-muted">
                  本地保存方式{isNative ? '（客户端）' : '（已授权文件）'}
                </span>
                <span className="text-[10px] text-ink-muted">
                  {(settings.saveMode || 'blur') === 'auto'
                    ? '停顿约 1 秒自动落盘'
                    : (settings.saveMode || 'blur') === 'manual'
                      ? '仅 Ctrl+S 手动落盘'
                      : '离开或失焦时自动落盘'}
                </span>
              </div>
              <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-canvas border border-hairline">
                {(
                  [
                    { id: 'auto', label: '自动保存' },
                    { id: 'blur', label: '失去焦点保存' },
                    { id: 'manual', label: '手动保存' },
                  ] as ReadonlyArray<{ id: SaveMode; label: string }>
                ).map((opt) => {
                  const active = (settings.saveMode || 'blur') === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onUpdateSettings({ saveMode: opt.id })}
                      className={`flex-1 py-1 text-[11px] rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-surface text-ink font-semibold'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Optional Image Host (PicGo / Custom Webhook) */}
            <div className="pt-2 border-t border-hairline/70 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs text-ink-secondary cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={Boolean(settings.imageHostEnabled)}
                    onChange={(e) =>
                      onUpdateSettings({ imageHostEnabled: e.target.checked })
                    }
                    className="w-3.5 h-3.5 rounded accent-accent cursor-pointer"
                  />
                  <span>粘贴图片自动上传图床（失败自动回退本地）</span>
                </label>
              </div>

              {settings.imageHostEnabled && (
                <div className="space-y-2 pl-5">
                  <div className="flex items-center gap-1.5 text-[11px]">
                    {(
                      [
                        { id: 'picgo', label: 'PicGo 本地服务' },
                        { id: 'custom', label: '自定义上传接口' },
                      ] as const
                    ).map((opt) => {
                      const active = (settings.imageHostMode || 'picgo') === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            onUpdateSettings({
                              imageHostMode: opt.id,
                              imageHostEndpoint:
                                opt.id === 'picgo' && !settings.imageHostEndpoint
                                  ? 'http://127.0.0.1:36677/upload'
                                  : settings.imageHostEndpoint,
                            })
                          }
                          className={`px-2 py-1 rounded-md border transition-colors cursor-pointer ${
                            active
                              ? 'border-accent/50 bg-subtle text-accent font-medium'
                              : 'border-hairline bg-canvas text-ink-secondary hover:text-ink'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>

                  <input
                    type="text"
                    value={settings.imageHostEndpoint || ''}
                    onChange={(e) =>
                      onUpdateSettings({ imageHostEndpoint: e.target.value })
                    }
                    placeholder={
                      (settings.imageHostMode || 'picgo') === 'picgo'
                        ? 'http://127.0.0.1:36677/upload'
                        : 'https://your-image-host.example/api/upload'
                    }
                    spellCheck={false}
                    className="w-full px-2.5 py-1.5 text-xs font-code rounded-lg bg-canvas border border-hairline text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
                  />

                  {(settings.imageHostMode || 'picgo') === 'custom' && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                      <input
                        type="password"
                        value={settings.imageHostToken || ''}
                        onChange={(e) =>
                          onUpdateSettings({ imageHostToken: e.target.value })
                        }
                        placeholder="Bearer Token（可选）"
                        spellCheck={false}
                        className="px-2 py-1.5 text-xs font-code rounded-lg bg-canvas border border-hairline text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
                      />
                      <input
                        type="text"
                        value={settings.imageHostFieldName || ''}
                        onChange={(e) =>
                          onUpdateSettings({ imageHostFieldName: e.target.value })
                        }
                        placeholder="字段名 (默认 file)"
                        spellCheck={false}
                        className="px-2 py-1.5 text-xs font-code rounded-lg bg-canvas border border-hairline text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
                      />
                      <input
                        type="text"
                        value={settings.imageHostResponsePath || ''}
                        onChange={(e) =>
                          onUpdateSettings({ imageHostResponsePath: e.target.value })
                        }
                        placeholder="JSON 路径 (如 data.url)"
                        spellCheck={false}
                        className="px-2 py-1.5 text-xs font-code rounded-lg bg-canvas border border-hairline text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>

            {isWindowsNative && (
              <div className="pt-1 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-xs text-ink-secondary cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={contextMenuEnabled}
                      disabled={contextMenuBusy}
                      onChange={async (e) => {
                        const next = e.target.checked;
                        setContextMenuBusy(true);
                        setIntegrationHint(null);
                        try {
                          const res = await setMarkdownContextMenu(next);
                          setContextMenuEnabled(res);
                          setIntegrationHint(
                            res
                              ? '已启用 .md / .docx / .pdf 右键「使用 MarkLite 打开」'
                              : '已移除右键菜单'
                          );
                        } catch (err) {
                          setIntegrationHint(
                            err instanceof Error ? err.message : '操作失败'
                          );
                        } finally {
                          setContextMenuBusy(false);
                        }
                      }}
                      className="w-3.5 h-3.5 rounded accent-accent cursor-pointer"
                    />
                    <span>右键「使用 MarkLite 打开」(.md / .docx / .pdf)</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => {
                      void openWindowsDefaultApps().catch(() => {});
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-[11px] text-ink-secondary hover:text-ink transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    <span>设为默认文档 / 图片应用</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-xs text-ink-secondary cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={imageMenuEnabled}
                      disabled={imageMenuBusy}
                      onChange={async (e) => {
                        const next = e.target.checked;
                        setImageMenuBusy(true);
                        setIntegrationHint(null);
                        try {
                          const res = await setImageContextMenu(next);
                          setImageMenuEnabled(res);
                          setIntegrationHint(
                            res
                              ? '已启用图片右键「使用 MarkLite 查看图片」，并在系统默认应用中注册全部图片格式'
                              : '已移除图片右键菜单'
                          );
                        } catch (err) {
                          setIntegrationHint(
                            err instanceof Error ? err.message : '操作失败'
                          );
                        } finally {
                          setImageMenuBusy(false);
                        }
                      }}
                      className="w-3.5 h-3.5 rounded accent-accent cursor-pointer"
                    />
                    <span>右键「使用 MarkLite 查看图片」(.png / .jpg / .webp / .gif)</span>
                  </label>

                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        if (!imageMenuEnabled) {
                          const ok = await setImageContextMenu(true);
                          setImageMenuEnabled(ok);
                        }
                        await openWindowsDefaultApps();
                        setIntegrationHint(
                          '已跳转 Windows 默认应用页，请在 MarkLite 中勾选所需图片格式设为默认查看器'
                        );
                      } catch (err) {
                        setIntegrationHint(
                          err instanceof Error ? err.message : '打开系统设置失败'
                        );
                      }
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-[11px] text-ink-secondary hover:text-ink transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    <span>设为默认图片查看器</span>
                  </button>
                </div>
                {integrationHint && (
                  <p className="text-[11px] text-accent">{integrationHint}</p>
                )}
              </div>
            )}

            {isNative && (
              <div className="pt-2 space-y-1.5 border-t border-hairline/60">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs text-ink-secondary">
                      PDF 按需阅读扩展
                    </div>
                    <div className="text-[10px] text-ink-muted truncate">
                      {pdfExtStatus?.installed
                        ? `已离线安装 (v${pdfExtStatus.version} · ${(pdfExtStatus.totalBytes / (1024 * 1024)).toFixed(2)} MB)`
                        : '默认未打包以维持 < 2MB 体积，打开 .pdf 时自动按需下载'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {!pdfExtStatus?.installed ? (
                      <button
                        type="button"
                        disabled={pdfExtBusy}
                        onClick={async () => {
                          setPdfExtBusy(true);
                          setPdfExtHint(null);
                          try {
                            const next = await installPdfRuntime(activeRepoSlug);
                            setPdfExtStatus(next);
                            setPdfExtHint('PDF 离线阅读扩展已安装完成');
                          } catch (err) {
                            setPdfExtHint(
                              err instanceof Error ? err.message : '安装 PDF 扩展失败'
                            );
                          } finally {
                            setPdfExtBusy(false);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-[11px] text-ink-secondary hover:text-ink disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <span>{pdfExtBusy ? '下载中...' : '预安装'}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={pdfExtBusy}
                        onClick={async () => {
                          setPdfExtBusy(true);
                          setPdfExtHint(null);
                          try {
                            const next = await removePdfRuntime();
                            if (next) setPdfExtStatus(next);
                            setPdfExtHint('已清理本地 PDF 扩展缓存，需要时将重新按需获取');
                          } catch (err) {
                            setPdfExtHint(
                              err instanceof Error ? err.message : '清理失败'
                            );
                          } finally {
                            setPdfExtBusy(false);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-[11px] text-ink-secondary hover:text-ink disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <span>清理缓存</span>
                      </button>
                    )}
                  </div>
                </div>
                {pdfExtHint && (
                  <p className="text-[11px] text-accent">{pdfExtHint}</p>
                )}
              </div>
            )}
          </section>

          {/* 3. Updates (Dual-engine & portable cards hidden) */}
          <section
            aria-labelledby="settings-update-heading"
            className="pt-4 border-t border-hairline space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3
                  id="settings-update-heading"
                  className="text-xs font-semibold text-ink-secondary"
                >
                  软件更新
                </h3>
                <button
                  type="button"
                  onClick={() => setShowRepoEditor((prev) => !prev)}
                  title="自定义更新仓库"
                  className="p-1 rounded text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer"
                >
                  <SlidersHorizontal className="w-3 h-3" aria-hidden="true" />
                </button>
              </div>

              <button
                type="button"
                onClick={handleCheckUpdates}
                disabled={checkingUpdate}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-accent text-accent-fg hover:opacity-90 disabled:opacity-60 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${checkingUpdate ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{checkingUpdate ? '检查中...' : '检查更新'}</span>
              </button>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-ink-secondary cursor-pointer select-none">
              <input
                type="checkbox"
                checked={settings.autoCheckUpdates}
                onChange={(e) =>
                  onUpdateSettings({ autoCheckUpdates: e.target.checked })
                }
                className="w-3.5 h-3.5 rounded accent-accent cursor-pointer"
              />
              <span>启动时自动检查新版本</span>
            </label>

            {showRepoEditor && (
              <input
                id="github-repo-input"
                type="text"
                aria-label="GitHub 更新仓库"
                value={settings.githubRepo}
                onChange={(e) =>
                  onUpdateSettings({ githubRepo: e.target.value })
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleCheckUpdates();
                  }
                }}
                placeholder="owner/repo"
                spellCheck={false}
                className="w-full px-2.5 py-1.5 text-xs font-code rounded-lg bg-canvas border border-hairline text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
              />
            )}

            {!updateResult && installer.status === 'error' && (
              <div
                role="alert"
                className="rounded-xl border border-hairline bg-canvas p-3 text-xs text-red-500"
              >
                {installer.message}
              </div>
            )}

            {updateResult && (
              <div
                ref={updateResultRef}
                aria-live="polite"
                className="rounded-xl border border-hairline bg-canvas p-3 space-y-2 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <p
                    className={`font-medium ${
                      updateResult.status === 'update-available'
                        ? 'text-accent'
                        : 'text-ink-secondary'
                    }`}
                  >
                    {updateResult.message}
                  </p>
                  {updateResult.htmlUrl && (
                    <a
                      href={updateResult.htmlUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-0.5 text-[11px] text-ink-muted hover:text-ink underline underline-offset-2 whitespace-nowrap shrink-0"
                    >
                      <span>发行页</span>
                      <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                    </a>
                  )}
                </div>

                {updateResult.status === 'update-available' && (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <UpdateControls
                        update={updateResult}
                        controller={updateController}
                      />
                    </div>

                    {updateResult.notes && (
                      <details className="group border-t border-hairline pt-2">
                        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 py-0.5 text-[11px] font-medium text-ink-secondary hover:text-ink">
                          <span>更新日志</span>
                          <ChevronDown
                            className="w-3.5 h-3.5 transition-transform group-open:rotate-180"
                            aria-hidden="true"
                          />
                        </summary>
                        <div className="mt-2 border-l-2 border-hairline pl-2.5 max-h-40 overflow-y-auto">
                          <ReleaseNotes notes={updateResult.notes} />
                        </div>
                      </details>
                    )}
                  </>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};

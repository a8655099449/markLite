import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Download,
  ExternalLink,
  FolderOpen,
  RefreshCw,
  RotateCcw,
  X,
} from 'lucide-react';
import { MINIMALIST_THEMES } from '../constants/themes';
import {
  APP_VERSION,
  DEFAULT_GITHUB_REPO,
  detectRuntimeCarrier,
  ENGINE_CHANNEL_OPTIONS,
  getRuntimeCarrierLabel,
  OPEN_SOURCE_LICENSE,
} from '../constants/version';
import type { DesktopUpdateController } from '../hooks/useDesktopUpdate';
import type {
  CanvasWidthMode,
  EditorSettings,
  ProseFontMode,
  ThemeId,
} from '../types/editor';
import {
  hasBrowserDirectoryPicker,
  isMarkdownContextMenuRegistered,
  isTauriNativeClient,
  openWindowsDefaultApps,
  setMarkdownContextMenu,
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
  updateController: DesktopUpdateController;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  theme,
  onThemeChange,
  settings,
  onUpdateSettings,
  onPickCustomImageDir,
  onResetCustomImageDir,
  updateController,
}) => {
  const { updateResult, checking: checkingUpdate, installer, check } = updateController;
  const onCheckUpdates = () => {
    void check(true, true);
  };
  const updateResultRef = useRef<HTMLDivElement>(null);
  const isWindowsNative =
    isTauriNativeClient() && detectClientOs() === 'windows';
  const [contextMenuEnabled, setContextMenuEnabled] = useState(false);
  const [contextMenuBusy, setContextMenuBusy] = useState(false);
  const [integrationHint, setIntegrationHint] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !isWindowsNative) return;
    isMarkdownContextMenuRegistered().then(setContextMenuEnabled);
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

  const carrierLabel = getRuntimeCarrierLabel(detectRuntimeCarrier());
  const activeRepoSlug =
    parseGitHubRepo(settings.githubRepo)?.slug || DEFAULT_GITHUB_REPO;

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
        className="w-full max-w-2xl max-h-[90vh] rounded-2xl bg-surface border border-hairline text-ink flex flex-col overflow-hidden"
      >
        {/* Clean Minimalist Header */}
        <div className="px-6 py-3.5 border-b border-hairline flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <BrandMark className="w-8 h-8 shrink-0" />
            <div className="min-w-0">
              <h2
                id="settings-modal-title"
                className="text-base font-semibold text-ink tracking-tight"
              >
                偏好设置
              </h2>
              <p className="text-xs text-ink-muted mt-0.5 tabular-nums flex flex-wrap items-center gap-x-1.5">
                <span>MarkLite v{APP_VERSION}</span>
                <span aria-hidden="true">·</span>
                <span>{carrierLabel}</span>
                <span aria-hidden="true">·</span>
                <span>{OPEN_SOURCE_LICENSE} 开源</span>
                <span aria-hidden="true">·</span>
                <a
                  href={`https://github.com/${activeRepoSlug}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-ink-secondary hover:text-ink underline underline-offset-4"
                >
                  GitHub 仓库
                </a>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭设置"
            className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-accent"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Body — Hairline Sections, No Nested Card Clutter */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
          {/* Section 1: Appearance & Reading */}
          <section aria-labelledby="settings-appearance-heading" className="space-y-3">
            <h3
              id="settings-appearance-heading"
              className="text-xs font-semibold text-ink-secondary"
            >
              外观与排版
            </h3>

            {/* 5 Minimalist Themes */}
            <div className="space-y-1.5">
              <div className="text-xs text-ink-muted">极简主题风格</div>
              <div
                role="group"
                aria-label="选择主题风格"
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
                      className={`px-2.5 py-2 rounded-lg border text-xs transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-accent ${
                        active
                          ? 'border-accent bg-accent-soft text-ink font-semibold'
                          : 'border-hairline bg-canvas text-ink-secondary hover:text-ink hover:bg-subtle'
                      }`}
                    >
                      {item.name}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-ink-muted">
                {MINIMALIST_THEMES.find((t) => t.id === theme)?.subtitle}
              </p>
            </div>

            {/* Prose Font & Canvas Width Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <div className="space-y-1.5">
                <div className="text-xs text-ink-muted">预览正文字体</div>
                <div
                  role="group"
                  aria-label="预览正文字体"
                  className="flex items-center p-0.5 rounded-lg bg-subtle border border-hairline"
                >
                  {(
                    [
                      { id: 'auto', label: '跟随主题' },
                      { id: 'sans', label: '无衬线' },
                      { id: 'serif', label: '衬线体' },
                    ] as ReadonlyArray<{ id: ProseFontMode; label: string }>
                  ).map((opt) => {
                    const active = settings.proseFont === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onUpdateSettings({ proseFont: opt.id })}
                        className={`flex-1 py-1.5 px-2 text-xs rounded-md transition-colors whitespace-nowrap cursor-pointer ${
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

              <div className="space-y-1.5">
                <div className="text-xs text-ink-muted">单页版面宽度</div>
                <div
                  role="group"
                  aria-label="单页版面宽度"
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
                        className={`flex-1 py-1.5 px-2 text-xs rounded-md transition-colors whitespace-nowrap cursor-pointer ${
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

            {/* Quiet Word Count Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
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
            </div>
          </section>

          {/* Section 1.5: Local Image Storage Directory */}
          <section
            aria-labelledby="settings-image-dir-heading"
            className="pt-4 border-t border-hairline space-y-2.5"
          >
            <div className="flex items-baseline justify-between gap-2">
              <h3
                id="settings-image-dir-heading"
                className="text-xs font-semibold text-ink-secondary"
              >
                本地图片存储路径
              </h3>
              <span className="text-[11px] text-ink-muted">
                {settings.customImageDir
                  ? '已启用自定义专用目录'
                  : '默认：文稿同级 /images 目录'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                title={settings.customImageDir || '默认：保存在当前文稿同级 /images 目录'}
                className="flex-1 min-w-0 px-3 py-2 text-xs font-code rounded-lg bg-canvas border border-hairline text-ink-secondary truncate"
              >
                {settings.customImageDir
                  ? settings.customImageDir
                  : isTauriNativeClient()
                    ? '默认（当前打开/保存文稿的同级 /images 文件夹）'
                    : '默认（浏览器本地存储，可选择本地文件夹同步保存）'}
              </div>

              {(isTauriNativeClient() || hasBrowserDirectoryPicker()) && (
                <button
                  type="button"
                  onClick={onPickCustomImageDir}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-xs text-ink transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>选择目录</span>
                </button>
              )}

              {settings.customImageDir && (
                <button
                  type="button"
                  onClick={onResetCustomImageDir}
                  className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-xs text-ink-secondary hover:text-ink transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>恢复默认</span>
                </button>
              )}
            </div>

            <p className="text-[11px] text-ink-muted leading-relaxed">
              {isTauriNativeClient()
                ? '插入、粘贴或拖拽图片时：若未指定专门路径，图片将自动保存在当前 .md 文稿同级的 images 文件夹中（未保存的新文稿在首次保存时自动归档至同级 /images）；若指定了专用路径，则统一保存至该目录。'
                : '浏览器模式下默认保存在本地 IndexedDB；在支持的浏览器中选择本地目录后，插入图片也会同步写入你指定的文件夹。'}
            </p>
          </section>

          {/* Section 1.8: Windows System Integration (Context Menu & Default App) */}
          {isWindowsNative && (
            <section
              aria-labelledby="settings-win-integration-heading"
              className="pt-4 border-t border-hairline space-y-2.5"
            >
              <div className="flex items-baseline justify-between gap-2">
                <h3
                  id="settings-win-integration-heading"
                  className="text-xs font-semibold text-ink-secondary"
                >
                  系统文件关联与右键菜单
                </h3>
                <span className="text-[11px] text-ink-muted">
                  无需管理员权限（.md / .markdown）
                </span>
              </div>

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
                            ? '已注册右键菜单「使用 MarkLite 打开」'
                            : '已移除右键菜单项'
                        );
                      } catch (err) {
                        setIntegrationHint(
                          err instanceof Error ? err.message : '修改注册表失败'
                        );
                      } finally {
                        setContextMenuBusy(false);
                      }
                    }}
                    className="w-3.5 h-3.5 rounded accent-accent cursor-pointer"
                  />
                  <span>在 .md 文件右键菜单显示「使用 MarkLite 打开」</span>
                </label>

                <button
                  type="button"
                  onClick={() => {
                    void openWindowsDefaultApps().catch(() => {});
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-xs text-ink transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>设为 .md 默认打开应用</span>
                </button>
              </div>

              {integrationHint && (
                <p className="text-[11px] text-accent">{integrationHint}</p>
              )}
              <p className="text-[11px] text-ink-muted leading-relaxed">
                点击「设为 .md 默认打开应用」可直达 Windows 默认应用设置，搜索
                <code className="px-1 mx-0.5 rounded bg-subtle">.md</code> 并选择 MarkLite 即可双击直接打开（Windows 11 右键若未在首层显示，点击「显示更多选项」即可看到）。
              </p>
            </section>
          )}

          {/* Section 2: Dual-Engine Packaging Channel */}
          <section
            aria-labelledby="settings-engine-heading"
            className="pt-4 border-t border-hairline space-y-2.5"
          >
            <div className="flex items-baseline justify-between gap-2">
              <h3
                id="settings-engine-heading"
                className="text-xs font-semibold text-ink-secondary"
              >
                双引擎更新通道
              </h3>
              <span className="text-[11px] text-ink-muted">
                检查更新时优先匹配所选安装包
              </span>
            </div>

            <div
              role="radiogroup"
              aria-label="双引擎安装包通道"
              className="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
            >
              {ENGINE_CHANNEL_OPTIONS.map((eng) => {
                const active = settings.preferredEngine === eng.id;
                return (
                  <button
                    key={eng.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => onUpdateSettings({ preferredEngine: eng.id })}
                    className={`text-left p-3 rounded-xl border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-accent ${
                      active
                        ? 'border-accent bg-accent-soft'
                        : 'border-hairline bg-canvas hover:bg-subtle'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-ink">
                        {eng.name}
                      </span>
                      {active && (
                        <Check
                          className="w-3.5 h-3.5 text-accent shrink-0"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                    <p className="text-[11px] text-ink-muted mt-1 leading-relaxed">
                      {eng.desc}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-2 pt-1 text-xs">
              <span className="text-ink-muted">
                免安装体验：单文件离线便携包（约 520 KB，双击直接运行）
              </span>
              <a
                href="/MarkLite_Portable.html"
                download={`MarkLite_v${APP_VERSION}_Portable.html`}
                className="inline-flex items-center gap-1 text-ink-secondary hover:text-ink underline underline-offset-4 whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>下载离线便携包</span>
              </a>
            </div>
          </section>

          {/* Section 3: GitHub Releases Update Check */}
          <section
            aria-labelledby="settings-update-heading"
            className="pt-4 border-t border-hairline space-y-3"
          >
            <div className="flex items-baseline justify-between gap-2">
              <h3
                id="settings-update-heading"
                className="text-xs font-semibold text-ink-secondary"
              >
                检查更新 (GitHub Releases)
              </h3>
              <span className="text-[11px] text-ink-muted tabular-nums">
                当前版本 v{APP_VERSION}
              </span>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="github-repo-input"
                className="block text-xs text-ink-muted"
              >
                GitHub 公开仓库地址
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="github-repo-input"
                  type="text"
                  value={settings.githubRepo}
                  onChange={(e) =>
                    onUpdateSettings({ githubRepo: e.target.value })
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      onCheckUpdates();
                    }
                  }}
                  placeholder="owner/repo（如 yourname/marklite）"
                  spellCheck={false}
                  className="flex-1 min-w-0 px-3 py-2 text-xs font-code rounded-lg bg-canvas border border-hairline text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent transition-colors"
                />
                <button
                  type="button"
                  onClick={onCheckUpdates}
                  disabled={checkingUpdate}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-accent text-accent-fg hover:opacity-90 disabled:opacity-60 transition-opacity whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${checkingUpdate ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>{checkingUpdate ? '检查中...' : '检查更新'}</span>
                </button>
              </div>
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
              <span>启动应用时自动检查 GitHub Release 更新</span>
            </label>

            {!updateResult && installer.status === 'error' && (
              <div
                role="alert"
                className="rounded-xl border border-hairline bg-canvas p-3 text-xs text-red-500"
              >
                {installer.message}
              </div>
            )}

            {/* Update Result Feedback Area */}
            {updateResult && (
              <div
                ref={updateResultRef}
                aria-live="polite"
                className="rounded-xl border border-hairline bg-canvas p-3.5 space-y-2.5 text-xs"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-0.5">
                    <p
                      className={`font-semibold ${
                        updateResult.status === 'update-available'
                          ? 'text-accent'
                          : 'text-ink'
                      }`}
                    >
                      {updateResult.message}
                    </p>
                    {updateResult.publishedAt && (
                      <p className="text-[11px] text-ink-muted tabular-nums">
                        发布时间：
                        {new Date(updateResult.publishedAt).toLocaleDateString(
                          'zh-CN'
                        )}
                      </p>
                    )}
                  </div>

                  {updateResult.htmlUrl && (
                    <a
                      href={updateResult.htmlUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-ink-secondary hover:text-ink underline underline-offset-4 whitespace-nowrap shrink-0"
                    >
                      <span>查看发行页</span>
                      <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </a>
                  )}
                </div>

                {updateResult.status === 'update-available' && (
                  <>
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <UpdateControls
                        update={updateResult}
                        controller={updateController}
                      />
                    </div>

                    {updateResult.notes && (
                      <details className="group border-t border-hairline pt-2">
                        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 py-0.5 text-xs font-medium text-ink-secondary hover:text-ink">
                          <span>版本更新日志</span>
                          <ChevronDown
                            className="w-3.5 h-3.5 transition-transform group-open:rotate-180"
                            aria-hidden="true"
                          />
                        </summary>
                        <div className="mt-2 border-l-2 border-hairline pl-3 max-h-48 overflow-y-auto">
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

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  CloudDownload,
  CloudUpload,
  ExternalLink,
  FileArchive,
  GitBranch,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from './ThemedIcons';
import {
  PROSE_FONT_OPTIONS,
} from '../constants/fonts';
import {
  CORE_THEMES,
  EXTENDED_THEME_FILTERS,
  EXTENDED_THEMES,
} from '../constants/themes';
import {
  APP_VERSION,
  DEFAULT_GITHUB_REPO,
  detectRuntimeCarrier,
  getRuntimeCarrierLabel,
  OPEN_SOURCE_LICENSE,
} from '../constants/version';
import type { DesktopUpdateController } from '../hooks/useDesktopUpdate';
import type {
  CanvasWidthMode,
  DiskSearchScope,
  EditorSettings,
  SaveMode,
  ThemeCategory,
  ThemeConfig,
  ThemeId,
} from '../types/editor';
import {
  formatMemoryBytes,
  formatScanDuration,
  getDiskScopeLabel,
  type DiskIndexStatus,
} from '../utils/diskSearch';
import {
  getPdfRuntimeStatus,
  getWindowsPreviewHandlerStatus,
  hasBrowserDirectoryPicker,
  installPdfRuntime,
  isImageContextMenuRegistered,
  isMarkdownContextMenuRegistered,
  isTauriNativeClient,
  openWindowsDefaultApps,
  removePdfRuntime,
  restoreWindowsDefaultPreviews,
  setImageContextMenu,
  setMarkdownContextMenu,
  setWindowsPreviewHandlerGroup,
  type PdfRuntimeStatus,
} from '../utils/localFileBridge';
import {
  WINDOWS_PREVIEW_GROUPS,
  countEnabledWindowsPreviewGroups,
  getWindowsPreviewGroupTitle,
  isAnyWindowsPreviewGroupEnabled,
  type WindowsPreviewHandlerStatus,
} from '../utils/windowsPreviewHandler';
import {
  queryWorkspaceGitStatus,
  runWorkspaceGitQuickSync,
  type GitRepoStatusResult,
} from '../utils/syncBridge';
import { detectClientOs, parseGitHubRepo } from '../utils/updater';
import { BrandMark } from './BrandMark';
import { FileTypeIcon } from './FileTypeIcon';
import { ReleaseNotes } from './ReleaseNotes';
import { StyleIcon, type StyleIconName } from './StyleIcon';
import { UpdateControls } from './UpdateControls';

import {
  resolveInitialSettingsCategory,
  type SettingsCategoryId,
} from '../utils/settingsCategory';

export type { SettingsCategoryId };

interface SettingsModalProps {
  open: boolean;
  initialCategory?: SettingsCategoryId;
  onClose: () => void;
  theme: ThemeId;
  onThemeChange: (nextTheme: ThemeId) => void;
  settings: EditorSettings;
  onUpdateSettings: (patch: Partial<EditorSettings>) => void;
  onPickCustomImageDir: () => void;
  onResetCustomImageDir: () => void;
  onPickDefaultDocDir: () => void;
  onResetDefaultDocDir: () => void;
  workspaceRootPaths?: string[];
  onExportWorkspaceZip?: () => void;
  onWebDavPush?: () => Promise<string>;
  onWebDavPull?: () => Promise<string>;
  diskIndexStatus?: DiskIndexStatus | null;
  onRebuildDiskIndex?: () => void;
  onAddDiskSearchCustomDir?: () => void;
  onRemoveDiskSearchCustomDir?: (dir: string) => void;
  updateController: DesktopUpdateController;
}

const SETTINGS_CATEGORIES: ReadonlyArray<{
  id: SettingsCategoryId;
  label: string;
  iconName: StyleIconName;
}> = [
  { id: 'appearance', label: '外观与排版', iconName: 'appearance' },
  { id: 'editor', label: '编辑与书写', iconName: 'editor' },
  { id: 'storage', label: '文件与图床', iconName: 'storage' },
  { id: 'sync', label: '同步与备份', iconName: 'sync' },
  { id: 'about', label: '系统与关于', iconName: 'about' },
];


interface SettingToggleRowProps {
  title: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}

const SettingToggleRow: React.FC<SettingToggleRowProps> = ({
  title,
  description,
  checked,
  disabled = false,
  onChange,
}) => {
  return (
    <div className="flex items-center justify-between gap-6 py-3 border-b border-hairline/70 last:border-b-0">
      <div className="min-w-0 space-y-0.5">
        <div className="text-xs font-medium text-ink">{title}</div>
        <div className="text-[11px] text-ink-muted leading-relaxed">
          {description}
        </div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={title}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-150 cursor-pointer disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
          checked
            ? 'bg-accent border-accent'
            : 'bg-subtle border-strong/80 hover:border-ink-muted'
        }`}
      >
        <span
          aria-hidden="true"
          className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform duration-150 ${
            checked ? 'translate-x-4' : 'translate-x-0.5'
          }`}
        />
      </button>
    </div>
  );
};

interface ThemeSpecimenCardProps {
  item: ThemeConfig;
  active: boolean;
  onSelect: (id: ThemeId) => void;
}

const ThemeSpecimenCard: React.FC<ThemeSpecimenCardProps> = React.memo(
  ({ item, active, onSelect }) => (
    <button
      type="button"
      onClick={() => onSelect(item.id)}
      aria-pressed={active}
      title={`${item.name}（${item.id}）— ${item.subtitle}`}
      className={`group flex flex-col items-stretch gap-2 p-2 rounded-xl border text-left transition-colors cursor-pointer min-w-0 ${
        active
          ? 'border-accent bg-accent-soft/70 ring-1 ring-accent/40'
          : 'border-hairline bg-canvas hover:bg-subtle/70'
      }`}
    >
      <div
        data-theme={item.id}
        aria-hidden="true"
        className="style-specimen-canvas h-12 w-full rounded-lg border border-strong p-1.5 flex flex-col justify-between overflow-hidden"
      >
        <div className="flex items-center justify-between gap-1">
          <div className="flex items-center gap-1">
            <BrandMark themeId={item.id} className="w-3.5 h-3.5 shrink-0" />
            <span className="style-specimen-chip h-2.5 w-4 rounded-sm border-strong bg-accent shrink-0" />
          </div>
          <FileTypeIcon
            kind="markdown"
            themeId={item.id}
            className="w-3.5 h-3.5 shrink-0"
          />
        </div>
        <div className="style-specimen-card h-3 w-full rounded-sm border-strong bg-surface" />
      </div>
      <div className="flex items-baseline justify-between gap-1 px-0.5 min-w-0">
        <span
          className={`text-xs whitespace-nowrap truncate ${
            active
              ? 'font-semibold text-ink'
              : 'text-ink-secondary group-hover:text-ink'
          }`}
        >
          {item.name}
        </span>
        <span className="text-[10px] text-ink-muted truncate shrink-0 max-w-[46%]">
          {item.style.styleBadge}
        </span>
      </div>
    </button>
  )
);
ThemeSpecimenCard.displayName = 'ThemeSpecimenCard';

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  initialCategory = 'appearance',
  onClose,
  theme,
  onThemeChange,
  settings,
  onUpdateSettings,
  onPickCustomImageDir,
  onResetCustomImageDir,
  onPickDefaultDocDir,
  onResetDefaultDocDir,
  workspaceRootPaths = [],
  onExportWorkspaceZip,
  onWebDavPush,
  onWebDavPull,
  diskIndexStatus = null,
  onRebuildDiskIndex,
  onAddDiskSearchCustomDir,
  onRemoveDiskSearchCustomDir,
  updateController,
}) => {
  const { updateResult, checking: checkingUpdate, installer, check } =
    updateController;
  const updateResultRef = useRef<HTMLDivElement>(null);
  const isNative = isTauriNativeClient();
  const isWindowsNative = isNative && detectClientOs() === 'windows';
  const runtimeCarrier = detectRuntimeCarrier();
  const isWebCompat = runtimeCarrier === 'web-compat';

  const [activeCategory, setActiveCategory] = useState<SettingsCategoryId>(() =>
    resolveInitialSettingsCategory(initialCategory)
  );
  const [extThemeFilter, setExtThemeFilter] = useState<
    'all' | Exclude<ThemeCategory, 'core'>
  >('all');
  const [extToneFilter, setExtToneFilter] = useState<'all' | 'light' | 'dark'>(
    'all'
  );
  const [extSearchQuery, setExtSearchQuery] = useState('');
  const [contextMenuEnabled, setContextMenuEnabled] = useState(false);
  const [contextMenuBusy, setContextMenuBusy] = useState(false);
  const [imageMenuEnabled, setImageMenuEnabled] = useState(false);
  const [imageMenuBusy, setImageMenuBusy] = useState(false);
  const [integrationHint, setIntegrationHint] = useState<string | null>(null);
  const [previewStatus, setPreviewStatus] =
    useState<WindowsPreviewHandlerStatus | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewHint, setPreviewHint] = useState<string | null>(null);
  const [pdfExtStatus, setPdfExtStatus] = useState<PdfRuntimeStatus | null>(
    null
  );
  const [pdfExtBusy, setPdfExtBusy] = useState(false);
  const [pdfExtHint, setPdfExtHint] = useState<string | null>(null);
  const [showRepoEditor, setShowRepoEditor] = useState(false);
  const [gitStatus, setGitStatus] = useState<GitRepoStatusResult | null>(null);
  const [gitBusy, setGitBusy] = useState(false);
  const [syncHint, setSyncHint] = useState<string | null>(null);
  const [webdavBusy, setWebdavBusy] = useState<'push' | 'pull' | null>(null);

  const primaryWorkspaceDir = workspaceRootPaths[0] || '';

  useEffect(() => {
    if (!open || !isNative) return;
    void getPdfRuntimeStatus().then(setPdfExtStatus);
  }, [open, isNative]);

  useEffect(() => {
    if (!open || !isNative || !primaryWorkspaceDir) {
      setGitStatus(null);
      return;
    }
    void queryWorkspaceGitStatus(primaryWorkspaceDir).then(setGitStatus);
  }, [open, isNative, primaryWorkspaceDir]);

  useEffect(() => {
    if (!open || !isWindowsNative) return;
    void isMarkdownContextMenuRegistered().then(setContextMenuEnabled);
    void isImageContextMenuRegistered().then(setImageMenuEnabled);
    void getWindowsPreviewHandlerStatus().then(setPreviewStatus);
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
    if (!open) return;
    setActiveCategory(resolveInitialSettingsCategory(initialCategory));
  }, [open, initialCategory]);

  useEffect(() => {
    if (
      open &&
      activeCategory === 'about' &&
      updateResult &&
      updateResultRef.current
    ) {
      updateResultRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    }
  }, [open, activeCategory, updateResult]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: EXTENDED_THEMES.length };
    for (const item of EXTENDED_THEMES) {
      counts[item.category] = (counts[item.category] || 0) + 1;
    }
    return counts;
  }, []);

  const filteredExtendedThemes = useMemo(() => {
    const q = extSearchQuery.trim().toLowerCase();
    return EXTENDED_THEMES.filter((item) => {
      if (extThemeFilter !== 'all' && item.category !== extThemeFilter) {
        return false;
      }
      if (extToneFilter === 'light' && item.isDark) return false;
      if (extToneFilter === 'dark' && !item.isDark) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q) ||
        item.style.styleBadge.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q)
      );
    });
  }, [extSearchQuery, extThemeFilter, extToneFilter]);

  const isGalleryFiltered =
    extThemeFilter !== 'all' ||
    extToneFilter !== 'all' ||
    extSearchQuery.trim().length > 0;

  const handlePickRandomExtendedTheme = () => {
    const pool =
      filteredExtendedThemes.length > 1
        ? filteredExtendedThemes.filter((t) => t.id !== theme)
        : EXTENDED_THEMES.filter((t) => t.id !== theme);
    if (pool.length === 0) return;
    const picked = pool[Math.floor(Math.random() * pool.length)];
    onThemeChange(picked.id);
  };

  const handleResetGalleryFilters = () => {
    setExtSearchQuery('');
    setExtToneFilter('all');
    setExtThemeFilter('all');
  };

  if (!open) return null;

  const activeRepoSlug =
    parseGitHubRepo(settings.githubRepo)?.slug || DEFAULT_GITHUB_REPO;

  const handleCheckUpdates = () => {
    void check(true, true);
  };

  return (
    <div
      className="fixed inset-0 z-40 bg-black/40 flex items-center justify-center p-3 sm:p-5"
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
        className="w-full max-w-[760px] h-[min(600px,88vh)] rounded-2xl bg-surface border border-hairline text-ink flex flex-col overflow-hidden shadow-xl"
      >
        {/* Top Header */}
        <div className="px-5 py-3.5 border-b border-hairline flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandMark className="w-6 h-6 shrink-0" />
            <div className="flex items-baseline gap-2.5 min-w-0">
              <h2
                id="settings-modal-title"
                className="text-sm font-semibold text-ink tracking-tight whitespace-nowrap"
              >
                偏好设置
              </h2>
              <p className="text-xs text-ink-muted tabular-nums truncate">
                <span>v{APP_VERSION}</span>
                <span aria-hidden="true" className="mx-1.5">
                  ·
                </span>
                <span>{OPEN_SOURCE_LICENSE}</span>
                {isWebCompat && (
                  <>
                    <span aria-hidden="true" className="mx-1.5">
                      ·
                    </span>
                    <span className="text-ink-secondary">
                      {getRuntimeCarrierLabel(runtimeCarrier)}
                    </span>
                  </>
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="关闭设置"
            className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* 2-Column Workspace Split: Left Navigation Rail + Right Focused Pane */}
        <div className="flex-1 min-h-0 flex flex-col sm:flex-row">
          {/* Left Category Navigation */}
          <nav
            aria-label="设置分类"
            role="tablist"
            className="sm:w-44 shrink-0 border-b sm:border-b-0 sm:border-r border-hairline bg-subtle/40 px-2.5 py-2 sm:py-3.5 flex sm:flex-col gap-1 overflow-x-auto"
          >
            {SETTINGS_CATEGORIES.map(({ id, label, iconName }) => {
              const active = activeCategory === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveCategory(id)}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer text-left ${
                    active
                      ? 'bg-surface text-ink font-semibold border border-hairline/80'
                      : 'text-ink-secondary hover:text-ink hover:bg-hover/60 border border-transparent'
                  }`}
                >
                  <StyleIcon
                    name={iconName}
                    themeId={theme}
                    active={active}
                    className="w-4 h-4 shrink-0"
                  />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>

          {/* Right Focused Content Pane */}
          <div className="flex-1 min-w-0 min-h-0 overflow-y-auto px-6 py-5">
            {/* 1. 外观与排版 */}
            {activeCategory === 'appearance' && (
              <div className="space-y-5">
                {/* 4 Core Featured Themes */}
                <div className="space-y-2.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-semibold text-ink">
                        主推经典配色
                      </h3>
                      <p className="text-[11px] text-ink-muted mt-0.5">
                        四款高频写作基准色调，兼顾日间清爽阅读与暗夜沉浸专注
                      </p>
                    </div>
                    <span className="text-[11px] text-ink-muted tabular-nums shrink-0">
                      4 款主推
                    </span>
                  </div>

                  <div
                    role="group"
                    aria-label="主推经典主题"
                    className="grid grid-cols-2 sm:grid-cols-4 gap-2.5"
                  >
                    {CORE_THEMES.map((item) => {
                      const active = theme === item.id;
                      const briefTag = item.subtitle.split(' · ')[0];
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => onThemeChange(item.id)}
                          aria-pressed={active}
                          title={item.subtitle}
                          className={`group flex flex-col items-stretch gap-2 p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                            active
                              ? 'border-accent bg-accent-soft/70'
                              : 'border-hairline bg-canvas hover:bg-subtle/70'
                          }`}
                        >
                          <div
                            data-theme={item.id}
                            aria-hidden="true"
                            className="h-12 w-full rounded-lg border border-strong bg-canvas p-1.5 flex flex-col justify-between"
                          >
                            <div className="flex items-center justify-between gap-1">
                              <div className="flex items-center gap-1">
                                <BrandMark
                                  themeId={item.id}
                                  className="w-3.5 h-3.5 shrink-0"
                                />
                                <span className="h-1.5 w-4 rounded-full bg-accent" />
                              </div>
                              <FileTypeIcon
                                kind="markdown"
                                themeId={item.id}
                                className="w-3.5 h-3.5 shrink-0"
                              />
                            </div>
                            <div className="h-3 w-full rounded bg-surface border border-hairline" />
                          </div>
                          <div className="flex items-baseline justify-between gap-1 px-0.5 min-w-0">
                            <span
                              className={`text-xs whitespace-nowrap ${
                                active
                                  ? 'font-semibold text-ink'
                                  : 'text-ink-secondary group-hover:text-ink'
                              }`}
                            >
                              {item.name}
                            </span>
                            <span className="text-[10px] text-ink-muted truncate">
                              {briefTag}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 100 Creative Structural Visual Styles Gallery */}
                <div className="space-y-3 border-t border-hairline/70 pt-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h4 className="text-xs font-semibold text-ink">
                          创意视觉风格
                        </h4>
                        <span className="text-[11px] text-ink-muted tabular-nums">
                          {isGalleryFiltered
                            ? `筛选命中 ${filteredExtendedThemes.length} 款`
                            : `共 ${EXTENDED_THEMES.length} 款`}
                        </span>
                      </div>
                      <p className="text-[11px] text-ink-muted mt-0.5 leading-relaxed">
                        覆盖像素电玩、玩具次元、科幻未来、复古数码、纸本手账、东方风雅、自然秘境与先锋艺术
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={handlePickRandomExtendedTheme}
                      title="随机体验一款创意视觉风格"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-[11px] font-medium text-ink-secondary hover:text-ink transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>随机换一套</span>
                    </button>
                  </div>

                  {/* Search Input + Light/Dark Segmented Filter */}
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <div className="relative flex-1 min-w-0">
                      <Search
                        className="w-3.5 h-3.5 text-ink-muted pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2"
                        aria-hidden="true"
                      />
                      <input
                        type="text"
                        aria-label="搜索视觉风格"
                        value={extSearchQuery}
                        onChange={(e) => setExtSearchQuery(e.target.value)}
                        placeholder="搜索风格名、英文 ID 或标签（如 青花瓷 / 包豪斯 / 蒸汽波 / dos）..."
                        className="w-full pl-8 pr-7 py-1.5 text-xs rounded-lg bg-canvas border border-hairline text-ink placeholder:text-ink-muted/70 focus:outline-none focus:border-accent"
                      />
                      {extSearchQuery && (
                        <button
                          type="button"
                          onClick={() => setExtSearchQuery('')}
                          aria-label="清空风格搜索"
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded text-ink-muted hover:text-ink hover:bg-subtle cursor-pointer"
                        >
                          <X className="w-3 h-3" aria-hidden="true" />
                        </button>
                      )}
                    </div>

                    <div
                      role="group"
                      aria-label="明暗色调筛选"
                      className="flex items-center gap-0.5 p-0.5 rounded-lg bg-subtle border border-hairline self-start sm:self-auto shrink-0"
                    >
                      {(
                        [
                          { id: 'all', label: '全部' },
                          { id: 'light', label: '亮色' },
                          { id: 'dark', label: '暗色' },
                        ] as const
                      ).map((opt) => {
                        const selected = extToneFilter === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => setExtToneFilter(opt.id)}
                            className={`px-2.5 py-1 rounded-md text-[11px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              selected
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

                  {/* 9 Category Filter Chips (全部 + 8 Creative Style Families) */}
                  <div
                    role="group"
                    aria-label="创意风格分类筛选"
                    className="flex flex-wrap items-center gap-1"
                  >
                    {EXTENDED_THEME_FILTERS.map((f) => {
                      const isSelected = extThemeFilter === f.id;
                      const count = categoryCounts[f.id] ?? 0;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => setExtThemeFilter(f.id)}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            isSelected
                              ? 'bg-accent-soft/80 border-accent text-ink font-semibold'
                              : 'bg-subtle/60 border-hairline/80 text-ink-muted hover:text-ink hover:bg-subtle'
                          }`}
                        >
                          <span>{f.label}</span>
                          <span className="text-[10px] opacity-70 tabular-nums">
                            {count}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {filteredExtendedThemes.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-hairline bg-canvas/60 py-8 px-4 text-center space-y-2.5">
                      <p className="text-xs text-ink-muted">
                        未找到符合当前筛选条件的视觉风格
                      </p>
                      <button
                        type="button"
                        onClick={handleResetGalleryFilters}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border border-hairline bg-surface hover:bg-subtle text-xs font-medium text-ink transition-colors cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>重置筛选</span>
                      </button>
                    </div>
                  ) : (
                    <div
                      role="group"
                      aria-label="创意视觉风格列表"
                      className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 max-h-[340px] overflow-y-auto pr-1"
                    >
                      {filteredExtendedThemes.map((item) => (
                        <ThemeSpecimenCard
                          key={item.id}
                          item={item}
                          active={theme === item.id}
                          onSelect={onThemeChange}
                        />
                      ))}
                    </div>
                  )}
                </div>

                <div className="border-t border-hairline/70 pt-2">
                  {/* Prose Font */}
                  <div className="py-3 border-b border-hairline/70 space-y-2.5">
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-xs font-medium text-ink">正文字体</div>
                      <div className="text-[11px] text-ink-muted">
                        全部采用系统公用字体，零网络等待，即时切换阅读与电子书排版
                      </div>
                    </div>
                    <div
                      role="group"
                      aria-label="正文字体"
                      className="grid grid-cols-2 sm:grid-cols-4 gap-2"
                    >
                      {PROSE_FONT_OPTIONS.map((opt) => {
                        const active = settings.proseFont === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            aria-pressed={active}
                            title={opt.desc}
                            onClick={() =>
                              onUpdateSettings({ proseFont: opt.id })
                            }
                            className={`text-left px-2.5 py-2 rounded-lg border transition-all cursor-pointer ${
                              active
                                ? 'bg-surface border-accent ring-1 ring-accent/30 text-ink shadow-xs'
                                : 'bg-subtle/60 border-hairline text-ink-muted hover:text-ink hover:bg-surface'
                            }`}
                          >
                            <div className="text-[11px] font-medium leading-tight">
                              {opt.label}
                            </div>
                            <div
                              style={{ fontFamily: opt.previewFamily }}
                              className="mt-1 text-[12px] text-ink truncate leading-snug"
                            >
                              {opt.sample}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Canvas Width */}
                  <div className="flex items-center justify-between gap-6 py-3 border-b border-hairline/70">
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-xs font-medium text-ink">画布版心宽度</div>
                      <div className="text-[11px] text-ink-muted">
                        控制单栏写作与阅读区域的最大行宽
                      </div>
                    </div>
                    <div
                      role="group"
                      aria-label="页面宽度"
                      className="flex items-center p-0.5 rounded-lg bg-subtle border border-hairline shrink-0"
                    >
                      {(
                        [
                          { id: 'narrow', label: '窄版' },
                          { id: 'standard', label: '标准' },
                          { id: 'wide', label: '宽屏' },
                        ] as ReadonlyArray<{
                          id: CanvasWidthMode;
                          label: string;
                        }>
                      ).map((opt) => {
                        const active = settings.canvasWidth === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() =>
                              onUpdateSettings({ canvasWidth: opt.id })
                            }
                            className={`px-3 py-1 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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

                  <SettingToggleRow
                    title="显示右下角字数统计"
                    description="在文稿画布右下角显示实时字数；点击可展开行数、预计阅读时长与编码信息"
                    checked={settings.showWordCount}
                    onChange={(next) =>
                      onUpdateSettings({ showWordCount: next })
                    }
                  />

                  <SettingToggleRow
                    title="展开右侧大纲与反向链接面板"
                    description="自动展示文档章节目录与当前笔记的双链引用关系"
                    checked={Boolean(settings.outlineOpen)}
                    onChange={(next) => onUpdateSettings({ outlineOpen: next })}
                  />

                  <SettingToggleRow
                    title="离线数学公式与 Mermaid 图表"
                    description="在阅读与分栏模式下本地渲染 LaTeX 公式块与流程图"
                    checked={settings.enableRichDiagrams !== false}
                    onChange={(next) =>
                      onUpdateSettings({ enableRichDiagrams: next })
                    }
                  />
                </div>
              </div>
            )}

            {/* 2. 编辑与书写 */}
            {activeCategory === 'editor' && (
              <div className="space-y-4">
                <div>
                  <h3 className="text-xs font-semibold text-ink">书写体验与保存</h3>
                  <p className="text-[11px] text-ink-muted mt-0.5">
                    管理源码编辑辅助、段落聚焦以及文件落盘策略
                  </p>
                </div>

                <div className="border-t border-hairline/70 pt-1">
                  {/* Save Mode */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3 border-b border-hairline/70">
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-xs font-medium text-ink">
                        本地保存方式
                      </div>
                      <div className="text-[11px] text-ink-muted">
                        {(settings.saveMode || 'blur') === 'auto'
                          ? '输入停顿约 1 秒后自动写入磁盘文件'
                          : (settings.saveMode || 'blur') === 'manual'
                            ? '仅在按 Ctrl+S 时手动写入文件'
                            : '切换标签或离开编辑器焦点时自动保存'}
                      </div>
                    </div>
                    <div
                      role="group"
                      aria-label="本地保存方式"
                      className="flex items-center p-0.5 rounded-lg bg-subtle border border-hairline shrink-0 self-start sm:self-center"
                    >
                      {(
                        [
                          { id: 'auto', label: '自动保存' },
                          { id: 'blur', label: '失焦保存' },
                          { id: 'manual', label: '手动保存' },
                        ] as ReadonlyArray<{ id: SaveMode; label: string }>
                      ).map((opt) => {
                        const active = (settings.saveMode || 'blur') === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() =>
                              onUpdateSettings({ saveMode: opt.id })
                            }
                            className={`px-3 py-1 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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

                  <SettingToggleRow
                    title="源码显示行号与当前行高亮"
                    description="在 Markdown 源码视图左侧显示行号标尺（JSON 等结构化文件默认开启）"
                    checked={Boolean(settings.showLineNumbers)}
                    onChange={(next) =>
                      onUpdateSettings({ showLineNumbers: next })
                    }
                  />

                  <SettingToggleRow
                    title="打字机居中滚动"
                    description="单光标输入时自动保持当前编辑行处于屏幕视觉中心偏上位置"
                    checked={Boolean(settings.typewriterScroll)}
                    onChange={(next) =>
                      onUpdateSettings({ typewriterScroll: next })
                    }
                  />

                  <SettingToggleRow
                    title="专注写作模式"
                    description="柔和淡化非当前光标所在段落，减少长文写作时的视觉干扰"
                    checked={Boolean(settings.focusMode)}
                    onChange={(next) => onUpdateSettings({ focusMode: next })}
                  />
                </div>

                {/* Markdown Formatting Preferences */}
                <div className="border-t border-hairline/70 pt-4 space-y-1">
                  <div>
                    <h4 className="text-xs font-semibold text-ink">
                      Markdown 格式整理（正文右键或 Shift+Alt+F）
                    </h4>
                    <p className="text-[11px] text-ink-muted mt-0.5">
                      离线一键规范标题、列表、空行与排版细节，仅作用于 Markdown 文稿且支持 Ctrl+Z 撤销
                    </p>
                  </div>

                  <div className="pt-1">
                    <SettingToggleRow
                      title="自动对齐 Markdown 表格列宽"
                      description="按中英文等宽视觉宽度对齐管道表格竖线，保留原有左/中/右对齐标记"
                      checked={settings.formatAlignTables !== false}
                      onChange={(next) =>
                        onUpdateSettings({ formatAlignTables: next })
                      }
                    />
                    <SettingToggleRow
                      title="中英文与数字间自动加空格（盘古之白）"
                      description="自动在中文与英文、数字之间补充清晰间距，跳过代码块、行内代码与链接地址"
                      checked={settings.formatPanguSpacing !== false}
                      onChange={(next) =>
                        onUpdateSettings({ formatPanguSpacing: next })
                      }
                    />
                  </div>
                </div>

                <div className="pt-2 border-t border-hairline/70 text-[11px] text-ink-muted leading-relaxed">
                  提示：在源码视图中按住 <span className="font-code text-ink">Alt</span> 并点击任意文字位置可添加多个并行光标，按 <span className="font-code text-ink">Ctrl+D</span> 可连续选中相同词组，按 <span className="font-code text-ink">Esc</span> 退出多光标。
                </div>
              </div>
            )}

            {/* 3. 文件与图床 */}
            {activeCategory === 'storage' && (
              <div className="space-y-5">
                <div>
                  <h3 className="text-xs font-semibold text-ink">目录与图片存储</h3>
                  <p className="text-[11px] text-ink-muted mt-0.5">
                    配置新建文稿默认位置、粘贴图片落盘路径以及可选图床上传
                  </p>
                </div>

                {isWebCompat && (
                  <div className="rounded-xl border border-hairline bg-subtle/50 px-3.5 py-2.5 text-xs text-ink-secondary leading-relaxed">
                    当前运行于 <span className="font-medium text-ink">Web 兼容模式</span>：草稿与粘贴图片自动暂存于本地安全缓存，按 <span className="font-code text-ink">Ctrl+S</span> 可直接导出下载文件。
                  </div>
                )}

                <div className="space-y-4 border-t border-hairline/70 pt-4">
                  {/* Default Doc Dir */}
                  <div className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-medium text-ink">
                        默认新文稿保存目录
                      </span>
                      <span className="text-[11px] text-ink-muted">
                        {settings.defaultDocDir
                          ? '新文稿自动落盘'
                          : '首次 Ctrl+S 时选择路径'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div
                        title={
                          settings.defaultDocDir ||
                          '未设置：新建文稿先存草稿，首次 Ctrl+S 时选择位置'
                        }
                        className="flex-1 min-w-0 px-3 py-1.5 text-xs font-code rounded-lg bg-canvas border border-hairline text-ink-secondary truncate"
                      >
                        {settings.defaultDocDir || '未设置（新建先暂存草稿）'}
                      </div>

                      {(isNative || hasBrowserDirectoryPicker()) && (
                        <button
                          type="button"
                          onClick={onPickDefaultDocDir}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-xs text-ink transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <StyleIcon
                            name="folder-open"
                            themeId={theme}
                            className="w-3.5 h-3.5 shrink-0"
                          />
                          <span>选择目录</span>
                        </button>
                      )}

                      {settings.defaultDocDir && (
                        <button
                          type="button"
                          onClick={onResetDefaultDocDir}
                          title="清除默认文稿目录"
                          aria-label="清除默认文稿目录"
                          className="p-1.5 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-ink-secondary hover:text-ink transition-colors shrink-0 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Image Save Directory */}
                  <div className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-medium text-ink">
                        本地图片保存目录
                      </span>
                      <span className="text-[11px] text-ink-muted">
                        {settings.customImageDir ? '自定义目录' : '默认同级 /images'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div
                        title={
                          settings.customImageDir ||
                          '默认：保存在当前文档同级 /images 目录'
                        }
                        className="flex-1 min-w-0 px-3 py-1.5 text-xs font-code rounded-lg bg-canvas border border-hairline text-ink-secondary truncate"
                      >
                        {settings.customImageDir ||
                          (isNative
                            ? '默认：文档同级 /images 目录'
                            : '默认：浏览器本地安全存储')}
                      </div>

                      {(isNative || hasBrowserDirectoryPicker()) && (
                        <button
                          type="button"
                          onClick={onPickCustomImageDir}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-xs text-ink transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <StyleIcon
                            name="folder-open"
                            themeId={theme}
                            className="w-3.5 h-3.5 shrink-0"
                          />
                          <span>更改目录</span>
                        </button>
                      )}

                      {settings.customImageDir && (
                        <button
                          type="button"
                          onClick={onResetCustomImageDir}
                          title="恢复默认（文档同级 /images）"
                          aria-label="恢复默认图片目录"
                          className="p-1.5 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-ink-secondary hover:text-ink transition-colors shrink-0 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>

                  {isNative && (
                    <div className="space-y-1.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs font-medium text-ink">
                          Markdown 图片引用路径
                        </span>
                        <span className="text-[11px] text-ink-muted">
                          {(settings.imagePathStyle || 'absolute') === 'relative'
                            ? '仅已保存文档生效（./images/...）'
                            : '默认写入完整本地路径，跨位置不丢图'}
                        </span>
                      </div>
                      <div
                        role="group"
                        aria-label="Markdown 图片引用路径"
                        className="inline-flex items-center p-0.5 rounded-lg bg-subtle border border-hairline"
                      >
                        {(
                          [
                            { id: 'absolute', label: '完整本地路径' },
                            { id: 'relative', label: '相对路径 (./images)' },
                          ] as const
                        ).map((opt) => {
                          const active =
                            (settings.imagePathStyle || 'absolute') === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                onUpdateSettings({ imagePathStyle: opt.id })
                              }
                              className={`px-3 py-1 rounded-md text-xs transition-colors cursor-pointer ${
                                active
                                  ? 'bg-canvas text-ink font-medium shadow-xs'
                                  : 'text-ink-secondary hover:text-ink'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Image Host Upload */}
                <div className="border-t border-hairline/70 pt-2 space-y-3">
                  <SettingToggleRow
                    title="粘贴图片自动上传图床"
                    description="支持 PicGo 本地服务或自定义 HTTP 接口；上传失败时自动回退至本地保存"
                    checked={Boolean(settings.imageHostEnabled)}
                    onChange={(next) =>
                      onUpdateSettings({ imageHostEnabled: next })
                    }
                  />

                  {settings.imageHostEnabled && (
                    <div className="space-y-2.5 pt-1">
                      <div
                        role="group"
                        aria-label="图床服务类型"
                        className="inline-flex items-center p-0.5 rounded-lg bg-subtle border border-hairline"
                      >
                        {(
                          [
                            { id: 'picgo', label: 'PicGo 本地服务' },
                            { id: 'custom', label: '自定义上传接口' },
                          ] as const
                        ).map((opt) => {
                          const active =
                            (settings.imageHostMode || 'picgo') === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                onUpdateSettings({
                                  imageHostMode: opt.id,
                                  imageHostEndpoint:
                                    opt.id === 'picgo' &&
                                    !settings.imageHostEndpoint
                                      ? 'http://127.0.0.1:36677/upload'
                                      : settings.imageHostEndpoint,
                                })
                              }
                              className={`px-3 py-1 rounded-md text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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

                      <input
                        type="text"
                        aria-label="图床上传接口地址"
                        value={settings.imageHostEndpoint || ''}
                        onChange={(e) =>
                          onUpdateSettings({
                            imageHostEndpoint: e.target.value,
                          })
                        }
                        placeholder={
                          (settings.imageHostMode || 'picgo') === 'picgo'
                            ? 'http://127.0.0.1:36677/upload'
                            : 'https://your-image-host.example/api/upload'
                        }
                        spellCheck={false}
                        className="w-full px-3 py-1.5 text-xs font-code rounded-lg bg-canvas border border-hairline text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
                      />

                      {(settings.imageHostMode || 'picgo') === 'custom' && (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <input
                            type="password"
                            aria-label="图床 Bearer Token"
                            value={settings.imageHostToken || ''}
                            onChange={(e) =>
                              onUpdateSettings({
                                imageHostToken: e.target.value,
                              })
                            }
                            placeholder="Bearer Token（可选）"
                            spellCheck={false}
                            className="px-2.5 py-1.5 text-xs font-code rounded-lg bg-canvas border border-hairline text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
                          />
                          <input
                            type="text"
                            aria-label="表单文件字段名"
                            value={settings.imageHostFieldName || ''}
                            onChange={(e) =>
                              onUpdateSettings({
                                imageHostFieldName: e.target.value,
                              })
                            }
                            placeholder="字段名 (默认 file)"
                            spellCheck={false}
                            className="px-2.5 py-1.5 text-xs font-code rounded-lg bg-canvas border border-hairline text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
                          />
                          <input
                            type="text"
                            aria-label="返回 URL JSON 路径"
                            value={settings.imageHostResponsePath || ''}
                            onChange={(e) =>
                              onUpdateSettings({
                                imageHostResponsePath: e.target.value,
                              })
                            }
                            placeholder="JSON 路径 (如 data.url)"
                            spellCheck={false}
                            className="px-2.5 py-1.5 text-xs font-code rounded-lg bg-canvas border border-hairline text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* 全局搜索与全盘索引（类似 Everything） */}
                <div className="border-t border-hairline/70 pt-4 space-y-3">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h3 className="text-xs font-semibold text-ink">
                        全局搜索与全盘索引（类似 Everything）
                      </h3>
                      <p className="text-[11px] text-ink-muted mt-0.5 leading-relaxed">
                        程序启动后在后台建立低内存路径索引，Ctrl+P 与全局搜索不局限于当前打开文件夹，并同时检索文件名与文件内容
                      </p>
                    </div>
                  </div>

                  <div className="divide-y divide-hairline/70">
                    <SettingToggleRow
                      title="启动时后台建立磁盘文件索引"
                      description="采用目录驻留表压缩存储，数万文件仅占极少内存，关闭后全局搜索仅检索已打开文稿与当前工作区"
                      checked={settings.diskSearchEnabled ?? true}
                      onChange={(checked) =>
                        onUpdateSettings({ diskSearchEnabled: checked })
                      }
                    />
                  </div>

                  {(settings.diskSearchEnabled ?? true) && (
                    <div className="space-y-3 pt-1">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-ink-secondary">
                            索引扫描范围
                          </span>
                          <span className="text-[11px] text-ink-muted">
                            {getDiskScopeLabel(settings.diskSearchScope || 'all-drives')}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          {(
                            [
                              { id: 'all-drives', label: '全磁盘', hint: '自动扫描固定盘符 / 主目录' },
                              { id: 'user-home', label: '用户主目录', hint: '桌面 / 文档 / 项目目录' },
                              { id: 'custom', label: '自定义目录', hint: '仅索引指定文件夹' },
                            ] as ReadonlyArray<{
                              id: DiskSearchScope;
                              label: string;
                              hint: string;
                            }>
                          ).map((opt) => {
                            const active =
                              (settings.diskSearchScope || 'all-drives') === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() =>
                                  onUpdateSettings({ diskSearchScope: opt.id })
                                }
                                className={`px-2.5 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                                  active
                                    ? 'border-accent bg-accent/10 text-ink'
                                    : 'border-hairline bg-canvas text-ink-secondary hover:bg-subtle'
                                }`}
                              >
                                <div
                                  className={`text-xs font-medium ${
                                    active ? 'text-accent' : 'text-ink'
                                  }`}
                                >
                                  {opt.label}
                                </div>
                                <div className="text-[10px] text-ink-muted truncate mt-0.5">
                                  {opt.hint}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {(settings.diskSearchScope || 'all-drives') === 'custom' && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] text-ink-muted">
                              自定义索引目录（{(settings.diskSearchCustomDirs || []).length} 个）
                            </span>
                            {onAddDiskSearchCustomDir && (
                              <button
                                type="button"
                                onClick={onAddDiskSearchCustomDir}
                                disabled={!isNative}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-[11px] text-ink disabled:opacity-45 cursor-pointer transition-colors"
                              >
                                <Plus className="w-3 h-3" aria-hidden="true" />
                                <span>添加目录</span>
                              </button>
                            )}
                          </div>
                          {(settings.diskSearchCustomDirs || []).length === 0 ? (
                            <p className="text-[11px] text-ink-muted py-1.5">
                              尚未添加自定义目录，点击右上角「添加目录」指定检索路径。
                            </p>
                          ) : (
                            <div className="space-y-1">
                              {(settings.diskSearchCustomDirs || []).map((dir) => (
                                <div
                                  key={dir}
                                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-hairline bg-canvas text-[11px]"
                                >
                                  <span
                                    className="font-code text-ink-secondary truncate"
                                    title={dir}
                                  >
                                    {dir}
                                  </span>
                                  {onRemoveDiskSearchCustomDir && (
                                    <button
                                      type="button"
                                      onClick={() => onRemoveDiskSearchCustomDir(dir)}
                                      aria-label={`移除目录 ${dir}`}
                                      className="p-1 rounded text-ink-muted hover:text-rose-500 hover:bg-subtle cursor-pointer shrink-0"
                                    >
                                      <Trash2 className="w-3 h-3" aria-hidden="true" />
                                    </button>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      <SettingToggleRow
                        title="索引全部文件类型"
                        description="默认仅索引 Markdown、.todo、Word、表格、PDF、EPUB、代码与文本等常用文档（推荐，内存更低）；开启后将索引磁盘中所有文件类型"
                        checked={Boolean(settings.diskSearchIncludeAllFiles)}
                        onChange={(checked) =>
                          onUpdateSettings({ diskSearchIncludeAllFiles: checked })
                        }
                      />

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-ink-muted">
                        <div className="min-w-0 tabular-nums truncate">
                          {!isNative ? (
                            <span>
                              当前为浏览器环境，全盘后台索引在桌面客户端自动生效；当前仍可检索已打开文稿与工作区文件名及内容
                            </span>
                          ) : diskIndexStatus?.state === 'scanning' ? (
                            <span>
                              正在后台建立索引 · 已收录{' '}
                              {diskIndexStatus.indexedFiles.toLocaleString()} 个文件
                            </span>
                          ) : diskIndexStatus?.state === 'ready' ? (
                            <span>
                              已索引 {diskIndexStatus.indexedFiles.toLocaleString()} 文件 ·{' '}
                              {diskIndexStatus.indexedDirs.toLocaleString()} 目录 · 约{' '}
                              {formatMemoryBytes(diskIndexStatus.approxMemoryBytes)} · 耗时{' '}
                              {formatScanDuration(diskIndexStatus.durationMs)}
                            </span>
                          ) : diskIndexStatus?.state === 'error' ? (
                            <span className="text-rose-500">
                              索引失败：{diskIndexStatus.error || '未知错误'}
                            </span>
                          ) : (
                            <span>索引待命，将于启动后自动扫描</span>
                          )}
                        </div>
                        {isNative && onRebuildDiskIndex && (
                          <button
                            type="button"
                            disabled={diskIndexStatus?.state === 'scanning'}
                            onClick={onRebuildDiskIndex}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-[11px] text-ink disabled:opacity-50 cursor-pointer shrink-0 transition-colors"
                          >
                            <RefreshCw
                              className={`w-3 h-3 text-ink-muted ${
                                diskIndexStatus?.state === 'scanning' ? 'animate-spin' : ''
                              }`}
                              aria-hidden="true"
                            />
                            <span>
                              {diskIndexStatus?.state === 'scanning'
                                ? '扫描中...'
                                : '重建索引'}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 4. 同步与备份 */}
            {activeCategory === 'sync' && (
              <div className="space-y-5">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h3 className="text-xs font-semibold text-ink">
                      知识库备份与多端同步
                    </h3>
                    <p className="text-[11px] text-ink-muted mt-0.5">
                      使用离线便携压缩包、本机 Git 或 WebDAV 协议跨设备同步文稿
                    </p>
                  </div>

                  {onExportWorkspaceZip && (
                    <button
                      type="button"
                      onClick={() => {
                        onExportWorkspaceZip();
                        setSyncHint('已打包导出当前已打开笔记与本地图片 (.zip)');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-xs text-ink transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <FileArchive
                        className="w-3.5 h-3.5 text-ink-muted"
                        aria-hidden="true"
                      />
                      <span>导出便携包 (.zip)</span>
                    </button>
                  )}
                </div>

                {isNative && primaryWorkspaceDir && (
                  <div className="border-t border-hairline/70 pt-4 flex items-center justify-between gap-4">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5 text-xs font-medium text-ink">
                        <GitBranch
                          className="w-3.5 h-3.5 text-ink-muted shrink-0"
                          aria-hidden="true"
                        />
                        <span className="truncate">系统 Git 工作区同步</span>
                      </div>
                      <div className="text-[11px] text-ink-muted truncate tabular-nums">
                        {gitStatus
                          ? gitStatus.isRepo
                            ? `${gitStatus.branch || 'HEAD'} · ${gitStatus.changedCount} 项变更 · ${gitStatus.hasRemote ? '已关联远端' : '仅本地仓库'}`
                            : gitStatus.summary
                          : '正在检测本机 Git 仓库状态...'}
                      </div>
                    </div>
                    {gitStatus?.available && gitStatus.isRepo && (
                      <button
                        type="button"
                        disabled={gitBusy}
                        onClick={async () => {
                          setGitBusy(true);
                          setSyncHint(null);
                          try {
                            const res = await runWorkspaceGitQuickSync({
                              repoDir: primaryWorkspaceDir,
                            });
                            setSyncHint(res.message);
                            const refreshed =
                              await queryWorkspaceGitStatus(
                                primaryWorkspaceDir
                              );
                            setGitStatus(refreshed);
                          } catch (err) {
                            setSyncHint(
                              err instanceof Error
                                ? err.message
                                : 'Git 同步失败'
                            );
                          } finally {
                            setGitBusy(false);
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-xs font-medium text-ink disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {gitBusy ? '同步中...' : 'Git 提交并同步'}
                      </button>
                    )}
                  </div>
                )}

                <div className="border-t border-hairline/70 pt-4 space-y-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-medium text-ink">
                      WebDAV 云端同步
                    </span>
                    <span className="text-[11px] text-ink-muted">
                      兼容坚果云 · Nextcloud · Alist
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="text"
                      aria-label="WebDAV 服务地址"
                      value={settings.webdavEndpoint || ''}
                      onChange={(e) =>
                        onUpdateSettings({ webdavEndpoint: e.target.value })
                      }
                      placeholder="https://dav.jianguoyun.com/dav/"
                      spellCheck={false}
                      className="sm:col-span-2 px-3 py-1.5 text-xs font-code rounded-lg bg-canvas border border-hairline text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
                    />
                    <input
                      type="text"
                      aria-label="WebDAV 远程目录"
                      value={settings.webdavRemoteDir ?? 'MarkLite'}
                      onChange={(e) =>
                        onUpdateSettings({ webdavRemoteDir: e.target.value })
                      }
                      placeholder="远程目录 (MarkLite)"
                      spellCheck={false}
                      className="px-3 py-1.5 text-xs font-code rounded-lg bg-canvas border border-hairline text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      aria-label="WebDAV 账号"
                      value={settings.webdavUsername || ''}
                      onChange={(e) =>
                        onUpdateSettings({ webdavUsername: e.target.value })
                      }
                      placeholder="账号 / 邮箱"
                      spellCheck={false}
                      className="px-3 py-1.5 text-xs font-code rounded-lg bg-canvas border border-hairline text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
                    />
                    <input
                      type="password"
                      aria-label="WebDAV 应用密码"
                      value={settings.webdavPassword || ''}
                      onChange={(e) =>
                        onUpdateSettings({ webdavPassword: e.target.value })
                      }
                      placeholder="应用专用密码"
                      spellCheck={false}
                      className="px-3 py-1.5 text-xs font-code rounded-lg bg-canvas border border-hairline text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {onWebDavPush && (
                      <button
                        type="button"
                        disabled={webdavBusy !== null}
                        onClick={async () => {
                          setWebdavBusy('push');
                          setSyncHint(null);
                          try {
                            const msg = await onWebDavPush();
                            setSyncHint(msg);
                          } catch (err) {
                            setSyncHint(
                              err instanceof Error
                                ? err.message
                                : 'WebDAV 推送失败'
                            );
                          } finally {
                            setWebdavBusy(null);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-xs text-ink disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <CloudUpload
                          className="w-3.5 h-3.5 text-ink-muted"
                          aria-hidden="true"
                        />
                        <span>
                          {webdavBusy === 'push'
                            ? '推送中...'
                            : '推送备份至云端'}
                        </span>
                      </button>
                    )}

                    {onWebDavPull && (
                      <button
                        type="button"
                        disabled={webdavBusy !== null}
                        onClick={async () => {
                          setWebdavBusy('pull');
                          setSyncHint(null);
                          try {
                            const msg = await onWebDavPull();
                            setSyncHint(msg);
                          } catch (err) {
                            setSyncHint(
                              err instanceof Error
                                ? err.message
                                : 'WebDAV 拉取失败'
                            );
                          } finally {
                            setWebdavBusy(null);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-xs text-ink disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <CloudDownload
                          className="w-3.5 h-3.5 text-ink-muted"
                          aria-hidden="true"
                        />
                        <span>
                          {webdavBusy === 'pull'
                            ? '拉取中...'
                            : '从云端拉取恢复'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                {syncHint && (
                  <p className="text-xs text-accent leading-relaxed">
                    {syncHint}
                  </p>
                )}

                <div className="pt-3 border-t border-hairline/70 text-[11px] text-ink-muted leading-relaxed">
                  提示：除 WebDAV 与 Git 同步外，桌面端也可直接将工作区文件夹建在 iCloud Drive、OneDrive 或坚果云同步盘目录中，保存时即自动跨设备实时增量同步。
                </div>
              </div>
            )}

            {/* 5. 系统与关于 */}
            {activeCategory === 'about' && (
              <div className="space-y-5">
                {/* Version & Update Header Row */}
                <div className="flex items-center justify-between gap-4 pb-4 border-b border-hairline/70">
                  <div className="flex items-center gap-3 min-w-0">
                    <BrandMark className="w-9 h-9 shrink-0" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-ink">
                          MarkLite
                        </span>
                        <span className="text-xs text-ink-muted tabular-nums">
                          v{APP_VERSION}
                        </span>
                      </div>
                      <div className="text-[11px] text-ink-muted flex items-center gap-1.5 mt-0.5">
                        <span>{OPEN_SOURCE_LICENSE} 开源协议</span>
                        <span aria-hidden="true">·</span>
                        <a
                          href={`https://github.com/${activeRepoSlug}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hover:text-ink underline underline-offset-2"
                        >
                          GitHub 仓库
                        </a>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowRepoEditor((prev) => !prev)}
                      title="自定义更新仓库"
                      aria-label="自定义更新仓库"
                      className="p-2 rounded-lg border border-hairline bg-canvas text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer"
                    >
                      <SlidersHorizontal
                        className="w-3.5 h-3.5"
                        aria-hidden="true"
                      />
                    </button>
                    <button
                      type="button"
                      onClick={handleCheckUpdates}
                      disabled={checkingUpdate}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-accent text-accent-fg hover:opacity-90 disabled:opacity-60 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${checkingUpdate ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>{checkingUpdate ? '检查中...' : '检查更新'}</span>
                    </button>
                  </div>
                </div>

                {showRepoEditor && (
                  <div className="space-y-1">
                    <label
                      htmlFor="github-repo-input"
                      className="block text-[11px] text-ink-muted"
                    >
                      自定义 GitHub 发行源（owner/repo）
                    </label>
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
                      className="w-full px-3 py-1.5 text-xs font-code rounded-lg bg-canvas border border-hairline text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
                    />
                  </div>
                )}

                {checkingUpdate && !updateResult && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="rounded-xl border border-hairline bg-canvas p-3 text-xs text-ink-secondary flex items-center gap-2"
                  >
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-accent shrink-0" aria-hidden="true" />
                    <span>正在检查 GitHub 最新发行版本...</span>
                  </div>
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
                    className="rounded-xl border border-hairline bg-canvas p-3.5 space-y-2.5 text-xs"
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
                          <ArrowUpRight
                            className="w-3 h-3"
                            aria-hidden="true"
                          />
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
                              <span>版本更新日志</span>
                              <ChevronDown
                                className="w-3.5 h-3.5 transition-transform group-open:rotate-180"
                                aria-hidden="true"
                              />
                            </summary>
                            <div className="mt-2 rounded-lg bg-subtle/60 p-2.5 max-h-40 overflow-y-auto">
                              <ReleaseNotes notes={updateResult.notes} />
                            </div>
                          </details>
                        )}
                      </>
                    )}
                  </div>
                )}

                <div>
                  {isNative && (
                    <SettingToggleRow
                      title="关闭窗口时最小化到系统托盘"
                      description="隐藏到后台保持常驻，下次打开主界面或双击图片实现秒开（可在托盘右键彻底退出）"
                      checked={settings.closeToTray !== false}
                      onChange={(next) =>
                        onUpdateSettings({ closeToTray: next })
                      }
                    />
                  )}

                  <SettingToggleRow
                    title="启动时自动检查新版本"
                    description="仅在启动时最多静默检查一次（24 小时冷却，不后台轮询），避免频繁请求触发 GitHub 限流"
                    checked={settings.autoCheckUpdates}
                    onChange={(next) =>
                      onUpdateSettings({ autoCheckUpdates: next })
                    }
                  />

                  {isNative && (
                    <div className="flex items-center justify-between gap-4 py-3 border-b border-hairline/70 last:border-b-0">
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-xs font-medium text-ink">
                          PDF 按需离线阅读扩展
                        </div>
                        <div className="text-[11px] text-ink-muted tabular-nums">
                          {pdfExtStatus?.installed
                            ? `已离线安装 (v${pdfExtStatus.version} · ${(pdfExtStatus.totalBytes / (1024 * 1024)).toFixed(2)} MB)`
                            : '默认未内置以保持 < 2MB 安装包体积，打开 .pdf 时自动按需下载'}
                        </div>
                        {pdfExtHint && (
                          <div className="text-[11px] text-accent">
                            {pdfExtHint}
                          </div>
                        )}
                      </div>
                      <div className="shrink-0">
                        {!pdfExtStatus?.installed ? (
                          <button
                            type="button"
                            disabled={pdfExtBusy}
                            onClick={async () => {
                              setPdfExtBusy(true);
                              setPdfExtHint(null);
                              try {
                                const next =
                                  await installPdfRuntime(activeRepoSlug);
                                setPdfExtStatus(next);
                                setPdfExtHint('PDF 离线阅读扩展已安装完成');
                              } catch (err) {
                                setPdfExtHint(
                                  err instanceof Error
                                    ? err.message
                                    : '安装 PDF 扩展失败'
                                );
                              } finally {
                                setPdfExtBusy(false);
                              }
                            }}
                            className="px-3 py-1.5 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-xs text-ink disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {pdfExtBusy ? '下载中...' : '预安装扩展'}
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
                                setPdfExtHint(
                                  '已清理本地 PDF 扩展缓存，需要时将重新按需获取'
                                );
                              } catch (err) {
                                setPdfExtHint(
                                  err instanceof Error
                                    ? err.message
                                    : '清理失败'
                                );
                              } finally {
                                setPdfExtBusy(false);
                              }
                            }}
                            className="px-3 py-1.5 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-xs text-ink-secondary hover:text-ink disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            清理缓存
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {isWindowsNative && (
                    <>
                      <SettingToggleRow
                        title="文档系统右键菜单集成"
                        description="为 .md / .docx / .pdf 文件注册右键「使用 MarkLite 打开」"
                        checked={contextMenuEnabled}
                        disabled={contextMenuBusy}
                        onChange={async (next) => {
                          setContextMenuBusy(true);
                          setIntegrationHint(null);
                          try {
                            const res = await setMarkdownContextMenu(next);
                            setContextMenuEnabled(res);
                            setIntegrationHint(
                              res
                                ? '已启用文档右键「使用 MarkLite 打开」'
                                : '已移除文档右键菜单'
                            );
                          } catch (err) {
                            setIntegrationHint(
                              err instanceof Error ? err.message : '操作失败'
                            );
                          } finally {
                            setContextMenuBusy(false);
                          }
                        }}
                      />

                      <SettingToggleRow
                        title="图片查看器右键菜单集成"
                        description="为 .png / .jpg / .webp / .gif 注册右键「使用 MarkLite 查看图片」"
                        checked={imageMenuEnabled}
                        disabled={imageMenuBusy}
                        onChange={async (next) => {
                          setImageMenuBusy(true);
                          setIntegrationHint(null);
                          try {
                            const res = await setImageContextMenu(next);
                            setImageMenuEnabled(res);
                            setIntegrationHint(
                              res
                                ? '已启用图片右键菜单并注册图片格式关联'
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
                      />

                      <div className="pt-3 mt-1 border-t border-hairline/70 space-y-2.5">
                        <div className="flex items-start justify-between gap-4">
                          <div className="min-w-0 space-y-0.5">
                            <div className="text-xs font-medium text-ink">
                              Windows 资源管理器预览窗格
                            </div>
                            <div className="text-[11px] text-ink-muted leading-relaxed">
                              使用独立轻量的原生预览组件，在文件资源管理器右侧（Alt+P）直接预览文档、图片与配置文件，无需启动主程序。
                            </div>
                          </div>
                          <span
                            className={`text-[11px] font-medium px-2 py-0.5 rounded border whitespace-nowrap shrink-0 ${
                              previewStatus?.dllInstalled
                                ? isAnyWindowsPreviewGroupEnabled(previewStatus)
                                  ? 'text-accent border-accent/40 bg-accent-soft/50'
                                  : 'text-ink-secondary border-hairline bg-subtle/60'
                                : 'text-ink-muted border-hairline bg-canvas'
                            }`}
                          >
                            {previewStatus === null
                              ? '检测中...'
                              : !previewStatus.dllInstalled
                                ? '需安装版启用'
                                : isAnyWindowsPreviewGroupEnabled(previewStatus)
                                  ? `已启用 ${countEnabledWindowsPreviewGroups(previewStatus)}/${WINDOWS_PREVIEW_GROUPS.length} 项`
                                  : '组件已就绪'}
                          </span>
                        </div>

                        {previewStatus && !previewStatus.dllInstalled && (
                          <p className="text-[11px] text-ink-muted bg-subtle/50 border border-hairline/70 rounded-lg px-2.5 py-2 leading-relaxed">
                            当前目录未检测到独立预览组件（marklite_preview.dll）。绿色单文件版不包含资源管理器扩展，请使用 Windows 安装版（setup.exe）以启用预览窗格集成。
                          </p>
                        )}

                        <div className="rounded-lg border border-hairline/70 bg-canvas/50 px-3">
                          {WINDOWS_PREVIEW_GROUPS.map((group) => {
                            const checked = Boolean(
                              previewStatus?.enabledGroups[group.id]
                            );
                            return (
                              <SettingToggleRow
                                key={group.id}
                                title={group.title}
                                description={group.description}
                                checked={checked}
                                disabled={
                                  previewBusy || !previewStatus?.dllInstalled
                                }
                                onChange={async (next) => {
                                  setPreviewBusy(true);
                                  setPreviewHint(null);
                                  try {
                                    const updated =
                                      await setWindowsPreviewHandlerGroup(
                                        group.id,
                                        next
                                      );
                                    setPreviewStatus(updated);
                                    const title = getWindowsPreviewGroupTitle(
                                      group.id
                                    );
                                    setPreviewHint(
                                      updated.enabledGroups[group.id]
                                        ? `已启用「${title}」，在资源管理器按 Alt+P 即可预览`
                                        : `已关闭「${title}」并还原原有预览设置`
                                    );
                                  } catch (err) {
                                    setPreviewHint(
                                      err instanceof Error
                                        ? err.message
                                        : '切换资源管理器预览失败'
                                    );
                                  } finally {
                                    setPreviewBusy(false);
                                  }
                                }}
                              />
                            );
                          })}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                          <span className="text-[11px] text-ink-muted">
                            提示：在文件资源管理器中按 Alt+P 开启右侧预览窗格即可生效。
                          </span>
                          <button
                            type="button"
                            disabled={
                              previewBusy ||
                              !isAnyWindowsPreviewGroupEnabled(previewStatus)
                            }
                            onClick={async () => {
                              setPreviewBusy(true);
                              setPreviewHint(null);
                              try {
                                const updated =
                                  await restoreWindowsDefaultPreviews();
                                setPreviewStatus(updated);
                                setPreviewHint(
                                  '已还原全部文件类型的 Windows 默认预览处理程序'
                                );
                              } catch (err) {
                                setPreviewHint(
                                  err instanceof Error
                                    ? err.message
                                    : '还原默认预览失败'
                                );
                              } finally {
                                setPreviewBusy(false);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-xs text-ink-secondary hover:text-ink disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" aria-hidden="true" />
                            <span>一键还原系统默认预览</span>
                          </button>
                        </div>

                        {previewHint && (
                          <p className="text-xs text-accent">{previewHint}</p>
                        )}
                      </div>

                      <div className="pt-3 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            void openWindowsDefaultApps().catch(() => {});
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-xs text-ink-secondary hover:text-ink transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <ExternalLink className="w-3 h-3" aria-hidden="true" />
                          <span>打开系统默认应用设置</span>
                        </button>
                      </div>

                      {integrationHint && (
                        <p className="pt-2 text-xs text-accent">
                          {integrationHint}
                        </p>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  CloudDownload,
  CloudUpload,
  ExternalLink,
  FileArchive,
  GitBranch,
  Globe,
  Link2,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Terminal,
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
  MarkdownDocument,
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
import { getInMemoryBinaryCacheByteStats } from '../utils/docBinaryStore';
import {
  appendMemorySample,
  buildAppMemorySnapshot,
  buildMemorySparklineGeometry,
  formatMemoryBytes as formatMonitorBytes,
  readBrowserJsHeapStats,
  type AppMemorySnapshot,
  type MemoryTrendSample,
} from '../utils/memoryMonitor';
import {
  CLIPBOARD_HOTKEY_PRESETS,
  DEFAULT_CLIPBOARD_HOTKEY,
  DEFAULT_QUICK_LAUNCHER_HOTKEY,
  QUICK_LAUNCHER_HOTKEY_PRESETS,
  formatHeldModifiers,
  formatKeyboardEventToHotkey,
  getAppMemoryStatsNative,
  getAutoLaunchEnabledNative,
  getClipboardHotkeyStatusNative,
  getPdfRuntimeStatus,
  getQuickLauncherHotkeyStatusNative,
  getWindowsPreviewHandlerStatus,
  hasBrowserDirectoryPicker,
  installPdfRuntime,
  isImageContextMenuRegistered,
  isMarkdownContextMenuRegistered,
  isRelativeOrTemplateImageDir,
  isTauriNativeClient,
  openWindowsDefaultApps,
  previewImageDirExample,
  refreshWindowsFileTypeIconsNative,
  removePdfRuntime,
  restoreWindowsDefaultPreviews,
  setAutoLaunchEnabledNative,
  setClipboardHotkeyNative,
  setImageContextMenu,
  setMarkdownContextMenu,
  setQuickLauncherHotkeyNative,
  setWindowsPreviewHandlerGroup,
  trimAppWorkingSetNative,
  type GlobalHotkeyStatus,
  type PdfRuntimeStatus,
} from '../utils/localFileBridge';
import {
  FILE_TYPE_ICON_SHOWCASE,
  hotkeysConflict,
} from '../utils/quickLauncherHotkey';
import {
  WINDOWS_PREVIEW_GROUPS,
  countEnabledWindowsPreviewGroups,
  getWindowsPreviewGroupTitle,
  isAnyWindowsPreviewGroupEnabled,
  type WindowsPreviewHandlerStatus,
} from '../utils/windowsPreviewHandler';
import {
  pickNativeSyncParentDir,
  queryWorkspaceGitStatus,
  runWorkspaceGitQuickSync,
  type GitRepoStatusResult,
} from '../utils/syncBridge';
import {
  redactSecretFromText,
  sanitizeGitHubRepoName,
  verifyGitHubToken,
  type GitHubInitCreateRequest,
  type GitHubProjectSyncRequest,
  type GitHubPullRequest,
  type GitHubSyncActionResult,
} from '../utils/githubSync';
import type { WorkspaceFolderState } from './Sidebar';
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
import {
  localizeThemeFilterLabel,
  localizeThemeMeta,
  useI18n,
} from '../i18n';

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
  workspaceFolders?: readonly WorkspaceFolderState[];
  githubToken?: string;
  onGithubTokenChange?: (token: string) => void;
  onPullGitHubRepo?: (req: GitHubPullRequest) => Promise<GitHubSyncActionResult>;
  onInitAndCreateGitHubRepo?: (
    req: GitHubInitCreateRequest
  ) => Promise<GitHubSyncActionResult>;
  onSyncProjectWithGitHub?: (
    req: GitHubProjectSyncRequest
  ) => Promise<GitHubSyncActionResult>;
  onExportWorkspaceZip?: () => void;
  onWebDavPush?: () => Promise<string>;
  onWebDavPull?: () => Promise<string>;
  diskIndexStatus?: DiskIndexStatus | null;
  onRebuildDiskIndex?: () => void;
  onAddDiskSearchCustomDir?: () => void;
  onRemoveDiskSearchCustomDir?: (dir: string) => void;
  updateController: DesktopUpdateController;
  documents?: readonly MarkdownDocument[];
  imageAssets?: Record<string, string>;
  onReleaseIdleCaches?: () => { releasedBinaryEntries: number };
}

const SETTINGS_CATEGORIES: ReadonlyArray<{
  id: SettingsCategoryId;
  label: string;
  labelEn: string;
  iconName: StyleIconName;
}> = [
  { id: 'appearance', label: '外观与排版', labelEn: 'Appearance', iconName: 'appearance' },
  { id: 'editor', label: '编辑与书写', labelEn: 'Editor & Writing', iconName: 'editor' },
  { id: 'storage', label: '文件与图床', labelEn: 'Files & Search', iconName: 'storage' },
  { id: 'sync', label: '同步与备份', labelEn: 'Sync & Backup', iconName: 'sync' },
  { id: 'monitor', label: '资源监控', labelEn: 'Memory Monitor', iconName: 'monitor' },
  { id: 'about', label: '系统与关于', labelEn: 'System & About', iconName: 'about' },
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
  isEn: boolean;
  onSelect: (id: ThemeId) => void;
}

const ThemeSpecimenCard: React.FC<ThemeSpecimenCardProps> = React.memo(
  ({ item, active, isEn, onSelect }) => {
    const meta = localizeThemeMeta(item, isEn);
    return (
      <button
        type="button"
        onClick={() => onSelect(item.id)}
        aria-pressed={active}
        title={`${meta.name} (${item.id}) — ${meta.subtitle}`}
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
            {meta.name}
          </span>
          <span className="text-[10px] text-ink-muted truncate shrink-0 max-w-[46%]">
            {meta.badge}
          </span>
        </div>
      </button>
    );
  }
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
  workspaceFolders = [],
  githubToken = '',
  onGithubTokenChange,
  onPullGitHubRepo,
  onInitAndCreateGitHubRepo,
  onSyncProjectWithGitHub,
  onExportWorkspaceZip,
  onWebDavPush,
  onWebDavPull,
  diskIndexStatus = null,
  onRebuildDiskIndex,
  onAddDiskSearchCustomDir,
  onRemoveDiskSearchCustomDir,
  updateController,
  documents = [],
  imageAssets = {},
  onReleaseIdleCaches,
}) => {
  const { updateResult, checking: checkingUpdate, installer, check } =
    updateController;
  const updateResultRef = useRef<HTMLDivElement>(null);
  const isNative = isTauriNativeClient();
  const isWindowsNative = isNative && detectClientOs() === 'windows';
  const runtimeCarrier = detectRuntimeCarrier();
  const isWebCompat = runtimeCarrier === 'web-compat';
  const { language, isEn, setLanguage, tr } = useI18n();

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
  const [githubSyncMode, setGithubSyncMode] = useState<'pull' | 'init' | 'local-git'>('pull');
  const [ghPullRepo, setGhPullRepo] = useState('');
  const [ghPullBranch, setGhPullBranch] = useState('main');
  const [ghPullViaLocalGit, setGhPullViaLocalGit] = useState(isNative);
  const [ghCloneParentDir, setGhCloneParentDir] = useState('');
  const [ghCloneFolderName, setGhCloneFolderName] = useState('');
  const [ghInitTargetId, setGhInitTargetId] = useState<string>('__open_docs__');
  const [ghInitRepoName, setGhInitRepoName] = useState('marklite-notes');
  const [ghInitDesc, setGhInitDesc] = useState('');
  const [ghInitBranch, setGhInitBranch] = useState('main');
  const [ghInitPrivate, setGhInitPrivate] = useState(true);
  const [ghInitUseLocalGit, setGhInitUseLocalGit] = useState(isNative);
  const [ghLocalGitFolderId, setGhLocalGitFolderId] = useState<string>('');
  const [ghLocalGitRemoteUrl, setGhLocalGitRemoteUrl] = useState('');
  const [ghLocalGitCommitMsg, setGhLocalGitCommitMsg] = useState('');
  const [ghTokenVerifying, setGhTokenVerifying] = useState(false);
  const [ghVerifiedUser, setGhVerifiedUser] = useState<string | null>(null);
  const [ghSyncBusy, setGhSyncBusy] = useState<string | null>(null);
  const [ghSyncNotice, setGhSyncNotice] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);
  const [hotkeyStatus, setHotkeyStatus] = useState<GlobalHotkeyStatus | null>(null);
  const [hotkeyBusy, setHotkeyBusy] = useState(false);
  const [clipboardHotkeyStatus, setClipboardHotkeyStatus] =
    useState<GlobalHotkeyStatus | null>(null);
  const [clipboardHotkeyBusy, setClipboardHotkeyBusy] = useState(false);
  const [recordingHotkeyTarget, setRecordingHotkeyTarget] = useState<
    null | 'launcher' | 'clipboard'
  >(null);
  const [recordingModifiers, setRecordingModifiers] = useState('');
  const [hotkeyConflictHint, setHotkeyConflictHint] = useState<string | null>(null);
  const [iconRefreshBusy, setIconRefreshBusy] = useState(false);
  const [autoLaunchEnabled, setAutoLaunchEnabled] = useState(false);
  const [autoLaunchBusy, setAutoLaunchBusy] = useState(false);
  const [autoLaunchHint, setAutoLaunchHint] = useState<string | null>(null);
  const [memSnapshot, setMemSnapshot] = useState<AppMemorySnapshot | null>(null);
  const [memHistory, setMemHistory] = useState<MemoryTrendSample[]>([]);
  const [monitorAutoRefresh, setMonitorAutoRefresh] = useState(true);
  const [monitorSampling, setMonitorSampling] = useState(false);
  const [monitorActionHint, setMonitorActionHint] = useState<string | null>(null);
  const monitorInputsRef = useRef({
    documents,
    imageAssets,
    diskIndexStatus,
  });
  monitorInputsRef.current = {
    documents,
    imageAssets,
    diskIndexStatus,
  };

  const sampleMemoryNow = React.useCallback(async () => {
    setMonitorSampling(true);
    try {
      const nativeStats = isNative ? await getAppMemoryStatsNative() : null;
      const jsHeapStats = readBrowserJsHeapStats();
      const binaryStats = getInMemoryBinaryCacheByteStats();
      const latestInputs = monitorInputsRef.current;
      const snap = buildAppMemorySnapshot({
        nativeStats,
        jsHeapStats,
        documents: latestInputs.documents,
        imageAssets: latestInputs.imageAssets,
        binaryStats,
        diskIndexStatus: latestInputs.diskIndexStatus,
      });
      setMemSnapshot(snap);
      setMemHistory((prev) =>
        appendMemorySample(prev, {
          timestamp: snap.sampledAt,
          bytes: snap.headlineBytes,
        })
      );
    } finally {
      setMonitorSampling(false);
    }
  }, [isNative]);

  useEffect(() => {
    if (!open || activeCategory !== 'monitor') return;
    setMonitorActionHint(null);
    void sampleMemoryNow();
    if (!monitorAutoRefresh) return;
    const timer = window.setInterval(() => {
      void sampleMemoryNow();
    }, 2000);
    return () => {
      window.clearInterval(timer);
    };
  }, [open, activeCategory, monitorAutoRefresh, sampleMemoryNow]);

  const primaryWorkspaceDir = workspaceRootPaths[0] || '';

  useEffect(() => {
    if (!open || !isNative) return;
    void getPdfRuntimeStatus().then(setPdfExtStatus);
    void getQuickLauncherHotkeyStatusNative().then(setHotkeyStatus);
    void getClipboardHotkeyStatusNative().then(setClipboardHotkeyStatus);
    void getAutoLaunchEnabledNative().then(setAutoLaunchEnabled);
    setAutoLaunchHint(null);
    setHotkeyConflictHint(null);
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

  const restorePausedHotkey = (target: 'launcher' | 'clipboard') => {
    if (!isNative) return;
    if (target === 'launcher' && settings.quickLauncherHotkeyEnabled !== false) {
      const restoreKey =
        settings.quickLauncherHotkey || DEFAULT_QUICK_LAUNCHER_HOTKEY;
      void setQuickLauncherHotkeyNative(restoreKey, { persist: false }).then(
        setHotkeyStatus
      );
    } else if (
      target === 'clipboard' &&
      settings.clipboardHotkeyEnabled !== false
    ) {
      const restoreKey =
        settings.clipboardHotkey || DEFAULT_CLIPBOARD_HOTKEY;
      void setClipboardHotkeyNative(restoreKey, { persist: false }).then(
        setClipboardHotkeyStatus
      );
    }
  };

  const cancelHotkeyRecording = () => {
    const prevTarget = recordingHotkeyTarget;
    setRecordingHotkeyTarget(null);
    setRecordingModifiers('');
    if (prevTarget) {
      restorePausedHotkey(prevTarget);
    }
  };

  const startHotkeyRecording = (target: 'launcher' | 'clipboard') => {
    if (recordingHotkeyTarget === target) return;
    if (recordingHotkeyTarget && recordingHotkeyTarget !== target) {
      restorePausedHotkey(recordingHotkeyTarget);
    }
    setHotkeyConflictHint(null);
    setRecordingModifiers('');
    setRecordingHotkeyTarget(target);
    if (isNative) {
      if (target === 'launcher') {
        void setQuickLauncherHotkeyNative('', { persist: false });
      } else {
        void setClipboardHotkeyNative('', { persist: false });
      }
    }
  };

  useEffect(() => {
    if (recordingHotkeyTarget && activeCategory !== 'about') {
      const prevTarget = recordingHotkeyTarget;
      setRecordingHotkeyTarget(null);
      setRecordingModifiers('');
      restorePausedHotkey(prevTarget);
    }
  }, [
    activeCategory,
    recordingHotkeyTarget,
    isNative,
    settings.quickLauncherHotkey,
    settings.quickLauncherHotkeyEnabled,
    settings.clipboardHotkey,
    settings.clipboardHotkeyEnabled,
  ]);

  useEffect(() => {
    if (!open) {
      if (recordingHotkeyTarget) {
        const prevTarget = recordingHotkeyTarget;
        setRecordingHotkeyTarget(null);
        setRecordingModifiers('');
        restorePausedHotkey(prevTarget);
      }
      return;
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (recordingHotkeyTarget) {
        e.preventDefault();
        e.stopPropagation();
        if (e.key === 'Escape') {
          cancelHotkeyRecording();
          return;
        }
        const captured = formatKeyboardEventToHotkey(e);
        if (!captured) {
          setRecordingModifiers(formatHeldModifiers(e));
          return;
        }
        const otherShortcut =
          recordingHotkeyTarget === 'launcher'
            ? settings.clipboardHotkeyEnabled !== false
              ? settings.clipboardHotkey || DEFAULT_CLIPBOARD_HOTKEY
              : ''
            : settings.quickLauncherHotkeyEnabled !== false
              ? settings.quickLauncherHotkey || DEFAULT_QUICK_LAUNCHER_HOTKEY
              : '';
        if (hotkeysConflict(captured, otherShortcut)) {
          setHotkeyConflictHint(
            tr(
              `「${captured}」与另一项热键冲突，请选择不同组合键`,
              `"${captured}" conflicts with the other shortcut — please pick a different key`
            )
          );
          cancelHotkeyRecording();
          return;
        }
        const activeTarget = recordingHotkeyTarget;
        setHotkeyConflictHint(null);
        setRecordingHotkeyTarget(null);
        setRecordingModifiers('');
        if (activeTarget === 'launcher') {
          onUpdateSettings({
            quickLauncherHotkey: captured,
            quickLauncherHotkeyEnabled: true,
          });
          if (isNative) {
            void setQuickLauncherHotkeyNative(captured, { persist: true }).then(
              setHotkeyStatus
            );
          }
        } else {
          onUpdateSettings({
            clipboardHotkey: captured,
            clipboardHotkeyEnabled: true,
          });
          if (isNative) {
            void setClipboardHotkeyNative(captured, { persist: true }).then(
              setClipboardHotkeyStatus
            );
          }
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (!recordingHotkeyTarget) return;
      e.preventDefault();
      e.stopPropagation();
      setRecordingModifiers(formatHeldModifiers(e));
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('keyup', handleKeyUp, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('keyup', handleKeyUp, true);
    };
  }, [
    open,
    onClose,
    recordingHotkeyTarget,
    onUpdateSettings,
    isNative,
    settings.quickLauncherHotkey,
    settings.quickLauncherHotkeyEnabled,
    settings.clipboardHotkey,
    settings.clipboardHotkeyEnabled,
    tr,
  ]);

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
                {tr('偏好设置', 'Preferences')}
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
            aria-label={tr('关闭设置', 'Close settings')}
            className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* 2-Column Workspace Split: Left Navigation Rail + Right Focused Pane */}
        <div className="flex-1 min-h-0 flex flex-col sm:flex-row">
          {/* Left Category Navigation */}
          <nav
            aria-label={tr('设置分类', 'Settings Categories')}
            role="tablist"
            className="sm:w-44 shrink-0 border-b sm:border-b-0 sm:border-r border-hairline bg-subtle/40 px-2.5 py-2 sm:py-3.5 flex sm:flex-col gap-1 overflow-x-auto"
          >
            {SETTINGS_CATEGORIES.map(({ id, label, labelEn, iconName }) => {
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
                  <span>{isEn ? labelEn : label}</span>
                </button>
              );
            })}
          </nav>

          {/* Right Focused Content Pane */}
          <div className="flex-1 min-w-0 min-h-0 overflow-y-auto px-6 py-5">
            {/* 1. 外观与排版 */}
            {activeCategory === 'appearance' && (
              <div className="space-y-5">
                {/* Interface Language Switcher */}
                <div className="flex items-center justify-between gap-6 pb-4 border-b border-hairline/70">
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs font-semibold text-ink flex items-center gap-1.5">
                      <Globe className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{tr('界面语言', 'Interface Language')}</span>
                    </div>
                    <div className="text-[11px] text-ink-muted">
                      {tr(
                        '即时切换全局菜单、提示与对话框显示语言',
                        'Instantly switch menus, tooltips, and dialogs between Chinese and English'
                      )}
                    </div>
                  </div>
                  <div
                    role="group"
                    aria-label={tr('界面语言', 'Interface Language')}
                    className="flex items-center p-0.5 rounded-lg bg-subtle border border-hairline shrink-0"
                  >
                    {(
                      [
                        { id: 'zh-CN', label: '简体中文' },
                        { id: 'en-US', label: 'English' },
                      ] as const
                    ).map((opt) => {
                      const active = language === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            setLanguage(opt.id);
                            onUpdateSettings({ language: opt.id });
                          }}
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

                {/* 4 Core Featured Themes */}
                <div className="space-y-2.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-semibold text-ink">
                        {tr('主推经典配色', 'Core Writing Themes')}
                      </h3>
                      <p className="text-[11px] text-ink-muted mt-0.5">
                        {tr(
                          '四款高频写作基准色调，兼顾日间清爽阅读与暗夜沉浸专注',
                          'Four essential palettes crafted for crisp daytime reading and focused night writing'
                        )}
                      </p>
                    </div>
                    <span className="text-[11px] text-ink-muted tabular-nums shrink-0">
                      {tr('4 款主推', '4 Featured')}
                    </span>
                  </div>

                  <div
                    role="group"
                    aria-label={tr('主推经典主题', 'Core Writing Themes')}
                    className="grid grid-cols-2 sm:grid-cols-4 gap-2.5"
                  >
                    {CORE_THEMES.map((item) => {
                      const active = theme === item.id;
                      const meta = localizeThemeMeta(item, isEn);
                      const briefTag = isEn
                        ? meta.subtitle
                        : item.subtitle.split(' · ')[0];
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => onThemeChange(item.id)}
                          aria-pressed={active}
                          title={meta.subtitle}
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
                              {meta.name}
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
                          {tr('创意视觉风格', 'Creative Visual Styles')}
                        </h4>
                        <span className="text-[11px] text-ink-muted tabular-nums">
                          {isGalleryFiltered
                            ? tr(
                                `筛选命中 ${filteredExtendedThemes.length} 款`,
                                `${filteredExtendedThemes.length} matched`
                              )
                            : tr(
                                `共 ${EXTENDED_THEMES.length} 款`,
                                `${EXTENDED_THEMES.length} styles`
                              )}
                        </span>
                      </div>
                      <p className="text-[11px] text-ink-muted mt-0.5 leading-relaxed">
                        {tr(
                          '覆盖像素电玩、玩具次元、科幻未来、复古数码、纸本手账、东方风雅、自然秘境与先锋艺术',
                          'Pixel arcade, cartoon & toy, cyber sci-fi, retro OS, paper craft, oriental, nature, and editorial styles'
                        )}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={handlePickRandomExtendedTheme}
                      title={tr('随机体验一款创意视觉风格', 'Try a random visual style')}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-[11px] font-medium text-ink-secondary hover:text-ink transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{tr('随机换一套', 'Surprise Me')}</span>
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
                        aria-label={tr('搜索视觉风格', 'Search visual styles')}
                        value={extSearchQuery}
                        onChange={(e) => setExtSearchQuery(e.target.value)}
                        placeholder={tr(
                          '搜索风格名、英文 ID 或标签（如 青花瓷 / 包豪斯 / 蒸汽波 / dos）...',
                          'Search style name, ID, or tag (e.g. cyberpunk, bauhaus, pixel, dos)...'
                        )}
                        className="w-full pl-8 pr-7 py-1.5 text-xs rounded-lg bg-canvas border border-hairline text-ink placeholder:text-ink-muted/70 focus:outline-none focus:border-accent"
                      />
                      {extSearchQuery && (
                        <button
                          type="button"
                          onClick={() => setExtSearchQuery('')}
                          aria-label={tr('清空风格搜索', 'Clear style search')}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded text-ink-muted hover:text-ink hover:bg-subtle cursor-pointer"
                        >
                          <X className="w-3 h-3" aria-hidden="true" />
                        </button>
                      )}
                    </div>

                    <div
                      role="group"
                      aria-label={tr('明暗色调筛选', 'Light / Dark tone filter')}
                      className="flex items-center gap-0.5 p-0.5 rounded-lg bg-subtle border border-hairline self-start sm:self-auto shrink-0"
                    >
                      {(
                        [
                          { id: 'all', label: tr('全部', 'All') },
                          { id: 'light', label: tr('亮色', 'Light') },
                          { id: 'dark', label: tr('暗色', 'Dark') },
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
                    aria-label={tr('创意风格分类筛选', 'Style category filter')}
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
                          <span>{localizeThemeFilterLabel(f.id, f.label, isEn)}</span>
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
                        {tr(
                          '未找到符合当前筛选条件的视觉风格',
                          'No visual styles match the current filters'
                        )}
                      </p>
                      <button
                        type="button"
                        onClick={handleResetGalleryFilters}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border border-hairline bg-surface hover:bg-subtle text-xs font-medium text-ink transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{tr('重置筛选', 'Reset Filters')}</span>
                      </button>
                    </div>
                  ) : (
                    <div
                      role="group"
                      aria-label={tr('创意视觉风格列表', 'Creative Visual Styles')}
                      className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 max-h-[340px] overflow-y-auto pr-1"
                    >
                      {filteredExtendedThemes.map((item) => (
                        <ThemeSpecimenCard
                          key={item.id}
                          item={item}
                          active={theme === item.id}
                          isEn={isEn}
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
                      <div className="text-xs font-medium text-ink">
                        {tr('正文字体', 'Prose Font')}
                      </div>
                      <div className="text-[11px] text-ink-muted">
                        {tr(
                          '全部采用系统公用字体，零网络等待，即时切换阅读与电子书排版',
                          'Uses native system font stacks with zero network latency for instant reading typography'
                        )}
                      </div>
                    </div>
                    <div
                      role="group"
                      aria-label={tr('正文字体', 'Prose Font')}
                      className="grid grid-cols-2 sm:grid-cols-4 gap-2"
                    >
                      {PROSE_FONT_OPTIONS.map((opt) => {
                        const active = settings.proseFont === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            aria-pressed={active}
                            title={isEn ? opt.descEn : opt.desc}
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
                              {isEn ? opt.labelEn : opt.label}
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
                      <div className="text-xs font-medium text-ink">
                        {tr('画布版心宽度', 'Canvas Measure Width')}
                      </div>
                      <div className="text-[11px] text-ink-muted">
                        {tr(
                          '控制单栏写作与阅读区域的最大行宽',
                          'Controls the maximum line measure in single-column writing and reading views'
                        )}
                      </div>
                    </div>
                    <div
                      role="group"
                      aria-label={tr('页面宽度', 'Canvas Width')}
                      className="flex items-center p-0.5 rounded-lg bg-subtle border border-hairline shrink-0"
                    >
                      {(
                        [
                          { id: 'narrow', label: tr('窄版', 'Narrow') },
                          { id: 'standard', label: tr('标准', 'Standard') },
                          { id: 'wide', label: tr('宽屏', 'Wide') },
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
                    title={tr('显示右下角字数统计', 'Show Word Count')}
                    description={tr(
                      '在文稿画布右下角显示实时字数；点击可展开行数、预计阅读时长与编码信息',
                      'Display live character/word count at the bottom-right corner; click for lines & reading time'
                    )}
                    checked={settings.showWordCount}
                    onChange={(next) =>
                      onUpdateSettings({ showWordCount: next })
                    }
                  />

                  <SettingToggleRow
                    title={tr('展开右侧大纲与反向链接面板', 'Show Outline & Backlinks')}
                    description={tr(
                      '自动展示文档章节目录与当前笔记的双链引用关系',
                      'Display document table of contents and wiki-link backlink references on the right'
                    )}
                    checked={Boolean(settings.outlineOpen)}
                    onChange={(next) => onUpdateSettings({ outlineOpen: next })}
                  />

                  <SettingToggleRow
                    title={tr('离线数学公式与 Mermaid 图表', 'Offline Math & Mermaid Diagrams')}
                    description={tr(
                      '在阅读与分栏模式下本地渲染 LaTeX 公式块与流程图',
                      'Render LaTeX math expressions and Mermaid diagrams locally in Preview and Split modes'
                    )}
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
                  <h3 className="text-xs font-semibold text-ink">
                    {tr('书写体验与保存', 'Writing & Saving')}
                  </h3>
                  <p className="text-[11px] text-ink-muted mt-0.5">
                    {tr(
                      '管理源码编辑辅助、段落聚焦以及文件落盘策略',
                      'Configure source editing aids, paragraph focus, and disk saving behavior'
                    )}
                  </p>
                </div>

                <div className="border-t border-hairline/70 pt-1">
                  {/* Save Mode */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3 border-b border-hairline/70">
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-xs font-medium text-ink">
                        {tr('本地保存方式', 'Save Mode')}
                      </div>
                      <div className="text-[11px] text-ink-muted">
                        {(settings.saveMode || 'blur') === 'auto'
                          ? tr(
                              '输入停顿约 1 秒后自动写入磁盘文件',
                              'Automatically write to disk ~1s after typing pauses'
                            )
                          : (settings.saveMode || 'blur') === 'manual'
                            ? tr(
                                '仅在按 Ctrl+S 时手动写入文件',
                                'Write to disk only when pressing Ctrl+S'
                              )
                            : tr(
                                '切换标签或离开编辑器焦点时自动保存',
                                'Save automatically when switching tabs or leaving editor focus'
                              )}
                      </div>
                    </div>
                    <div
                      role="group"
                      aria-label={tr('本地保存方式', 'Save Mode')}
                      className="flex items-center p-0.5 rounded-lg bg-subtle border border-hairline shrink-0 self-start sm:self-center"
                    >
                      {(
                        [
                          { id: 'auto', label: tr('自动保存', 'Auto') },
                          { id: 'blur', label: tr('失焦保存', 'On Blur') },
                          { id: 'manual', label: tr('手动保存', 'Manual') },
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
                    title={tr('源码显示行号与当前行高亮', 'Show Line Numbers in Source')}
                    description={tr(
                      '在 Markdown 源码视图左侧显示行号标尺（JSON 等结构化文件默认开启）',
                      'Display line number gutter in Markdown source mode (always enabled for structured files)'
                    )}
                    checked={Boolean(settings.showLineNumbers)}
                    onChange={(next) =>
                      onUpdateSettings({ showLineNumbers: next })
                    }
                  />

                  <SettingToggleRow
                    title={tr('打字机居中滚动', 'Typewriter Scroll')}
                    description={tr(
                      '单光标输入时自动保持当前编辑行处于屏幕视觉中心偏上位置',
                      'Keep the active line vertically centered while typing'
                    )}
                    checked={Boolean(settings.typewriterScroll)}
                    onChange={(next) =>
                      onUpdateSettings({ typewriterScroll: next })
                    }
                  />

                  <SettingToggleRow
                    title={tr('专注写作模式', 'Focus Mode')}
                    description={tr(
                      '柔和淡化非当前光标所在段落，减少长文写作时的视觉干扰',
                      'Gently dim surrounding paragraphs so you stay focused on the active paragraph'
                    )}
                    checked={Boolean(settings.focusMode)}
                    onChange={(next) => onUpdateSettings({ focusMode: next })}
                  />
                </div>

                {/* Format Document Preferences */}
                <div className="border-t border-hairline/70 pt-4 space-y-1">
                  <div>
                    <h4 className="text-xs font-semibold text-ink">
                      {tr(
                        '格式整理（右键菜单或 Shift+Alt+F）',
                        'Format Document (Right-click or Shift+Alt+F)'
                      )}
                    </h4>
                    <p className="text-[11px] text-ink-muted mt-0.5">
                      {tr(
                        '离线一键规范标题、列表、空行与排版细节，仅作用于 Markdown 文稿且支持 Ctrl+Z 撤销',
                        'Normalize headings, lists, blank lines, and typography offline for Markdown documents (undoable with Ctrl+Z)'
                      )}
                    </p>
                  </div>

                  <div className="pt-1">
                    <SettingToggleRow
                      title={tr('自动对齐 Markdown 表格列宽', 'Align Markdown Table Columns')}
                      description={tr(
                        '按中英文等宽视觉宽度对齐管道表格竖线，保留原有左/中/右对齐标记',
                        'Pad pipe tables to visual column widths while preserving left/center/right alignment markers'
                      )}
                      checked={settings.formatAlignTables !== false}
                      onChange={(next) =>
                        onUpdateSettings({ formatAlignTables: next })
                      }
                    />
                    <SettingToggleRow
                      title={tr(
                        '中英文与数字间自动加空格（盘古之白）',
                        'Auto-space Between CJK & Latin/Numbers'
                      )}
                      description={tr(
                        '自动在中文与英文、数字之间补充清晰间距，跳过代码块、行内代码与链接地址',
                        'Insert clean spacing between CJK and Latin characters/digits, skipping code blocks and URLs'
                      )}
                      checked={settings.formatPanguSpacing !== false}
                      onChange={(next) =>
                        onUpdateSettings({ formatPanguSpacing: next })
                      }
                    />
                  </div>
                </div>

                <div className="pt-2 border-t border-hairline/70 text-[11px] text-ink-muted leading-relaxed">
                  {tr(
                    '提示：在源码视图中按住 Alt 并点击任意文字位置可添加多个并行光标，按 Ctrl+D 可连续选中相同词组，按 Esc 退出多光标。',
                    'Tip: Hold Alt and click in Source view to place multiple cursors, press Ctrl+D to select next occurrence, or Esc to exit multi-cursor.'
                  )}
                </div>
              </div>
            )}

            {/* 3. 文件与图床 */}
            {activeCategory === 'storage' && (
              <div className="space-y-5">
                <div>
                  <h3 className="text-xs font-semibold text-ink">
                    {tr('目录与图片存储', 'Directories & Image Storage')}
                  </h3>
                  <p className="text-[11px] text-ink-muted mt-0.5">
                    {tr(
                      '配置新建文稿默认位置、粘贴图片落盘路径以及可选图床上传',
                      'Configure default folder for new files, pasted image directory, and optional image hosting'
                    )}
                  </p>
                </div>

                {isWebCompat && (
                  <div className="rounded-xl border border-hairline bg-subtle/50 px-3.5 py-2.5 text-xs text-ink-secondary leading-relaxed">
                    {tr(
                      '当前运行于 Web 兼容模式：草稿与粘贴图片自动暂存于本地安全缓存，按 Ctrl+S 可直接导出下载文件。',
                      'Running in Web Compatibility Mode: drafts and pasted images are cached locally; press Ctrl+S to download files.'
                    )}
                  </div>
                )}

                <div className="space-y-4 border-t border-hairline/70 pt-4">
                  {/* Default Doc Dir */}
                  <div className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-medium text-ink">
                        {tr('默认新文稿保存目录', 'Default Directory for New Files')}
                      </span>
                      <span className="text-[11px] text-ink-muted">
                        {settings.defaultDocDir
                          ? tr('新文稿自动落盘', 'Auto-created on disk')
                          : tr('首次 Ctrl+S 时选择路径', 'Prompt on first Ctrl+S')}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div
                        title={
                          settings.defaultDocDir ||
                          tr(
                            '未设置：新建文稿先存草稿，首次 Ctrl+S 时选择位置',
                            'Not set: new files start as drafts until saved with Ctrl+S'
                          )
                        }
                        className="flex-1 min-w-0 px-3 py-1.5 text-xs font-code rounded-lg bg-canvas border border-hairline text-ink-secondary truncate"
                      >
                        {settings.defaultDocDir ||
                          tr('未设置（新建先暂存草稿）', 'Not set (new files start as drafts)')}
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
                          <span>{tr('选择目录', 'Choose Folder')}</span>
                        </button>
                      )}

                      {settings.defaultDocDir && (
                        <button
                          type="button"
                          onClick={onResetDefaultDocDir}
                          title={tr('清除默认文稿目录', 'Clear default directory')}
                          aria-label={tr('清除默认文稿目录', 'Clear default directory')}
                          className="p-1.5 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-ink-secondary hover:text-ink transition-colors shrink-0 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Image Save Directory */}
                  <div className="space-y-2">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-medium text-ink">
                        {tr('本地图片保存目录', 'Local Image Save Directory')}
                      </span>
                      <span className="text-[11px] text-ink-muted">
                        {!settings.customImageDir.trim()
                          ? tr('默认同级 /images', 'Default sibling /images')
                          : isRelativeOrTemplateImageDir(settings.customImageDir)
                            ? tr('按文档路径模板解析', 'Per-document path template')
                            : tr('固定自定义目录', 'Fixed custom folder')}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {isNative ? (
                        <input
                          type="text"
                          value={settings.customImageDir}
                          onChange={(e) =>
                            onUpdateSettings({ customImageDir: e.target.value })
                          }
                          placeholder={tr(
                            '默认：文档同级 /images（支持 ./${filename} 等模板）',
                            'Default: sibling /images (supports ./${filename} templates)'
                          )}
                          aria-label={tr('本地图片保存目录或路径模板', 'Local image directory or path template')}
                          className="flex-1 min-w-0 px-3 py-1.5 text-xs font-code rounded-lg bg-canvas border border-hairline text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent"
                        />
                      ) : (
                        <div
                          title={
                            settings.customImageDir ||
                            tr(
                              '默认：浏览器本地安全存储',
                              'Default: local browser storage'
                            )
                          }
                          className="flex-1 min-w-0 px-3 py-1.5 text-xs font-code rounded-lg bg-canvas border border-hairline text-ink-secondary truncate"
                        >
                          {settings.customImageDir ||
                            tr('默认：浏览器本地安全存储', 'Default: local browser storage')}
                        </div>
                      )}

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
                          <span>{tr('更改目录', 'Change Folder')}</span>
                        </button>
                      )}

                      {settings.customImageDir && (
                        <button
                          type="button"
                          onClick={onResetCustomImageDir}
                          title={tr('恢复默认（文档同级 /images）', 'Reset to default (/images)')}
                          aria-label={tr('恢复默认图片目录', 'Reset image directory')}
                          className="p-1.5 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-ink-secondary hover:text-ink transition-colors shrink-0 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>

                    {isNative && (
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {(
                            [
                              {
                                value: '',
                                label: tr('同级 /images', 'Sibling /images'),
                              },
                              {
                                value: './${filename}',
                                label: tr('同名目录 ./${filename}', 'Same-name ./${filename}'),
                              },
                              {
                                value: './${filename}.assets',
                                label: tr('Typora 资产 ./${filename}.assets', 'Typora ./${filename}.assets'),
                              },
                            ] as const
                          ).map((preset) => {
                            const normalizedCurrent = settings.customImageDir.trim();
                            const isActive =
                              preset.value === ''
                                ? !normalizedCurrent
                                : normalizedCurrent.toLowerCase() ===
                                  preset.value.toLowerCase();
                            return (
                              <button
                                key={preset.value || 'default-images'}
                                type="button"
                                aria-pressed={isActive}
                                onClick={() =>
                                  onUpdateSettings({ customImageDir: preset.value })
                                }
                                className={`px-2 py-0.5 rounded-md text-[11px] font-code border transition-colors cursor-pointer ${
                                  isActive
                                    ? 'bg-accent/10 border-accent/40 text-accent font-medium'
                                    : 'bg-canvas border-hairline text-ink-secondary hover:text-ink hover:bg-subtle'
                                }`}
                              >
                                {preset.label}
                              </button>
                            );
                          })}
                        </div>
                        <p className="text-[11px] text-ink-muted font-code truncate">
                          {tr('示例：', 'Example: ')}
                          {previewImageDirExample(settings.customImageDir)}
                          {' · '}
                          {tr('支持变量 ${filename}、${dirname}', 'Vars: ${filename}, ${dirname}')}
                        </p>
                      </div>
                    )}
                  </div>

                  {isNative && (
                    <div className="space-y-1.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs font-medium text-ink">
                          {tr('Markdown 图片引用路径', 'Markdown Image Path Style')}
                        </span>
                        <span className="text-[11px] text-ink-muted">
                          {(settings.imagePathStyle || 'absolute') === 'relative'
                            ? tr(
                                `仅已保存文档生效（${previewImageDirExample(settings.customImageDir).split('→ ')[1] || './images/image.png'}）`,
                                `Applies to saved files (${previewImageDirExample(settings.customImageDir).split('→ ')[1] || './images/image.png'})`
                              )
                            : tr('默认写入完整本地路径，跨位置不丢图', 'Writes full local path so images never break')}
                        </span>
                      </div>
                      <div
                        role="group"
                        aria-label={tr('Markdown 图片引用路径', 'Markdown Image Path Style')}
                        className="inline-flex items-center p-0.5 rounded-lg bg-subtle border border-hairline"
                      >
                        {(
                          [
                            { id: 'absolute', label: tr('完整本地路径', 'Full Local Path') },
                            {
                              id: 'relative',
                              label: tr('相对路径（推荐协作/迁移）', 'Relative Path'),
                            },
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
                              className={`px-3 py-1 rounded-md text-xs transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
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
                    title={tr('粘贴图片自动上传图床', 'Upload Pasted Images to Host')}
                    description={tr(
                      '支持 PicGo 本地服务或自定义 HTTP 接口；上传失败时自动回退至本地保存',
                      'Supports PicGo local server or custom HTTP API; falls back to local save on error'
                    )}
                    checked={Boolean(settings.imageHostEnabled)}
                    onChange={(next) =>
                      onUpdateSettings({ imageHostEnabled: next })
                    }
                  />

                  {settings.imageHostEnabled && (
                    <div className="space-y-2.5 pt-1">
                      <div
                        role="group"
                        aria-label={tr('图床服务类型', 'Image Host Mode')}
                        className="inline-flex items-center p-0.5 rounded-lg bg-subtle border border-hairline"
                      >
                        {(
                          [
                            { id: 'picgo', label: tr('PicGo 本地服务', 'PicGo Local') },
                            { id: 'custom', label: tr('自定义上传接口', 'Custom Endpoint') },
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
                        aria-label={tr('图床上传接口地址', 'Image Host Upload URL')}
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
                            aria-label="Bearer Token"
                            value={settings.imageHostToken || ''}
                            onChange={(e) =>
                              onUpdateSettings({
                                imageHostToken: e.target.value,
                              })
                            }
                            placeholder={tr('Bearer Token（可选）', 'Bearer Token (optional)')}
                            spellCheck={false}
                            className="px-2.5 py-1.5 text-xs font-code rounded-lg bg-canvas border border-hairline text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
                          />
                          <input
                            type="text"
                            aria-label={tr('表单文件字段名', 'Form Field Name')}
                            value={settings.imageHostFieldName || ''}
                            onChange={(e) =>
                              onUpdateSettings({
                                imageHostFieldName: e.target.value,
                              })
                            }
                            placeholder={tr('字段名 (默认 file)', 'Field name (default: file)')}
                            spellCheck={false}
                            className="px-2.5 py-1.5 text-xs font-code rounded-lg bg-canvas border border-hairline text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
                          />
                          <input
                            type="text"
                            aria-label={tr('返回 URL JSON 路径', 'Response URL JSON Path')}
                            value={settings.imageHostResponsePath || ''}
                            onChange={(e) =>
                              onUpdateSettings({
                                imageHostResponsePath: e.target.value,
                              })
                            }
                            placeholder={tr('JSON 路径 (如 data.url)', 'JSON path (e.g. data.url)')}
                            spellCheck={false}
                            className="px-2.5 py-1.5 text-xs font-code rounded-lg bg-canvas border border-hairline text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* 全局搜索与全盘索引 */}
                <div className="border-t border-hairline/70 pt-4 space-y-3">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h3 className="text-xs font-semibold text-ink">
                        {tr('全局搜索与全盘索引', 'Global Search & Full-Disk Index')}
                      </h3>
                      <p className="text-[11px] text-ink-muted mt-0.5 leading-relaxed">
                        {tr(
                          '程序启动后在后台建立低内存路径索引，Ctrl+P 与全局搜索不局限于当前打开文件夹，并同时检索文件名与文件内容',
                          'Builds a low-memory path index in the background so Ctrl+P and Global Search match file names and content across your disk'
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="divide-y divide-hairline/70">
                    <SettingToggleRow
                      title={tr('启动时后台建立磁盘文件索引', 'Build Disk File Index on Startup')}
                      description={tr(
                        '采用目录驻留表压缩存储，数万文件仅占极少内存，关闭后全局搜索仅检索已打开文稿与当前工作区',
                        'Uses a compact directory interning table; when disabled, searches only open tabs and current workspace folders'
                      )}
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
                            {tr('索引扫描范围', 'Index Scope')}
                          </span>
                          <span className="text-[11px] text-ink-muted">
                            {getDiskScopeLabel(settings.diskSearchScope || 'all-drives')}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          {(
                            [
                              {
                                id: 'all-drives',
                                label: tr('全磁盘', 'All Drives'),
                                hint: tr('自动扫描固定盘符 / 主目录', 'Fixed drives & home dir'),
                              },
                              {
                                id: 'user-home',
                                label: tr('用户主目录', 'User Home'),
                                hint: tr('桌面 / 文档 / 项目目录', 'Desktop, Documents & Projects'),
                              },
                              {
                                id: 'custom',
                                label: tr('自定义目录', 'Custom Folders'),
                                hint: tr('仅索引指定文件夹', 'Index selected folders only'),
                              },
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
                              {tr(
                                `自定义索引目录（${(settings.diskSearchCustomDirs || []).length} 个）`,
                                `Custom Index Folders (${(settings.diskSearchCustomDirs || []).length})`
                              )}
                            </span>
                            {onAddDiskSearchCustomDir && (
                              <button
                                type="button"
                                onClick={onAddDiskSearchCustomDir}
                                disabled={!isNative}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-[11px] text-ink disabled:opacity-45 cursor-pointer transition-colors whitespace-nowrap shrink-0"
                              >
                                <Plus className="w-3 h-3" aria-hidden="true" />
                                <span>{tr('添加目录', 'Add Folder')}</span>
                              </button>
                            )}
                          </div>
                          {(settings.diskSearchCustomDirs || []).length === 0 ? (
                            <p className="text-[11px] text-ink-muted py-1.5">
                              {tr(
                                '尚未添加自定义目录，点击右上角「添加目录」指定检索路径。',
                                'No custom folders added yet. Click "Add Folder" above to choose directories.'
                              )}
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
                                      aria-label={tr(`移除目录 ${dir}`, `Remove folder ${dir}`)}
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
                        title={tr('索引全部文件类型', 'Index All File Types')}
                        description={tr(
                          '默认仅索引 Markdown、.todo、Word、表格、PDF、EPUB、代码与文本等常用文档（推荐，内存更低）；开启后将索引磁盘中所有文件类型',
                          'By default indexes common documents & code (lower memory); enable to index every file extension on disk'
                        )}
                        checked={Boolean(settings.diskSearchIncludeAllFiles)}
                        onChange={(checked) =>
                          onUpdateSettings({ diskSearchIncludeAllFiles: checked })
                        }
                      />

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-ink-muted">
                        <div className="min-w-0 tabular-nums truncate">
                          {!isNative ? (
                            <span>
                              {tr(
                                '当前为浏览器环境，全盘后台索引在桌面客户端自动生效；当前仍可检索已打开文稿与工作区文件名及内容',
                                'Web environment: full-disk background indexing runs in the desktop app; open tabs and workspace folders remain searchable'
                              )}
                            </span>
                          ) : diskIndexStatus?.state === 'scanning' ? (
                            <span>
                              {tr(
                                `正在后台建立索引 · 已收录 ${diskIndexStatus.indexedFiles.toLocaleString()} 个文件`,
                                `Indexing in background · ${diskIndexStatus.indexedFiles.toLocaleString()} files`
                              )}
                            </span>
                          ) : diskIndexStatus?.state === 'ready' ? (
                            <span>
                              {tr(
                                `已索引 ${diskIndexStatus.indexedFiles.toLocaleString()} 文件 · ${diskIndexStatus.indexedDirs.toLocaleString()} 目录 · 约 ${formatMemoryBytes(diskIndexStatus.approxMemoryBytes)} · 耗时 ${formatScanDuration(diskIndexStatus.durationMs)}`,
                                `Indexed ${diskIndexStatus.indexedFiles.toLocaleString()} files · ${diskIndexStatus.indexedDirs.toLocaleString()} dirs · ~${formatMemoryBytes(diskIndexStatus.approxMemoryBytes)} · ${formatScanDuration(diskIndexStatus.durationMs)}`
                              )}
                            </span>
                          ) : diskIndexStatus?.state === 'error' ? (
                            <span className="text-rose-500">
                              {tr(
                                `索引失败：${diskIndexStatus.error || '未知错误'}`,
                                `Index failed: ${diskIndexStatus.error || 'Unknown error'}`
                              )}
                            </span>
                          ) : (
                            <span>
                              {tr('索引待命，将于启动后自动扫描', 'Index standby; scans automatically on startup')}
                            </span>
                          )}
                        </div>
                        {isNative && onRebuildDiskIndex && (
                          <button
                            type="button"
                            disabled={diskIndexStatus?.state === 'scanning'}
                            onClick={onRebuildDiskIndex}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-[11px] text-ink disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                          >
                            <RefreshCw
                              className={`w-3 h-3 text-ink-muted ${
                                diskIndexStatus?.state === 'scanning' ? 'animate-spin' : ''
                              }`}
                              aria-hidden="true"
                            />
                            <span>
                              {diskIndexStatus?.state === 'scanning'
                                ? tr('扫描中...', 'Scanning...')
                                : tr('重建索引', 'Rebuild Index')}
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
                      {tr('知识库备份与多端同步', 'Backup & Cross-Device Sync')}
                    </h3>
                    <p className="text-[11px] text-ink-muted mt-0.5">
                      {tr(
                        '使用离线便携压缩包、本机 Git 或 WebDAV 协议跨设备同步文稿',
                        'Sync notes across devices via portable ZIP archive, local Git, or WebDAV'
                      )}
                    </p>
                  </div>

                  {onExportWorkspaceZip && (
                    <button
                      type="button"
                      onClick={() => {
                        onExportWorkspaceZip();
                        setSyncHint(
                          tr(
                            '已打包导出当前已打开笔记与本地图片 (.zip)',
                            'Exported open notes and local images (.zip)'
                          )
                        );
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-xs text-ink transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <FileArchive
                        className="w-3.5 h-3.5 text-ink-muted"
                        aria-hidden="true"
                      />
                      <span>{tr('导出便携包 (.zip)', 'Export Portable (.zip)')}</span>
                    </button>
                  )}
                </div>

                {/* GitHub Cloud Sync & Local Git Hub */}
                <div
                  data-testid="settings-github-sync-card"
                  className="border-t border-hairline/70 pt-4 space-y-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                        <GitBranch
                          className="w-3.5 h-3.5 text-accent shrink-0"
                          aria-hidden="true"
                        />
                        <span>
                          {tr('GitHub 云同步 & 本地 Git', 'GitHub Cloud Sync & Local Git')}
                        </span>
                      </div>
                      <p className="text-[11px] text-ink-muted mt-0.5">
                        {tr(
                          '拉取远程 GitHub 仓库内容、使用 Token 初始化并创建仓库，或直接调用本机 Git 指令同步',
                          'Pull a GitHub repository, create & initialize a new repo with a token, or run local Git commands'
                        )}
                      </p>
                    </div>
                  </div>

                  {/* Session-only GitHub Token Bar */}
                  <div className="rounded-xl border border-hairline bg-subtle/25 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="settings-github-token-input"
                        className="text-[11px] font-medium text-ink flex items-center gap-1.5"
                      >
                        <Lock className="w-3 h-3 text-ink-muted" />
                        <span>
                          {tr('GitHub Token（仅当前会话内存保存）', 'GitHub Token (Session Memory Only)')}
                        </span>
                      </label>
                      {ghVerifiedUser && (
                        <span
                          data-testid="settings-github-verified-user"
                          className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400 font-medium"
                        >
                          <CheckCircle2 className="w-3 h-3" />@{ghVerifiedUser}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        id="settings-github-token-input"
                        data-testid="settings-github-token-input"
                        type="password"
                        autoComplete="off"
                        value={githubToken}
                        onChange={(e) => {
                          onGithubTokenChange?.(e.target.value);
                          if (ghVerifiedUser) setGhVerifiedUser(null);
                        }}
                        placeholder="ghp_xxx / github_pat_xxx"
                        spellCheck={false}
                        className="flex-1 min-w-0 px-3 py-1.5 text-xs font-code rounded-lg bg-canvas border border-hairline text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
                      />
                      <button
                        type="button"
                        data-testid="settings-github-verify-btn"
                        disabled={ghTokenVerifying || !githubToken.trim()}
                        onClick={async () => {
                          const clean = githubToken.trim();
                          if (!clean) return;
                          setGhTokenVerifying(true);
                          setGhSyncNotice(null);
                          try {
                            const user = await verifyGitHubToken(clean);
                            setGhVerifiedUser(user.login);
                            setGhSyncNotice({
                              kind: 'success',
                              text: tr(
                                `GitHub Token 验证成功：@${user.login}（仅保存在当前会话内存，关闭后自动清除）`,
                                `Verified GitHub token for @${user.login} (kept in memory for this session only)`
                              ),
                            });
                          } catch (err) {
                            setGhVerifiedUser(null);
                            setGhSyncNotice({
                              kind: 'error',
                              text: redactSecretFromText(
                                err instanceof Error ? err.message : String(err),
                                clean
                              ),
                            });
                          } finally {
                            setGhTokenVerifying(false);
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-xs text-ink disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {ghTokenVerifying
                          ? tr('验证中...', 'Verifying...')
                          : tr('验证 Token', 'Verify Token')}
                      </button>
                    </div>
                  </div>

                  {/* Mode Switcher */}
                  <div
                    role="tablist"
                    aria-label={tr('GitHub 同步模式', 'GitHub sync mode')}
                    className="flex items-center gap-1.5 flex-wrap"
                  >
                    {(
                      [
                        { id: 'pull', label: tr('拉取远程仓库', 'Pull Remote Repo') },
                        { id: 'init', label: tr('初始化并创建仓库', 'Init & Create Repo') },
                        { id: 'local-git', label: tr('本地 Git 指令', 'Local Git CLI') },
                      ] as const
                    ).map((tab) => {
                      const active = githubSyncMode === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          data-testid={`sync-tab-${tab.id}`}
                          onClick={() => {
                            setGithubSyncMode(tab.id);
                            setGhSyncNotice(null);
                            if (tab.id === 'init') {
                              const firstFolder = workspaceFolders[0];
                              if (firstFolder && ghInitTargetId === '__open_docs__') {
                                setGhInitTargetId(firstFolder.id);
                                setGhInitRepoName(
                                  sanitizeGitHubRepoName(firstFolder.folderName, 'marklite-notes')
                                );
                              }
                            } else if (tab.id === 'local-git') {
                              const localFolder = workspaceFolders.find((f) => Boolean(f.rootPath));
                              if (localFolder && !ghLocalGitFolderId) {
                                setGhLocalGitFolderId(localFolder.id);
                              }
                            }
                          }}
                          className={`px-3 py-1.5 rounded-lg text-xs transition-colors cursor-pointer whitespace-nowrap ${
                            active
                              ? 'bg-accent text-accent-fg font-medium'
                              : 'bg-subtle/70 text-ink-secondary hover:text-ink hover:bg-subtle'
                          }`}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Mode 1: Pull Remote GitHub Repo */}
                  {githubSyncMode === 'pull' && (
                    <div className="rounded-xl border border-hairline bg-canvas/70 p-3.5 space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          type="text"
                          data-testid="sync-pull-repo-input"
                          aria-label={tr('GitHub 仓库地址', 'GitHub Repository')}
                          value={ghPullRepo}
                          onChange={(e) => setGhPullRepo(e.target.value)}
                          placeholder="owner/repo 或 https://github.com/owner/repo"
                          spellCheck={false}
                          className="sm:col-span-2 px-3 py-1.5 text-xs font-code rounded-lg bg-surface border border-hairline text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
                        />
                        <input
                          type="text"
                          data-testid="sync-pull-branch-input"
                          aria-label={tr('分支名', 'Branch Name')}
                          value={ghPullBranch}
                          onChange={(e) => setGhPullBranch(e.target.value)}
                          placeholder="main"
                          spellCheck={false}
                          className="px-3 py-1.5 text-xs font-code rounded-lg bg-surface border border-hairline text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
                        />
                      </div>

                      {isNative && (
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center gap-3 text-xs">
                            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-ink-secondary">
                              <input
                                type="radio"
                                name="gh-pull-mode"
                                checked={ghPullViaLocalGit}
                                onChange={() => setGhPullViaLocalGit(true)}
                                className="accent-current"
                              />
                              <span>{tr('使用本地 git clone 克隆到磁盘', 'Clone to disk via local git')}</span>
                            </label>
                            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-ink-secondary">
                              <input
                                type="radio"
                                name="gh-pull-mode"
                                checked={!ghPullViaLocalGit}
                                onChange={() => setGhPullViaLocalGit(false)}
                                className="accent-current"
                              />
                              <span>{tr('通过 GitHub API 直接拉取挂载', 'Pull directly via GitHub API')}</span>
                            </label>
                          </div>

                          {ghPullViaLocalGit && (
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                              <div className="sm:col-span-2 flex items-center gap-1.5">
                                <input
                                  type="text"
                                  value={ghCloneParentDir}
                                  onChange={(e) => setGhCloneParentDir(e.target.value)}
                                  placeholder={tr('本地保存父目录（留空点击右侧选择）', 'Local parent directory')}
                                  className="flex-1 min-w-0 px-3 py-1.5 text-xs font-code rounded-lg bg-surface border border-hairline text-ink focus:outline-none focus:border-accent"
                                />
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const picked = await pickNativeSyncParentDir(
                                      ghCloneParentDir || settings.defaultDocDir
                                    );
                                    if (picked) setGhCloneParentDir(picked);
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg border border-hairline bg-surface hover:bg-subtle text-xs text-ink whitespace-nowrap cursor-pointer"
                                >
                                  {tr('选择目录', 'Browse')}
                                </button>
                              </div>
                              <input
                                type="text"
                                value={ghCloneFolderName}
                                onChange={(e) => setGhCloneFolderName(e.target.value)}
                                placeholder={tr('子目录名（可选）', 'Folder name (optional)')}
                                className="px-3 py-1.5 text-xs font-code rounded-lg bg-surface border border-hairline text-ink focus:outline-none focus:border-accent"
                              />
                            </div>
                          )}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] text-ink-muted">
                          {tr(
                            '公开仓库无需 Token 即可拉取；私有仓库请在上方填写 Token 或配置本机 Git SSH。',
                            'Public repos pull without a token; private repos require a token or local SSH.'
                          )}
                        </span>
                        <button
                          type="button"
                          data-testid="sync-pull-submit-btn"
                          disabled={Boolean(ghSyncBusy) || !ghPullRepo.trim() || !onPullGitHubRepo}
                          onClick={async () => {
                            if (!onPullGitHubRepo) return;
                            setGhSyncBusy('pull');
                            setGhSyncNotice(null);
                            try {
                              let parentDir = ghCloneParentDir.trim();
                              if (isNative && ghPullViaLocalGit && !parentDir) {
                                const picked = await pickNativeSyncParentDir(settings.defaultDocDir);
                                if (!picked) {
                                  setGhSyncBusy(null);
                                  return;
                                }
                                parentDir = picked;
                                setGhCloneParentDir(picked);
                              }
                              const res = await onPullGitHubRepo({
                                repoInput: ghPullRepo.trim(),
                                branch: ghPullBranch.trim() || undefined,
                                token: githubToken.trim() || undefined,
                                mode: isNative && ghPullViaLocalGit ? 'git-clone' : 'api',
                                parentDir: parentDir || undefined,
                                folderName: ghCloneFolderName.trim() || undefined,
                              });
                              setGhSyncNotice({
                                kind: res.ok ? 'success' : 'error',
                                text: res.message,
                              });
                            } catch (err) {
                              setGhSyncNotice({
                                kind: 'error',
                                text: redactSecretFromText(
                                  err instanceof Error ? err.message : String(err),
                                  githubToken
                                ),
                              });
                            } finally {
                              setGhSyncBusy(null);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-accent text-accent-fg text-xs font-medium hover:opacity-90 disabled:opacity-40 transition-opacity whitespace-nowrap cursor-pointer"
                        >
                          <CloudDownload className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>
                            {ghSyncBusy === 'pull'
                              ? tr('正在拉取同步...', 'Pulling...')
                              : tr('拉取并挂载项目', 'Pull & Mount Project')}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Mode 2: Initialize Project & Create GitHub Repo */}
                  {githubSyncMode === 'init' && (
                    <div className="rounded-xl border border-hairline bg-canvas/70 p-3.5 space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] text-ink-muted mb-1">
                            {tr('选择要初始化的项目', 'Source Project')}
                          </label>
                          <select
                            data-testid="sync-init-project-select"
                            value={ghInitTargetId}
                            onChange={(e) => {
                              const nextId = e.target.value;
                              setGhInitTargetId(nextId);
                              const matched = workspaceFolders.find((f) => f.id === nextId);
                              if (matched) {
                                setGhInitRepoName(
                                  sanitizeGitHubRepoName(matched.folderName, 'marklite-notes')
                                );
                              }
                            }}
                            className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-surface border border-hairline text-ink focus:outline-none focus:border-accent"
                          >
                            {workspaceFolders.map((f) => (
                              <option key={f.id} value={f.id}>
                                {f.folderName}
                                {f.githubSync?.repo ? ` (${f.githubSync.repo})` : ''}
                              </option>
                            ))}
                            <option value="__open_docs__">
                              {tr('当前已打开的文档（新建同步项目）', 'Currently Open Documents')}
                            </option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] text-ink-muted mb-1">
                            {tr('新建 GitHub 仓库名', 'New GitHub Repository Name')}
                          </label>
                          <input
                            type="text"
                            data-testid="sync-init-repo-name"
                            value={ghInitRepoName}
                            onChange={(e) => setGhInitRepoName(e.target.value)}
                            placeholder="my-marklite-notes"
                            spellCheck={false}
                            className="w-full px-3 py-1.5 text-xs font-code rounded-lg bg-surface border border-hairline text-ink focus:outline-none focus:border-accent"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          type="text"
                          value={ghInitDesc}
                          onChange={(e) => setGhInitDesc(e.target.value)}
                          placeholder={tr('仓库简介（可选）', 'Repository description (optional)')}
                          className="sm:col-span-2 px-3 py-1.5 text-xs rounded-lg bg-surface border border-hairline text-ink focus:outline-none focus:border-accent"
                        />
                        <input
                          type="text"
                          value={ghInitBranch}
                          onChange={(e) => setGhInitBranch(e.target.value)}
                          placeholder="main"
                          spellCheck={false}
                          className="px-3 py-1.5 text-xs font-code rounded-lg bg-surface border border-hairline text-ink focus:outline-none focus:border-accent"
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-3 text-xs text-ink-secondary">
                          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={ghInitPrivate}
                              onChange={(e) => setGhInitPrivate(e.target.checked)}
                              className="accent-current"
                            />
                            {ghInitPrivate ? (
                              <Lock className="w-3 h-3 text-ink-muted" />
                            ) : (
                              <Globe className="w-3 h-3 text-ink-muted" />
                            )}
                            <span>{tr('私有仓库 (Private)', 'Private repo')}</span>
                          </label>
                          {isNative && (
                            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={ghInitUseLocalGit}
                                onChange={(e) => setGhInitUseLocalGit(e.target.checked)}
                                className="accent-current"
                              />
                              <span>{tr('使用本地 Git 初始化并推送', 'Init & push via local Git')}</span>
                            </label>
                          )}
                        </div>

                        <button
                          type="button"
                          data-testid="sync-init-submit-btn"
                          disabled={
                            Boolean(ghSyncBusy) ||
                            !ghInitRepoName.trim() ||
                            !onInitAndCreateGitHubRepo
                          }
                          onClick={async () => {
                            if (!onInitAndCreateGitHubRepo) return;
                            const cleanToken = githubToken.trim();
                            if (!cleanToken) {
                              setGhSyncNotice({
                                kind: 'error',
                                text: tr(
                                  '创建 GitHub 仓库请先在上方填写具备 repo 权限的 GitHub Token',
                                  'Please enter a GitHub Token with repo scope above to create a repository.'
                                ),
                              });
                              return;
                            }
                            setGhSyncBusy('init');
                            setGhSyncNotice(null);
                            try {
                              const res = await onInitAndCreateGitHubRepo({
                                folderId: ghInitTargetId,
                                repoName: ghInitRepoName.trim(),
                                description: ghInitDesc.trim() || undefined,
                                isPrivate: ghInitPrivate,
                                branch: ghInitBranch.trim() || 'main',
                                token: cleanToken,
                                useLocalGit: isNative && ghInitUseLocalGit,
                              });
                              setGhSyncNotice({
                                kind: res.ok ? 'success' : 'error',
                                text: res.message,
                              });
                            } catch (err) {
                              setGhSyncNotice({
                                kind: 'error',
                                text: redactSecretFromText(
                                  err instanceof Error ? err.message : String(err),
                                  cleanToken
                                ),
                              });
                            } finally {
                              setGhSyncBusy(null);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-accent text-accent-fg text-xs font-medium hover:opacity-90 disabled:opacity-40 transition-opacity whitespace-nowrap cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>
                            {ghSyncBusy === 'init'
                              ? tr('创建并推送中...', 'Creating & Pushing...')
                              : tr('创建 GitHub 仓库并推送', 'Create Repo & Push')}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Mode 3: Direct Local Git Commands */}
                  {githubSyncMode === 'local-git' && (() => {
                    const localFolders = workspaceFolders.filter((f) => Boolean(f.rootPath));
                    const activeLocalFolder =
                      localFolders.find((f) => f.id === ghLocalGitFolderId) ||
                      localFolders[0] ||
                      null;
                    return (
                      <div className="rounded-xl border border-hairline bg-canvas/70 p-3.5 space-y-3">
                        {!isNative ? (
                          <div className="flex items-start gap-2 text-xs text-ink-muted leading-relaxed">
                            <Terminal className="w-4 h-4 shrink-0 mt-0.5 text-ink-secondary" />
                            <span>
                              {tr(
                                '浏览器沙盒无法直接执行本机 git 命令。网页端请直接使用上方「拉取远程仓库」或「初始化并创建仓库」通过 GitHub API 完成同步；在桌面客户端中可直接调用本机 git init / clone / pull / push 指令。',
                                'Browser sandboxes cannot invoke local git CLI directly. Use Pull Remote Repo or Init & Create Repo via GitHub API in browser, or use the desktop app for native git commands.'
                              )}
                            </span>
                          </div>
                        ) : !activeLocalFolder ? (
                          <div className="text-xs text-ink-muted">
                            {tr(
                              '请先在左侧侧边栏打开一个本地文件夹项目，即可直接对其执行 git init / pull / commit & push。',
                              'Open a local workspace folder in the sidebar first to run local git commands.'
                            )}
                          </div>
                        ) : (
                          <>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0 flex-1">
                                <Terminal className="w-3.5 h-3.5 text-ink-muted shrink-0" />
                                <select
                                  value={activeLocalFolder.id}
                                  onChange={(e) => {
                                    const nextId = e.target.value;
                                    setGhLocalGitFolderId(nextId);
                                    const nextFolder = localFolders.find((f) => f.id === nextId);
                                    if (nextFolder?.rootPath) {
                                      void queryWorkspaceGitStatus(nextFolder.rootPath).then(
                                        setGitStatus
                                      );
                                    }
                                  }}
                                  className="px-2.5 py-1 text-xs rounded-lg bg-surface border border-hairline text-ink focus:outline-none focus:border-accent"
                                >
                                  {localFolders.map((f) => (
                                    <option key={f.id} value={f.id}>
                                      {f.folderName}
                                    </option>
                                  ))}
                                </select>
                                <span className="text-[11px] text-ink-muted truncate">
                                  {gitStatus
                                    ? gitStatus.summary
                                    : tr('正在检测本机 Git 状态...', 'Checking Git status...')}
                                </span>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <input
                                type="text"
                                value={ghLocalGitRemoteUrl}
                                onChange={(e) => setGhLocalGitRemoteUrl(e.target.value)}
                                placeholder={
                                  gitStatus?.remoteUrl ||
                                  tr('远程仓库地址（git init / 关联 origin 时填写）', 'Remote URL (for git init / origin)')
                                }
                                spellCheck={false}
                                className="px-3 py-1.5 text-xs font-code rounded-lg bg-surface border border-hairline text-ink focus:outline-none focus:border-accent"
                              />
                              <input
                                type="text"
                                value={ghLocalGitCommitMsg}
                                onChange={(e) => setGhLocalGitCommitMsg(e.target.value)}
                                placeholder={tr('提交说明（默认 quick sync）', 'Commit message (optional)')}
                                className="px-3 py-1.5 text-xs rounded-lg bg-surface border border-hairline text-ink focus:outline-none focus:border-accent"
                              />
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                disabled={Boolean(ghSyncBusy) || !onSyncProjectWithGitHub}
                                onClick={async () => {
                                  if (!onSyncProjectWithGitHub) return;
                                  setGhSyncBusy('local-pull');
                                  setGhSyncNotice(null);
                                  try {
                                    const res = await onSyncProjectWithGitHub({
                                      folderId: activeLocalFolder.id,
                                      action: 'pull',
                                      token: githubToken.trim() || undefined,
                                      useLocalGit: true,
                                    });
                                    setGhSyncNotice({
                                      kind: res.ok ? 'success' : 'error',
                                      text: res.message,
                                    });
                                    if (activeLocalFolder.rootPath) {
                                      setGitStatus(
                                        await queryWorkspaceGitStatus(activeLocalFolder.rootPath)
                                      );
                                    }
                                  } catch (err) {
                                    setGhSyncNotice({
                                      kind: 'error',
                                      text: redactSecretFromText(
                                        err instanceof Error ? err.message : String(err),
                                        githubToken
                                      ),
                                    });
                                  } finally {
                                    setGhSyncBusy(null);
                                  }
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-hairline bg-surface hover:bg-subtle text-xs text-ink disabled:opacity-40 cursor-pointer"
                              >
                                <CloudDownload className="w-3.5 h-3.5" />
                                <span>{tr('git pull 拉取', 'git pull')}</span>
                              </button>

                              <button
                                type="button"
                                disabled={Boolean(ghSyncBusy) || gitBusy}
                                onClick={async () => {
                                  setGitBusy(true);
                                  setGhSyncNotice(null);
                                  try {
                                    const res = onSyncProjectWithGitHub
                                      ? await onSyncProjectWithGitHub({
                                          folderId: activeLocalFolder.id,
                                          action: 'push',
                                          commitMessage: ghLocalGitCommitMsg.trim() || undefined,
                                          token: githubToken.trim() || undefined,
                                          useLocalGit: true,
                                        })
                                      : await runWorkspaceGitQuickSync({
                                          repoDir: activeLocalFolder.rootPath || primaryWorkspaceDir,
                                          commitMessage: ghLocalGitCommitMsg.trim() || undefined,
                                          token: githubToken.trim() || undefined,
                                        });
                                    setGhSyncNotice({
                                      kind: res.ok ? 'success' : 'error',
                                      text: res.message,
                                    });
                                    if (activeLocalFolder.rootPath) {
                                      setGitStatus(
                                        await queryWorkspaceGitStatus(activeLocalFolder.rootPath)
                                      );
                                    }
                                  } catch (err) {
                                    setGhSyncNotice({
                                      kind: 'error',
                                      text: redactSecretFromText(
                                        err instanceof Error ? err.message : String(err),
                                        githubToken
                                      ),
                                    });
                                  } finally {
                                    setGitBusy(false);
                                  }
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent text-accent-fg text-xs font-medium hover:opacity-90 disabled:opacity-40 cursor-pointer"
                              >
                                <CloudUpload className="w-3.5 h-3.5" />
                                <span>
                                  {gitBusy
                                    ? tr('同步中...', 'Syncing...')
                                    : tr('git 提交并推送', 'git commit & push')}
                                </span>
                              </button>

                              <button
                                type="button"
                                disabled={Boolean(ghSyncBusy) || !onSyncProjectWithGitHub}
                                onClick={async () => {
                                  if (!onSyncProjectWithGitHub) return;
                                  setGhSyncBusy('local-init');
                                  setGhSyncNotice(null);
                                  try {
                                    const res = await onSyncProjectWithGitHub({
                                      folderId: activeLocalFolder.id,
                                      action: 'init-local-git',
                                      repoInput: ghLocalGitRemoteUrl.trim() || undefined,
                                      commitMessage: ghLocalGitCommitMsg.trim() || undefined,
                                      token: githubToken.trim() || undefined,
                                      useLocalGit: true,
                                    });
                                    setGhSyncNotice({
                                      kind: res.ok ? 'success' : 'error',
                                      text: res.message,
                                    });
                                    if (activeLocalFolder.rootPath) {
                                      setGitStatus(
                                        await queryWorkspaceGitStatus(activeLocalFolder.rootPath)
                                      );
                                    }
                                  } catch (err) {
                                    setGhSyncNotice({
                                      kind: 'error',
                                      text: redactSecretFromText(
                                        err instanceof Error ? err.message : String(err),
                                        githubToken
                                      ),
                                    });
                                  } finally {
                                    setGhSyncBusy(null);
                                  }
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-hairline bg-surface hover:bg-subtle text-xs text-ink-secondary hover:text-ink disabled:opacity-40 cursor-pointer"
                              >
                                <Link2 className="w-3.5 h-3.5" />
                                <span>{tr('git init 初始化/关联远程', 'git init & link remote')}</span>
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })()}

                  {ghSyncNotice && (
                    <div
                      role={ghSyncNotice.kind === 'error' ? 'alert' : 'status'}
                      data-testid="settings-github-sync-notice"
                      className={`flex items-start gap-2 px-3 py-2 rounded-xl border text-xs leading-relaxed ${
                        ghSyncNotice.kind === 'success'
                          ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                          : 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {ghSyncNotice.kind === 'success' ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      )}
                      <span className="break-all">{ghSyncNotice.text}</span>
                    </div>
                  )}
                </div>

                <div className="border-t border-hairline/70 pt-4 space-y-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-medium text-ink">
                      {tr('WebDAV 云端同步', 'WebDAV Cloud Sync')}
                    </span>
                    <span className="text-[11px] text-ink-muted">
                      {tr('兼容坚果云 · Nextcloud · Alist', 'Compatible with Nextcloud · Alist · Nutstore')}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="text"
                      aria-label={tr('WebDAV 服务地址', 'WebDAV Endpoint URL')}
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
                      aria-label={tr('WebDAV 远程目录', 'WebDAV Remote Folder')}
                      value={settings.webdavRemoteDir ?? 'MarkLite'}
                      onChange={(e) =>
                        onUpdateSettings({ webdavRemoteDir: e.target.value })
                      }
                      placeholder={tr('远程目录 (MarkLite)', 'Remote dir (MarkLite)')}
                      spellCheck={false}
                      className="px-3 py-1.5 text-xs font-code rounded-lg bg-canvas border border-hairline text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      aria-label={tr('WebDAV 账号', 'WebDAV Username')}
                      value={settings.webdavUsername || ''}
                      onChange={(e) =>
                        onUpdateSettings({ webdavUsername: e.target.value })
                      }
                      placeholder={tr('账号 / 邮箱', 'Username / Email')}
                      spellCheck={false}
                      className="px-3 py-1.5 text-xs font-code rounded-lg bg-canvas border border-hairline text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
                    />
                    <input
                      type="password"
                      aria-label={tr('WebDAV 应用密码', 'WebDAV App Password')}
                      value={settings.webdavPassword || ''}
                      onChange={(e) =>
                        onUpdateSettings({ webdavPassword: e.target.value })
                      }
                      placeholder={tr('应用专用密码', 'App Password')}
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
                                : tr('WebDAV 推送失败', 'WebDAV push failed')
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
                            ? tr('推送中...', 'Pushing...')
                            : tr('推送备份至云端', 'Push Backup to Cloud')}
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
                                : tr('WebDAV 拉取失败', 'WebDAV pull failed')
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
                            ? tr('拉取中...', 'Pulling...')
                            : tr('从云端拉取恢复', 'Pull Backup from Cloud')}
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
                  {tr(
                    '提示：除 WebDAV 与 Git 同步外，桌面端也可直接将工作区文件夹建在 iCloud Drive、OneDrive 或坚果云同步盘目录中，保存时即自动跨设备实时增量同步。',
                    'Tip: On desktop, you can also place your workspace folder inside iCloud Drive, OneDrive, or Dropbox for automatic real-time file sync.'
                  )}
                </div>
              </div>
            )}

            {/* 5. 资源监控 */}
            {activeCategory === 'monitor' && (() => {
              const activeSnap =
                memSnapshot ??
                buildAppMemorySnapshot({
                  nativeStats: null,
                  jsHeapStats: readBrowserJsHeapStats(),
                  documents,
                  imageAssets,
                  binaryStats: getInMemoryBinaryCacheByteStats(),
                  diskIndexStatus,
                });
              const spark = buildMemorySparklineGeometry(memHistory, 360, 56);
              const hasPrivateWs =
                Boolean(activeSnap.native?.privateWorkingSetBytes) &&
                (activeSnap.native?.privateWorkingSetBytes ?? 0) > 0;
              const sourceLabel =
                activeSnap.source === 'native'
                  ? hasPrivateWs
                    ? tr(
                        '桌面独占物理内存（活动专用工作集 · 与任务管理器一致）',
                        'Desktop Private Physical RAM (Active Private Working Set)'
                      )
                    : tr(
                        '桌面进程总工作集（Rust 核心 + WebView 渲染器）',
                        'Desktop Total Working Set (Rust Core + WebView)'
                      )
                  : activeSnap.source === 'js-heap'
                    ? tr(
                        '渲染引擎 JS 堆内存（V8 Heap）',
                        'Renderer JS Heap (V8 Heap)'
                      )
                    : tr(
                        '应用内活跃文档与资源缓冲区',
                        'In-App Document & Asset Buffers'
                      );
              const healthText =
                activeSnap.healthStatus === 'elevated'
                  ? tr('偏高', 'Elevated')
                  : activeSnap.healthStatus === 'moderate'
                    ? tr('适中', 'Moderate')
                    : tr('正常', 'Nominal');
              const healthClass =
                activeSnap.healthStatus === 'elevated'
                  ? 'text-red-600 dark:text-red-400 font-medium'
                  : activeSnap.healthStatus === 'moderate'
                    ? 'text-amber-600 dark:text-amber-400 font-medium'
                    : 'text-emerald-600 dark:text-emerald-400 font-medium';

              const breakdownRows: Array<{
                key: string;
                label: string;
                detail: string;
                value: string;
              }> = [];

              if (activeSnap.native) {
                if (hasPrivateWs && activeSnap.native.privateWorkingSetBytes) {
                  breakdownRows.push({
                    key: 'private-ws',
                    label: tr('独占物理内存（活动专用工作集）', 'Active Private Working Set'),
                    detail: tr(
                      '剔除多子进程重复映射的 msedge.dll 等系统共享库后的真实物理占用',
                      'True private physical RAM excluding shared OS & WebView2 runtime DLLs'
                    ),
                    value: formatMonitorBytes(activeSnap.native.privateWorkingSetBytes),
                  });
                }
                const subprocCount = activeSnap.native.webviewProcessCount ?? 0;
                breakdownRows.push(
                  {
                    key: 'rust-core',
                    label: tr('Rust 原生核心进程', 'Rust Native Core Process'),
                    detail: tr('主窗口与文件系统调度工作集', 'Main process working set'),
                    value: formatMonitorBytes(activeSnap.native.mainProcessBytes),
                  },
                  {
                    key: 'webview-tree',
                    label: tr('WebView 渲染子进程树（含共享运行时库）', 'WebView Subprocesses (incl. Shared Runtime DLLs)'),
                    detail:
                      subprocCount > 0
                        ? tr(
                            `${subprocCount} 个渲染/GPU/网络子进程工作集累加（共享系统 DLL 会被各子进程重复计入）`,
                            `${subprocCount} renderer/GPU/network subprocesses (shared runtime DLLs mapped per process)`
                          )
                        : tr('页面排版、GPU 合成与脚本引擎', 'UI layout, compositing & script runtime'),
                    value: formatMonitorBytes(activeSnap.native.webviewProcessBytes),
                  },
                  {
                    key: 'total-ws',
                    label: tr('进程树总工作集（含共享库累加）', 'Total Working Set (incl. Shared DLLs)'),
                    detail: tr(
                      'Rust 核心 + 各 WebView 子进程总工作集直接相加',
                      'Raw sum of Rust core + WebView subprocess working sets'
                    ),
                    value: formatMonitorBytes(activeSnap.native.totalWorkingSetBytes),
                  }
                );
                if (activeSnap.native.systemTotalBytes > 0) {
                  breakdownRows.push({
                    key: 'sys-ram',
                    label: tr('系统可用 / 物理总内存', 'System Available / Total RAM'),
                    detail: tr('当前主机物理内存余量', 'Host physical memory headroom'),
                    value: `${formatMonitorBytes(activeSnap.native.systemAvailableBytes)} / ${formatMonitorBytes(activeSnap.native.systemTotalBytes)}`,
                  });
                }
              }

              if (activeSnap.jsHeap) {
                breakdownRows.push({
                  key: 'js-heap',
                  label: tr('JS 堆已用 / 已分配', 'JS Heap Used / Allocated'),
                  detail:
                    activeSnap.jsHeap.jsHeapSizeLimit > 0
                      ? tr(
                          `堆上限 ${formatMonitorBytes(activeSnap.jsHeap.jsHeapSizeLimit)}`,
                          `Heap limit ${formatMonitorBytes(activeSnap.jsHeap.jsHeapSizeLimit)}`
                        )
                      : tr('前端运行时对象占用', 'Frontend runtime object heap'),
                  value: `${formatMonitorBytes(activeSnap.jsHeap.usedJSHeapSize)} / ${formatMonitorBytes(activeSnap.jsHeap.totalJSHeapSize)}`,
                });
              }

              breakdownRows.push(
                {
                  key: 'open-docs',
                  label: tr('已打开文档文本缓冲', 'Open Document Text Buffers'),
                  detail:
                    activeSnap.breakdown.dirtyDocCount > 0
                      ? tr(
                          `${activeSnap.breakdown.openDocCount} 篇打开文档 · ${activeSnap.breakdown.dirtyDocCount} 篇未保存`,
                          `${activeSnap.breakdown.openDocCount} open · ${activeSnap.breakdown.dirtyDocCount} unsaved`
                        )
                      : tr(
                          `${activeSnap.breakdown.openDocCount} 篇打开文档（UTF-8 内存文本）`,
                          `${activeSnap.breakdown.openDocCount} open documents in UTF-8 memory`
                        ),
                  value: formatMonitorBytes(activeSnap.breakdown.docTextBytes),
                },
                {
                  key: 'img-cache',
                  label: tr('图片预览内存缓存', 'Image Preview Memory Cache'),
                  detail: tr(
                    `${activeSnap.breakdown.imageAssetCount} 项去重内联与本地图片资源`,
                    `${activeSnap.breakdown.imageAssetCount} deduplicated image preview assets`
                  ),
                  value: formatMonitorBytes(activeSnap.breakdown.imageAssetBytes),
                },
                {
                  key: 'binary-lru',
                  label: tr('二进制格式驻留缓存', 'Binary Format LRU Cache'),
                  detail: tr(
                    `${activeSnap.breakdown.binaryCacheEntries} 项驻留（PDF / EPUB / DOCX / 压缩包）`,
                    `${activeSnap.breakdown.binaryCacheEntries} cached entries (PDF / EPUB / DOCX / Archive)`
                  ),
                  value: formatMonitorBytes(activeSnap.breakdown.binaryCacheBytes),
                },
                {
                  key: 'disk-index',
                  label: tr('全盘全文检索索引', 'Full-Disk Search Index'),
                  detail: tr(
                    `${activeSnap.breakdown.diskIndexFiles} 个已索引文档摘要`,
                    `${activeSnap.breakdown.diskIndexFiles} indexed files in memory`
                  ),
                  value: formatMonitorBytes(activeSnap.breakdown.diskIndexBytes),
                }
              );

              return (
                <div className="space-y-3.5" data-testid="settings-memory-monitor">
                  {/* Headline Footprint & Live Sampling Controls */}
                  <div className="flex flex-wrap items-start justify-between gap-4 pb-3 border-b border-hairline/70">
                    <div className="min-w-0 space-y-1">
                      <div className="text-[11px] text-ink-muted">
                        {sourceLabel}
                      </div>
                      <div className="text-2xl font-semibold font-mono tabular-nums text-ink tracking-tight">
                        {formatMonitorBytes(activeSnap.headlineBytes)}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-ink-muted tabular-nums">
                        <span>
                          {tr('负载状态：', 'Load: ')}
                          <span className={healthClass}>{healthText}</span>
                        </span>
                        {activeSnap.utilizationPercent !== null &&
                          activeSnap.ceilingBytes > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>
                                {tr('占比 ', '')}
                                {activeSnap.utilizationPercent}%
                                {tr(
                                  `（上限 ${formatMonitorBytes(activeSnap.ceilingBytes)}）`,
                                  ` of ${formatMonitorBytes(activeSnap.ceilingBytes)}`
                                )}
                              </span>
                            </>
                          )}
                        <span aria-hidden="true">·</span>
                        <span>
                          {tr('采样于 ', 'Sampled ')}
                          {new Date(activeSnap.sampledAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        aria-pressed={monitorAutoRefresh}
                        onClick={() => setMonitorAutoRefresh((prev) => !prev)}
                        className={`px-2.5 py-1.5 rounded-lg border text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          monitorAutoRefresh
                            ? 'border-accent/50 bg-accent-soft/60 text-ink font-medium'
                            : 'border-hairline bg-canvas text-ink-secondary hover:text-ink hover:bg-subtle'
                        }`}
                      >
                        {monitorAutoRefresh
                          ? tr('自动采样 (2s)', 'Auto (2s)')
                          : tr('已暂停自动采样', 'Paused')}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          void sampleMemoryNow();
                        }}
                        disabled={monitorSampling}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-xs text-ink-secondary hover:text-ink disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${monitorSampling ? 'animate-spin' : ''}`}
                          aria-hidden="true"
                        />
                        <span>{tr('立即刷新', 'Refresh')}</span>
                      </button>

                      {onReleaseIdleCaches && (
                        <button
                          type="button"
                          onClick={() => {
                            void (async () => {
                              const prevBytes = activeSnap.headlineBytes;
                              const { releasedBinaryEntries } = onReleaseIdleCaches();
                              const trimmedNative = isNative
                                ? await trimAppWorkingSetNative()
                                : null;
                              await sampleMemoryNow();
                              const nextBytes = trimmedNative
                                ? (trimmedNative.privateWorkingSetBytes &&
                                  trimmedNative.privateWorkingSetBytes > 0
                                    ? trimmedNative.privateWorkingSetBytes
                                    : trimmedNative.totalWorkingSetBytes)
                                : prevBytes;
                              const savedBytes = Math.max(0, prevBytes - nextBytes);
                              if (savedBytes >= 512 * 1024) {
                                setMonitorActionHint(
                                  tr(
                                    `已回收后台隐藏窗口与闲置工作集页面，释放约 ${formatMonitorBytes(savedBytes)} 物理内存`,
                                    `Trimmed idle windows and working set pages, reclaiming ~${formatMonitorBytes(savedBytes)} RAM`
                                  )
                                );
                              } else if (releasedBinaryEntries > 0) {
                                setMonitorActionHint(
                                  tr(
                                    `已释放 ${releasedBinaryEntries} 项非活跃文档的二进制缓存与检索分词缓存`,
                                    `Released ${releasedBinaryEntries} inactive binary cache entries and search buffers`
                                  )
                                );
                              } else {
                                setMonitorActionHint(
                                  tr(
                                    isNative
                                      ? '已清理闲置图标/分词缓存并执行系统工作集整理'
                                      : '已清理检索分词缓存，当前无额外闲置二进制缓存',
                                    isNative
                                      ? 'Cleared idle icon/search caches and trimmed OS working set'
                                      : 'Cleared transient search cache; no idle binary buffers remained'
                                  )
                                );
                              }
                            })();
                          }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-xs text-ink-secondary hover:text-ink transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{tr('清理空闲缓存', 'Release Idle Cache')}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {monitorActionHint && (
                    <p className="text-xs text-accent leading-relaxed">
                      {monitorActionHint}
                    </p>
                  )}

                  {/* 30-Sample Memory Trend Sparkline (Single-Elevation Surface) */}
                  <div className="rounded-xl border border-hairline bg-canvas p-3.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-medium text-ink">
                        {tr('实时内存曲线（最近 30 次采样）', 'Live Memory Trend (Last 30 Samples)')}
                      </span>
                      <div className="flex items-center gap-2 text-ink-muted font-mono tabular-nums">
                        <span>
                          {tr('最低 ', 'Min ')}
                          {formatMonitorBytes(spark.minBytes || activeSnap.headlineBytes)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {tr('峰值 ', 'Peak ')}
                          {formatMonitorBytes(spark.maxBytes || activeSnap.headlineBytes)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="text-ink font-medium">
                          {tr('当前 ', 'Now ')}
                          {formatMonitorBytes(activeSnap.headlineBytes)}
                        </span>
                      </div>
                    </div>

                    <svg
                      viewBox="0 0 360 56"
                      preserveAspectRatio="none"
                      aria-label={tr('内存占用趋势折线图', 'Memory usage trend sparkline')}
                      className="w-full h-11 block overflow-visible"
                    >
                      <path
                        d={spark.areaPath}
                        fill="var(--accent)"
                        fillOpacity="0.11"
                      />
                      <polyline
                        fill="none"
                        stroke="var(--accent)"
                        strokeWidth="1.75"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        points={spark.linePoints}
                      />
                    </svg>
                  </div>

                  {/* Flat High-Density Memory Breakdown Table */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-ink">
                        {tr('内存分项明细', 'Memory Footprint Breakdown')}
                      </span>
                      <span className="text-[11px] text-ink-muted font-mono tabular-nums">
                        {tr('应用内可追踪缓冲合计 ', 'Tracked buffers ')}
                        {formatMonitorBytes(activeSnap.breakdown.trackedAppBufferBytes)}
                      </span>
                    </div>

                    <div className="rounded-xl border border-hairline bg-canvas divide-y divide-hairline/70">
                      {breakdownRows.map((row) => (
                        <div
                          key={row.key}
                          className="flex items-center justify-between gap-4 px-3.5 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-ink truncate">
                              {row.label}
                            </div>
                            <div className="text-[11px] text-ink-muted truncate">
                              {row.detail}
                            </div>
                          </div>
                          <div className="font-mono tabular-nums font-medium text-ink whitespace-nowrap shrink-0">
                            {row.value}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* 6. 系统与关于 */}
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
                        <span>
                          {OPEN_SOURCE_LICENSE} {tr('开源协议', 'License')}
                        </span>
                        <span aria-hidden="true">·</span>
                        <a
                          href={`https://github.com/${activeRepoSlug}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hover:text-ink underline underline-offset-2"
                        >
                          {tr('GitHub 仓库', 'GitHub Repo')}
                        </a>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowRepoEditor((prev) => !prev)}
                      title={tr('自定义更新仓库', 'Custom Update Repository')}
                      aria-label={tr('自定义更新仓库', 'Custom Update Repository')}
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
                      <span>
                        {checkingUpdate
                          ? tr('检查中...', 'Checking...')
                          : tr('检查更新', 'Check for Updates')}
                      </span>
                    </button>
                  </div>
                </div>

                {showRepoEditor && (
                  <div className="space-y-1">
                    <label
                      htmlFor="github-repo-input"
                      className="block text-[11px] text-ink-muted"
                    >
                      {tr('自定义 GitHub 发行源（owner/repo）', 'Custom GitHub Release Source (owner/repo)')}
                    </label>
                    <input
                      id="github-repo-input"
                      type="text"
                      aria-label={tr('GitHub 更新仓库', 'GitHub Update Repository')}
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

                {checkingUpdate && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="rounded-xl border border-hairline bg-canvas p-3 text-xs text-ink-secondary flex items-center gap-2"
                  >
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-accent shrink-0" aria-hidden="true" />
                    <span>
                      {tr('正在检查 GitHub 最新发行版本...', 'Checking latest GitHub release...')}
                    </span>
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
                      <div className="min-w-0">
                        <p
                          className={`font-medium ${
                            updateResult.status === 'update-available'
                              ? 'text-accent'
                              : updateResult.status === 'error'
                                ? 'text-red-500'
                                : 'text-ink-secondary'
                          }`}
                        >
                          {updateResult.message}
                        </p>
                        {updateResult.checkedAt > 0 && (
                          <p className="text-[10px] text-ink-muted tabular-nums mt-0.5">
                            {tr('检查时间：', 'Checked at: ')}
                            {new Date(updateResult.checkedAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                              second: '2-digit',
                            })}
                          </p>
                        )}
                      </div>
                      {updateResult.htmlUrl && (
                        <a
                          href={updateResult.htmlUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-0.5 text-[11px] text-ink-muted hover:text-ink underline underline-offset-2 whitespace-nowrap shrink-0"
                        >
                          <span>{tr('发行页', 'Release Page')}</span>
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
                              <span>{tr('版本更新日志', 'Release Notes')}</span>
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
                      title={tr('开机自动启动', 'Launch at System Startup')}
                      description={
                        autoLaunchHint ||
                        tr(
                          '开机后静默常驻系统托盘，随时按全局热键秒开超级面板（不弹窗打扰）',
                          'Start silently in system tray at login so your global Super Panel hotkey is always ready'
                        )
                      }
                      checked={autoLaunchEnabled}
                      onChange={(next) => {
                        if (autoLaunchBusy) return;
                        setAutoLaunchBusy(true);
                        setAutoLaunchHint(null);
                        void setAutoLaunchEnabledNative(next).then((res) => {
                          setAutoLaunchBusy(false);
                          if (res.ok) {
                            setAutoLaunchEnabled(res.enabled);
                            setAutoLaunchHint(
                              res.enabled
                                ? tr('已开启开机静默自启', 'Enabled launch at startup')
                                : tr('已关闭开机自启', 'Disabled launch at startup')
                            );
                          } else {
                            setAutoLaunchHint(
                              res.error || tr('设置开机启动失败', 'Failed to update startup setting')
                            );
                          }
                        });
                      }}
                    />
                  )}

                  {isNative && (
                    <SettingToggleRow
                      title={tr('关闭窗口时最小化到系统托盘', 'Minimize to System Tray on Close')}
                      description={tr(
                        '隐藏到后台保持常驻，下次打开主界面或双击图片实现秒开（可在托盘右键彻底退出）',
                        'Keep running in the background for instant launch (right-click tray icon to quit)'
                      )}
                      checked={settings.closeToTray !== false}
                      onChange={(next) =>
                        onUpdateSettings({ closeToTray: next })
                      }
                    />
                  )}

                  <div className="py-3 border-b border-hairline/70 space-y-2.5">
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-xs font-medium text-ink">
                          {tr('超级面板全局呼出热键', 'Super Panel Global Hotkey')}
                        </div>
                        <div className="text-[11px] text-ink-muted">
                          {isNative
                            ? tr(
                                '在桌面或任意软件中随时一键呼出悬浮超级面板（支持点击下方按键框自定义录制）',
                                'Summon the floating Super Panel from anywhere on your desktop (click to record a custom shortcut)'
                              )
                            : tr(
                                '自定义窗口内呼出超级面板的组合键（桌面客户端支持系统级全局呼出）',
                                'Customize the in-window Super Panel shortcut (system-wide global hotkey on desktop)'
                              )}
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={settings.quickLauncherHotkeyEnabled !== false}
                        aria-label={tr('启用超级面板全局热键', 'Enable Super Panel Global Hotkey')}
                        onClick={() => {
                          const nextEnabled = settings.quickLauncherHotkeyEnabled === false;
                          const curKey =
                            settings.quickLauncherHotkey || DEFAULT_QUICK_LAUNCHER_HOTKEY;
                          onUpdateSettings({
                            quickLauncherHotkeyEnabled: nextEnabled,
                            quickLauncherHotkey: curKey,
                          });
                          if (isNative) {
                            void setQuickLauncherHotkeyNative(nextEnabled ? curKey : '').then(
                              setHotkeyStatus
                            );
                          }
                        }}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                          settings.quickLauncherHotkeyEnabled !== false
                            ? 'bg-accent'
                            : 'bg-hairline'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-surface shadow-xs transition-transform ${
                            settings.quickLauncherHotkeyEnabled !== false
                              ? 'translate-x-4.5'
                              : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>

                    {settings.quickLauncherHotkeyEnabled !== false && (
                      <div className="space-y-2 pt-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <div
                            role="button"
                            tabIndex={0}
                            onClick={() => startHotkeyRecording('launcher')}
                            onKeyDown={(e) => {
                              if (
                                recordingHotkeyTarget !== 'launcher' &&
                                (e.key === 'Enter' || e.key === ' ')
                              ) {
                                e.preventDefault();
                                startHotkeyRecording('launcher');
                              }
                            }}
                            className={`h-8 px-3 rounded-lg border text-xs font-mono inline-flex items-center gap-2 transition-colors cursor-pointer select-none ${
                              recordingHotkeyTarget === 'launcher'
                                ? 'border-accent bg-accent/10 text-accent font-semibold ring-2 ring-accent/25'
                                : 'border-hairline bg-canvas text-ink hover:border-strong'
                            }`}
                          >
                            <span>
                              {recordingHotkeyTarget === 'launcher'
                                ? recordingModifiers
                                  ? `${recordingModifiers} + …`
                                  : tr('请直接按下新组合键（Esc 取消）…', 'Press new shortcut (Esc to cancel)…')
                                : settings.quickLauncherHotkey || DEFAULT_QUICK_LAUNCHER_HOTKEY}
                            </span>
                            {recordingHotkeyTarget === 'launcher' && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  cancelHotkeyRecording();
                                }}
                                className="text-[10px] font-sans font-normal underline text-ink-muted hover:text-ink cursor-pointer"
                              >
                                {tr('取消', 'Cancel')}
                              </button>
                            )}
                          </div>

                          {QUICK_LAUNCHER_HOTKEY_PRESETS.map((preset) => {
                            const active =
                              (settings.quickLauncherHotkey || DEFAULT_QUICK_LAUNCHER_HOTKEY)
                                .toLowerCase() === preset.toLowerCase();
                            const presetLabel =
                              preset === 'Alt+Space'
                                ? 'Alt + 空格'
                                : preset === 'Ctrl+Space'
                                  ? 'Ctrl + 空格'
                                  : preset;
                            return (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => {
                                  const clipKey =
                                    settings.clipboardHotkeyEnabled !== false
                                      ? settings.clipboardHotkey || DEFAULT_CLIPBOARD_HOTKEY
                                      : '';
                                  if (hotkeysConflict(preset, clipKey)) {
                                    setHotkeyConflictHint(
                                      tr(
                                        `「${preset}」与剪贴板热键冲突，请先更改剪贴板热键`,
                                        `"${preset}" conflicts with the Clipboard shortcut`
                                      )
                                    );
                                    return;
                                  }
                                  setHotkeyConflictHint(null);
                                  setRecordingHotkeyTarget(null);
                                  setRecordingModifiers('');
                                  onUpdateSettings({
                                    quickLauncherHotkey: preset,
                                    quickLauncherHotkeyEnabled: true,
                                  });
                                  if (isNative) {
                                    void setQuickLauncherHotkeyNative(preset, {
                                      persist: true,
                                    }).then(setHotkeyStatus);
                                  }
                                }}
                                className={`h-7 px-2 rounded-md border text-[11px] font-mono transition-colors cursor-pointer ${
                                  active
                                    ? 'border-accent bg-accent/10 text-accent font-medium'
                                    : 'border-hairline bg-surface text-ink-muted hover:text-ink hover:bg-subtle'
                                }`}
                              >
                                {presetLabel}
                              </button>
                            );
                          })}
                        </div>

                        {isNative && hotkeyStatus && (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div
                              className={`text-[11px] ${
                                hotkeyStatus.error
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : hotkeyStatus.registered
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-ink-muted'
                              }`}
                            >
                              {hotkeyStatus.error
                                ? hotkeyStatus.error
                                : hotkeyStatus.registered
                                  ? tr(
                                      `系统级全局热键「${hotkeyStatus.shortcut}」已生效（重启后自动恢复）`,
                                      `Global hotkey "${hotkeyStatus.shortcut}" is active (auto-restored on restart)`
                                    )
                                  : tr('全局热键已暂停', 'Global hotkey is paused')}
                            </div>
                            {!hotkeyStatus.registered &&
                              hotkeyStatus.supported &&
                              recordingHotkeyTarget !== 'launcher' && (
                                <button
                                  type="button"
                                  disabled={hotkeyBusy}
                                  onClick={async () => {
                                    setHotkeyBusy(true);
                                    try {
                                      const curKey =
                                        settings.quickLauncherHotkey ||
                                        DEFAULT_QUICK_LAUNCHER_HOTKEY;
                                      const nextStatus =
                                        await setQuickLauncherHotkeyNative(curKey, {
                                          persist: true,
                                        });
                                      setHotkeyStatus(nextStatus);
                                    } finally {
                                      setHotkeyBusy(false);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-hairline bg-canvas hover:bg-subtle text-[11px] text-ink-secondary hover:text-ink disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  <RefreshCw
                                    className={`w-3 h-3 ${hotkeyBusy ? 'animate-spin' : ''}`}
                                    aria-hidden="true"
                                  />
                                  <span>{tr('重新注册', 'Re-register')}</span>
                                </button>
                              )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Dedicated Clipboard History Global Hotkey & Auto-Paste */}
                  <div className="rounded-xl border border-hairline bg-surface p-3.5 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-0.5">
                        <div className="text-xs font-medium text-ink">
                          {tr('剪贴板历史独立热键', 'Clipboard History Dedicated Hotkey')}
                        </div>
                        <div className="text-[11px] text-ink-muted">
                          {isNative
                            ? tr(
                                '在任意应用中一键直达剪贴板历史面板，支持回车自动粘贴回原窗口',
                                'Summon Clipboard History directly from anywhere with one-key auto-paste back to the previous window'
                              )
                            : tr(
                                '一键直接打开剪贴板历史标签页（桌面客户端支持系统级全局呼出与自动粘贴）',
                                'Open Clipboard History directly via a dedicated shortcut (system-wide hotkey & auto-paste on desktop)'
                              )}
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={settings.clipboardHotkeyEnabled !== false}
                        aria-label={tr('启用剪贴板历史独立热键', 'Enable Clipboard History Hotkey')}
                        onClick={() => {
                          const nextEnabled = settings.clipboardHotkeyEnabled === false;
                          const curKey =
                            settings.clipboardHotkey || DEFAULT_CLIPBOARD_HOTKEY;
                          onUpdateSettings({
                            clipboardHotkeyEnabled: nextEnabled,
                            clipboardHotkey: curKey,
                          });
                          if (isNative) {
                            void setClipboardHotkeyNative(nextEnabled ? curKey : '').then(
                              setClipboardHotkeyStatus
                            );
                          }
                        }}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                          settings.clipboardHotkeyEnabled !== false
                            ? 'bg-accent'
                            : 'bg-hairline'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-surface shadow-xs transition-transform ${
                            settings.clipboardHotkeyEnabled !== false
                              ? 'translate-x-4.5'
                              : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>

                    {settings.clipboardHotkeyEnabled !== false && (
                      <div className="space-y-2 pt-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <div
                            role="button"
                            tabIndex={0}
                            aria-label={tr('录制剪贴板历史热键', 'Record clipboard history hotkey')}
                            onClick={() => startHotkeyRecording('clipboard')}
                            onKeyDown={(e) => {
                              if (
                                recordingHotkeyTarget !== 'clipboard' &&
                                (e.key === 'Enter' || e.key === ' ')
                              ) {
                                e.preventDefault();
                                startHotkeyRecording('clipboard');
                              }
                            }}
                            className={`h-8 px-3 rounded-lg border text-xs font-mono inline-flex items-center gap-2 transition-colors cursor-pointer select-none ${
                              recordingHotkeyTarget === 'clipboard'
                                ? 'border-accent bg-accent/10 text-accent font-semibold ring-2 ring-accent/25'
                                : 'border-hairline bg-canvas text-ink hover:border-strong'
                            }`}
                          >
                            <span>
                              {recordingHotkeyTarget === 'clipboard'
                                ? recordingModifiers
                                  ? `${recordingModifiers} + …`
                                  : tr('请直接按下新组合键（Esc 取消）…', 'Press new shortcut (Esc to cancel)…')
                                : settings.clipboardHotkey || DEFAULT_CLIPBOARD_HOTKEY}
                            </span>
                            {recordingHotkeyTarget === 'clipboard' && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  cancelHotkeyRecording();
                                }}
                                className="text-[10px] font-sans font-normal underline text-ink-muted hover:text-ink cursor-pointer"
                              >
                                {tr('取消', 'Cancel')}
                              </button>
                            )}
                          </div>

                          {CLIPBOARD_HOTKEY_PRESETS.map((preset) => {
                            const active =
                              (settings.clipboardHotkey || DEFAULT_CLIPBOARD_HOTKEY)
                                .toLowerCase() === preset.toLowerCase();
                            return (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => {
                                  const launcherKey =
                                    settings.quickLauncherHotkeyEnabled !== false
                                      ? settings.quickLauncherHotkey ||
                                        DEFAULT_QUICK_LAUNCHER_HOTKEY
                                      : '';
                                  if (hotkeysConflict(preset, launcherKey)) {
                                    setHotkeyConflictHint(
                                      tr(
                                        `「${preset}」与超级面板热键冲突，请换一个组合键`,
                                        `"${preset}" conflicts with the Super Panel shortcut`
                                      )
                                    );
                                    return;
                                  }
                                  setHotkeyConflictHint(null);
                                  setRecordingHotkeyTarget(null);
                                  setRecordingModifiers('');
                                  onUpdateSettings({
                                    clipboardHotkey: preset,
                                    clipboardHotkeyEnabled: true,
                                  });
                                  if (isNative) {
                                    void setClipboardHotkeyNative(preset, {
                                      persist: true,
                                    }).then(setClipboardHotkeyStatus);
                                  }
                                }}
                                className={`h-7 px-2 rounded-md border text-[11px] font-mono transition-colors cursor-pointer ${
                                  active
                                    ? 'border-accent bg-accent/10 text-accent font-medium'
                                    : 'border-hairline bg-surface text-ink-muted hover:text-ink hover:bg-subtle'
                                }`}
                              >
                                {preset}
                              </button>
                            );
                          })}
                        </div>

                        {hotkeyConflictHint && (
                          <div className="text-[11px] text-amber-600 dark:text-amber-400">
                            {hotkeyConflictHint}
                          </div>
                        )}

                        {isNative && clipboardHotkeyStatus && (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div
                              className={`text-[11px] ${
                                clipboardHotkeyStatus.error
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : clipboardHotkeyStatus.registered
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-ink-muted'
                              }`}
                            >
                              {clipboardHotkeyStatus.error
                                ? clipboardHotkeyStatus.error
                                : clipboardHotkeyStatus.registered
                                  ? tr(
                                      `剪贴板热键「${clipboardHotkeyStatus.shortcut}」已生效（重启后自动恢复）`,
                                      `Clipboard hotkey "${clipboardHotkeyStatus.shortcut}" is active (auto-restored on restart)`
                                    )
                                  : tr('剪贴板热键已暂停', 'Clipboard hotkey is paused')}
                            </div>
                            {!clipboardHotkeyStatus.registered &&
                              clipboardHotkeyStatus.supported &&
                              recordingHotkeyTarget !== 'clipboard' && (
                                <button
                                  type="button"
                                  disabled={clipboardHotkeyBusy}
                                  onClick={async () => {
                                    setClipboardHotkeyBusy(true);
                                    try {
                                      const curKey =
                                        settings.clipboardHotkey ||
                                        DEFAULT_CLIPBOARD_HOTKEY;
                                      const nextStatus =
                                        await setClipboardHotkeyNative(curKey, {
                                          persist: true,
                                        });
                                      setClipboardHotkeyStatus(nextStatus);
                                    } finally {
                                      setClipboardHotkeyBusy(false);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-hairline bg-canvas hover:bg-subtle text-[11px] text-ink-secondary hover:text-ink disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  <RefreshCw
                                    className={`w-3 h-3 ${clipboardHotkeyBusy ? 'animate-spin' : ''}`}
                                    aria-hidden="true"
                                  />
                                  <span>{tr('重新注册', 'Re-register')}</span>
                                </button>
                              )}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="pt-2 border-t border-hairline/70 flex items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <div className="text-xs font-medium text-ink">
                          {tr('回车自动粘贴回原窗口', 'Auto-Paste to Previous Window on Enter')}
                        </div>
                        <div className="text-[11px] text-ink-muted">
                          {tr(
                            '选中剪贴板条目按 Enter 后自动写入剪贴板并粘贴回上一个活动窗口（Shift+Enter 仅复制）',
                            'Pressing Enter copies and immediately pastes back into the previous window (Shift+Enter copies only)'
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={settings.clipboardAutoPaste !== false}
                        aria-label={tr('启用回车自动粘贴回原窗口', 'Enable auto-paste to previous window on Enter')}
                        onClick={() =>
                          onUpdateSettings({
                            clipboardAutoPaste: settings.clipboardAutoPaste === false,
                          })
                        }
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                          settings.clipboardAutoPaste !== false
                            ? 'bg-accent'
                            : 'bg-hairline'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-surface shadow-xs transition-transform ${
                            settings.clipboardAutoPaste !== false
                              ? 'translate-x-4.5'
                              : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  <SettingToggleRow
                    title={tr('启动时自动检查新版本', 'Check for Updates on Startup')}
                    description={tr(
                      '仅在启动时最多静默检查一次（24 小时冷却，不后台轮询），避免频繁请求触发 GitHub 限流',
                      'Checks silently once on startup (24-hour cooldown, no background polling)'
                    )}
                    checked={settings.autoCheckUpdates}
                    onChange={(next) =>
                      onUpdateSettings({ autoCheckUpdates: next })
                    }
                  />

                  {isNative && (
                    <div className="flex items-center justify-between gap-4 py-3 border-b border-hairline/70 last:border-b-0">
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-xs font-medium text-ink">
                          {tr('PDF 按需离线阅读扩展', 'On-Demand Offline PDF Extension')}
                        </div>
                        <div className="text-[11px] text-ink-muted tabular-nums">
                          {pdfExtStatus?.installed
                            ? tr(
                                `已离线安装 (v${pdfExtStatus.version} · ${(pdfExtStatus.totalBytes / (1024 * 1024)).toFixed(2)} MB)`,
                                `Installed offline (v${pdfExtStatus.version} · ${(pdfExtStatus.totalBytes / (1024 * 1024)).toFixed(2)} MB)`
                              )
                            : tr(
                                '默认未内置以保持 < 2MB 安装包体积，打开 .pdf 时自动按需下载',
                                'Not bundled to keep installer < 2MB; downloads automatically on first .pdf open'
                              )}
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
                                setPdfExtHint(
                                  tr('PDF 离线阅读扩展已安装完成', 'Offline PDF extension installed')
                                );
                              } catch (err) {
                                setPdfExtHint(
                                  err instanceof Error
                                    ? err.message
                                    : tr('安装 PDF 扩展失败', 'Failed to install PDF extension')
                                );
                              } finally {
                                setPdfExtBusy(false);
                              }
                            }}
                            className="px-3 py-1.5 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-xs text-ink disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {pdfExtBusy
                              ? tr('下载中...', 'Downloading...')
                              : tr('预安装扩展', 'Pre-install')}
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
                                  tr(
                                    '已清理本地 PDF 扩展缓存，需要时将重新按需获取',
                                    'Cleared PDF extension cache; will re-download on demand'
                                  )
                                );
                              } catch (err) {
                                setPdfExtHint(
                                  err instanceof Error
                                    ? err.message
                                    : tr('清理失败', 'Clear failed')
                                );
                              } finally {
                                setPdfExtBusy(false);
                              }
                            }}
                            className="px-3 py-1.5 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-xs text-ink-secondary hover:text-ink disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {tr('清理缓存', 'Clear Cache')}
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {isWindowsNative && (
                    <>
                      <SettingToggleRow
                        title={tr('文档系统右键菜单集成', 'Document Context Menu Integration')}
                        description={tr(
                          '为 .md / .docx / .pdf 文件注册右键「使用 MarkLite 打开」',
                          'Register "Open with MarkLite" right-click action for .md / .docx / .pdf files'
                        )}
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
                                ? tr('已启用文档右键「使用 MarkLite 打开」', 'Enabled document context menu')
                                : tr('已移除文档右键菜单', 'Removed document context menu')
                            );
                          } catch (err) {
                            setIntegrationHint(
                              err instanceof Error
                                ? err.message
                                : tr('操作失败', 'Operation failed')
                            );
                          } finally {
                            setContextMenuBusy(false);
                          }
                        }}
                      />

                      <SettingToggleRow
                        title={tr('图片查看器右键菜单集成', 'Image Viewer Context Menu Integration')}
                        description={tr(
                          '为 .png / .jpg / .webp / .gif 注册右键「使用 MarkLite 查看图片」',
                          'Register "View Image with MarkLite" right-click action for .png / .jpg / .webp / .gif'
                        )}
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
                                ? tr('已启用图片右键菜单并注册图片格式关联', 'Enabled image context menu')
                                : tr('已移除图片右键菜单', 'Removed image context menu')
                            );
                          } catch (err) {
                            setIntegrationHint(
                              err instanceof Error
                                ? err.message
                                : tr('操作失败', 'Operation failed')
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
                              {tr('Windows 资源管理器预览窗格', 'Windows Explorer Preview Pane')}
                            </div>
                            <div className="text-[11px] text-ink-muted leading-relaxed">
                              {tr(
                                '使用独立轻量的原生预览组件，在文件资源管理器右侧（Alt+P）直接预览文档、图片与配置文件，无需启动主程序。',
                                'Preview documents, images, and configs directly in Windows Explorer (Alt+P) via lightweight native COM handler.'
                              )}
                            </div>
                          </div>
                          <span
                            className={`text-[11px] text-right whitespace-nowrap shrink-0 ${
                              previewStatus?.dllInstalled &&
                              isAnyWindowsPreviewGroupEnabled(previewStatus)
                                ? 'text-accent font-medium'
                                : 'text-ink-muted'
                            }`}
                          >
                            {previewStatus === null
                              ? tr('检测中...', 'Checking...')
                              : !previewStatus.dllInstalled
                                ? tr('需安装版启用', 'Installer required')
                                : isAnyWindowsPreviewGroupEnabled(previewStatus)
                                  ? tr(
                                      `已启用 ${countEnabledWindowsPreviewGroups(previewStatus)}/${WINDOWS_PREVIEW_GROUPS.length} 项`,
                                      `${countEnabledWindowsPreviewGroups(previewStatus)}/${WINDOWS_PREVIEW_GROUPS.length} enabled`
                                    )
                                  : tr('组件已就绪', 'Ready')}
                          </span>
                        </div>

                        {previewStatus && !previewStatus.dllInstalled && (
                          <p className="text-[11px] text-ink-muted bg-subtle/50 border border-hairline/70 rounded-lg px-2.5 py-2 leading-relaxed">
                            {tr(
                              '当前目录未检测到独立预览组件（marklite_preview.dll）。绿色单文件版不包含资源管理器扩展，请使用 Windows 安装版（setup.exe）以启用预览窗格集成。',
                              'marklite_preview.dll not found. Portable builds do not include Explorer shell extensions; please use setup.exe to enable Preview Pane.'
                            )}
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
                                        ? tr(
                                            `已启用「${title}」，在资源管理器按 Alt+P 即可预览`,
                                            `Enabled "${title}" for Explorer Preview Pane (Alt+P)`
                                          )
                                        : tr(
                                            `已关闭「${title}」并还原原有预览设置`,
                                            `Disabled "${title}" and restored default preview`
                                          )
                                    );
                                  } catch (err) {
                                    setPreviewHint(
                                      err instanceof Error
                                        ? err.message
                                        : tr('切换资源管理器预览失败', 'Failed to toggle Explorer preview')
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
                            {tr(
                              '提示：在文件资源管理器中按 Alt+P 开启右侧预览窗格即可生效。',
                              'Tip: Press Alt+P in File Explorer to open the Preview Pane.'
                            )}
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
                                  tr(
                                    '已还原全部文件类型的 Windows 默认预览处理程序',
                                    'Restored Windows default preview handlers for all file types'
                                  )
                                );
                              } catch (err) {
                                setPreviewHint(
                                  err instanceof Error
                                    ? err.message
                                    : tr('还原默认预览失败', 'Failed to restore default preview')
                                );
                              } finally {
                                setPreviewBusy(false);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-xs text-ink-secondary hover:text-ink disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" aria-hidden="true" />
                            <span>
                              {tr('一键还原系统默认预览', 'Restore System Default Previews')}
                            </span>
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
                          <span>
                            {tr('打开系统默认应用设置', 'Open Windows Default Apps')}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={iconRefreshBusy}
                          onClick={async () => {
                            setIconRefreshBusy(true);
                            setIntegrationHint(null);
                            try {
                              const count = await refreshWindowsFileTypeIconsNative();
                              setIntegrationHint(
                                tr(
                                  `已按文件类型重新注册并刷新 ${count} 种扩展名的系统图标缓存`,
                                  `Re-registered distinct OS icons for ${count} file extensions`
                                )
                              );
                            } catch (err) {
                              setIntegrationHint(
                                err instanceof Error
                                  ? err.message
                                  : tr('刷新文件类型图标失败', 'Failed to refresh file type icons')
                              );
                            } finally {
                              setIconRefreshBusy(false);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-xs text-ink-secondary hover:text-ink disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <RefreshCw
                            className={`w-3 h-3 ${iconRefreshBusy ? 'animate-spin' : ''}`}
                            aria-hidden="true"
                          />
                          <span>
                            {tr('刷新文件类型图标', 'Refresh File Type Icons')}
                          </span>
                        </button>
                      </div>

                      {integrationHint && (
                        <p className="pt-2 text-xs text-accent">
                          {integrationHint}
                        </p>
                      )}
                    </>
                  )}

                  <div className="pt-3 mt-1 border-t border-hairline/70 space-y-2.5">
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-xs font-medium text-ink">
                        {tr('按文件类型分配专属系统图标', 'Dedicated OS Icons by File Type')}
                      </div>
                      <div className="text-[11px] text-ink-muted leading-relaxed">
                        {tr(
                          '将 MarkLite 设为默认打开方式后，系统会根据文件格式自动显示对应的专属文档图标，而不再统一显示应用主图标（.ico 文件保留自身图标）。',
                          'When MarkLite is set as the default app, each file format displays its own color-coded document icon instead of a single uniform app icon (.ico keeps its own icon).'
                        )}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-1.5">
                      {FILE_TYPE_ICON_SHOWCASE.map((item) => (
                        <div
                          key={item.id}
                          title={item.extSummary}
                          className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg border border-hairline/70 bg-canvas/60 min-w-0"
                        >
                          <FileTypeIcon
                            fileName={item.sampleName}
                            className="w-4 h-4 shrink-0"
                          />
                          <span className="text-[11px] text-ink-secondary truncate">
                            {isEn ? item.labelEn : item.labelZh}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

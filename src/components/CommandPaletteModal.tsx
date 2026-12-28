import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  CheckSquare,
  ClipboardPaste,
  Clock,
  Code2,
  Command,
  Copy,
  ExternalLink,
  FileCode,
  FileText,
  FolderOpen,
  Globe,
  History,
  Image as ImageIcon,
  Lock,
  Paintbrush,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  Trash2,
  X,
  ZoomIn,
} from './ThemedIcons';
import type { MarkdownDocument } from '../types/editor';
import {
  clearUnpinnedNativeClipboardItemsNative,
  deleteNativeClipboardItemNative,
  getAppIconsBatchNative,
  getCachedAppIcon,
  getSystemNetworkInfoNative,
  isTauriNativeClient,
  killProcessByPidNative,
  launchInstalledAppNative,
  listInstalledAppsNative,
  listNativeClipboardHistoryNative,
  pasteNativeClipboardItemNative,
  queryListeningPortsNative,
  readNativeClipboardImageDataUrlNative,
  recordNativeClipboardTextNative,
  searchDiskIndexContentNative,
  searchDiskIndexFilesNative,
  subscribeNativeClipboardChanged,
  togglePinNativeClipboardItemNative,
  writeNativeClipboardItemNative,
  type InstalledAppEntry,
  type ListeningPortEntry,
  type NativeClipboardEntry,
  type SystemNetworkInfo,
  type WorkspaceTreeEntry,
} from '../utils/localFileBridge';
import { scorePinyinMatch } from '../utils/pinyinMatch';
import {
  getAppFrecencyScore,
  getRecentUsedApps,
  loadAppUsageMap,
  recordAppLaunch,
  removeAppUsage,
  subscribeAppUsage,
  type AppUsageMap,
} from '../utils/appUsageStore';
import {
  extractMatchedSnippetWindow,
  formatMemoryBytes,
  normalizePathForDedup,
  scoreEverythingPathMatch,
  type DiskContentSearchHit,
  type DiskFileSearchHit,
  type DiskIndexStatus,
} from '../utils/diskSearch';
import {
  searchOpenDocumentClean,
  type UnifiedDocSearchHit,
} from '../utils/multiFormatUtils';
import {
  SUPER_BUILTIN_CATALOG,
  evaluateSuperQuery,
  type SuperBuiltinCatalogItem,
  type SuperCardCategory,
  type SuperResultRow,
  type SuperToolCard,
} from '../utils/superLauncherEngine';
import {
  clearUnpinnedClipboardItems,
  deleteClipboardItem,
  filterClipboardEntryList,
  loadClipboardHistory,
  recordClipboardText,
  subscribeClipboardHistory,
  togglePinClipboardItem,
  type ClipboardHistoryEntry,
} from '../utils/clipboardHistoryStore';
import type { WorkspaceFolderState } from './Sidebar';
import { FileTypeIcon } from './FileTypeIcon';
import { useI18n } from '../i18n';

export interface PaletteCommandItem {
  id: string;
  label: string;
  description?: string;
  shortcut?: string;
  keywords?: string[];
  run: () => void;
}

export type SuperPanelTab = 'apps' | 'files' | 'content' | 'toolkit' | 'clipboard' | 'commands';

export interface CommandPaletteModalProps {
  open: boolean;
  initialMode: 'apps' | 'files' | 'commands' | 'toolkit' | 'clipboard';
  documents: MarkdownDocument[];
  activeDocId: string;
  workspaceFolders: WorkspaceFolderState[];
  workspaceRootPaths?: string[];
  diskSearchEnabled?: boolean;
  diskIndexStatus?: DiskIndexStatus | null;
  commands: PaletteCommandItem[];
  standaloneWindow?: boolean;
  clipboardAutoPaste?: boolean;
  focusNonce?: number;
  resetNonce?: number;
  focusTrigger?: number;
  onClose: () => void;
  onSelectDoc: (docId: string) => void;
  onSelectDocAtMatch?: (hit: UnifiedDocSearchHit) => void;
  onOpenWorkspaceEntry: (entry: WorkspaceTreeEntry) => void;
  onOpenDiskFile?: (filePath: string, jumpToLine?: number) => void;
  onOpenDiskSearchSettings?: () => void;
  onNotify?: (message: string) => void;
  onInsertIntoActiveDoc?: (text: string) => void;
  onOpenVirtualDoc?: (title: string, content: string) => void;
  onQuickAppendTodo?: (taskText: string) => void;
}

type FlatPaletteItem =
  | {
      kind: 'super-row';
      key: string;
      card: SuperToolCard;
      row: SuperResultRow;
      isFirstInCard: boolean;
      fromAutoClipboard?: boolean;
    }
  | {
      kind: 'quick-todo';
      key: string;
      taskText: string;
    }
  | {
      kind: 'installed-app';
      key: string;
      app: InstalledAppEntry;
    }
  | {
      kind: 'catalog-tool';
      key: string;
      tool: SuperBuiltinCatalogItem;
    }
  | {
      kind: 'clipboard-item';
      key: string;
      entry: ClipboardHistoryEntry;
    }
  | {
      kind: 'port-entry';
      key: string;
      portInfo: ListeningPortEntry;
    }
  | {
      kind: 'ip-entry';
      key: string;
      label: string;
      value: string;
    }
  | {
      kind: 'command';
      key: string;
      item: PaletteCommandItem;
    }
  | {
      kind: 'open-doc';
      key: string;
      doc: MarkdownDocument;
    }
  | {
      kind: 'workspace-file';
      key: string;
      folderName: string;
      entry: WorkspaceTreeEntry;
    }
  | {
      kind: 'disk-file';
      key: string;
      hit: DiskFileSearchHit;
    }
  | {
      kind: 'open-content';
      key: string;
      doc: MarkdownDocument;
      hit: UnifiedDocSearchHit;
    }
  | {
      kind: 'disk-content';
      key: string;
      hit: DiskContentSearchHit;
    };

function flattenWorkspaceFiles(
  entries: WorkspaceTreeEntry[],
  folderName: string,
  out: Array<{ folderName: string; entry: WorkspaceTreeEntry }>
): void {
  for (const e of entries) {
    if (e.isDir) {
      if (e.children) flattenWorkspaceFiles(e.children, folderName, out);
    } else {
      out.push({ folderName, entry: e });
    }
  }
}

function fuzzyScore(text: string, query: string): number {
  return scorePinyinMatch(text, query);
}

const APP_BADGE_PALETTES = [
  'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  'bg-violet-500/15 text-violet-700 dark:text-violet-300',
  'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  'bg-rose-500/15 text-rose-700 dark:text-rose-300',
  'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300',
];

function getAppMonogram(name: string): { text: string; colorClass: string } {
  const clean = name.trim();
  let hash = 0;
  for (let i = 0; i < clean.length; i += 1) {
    hash = (hash * 31 + clean.charCodeAt(i)) | 0;
  }
  const colorClass = APP_BADGE_PALETTES[Math.abs(hash) % APP_BADGE_PALETTES.length];
  if (!clean) return { text: 'A', colorClass };
  const firstCode = clean.charCodeAt(0);
  if (firstCode >= 0x4e00 && firstCode <= 0x9fff) {
    return { text: clean.slice(0, 1), colorClass };
  }
  const words = clean.split(/[\s\-_]+/).filter(Boolean);
  if (words.length >= 2) {
    return { text: `${words[0][0]}${words[1][0]}`.toUpperCase(), colorClass };
  }
  return { text: clean.slice(0, 2).toUpperCase(), colorClass };
}

const APP_GRID_COLS = 6;

function renderCategoryIcon(category: SuperCardCategory) {
  switch (category) {
    case 'timestamp':
    case 'cron':
      return <Clock className="w-3.5 h-3.5 text-amber-500 shrink-0" aria-hidden="true" />;
    case 'json':
    case 'jwt':
    case 'case':
    case 'regex':
      return <FileCode className="w-3.5 h-3.5 text-violet-500 shrink-0" aria-hidden="true" />;
    case 'codec':
    case 'hash':
    case 'uuid':
      return <Lock className="w-3.5 h-3.5 text-sky-500 shrink-0" aria-hidden="true" />;
    case 'color':
      return <Paintbrush className="w-3.5 h-3.5 text-rose-500 shrink-0" aria-hidden="true" />;
    case 'todo':
      return <CheckSquare className="w-3.5 h-3.5 text-emerald-500 shrink-0" aria-hidden="true" />;
    case 'port':
      return <Terminal className="w-3.5 h-3.5 text-emerald-500 shrink-0" aria-hidden="true" />;
    case 'ip':
      return <Globe className="w-3.5 h-3.5 text-sky-500 shrink-0" aria-hidden="true" />;
    case 'clip':
      return <History className="w-3.5 h-3.5 text-amber-500 shrink-0" aria-hidden="true" />;
    case 'calc':
    default:
      return <Sparkles className="w-3.5 h-3.5 text-accent shrink-0" aria-hidden="true" />;
  }
}

function mapNativeClipboardEntries(rows: NativeClipboardEntry[]): ClipboardHistoryEntry[] {
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind === 'image' ? 'image' : 'text',
    text: row.text,
    preview: row.preview,
    imagePath: row.imagePath,
    thumbnailDataUrl: row.thumbnailDataUrl,
    imageDataUrl: row.thumbnailDataUrl,
    width: row.width,
    height: row.height,
    byteSize: row.byteSize,
    isNative: true,
    charCount: row.charCount,
    category: row.category,
    pinned: row.pinned,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));
}

async function copyTextToClipboardSafe(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      if (isTauriNativeClient()) {
        void recordNativeClipboardTextNative(text);
      } else {
        recordClipboardText(text);
      }
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    if (isTauriNativeClient()) {
      void recordNativeClipboardTextNative(text);
    } else {
      recordClipboardText(text);
    }
    return true;
  } catch {
    return false;
  }
}

const EMPTY_ROOT_PATHS: string[] = [];

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  open,
  initialMode,
  documents,
  activeDocId,
  workspaceFolders,
  workspaceRootPaths = EMPTY_ROOT_PATHS,
  diskSearchEnabled = true,
  diskIndexStatus = null,
  commands,
  standaloneWindow = false,
  clipboardAutoPaste = true,
  focusNonce = 0,
  resetNonce = 0,
  focusTrigger = 0,
  onClose,
  onSelectDoc,
  onSelectDocAtMatch,
  onOpenWorkspaceEntry,
  onOpenDiskFile,
  onOpenDiskSearchSettings,
  onNotify,
  onInsertIntoActiveDoc,
  onOpenVirtualDoc,
  onQuickAppendTodo,
}) => {
  const [rawInput, setRawInput] = useState('');
  const [panelTab, setPanelTab] = useState<SuperPanelTab>('apps');
  const [activeIdx, setActiveIdx] = useState(0);
  const [regenNonce, setRegenNonce] = useState(0);
  const [copiedRowId, setCopiedRowId] = useState<string | null>(null);
  const [inlineToast, setInlineToast] = useState<string | null>(null);

  const [diskFileHits, setDiskFileHits] = useState<DiskFileSearchHit[]>([]);
  const [diskContentHits, setDiskContentHits] = useState<DiskContentSearchHit[]>([]);
  const [diskFilesLoading, setDiskFilesLoading] = useState(false);
  const [diskContentLoading, setDiskContentLoading] = useState(false);

  const [installedApps, setInstalledApps] = useState<InstalledAppEntry[]>([]);
  const [appUsageMap, setAppUsageMap] = useState<AppUsageMap>(() => loadAppUsageMap());
  const [appIcons, setAppIcons] = useState<Record<string, string>>({});
  const [listeningPorts, setListeningPorts] = useState<ListeningPortEntry[]>([]);
  const [portsLoading, setPortsLoading] = useState(false);
  const [killingPid, setKillingPid] = useState<number | null>(null);
  const [networkInfo, setNetworkInfo] = useState<SystemNetworkInfo | null>(null);

  const [clipHistory, setClipHistory] = useState<ClipboardHistoryEntry[]>(() =>
    loadClipboardHistory()
  );
  const [clipKindFilter, setClipKindFilter] = useState<'all' | 'text' | 'image'>('all');
  const [previewImageEntry, setPreviewImageEntry] = useState<ClipboardHistoryEntry | null>(null);
  const [previewImageDataUrl, setPreviewImageDataUrl] = useState<string | null>(null);
  const [previewImageLoading, setPreviewImageLoading] = useState(false);
  const [detectedClipboardText, setDetectedClipboardText] = useState('');

  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const activeTileRef = useRef<HTMLButtonElement | null>(null);
  const nativeClipboardLoadedRef = useRef(false);
  const installedAppsLoadedRef = useRef(false);
  const isNative = isTauriNativeClient();
  const { tr, isEn } = useI18n();

  const notify = useCallback(
    (msg: string) => {
      if (onNotify && !standaloneWindow) {
        onNotify(msg);
      } else {
        setInlineToast(msg);
      }
    },
    [onNotify, standaloneWindow]
  );

  useEffect(() => {
    if (!inlineToast) return;
    const t = window.setTimeout(() => setInlineToast(null), 1800);
    return () => window.clearTimeout(t);
  }, [inlineToast]);

  const refreshNativeClipboardHistory = useCallback(async () => {
    if (!isNative) return;
    const rows = await listNativeClipboardHistoryNative();
    nativeClipboardLoadedRef.current = true;
    const mapped = mapNativeClipboardEntries(rows);
    setClipHistory(mapped);
    const latestTextItem = mapped.find((x) => x.kind === 'text');
    if (latestTextItem?.text) {
      setDetectedClipboardText(latestTextItem.text);
    }
  }, [isNative]);

  // Subscribe to clipboard history & app usage frecency stores
  useEffect(() => {
    if (isNative) {
      void refreshNativeClipboardHistory();
      const unsubNativeClip = subscribeNativeClipboardChanged(() => {
        void refreshNativeClipboardHistory();
      });
      setAppUsageMap(loadAppUsageMap());
      const unsubUsage = subscribeAppUsage(() => {
        setAppUsageMap(loadAppUsageMap());
      });
      return () => {
        unsubNativeClip();
        unsubUsage();
      };
    }
    setClipHistory(loadClipboardHistory());
    const unsubClip = subscribeClipboardHistory(() => {
      setClipHistory(loadClipboardHistory());
    });
    setAppUsageMap(loadAppUsageMap());
    const unsubUsage = subscribeAppUsage(() => {
      setAppUsageMap(loadAppUsageMap());
    });
    return () => {
      unsubClip();
      unsubUsage();
    };
  }, [isNative, refreshNativeClipboardHistory]);

  // Clear search input and transient results immediately whenever the panel closes or hides
  const lastResetNonceRef = useRef(resetNonce);
  useEffect(() => {
    const resetTriggered = resetNonce !== lastResetNonceRef.current;
    lastResetNonceRef.current = resetNonce;
    if (!open || resetTriggered) {
      setRawInput('');
      setActiveIdx(0);
      setDiskFileHits([]);
      setDiskContentHits([]);
      setPreviewImageEntry(null);
      setPreviewImageDataUrl(null);
      setPreviewImageLoading(false);
      setCopiedRowId(null);
    }
  }, [open, resetNonce]);

  // Initialize state when opened
  useEffect(() => {
    if (!open) return;
    if (initialMode === 'commands') {
      setPanelTab('commands');
      setRawInput('>');
    } else if (initialMode === 'toolkit') {
      setPanelTab('toolkit');
      setRawInput('');
    } else if (initialMode === 'clipboard') {
      setPanelTab('clipboard');
      setRawInput('');
    } else if (initialMode === 'files') {
      setPanelTab('files');
      setRawInput('');
    } else {
      setPanelTab('apps');
      setRawInput('');
    }
    setActiveIdx(0);
    setClipKindFilter('all');
    setPreviewImageEntry(null);
    setPreviewImageDataUrl(null);
    setPreviewImageLoading(false);
    setDiskFileHits([]);
    setDiskContentHits([]);
    setCopiedRowId(null);
    setAppUsageMap(loadAppUsageMap());

    if (isNative) {
      // Clipboard history stays live via `subscribeNativeClipboardChanged`;
      // avoid re-serializing all clipboard thumbnails over IPC on every warm hotkey summon.
      if (!nativeClipboardLoadedRef.current) {
        void refreshNativeClipboardHistory();
      }
      if (!installedAppsLoadedRef.current) {
        void listInstalledAppsNative().then((apps) => {
          installedAppsLoadedRef.current = true;
          setInstalledApps(apps);
        });
      }
    } else {
      // Seed auto-clipboard smart detection from tracked clipboard history (and non-intrusive browser read if granted)
      const latestHist = loadClipboardHistory();
      const latestTextItem = latestHist.find((x) => x.kind === 'text');
      setDetectedClipboardText(latestTextItem?.text || '');

      if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
        // Attempt quiet read if document has focus & permission is already granted
        void navigator.clipboard
          .readText()
          .then((txt) => {
            const clean = (txt || '').trim();
            if (clean && clean.length <= 16000) {
              setDetectedClipboardText(clean);
              recordClipboardText(clean);
            }
          })
          .catch(() => {
            // Silently ignore when clipboard read requires explicit click gesture
          });
      }
    }
  }, [focusNonce, initialMode, isNative, open, refreshNativeClipboardHistory]);

  // Focus the search input immediately on open/re-open without redundant timer churn
  useEffect(() => {
    if (!open) return;
    const focusSearchInput = () => {
      const el = inputRef.current;
      if (!el) return;
      if (document.activeElement !== el) {
        el.focus({ preventScroll: true });
      }
      const len = el.value.length;
      try {
        el.setSelectionRange(len, len);
      } catch {
        // Ignore selection range errors on detached inputs
      }
    };

    focusSearchInput();
    const rafId = requestAnimationFrame(focusSearchInput);

    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [focusNonce, focusTrigger, open]);

  // Re-focus the search input immediately whenever the Super Panel window gains OS focus
  // (crucial on first cold WebView2 activation when triggered via global hotkey)
  useEffect(() => {
    if (!open) return;
    const handleWindowFocus = () => {
      const el = inputRef.current;
      if (!el) return;
      const active = document.activeElement;
      if (
        !active ||
        active === document.body ||
        active === document.documentElement ||
        !dialogRef.current?.contains(active) ||
        active === dialogRef.current
      ) {
        el.focus({ preventScroll: true });
        const len = el.value.length;
        try {
          el.setSelectionRange(len, len);
        } catch {
          // Ignore
        }
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        handleWindowFocus();
      }
    };
    window.addEventListener('focus', handleWindowFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('focus', handleWindowFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [open]);

  const isCommandPrefix = rawInput.trimStart().startsWith('>');
  const effectiveTab: SuperPanelTab = isCommandPrefix ? 'commands' : panelTab;
  const query = (isCommandPrefix ? rawInput.trimStart().slice(1) : rawInput).trim();

  // Evaluate Super Launcher smart cards for active input
  const activeSuperCards = useMemo<SuperToolCard[]>(() => {
    void regenNonce; // allow manual regenerate for UUID / password
    if (effectiveTab === 'commands' || effectiveTab === 'clipboard' || !query) {
      return [];
    }
    return evaluateSuperQuery(query, { isEn });
  }, [effectiveTab, isEn, query, regenNonce]);

  // Auto-switch to clipboard view if user types `clip` and presses Enter, or evaluate clipboard preview when input is empty
  const autoClipboardCards = useMemo<SuperToolCard[]>(() => {
    if (effectiveTab !== 'files' || query.length > 0 || !detectedClipboardText.trim()) {
      return [];
    }
    return evaluateSuperQuery(detectedClipboardText, {
      isEn,
      isAutoClipboard: true,
    }).slice(0, 1);
  }, [detectedClipboardText, effectiveTab, isEn, query.length]);

  const activePortCard = activeSuperCards.find((c) => c.isNativePortPanel);
  const activeIpCard = activeSuperCards.find((c) => c.isNativeIpPanel);

  // Load listening ports when `port` or `port <N>` is active
  const refreshPorts = useCallback(
    async (portFilter?: number | null) => {
      if (!isNative) {
        setListeningPorts([]);
        return;
      }
      setPortsLoading(true);
      const rows = await queryListeningPortsNative(portFilter);
      setListeningPorts(rows);
      setPortsLoading(false);
    },
    [isNative]
  );

  useEffect(() => {
    if (!open || !activePortCard) return;
    void refreshPorts(activePortCard.portQuery);
  }, [activePortCard, open, refreshPorts]);

  // Load network IP info when `ip` is active
  useEffect(() => {
    if (!open || !activeIpCard || !isNative) return;
    void getSystemNetworkInfoNative().then(setNetworkInfo);
  }, [activeIpCard, isNative, open]);

  // Everything-style full-disk filename search (fast, 55ms debounce)
  useEffect(() => {
    if (
      !open ||
      effectiveTab !== 'files' ||
      !query ||
      !isNative ||
      !diskSearchEnabled ||
      Boolean(activePortCard) ||
      Boolean(activeIpCard)
    ) {
      setDiskFileHits((prev) => (prev.length === 0 ? prev : []));
      setDiskFilesLoading((prev) => (prev ? false : prev));
      return;
    }
    let cancelled = false;
    setDiskFilesLoading(true);
    const timer = window.setTimeout(() => {
      void searchDiskIndexFilesNative(query, 35).then((hits) => {
        if (cancelled) return;
        setDiskFileHits(hits);
        setDiskFilesLoading(false);
      });
    }, 55);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    activeIpCard,
    activePortCard,
    diskSearchEnabled,
    effectiveTab,
    isNative,
    open,
    query,
  ]);

  // Full-disk + workspace file content search (debounced 160ms)
  useEffect(() => {
    if (
      !open ||
      effectiveTab !== 'content' ||
      query.length < 1 ||
      !isNative ||
      (!diskSearchEnabled && workspaceRootPaths.length === 0) ||
      Boolean(activePortCard) ||
      Boolean(activeIpCard)
    ) {
      setDiskContentHits((prev) => (prev.length === 0 ? prev : []));
      setDiskContentLoading((prev) => (prev ? false : prev));
      return;
    }
    let cancelled = false;
    setDiskContentLoading(true);
    const timer = window.setTimeout(() => {
      void searchDiskIndexContentNative({
        query,
        caseSensitive: false,
        limit: 28,
        extraRoots: workspaceRootPaths,
      }).then((hits) => {
        if (cancelled) return;
        setDiskContentHits(hits);
        setDiskContentLoading(false);
      });
    }, 160);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    activeIpCard,
    activePortCard,
    diskSearchEnabled,
    effectiveTab,
    isNative,
    open,
    query,
    workspaceRootPaths,
  ]);

  // Fallback web network info rows when `ip` is typed in browser mode
  const webIpEntries = useMemo<Array<{ label: string; value: string }>>(() => {
    if (typeof window === 'undefined') return [];
    const entries: Array<{ label: string; value: string }> = [
      {
        label: tr('当前访问主机 (Host)', 'Current Host'),
        value: window.location.host || 'localhost',
      },
      {
        label: tr('当前源地址 (Origin)', 'Current Origin'),
        value: window.location.origin,
      },
      {
        label: tr('网络在线状态', 'Network Status'),
        value: navigator.onLine
          ? tr('在线 (Online)', 'Online')
          : tr('离线 (Offline)', 'Offline'),
      },
      {
        label: tr('系统平台与线程', 'Platform & Logical Cores'),
        value: `${navigator.platform || 'Web'} · ${navigator.hardwareConcurrency || 4} Cores`,
      },
      {
        label: tr('系统时区', 'Time Zone'),
        value: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      },
    ];
    return entries;
  }, [tr]);

  // Build unified flat navigable items list
  const items = useMemo<FlatPaletteItem[]>(() => {
    // 1. Commands tab (`>`)
    if (effectiveTab === 'commands') {
      return commands
        .map((cmd) => {
          const haystack = `${cmd.label} ${cmd.description || ''} ${(cmd.keywords || []).join(' ')}`;
          const score = query ? fuzzyScore(haystack, query) : 10;
          return { cmd, score };
        })
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 35)
        .map(({ cmd }) => ({
          kind: 'command' as const,
          key: `cmd:${cmd.id}`,
          item: cmd,
        }));
    }

    // 2. Clipboard History tab
    if (effectiveTab === 'clipboard') {
      return filterClipboardEntryList(clipHistory, query, clipKindFilter).map((entry) => ({
        kind: 'clipboard-item' as const,
        key: `clip:${entry.id}`,
        entry,
      }));
    }

    // 3. Toolkit tab (`百宝箱`)
    if (effectiveTab === 'toolkit') {
      const out: FlatPaletteItem[] = [];
      for (const card of activeSuperCards) {
        if (card.quickTodoText) {
          out.push({
            kind: 'quick-todo',
            key: `qtodo:${card.id}`,
            taskText: card.quickTodoText,
          });
          continue;
        }
        card.rows.forEach((row, rIdx) => {
          out.push({
            kind: 'super-row',
            key: `srow:${card.id}:${row.id}`,
            card,
            row,
            isFirstInCard: rIdx === 0,
          });
        });
      }
      if (activePortCard && isNative) {
        for (const p of listeningPorts) {
          out.push({
            kind: 'port-entry',
            key: `port:${p.port}:${p.pid}`,
            portInfo: p,
          });
        }
      }
      if (activeIpCard) {
        if (isNative && networkInfo) {
          networkInfo.addresses.forEach((addr, idx) => {
            out.push({
              kind: 'ip-entry',
              key: `ip:${addr}`,
              label:
                idx === 0
                  ? tr('主局域网 IPv4', 'Primary LAN IPv4')
                  : tr(`网卡地址 #${idx + 1}`, `Interface #${idx + 1}`),
              value: addr,
            });
          });
          out.push({
            kind: 'ip-entry',
            key: 'ip:host',
            label: tr('主机名与架构', 'Hostname & Arch'),
            value: `${networkInfo.hostname} (${networkInfo.os}/${networkInfo.arch})`,
          });
        } else {
          for (const row of webIpEntries) {
            out.push({
              kind: 'ip-entry',
              key: `webip:${row.label}`,
              label: row.label,
              value: row.value,
            });
          }
        }
      }

      const matchedCatalog = SUPER_BUILTIN_CATALOG.filter((tool) => {
        if (!query) return true;
        const hay = `${tool.titleZh} ${tool.titleEn} ${tool.descZh} ${tool.descEn} ${tool.prefix}`;
        return fuzzyScore(hay, query) > 0;
      });
      for (const tool of matchedCatalog) {
        out.push({
          kind: 'catalog-tool',
          key: `cat:${tool.id}`,
          tool,
        });
      }
      return out;
    }

    // 4. Unified `apps` / `files` / `content` tabs
    const unified: FlatPaletteItem[] = [];

    // 4a. Auto-clipboard smart match when input is empty in `files` tab
    for (const card of autoClipboardCards) {
      card.rows.slice(0, 2).forEach((row, rIdx) => {
        unified.push({
          kind: 'super-row',
          key: `autoclip:${card.id}:${row.id}`,
          card,
          row,
          isFirstInCard: rIdx === 0,
          fromAutoClipboard: true,
        });
      });
    }

    // 4b. Active query smart recognition cards (calc, timestamp, JSON, port, ip, todo, etc.)
    for (const card of activeSuperCards) {
      if (card.isClipboardPanel) {
        unified.push({
          kind: 'catalog-tool',
          key: 'goto-clip-panel',
          tool: SUPER_BUILTIN_CATALOG.find((t) => t.category === 'clip')!,
        });
        continue;
      }
      if (card.quickTodoText) {
        unified.push({
          kind: 'quick-todo',
          key: `qtodo:${card.id}`,
          taskText: card.quickTodoText,
        });
        continue;
      }
      card.rows.forEach((row, rIdx) => {
        unified.push({
          kind: 'super-row',
          key: `srow:${card.id}:${row.id}`,
          card,
          row,
          isFirstInCard: rIdx === 0,
        });
      });
    }

    // 4c. Port / IP entries if requested
    if (activePortCard) {
      if (isNative) {
        for (const p of listeningPorts) {
          unified.push({
            kind: 'port-entry',
            key: `port:${p.port}:${p.pid}`,
            portInfo: p,
          });
        }
      }
      return unified;
    }

    if (activeIpCard) {
      if (isNative && networkInfo) {
        networkInfo.addresses.forEach((addr, idx) => {
          unified.push({
            kind: 'ip-entry',
            key: `ip:${addr}`,
            label:
              idx === 0
                ? tr('主局域网 IPv4', 'Primary LAN IPv4')
                : tr(`网卡地址 #${idx + 1}`, `Interface #${idx + 1}`),
            value: addr,
          });
        });
        unified.push({
          kind: 'ip-entry',
          key: 'ip:host',
          label: tr('主机名与架构', 'Hostname & Arch'),
          value: `${networkInfo.hostname} (${networkInfo.os}/${networkInfo.arch})`,
        });
      } else {
        for (const row of webIpEntries) {
          unified.push({
            kind: 'ip-entry',
            key: `webip:${row.label}`,
            label: row.label,
            value: row.value,
          });
        }
      }
      return unified;
    }

    // 4d. Default `apps` tab: Empty query shows ONLY "最近使用" (max 2 rows = 12 apps);
    // typing searches all installed apps with Pinyin + frecency ranking
    if (effectiveTab === 'apps') {
      const now = Date.now();
      let matchedApps: InstalledAppEntry[];
      if (!query) {
        matchedApps = getRecentUsedApps(installedApps, appUsageMap, APP_GRID_COLS * 2, now);
      } else {
        matchedApps = installedApps
          .map((app) => {
            const matchScore = scorePinyinMatch(app.name, query);
            if (matchScore <= 0) return null;
            const frecency = getAppFrecencyScore(app.path, appUsageMap, now);
            const total = matchScore * 10 + Math.min(320, Math.round(frecency / 4));
            return { app, total, frecency };
          })
          .filter((x): x is { app: InstalledAppEntry; total: number; frecency: number } => x !== null)
          .sort((a, b) => b.total - a.total || b.frecency - a.frecency || a.app.name.localeCompare(b.app.name, 'zh-Hans-CN'))
          .slice(0, 48)
          .map((x) => x.app);
      }

      for (const app of matchedApps) {
        unified.push({
          kind: 'installed-app',
          key: `app:${app.path}`,
          app,
        });
      }
      return unified;
    }

    // 4e. Built-in tool triggers matching query keywords in `files` tab
    if (query && activeSuperCards.length === 0 && effectiveTab === 'files') {
      const matchedTools = SUPER_BUILTIN_CATALOG.filter((tool) => {
        const hay = `${tool.prefix} ${tool.titleZh} ${tool.titleEn}`;
        return fuzzyScore(hay, query) >= 50;
      }).slice(0, 3);
      for (const tool of matchedTools) {
        unified.push({
          kind: 'catalog-tool',
          key: `hint-tool:${tool.id}`,
          tool,
        });
      }
    }

    // 4f. Open docs + Workspace + Full-disk files & content
    const openPathSet = new Set<string>();
    const workspacePathSet = new Set<string>();
    for (const doc of documents) {
      if (doc.filePath) {
        openPathSet.add(normalizePathForDedup(doc.filePath));
      }
    }

    const filenameResults: Array<{ score: number; item: FlatPaletteItem }> = [];
    const contentResults: FlatPaletteItem[] = [];

    if (effectiveTab === 'files') {
      for (const doc of documents) {
        const title = doc.title || tr('无标题', 'Untitled');
        const fullPath = doc.filePath || title;
        const score = query
          ? Math.max(
              scoreEverythingPathMatch(title, fullPath, query),
              fuzzyScore(`${title} ${doc.filePath || ''}`, query)
            )
          : doc.id === activeDocId
            ? 8
            : 22;
        if (score > 0) {
          filenameResults.push({
            score: score + 18,
            item: { kind: 'open-doc', key: `doc:${doc.id}`, doc },
          });
        }
      }

      const wsFiles: Array<{ folderName: string; entry: WorkspaceTreeEntry }> = [];
      for (const folder of workspaceFolders) {
        flattenWorkspaceFiles(folder.entries, folder.folderName, wsFiles);
      }

      for (const { folderName, entry } of wsFiles) {
        const norm = normalizePathForDedup(entry.fullPath || entry.relativePath);
        if (openPathSet.has(norm)) continue;
        workspacePathSet.add(norm);
        const score = query
          ? Math.max(
              scoreEverythingPathMatch(
                entry.name,
                entry.fullPath || `${folderName}/${entry.relativePath}`,
                query
              ),
              fuzzyScore(`${entry.name} ${entry.relativePath} ${folderName}`, query)
            )
          : 10;
        if (score > 0) {
          filenameResults.push({
            score: score + 6,
            item: {
              kind: 'workspace-file',
              key: `ws:${entry.fullPath || `${folderName}/${entry.relativePath}`}`,
              folderName,
              entry,
            },
          });
        }
      }

      if (query) {
        for (const dh of diskFileHits) {
          const norm = normalizePathForDedup(dh.filePath);
          if (openPathSet.has(norm) || workspacePathSet.has(norm)) continue;
          filenameResults.push({
            score: dh.score,
            item: {
              kind: 'disk-file',
              key: `disk-file:${dh.filePath}`,
              hit: dh,
            },
          });
        }
      }

      filenameResults.sort((a, b) => b.score - a.score);
    }

    if (query && effectiveTab === 'content') {
      const maxOpenContent = 24;
      let openContentCount = 0;
      for (const doc of documents) {
        if (openContentCount >= maxOpenContent) break;
        const { hits } = searchOpenDocumentClean(
          doc,
          query,
          { caseSensitive: false, wholeWord: false, useRegex: false },
          4
        );
        for (const h of hits) {
          if (openContentCount >= maxOpenContent) break;
          contentResults.push({
            kind: 'open-content',
            key: `open-content:${doc.id}:${h.line}:${h.start}`,
            doc,
            hit: h,
          });
          openContentCount += 1;
        }
      }

      const maxDiskContent = 28;
      let diskContentCount = 0;
      for (const dh of diskContentHits) {
        if (diskContentCount >= maxDiskContent) break;
        const norm = normalizePathForDedup(dh.filePath);
        if (openPathSet.has(norm)) continue;
        contentResults.push({
          kind: 'disk-content',
          key: `disk-content:${dh.filePath}:${dh.line}:${dh.colStart}`,
          hit: dh,
        });
        diskContentCount += 1;
      }
    }

    const maxFilename = query ? 40 : 30;
    return [
      ...unified,
      ...filenameResults.slice(0, maxFilename).map((x) => x.item),
      ...contentResults,
    ];
  }, [
    activeDocId,
    activeIpCard,
    activePortCard,
    activeSuperCards,
    appUsageMap,
    autoClipboardCards,
    clipHistory,
    clipKindFilter,
    commands,
    diskContentHits,
    diskFileHits,
    documents,
    effectiveTab,
    installedApps,
    isNative,
    listeningPorts,
    networkInfo,
    query,
    tr,
    webIpEntries,
    workspaceFolders,
  ]);

  const visibleAppPaths = useMemo(() => {
    if (effectiveTab !== 'apps') return [];
    return items
      .filter((it): it is Extract<FlatPaletteItem, { kind: 'installed-app' }> => it.kind === 'installed-app')
      .map((it) => it.app.path);
  }, [effectiveTab, items]);

  // Lazily extract & cache real OS application icons in two fast progressive batches
  // (first 12 above-the-fold tiles appear immediately, remaining icons hydrate on next frame).
  useEffect(() => {
    if (!open || !isNative || visibleAppPaths.length === 0) return;
    let cancelled = false;
    const initialCached: Record<string, string> = {};
    const toFetch: string[] = [];
    for (const p of visibleAppPaths) {
      const hit = getCachedAppIcon(p);
      if (hit) {
        initialCached[p] = hit;
      } else {
        toFetch.push(p);
      }
    }
    if (Object.keys(initialCached).length > 0) {
      setAppIcons((prev) => {
        let changed = false;
        for (const k of Object.keys(initialCached)) {
          if (prev[k] !== initialCached[k]) {
            changed = true;
            break;
          }
        }
        return changed ? { ...prev, ...initialCached } : prev;
      });
    }
    if (toFetch.length === 0) return;

    const firstBatch = toFetch.slice(0, 12);
    const restBatch = toFetch.slice(12);
    void getAppIconsBatchNative(firstBatch).then((fetched) => {
      if (cancelled) return;
      if (Object.keys(fetched).length > 0) {
        setAppIcons((prev) => ({ ...prev, ...fetched }));
      }
      if (restBatch.length > 0) {
        requestAnimationFrame(() => {
          if (cancelled) return;
          void getAppIconsBatchNative(restBatch).then((more) => {
            if (cancelled || Object.keys(more).length === 0) return;
            setAppIcons((prev) => ({ ...prev, ...more }));
          });
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isNative, open, visibleAppPaths]);

  useEffect(() => {
    setActiveIdx(0);
  }, [rawInput, panelTab]);

  useEffect(() => {
    if (effectiveTab === 'apps' && activeTileRef.current) {
      activeTileRef.current.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIdx, effectiveTab]);

  if (!open) return null;

  const safeIdx = items.length > 0 ? Math.min(activeIdx, items.length - 1) : 0;

  const handleCopyAction = async (text: string, rowKey?: string) => {
    const ok = await copyTextToClipboardSafe(text);
    if (ok) {
      if (rowKey) {
        setCopiedRowId(rowKey);
        window.setTimeout(() => {
          setCopiedRowId((cur) => (cur === rowKey ? null : cur));
        }, 1200);
      }
      notify(
        tr(
          `已复制：${text.replace(/\s+/g, ' ').slice(0, 36)}`,
          `Copied: ${text.replace(/\s+/g, ' ').slice(0, 36)}`
        )
      );
    }
  };

  const handlePasteFromSystemClipboard = async () => {
    try {
      if (navigator.clipboard?.readText) {
        const txt = await navigator.clipboard.readText();
        if (txt && txt.trim()) {
          recordClipboardText(txt);
          setDetectedClipboardText(txt);
          setPanelTab('toolkit');
          setRawInput(txt.trim());
          inputRef.current?.focus();
          return;
        }
      }
    } catch {
      // Fallback: focus input and prompt Ctrl+V
    }
    if (detectedClipboardText.trim()) {
      setPanelTab('toolkit');
      setRawInput(detectedClipboardText.trim());
      inputRef.current?.focus();
    } else {
      inputRef.current?.focus();
      notify(tr('请直接按 Ctrl+V 粘贴内容进行智能识别', 'Press Ctrl+V to paste and inspect'));
    }
  };

  const handleKillPortProcess = async (portInfo: ListeningPortEntry) => {
    setKillingPid(portInfo.pid);
    const res = await killProcessByPidNative(portInfo.pid);
    setKillingPid(null);
    if (res.ok) {
      notify(
        tr(
          `已释放端口 :${portInfo.port} (已结束 ${portInfo.processName} / PID ${portInfo.pid})`,
          `Freed port :${portInfo.port} (terminated ${portInfo.processName} / PID ${portInfo.pid})`
        )
      );
      void refreshPorts(activePortCard?.portQuery);
    } else {
      notify(res.error || tr('结束进程失败', 'Failed to terminate process'));
    }
  };

  const activateItem = (item: FlatPaletteItem, shiftKey = false) => {
    if (item.kind === 'super-row') {
      if (!item.row.copyText) return;
      if (shiftKey && onInsertIntoActiveDoc) {
        onInsertIntoActiveDoc(item.row.insertText ?? item.row.copyText);
        onClose();
        return;
      }
      void handleCopyAction(item.row.copyText, item.key);
      return;
    }

    if (item.kind === 'quick-todo') {
      if (onQuickAppendTodo) {
        onQuickAppendTodo(item.taskText);
        onClose();
      } else {
        void handleCopyAction(item.taskText, item.key);
      }
      return;
    }

    if (item.kind === 'installed-app') {
      const nextUsage = recordAppLaunch(item.app.path);
      setAppUsageMap(nextUsage);
      onClose();
      void launchInstalledAppNative(item.app.path).then((ok) => {
        if (ok) {
          notify(tr(`正在启动 ${item.app.name}`, `Launching ${item.app.name}`));
        }
      });
      return;
    }

    if (item.kind === 'catalog-tool') {
      if (item.tool.category === 'clip') {
        setPanelTab('clipboard');
        setRawInput('');
        inputRef.current?.focus();
        return;
      }
      setPanelTab('toolkit');
      setRawInput(item.tool.sampleQuery);
      requestAnimationFrame(() => {
        const el = inputRef.current;
        if (!el) return;
        el.focus();
        const pLen = item.tool.prefix.length;
        if (item.tool.sampleQuery.startsWith(item.tool.prefix) && pLen < item.tool.sampleQuery.length) {
          el.setSelectionRange(pLen, item.tool.sampleQuery.length);
        } else {
          el.select();
        }
      });
      return;
    }

    if (item.kind === 'clipboard-item') {
      const clip = item.entry;
      const shouldAutoPasteIntoDoc =
        !standaloneWindow &&
        Boolean(onInsertIntoActiveDoc) &&
        (clipboardAutoPaste ? !shiftKey : shiftKey);
      const shouldAutoPasteNative =
        standaloneWindow && clip.isNative && clipboardAutoPaste && !shiftKey;

      if (shouldAutoPasteIntoDoc && onInsertIntoActiveDoc) {
        if (clip.kind === 'text') {
          if (clip.isNative) {
            void writeNativeClipboardItemNative(clip.id);
          } else {
            void copyTextToClipboardSafe(clip.text);
          }
          onInsertIntoActiveDoc(clip.text);
          notify(
            tr(
              `已粘贴：${clip.text.replace(/\s+/g, ' ').slice(0, 36)}`,
              `Pasted: ${clip.text.replace(/\s+/g, ' ').slice(0, 36)}`
            )
          );
          onClose();
          return;
        }
        if (clip.kind === 'image') {
          void (async () => {
            const fullUrl = clip.isNative
              ? (await readNativeClipboardImageDataUrlNative(clip.id)) ||
                clip.thumbnailDataUrl ||
                clip.imageDataUrl
              : clip.imageDataUrl || clip.thumbnailDataUrl;
            if (fullUrl) {
              onInsertIntoActiveDoc(`![${clip.preview}](${fullUrl})`);
              onClose();
            } else {
              notify(tr('读取剪贴板原图失败', 'Failed to read clipboard image'));
            }
          })();
          return;
        }
      }

      if (shouldAutoPasteNative) {
        void pasteNativeClipboardItemNative(clip.id, true).then((res) => {
          if (!res.ok) {
            if (clip.kind === 'text') {
              void handleCopyAction(clip.text, item.key);
            } else {
              notify(res.error || tr('自动粘贴剪贴板失败', 'Failed to auto-paste clipboard item'));
            }
          }
        });
        return;
      }

      if (clip.isNative) {
        void writeNativeClipboardItemNative(clip.id).then((res) => {
          if (res.ok) {
            setCopiedRowId(item.key);
            window.setTimeout(() => {
              setCopiedRowId((cur) => (cur === item.key ? null : cur));
            }, 1200);
            notify(
              clip.kind === 'image'
                ? tr(
                    '已复制图片到系统剪贴板，可直接 Ctrl+V 粘贴',
                    'Image copied to system clipboard — press Ctrl+V to paste'
                  )
                : tr(
                    `已复制：${clip.text.replace(/\s+/g, ' ').slice(0, 36)}`,
                    `Copied: ${clip.text.replace(/\s+/g, ' ').slice(0, 36)}`
                  )
            );
            if (standaloneWindow) {
              window.setTimeout(() => onClose(), 80);
            }
          } else if (clip.kind === 'text') {
            void handleCopyAction(clip.text, item.key);
          } else {
            notify(res.error || tr('写入系统剪贴板图片失败', 'Failed to copy image to clipboard'));
          }
        });
        return;
      }

      if (clip.kind === 'image' && (clip.imageDataUrl || clip.thumbnailDataUrl)) {
        if (onInsertIntoActiveDoc) {
          onInsertIntoActiveDoc(`![${clip.preview}](${clip.imageDataUrl || clip.thumbnailDataUrl})`);
          onClose();
        } else {
          notify(tr('网页模式下请使用桌面端复制剪贴板图片', 'Desktop app required for OS image clipboard'));
        }
        return;
      }
      void handleCopyAction(clip.text, item.key);
      return;
    }

    if (item.kind === 'port-entry') {
      void handleCopyAction(
        `${item.portInfo.localAddress} (${item.portInfo.processName} PID:${item.portInfo.pid})`,
        item.key
      );
      return;
    }

    if (item.kind === 'ip-entry') {
      void handleCopyAction(item.value, item.key);
      return;
    }

    onClose();
    if (item.kind === 'command') {
      item.item.run();
    } else if (item.kind === 'open-doc') {
      onSelectDoc(item.doc.id);
    } else if (item.kind === 'workspace-file') {
      onOpenWorkspaceEntry(item.entry);
    } else if (item.kind === 'disk-file') {
      onOpenDiskFile?.(item.hit.filePath);
    } else if (item.kind === 'open-content') {
      if (onSelectDocAtMatch) {
        onSelectDocAtMatch(item.hit);
      } else {
        onSelectDoc(item.doc.id);
      }
    } else if (item.kind === 'disk-content') {
      onOpenDiskFile?.(item.hit.filePath, item.hit.line);
    }
  };

  const isSearchingDisk = diskFilesLoading || diskContentLoading;

  const firstAppGridIdx = items.findIndex((it) => it.kind === 'installed-app');
  const appGridItems =
    effectiveTab === 'apps'
      ? items
          .map((item, idx) => ({ item, idx }))
          .filter(
            (x): x is { item: Extract<FlatPaletteItem, { kind: 'installed-app' }>; idx: number } =>
              x.item.kind === 'installed-app'
          )
      : [];
  const nonGridItems =
    effectiveTab === 'apps'
      ? items
          .map((item, idx) => ({ item, idx }))
          .filter((x) => x.item.kind !== 'installed-app')
      : [];

  const footerStatusText = (() => {
    if (inlineToast) return inlineToast;
    if (effectiveTab === 'apps') {
      if (!isNative) {
        return tr(
          '网页模式下无法枚举本机应用；请使用 MarkLite 桌面客户端体验秒开应用',
          'Desktop app listing requires the MarkLite Tauri desktop client'
        );
      }
      return tr(
        `共 ${installedApps.length} 个本机应用 · 支持全拼/首字母匹配 · 最常用优先 · Tab 切搜文件/内容`,
        `${installedApps.length} apps · Pinyin & acronym search · Most used first · Tab for Files/Content`
      );
    }
    if (effectiveTab === 'clipboard') {
      if (standaloneWindow && clipboardAutoPaste) {
        return tr(
          `共 ${clipHistory.length} 条剪贴板记录 · Enter 自动粘贴回原窗口 · Shift+Enter 仅复制`,
          `${clipHistory.length} clipboard items · Enter auto-pastes to previous window · Shift+Enter copy only`
        );
      }
      if (!standaloneWindow && onInsertIntoActiveDoc && clipboardAutoPaste) {
        return tr(
          `共 ${clipHistory.length} 条剪贴板记录 · Enter 粘贴到当前文稿 · Shift+Enter 仅复制`,
          `${clipHistory.length} clipboard items · Enter pastes into document · Shift+Enter copy only`
        );
      }
      return tr(
        `共 ${clipHistory.length} 条剪贴板记录 · Enter 复制${onInsertIntoActiveDoc ? ' · Shift+Enter 插入文稿' : ''}`,
        `${clipHistory.length} clipboard items · Enter to copy${onInsertIntoActiveDoc ? ' · Shift+Enter to insert' : ''}`
      );
    }
    if (effectiveTab === 'toolkit') {
      return tr(
        '内置零依赖研发效率百宝箱 · 选择工具即可立即体验',
        'Zero-dependency built-in developer & productivity toolkit'
      );
    }
    if (effectiveTab === 'commands') {
      return tr('↑↓ 移动 · Enter 执行 · Esc 关闭', '↑↓ Navigate · Enter Run · Esc Close');
    }
    if (!isNative) {
      return tr(
        '支持搜索已打开文稿与工作区文件，支持拼音首字母匹配',
        'Search open documents and workspace files with Pinyin support'
      );
    }
    if (diskIndexStatus?.state === 'ready') {
      return tr(
        `全盘索引 ${diskIndexStatus.indexedFiles.toLocaleString()} 文件 (${formatMemoryBytes(diskIndexStatus.approxMemoryBytes)}) · Tab 切换应用/文件/内容`,
        `Indexed ${diskIndexStatus.indexedFiles.toLocaleString()} files (${formatMemoryBytes(diskIndexStatus.approxMemoryBytes)}) · Tab to switch scope`
      );
    }
    return tr(
      '超级面板已就绪 · Tab 快速切换 应用 / 文件 / 内容',
      'Super Panel Ready · Press Tab to switch Apps / Files / Content'
    );
  })();

  const panelBody = (
    <div
      ref={dialogRef}
      data-testid={standaloneWindow ? 'standalone-super-panel' : 'modal-super-panel'}
      onClick={(e) => e.stopPropagation()}
      className={
        standaloneWindow
          ? 'relative w-screen h-screen bg-surface text-ink flex flex-col overflow-hidden'
          : 'relative w-full max-w-2xl rounded-2xl border border-hairline bg-surface shadow-2xl overflow-hidden flex flex-col max-h-[78vh]'
      }
    >
      {/* Top Super Input Row */}
      <div className="flex items-center gap-2 px-3.5 py-2.5 border-b border-hairline">
        {effectiveTab === 'commands' ? (
          <Terminal className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
        ) : effectiveTab === 'clipboard' ? (
          <History className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
        ) : effectiveTab === 'toolkit' || activeSuperCards.length > 0 ? (
          <Sparkles className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
        ) : (
          <Search className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
        )}

        <input
          ref={inputRef}
          autoFocus
          type="text"
          value={rawInput}
          aria-label={tr('超级面板搜索与智能识别输入框', 'Super Panel search and smart input')}
          onChange={(e) => setRawInput(e.target.value)}
          onPaste={(e) => {
            const pasted = e.clipboardData?.getData('text/plain');
            if (pasted && pasted.trim()) {
              if (isNative) {
                void recordNativeClipboardTextNative(pasted);
              } else {
                recordClipboardText(pasted);
              }
              setDetectedClipboardText(pasted);
            }
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Escape') {
              e.preventDefault();
              if (previewImageEntry) {
                setPreviewImageEntry(null);
                setPreviewImageDataUrl(null);
                return;
              }
              onClose();
              return;
            }
            if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
              e.preventDefault();
              const cycle: SuperPanelTab[] = ['apps', 'files', 'content'];
              const curPos = cycle.indexOf(effectiveTab);
              const nextTab =
                curPos === -1
                  ? 'apps'
                  : cycle[(curPos + (e.shiftKey ? cycle.length - 1 : 1)) % cycle.length];
              setPanelTab(nextTab);
              if (rawInput.trimStart().startsWith('>')) {
                setRawInput((prev) => prev.replace(/^\s*>/, ''));
              }
              return;
            }
            if (items.length === 0) return;

            const inAppGrid =
              effectiveTab === 'apps' &&
              firstAppGridIdx !== -1 &&
              safeIdx >= firstAppGridIdx &&
              items[safeIdx]?.kind === 'installed-app';

            if (e.key === 'ArrowRight' && inAppGrid) {
              const el = e.currentTarget;
              const atEnd =
                !rawInput ||
                (el.selectionStart === el.selectionEnd &&
                  el.selectionStart === rawInput.length);
              if (atEnd) {
                e.preventDefault();
                setActiveIdx((i) => Math.min(items.length - 1, i + 1));
              }
              return;
            }
            if (e.key === 'ArrowLeft' && inAppGrid) {
              const el = e.currentTarget;
              const atStart =
                !rawInput ||
                (el.selectionStart === el.selectionEnd && el.selectionStart === 0);
              if (atStart) {
                e.preventDefault();
                setActiveIdx((i) => Math.max(firstAppGridIdx, i - 1));
              }
              return;
            }
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              if (inAppGrid) {
                setActiveIdx((i) => {
                  const next = i + APP_GRID_COLS;
                  return next < items.length ? next : items.length - 1;
                });
              } else {
                setActiveIdx((i) => (i + 1) % items.length);
              }
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              if (inAppGrid) {
                setActiveIdx((i) => {
                  const gridOffset = i - firstAppGridIdx;
                  if (gridOffset >= APP_GRID_COLS) {
                    return i - APP_GRID_COLS;
                  }
                  if (firstAppGridIdx > 0) {
                    return firstAppGridIdx - 1;
                  }
                  return i;
                });
              } else {
                setActiveIdx((i) => (i - 1 + items.length) % items.length);
              }
            } else if (e.key === 'Enter' && items[safeIdx]) {
              e.preventDefault();
              activateItem(items[safeIdx], e.shiftKey);
            }
          }}
          placeholder={
            effectiveTab === 'apps'
              ? tr(
                  '搜索应用（支持全拼 / 首字母如 wx、xl、yjzs）· Tab 切搜文件/内容…',
                  'Search apps (Pinyin & acronyms supported) · Tab for Files / Content…'
                )
              : effectiveTab === 'files'
                ? tr(
                    '搜索文件名（已打开 / 工作区 / 全盘 Everything 索引，支持拼音）…',
                    'Search file names (open / workspace / full-disk index)…'
                  )
                : effectiveTab === 'content'
                  ? tr(
                      '全文检索文件内容（工作区与全盘文档正文）…',
                      'Search full-text file contents across workspace & disk…'
                    )
                  : effectiveTab === 'clipboard'
                    ? tr('搜索剪贴板历史（文本、代码、JSON、链接）…', 'Search clipboard history…')
                    : effectiveTab === 'toolkit'
                      ? tr('搜索工具或直接输入表达式 / JSON / 时间戳 / port / ip…', 'Search tools or paste JSON / timestamp / math…')
                      : tr('输入命令名称…', 'Type a command…')
          }
          className="flex-1 min-w-0 bg-transparent text-sm text-ink placeholder:text-ink-muted/55 focus:outline-none"
        />

        {rawInput && (
          <button
            type="button"
            onClick={() => {
              setRawInput('');
              inputRef.current?.focus();
            }}
            title={tr('清空输入', 'Clear input')}
            aria-label={tr('清空输入', 'Clear input')}
            className="w-6 h-6 rounded-md flex items-center justify-center text-ink-muted hover:text-ink hover:bg-subtle cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}

        <button
          type="button"
          onClick={() => void handlePasteFromSystemClipboard()}
          title={tr('读取并智能识别剪贴板内容', 'Paste & recognize system clipboard')}
          className="px-2 py-0.5 rounded-md text-[11px] border border-hairline text-ink-secondary hover:text-ink hover:bg-subtle inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <ClipboardPaste className="w-3 h-3" aria-hidden="true" />
          <span>{tr('粘贴识别', 'Paste')}</span>
        </button>

        {!standaloneWindow && (
          <button
            type="button"
            onClick={onClose}
            aria-label={tr('关闭面板', 'Close palette')}
            className="w-6 h-6 rounded-md flex items-center justify-center text-ink-muted hover:text-ink hover:bg-subtle cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Mode Switcher Bar: 应用 | 文件 | 内容 | 百宝箱 | 剪贴板 | 命令 */}
      <div className="px-3.5 py-1.5 border-b border-hairline/70 bg-canvas/35 flex items-center justify-between gap-2 text-[11px]">
        <div
          role="tablist"
          aria-label={tr('超级面板模式', 'Super Panel Mode')}
          className="inline-flex items-center gap-0.5 rounded-lg bg-subtle/75 p-0.5 shrink-0 overflow-x-auto"
        >
          {(
            [
              { id: 'apps', label: tr('应用', 'Apps') },
              { id: 'files', label: tr('文件', 'Files') },
              { id: 'content', label: tr('内容', 'Content') },
              { id: 'toolkit', label: tr('百宝箱', 'Toolkit') },
              {
                id: 'clipboard',
                label:
                  clipHistory.length > 0
                    ? `${tr('剪贴板', 'Clipboard')} ${clipHistory.length}`
                    : tr('剪贴板', 'Clipboard'),
              },
              { id: 'commands', label: `> ${tr('命令', 'Commands')}` },
            ] as ReadonlyArray<{ id: SuperPanelTab; label: string }>
          ).map((tab) => {
            const active = effectiveTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  if (tab.id === 'commands') {
                    setPanelTab('commands');
                    setRawInput((prev) =>
                      prev.trimStart().startsWith('>') ? prev : `>${prev}`
                    );
                  } else {
                    setPanelTab(tab.id);
                    setRawInput((prev) =>
                      prev.trimStart().startsWith('>')
                        ? prev.replace(/^\s*>/, '')
                        : prev
                    );
                  }
                  inputRef.current?.focus();
                }}
                className={`px-2.5 py-0.5 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                  active
                    ? 'bg-surface text-ink font-medium shadow-2xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Contextual Secondary Action */}
        <div className="flex items-center gap-1.5 min-w-0">
          {effectiveTab === 'apps' && isNative && !activePortCard && !activeIpCard && (
            <button
              type="button"
              onClick={() => {
                void listInstalledAppsNative(true).then((fresh) => {
                  setInstalledApps(fresh);
                  notify(tr(`已刷新 ${fresh.length} 个本机应用`, `Refreshed ${fresh.length} apps`));
                });
              }}
              title={tr('重新扫描本机已安装应用', 'Rescan installed applications')}
              className="px-2 py-0.5 rounded-md text-ink-muted hover:text-ink hover:bg-subtle inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-3 h-3" aria-hidden="true" />
              <span className="hidden sm:inline">{tr('刷新应用', 'Refresh')}</span>
            </button>
          )}

          {effectiveTab === 'clipboard' && clipHistory.some((c) => !c.pinned) && (
            <button
              type="button"
              onClick={() => {
                if (isNative) {
                  void clearUnpinnedNativeClipboardItemsNative().then((rows) => {
                    setClipHistory(mapNativeClipboardEntries(rows));
                  });
                } else {
                  clearUnpinnedClipboardItems();
                }
                notify(tr('已清空未置顶的剪贴板记录', 'Cleared unpinned clipboard items'));
              }}
              className="px-2 py-0.5 rounded-md text-ink-muted hover:text-red-500 hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
            >
              {tr('清空未置顶', 'Clear Unpinned')}
            </button>
          )}

          {activePortCard && isNative && (
            <button
              type="button"
              onClick={() => void refreshPorts(activePortCard.portQuery)}
              className="px-2 py-0.5 rounded-md text-ink-secondary hover:text-ink hover:bg-subtle inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-3 h-3" aria-hidden="true" />
              <span>{tr('刷新端口', 'Refresh')}</span>
            </button>
          )}

          {activeSuperCards.some((c) => c.category === 'uuid') && (
            <button
              type="button"
              onClick={() => setRegenNonce((n) => n + 1)}
              className="px-2 py-0.5 rounded-md text-accent hover:bg-subtle inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-3 h-3" aria-hidden="true" />
              <span>{tr('换一组', 'Regenerate')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Clipboard Kind Filter Bar (All / Text / Images) */}
      {effectiveTab === 'clipboard' && (
        <div className="px-3.5 py-1.5 border-b border-hairline/70 bg-canvas/35 flex items-center justify-between gap-2 text-[11px]">
          <div className="inline-flex items-center gap-1">
            {(
              [
                { id: 'all', label: tr('全部', 'All'), count: clipHistory.length },
                {
                  id: 'text',
                  label: tr('文本', 'Text'),
                  count: clipHistory.filter((c) => c.kind === 'text').length,
                },
                {
                  id: 'image',
                  label: tr('图片', 'Images'),
                  count: clipHistory.filter((c) => c.kind === 'image').length,
                },
              ] as const
            ).map((pill) => {
              const active = clipKindFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => {
                    setClipKindFilter(pill.id);
                    setActiveIdx(0);
                    inputRef.current?.focus();
                  }}
                  className={`px-2 py-0.5 rounded-md transition-colors cursor-pointer tabular-nums inline-flex items-center gap-1 ${
                    active
                      ? 'bg-accent/14 text-accent font-medium'
                      : 'text-ink-muted hover:text-ink hover:bg-subtle/70'
                  }`}
                >
                  {pill.id === 'image' && (
                    <ImageIcon className="w-3 h-3 shrink-0" aria-hidden="true" />
                  )}
                  <span>{pill.label}</span>
                  <span className="opacity-70">{pill.count}</span>
                </button>
              );
            })}
          </div>
          {isNative && (
            <span className="text-[10px] text-ink-muted truncate hidden sm:inline">
              {tr(
                '后台自动收录系统文字与截图 · 回车写回剪贴板直接 Ctrl+V',
                'Auto-captures OS text & screenshots · Enter copies back for Ctrl+V'
              )}
            </span>
          )}
        </div>
      )}

      {/* Special Banner for Web Mode Port Query (Honest, Zero Fake Processes!) */}
      {activePortCard && !isNative && (
        <div className="mx-3 mt-2.5 p-3 rounded-xl border border-hairline bg-subtle/40 text-xs space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-medium text-ink flex items-center gap-1.5">
              <Terminal className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
              <span>
                {tr('当前网页会话端口信息', 'Current Web Session Origin Port')}
              </span>
            </span>
            <span className="font-code text-ink-secondary tabular-nums">
              {window.location.host}
            </span>
          </div>
          <p className="text-[11px] text-ink-muted leading-relaxed">
            {tr(
              '浏览器安全沙箱不允许枚举操作系统 TCP 进程表；在 MarkLite Tauri 桌面客户端中输入 port 或 port 3000 即可通过 Rust 原生引擎实时查看所有监听进程 PID 并一键结束占用。',
              'Browsers restrict OS process table enumeration. In the MarkLite Tauri desktop app, typing port or port 3000 inspects live OS TCP PIDs via Rust with 1-click process termination.'
            )}
          </p>
        </div>
      )}

      {/* Special Invalid JSON / Regex Diagnostic Card (When card has 0 rows) */}
      {activeSuperCards
        .filter((c) => c.rows.length === 0 && !c.isNativePortPanel && !c.isNativeIpPanel && !c.isClipboardPanel)
        .map((c) => (
          <div
            key={c.id}
            className="mx-3 mt-2 px-3 py-2 rounded-xl border border-hairline bg-subtle/35 text-xs flex items-center gap-2.5"
          >
            {renderCategoryIcon(c.category)}
            <div className="min-w-0">
              <div className="font-medium text-ink">{c.title}</div>
              {c.subtitle && (
                <div className="text-[11px] text-ink-muted truncate">{c.subtitle}</div>
              )}
            </div>
          </div>
        ))}

      {/* Main Results List / Tiled App Grid */}
      <div
        className={`flex-1 overflow-y-auto ${
          effectiveTab === 'apps' && appGridItems.length > 0
            ? 'bg-canvas/55 p-2.5'
            : 'p-1.5'
        }`}
      >
        {items.length === 0 ? (
          <div className="py-10 px-4 text-center text-xs text-ink-muted space-y-3">
            <div>
              {effectiveTab === 'apps'
                ? !isNative
                  ? tr(
                      '桌面应用快捷启动仅在 MarkLite 客户端可用，你可切换「文件 / 内容 / 百宝箱」使用全部功能。',
                      'Desktop app launching requires the MarkLite desktop client. Switch to Files / Content / Toolkit.'
                    )
                  : query
                    ? tr(
                        `未找到与 “${query}” 匹配的应用`,
                        `No applications matching "${query}"`
                      )
                    : tr(
                        `已就绪（共索引 ${installedApps.length} 个本机应用）· 直接输入应用名、全拼或首字母秒开（如 wx、xl、mark）`,
                        `Ready (${installedApps.length} apps indexed) · Type app name, Pinyin, or initials to launch`
                      )
                : effectiveTab === 'clipboard'
                  ? clipKindFilter === 'image'
                    ? tr(
                        '暂无图片剪贴板记录。截图（Win+Shift+S / 微信截图）或在浏览器复制图片后会自动收录到这里。',
                        'No clipboard images yet. Take a screenshot or copy an image anywhere to capture it automatically.'
                      )
                    : tr(
                        '暂无剪贴板记录。复制文字或截图后会自动收录，也可点击右上角「粘贴识别」。',
                        'No clipboard history yet. Copy text or screenshots anywhere to capture automatically.'
                      )
                  : activePortCard && isNative
                    ? portsLoading
                      ? tr('正在扫描本机监听端口…', 'Scanning listening TCP ports…')
                      : tr('未检测到匹配的监听端口', 'No matching listening TCP ports found')
                    : effectiveTab === 'commands'
                      ? tr('未找到匹配命令', 'No matching commands')
                      : isSearchingDisk
                        ? tr('正在检索全盘索引与文件内容…', 'Searching disk index and file contents…')
                        : effectiveTab === 'content' && !query
                          ? tr(
                              '输入关键词即可跨工作区与全盘文档检索正文内容',
                              'Type a keyword to search full-text content across workspace & disk'
                            )
                          : query
                            ? tr(
                                `未找到与 “${query}” 匹配的结果`,
                                `No results matching "${query}"`
                              )
                            : tr(
                                '输入文件名、算式，或直接粘贴 JSON / 时间戳 / Base64 / 颜色值',
                                'Search files, type math, or paste JSON / timestamp / Base64 / color'
                              )}
            </div>
            {effectiveTab === 'apps' && query && (
              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPanelTab('files');
                    inputRef.current?.focus();
                  }}
                  className="px-2.5 py-1 rounded-lg border border-hairline bg-surface text-ink hover:border-accent hover:text-accent transition-colors cursor-pointer"
                >
                  {tr(`搜文件 “${query}” (Tab)`, `Search Files for "${query}" (Tab)`)}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPanelTab('content');
                    inputRef.current?.focus();
                  }}
                  className="px-2.5 py-1 rounded-lg border border-hairline bg-surface text-ink hover:border-accent hover:text-accent transition-colors cursor-pointer"
                >
                  {tr(`搜内容 “${query}”`, `Search Content for "${query}"`)}
                </button>
              </div>
            )}
          </div>
        ) : effectiveTab === 'apps' && appGridItems.length > 0 ? (
          <div className="space-y-2.5">
            {/* Optional smart cards above the app grid when user typed calc/timestamp/todo/etc. */}
            {nonGridItems.length > 0 && (
              <div className="space-y-0.5 rounded-xl bg-surface border border-hairline/70 p-1">
                {nonGridItems.map(({ item: entry, idx }) => {
                  const isSelected = idx === safeIdx;
                  if (entry.kind === 'quick-todo') {
                    return (
                      <button
                        key={entry.key}
                        type="button"
                        onMouseEnter={() => setActiveIdx(idx)}
                        onClick={() => activateItem(entry)}
                        className={`w-full px-3 py-2 rounded-lg text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                          isSelected ? 'bg-subtle text-ink' : 'text-ink-secondary hover:bg-subtle/60'
                        }`}
                      >
                        <div className="min-w-0 flex items-center gap-2">
                          <Plus className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
                          <span className="text-xs font-medium text-ink truncate">{entry.taskText}</span>
                        </div>
                        <span className="text-[10px] font-medium text-accent shrink-0">
                          {tr('Enter 写入待办', 'Enter to Add')}
                        </span>
                      </button>
                    );
                  }
                  if (entry.kind === 'super-row') {
                    const isCopied = copiedRowId === entry.key;
                    return (
                      <div
                        key={entry.key}
                        role="button"
                        tabIndex={-1}
                        onMouseEnter={() => setActiveIdx(idx)}
                        onClick={() => activateItem(entry)}
                        className={`w-full px-3 py-1.5 rounded-lg text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                          isSelected ? 'bg-subtle text-ink' : 'text-ink-secondary hover:bg-subtle/60'
                        }`}
                      >
                        <div className="min-w-0 flex items-center gap-2 flex-1">
                          {renderCategoryIcon(entry.card.category)}
                          <span className="text-[11px] text-ink-muted shrink-0">{entry.row.label}</span>
                          <span className="text-xs font-code text-ink truncate flex-1">{entry.row.value}</span>
                        </div>
                        <span className="text-[10px] text-ink-muted shrink-0">
                          {isCopied ? tr('已复制', 'Copied') : tr('复制', 'Copy')}
                        </span>
                      </div>
                    );
                  }
                  return null;
                })}
              </div>
            )}

            {/* Section Heading: "最近使用" when input is empty */}
            {!query && (
              <div className="px-1.5 pt-0.5 flex items-center justify-between text-[11px] text-ink-muted">
                <span className="font-medium text-ink-secondary">
                  {tr('最近使用', 'Recently Used')}
                </span>
                <span className="text-[10px]">
                  {tr('输入应用名 / 拼音可搜索全部本机应用', 'Type name or Pinyin to search all apps')}
                </span>
              </div>
            )}

            {/* 6-Column Tiled Application Grid (Launchpad / uTools Style) */}
            <div
              role="grid"
              aria-label={
                !query
                  ? tr('最近使用应用', 'Recently Used Applications')
                  : tr('匹配的应用列表', 'Matching Applications Grid')
              }
              className="grid grid-cols-4 sm:grid-cols-6 gap-2"
            >
              {appGridItems.map(({ item: entry, idx }) => {
                const isSelected = idx === safeIdx;
                const iconUrl = appIcons[entry.app.path];
                const mono = getAppMonogram(entry.app.name);
                const isRecentTile = !query;
                return (
                  <div key={entry.key} className="relative group/tile">
                    <button
                      ref={isSelected ? activeTileRef : undefined}
                      type="button"
                      role="gridcell"
                      aria-selected={isSelected}
                      title={entry.app.name}
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={() => activateItem(entry)}
                      className={`w-full flex flex-col items-center justify-start px-2 py-3 rounded-xl transition-all cursor-pointer select-none ${
                        isSelected
                          ? 'bg-accent/14 ring-2 ring-accent shadow-sm dark:bg-accent/22 dark:ring-accent'
                          : 'hover:bg-surface/85 dark:hover:bg-subtle/60 ring-1 ring-transparent'
                      }`}
                    >
                      <div className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 overflow-hidden">
                        {iconUrl ? (
                          <img
                            src={iconUrl}
                            alt={entry.app.name}
                            draggable={false}
                            className="w-10 h-10 object-contain select-none pointer-events-none"
                          />
                        ) : (
                          <div
                            className={`w-10 h-10 rounded-xl flex items-center justify-center text-sm font-semibold tracking-tight ${mono.colorClass}`}
                          >
                            {mono.text}
                          </div>
                        )}
                      </div>
                      <span
                        className={`mt-2 w-full text-center text-xs leading-tight truncate ${
                          isSelected ? 'text-accent font-semibold' : 'text-ink font-normal'
                        }`}
                      >
                        {entry.app.name}
                      </span>
                    </button>

                    {isRecentTile && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          const nextUsage = removeAppUsage(entry.app.path);
                          setAppUsageMap(nextUsage);
                        }}
                        title={tr('从最近使用移除', 'Remove from Recently Used')}
                        aria-label={tr(`移除 ${entry.app.name}`, `Remove ${entry.app.name}`)}
                        className="opacity-0 group-hover/tile:opacity-100 focus:opacity-100 absolute top-1 right-1 w-5 h-5 rounded-full bg-surface/95 border border-hairline text-ink-muted hover:text-rose-600 hover:border-rose-400 flex items-center justify-center shadow-2xs transition-opacity cursor-pointer"
                      >
                        <X className="w-3 h-3" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="space-y-0.5">
            {items.map((entry, idx) => {
              const isSelected = idx === safeIdx;
              const dividerEl = null;

              // 1. Smart Recognition Result Row
              if (entry.kind === 'super-row') {
                const isCopied = copiedRowId === entry.key;
                return (
                  <React.Fragment key={entry.key}>
                    {entry.isFirstInCard && (
                      <div className="px-3 pt-2 pb-1 flex items-center justify-between gap-2 text-[11px]">
                        <div className="flex items-center gap-1.5 font-medium text-ink min-w-0">
                          {renderCategoryIcon(entry.card.category)}
                          <span className="truncate">
                            {entry.fromAutoClipboard
                              ? `${tr('剪贴板智能匹配', 'Clipboard Smart Match')} · ${entry.card.title}`
                              : entry.card.title}
                          </span>
                          {entry.card.subtitle && (
                            <span className="text-ink-muted font-normal truncate">
                              · {entry.card.subtitle}
                            </span>
                          )}
                        </div>
                        {entry.fromAutoClipboard && (
                          <button
                            type="button"
                            onClick={() => {
                              setRawInput(detectedClipboardText.trim());
                              inputRef.current?.focus();
                            }}
                            className="text-[10px] text-accent hover:underline cursor-pointer whitespace-nowrap shrink-0"
                          >
                            {tr('填入输入框', 'Edit in input')}
                          </button>
                        )}
                      </div>
                    )}
                    <div
                      role="button"
                      tabIndex={-1}
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={() => activateItem(entry)}
                      className={`group w-full px-3 py-2 rounded-lg text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-subtle text-ink'
                          : 'text-ink-secondary hover:bg-subtle/60'
                      }`}
                    >
                      <div className="min-w-0 flex items-center gap-2.5 flex-1">
                        {entry.row.swatchColor ? (
                          <span
                            aria-hidden="true"
                            style={{ backgroundColor: entry.row.swatchColor }}
                            className="w-4 h-4 rounded border border-hairline shrink-0"
                          />
                        ) : (
                          <Code2
                            className="w-3.5 h-3.5 text-ink-muted shrink-0"
                            aria-hidden="true"
                          />
                        )}
                        <span className="text-[11px] text-ink-muted w-28 shrink-0 truncate">
                          {entry.row.label}
                        </span>
                        <span
                          className={`text-xs text-ink truncate flex-1 ${
                            entry.row.mono ? 'font-code tabular-nums' : 'font-medium'
                          }`}
                        >
                          {entry.row.value}
                        </span>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {entry.row.openAsDoc && onOpenVirtualDoc && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenVirtualDoc(
                                entry.row.openAsDoc!.title,
                                entry.row.openAsDoc!.content
                              );
                              onClose();
                            }}
                            title={tr('在新标签页中展开查看', 'Open in new editor tab')}
                            className="opacity-0 group-hover:opacity-100 px-1.5 py-0.5 rounded text-[10px] border border-hairline bg-surface text-ink-secondary hover:text-ink cursor-pointer whitespace-nowrap"
                          >
                            {tr('新标签打开', 'Open Tab')}
                          </button>
                        )}
                        {onInsertIntoActiveDoc && entry.row.copyText && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onInsertIntoActiveDoc(
                                entry.row.insertText ?? entry.row.copyText
                              );
                              onClose();
                            }}
                            title={tr('插入当前活动文稿 (Shift+Enter)', 'Insert into active document (Shift+Enter)')}
                            className="opacity-0 group-hover:opacity-100 px-1.5 py-0.5 rounded text-[10px] border border-hairline bg-surface text-ink-secondary hover:text-ink cursor-pointer whitespace-nowrap"
                          >
                            {tr('插入文稿', 'Insert')}
                          </button>
                        )}
                        <span className="text-[10px] text-ink-muted inline-flex items-center gap-1 whitespace-nowrap">
                          {isCopied ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-500" aria-hidden="true" />
                              <span className="text-emerald-600 dark:text-emerald-400">
                                {tr('已复制', 'Copied')}
                              </span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" aria-hidden="true" />
                              <span>{entry.row.badge || tr('复制', 'Copy')}</span>
                            </>
                          )}
                        </span>
                      </div>
                    </div>
                  </React.Fragment>
                );
              }

              // 2. Quick Todo Action Row
              if (entry.kind === 'quick-todo') {
                return (
                  <button
                    key={entry.key}
                    type="button"
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => activateItem(entry)}
                    className={`w-full px-3 py-2.5 rounded-lg text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-subtle text-ink'
                        : 'text-ink-secondary hover:bg-subtle/60'
                    }`}
                  >
                    <div className="min-w-0 flex items-center gap-2.5">
                      <Plus className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-ink truncate">
                          {entry.taskText}
                        </div>
                        <div className="text-[11px] text-ink-muted truncate">
                          {tr(
                            '随手记待办 · 自动写入你的 .todo 待办清单（支持 #标签 !高优 @日期）',
                            'Quick Todo · Appends directly to your .todo list'
                          )}
                        </div>
                      </div>
                    </div>
                    <span className="text-[10px] font-medium text-accent shrink-0 whitespace-nowrap">
                      {tr('Enter 写入待办', 'Enter to Add')}
                    </span>
                  </button>
                );
              }

              // 3. Installed Desktop Application
              if (entry.kind === 'installed-app') {
                return (
                  <button
                    key={entry.key}
                    type="button"
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => activateItem(entry)}
                    className={`w-full px-3 py-2 rounded-lg text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-subtle text-ink'
                        : 'text-ink-secondary hover:bg-subtle/60'
                    }`}
                  >
                    <div className="min-w-0 flex items-center gap-2.5">
                      <ExternalLink
                        className="w-3.5 h-3.5 text-accent shrink-0"
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-ink truncate">
                          {entry.app.name}
                        </div>
                        <div className="text-[11px] text-ink-muted truncate">
                          {entry.app.path}
                        </div>
                      </div>
                    </div>
                    <span className="text-[10px] text-accent shrink-0 whitespace-nowrap">
                      {tr('启动应用', 'Launch App')}
                    </span>
                  </button>
                );
              }

              // 4. Built-in Toolkit Catalog Entry
              if (entry.kind === 'catalog-tool') {
                return (
                  <button
                    key={entry.key}
                    type="button"
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => activateItem(entry)}
                    className={`w-full px-3 py-2 rounded-lg text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-subtle text-ink'
                        : 'text-ink-secondary hover:bg-subtle/60'
                    }`}
                  >
                    <div className="min-w-0 flex items-center gap-2.5">
                      {renderCategoryIcon(entry.tool.category)}
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-ink truncate">
                          {tr(entry.tool.titleZh, entry.tool.titleEn)}
                        </div>
                        <div className="text-[11px] text-ink-muted truncate">
                          {tr(entry.tool.descZh, entry.tool.descEn)}
                        </div>
                      </div>
                    </div>
                    <kbd className="shrink-0 px-1.5 py-0.5 rounded border border-hairline bg-canvas text-[10px] font-code text-ink-muted whitespace-nowrap">
                      {entry.tool.prefix.trim()}
                    </kbd>
                  </button>
                );
              }

              // 5. Clipboard History Item
              if (entry.kind === 'clipboard-item') {
                const isCopied = copiedRowId === entry.key;
                const timeStr = new Date(entry.entry.updatedAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                });
                const thumbSrc = entry.entry.thumbnailDataUrl || entry.entry.imageDataUrl;
                const openImageLightbox = () => {
                  setPreviewImageEntry(entry.entry);
                  setPreviewImageDataUrl(thumbSrc || null);
                  if (entry.entry.isNative) {
                    setPreviewImageLoading(true);
                    void readNativeClipboardImageDataUrlNative(entry.entry.id).then((fullUrl) => {
                      setPreviewImageLoading(false);
                      if (fullUrl) setPreviewImageDataUrl(fullUrl);
                    });
                  }
                };
                return (
                  <div
                    key={entry.key}
                    role="button"
                    tabIndex={-1}
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => activateItem(entry)}
                    className={`group w-full px-3 py-2 rounded-lg text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-subtle text-ink'
                        : 'text-ink-secondary hover:bg-subtle/60'
                    }`}
                  >
                    <div className="min-w-0 flex items-center gap-2.5 flex-1">
                      {entry.entry.pinned ? (
                        <Pin className="w-3.5 h-3.5 text-amber-500 shrink-0" aria-hidden="true" />
                      ) : entry.entry.kind === 'image' ? (
                        <ImageIcon className="w-3.5 h-3.5 text-accent shrink-0" aria-hidden="true" />
                      ) : (
                        <ClipboardPaste
                          className="w-3.5 h-3.5 text-ink-muted shrink-0"
                          aria-hidden="true"
                        />
                      )}

                      {entry.entry.kind === 'image' && thumbSrc && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openImageLightbox();
                          }}
                          title={tr('点击放大预览原图', 'Click to preview full image')}
                          className="w-14 h-10 rounded-md overflow-hidden border border-hairline bg-canvas shrink-0 cursor-zoom-in hover:ring-2 hover:ring-accent/60 transition-all"
                        >
                          <img
                            src={thumbSrc}
                            alt={entry.entry.preview}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        </button>
                      )}

                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-code text-ink truncate">
                          {entry.entry.preview}
                        </div>
                        <div className="text-[10px] text-ink-muted tabular-nums flex items-center gap-1.5">
                          <span>{entry.entry.category.toUpperCase()}</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {entry.entry.kind === 'image'
                              ? entry.entry.width && entry.entry.height
                                ? `${entry.entry.width}×${entry.entry.height}${entry.entry.byteSize ? ` · ${formatMemoryBytes(entry.entry.byteSize)}` : ''}`
                                : tr('图片', 'Image')
                              : tr(`${entry.entry.charCount} 字符`, `${entry.entry.charCount} chars`)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{timeStr}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {entry.entry.kind === 'image' && thumbSrc && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openImageLightbox();
                          }}
                          title={tr('放大查看原图', 'Zoom preview')}
                          className="opacity-0 group-hover:opacity-100 w-6 h-6 rounded flex items-center justify-center text-ink-muted hover:text-accent hover:bg-surface cursor-pointer"
                        >
                          <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                      {entry.entry.kind === 'text' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPanelTab('toolkit');
                            setRawInput(entry.entry.text.trim());
                            inputRef.current?.focus();
                          }}
                          title={tr('送入智能识别框解析', 'Inspect in Super Input')}
                          className="opacity-0 group-hover:opacity-100 w-6 h-6 rounded flex items-center justify-center text-ink-muted hover:text-accent hover:bg-surface cursor-pointer"
                        >
                          <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                      {onInsertIntoActiveDoc && !clipboardAutoPaste && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            activateItem(entry, true);
                          }}
                          title={tr('插入当前文稿 (Shift+Enter)', 'Insert into active document (Shift+Enter)')}
                          className="opacity-0 group-hover:opacity-100 px-1.5 py-0.5 rounded text-[10px] border border-hairline bg-surface text-ink-secondary hover:text-ink cursor-pointer whitespace-nowrap"
                        >
                          {tr('插入', 'Insert')}
                        </button>
                      )}
                      {clipboardAutoPaste && (standaloneWindow || onInsertIntoActiveDoc) && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            activateItem(entry, true);
                          }}
                          title={tr('仅复制到剪贴板 (Shift+Enter)', 'Copy to clipboard only (Shift+Enter)')}
                          className="opacity-0 group-hover:opacity-100 px-1.5 py-0.5 rounded text-[10px] border border-hairline bg-surface text-ink-secondary hover:text-ink cursor-pointer whitespace-nowrap"
                        >
                          {tr('仅复制', 'Copy')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (entry.entry.isNative) {
                            void togglePinNativeClipboardItemNative(entry.entry.id).then((rows) => {
                              setClipHistory(mapNativeClipboardEntries(rows));
                            });
                          } else {
                            togglePinClipboardItem(entry.entry.id);
                          }
                        }}
                        aria-label={
                          entry.entry.pinned
                            ? tr('取消置顶', 'Unpin item')
                            : tr('置顶固定', 'Pin item')
                        }
                        title={
                          entry.entry.pinned
                            ? tr('取消置顶', 'Unpin')
                            : tr('置顶固定（不被清空）', 'Pin favorite')
                        }
                        className="opacity-0 group-hover:opacity-100 w-6 h-6 rounded flex items-center justify-center text-ink-muted hover:text-amber-500 hover:bg-surface cursor-pointer"
                      >
                        {entry.entry.pinned ? (
                          <PinOff className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <Pin className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (entry.entry.isNative) {
                            void deleteNativeClipboardItemNative(entry.entry.id).then((rows) => {
                              setClipHistory(mapNativeClipboardEntries(rows));
                            });
                          } else {
                            deleteClipboardItem(entry.entry.id);
                          }
                        }}
                        aria-label={tr('删除记录', 'Delete item')}
                        title={tr('删除记录', 'Delete')}
                        className="opacity-0 group-hover:opacity-100 w-6 h-6 rounded flex items-center justify-center text-ink-muted hover:text-red-500 hover:bg-surface cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <span className="text-[10px] text-ink-muted ml-1 whitespace-nowrap">
                        {isCopied
                          ? tr('已复制', 'Copied')
                          : clipboardAutoPaste && (standaloneWindow || onInsertIntoActiveDoc)
                            ? tr('Enter 粘贴', 'Enter Paste')
                            : entry.entry.kind === 'image'
                              ? tr('复制图片', 'Copy Img')
                              : tr('复制', 'Copy')}
                      </span>
                    </div>
                  </div>
                );
              }

              // 6. Native Listening TCP Port Row
              if (entry.kind === 'port-entry') {
                const p = entry.portInfo;
                const isKilling = killingPid === p.pid;
                return (
                  <div
                    key={entry.key}
                    role="button"
                    tabIndex={-1}
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => activateItem(entry)}
                    className={`group w-full px-3 py-2 rounded-lg text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-subtle text-ink'
                        : 'text-ink-secondary hover:bg-subtle/60'
                    }`}
                  >
                    <div className="min-w-0 flex items-center gap-2.5">
                      <Terminal
                        className="w-3.5 h-3.5 text-emerald-500 shrink-0"
                        aria-hidden="true"
                      />
                      <span className="font-code text-xs font-semibold text-ink tabular-nums w-16 shrink-0">
                        :{p.port}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-ink truncate">
                          {p.processName}
                        </div>
                        <div className="text-[11px] font-code text-ink-muted tabular-nums truncate">
                          {p.localAddress} · PID {p.pid}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isKilling || p.pid <= 4}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleKillPortProcess(p);
                      }}
                      className="px-2 py-0.5 rounded-md border border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-500/10 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {isKilling ? tr('释放中…', 'Killing…') : tr('结束进程', 'Kill PID')}
                    </button>
                  </div>
                );
              }

              // 7. Network / IP Row
              if (entry.kind === 'ip-entry') {
                const isCopied = copiedRowId === entry.key;
                return (
                  <button
                    key={entry.key}
                    type="button"
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => activateItem(entry)}
                    className={`w-full px-3 py-2 rounded-lg text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-subtle text-ink'
                        : 'text-ink-secondary hover:bg-subtle/60'
                    }`}
                  >
                    <div className="min-w-0 flex items-center gap-2.5">
                      <Globe className="w-3.5 h-3.5 text-sky-500 shrink-0" aria-hidden="true" />
                      <span className="text-[11px] text-ink-muted w-36 shrink-0 truncate">
                        {entry.label}
                      </span>
                      <span className="text-xs font-code text-ink tabular-nums truncate">
                        {entry.value}
                      </span>
                    </div>
                    <span className="text-[10px] text-ink-muted shrink-0 whitespace-nowrap">
                      {isCopied ? tr('已复制', 'Copied') : tr('复制', 'Copy')}
                    </span>
                  </button>
                );
              }

              // 8. Editor Command
              if (entry.kind === 'command') {
                return (
                  <button
                    key={entry.key}
                    type="button"
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => activateItem(entry)}
                    className={`w-full px-3 py-2 rounded-lg text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-subtle text-ink'
                        : 'text-ink-secondary hover:bg-subtle/60'
                    }`}
                  >
                    <div className="min-w-0 flex items-center gap-2.5">
                      <Command
                        className="w-3.5 h-3.5 text-ink-muted shrink-0"
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-ink truncate">
                          {entry.item.label}
                        </div>
                        {entry.item.description && (
                          <div className="text-[11px] text-ink-muted truncate">
                            {entry.item.description}
                          </div>
                        )}
                      </div>
                    </div>
                    {entry.item.shortcut && (
                      <kbd className="shrink-0 px-1.5 py-0.5 rounded border border-hairline bg-canvas text-[10px] font-code text-ink-muted">
                        {entry.item.shortcut}
                      </kbd>
                    )}
                  </button>
                );
              }

              // 9. Open Document
              if (entry.kind === 'open-doc') {
                const isActive = entry.doc.id === activeDocId;
                return (
                  <button
                    key={entry.key}
                    type="button"
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => activateItem(entry)}
                    className={`w-full px-3 py-2 rounded-lg text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-subtle text-ink'
                        : 'text-ink-secondary hover:bg-subtle/60'
                    }`}
                  >
                    <div className="min-w-0 flex items-center gap-2.5">
                      <FileTypeIcon
                        kind={entry.doc.docKind}
                        fileName={entry.doc.filePath || entry.doc.title}
                        className="w-3.5 h-3.5 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-ink truncate flex items-center gap-1.5">
                          <span className="truncate">
                            {entry.doc.title || tr('无标题', 'Untitled')}
                          </span>
                          {isActive && (
                            <span className="text-[10px] text-accent shrink-0">
                              · {tr('当前', 'Active')}
                            </span>
                          )}
                        </div>
                        {entry.doc.filePath && (
                          <div className="text-[11px] text-ink-muted truncate">
                            {entry.doc.filePath}
                          </div>
                        )}
                      </div>
                    </div>
                    <span className="text-[10px] text-ink-muted shrink-0 inline-flex items-center gap-1">
                      <FileText className="w-3 h-3" aria-hidden="true" />
                      <span>{tr('已打开', 'Open')}</span>
                    </span>
                  </button>
                );
              }

              // 10. Workspace File
              if (entry.kind === 'workspace-file') {
                return (
                  <button
                    key={entry.key}
                    type="button"
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => activateItem(entry)}
                    className={`w-full px-3 py-2 rounded-lg text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-subtle text-ink'
                        : 'text-ink-secondary hover:bg-subtle/60'
                    }`}
                  >
                    <div className="min-w-0 flex items-center gap-2.5">
                      <FileTypeIcon
                        fileName={entry.entry.name}
                        className="w-3.5 h-3.5 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-ink truncate">
                          {entry.entry.name}
                        </div>
                        <div className="text-[11px] text-ink-muted truncate">
                          {entry.folderName} / {entry.entry.relativePath}
                        </div>
                      </div>
                    </div>
                    <span className="text-[10px] text-ink-muted shrink-0 inline-flex items-center gap-1">
                      <FolderOpen className="w-3 h-3" aria-hidden="true" />
                      <span>{tr('工作区', 'Workspace')}</span>
                    </span>
                  </button>
                );
              }

              // 11. Full-Disk File
              if (entry.kind === 'disk-file') {
                return (
                  <button
                    key={entry.key}
                    type="button"
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => activateItem(entry)}
                    className={`w-full px-3 py-2 rounded-lg text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-subtle text-ink'
                        : 'text-ink-secondary hover:bg-subtle/60'
                    }`}
                  >
                    <div className="min-w-0 flex items-center gap-2.5">
                      <FileTypeIcon
                        fileName={entry.hit.fileName}
                        className="w-3.5 h-3.5 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-ink truncate">
                          {entry.hit.fileName}
                        </div>
                        <div className="text-[11px] text-ink-muted truncate">
                          {entry.hit.dirPath}
                        </div>
                      </div>
                    </div>
                    <span className="text-[10px] text-ink-muted shrink-0">
                      {tr('全盘', 'Disk')}
                    </span>
                  </button>
                );
              }

              // 12. Open Tab Content Match
              if (entry.kind === 'open-content') {
                const snippet = extractMatchedSnippetWindow(
                  entry.hit.lineText,
                  entry.hit.colStart,
                  entry.hit.colEnd
                );
                return (
                  <React.Fragment key={entry.key}>
                    {dividerEl}
                    <button
                      type="button"
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={() => activateItem(entry)}
                      className={`w-full px-3 py-2 rounded-lg text-left flex items-start justify-between gap-3 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-subtle text-ink'
                          : 'text-ink-secondary hover:bg-subtle/60'
                      }`}
                    >
                      <div className="min-w-0 flex items-start gap-2.5 flex-1">
                        <FileTypeIcon
                          kind={entry.doc.docKind}
                          fileName={entry.doc.filePath || entry.doc.title}
                          className="w-3.5 h-3.5 shrink-0 mt-0.5"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-medium text-ink truncate flex items-center gap-1.5">
                            <span className="truncate">
                              {entry.doc.title || tr('无标题', 'Untitled')}
                            </span>
                            <span className="font-code text-[10px] text-ink-muted tabular-nums shrink-0">
                              {entry.hit.locationLabel || `L${entry.hit.line}`}
                            </span>
                          </div>
                          <div className="text-[11px] font-code text-ink-secondary truncate mt-0.5">
                            {snippet.before}
                            <mark className="rounded px-0.5 bg-amber-300/45 text-ink">
                              {snippet.match}
                            </mark>
                            {snippet.after}
                          </div>
                        </div>
                      </div>
                      <span className="text-[10px] text-ink-muted shrink-0 mt-0.5">
                        {tr('已打开内容', 'Open Tab')}
                      </span>
                    </button>
                  </React.Fragment>
                );
              }

              // 13. Disk Content Match
              const snippet = extractMatchedSnippetWindow(
                entry.hit.lineText,
                entry.hit.colStart,
                entry.hit.colEnd
              );
              return (
                <React.Fragment key={entry.key}>
                  {dividerEl}
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => activateItem(entry)}
                    className={`w-full px-3 py-2 rounded-lg text-left flex items-start justify-between gap-3 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-subtle text-ink'
                        : 'text-ink-secondary hover:bg-subtle/60'
                    }`}
                  >
                    <div className="min-w-0 flex items-start gap-2.5 flex-1">
                      <FileTypeIcon
                        fileName={entry.hit.fileName}
                        className="w-3.5 h-3.5 shrink-0 mt-0.5"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium text-ink truncate flex items-center gap-1.5">
                          <span className="truncate">{entry.hit.fileName}</span>
                          <span className="font-code text-[10px] text-ink-muted tabular-nums shrink-0">
                            L{entry.hit.line}
                          </span>
                          <span className="text-[10px] text-ink-muted/75 truncate">
                            {entry.hit.dirPath}
                          </span>
                        </div>
                        <div className="text-[11px] font-code text-ink-secondary truncate mt-0.5">
                          {snippet.before}
                          <mark className="rounded px-0.5 bg-amber-300/45 text-ink">
                            {snippet.match}
                          </mark>
                          {snippet.after}
                        </div>
                      </div>
                    </div>
                    <span className="text-[10px] text-ink-muted shrink-0 mt-0.5">
                      {tr('全盘内容', 'Disk Content')}
                    </span>
                  </button>
                </React.Fragment>
              );
            })}
          </div>
        )}
      </div>

      {/* Clipboard Image Full-Resolution Lightbox Overlay */}
      {previewImageEntry && (
        <div
          onClick={() => {
            setPreviewImageEntry(null);
            setPreviewImageDataUrl(null);
          }}
          className="absolute inset-0 z-30 bg-black/75 backdrop-blur-[2px] flex flex-col items-center justify-center p-4 gap-3"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[82%] flex flex-col items-center gap-2.5 bg-surface border border-hairline rounded-xl p-3 shadow-2xl"
          >
            <div className="w-full flex items-center justify-between gap-3 text-xs">
              <span className="font-medium text-ink truncate">
                {previewImageEntry.preview}
                {previewImageEntry.byteSize
                  ? ` · ${formatMemoryBytes(previewImageEntry.byteSize)}`
                  : ''}
              </span>
              <button
                type="button"
                onClick={() => {
                  setPreviewImageEntry(null);
                  setPreviewImageDataUrl(null);
                }}
                aria-label={tr('关闭图片预览', 'Close image preview')}
                className="p-1 rounded-md text-ink-muted hover:text-ink hover:bg-subtle cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="relative flex-1 min-h-0 flex items-center justify-center overflow-hidden rounded-lg bg-canvas border border-hairline/70">
              {previewImageDataUrl ? (
                <img
                  src={previewImageDataUrl}
                  alt={previewImageEntry.preview}
                  referrerPolicy="no-referrer"
                  className="max-w-[78vw] max-h-[54vh] object-contain"
                />
              ) : (
                <div className="px-10 py-12 text-xs text-ink-muted">
                  {tr('正在加载原图…', 'Loading full image…')}
                </div>
              )}
              {previewImageLoading && (
                <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-black/65 text-white text-[10px]">
                  {tr('加载原图中…', 'Loading HD…')}
                </span>
              )}
            </div>
            <div className="w-full flex items-center justify-end gap-2">
              {onInsertIntoActiveDoc && (
                <button
                  type="button"
                  onClick={() => {
                    const entry = previewImageEntry;
                    setPreviewImageEntry(null);
                    setPreviewImageDataUrl(null);
                    activateItem(
                      { kind: 'clipboard-item', key: `clip:${entry.id}`, entry },
                      true
                    );
                  }}
                  className="px-2.5 py-1 rounded-lg border border-hairline bg-canvas text-xs text-ink-secondary hover:text-ink cursor-pointer"
                >
                  {tr('插入当前文稿', 'Insert into Document')}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const entry = previewImageEntry;
                  setPreviewImageEntry(null);
                  setPreviewImageDataUrl(null);
                  activateItem(
                    { kind: 'clipboard-item', key: `clip:${entry.id}`, entry },
                    false
                  );
                }}
                className="px-3 py-1 rounded-lg bg-accent text-white text-xs font-medium hover:opacity-90 cursor-pointer"
              >
                {tr('复制到系统剪贴板', 'Copy to Clipboard')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Footer */}
      <div className="px-3.5 py-2 border-t border-hairline bg-canvas/50 flex items-center justify-between gap-3 text-[11px] text-ink-muted">
        <span className="truncate tabular-nums">{footerStatusText}</span>
        <div className="flex items-center gap-2.5 shrink-0">
          {(effectiveTab === 'files' || effectiveTab === 'content') && onOpenDiskSearchSettings && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenDiskSearchSettings();
              }}
              className="inline-flex items-center gap-1 text-ink-secondary hover:text-accent transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <SlidersHorizontal className="w-3 h-3" aria-hidden="true" />
              <span>{tr('索引设置', 'Index Settings')}</span>
            </button>
          )}
          <span className="hidden sm:inline whitespace-nowrap">
            {effectiveTab === 'apps' ? '↑↓←→ · Tab · Enter' : '↑↓ · Tab · Enter'}
          </span>
        </div>
      </div>
    </div>
  );

  if (standaloneWindow) {
    return panelBody;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={tr('超级面板', 'Super Panel')}
      onClick={onClose}
      className="no-print fixed inset-0 z-50 bg-black/35 backdrop-blur-[1px] flex items-start justify-center pt-[8vh] px-4"
    >
      {panelBody}
    </div>
  );
};

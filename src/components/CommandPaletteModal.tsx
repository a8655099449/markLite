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
} from './ThemedIcons';
import type { MarkdownDocument } from '../types/editor';
import {
  getSystemNetworkInfoNative,
  isTauriNativeClient,
  killProcessByPidNative,
  launchInstalledAppNative,
  listInstalledAppsNative,
  queryListeningPortsNative,
  searchDiskIndexContentNative,
  searchDiskIndexFilesNative,
  type InstalledAppEntry,
  type ListeningPortEntry,
  type SystemNetworkInfo,
  type WorkspaceTreeEntry,
} from '../utils/localFileBridge';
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

type SearchScopeFilter = 'all' | 'filename' | 'content';
export type SuperPanelTab = 'all' | 'toolkit' | 'clipboard' | 'commands';

export interface CommandPaletteModalProps {
  open: boolean;
  initialMode: 'files' | 'commands' | 'toolkit' | 'clipboard';
  documents: MarkdownDocument[];
  activeDocId: string;
  workspaceFolders: WorkspaceFolderState[];
  workspaceRootPaths?: string[];
  diskSearchEnabled?: boolean;
  diskIndexStatus?: DiskIndexStatus | null;
  commands: PaletteCommandItem[];
  standaloneWindow?: boolean;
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
  const t = text.toLowerCase();
  const q = query.toLowerCase();
  if (!q) return 1;
  const exactIdx = t.indexOf(q);
  if (exactIdx !== -1) {
    return exactIdx === 0 ? 100 : 75 - Math.min(40, exactIdx);
  }
  let qi = 0;
  let score = 0;
  let streak = 0;
  for (let i = 0; i < t.length && qi < q.length; i++) {
    if (t[i] === q[qi]) {
      qi++;
      streak++;
      score += 4 + streak * 2;
    } else {
      streak = 0;
    }
  }
  return qi === q.length ? score : 0;
}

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

async function copyTextToClipboardSafe(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      recordClipboardText(text);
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
    recordClipboardText(text);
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
  const [panelTab, setPanelTab] = useState<SuperPanelTab>('all');
  const [filterMode, setFilterMode] = useState<SearchScopeFilter>('all');
  const [activeIdx, setActiveIdx] = useState(0);
  const [regenNonce, setRegenNonce] = useState(0);
  const [copiedRowId, setCopiedRowId] = useState<string | null>(null);
  const [inlineToast, setInlineToast] = useState<string | null>(null);

  const [diskFileHits, setDiskFileHits] = useState<DiskFileSearchHit[]>([]);
  const [diskContentHits, setDiskContentHits] = useState<DiskContentSearchHit[]>([]);
  const [diskFilesLoading, setDiskFilesLoading] = useState(false);
  const [diskContentLoading, setDiskContentLoading] = useState(false);

  const [installedApps, setInstalledApps] = useState<InstalledAppEntry[]>([]);
  const [listeningPorts, setListeningPorts] = useState<ListeningPortEntry[]>([]);
  const [portsLoading, setPortsLoading] = useState(false);
  const [killingPid, setKillingPid] = useState<number | null>(null);
  const [networkInfo, setNetworkInfo] = useState<SystemNetworkInfo | null>(null);

  const [clipHistory, setClipHistory] = useState<ClipboardHistoryEntry[]>(() =>
    loadClipboardHistory()
  );
  const [detectedClipboardText, setDetectedClipboardText] = useState('');

  const inputRef = useRef<HTMLInputElement>(null);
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

  // Subscribe to clipboard history store
  useEffect(() => {
    setClipHistory(loadClipboardHistory());
    return subscribeClipboardHistory(() => {
      setClipHistory(loadClipboardHistory());
    });
  }, []);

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
    } else {
      setPanelTab('all');
      setRawInput('');
    }
    setFilterMode('all');
    setActiveIdx(0);
    setDiskFileHits([]);
    setDiskContentHits([]);
    setCopiedRowId(null);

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

    if (isNative) {
      void listInstalledAppsNative().then(setInstalledApps);
    }

    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      const len = el.value.length;
      el.setSelectionRange(len, len);
    });
  }, [initialMode, isNative, open]);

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
    if (effectiveTab !== 'all' || query.length > 0 || !detectedClipboardText.trim()) {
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
      effectiveTab !== 'all' ||
      !query ||
      filterMode === 'content' ||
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
    filterMode,
    isNative,
    open,
    query,
  ]);

  // Full-disk + workspace file content search (debounced 160ms)
  useEffect(() => {
    if (
      !open ||
      effectiveTab !== 'all' ||
      query.length < 1 ||
      filterMode === 'filename' ||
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
        limit: 24,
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
    filterMode,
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
      return filterClipboardEntryList(clipHistory, query).map((entry) => ({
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

    // 4. Unified `all` tab: Smart Cards + Port/IP + Installed Apps + Files + Content + Matching Tools
    const unified: FlatPaletteItem[] = [];

    // 4a. Auto-clipboard smart match when input is empty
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

    // 4b. Active query smart recognition cards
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

    // 4d. Installed Desktop Applications (when query is non-empty on Tauri Desktop)
    if (query && isNative && installedApps.length > 0 && filterMode !== 'content') {
      const appMatches = installedApps
        .map((app) => ({
          app,
          score: fuzzyScore(app.name, query),
        }))
        .filter((x) => x.score >= 24)
        .sort((a, b) => b.score - a.score)
        .slice(0, 6);

      for (const { app } of appMatches) {
        unified.push({
          kind: 'installed-app',
          key: `app:${app.path}`,
          app,
        });
      }
    }

    // 4e. Built-in tool triggers matching query keywords (e.g. typing "json", "uuid", "md5", "cron")
    if (query && activeSuperCards.length === 0 && filterMode === 'all') {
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

    if (filterMode === 'all' || filterMode === 'filename') {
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

    if (query && (filterMode === 'all' || filterMode === 'content')) {
      const maxOpenContent = filterMode === 'content' ? 24 : 10;
      let openContentCount = 0;
      for (const doc of documents) {
        if (openContentCount >= maxOpenContent) break;
        const { hits } = searchOpenDocumentClean(
          doc,
          query,
          { caseSensitive: false, wholeWord: false, useRegex: false },
          filterMode === 'content' ? 4 : 2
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

      const maxDiskContent = filterMode === 'content' ? 28 : 14;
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

    const maxFilename = filterMode === 'filename' ? 48 : query ? 22 : 30;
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
    autoClipboardCards,
    clipHistory,
    commands,
    diskContentHits,
    diskFileHits,
    documents,
    effectiveTab,
    filterMode,
    installedApps,
    isNative,
    listeningPorts,
    networkInfo,
    query,
    tr,
    webIpEntries,
    workspaceFolders,
  ]);

  useEffect(() => {
    setActiveIdx(0);
  }, [rawInput, filterMode, panelTab]);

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
          setPanelTab('all');
          setRawInput(txt.trim());
          inputRef.current?.focus();
          return;
        }
      }
    } catch {
      // Fallback: focus input and prompt Ctrl+V
    }
    if (detectedClipboardText.trim()) {
      setPanelTab('all');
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
      setPanelTab('all');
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
      if (shiftKey && onInsertIntoActiveDoc && item.entry.kind === 'text') {
        onInsertIntoActiveDoc(item.entry.text);
        onClose();
        return;
      }
      if (item.entry.kind === 'image' && item.entry.imageDataUrl) {
        if (onInsertIntoActiveDoc) {
          onInsertIntoActiveDoc(`![${item.entry.preview}](${item.entry.imageDataUrl})`);
          onClose();
        }
        return;
      }
      void handleCopyAction(item.entry.text, item.key);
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

  const firstContentIdx = items.findIndex(
    (item) => item.kind === 'open-content' || item.kind === 'disk-content'
  );
  const hasFilenameItems = items.some(
    (item) =>
      item.kind === 'open-doc' ||
      item.kind === 'workspace-file' ||
      item.kind === 'disk-file'
  );
  const isSearchingDisk = diskFilesLoading || diskContentLoading;

  const footerStatusText = (() => {
    if (inlineToast) return inlineToast;
    if (effectiveTab === 'clipboard') {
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
        '超级面板 · 支持时间戳 / JSON / 编解码 / 计算器 / 颜色 / 随手记待办与全局搜文稿',
        'Super Panel · Smart Timestamp / JSON / Codec / Calc / Color / Quick Todo & File Search'
      );
    }
    if (diskIndexStatus?.state === 'ready') {
      return tr(
        `全盘索引 ${diskIndexStatus.indexedFiles.toLocaleString()} 文件 (${formatMemoryBytes(diskIndexStatus.approxMemoryBytes)}) · 智能识别已就绪`,
        `Indexed ${diskIndexStatus.indexedFiles.toLocaleString()} files (${formatMemoryBytes(diskIndexStatus.approxMemoryBytes)}) · Smart Match Ready`
      );
    }
    return tr(
      '超级面板已就绪 · 搜全盘文件 / 启动应用 / 粘贴即识别',
      'Super Panel Ready · Files / Apps / Smart Clipboard Recognition'
    );
  })();

  const panelBody = (
    <div
      onClick={(e) => e.stopPropagation()}
      className={
        standaloneWindow
          ? 'w-screen h-screen bg-surface text-ink flex flex-col overflow-hidden border border-hairline rounded-2xl'
          : 'w-full max-w-2xl rounded-2xl border border-hairline bg-surface shadow-2xl overflow-hidden flex flex-col max-h-[78vh]'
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
          type="text"
          value={rawInput}
          aria-label={tr('超级面板搜索与智能识别输入框', 'Super Panel search and smart input')}
          onChange={(e) => setRawInput(e.target.value)}
          onPaste={(e) => {
            const pasted = e.clipboardData?.getData('text/plain');
            if (pasted && pasted.trim()) {
              recordClipboardText(pasted);
              setDetectedClipboardText(pasted);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              onClose();
            } else if (e.key === 'ArrowDown' && items.length > 0) {
              e.preventDefault();
              setActiveIdx((i) => (i + 1) % items.length);
            } else if (e.key === 'ArrowUp' && items.length > 0) {
              e.preventDefault();
              setActiveIdx((i) => (i - 1 + items.length) % items.length);
            } else if (e.key === 'Enter' && items[safeIdx]) {
              e.preventDefault();
              activateItem(items[safeIdx], e.shiftKey);
            }
          }}
          placeholder={
            effectiveTab === 'clipboard'
              ? tr('搜索剪贴板历史（文本、代码、JSON、链接）…', 'Search clipboard history…')
              : effectiveTab === 'toolkit'
                ? tr('搜索工具或直接输入表达式 / JSON / 时间戳 / port / ip…', 'Search tools or paste JSON / timestamp / math…')
                : effectiveTab === 'commands'
                  ? tr('输入命令名称…', 'Type a command…')
                  : tr(
                      '搜文件 / 粘贴时间戳·JSON·Base64·颜色·算式 / 输入 todo·port·ip·clip 或 > 命令…',
                      'Search files, paste JSON/timestamp/Base64/math/color, or type todo/port/ip/clip/>…'
                    )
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

      {/* Mode Switcher Bar: 综合 | 百宝箱 | 剪贴板 | 命令  + Contextual Right Controls */}
      <div className="px-3.5 py-1.5 border-b border-hairline/70 bg-canvas/35 flex items-center justify-between gap-2 text-[11px]">
        <div
          role="tablist"
          aria-label={tr('超级面板模式', 'Super Panel Mode')}
          className="inline-flex items-center gap-0.5 rounded-lg bg-subtle/75 p-0.5 shrink-0"
        >
          {(
            [
              { id: 'all', label: tr('综合', 'All') },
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

        {/* Contextual Secondary Filter / Action */}
        <div className="flex items-center gap-1.5 min-w-0">
          {effectiveTab === 'all' && !activePortCard && !activeIpCard && (
            <div
              role="group"
              aria-label={tr('文件搜索范围', 'File Search Scope')}
              className="hidden sm:inline-flex items-center gap-0.5 rounded-md bg-subtle/50 p-0.5"
            >
              {(
                [
                  { id: 'all', label: tr('全部', 'All') },
                  { id: 'filename', label: tr('文件名', 'Name') },
                  { id: 'content', label: tr('内容', 'Content') },
                ] as const
              ).map((sc) => {
                const active = filterMode === sc.id;
                return (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => setFilterMode(sc.id)}
                    className={`px-1.5 py-0.5 rounded text-[10px] transition-colors cursor-pointer whitespace-nowrap ${
                      active ? 'bg-surface text-ink font-medium' : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {sc.label}
                  </button>
                );
              })}
            </div>
          )}

          {effectiveTab === 'clipboard' && clipHistory.some((c) => !c.pinned) && (
            <button
              type="button"
              onClick={() => {
                clearUnpinnedClipboardItems();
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

      {/* Main Results List */}
      <div className="flex-1 overflow-y-auto p-1.5">
        {items.length === 0 ? (
          <div className="py-10 text-center text-xs text-ink-muted">
            {effectiveTab === 'clipboard'
              ? tr(
                  '暂无剪贴板记录。在编辑器中复制内容或点击右上角「粘贴识别」即可自动收录。',
                  'No clipboard history yet. Copy text or click Paste to capture.'
                )
              : activePortCard && isNative
                ? portsLoading
                  ? tr('正在扫描本机监听端口…', 'Scanning listening TCP ports…')
                  : tr('未检测到匹配的监听端口', 'No matching listening TCP ports found')
                : effectiveTab === 'commands'
                  ? tr('未找到匹配命令', 'No matching commands')
                  : isSearchingDisk
                    ? tr('正在检索全盘索引与文件内容…', 'Searching disk index and file contents…')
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
        ) : (
          <div className="space-y-0.5">
            {items.map((entry, idx) => {
              const isSelected = idx === safeIdx;
              const showContentDivider =
                effectiveTab === 'all' &&
                filterMode === 'all' &&
                hasFilenameItems &&
                idx === firstContentIdx;

              const dividerEl = showContentDivider ? (
                <div
                  key="divider-content"
                  className="px-3 pt-2.5 pb-1 mt-1 border-t border-hairline/70 text-[10px] font-medium text-ink-muted flex items-center justify-between"
                >
                  <span>{tr('文件内容匹配', 'Content Matches')}</span>
                  {diskContentLoading && (
                    <span>{tr('扫描磁盘内容中…', 'Scanning disk content…')}</span>
                  )}
                </div>
              ) : null;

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
                      ) : (
                        <ClipboardPaste
                          className="w-3.5 h-3.5 text-ink-muted shrink-0"
                          aria-hidden="true"
                        />
                      )}

                      {entry.entry.kind === 'image' && entry.entry.imageDataUrl && (
                        <img
                          src={entry.entry.imageDataUrl}
                          alt={entry.entry.preview}
                          referrerPolicy="no-referrer"
                          className="w-8 h-8 rounded object-cover border border-hairline shrink-0"
                        />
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
                              ? tr('图片', 'Image')
                              : tr(`${entry.entry.charCount} 字符`, `${entry.entry.charCount} chars`)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{timeStr}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {entry.entry.kind === 'text' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPanelTab('all');
                            setRawInput(entry.entry.text.trim());
                            inputRef.current?.focus();
                          }}
                          title={tr('送入智能识别框解析', 'Inspect in Super Input')}
                          className="opacity-0 group-hover:opacity-100 w-6 h-6 rounded flex items-center justify-center text-ink-muted hover:text-accent hover:bg-surface cursor-pointer"
                        >
                          <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                      {onInsertIntoActiveDoc && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            activateItem(entry, true);
                          }}
                          title={tr('插入当前文稿', 'Insert into active document')}
                          className="opacity-0 group-hover:opacity-100 px-1.5 py-0.5 rounded text-[10px] border border-hairline bg-surface text-ink-secondary hover:text-ink cursor-pointer whitespace-nowrap"
                        >
                          {tr('插入', 'Insert')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          togglePinClipboardItem(entry.entry.id);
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
                          deleteClipboardItem(entry.entry.id);
                        }}
                        aria-label={tr('删除记录', 'Delete item')}
                        title={tr('删除记录', 'Delete')}
                        className="opacity-0 group-hover:opacity-100 w-6 h-6 rounded flex items-center justify-center text-ink-muted hover:text-red-500 hover:bg-surface cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <span className="text-[10px] text-ink-muted ml-1 whitespace-nowrap">
                        {isCopied ? tr('已复制', 'Copied') : tr('复制', 'Copy')}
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

      {/* Footer */}
      <div className="px-3.5 py-2 border-t border-hairline bg-canvas/50 flex items-center justify-between gap-3 text-[11px] text-ink-muted">
        <span className="truncate tabular-nums">{footerStatusText}</span>
        <div className="flex items-center gap-2.5 shrink-0">
          {effectiveTab === 'all' && onOpenDiskSearchSettings && (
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
            ↑↓ · Enter · Alt+Space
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

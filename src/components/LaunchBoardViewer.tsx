import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  CloudDownload,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileCode,
  FolderOpen,
  GitBranch,
  Globe,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  X,
} from './ThemedIcons';
import {
  buildServiceRuntimeKey,
  buildWechatDevToolsActions,
  formatUptimeLabel,
  normalizeLaunchId,
  parseLaunchConfig,
  resolveEffectiveServiceConfig,
  resolveEffectiveServiceUrl,
  resolveServiceCwd,
  saveLaunchQuickIndex,
  serializeLaunchConfig,
  sortServicesByDependencies,
  type LaunchConfig,
  type LaunchLogLine,
  type LaunchPresetConfig,
  type LaunchProjectConfig,
  type LaunchRuntimeStatus,
  type LaunchServiceAction,
  type LaunchServiceConfig,
  type LaunchServiceProfile,
  type LaunchServiceRuntimeState,
} from '../utils/launchCodec';
import {
  isTauriNativeClient,
  launchCheckoutGitBranchNative,
  launchClearLogsNative,
  launchFetchGitRemotesNative,
  launchGetGitBranchesNative,
  launchGetLogsNative,
  launchGetSnapshotNative,
  launchListGitBranchesNative,
  launchOpenInEditorNative,
  launchOpenInTerminalNative,
  launchPullGitBranchNative,
  launchRestartServiceNative,
  launchRunActionNative,
  launchScanProjectDirNative,
  launchStartServiceNative,
  launchStopServiceNative,
  openExternalUrlNative,
  pickLaunchDirectoryNative,
  revealLocalFileInFolder,
  subscribeLaunchLogEvents,
  subscribeLaunchStateEvents,
  type LaunchGitBranchInfoNative,
  type LaunchGitBranchListNative,
  type LaunchScannedProjectNative,
} from '../utils/localFileBridge';

export interface LaunchBoardViewerProps {
  docId: string;
  title: string;
  content: string;
  docFilePath?: string;
  readOnly?: boolean;
  onChange: (nextJsonContent: string) => void;
  onSwitchToSource?: () => void;
  onNotify?: (message: string) => void;
}

type StatusFilter = 'all' | 'running' | 'stopped';

interface FlattenedService {
  refKey: string; // `${project.id}/${service.id}`
  project: LaunchProjectConfig;
  service: LaunchServiceConfig;
  effectiveCommand: string;
  effectivePort?: number;
  effectiveUrl?: string;
  effectiveEnv?: Record<string, string>;
  activeProfile: LaunchServiceProfile | null;
  serviceKey: string;
  cwd: string;
}

const TRUST_STORAGE_KEY = 'marklite.launch.trusted.v1';
const MAX_UI_LOG_LINES = 1500;

function mergeLaunchLogs(
  existing: LaunchLogLine[],
  incoming: LaunchLogLine[]
): LaunchLogLine[] {
  if (incoming.length === 0) return existing;
  if (existing.length === 0) {
    const sorted = incoming.slice().sort((a, b) => a.seq - b.seq);
    return sorted.length > MAX_UI_LOG_LINES
      ? sorted.slice(sorted.length - MAX_UI_LOG_LINES)
      : sorted;
  }

  const lastSeq = existing[existing.length - 1].seq;
  let fastAppendable = true;
  let prevSeq = lastSeq;
  for (let i = 0; i < incoming.length; i += 1) {
    const s = incoming[i].seq;
    if (s <= prevSeq) {
      fastAppendable = false;
      break;
    }
    prevSeq = s;
  }

  if (fastAppendable) {
    const merged = existing.concat(incoming);
    return merged.length > MAX_UI_LOG_LINES
      ? merged.slice(merged.length - MAX_UI_LOG_LINES)
      : merged;
  }

  const minExistingSeq =
    existing.length >= MAX_UI_LOG_LINES ? existing[0].seq : 0;
  const seen = new Set<number>();
  for (let i = 0; i < existing.length; i += 1) {
    seen.add(existing[i].seq);
  }
  const fresh: LaunchLogLine[] = [];
  for (let i = 0; i < incoming.length; i += 1) {
    const line = incoming[i];
    if (line.seq < minExistingSeq || seen.has(line.seq)) continue;
    seen.add(line.seq);
    fresh.push(line);
  }
  if (fresh.length === 0) return existing;

  const merged = existing.concat(fresh).sort((a, b) => a.seq - b.seq);
  return merged.length > MAX_UI_LOG_LINES
    ? merged.slice(merged.length - MAX_UI_LOG_LINES)
    : merged;
}

function PlayGlyph({ className = 'w-3 h-3' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="currentColor"
      className={className}
      aria-hidden="true"
    >
      <path d="M4.2 2.8a.75.75 0 0 1 1.13-.65l8.2 5.2a.75.75 0 0 1 0 1.28l-8.2 5.2A.75.75 0 0 1 4.2 13.2V2.8Z" />
    </svg>
  );
}

function loadTrustedDocs(): Set<string> {
  try {
    const raw = localStorage.getItem(TRUST_STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr.map((s) => String(s)) : []);
  } catch {
    return new Set();
  }
}

function saveTrustedDoc(docKey: string): void {
  try {
    const set = loadTrustedDocs();
    set.add(docKey);
    localStorage.setItem(TRUST_STORAGE_KEY, JSON.stringify(Array.from(set)));
  } catch {
    // ignore
  }
}

function normalizeDocTrustKey(docFilePath?: string, docId?: string): string {
  const raw = (docFilePath || docId || '').trim();
  return raw.replace(/\\/g, '/').toLowerCase();
}

function isServiceActiveStatus(status: LaunchRuntimeStatus | undefined): boolean {
  return (
    status === 'running' ||
    status === 'starting' ||
    status === 'external-running' ||
    status === 'stopping'
  );
}

function isServiceReadyStatus(status: LaunchRuntimeStatus | undefined): boolean {
  return status === 'running' || status === 'external-running';
}

function getStatusMeta(status: LaunchRuntimeStatus | undefined): {
  label: string;
  dotClass: string;
  badgeClass: string;
  cardClass: string;
  barClass: string;
} {
  switch (status) {
    case 'running':
      return {
        label: '运行中',
        dotClass: 'bg-emerald-500 ring-4 ring-emerald-500/15',
        badgeClass:
          'text-emerald-700 dark:text-emerald-300 bg-emerald-500/12 border-emerald-500/20',
        cardClass: 'border-emerald-500/35 hover:border-emerald-500/55',
        barClass: 'bg-emerald-500',
      };
    case 'external-running':
      return {
        label: '外部运行',
        dotClass: 'bg-sky-500 ring-4 ring-sky-500/15',
        badgeClass:
          'text-sky-700 dark:text-sky-300 bg-sky-500/12 border-sky-500/20',
        cardClass: 'border-sky-500/35 hover:border-sky-500/55',
        barClass: 'bg-sky-500',
      };
    case 'starting':
      return {
        label: '启动中',
        dotClass: 'bg-amber-500 animate-pulse ring-4 ring-amber-500/15',
        badgeClass:
          'text-amber-700 dark:text-amber-300 bg-amber-500/12 border-amber-500/20',
        cardClass: 'border-amber-500/35 hover:border-amber-500/55',
        barClass: 'bg-amber-500',
      };
    case 'stopping':
      return {
        label: '停止中',
        dotClass: 'bg-amber-500 animate-pulse ring-4 ring-amber-500/15',
        badgeClass:
          'text-amber-700 dark:text-amber-300 bg-amber-500/12 border-amber-500/20',
        cardClass: 'border-amber-500/35 hover:border-amber-500/55',
        barClass: 'bg-amber-500',
      };
    case 'failed':
      return {
        label: '启动失败',
        dotClass: 'bg-rose-500 ring-4 ring-rose-500/15',
        badgeClass:
          'text-rose-700 dark:text-rose-300 bg-rose-500/12 border-rose-500/20',
        cardClass: 'border-rose-500/35 hover:border-rose-500/55',
        barClass: 'bg-rose-500',
      };
    case 'stopped':
    default:
      return {
        label: '未启动',
        dotClass: 'bg-zinc-400/60 dark:bg-zinc-500/70',
        badgeClass: 'text-ink-muted bg-subtle border-hairline',
        cardClass: 'border-hairline hover:border-strong',
        barClass: 'bg-transparent',
      };
  }
}

function parseEnvText(raw: string): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const k = trimmed.slice(0, eq).trim();
    const v = trimmed.slice(eq + 1).trim();
    if (k) out[k] = v;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function formatEnvText(env?: Record<string, string>): string {
  if (!env) return '';
  return Object.entries(env)
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
}

function formatLogTime(ts: number): string {
  if (!ts) return '';
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export const LaunchBoardViewer: React.FC<LaunchBoardViewerProps> = ({
  docId,
  title,
  content,
  docFilePath,
  readOnly = false,
  onChange,
  onSwitchToSource,
  onNotify,
}) => {
  const isNative = useMemo(() => isTauriNativeClient(), []);
  const parsed = useMemo(() => parseLaunchConfig(content, title), [content, title]);
  const config = parsed.config;
  const parseError = parsed.parseError;

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [runtimeMap, setRuntimeMap] = useState<Record<string, LaunchServiceRuntimeState>>({});
  const [gitBranchMap, setGitBranchMap] = useState<Record<string, LaunchGitBranchInfoNative>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [collapsedProjectIds, setCollapsedProjectIds] = useState<Record<string, boolean>>({});
  const [runningActionKeys, setRunningActionKeys] = useState<Record<string, boolean>>({});

  // Live logs drawer state
  const [logDrawerOpen, setLogDrawerOpen] = useState(false);
  const [activeLogKey, setActiveLogKey] = useState<string | null>(null);
  const [logsByKey, setLogsByKey] = useState<Record<string, LaunchLogLine[]>>({});
  const [logFilter, setLogFilter] = useState('');
  const [autoScrollLogs, setAutoScrollLogs] = useState(true);
  const [copiedLogs, setCopiedLogs] = useState(false);
  const logContainerRef = useRef<HTMLDivElement | null>(null);

  // Trust & confirmation modals
  const trustKey = useMemo(
    () => normalizeDocTrustKey(docFilePath, docId),
    [docFilePath, docId]
  );
  const [pendingTrustAction, setPendingTrustAction] = useState<{
    items: FlattenedService[];
    actionItem?: { item: FlattenedService; action: LaunchServiceAction };
    reason?: string;
  } | null>(null);
  const [pendingExternalStop, setPendingExternalStop] = useState<FlattenedService | null>(null);
  const [branchModal, setBranchModal] = useState<{
    title: string;
    dir: string;
    loading: boolean;
    fetching: boolean;
    pulling: boolean;
    switchingBranch: string | null;
    tab: 'local' | 'remote';
    query: string;
    error: string | null;
    notice: string | null;
    data: LaunchGitBranchListNative | null;
  } | null>(null);

  // Title inline editing
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(config.title);
  useEffect(() => {
    setTitleDraft(config.title);
  }, [config.title]);

  // Sync quick index to localStorage so Global Super Panel can start/stop services anywhere
  useEffect(() => {
    if (!parseError && trustKey) {
      saveLaunchQuickIndex(trustKey, docFilePath, config);
    }
  }, [config, docFilePath, parseError, trustKey]);

  // Modals: Project / Service / Scan Preview / Preset
  const [projectModal, setProjectModal] = useState<{
    mode: 'create' | 'edit';
    projectId?: string;
    name: string;
    rootDir: string;
  } | null>(null);

  const [serviceModal, setServiceModal] = useState<{
    mode: 'create' | 'edit';
    projectId: string;
    serviceId?: string;
    name: string;
    cwd: string;
    command: string;
    port: string;
    url: string;
    autoOpen: boolean;
    envText: string;
    dependsOn: string[];
    profiles: LaunchServiceProfile[];
    actions: LaunchServiceAction[];
  } | null>(null);

  const [scanModal, setScanModal] = useState<{
    project: LaunchScannedProjectNative;
    selectedIndices: Record<number, boolean>;
    linkFrontendToBackend: boolean;
  } | null>(null);

  const [presetModal, setPresetModal] = useState<{
    mode: 'create' | 'edit';
    presetId?: string;
    name: string;
    serviceRefs: string[];
  } | null>(null);

  const allServices = useMemo<FlattenedService[]>(() => {
    const out: FlattenedService[] = [];
    for (const project of config.projects) {
      for (const service of project.services) {
        const eff = resolveEffectiveServiceConfig(service);
        out.push({
          refKey: `${project.id}/${service.id}`,
          project,
          service,
          effectiveCommand: eff.command,
          effectivePort: eff.port,
          effectiveUrl: eff.url,
          effectiveEnv: eff.env,
          activeProfile: eff.activeProfile,
          serviceKey: buildServiceRuntimeKey(
            project,
            { cwd: service.cwd, command: eff.command },
            docFilePath
          ),
          cwd: resolveServiceCwd(project, service, docFilePath),
        });
      }
    }
    return out;
  }, [config.projects, docFilePath]);

  const serviceByKey = useMemo(() => {
    const map = new Map<string, FlattenedService>();
    for (const item of allServices) {
      map.set(item.serviceKey, item);
    }
    return map;
  }, [allServices]);

  const serviceByRef = useMemo(() => {
    const map = new Map<string, FlattenedService>();
    for (const item of allServices) {
      map.set(item.refKey, item);
    }
    return map;
  }, [allServices]);

  const queriesRef = useRef(allServices);
  queriesRef.current = allServices;

  const gitDirsToQuery = useMemo(() => {
    const dirs: string[] = [];
    for (const p of config.projects) {
      if (p.rootDir?.trim()) dirs.push(p.rootDir.trim());
    }
    for (const s of allServices) {
      if (s.cwd?.trim()) dirs.push(s.cwd.trim());
    }
    return Array.from(new Set(dirs));
  }, [allServices, config.projects]);

  const gitDirsRef = useRef(gitDirsToQuery);
  gitDirsRef.current = gitDirsToQuery;

  const refreshGitBranches = useCallback(async () => {
    if (!isNative) return;
    const dirs = gitDirsRef.current;
    if (dirs.length === 0) return;
    const res = await launchGetGitBranchesNative(dirs);
    if (Object.keys(res).length > 0) {
      setGitBranchMap(res);
    }
  }, [isNative]);

  const handleCopyBranchName = useCallback(
    (branch: string) => {
      void navigator.clipboard?.writeText(branch).then(
        () => onNotify?.(`已复制分支名：${branch}`),
        () => {}
      );
    },
    [onNotify]
  );

  const openBranchSwitcher = useCallback(
    async (titleLabel: string, dir: string) => {
      if (!isNative || !dir.trim()) return;
      setBranchModal({
        title: titleLabel,
        dir,
        loading: true,
        fetching: false,
        pulling: false,
        switchingBranch: null,
        tab: 'local',
        query: '',
        error: null,
        notice: null,
        data: null,
      });
      const res = await launchListGitBranchesNative(dir);
      setBranchModal((prev) => {
        if (!prev || prev.dir !== dir) return prev;
        if (!res.ok || !res.data) {
          return {
            ...prev,
            loading: false,
            error: res.error || '读取分支列表失败',
          };
        }
        return {
          ...prev,
          loading: false,
          error: null,
          data: res.data,
        };
      });
    },
    [isNative]
  );

  const handleFetchRemotes = useCallback(async () => {
    if (
      !branchModal ||
      branchModal.loading ||
      branchModal.fetching ||
      branchModal.pulling ||
      branchModal.switchingBranch
    ) {
      return;
    }
    const targetDir = branchModal.dir;
    setBranchModal((prev) =>
      prev ? { ...prev, fetching: true, error: null, notice: null } : prev
    );
    const res = await launchFetchGitRemotesNative(targetDir);
    setBranchModal((prev) => {
      if (!prev || prev.dir !== targetDir) return prev;
      if (!res.ok || !res.data) {
        return {
          ...prev,
          fetching: false,
          error: res.error || '拉取远程分支失败',
        };
      }
      const remoteCount = res.data.remoteBranches?.length ?? 0;
      return {
        ...prev,
        fetching: false,
        error: null,
        notice: `已同步远程分支（共 ${remoteCount} 个）`,
        data: res.data,
      };
    });
    if (res.ok && res.data) {
      onNotify?.(`已同步远程分支（共 ${res.data.remoteBranches?.length ?? 0} 个）`);
    }
  }, [branchModal, onNotify]);

  const handlePullCurrentBranch = useCallback(async () => {
    if (
      !branchModal ||
      branchModal.loading ||
      branchModal.fetching ||
      branchModal.pulling ||
      branchModal.switchingBranch ||
      branchModal.data?.detached
    ) {
      return;
    }
    const targetDir = branchModal.dir;
    setBranchModal((prev) =>
      prev ? { ...prev, pulling: true, error: null, notice: null } : prev
    );
    const res = await launchPullGitBranchNative(targetDir);
    if (!res.ok || !res.data) {
      setBranchModal((prev) =>
        prev && prev.dir === targetDir
          ? {
              ...prev,
              pulling: false,
              error: res.error || '拉取当前分支更新失败',
            }
          : prev
      );
      return;
    }
    const refreshed = await launchListGitBranchesNative(targetDir);
    setBranchModal((prev) => {
      if (!prev || prev.dir !== targetDir) return prev;
      return {
        ...prev,
        pulling: false,
        error: null,
        notice: res.data!.message || '已拉取最新代码',
        data: refreshed.ok && refreshed.data ? refreshed.data : prev.data,
      };
    });
    await refreshGitBranches();
    onNotify?.(res.data.message || '已拉取最新代码');
  }, [branchModal, onNotify, refreshGitBranches]);

  const handleCheckoutBranch = useCallback(
    async (targetBranch: string, isRemote = false) => {
      if (
        !branchModal ||
        branchModal.fetching ||
        branchModal.pulling ||
        branchModal.switchingBranch
      ) {
        return;
      }
      const targetDir = branchModal.dir;
      setBranchModal((prev) =>
        prev
          ? { ...prev, switchingBranch: targetBranch, error: null, notice: null }
          : prev
      );
      const res = await launchCheckoutGitBranchNative(
        targetDir,
        targetBranch,
        isRemote
      );
      if (!res.ok) {
        setBranchModal((prev) =>
          prev
            ? {
                ...prev,
                switchingBranch: null,
                error: res.error || `切换分支「${targetBranch}」失败`,
              }
            : prev
        );
        return;
      }
      setBranchModal(null);
      await refreshGitBranches();
      const finalBranch = res.info?.branch || targetBranch;
      onNotify?.(
        isRemote
          ? `已拉取并切换至分支：${finalBranch}`
          : `已切换分支：${finalBranch}`
      );
    },
    [branchModal, onNotify, refreshGitBranches]
  );

  const runtimeMapRef = useRef(runtimeMap);
  runtimeMapRef.current = runtimeMap;

  const autoOpenedKeysRef = useRef<Set<string>>(new Set());

  const commitConfig = useCallback(
    (next: LaunchConfig) => {
      if (readOnly) return;
      onChange(serializeLaunchConfig(next));
    },
    [onChange, readOnly]
  );

  const refreshSnapshots = useCallback(
    async (silent = false) => {
      if (!isNative) return;
      const items = queriesRef.current;
      if (items.length === 0) return;
      if (!silent) setRefreshing(true);
      try {
        const list = await launchGetSnapshotNative(
          items.map((item) => ({
            serviceKey: item.serviceKey,
            port: item.effectivePort ?? null,
          }))
        );
        if (list.length > 0) {
          setRuntimeMap((prev) => {
            const next = { ...prev };
            for (const st of list) {
              next[st.serviceKey] = st;
            }
            return next;
          });
        }
      } finally {
        if (!silent) setRefreshing(false);
      }
    },
    [isNative]
  );

  useEffect(() => {
    if (!isNative) return;
    void refreshSnapshots(true);

    const unsubState = subscribeLaunchStateEvents((st) => {
      setRuntimeMap((prev) => ({
        ...prev,
        [st.serviceKey]: st,
      }));
      if (st.status === 'running') {
        const item = queriesRef.current.find((s) => s.serviceKey === st.serviceKey);
        if (
          item?.service.autoOpen &&
          !autoOpenedKeysRef.current.has(st.serviceKey)
        ) {
          const url = resolveEffectiveServiceUrl(
            { url: item.effectiveUrl, port: item.effectivePort },
            st
          );
          if (url) {
            autoOpenedKeysRef.current.add(st.serviceKey);
            void openExternalUrlNative(url);
          }
        }
      } else if (st.status === 'stopped' || st.status === 'failed') {
        autoOpenedKeysRef.current.delete(st.serviceKey);
      }
    });

    const unsubLogs = subscribeLaunchLogEvents((batch) => {
      setLogsByKey((prev) => {
        const existing = prev[batch.serviceKey] || [];
        const next = mergeLaunchLogs(existing, batch.lines);
        if (next === existing) return prev;
        return { ...prev, [batch.serviceKey]: next };
      });
    });

    const pollTimer = window.setInterval(() => {
      void refreshSnapshots(true);
    }, 3500);

    void refreshGitBranches();
    const gitTimer = window.setInterval(() => {
      void refreshGitBranches();
    }, 8000);
    const onWinFocus = () => {
      void refreshGitBranches();
    };
    window.addEventListener('focus', onWinFocus);

    return () => {
      unsubState();
      unsubLogs();
      window.clearInterval(pollTimer);
      window.clearInterval(gitTimer);
      window.removeEventListener('focus', onWinFocus);
    };
  }, [isNative, refreshGitBranches, refreshSnapshots]);

  const gitDirsFingerprint = useMemo(() => gitDirsToQuery.join('|'), [gitDirsToQuery]);
  useEffect(() => {
    if (!isNative || !gitDirsFingerprint) return;
    void refreshGitBranches();
  }, [gitDirsFingerprint, isNative, refreshGitBranches]);

  const queryFingerprint = useMemo(
    () =>
      allServices
        .map((s) => `${s.serviceKey}@${s.effectivePort ?? ''}`)
        .join('|'),
    [allServices]
  );

  useEffect(() => {
    if (!isNative || !queryFingerprint) return;
    void refreshSnapshots(true);
  }, [isNative, queryFingerprint, refreshSnapshots]);

  const hasActiveUptime = useMemo(
    () =>
      allServices.some((item) => {
        const st = runtimeMap[item.serviceKey];
        return st && !st.external && (st.status === 'running' || st.status === 'starting') && st.startedAt;
      }),
    [allServices, runtimeMap]
  );

  useEffect(() => {
    if (!hasActiveUptime) return;
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [hasActiveUptime]);

  const activeLogs = activeLogKey ? logsByKey[activeLogKey] || [] : [];
  useEffect(() => {
    if (!logDrawerOpen || !autoScrollLogs) return;
    const el = logContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [logDrawerOpen, autoScrollLogs, activeLogs.length, activeLogKey]);

  const openLogsForService = useCallback(
    async (serviceKey: string) => {
      setActiveLogKey(serviceKey);
      setLogDrawerOpen(true);
      if (!isNative) return;
      const lines = await launchGetLogsNative(serviceKey, 0);
      setLogsByKey((prev) => {
        const existing = prev[serviceKey] || [];
        if (lines.length === 0) {
          return existing.length === 0 ? prev : { ...prev, [serviceKey]: [] };
        }
        const minSeq = lines[0].seq;
        const relevantExisting = existing.filter((l) => l.seq >= minSeq);
        return {
          ...prev,
          [serviceKey]: mergeLaunchLogs(lines, relevantExisting),
        };
      });
    },
    [isNative]
  );

  const executeServiceAction = useCallback(
    async (item: FlattenedService, action: LaunchServiceAction, silentToast = false) => {
      if (!isNative) {
        onNotify?.('当前处于网页预览模式，执行快捷动作需在桌面客户端运行');
        return;
      }
      const actionRunKey = `${item.serviceKey}::${action.id}`;
      setRunningActionKeys((prev) => ({ ...prev, [actionRunKey]: true }));
      const actionCwd = action.cwd?.trim()
        ? resolveServiceCwd(item.project, { cwd: action.cwd }, docFilePath)
        : item.cwd;
      try {
        const res = await launchRunActionNative({
          serviceKey: item.serviceKey,
          actionLabel: action.label,
          cwd: actionCwd,
          command: action.command,
          env: item.effectiveEnv,
        });
        if (!res.ok) {
          onNotify?.(`「${action.label}」执行失败：${res.error || '请查看日志'}`);
          setActiveLogKey(item.serviceKey);
          setLogDrawerOpen(true);
        } else if (!silentToast) {
          onNotify?.(
            res.result?.timedOut
              ? `已触发「${action.label}」（后台继续执行中）`
              : `已执行「${action.label}」`
          );
        }
      } finally {
        setRunningActionKeys((prev) => {
          const next = { ...prev };
          delete next[actionRunKey];
          return next;
        });
      }
    },
    [docFilePath, isNative, onNotify]
  );

  const requestActionWithTrust = useCallback(
    (item: FlattenedService, action: LaunchServiceAction) => {
      if (!isNative) {
        onNotify?.('当前处于网页预览模式，执行快捷动作需在桌面客户端运行');
        return;
      }
      const trusted = loadTrustedDocs();
      if (trustKey && trusted.has(trustKey)) {
        void executeServiceAction(item, action);
        return;
      }
      setPendingTrustAction({
        items: [
          {
            ...item,
            service: {
              ...item.service,
              name: `${item.service.name} · ${action.label}`,
              command: action.command,
            },
            effectiveCommand: action.command,
            cwd: action.cwd?.trim()
              ? resolveServiceCwd(item.project, { cwd: action.cwd }, docFilePath)
              : item.cwd,
          },
        ],
        actionItem: { item, action },
        reason: `快捷动作「${action.label}」`,
      });
    },
    [docFilePath, executeServiceAction, isNative, onNotify, trustKey]
  );

  const waitForDependenciesReady = useCallback(
    async (deps: FlattenedService[], dependentName: string) => {
      if (deps.length === 0) return;
      const pending = deps.filter(
        (d) => !isServiceReadyStatus(runtimeMapRef.current[d.serviceKey]?.status)
      );
      if (pending.length === 0) return;

      onNotify?.(
        `等待「${pending.map((p) => p.service.name).join('、')}」就绪后再启动「${dependentName}」…`
      );
      const deadline = Date.now() + 25000;
      while (Date.now() < deadline) {
        const list = await launchGetSnapshotNative(
          pending.map((d) => ({
            serviceKey: d.serviceKey,
            port: d.effectivePort ?? null,
          }))
        );
        const byKey = new Map(list.map((s) => [s.serviceKey, s]));
        if (list.length > 0) {
          setRuntimeMap((prev) => {
            const next = { ...prev };
            for (const st of list) next[st.serviceKey] = st;
            return next;
          });
        }
        const allReady = pending.every((d) => {
          const st = byKey.get(d.serviceKey)?.status ?? runtimeMapRef.current[d.serviceKey]?.status;
          return isServiceReadyStatus(st) || st === 'failed';
        });
        if (allReady) break;
        await new Promise((r) => window.setTimeout(r, 450));
      }
    },
    [onNotify]
  );

  const runStartBatch = useCallback(
    async (rawItems: FlattenedService[]) => {
      if (!isNative) {
        onNotify?.('当前处于网页预览模式，请在桌面客户端中启动服务');
        return;
      }
      // Order by dependsOn within each project (preserving cross-project order)
      const wrapped = rawItems.map((item) => ({
        id: item.refKey,
        dependsOn: (item.service.dependsOn || []).map((depId) =>
          depId.includes('/') ? depId : `${item.project.id}/${depId}`
        ),
        item,
      }));
      const ordered = sortServicesByDependencies(wrapped).map((w) => w.item);

      const toLaunch = ordered.filter((item) => {
        const st = runtimeMapRef.current[item.serviceKey]?.status;
        return !isServiceActiveStatus(st);
      });
      if (toLaunch.length === 0) {
        onNotify?.('所选服务已在运行中');
        return;
      }
      if (toLaunch.length === 1) {
        setActiveLogKey(toLaunch[0].serviceKey);
        setLogDrawerOpen(true);
      }

      const batchByRef = new Map(ordered.map((x) => [x.refKey, x]));

      for (const item of toLaunch) {
        const depRefs = (item.service.dependsOn || []).map((depId) =>
          depId.includes('/') ? depId : `${item.project.id}/${depId}`
        );
        const depItems = depRefs
          .map((ref) => batchByRef.get(ref) || serviceByRef.get(ref))
          .filter((x): x is FlattenedService => Boolean(x));
        if (depItems.length > 0) {
          await waitForDependenciesReady(depItems, item.service.name);
        }

        const res = await launchStartServiceNative({
          serviceKey: item.serviceKey,
          cwd: item.cwd,
          command: item.effectiveCommand,
          port: item.effectivePort ?? null,
          env: item.effectiveEnv,
        });
        if (!res.ok) {
          onNotify?.(`启动「${item.service.name}」失败：${res.error || '未知错误'}`);
          setRuntimeMap((prev) => ({
            ...prev,
            [item.serviceKey]: {
              serviceKey: item.serviceKey,
              status: 'failed',
              pid: null,
              port: item.effectivePort ?? null,
              detectedUrl: null,
              startedAt: null,
              exitCode: null,
              lastError: res.error || '启动失败',
              logCount: prev[item.serviceKey]?.logCount || 0,
              external: false,
            },
          }));
        } else if (res.state) {
          setRuntimeMap((prev) => ({
            ...prev,
            [res.state!.serviceKey]: res.state!,
          }));
          if (res.state.status === 'external-running') {
            onNotify?.(
              `「${item.service.name}」端口 ${res.state.port} 已在外部运行，已跳过重复启动`
            );
          } else {
            const autoActions = (item.service.actions || []).filter((a) => a.runOnStart);
            for (const act of autoActions) {
              window.setTimeout(() => {
                void executeServiceAction(item, act, true);
              }, 800);
            }
          }
        }
      }
    },
    [executeServiceAction, isNative, onNotify, serviceByRef, waitForDependenciesReady]
  );

  const requestStartWithTrust = useCallback(
    (items: FlattenedService[], reason?: string) => {
      if (!isNative) {
        onNotify?.('当前处于网页预览模式，请在桌面客户端中启动服务');
        return;
      }
      const candidates = items.filter(
        (item) => !isServiceActiveStatus(runtimeMap[item.serviceKey]?.status)
      );
      if (candidates.length === 0) {
        onNotify?.('所选服务已在运行中');
        return;
      }
      const trusted = loadTrustedDocs();
      if (trustKey && trusted.has(trustKey)) {
        void runStartBatch(candidates);
        return;
      }
      setPendingTrustAction({ items: candidates, reason });
    },
    [isNative, onNotify, runStartBatch, runtimeMap, trustKey]
  );

  const confirmTrustAndStart = useCallback(() => {
    if (!pendingTrustAction) return;
    if (trustKey) saveTrustedDoc(trustKey);
    const actionItem = pendingTrustAction.actionItem;
    const items = pendingTrustAction.items;
    setPendingTrustAction(null);
    if (actionItem) {
      void executeServiceAction(actionItem.item, actionItem.action);
      return;
    }
    void runStartBatch(items);
  }, [executeServiceAction, pendingTrustAction, runStartBatch, trustKey]);

  const performStop = useCallback(
    async (item: FlattenedService) => {
      if (!isNative) return;
      const res = await launchStopServiceNative(
        item.serviceKey,
        item.effectivePort ?? null
      );
      if (!res.ok) {
        onNotify?.(`停止「${item.service.name}」失败：${res.error || '未知错误'}`);
        return;
      }
      if (res.state) {
        setRuntimeMap((prev) => ({
          ...prev,
          [res.state!.serviceKey]: res.state!,
        }));
      }
      onNotify?.(`已停止「${item.service.name}」`);
    },
    [isNative, onNotify]
  );

  const requestStop = useCallback(
    (item: FlattenedService) => {
      const st = runtimeMap[item.serviceKey];
      if (st?.external || st?.status === 'external-running') {
        setPendingExternalStop(item);
        return;
      }
      void performStop(item);
    },
    [performStop, runtimeMap]
  );

  const handleStopProjectAll = useCallback(
    async (projectItems: FlattenedService[]) => {
      const active = projectItems.filter((item) =>
        isServiceActiveStatus(runtimeMap[item.serviceKey]?.status)
      );
      if (active.length === 0) return;
      const managed = active.filter(
        (item) => runtimeMap[item.serviceKey]?.status !== 'external-running'
      );
      const externalCount = active.length - managed.length;
      for (const item of managed) {
        await performStop(item);
      }
      if (externalCount > 0) {
        onNotify?.(
          `已停止 ${managed.length} 个托管服务；另有 ${externalCount} 个外部进程请单独确认停止`
        );
      }
    },
    [onNotify, performStop, runtimeMap]
  );

  const handleRestartService = useCallback(
    async (item: FlattenedService) => {
      if (!isNative) {
        onNotify?.('当前处于网页预览模式，请在桌面客户端中重启服务');
        return;
      }
      const res = await launchRestartServiceNative({
        serviceKey: item.serviceKey,
        cwd: item.cwd,
        command: item.effectiveCommand,
        port: item.effectivePort ?? null,
        env: item.effectiveEnv,
      });
      if (!res.ok) {
        onNotify?.(`重启「${item.service.name}」失败：${res.error || '未知错误'}`);
        return;
      }
      if (res.state) {
        setRuntimeMap((prev) => ({
          ...prev,
          [res.state!.serviceKey]: res.state!,
        }));
      }
      setActiveLogKey(item.serviceKey);
      setLogDrawerOpen(true);
      onNotify?.(`已重启「${item.service.name}」`);
    },
    [isNative, onNotify]
  );

  const handleSwitchServiceProfile = useCallback(
    (projectId: string, serviceId: string, profileId: string) => {
      if (readOnly) return;
      commitConfig({
        ...config,
        projects: config.projects.map((p) =>
          p.id !== projectId
            ? p
            : {
                ...p,
                services: p.services.map((s) =>
                  s.id === serviceId ? { ...s, activeProfileId: profileId } : s
                ),
              }
        ),
      });
    },
    [commitConfig, config, readOnly]
  );

  const handleScanDirectory = useCallback(async () => {
    if (!isNative) {
      onNotify?.('目录自动扫描需在 MarkLite 桌面客户端中使用');
      return;
    }
    const dir = await pickLaunchDirectoryNative('选择要自动扫描的项目目录');
    if (!dir) return;
    setScanning(true);
    try {
      const res = await launchScanProjectDirNative(dir);
      if (!res.ok || !res.project) {
        onNotify?.(`扫描失败：${res.error || '未知错误'}`);
        return;
      }
      if (res.project.services.length === 0) {
        onNotify?.(`在「${res.project.name}」中未识别到常见前后端或小程序配置`);
        return;
      }
      const selected: Record<number, boolean> = {};
      res.project.services.forEach((_, idx) => {
        selected[idx] = true;
      });
      setScanModal({
        project: res.project,
        selectedIndices: selected,
        linkFrontendToBackend: true,
      });
    } finally {
      setScanning(false);
    }
  }, [isNative, onNotify]);

  const handleConfirmImportScanned = useCallback(() => {
    if (!scanModal) return;
    const { project: scanned, selectedIndices, linkFrontendToBackend } = scanModal;
    const picked = scanned.services.filter((_, idx) => selectedIndices[idx]);
    if (picked.length === 0) {
      setScanModal(null);
      return;
    }

    const existingProjIds = new Set(config.projects.map((p) => p.id));
    const projIdBase = normalizeLaunchId(scanned.name, 'proj');
    let projId = projIdBase;
    let pIdx = 2;
    while (existingProjIds.has(projId)) projId = `${projIdBase}-${pIdx++}`;

    const usedSvcIds = new Set<string>();
    const builtServices: LaunchServiceConfig[] = picked.map((s, idx) => {
      const sBase = normalizeLaunchId(s.name, `svc-${idx + 1}`);
      let sId = sBase;
      let n = 2;
      while (usedSvcIds.has(sId)) sId = `${sBase}-${n++}`;
      usedSvcIds.add(sId);

      const profiles: LaunchServiceProfile[] = (s.profiles || []).map((pf) => ({
        id: pf.id,
        label: pf.label,
        command: pf.command,
        ...(pf.port ? { port: pf.port } : {}),
      }));
      const actions =
        s.kind === 'miniapp' ? buildWechatDevToolsActions(s.absCwd) : undefined;

      return {
        id: sId,
        name: s.name,
        ...(s.cwd ? { cwd: s.cwd } : {}),
        command: s.command,
        ...(s.port ? { port: s.port } : {}),
        ...(s.url ? { url: s.url } : {}),
        ...(s.autoOpen ? { autoOpen: true } : {}),
        ...(profiles.length > 0
          ? { profiles, activeProfileId: profiles[0].id }
          : {}),
        ...(actions ? { actions } : {}),
      };
    });

    if (linkFrontendToBackend) {
      const backendIdx = picked.findIndex((s) => s.kind === 'backend');
      if (backendIdx >= 0) {
        const backendId = builtServices[backendIdx].id;
        picked.forEach((s, idx) => {
          if (idx !== backendIdx && (s.kind === 'frontend' || s.kind === 'miniapp')) {
            builtServices[idx].dependsOn = [backendId];
          }
        });
      }
    }

    commitConfig({
      ...config,
      projects: [
        ...config.projects,
        {
          id: projId,
          name: scanned.name,
          rootDir: scanned.rootDir,
          services: builtServices,
        },
      ],
    });
    setScanModal(null);
    onNotify?.(`已导入项目「${scanned.name}」（共 ${builtServices.length} 个服务）`);
  }, [commitConfig, config, onNotify, scanModal]);

  const handleSavePresetModal = useCallback(() => {
    if (!presetModal) return;
    const name = presetModal.name.trim();
    if (!name || presetModal.serviceRefs.length === 0) return;
    const existing = config.presets || [];
    if (presetModal.mode === 'create') {
      const base = normalizeLaunchId(name, 'preset');
      const used = new Set(existing.map((p) => p.id));
      let id = base;
      let idx = 2;
      while (used.has(id)) id = `${base}-${idx++}`;
      commitConfig({
        ...config,
        presets: [...existing, { id, name, serviceRefs: presetModal.serviceRefs }],
      });
    } else {
      commitConfig({
        ...config,
        presets: existing.map((p) =>
          p.id === presetModal.presetId
            ? { ...p, name, serviceRefs: presetModal.serviceRefs }
            : p
        ),
      });
    }
    setPresetModal(null);
  }, [commitConfig, config, presetModal]);

  const handleDeletePreset = useCallback(
    (preset: LaunchPresetConfig) => {
      if (readOnly) return;
      commitConfig({
        ...config,
        presets: (config.presets || []).filter((p) => p.id !== preset.id),
      });
      setPresetModal(null);
      onNotify?.(`已移除场景「${preset.name}」`);
    },
    [commitConfig, config, onNotify, readOnly]
  );

  const counts = useMemo(() => {
    let running = 0;
    for (const item of allServices) {
      const st = runtimeMap[item.serviceKey]?.status;
      if (st === 'running' || st === 'external-running' || st === 'starting') {
        running += 1;
      }
    }
    return { running, total: allServices.length };
  }, [allServices, runtimeMap]);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return config.projects
      .map((project) => {
        const projectBranch = project.rootDir?.trim()
          ? gitBranchMap[project.rootDir.trim()]?.branch || ''
          : '';
        const projectMatchesQuery =
          !q ||
          project.name.toLowerCase().includes(q) ||
          project.rootDir.toLowerCase().includes(q) ||
          projectBranch.toLowerCase().includes(q);
        const items = allServices
          .filter((s) => s.project.id === project.id)
          .filter((item) => {
            const st = runtimeMap[item.serviceKey]?.status;
            const isActive =
              st === 'running' || st === 'external-running' || st === 'starting';
            if (statusFilter === 'running' && !isActive) return false;
            if (statusFilter === 'stopped' && isActive) return false;
            if (q && !projectMatchesQuery) {
              const svcBranch = item.cwd?.trim()
                ? gitBranchMap[item.cwd.trim()]?.branch || ''
                : '';
              const hit =
                item.service.name.toLowerCase().includes(q) ||
                item.effectiveCommand.toLowerCase().includes(q) ||
                item.cwd.toLowerCase().includes(q) ||
                svcBranch.toLowerCase().includes(q) ||
                String(item.effectivePort || '').includes(q);
              if (!hit) return false;
            }
            return true;
          });

        if (statusFilter !== 'all' && items.length === 0) return null;
        if (q && !projectMatchesQuery && items.length === 0) return null;
        return { project, items };
      })
      .filter(
        (x): x is { project: LaunchProjectConfig; items: FlattenedService[] } =>
          x !== null
      );
  }, [allServices, config.projects, gitBranchMap, runtimeMap, searchQuery, statusFilter]);

  const handleSaveTitle = useCallback(() => {
    setEditingTitle(false);
    const clean = titleDraft.trim() || '本地项目启动台';
    if (clean === config.title) return;
    commitConfig({ ...config, title: clean });
  }, [commitConfig, config, titleDraft]);

  const handleSaveProjectModal = useCallback(() => {
    if (!projectModal) return;
    const name = projectModal.name.trim();
    if (!name) return;
    const rootDir = projectModal.rootDir.trim();
    if (projectModal.mode === 'create') {
      const idBase = normalizeLaunchId(name, 'proj');
      const existing = new Set(config.projects.map((p) => p.id));
      let id = idBase;
      let idx = 2;
      while (existing.has(id)) {
        id = `${idBase}-${idx++}`;
      }
      commitConfig({
        ...config,
        projects: [...config.projects, { id, name, rootDir, services: [] }],
      });
    } else {
      commitConfig({
        ...config,
        projects: config.projects.map((p) =>
          p.id === projectModal.projectId ? { ...p, name, rootDir } : p
        ),
      });
    }
    setProjectModal(null);
  }, [commitConfig, config, projectModal]);

  const handleDeleteProject = useCallback(
    (project: LaunchProjectConfig) => {
      if (readOnly) return;
      commitConfig({
        ...config,
        projects: config.projects.filter((p) => p.id !== project.id),
      });
      onNotify?.(`已移除项目「${project.name}」（不会删除本地代码）`);
    },
    [commitConfig, config, onNotify, readOnly]
  );

  const handleSaveServiceModal = useCallback(() => {
    if (!serviceModal) return;
    const name = serviceModal.name.trim();
    const command = serviceModal.command.trim();
    if (!name || !command) return;
    const portNum = Number.parseInt(serviceModal.port.trim(), 10);
    const port =
      Number.isFinite(portNum) && portNum >= 1 && portNum <= 65535
        ? portNum
        : undefined;
    const cwd = serviceModal.cwd.trim() || undefined;
    const url = serviceModal.url.trim() || undefined;
    const env = parseEnvText(serviceModal.envText);
    const dependsOn = serviceModal.dependsOn.filter(Boolean);
    const profiles = serviceModal.profiles
      .filter((pf) => pf.label.trim() && pf.command.trim())
      .map((pf) => ({
        id: pf.id || normalizeLaunchId(pf.label, 'env'),
        label: pf.label.trim(),
        command: pf.command.trim(),
        ...(pf.port && pf.port >= 1 && pf.port <= 65535 ? { port: pf.port } : {}),
        ...(pf.url?.trim() ? { url: pf.url.trim() } : {}),
      }));
    const actions = serviceModal.actions
      .filter((a) => a.label.trim() && a.command.trim())
      .map((a) => ({
        id: a.id || normalizeLaunchId(a.label, 'act'),
        label: a.label.trim(),
        command: a.command.trim(),
        ...(a.cwd?.trim() ? { cwd: a.cwd.trim() } : {}),
        ...(a.runOnStart ? { runOnStart: true } : {}),
      }));

    commitConfig({
      ...config,
      projects: config.projects.map((p) => {
        if (p.id !== serviceModal.projectId) return p;
        if (serviceModal.mode === 'create') {
          const idBase = normalizeLaunchId(name, 'svc');
          const existing = new Set(p.services.map((s) => s.id));
          let id = idBase;
          let idx = 2;
          while (existing.has(id)) {
            id = `${idBase}-${idx++}`;
          }
          const nextSvc: LaunchServiceConfig = {
            id,
            name,
            command,
            ...(cwd ? { cwd } : {}),
            ...(port ? { port } : {}),
            ...(url ? { url } : {}),
            ...(serviceModal.autoOpen ? { autoOpen: true } : {}),
            ...(env ? { env } : {}),
            ...(dependsOn.length > 0 ? { dependsOn } : {}),
            ...(profiles.length > 0
              ? { profiles, activeProfileId: profiles[0].id }
              : {}),
            ...(actions.length > 0 ? { actions } : {}),
          };
          return { ...p, services: [...p.services, nextSvc] };
        }
        return {
          ...p,
          services: p.services.map((s) => {
            if (s.id !== serviceModal.serviceId) return s;
            const keepProfileId =
              s.activeProfileId && profiles.some((pf) => pf.id === s.activeProfileId)
                ? s.activeProfileId
                : profiles[0]?.id;
            return {
              id: s.id,
              name,
              command,
              ...(cwd ? { cwd } : {}),
              ...(port ? { port } : {}),
              ...(url ? { url } : {}),
              ...(serviceModal.autoOpen ? { autoOpen: true } : {}),
              ...(env ? { env } : {}),
              ...(dependsOn.length > 0 ? { dependsOn } : {}),
              ...(profiles.length > 0
                ? { profiles, ...(keepProfileId ? { activeProfileId: keepProfileId } : {}) }
                : {}),
              ...(actions.length > 0 ? { actions } : {}),
            };
          }),
        };
      }),
    });
    setServiceModal(null);
  }, [commitConfig, config, serviceModal]);

  const handleDeleteService = useCallback(
    (projectId: string, serviceId: string, name: string) => {
      if (readOnly) return;
      commitConfig({
        ...config,
        projects: config.projects.map((p) =>
          p.id === projectId
            ? { ...p, services: p.services.filter((s) => s.id !== serviceId) }
            : p
        ),
      });
      setServiceModal(null);
      onNotify?.(`已移除服务「${name}」`);
    },
    [commitConfig, config, onNotify, readOnly]
  );

  const visibleLogs = useMemo(() => {
    const q = logFilter.trim().toLowerCase();
    if (!q) return activeLogs;
    return activeLogs.filter((l) => l.text.toLowerCase().includes(q));
  }, [activeLogs, logFilter]);

  const handleCopyLogs = useCallback(async () => {
    const text = visibleLogs.map((l) => l.text).join('\n');
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedLogs(true);
      window.setTimeout(() => setCopiedLogs(false), 1600);
    } catch {
      onNotify?.('复制日志失败');
    }
  }, [onNotify, visibleLogs]);

  const handleClearActiveLogs = useCallback(async () => {
    if (!activeLogKey) return;
    await launchClearLogsNative(activeLogKey);
    setLogsByKey((prev) => ({ ...prev, [activeLogKey]: [] }));
  }, [activeLogKey]);

  const activeLogItem = activeLogKey ? serviceByKey.get(activeLogKey) : undefined;
  const presets = config.presets || [];

  return (
    <div className="flex-1 w-full h-full min-w-0 min-h-0 flex flex-col bg-canvas text-ink overflow-hidden">
      {/* Top Toolbar */}
      <header className="shrink-0 px-6 py-3.5 border-b border-hairline bg-surface/85 backdrop-blur-sm">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {editingTitle && !readOnly ? (
              <input
                type="text"
                autoFocus
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={handleSaveTitle}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSaveTitle();
                  if (e.key === 'Escape') {
                    setTitleDraft(config.title);
                    setEditingTitle(false);
                  }
                }}
                className="px-2 py-0.5 text-[17px] font-semibold rounded-lg bg-surface border border-accent text-ink outline-none"
              />
            ) : (
              <button
                type="button"
                onClick={() => !readOnly && setEditingTitle(true)}
                className="text-[17px] font-semibold tracking-tight text-ink hover:text-accent transition-colors truncate cursor-pointer"
                title={readOnly ? config.title : '点击编辑标题'}
              >
                {config.title}
              </button>
            )}
            <span
              className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
                counts.running > 0
                  ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                  : 'bg-subtle text-ink-muted border-hairline'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  counts.running > 0 ? 'bg-emerald-500' : 'bg-zinc-400/70'
                }`}
              />
              {counts.running} / {counts.total} 运行中
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Segmented Filter */}
            <div className="inline-flex items-center rounded-lg bg-subtle border border-hairline p-0.5 text-xs">
              {(
                [
                  { id: 'all', label: '全部' },
                  { id: 'running', label: '运行中' },
                  { id: 'stopped', label: '未启动' },
                ] as const
              ).map((tab) => {
                const active = statusFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStatusFilter(tab.id)}
                    className={`px-2.5 py-1 rounded-md transition-all cursor-pointer whitespace-nowrap ${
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

            {/* Search */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="筛选项目 / 分支 / 端口"
                className="w-36 sm:w-44 h-8 pl-8 pr-7 text-xs rounded-lg bg-subtle/70 border border-hairline text-ink placeholder:text-ink-muted/75 outline-none focus:bg-surface focus:border-accent transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {isNative && (
              <button
                type="button"
                onClick={() => {
                  void refreshSnapshots(false);
                  void refreshGitBranches();
                }}
                disabled={refreshing}
                className="h-8 inline-flex items-center gap-1.5 px-2.5 text-xs rounded-lg bg-surface border border-hairline text-ink-secondary hover:text-ink hover:bg-hover transition-colors disabled:opacity-50 cursor-pointer"
                title="刷新端口、进程与 Git 分支状态"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                <span className="hidden md:inline">刷新</span>
              </button>
            )}

            {!readOnly && isNative && (
              <button
                type="button"
                onClick={() => void handleScanDirectory()}
                disabled={scanning}
                className="h-8 inline-flex items-center gap-1.5 px-2.5 text-xs rounded-lg bg-surface border border-hairline text-ink-secondary hover:text-accent hover:border-accent/50 hover:bg-accent-soft/40 transition-colors disabled:opacity-50 cursor-pointer"
                title="选择项目根目录，自动识别前后端/小程序并生成卡片"
              >
                <Sparkles className={`w-3.5 h-3.5 ${scanning ? 'animate-pulse' : ''}`} />
                <span className="hidden sm:inline">扫描目录</span>
              </button>
            )}

            {onSwitchToSource && (
              <button
                type="button"
                onClick={onSwitchToSource}
                className="h-8 inline-flex items-center gap-1.5 px-2.5 text-xs rounded-lg bg-surface border border-hairline text-ink-secondary hover:text-ink hover:bg-hover transition-colors cursor-pointer"
                title="切换至 JSON 源码"
              >
                <Code2 className="w-3.5 h-3.5" />
                <span className="hidden md:inline">源码</span>
              </button>
            )}

            {!readOnly && (
              <button
                type="button"
                onClick={() =>
                  setProjectModal({
                    mode: 'create',
                    name: '',
                    rootDir: '',
                  })
                }
                className="h-8 inline-flex items-center gap-1 px-3 text-xs font-medium rounded-lg bg-accent text-accent-fg hover:opacity-92 transition-opacity shadow-2xs cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>新建项目</span>
              </button>
            )}
          </div>
        </div>

        {/* Presets Bar (One-click dependency-ordered multi-service launch scenarios) */}
        {(presets.length > 0 || (!readOnly && allServices.length >= 2)) && (
          <div className="max-w-6xl mx-auto mt-2.5 pt-2.5 border-t border-hairline/60 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-ink-muted mr-1">
              场景组合:
            </span>
            {presets.map((preset) => {
              const targetItems = preset.serviceRefs
                .map((ref) => serviceByRef.get(ref))
                .filter((x): x is FlattenedService => Boolean(x));
              const runningInPreset = targetItems.filter((it) =>
                isServiceActiveStatus(runtimeMap[it.serviceKey]?.status)
              ).length;
              return (
                <div
                  key={preset.id}
                  className="group/preset inline-flex items-center rounded-lg border border-hairline bg-subtle/70 hover:border-accent/50 overflow-hidden transition-colors"
                >
                  <button
                    type="button"
                    onClick={() =>
                      targetItems.length > 0
                        ? requestStartWithTrust(targetItems, `场景「${preset.name}」`)
                        : onNotify?.(`场景「${preset.name}」未关联有效服务`)
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-ink hover:text-accent cursor-pointer"
                    title={`按依赖顺序依次启动：${targetItems.map((i) => i.service.name).join(' → ')}`}
                  >
                    <PlayGlyph className="w-2.5 h-2.5 text-accent" />
                    <span>{preset.name}</span>
                    <span className="text-[10px] font-mono text-ink-muted">
                      {runningInPreset}/{targetItems.length}
                    </span>
                  </button>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() =>
                        setPresetModal({
                          mode: 'edit',
                          presetId: preset.id,
                          name: preset.name,
                          serviceRefs: [...preset.serviceRefs],
                        })
                      }
                      className="px-1.5 py-1 text-ink-muted hover:text-ink hover:bg-hover border-l border-hairline/60 cursor-pointer"
                      title="编辑场景"
                    >
                      <Pencil className="w-2.5 h-2.5" />
                    </button>
                  )}
                </div>
              );
            })}
            {!readOnly && allServices.length >= 2 && (
              <button
                type="button"
                onClick={() =>
                  setPresetModal({
                    mode: 'create',
                    name: '',
                    serviceRefs: [],
                  })
                }
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-dashed border-hairline text-[11px] text-ink-muted hover:text-accent hover:border-accent/50 transition-colors cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>新建场景</span>
              </button>
            )}
          </div>
        )}

        {!isNative && (
          <div className="max-w-6xl mx-auto mt-2.5 flex items-center gap-2 px-3 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-700 dark:text-amber-300">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>当前为网页预览模式，可可视化编辑配置；一键启停本地服务与查看实时日志请在 MarkLite 桌面客户端中使用。</span>
          </div>
        )}

        {parseError && (
          <div className="max-w-6xl mx-auto mt-2.5 flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/25 text-xs text-rose-700 dark:text-rose-300">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span className="truncate">{parseError}</span>
            </div>
            {onSwitchToSource && (
              <button
                type="button"
                onClick={onSwitchToSource}
                className="shrink-0 px-2.5 py-1 rounded-md bg-rose-500/15 hover:bg-rose-500/25 font-medium transition-colors cursor-pointer"
              >
                去源码修复
              </button>
            )}
          </div>
        )}
      </header>

      {/* Main Grid Cards Workspace */}
      <div data-scroll-pane="launch" className="flex-1 min-h-0 overflow-y-auto px-6 py-5">
        <div className="max-w-6xl mx-auto space-y-6">
          {filteredProjects.length === 0 ? (
            <div className="py-16 text-center rounded-2xl border border-dashed border-strong bg-surface/60">
              <Terminal className="w-9 h-9 mx-auto text-ink-muted/60 mb-3" />
              <p className="text-sm font-medium text-ink">
                {config.projects.length === 0
                  ? '还没有配置任何项目'
                  : '没有匹配筛选条件的服务'}
              </p>
              <p className="text-xs text-ink-muted mt-1">
                {config.projects.length === 0
                  ? '直接扫描一个本地代码目录，3 秒自动生成前后端与小程序卡片。'
                  : '试试切换状态筛选或清空搜索关键词。'}
              </p>
              {!readOnly && config.projects.length === 0 && (
                <div className="mt-4 flex items-center justify-center gap-2">
                  {isNative && (
                    <button
                      type="button"
                      onClick={() => void handleScanDirectory()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-accent text-accent-fg hover:opacity-92 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      扫描目录自动导入
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setProjectModal({ mode: 'create', name: '', rootDir: '' })
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-hairline bg-surface text-ink hover:bg-hover cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    手动新建项目
                  </button>
                </div>
              )}
            </div>
          ) : (
            filteredProjects.map(({ project, items }) => {
              const collapsed = Boolean(collapsedProjectIds[project.id]);
              const activeCount = items.filter((item) => {
                const st = runtimeMap[item.serviceKey]?.status;
                return st === 'running' || st === 'external-running' || st === 'starting';
              }).length;
              const allActive = items.length > 0 && activeCount === items.length;
              const projectGit = project.rootDir?.trim()
                ? gitBranchMap[project.rootDir.trim()]
                : undefined;

              return (
                <section key={project.id} className="space-y-3">
                  {/* Project Section Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsedProjectIds((prev) => ({
                            ...prev,
                            [project.id]: !prev[project.id],
                          }))
                        }
                        className="p-1 rounded-md text-ink-muted hover:text-ink hover:bg-hover transition-colors cursor-pointer"
                        aria-label={collapsed ? '展开项目' : '折叠项目'}
                      >
                        {collapsed ? (
                          <ChevronRight className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </button>
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
                        <h3 className="text-[15px] font-semibold tracking-tight text-ink truncate">
                          {project.name}
                        </h3>
                        <span className="text-[11px] font-medium text-ink-muted">
                          {activeCount}/{project.services.length} 运行
                        </span>
                        {projectGit?.branch && (
                          <button
                            type="button"
                            onClick={() =>
                              void openBranchSwitcher(project.name, project.rootDir)
                            }
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono font-medium bg-violet-500/10 text-violet-700 dark:text-violet-300 border border-violet-500/20 hover:bg-violet-500/18 transition-colors max-w-[260px] cursor-pointer"
                            title={`当前分支：${projectGit.branch}${
                              projectGit.detached ? '（游离 HEAD）' : ''
                            }\n点击切换或复制分支`}
                          >
                            <GitBranch className="w-3 h-3 shrink-0" />
                            <span className="truncate">{projectGit.branch}</span>
                            <ChevronDown className="w-3 h-3 shrink-0 opacity-70" />
                          </button>
                        )}
                        {project.rootDir && (
                          <button
                            type="button"
                            onClick={() =>
                              isNative && void revealLocalFileInFolder(project.rootDir)
                            }
                            className="inline-flex items-center gap-1 text-[11px] font-mono text-ink-muted/85 hover:text-accent transition-colors truncate max-w-md cursor-pointer"
                            title="点击在资源管理器中打开目录"
                          >
                            <FolderOpen className="w-3 h-3 shrink-0 opacity-75" />
                            <span className="truncate">{project.rootDir}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {items.length > 0 && !allActive && (
                        <button
                          type="button"
                          onClick={() =>
                            requestStartWithTrust(items, `项目「${project.name}」`)
                          }
                          className="h-7 inline-flex items-center gap-1 px-2.5 text-[11px] font-medium rounded-lg bg-accent-soft text-accent hover:opacity-85 transition-opacity cursor-pointer"
                        >
                          <PlayGlyph className="w-2.5 h-2.5" />
                          <span>启动全部</span>
                        </button>
                      )}
                      {activeCount > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleStopProjectAll(items)}
                          className="h-7 inline-flex items-center gap-1 px-2.5 text-[11px] font-medium rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/18 transition-colors cursor-pointer"
                        >
                          <Square className="w-3 h-3" />
                          <span>停止全部</span>
                        </button>
                      )}
                      {!readOnly && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setProjectModal({
                                mode: 'edit',
                                projectId: project.id,
                                name: project.name,
                                rootDir: project.rootDir,
                              })
                            }
                            className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-ink-muted hover:text-ink hover:bg-hover transition-colors cursor-pointer"
                            title="编辑项目"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteProject(project)}
                            className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-ink-muted hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                            title="删除项目配置"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Responsive Grid Cards */}
                  {!collapsed && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                      {items.map((item) => {
                        const rt = runtimeMap[item.serviceKey];
                        const status = rt?.status || 'stopped';
                        const meta = getStatusMeta(status);
                        const isActive = isServiceActiveStatus(status);
                        const isBusy = status === 'starting' || status === 'stopping';
                        const effectiveUrl = resolveEffectiveServiceUrl(
                          { url: item.effectiveUrl, port: item.effectivePort },
                          rt
                        );
                        const port = rt?.port || item.effectivePort;
                        const logCount =
                          logsByKey[item.serviceKey]?.length || rt?.logCount || 0;
                        const uptime =
                          !rt?.external &&
                          rt?.startedAt &&
                          (status === 'running' || status === 'starting')
                            ? formatUptimeLabel(rt.startedAt, nowMs)
                            : '';
                        const hasProfiles =
                          Boolean(item.service.profiles && item.service.profiles.length > 0);
                        const serviceGit = item.cwd?.trim()
                          ? gitBranchMap[item.cwd.trim()]
                          : undefined;
                        const showServiceBranch = Boolean(
                          serviceGit?.branch &&
                            (!projectGit?.branch ||
                              serviceGit.branch !== projectGit.branch ||
                              (serviceGit.repoRoot &&
                                projectGit.repoRoot &&
                                serviceGit.repoRoot.toLowerCase() !==
                                  projectGit.repoRoot.toLowerCase()))
                        );

                        return (
                          <article
                            key={`${project.id}:${item.service.id}`}
                            className={`group relative flex flex-col justify-between gap-3 rounded-xl bg-surface border overflow-hidden p-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)] hover:shadow-[0_4px_14px_rgba(0,0,0,0.06)] transition-all ${meta.cardClass}`}
                          >
                            <div
                              className={`absolute top-0 inset-x-0 h-[2px] ${meta.barClass}`}
                            />

                            {/* Card Header */}
                            <div className="space-y-2.5 min-w-0">
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span
                                    className={`w-2 h-2 rounded-full shrink-0 ${meta.dotClass}`}
                                    title={meta.label}
                                  />
                                  <h4
                                    className="text-[13.5px] font-semibold text-ink truncate"
                                    title={item.service.name}
                                  >
                                    {item.service.name}
                                  </h4>
                                </div>
                                <span
                                  className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-medium border ${meta.badgeClass}`}
                                  title={
                                    rt?.external && rt?.processName
                                      ? `占用进程：${rt.processName}${rt.pid ? ` (PID ${rt.pid})` : ''}`
                                      : meta.label
                                  }
                                >
                                  {rt?.external && rt?.processName
                                    ? `${meta.label} · ${rt.processName}`
                                    : meta.label}
                                </span>
                              </div>

                              {/* Port / Profile / PID / Uptime meta row */}
                              <div className="flex flex-wrap items-center gap-1.5 min-h-[22px]">
                                {port ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (effectiveUrl) {
                                        void openExternalUrlNative(effectiveUrl);
                                      }
                                    }}
                                    className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10.5px] font-mono font-medium bg-subtle text-ink-secondary hover:text-accent hover:bg-accent-soft transition-colors cursor-pointer"
                                    title={
                                      effectiveUrl
                                        ? `打开 ${effectiveUrl}`
                                        : `端口 ${port}`
                                    }
                                  >
                                    :{port}
                                  </button>
                                ) : (
                                  <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10.5px] bg-subtle text-ink-muted">
                                    无端口
                                  </span>
                                )}

                                {hasProfiles && item.activeProfile && (
                                  <select
                                    value={item.activeProfile.id}
                                    disabled={readOnly || isActive}
                                    onChange={(e) =>
                                      handleSwitchServiceProfile(
                                        project.id,
                                        item.service.id,
                                        e.target.value
                                      )
                                    }
                                    title={
                                      isActive
                                        ? '请先停止服务再切换环境'
                                        : '切换运行环境'
                                    }
                                    className="px-1.5 py-0.5 rounded-md text-[10.5px] font-medium bg-accent-soft/75 text-accent border border-accent/25 outline-none cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                                  >
                                    {(item.service.profiles || []).map((pf) => (
                                      <option key={pf.id} value={pf.id}>
                                        env: {pf.label}
                                      </option>
                                    ))}
                                  </select>
                                )}

                                {rt?.pid && (
                                  <span className="text-[10.5px] font-mono text-ink-muted">
                                    PID {rt.pid}
                                  </span>
                                )}
                                {uptime && (
                                  <span className="inline-flex items-center gap-0.5 text-[10.5px] font-mono text-ink-muted">
                                    <Clock className="w-2.5 h-2.5" />
                                    {uptime}
                                  </span>
                                )}
                                {item.service.dependsOn &&
                                  item.service.dependsOn.length > 0 && (
                                    <span
                                      className="text-[10px] px-1.5 py-0.5 rounded bg-subtle text-ink-muted"
                                      title={`依赖前置服务：${item.service.dependsOn.join(', ')}`}
                                    >
                                      依赖 {item.service.dependsOn.length}
                                    </span>
                                  )}
                                {showServiceBranch && serviceGit?.branch && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void openBranchSwitcher(
                                        `${project.name} · ${item.service.name}`,
                                        item.cwd
                                      )
                                    }
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10.5px] font-mono font-medium bg-violet-500/10 text-violet-700 dark:text-violet-300 border border-violet-500/20 hover:bg-violet-500/18 transition-colors max-w-[180px] cursor-pointer"
                                    title={`子仓库分支：${serviceGit.branch}${
                                      serviceGit.repoRoot ? `\n仓库：${serviceGit.repoRoot}` : ''
                                    }\n点击切换或复制分支`}
                                  >
                                    <GitBranch className="w-2.5 h-2.5 shrink-0" />
                                    <span className="truncate">{serviceGit.branch}</span>
                                    <ChevronDown className="w-2.5 h-2.5 shrink-0 opacity-70" />
                                  </button>
                                )}
                                {item.service.cwd && item.service.cwd !== '.' && (
                                  <span
                                    className="text-[10.5px] font-mono text-ink-muted/85 truncate max-w-full"
                                    title={item.cwd}
                                  >
                                    · {item.service.cwd}
                                  </span>
                                )}
                              </div>

                              {/* Command preview chip */}
                              <div
                                className="rounded-lg bg-subtle/85 border border-hairline/70 px-2.5 py-1.5 font-mono text-[11px] text-ink-secondary truncate"
                                title={`工作目录: ${item.cwd || '(未指定)'}\n启动命令: ${item.effectiveCommand}${
                                  rt?.lastError ? `\n最近错误: ${rt.lastError}` : ''
                                }`}
                              >
                                <span className="text-ink-muted mr-1">$</span>
                                {item.effectiveCommand}
                              </div>

                              {status === 'failed' && rt?.lastError && (
                                <p className="text-[11px] text-rose-600 dark:text-rose-400 line-clamp-2 leading-4">
                                  {rt.lastError}
                                </p>
                              )}

                              {/* One-Shot Quick Actions (e.g. WeChat DevTools Lite / Preview) */}
                              {item.service.actions && item.service.actions.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                  {item.service.actions.map((act) => {
                                    const runKey = `${item.serviceKey}::${act.id}`;
                                    const isRunningAct = Boolean(runningActionKeys[runKey]);
                                    return (
                                      <button
                                        key={act.id}
                                        type="button"
                                        disabled={isRunningAct}
                                        onClick={() => requestActionWithTrust(item, act)}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-medium bg-subtle hover:bg-accent-soft text-ink-secondary hover:text-accent border border-hairline/80 transition-colors disabled:opacity-55 cursor-pointer"
                                        title={`${act.command}${act.runOnStart ? '\n（启动服务时自动执行）' : ''}`}
                                      >
                                        {isRunningAct ? (
                                          <RefreshCw className="w-2.5 h-2.5 animate-spin" />
                                        ) : (
                                          <ExternalLink className="w-2.5 h-2.5 opacity-75" />
                                        )}
                                        <span>{act.label}</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>

                            {/* Card Footer Actions */}
                            <div className="pt-2 border-t border-hairline/70 flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                {isBusy ? (
                                  <button
                                    type="button"
                                    disabled
                                    className="h-7 inline-flex items-center gap-1.5 px-3 text-[11.5px] font-medium rounded-lg bg-subtle text-ink-muted cursor-wait"
                                  >
                                    <RefreshCw className="w-3 h-3 animate-spin" />
                                    <span>{status === 'starting' ? '启动中' : '停止中'}</span>
                                  </button>
                                ) : isActive ? (
                                  effectiveUrl ? (
                                    <button
                                      type="button"
                                      onClick={() => void openExternalUrlNative(effectiveUrl)}
                                      className="h-7 inline-flex items-center gap-1.5 px-3 text-[11.5px] font-medium rounded-lg bg-emerald-600 text-white hover:bg-emerald-500 transition-colors cursor-pointer"
                                      title={`在浏览器中打开 ${effectiveUrl}`}
                                    >
                                      <ExternalLink className="w-3 h-3" />
                                      <span>打开</span>
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => void openLogsForService(item.serviceKey)}
                                      className="h-7 inline-flex items-center gap-1.5 px-3 text-[11.5px] font-medium rounded-lg bg-emerald-600 text-white hover:bg-emerald-500 transition-colors cursor-pointer"
                                    >
                                      <Terminal className="w-3 h-3" />
                                      <span>看日志</span>
                                    </button>
                                  )
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => requestStartWithTrust([item])}
                                    className="h-7 inline-flex items-center gap-1.5 px-3 text-[11.5px] font-medium rounded-lg bg-accent text-accent-fg hover:opacity-90 transition-opacity shadow-2xs cursor-pointer"
                                  >
                                    <PlayGlyph className="w-2.5 h-2.5" />
                                    <span>启动</span>
                                  </button>
                                )}

                                {isActive && !isBusy && (
                                  <button
                                    type="button"
                                    onClick={() => requestStop(item)}
                                    className="h-7 inline-flex items-center gap-1 px-2 text-[11px] font-medium rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/18 transition-colors cursor-pointer"
                                    title={
                                      rt?.external
                                        ? '停止外部占用端口的进程'
                                        : '停止服务进程树'
                                    }
                                  >
                                    <Square className="w-3 h-3" />
                                    <span>停止</span>
                                  </button>
                                )}
                              </div>

                              <div className="flex items-center gap-0.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => void openLogsForService(item.serviceKey)}
                                  className={`relative h-7 w-7 inline-flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
                                    logDrawerOpen && activeLogKey === item.serviceKey
                                      ? 'bg-accent-soft text-accent'
                                      : 'text-ink-muted hover:text-ink hover:bg-hover'
                                  }`}
                                  title={
                                    logCount > 0 ? `查看日志（${logCount} 行）` : '查看日志'
                                  }
                                >
                                  <Terminal className="w-3.5 h-3.5" />
                                  {logCount > 0 && status === 'failed' && (
                                    <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-rose-500" />
                                  )}
                                </button>

                                {isNative && item.cwd && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void launchOpenInEditorNative(item.cwd).then((r) => {
                                          if (!r.ok && r.error) onNotify?.(r.error);
                                        })
                                      }
                                      className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-ink-muted hover:text-ink hover:bg-hover transition-colors cursor-pointer"
                                      title="用 Cursor / VS Code 打开该目录"
                                    >
                                      <FileCode className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void launchOpenInTerminalNative(item.cwd).then((r) => {
                                          if (!r.ok && r.error) onNotify?.(r.error);
                                        })
                                      }
                                      className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-ink-muted hover:text-ink hover:bg-hover transition-colors cursor-pointer"
                                      title="在系统终端打开该目录"
                                    >
                                      <FolderOpen className="w-3.5 h-3.5" />
                                    </button>
                                  </>
                                )}

                                {isActive && !isBusy && (
                                  <button
                                    type="button"
                                    onClick={() => void handleRestartService(item)}
                                    className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-ink-muted hover:text-ink hover:bg-hover transition-colors cursor-pointer"
                                    title="重启服务"
                                  >
                                    <RefreshCw className="w-3.5 h-3.5" />
                                  </button>
                                )}

                                {!readOnly && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setServiceModal({
                                        mode: 'edit',
                                        projectId: project.id,
                                        serviceId: item.service.id,
                                        name: item.service.name,
                                        cwd: item.service.cwd || '',
                                        command: item.service.command,
                                        port: item.service.port ? String(item.service.port) : '',
                                        url: item.service.url || '',
                                        autoOpen: Boolean(item.service.autoOpen),
                                        envText: formatEnvText(item.service.env),
                                        dependsOn: [...(item.service.dependsOn || [])],
                                        profiles: (item.service.profiles || []).map((pf) => ({
                                          ...pf,
                                        })),
                                        actions: (item.service.actions || []).map((a) => ({
                                          ...a,
                                        })),
                                      })
                                    }
                                    className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-ink-muted hover:text-ink hover:bg-hover transition-colors cursor-pointer"
                                    title="编辑服务"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          </article>
                        );
                      })}

                      {/* Lightweight "+ 添加服务" dashed card inside grid */}
                      {!readOnly && statusFilter === 'all' && !searchQuery.trim() && (
                        <button
                          type="button"
                          onClick={() =>
                            setServiceModal({
                              mode: 'create',
                              projectId: project.id,
                              name: '',
                              cwd: '',
                              command: '',
                              port: '',
                              url: '',
                              autoOpen: false,
                              envText: '',
                              dependsOn: [],
                              profiles: [],
                              actions: [],
                            })
                          }
                          className="min-h-[156px] rounded-xl border border-dashed border-hairline hover:border-accent/60 hover:bg-accent-soft/40 flex flex-col items-center justify-center gap-1.5 text-ink-muted hover:text-accent transition-all cursor-pointer"
                        >
                          <Plus className="w-5 h-5" />
                          <span className="text-xs font-medium">添加服务</span>
                        </button>
                      )}
                    </div>
                  )}
                </section>
              );
            })
          )}
        </div>
      </div>

      {/* Collapsible Live Log Drawer */}
      {logDrawerOpen && (
        <div className="shrink-0 h-56 sm:h-64 border-t border-hairline bg-[#0f172a] text-slate-200 flex flex-col">
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-b border-slate-700/80 bg-[#0b1220]">
            <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto">
              <Terminal className="w-3.5 h-3.5 text-emerald-400 shrink-0 mr-1" />
              {allServices.map((item) => {
                const selected = item.serviceKey === activeLogKey;
                const st = runtimeMap[item.serviceKey]?.status;
                return (
                  <button
                    key={`logtab:${item.serviceKey}`}
                    type="button"
                    onClick={() => void openLogsForService(item.serviceKey)}
                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] whitespace-nowrap transition-colors cursor-pointer ${
                      selected
                        ? 'bg-slate-700/90 text-white font-medium'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/70'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        st === 'running'
                          ? 'bg-emerald-400'
                          : st === 'failed'
                          ? 'bg-rose-400'
                          : st === 'starting'
                          ? 'bg-amber-400 animate-pulse'
                          : 'bg-slate-500'
                      }`}
                    />
                    {item.service.name}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <input
                type="text"
                value={logFilter}
                onChange={(e) => setLogFilter(e.target.value)}
                placeholder="过滤日志..."
                className="w-28 sm:w-36 px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-[11px] text-slate-200 placeholder:text-slate-500 outline-none focus:border-sky-500"
              />
              <button
                type="button"
                onClick={() => setAutoScrollLogs((v) => !v)}
                className={`px-2 py-0.5 rounded text-[11px] border transition-colors cursor-pointer ${
                  autoScrollLogs
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-700 text-slate-400 hover:text-slate-200'
                }`}
                title="自动滚动到底部"
              >
                跟随
              </button>
              <button
                type="button"
                onClick={() => void handleCopyLogs()}
                className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                title="复制当前日志"
              >
                {copiedLogs ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => void handleClearActiveLogs()}
                className="p-1 rounded text-slate-400 hover:text-rose-300 hover:bg-slate-800 cursor-pointer"
                title="清空当前服务日志"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setLogDrawerOpen(false)}
                className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                title="收起日志面板"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div
            ref={logContainerRef}
            className="flex-1 min-h-0 overflow-y-auto px-3 py-2 font-mono text-[11.5px] leading-5 select-text"
          >
            {visibleLogs.length === 0 ? (
              <div className="h-full flex items-center justify-center text-slate-500 text-xs">
                {activeLogItem
                  ? runtimeMap[activeLogItem.serviceKey]?.status === 'external-running'
                    ? '该服务由外部终端启动，MarkLite 无法接管其标准输出日志'
                    : '暂无日志输出'
                  : '点击任意服务卡片的「日志」图标查看实时输出'}
              </div>
            ) : (
              visibleLogs.map((line) => (
                <div
                  key={line.seq}
                  className={`flex gap-2 whitespace-pre-wrap break-all ${
                    line.stream === 'stderr'
                      ? 'text-rose-300'
                      : line.stream === 'system'
                      ? 'text-sky-300'
                      : 'text-slate-200'
                  }`}
                >
                  <span className="text-slate-500 shrink-0 select-none">
                    {formatLogTime(line.timestamp)}
                  </span>
                  <span>{line.text}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Scan Directory Import Preview Modal */}
      {scanModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[2px] p-4">
          <div className="w-full max-w-lg rounded-2xl bg-surface border border-hairline shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-hairline flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-accent" />
                <h4 className="text-sm font-semibold text-ink">
                  扫描结果：{scanModal.project.name}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setScanModal(null)}
                className="p-1 rounded-md text-ink-muted hover:text-ink hover:bg-hover cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="px-5 py-4 space-y-3 text-xs">
              <div className="font-mono text-[11px] text-ink-muted truncate">
                {scanModal.project.rootDir}
              </div>
              <div className="max-h-64 overflow-y-auto rounded-xl border border-hairline bg-subtle/50 divide-y divide-hairline">
                {scanModal.project.services.map((svc, idx) => (
                  <label
                    key={`${svc.cwd}:${idx}`}
                    className="flex items-start gap-2.5 px-3.5 py-2.5 cursor-pointer hover:bg-hover/60"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(scanModal.selectedIndices[idx])}
                      onChange={(e) =>
                        setScanModal({
                          ...scanModal,
                          selectedIndices: {
                            ...scanModal.selectedIndices,
                            [idx]: e.target.checked,
                          },
                        })
                      }
                      className="mt-0.5 rounded border-hairline"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-ink">{svc.name}</span>
                        <span className="px-1.5 py-0.5 rounded text-[10px] bg-surface border border-hairline text-ink-muted">
                          {svc.kind === 'miniapp'
                            ? '小程序 + 微信预设'
                            : svc.kind === 'backend'
                            ? '后端'
                            : '前端'}
                        </span>
                        {svc.port && (
                          <span className="font-mono text-[10px] text-accent">
                            :{svc.port}
                          </span>
                        )}
                        {svc.profiles.length > 0 && (
                          <span className="text-[10px] text-emerald-600 dark:text-emerald-400">
                            {svc.profiles.length} 套环境
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-[11px] text-ink-muted truncate mt-0.5">
                        {svc.cwd} $ {svc.command}
                      </div>
                    </div>
                  </label>
                ))}
              </div>
              <label className="inline-flex items-center gap-2 text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={scanModal.linkFrontendToBackend}
                  onChange={(e) =>
                    setScanModal({
                      ...scanModal,
                      linkFrontendToBackend: e.target.checked,
                    })
                  }
                  className="rounded border-hairline"
                />
                <span>自动让前端/小程序依赖后端（启动全部时先等后端就绪）</span>
              </label>
            </div>
            <div className="px-5 py-3 border-t border-hairline flex justify-end gap-2 bg-subtle/40">
              <button
                type="button"
                onClick={() => setScanModal(null)}
                className="px-3 py-1.5 rounded-lg text-xs border border-hairline bg-surface text-ink-secondary hover:text-ink cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleConfirmImportScanned}
                className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-accent text-accent-fg hover:opacity-90 cursor-pointer"
              >
                确认导入
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Preset Create/Edit Modal */}
      {presetModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[2px] p-4">
          <div className="w-full max-w-md rounded-2xl bg-surface border border-hairline shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-hairline flex items-center justify-between">
              <h4 className="text-sm font-semibold text-ink">
                {presetModal.mode === 'create' ? '新建联调场景' : '编辑联调场景'}
              </h4>
              <button
                type="button"
                onClick={() => setPresetModal(null)}
                className="p-1 rounded-md text-ink-muted hover:text-ink hover:bg-hover cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="px-5 py-4 space-y-3 text-xs">
              <div>
                <label className="block mb-1.5 font-medium text-ink">场景名称</label>
                <input
                  type="text"
                  autoFocus
                  value={presetModal.name}
                  onChange={(e) =>
                    setPresetModal({ ...presetModal, name: e.target.value })
                  }
                  placeholder="例如：Booking 全栈联调"
                  className="w-full px-3 py-2 rounded-lg bg-subtle/60 border border-hairline text-ink outline-none focus:bg-surface focus:border-accent"
                />
              </div>
              <div>
                <label className="block mb-1.5 font-medium text-ink">
                  勾选包含的服务（启动时自动按依赖顺序）
                </label>
                <div className="max-h-56 overflow-y-auto rounded-xl border border-hairline bg-subtle/50 divide-y divide-hairline">
                  {allServices.map((item) => {
                    const checked = presetModal.serviceRefs.includes(item.refKey);
                    return (
                      <label
                        key={item.refKey}
                        className="flex items-center gap-2 px-3 py-2 cursor-pointer hover:bg-hover/60"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? [...presetModal.serviceRefs, item.refKey]
                              : presetModal.serviceRefs.filter((r) => r !== item.refKey);
                            setPresetModal({ ...presetModal, serviceRefs: next });
                          }}
                          className="rounded border-hairline"
                        />
                        <span className="text-ink-muted">{item.project.name} ·</span>
                        <span className="font-medium text-ink">{item.service.name}</span>
                        {item.effectivePort && (
                          <span className="ml-auto font-mono text-[10px] text-ink-muted">
                            :{item.effectivePort}
                          </span>
                        )}
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
            <div className="px-5 py-3 border-t border-hairline flex items-center justify-between gap-2 bg-subtle/40">
              {presetModal.mode === 'edit' && presetModal.presetId ? (
                <button
                  type="button"
                  onClick={() => {
                    const target = presets.find((p) => p.id === presetModal.presetId);
                    if (target) handleDeletePreset(target);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  删除场景
                </button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPresetModal(null)}
                  className="px-3 py-1.5 rounded-lg text-xs border border-hairline bg-surface text-ink-secondary hover:text-ink cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={handleSavePresetModal}
                  disabled={!presetModal.name.trim() || presetModal.serviceRefs.length === 0}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-accent text-accent-fg hover:opacity-90 disabled:opacity-40 cursor-pointer"
                >
                  保存
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Trust Confirmation Modal */}
      {pendingTrustAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[2px] p-4">
          <div className="w-full max-w-lg rounded-2xl bg-surface border border-hairline shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-hairline flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
              <h4 className="text-sm font-semibold text-ink">首次启动确认</h4>
            </div>
            <div className="px-5 py-4 space-y-3 text-xs text-ink-secondary">
              <p>
                即将执行此{' '}
                <code className="px-1.5 py-0.5 rounded bg-subtle text-ink font-mono">
                  .launch
                </code>{' '}
                文件中配置的本地命令
                {pendingTrustAction.reason ? `（${pendingTrustAction.reason}）` : ''}。请确认目录与命令可信：
              </p>
              <div className="max-h-52 overflow-y-auto rounded-xl border border-hairline bg-subtle/70 divide-y divide-hairline">
                {pendingTrustAction.items.map((item) => (
                  <div key={item.serviceKey} className="px-3.5 py-2.5 font-mono text-[11px]">
                    <div className="font-sans font-semibold text-ink mb-0.5">
                      {item.project.name} · {item.service.name}
                      {item.effectivePort ? ` (:${item.effectivePort})` : ''}
                    </div>
                    <div className="text-ink-muted truncate">
                      目录: {item.cwd || '(未指定)'}
                    </div>
                    <div className="text-ink break-all">
                      命令: {item.effectiveCommand}
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-ink-muted">
                点击「信任并启动」后，MarkLite 会记住此配置文件路径，后续点击将直接启动。
              </p>
            </div>
            <div className="px-5 py-3 border-t border-hairline flex justify-end gap-2 bg-subtle/40">
              <button
                type="button"
                onClick={() => setPendingTrustAction(null)}
                className="px-3 py-1.5 rounded-lg text-xs border border-hairline bg-surface text-ink-secondary hover:text-ink hover:bg-hover cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={confirmTrustAndStart}
                className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-accent text-accent-fg hover:opacity-90 cursor-pointer"
              >
                信任并启动
              </button>
            </div>
          </div>
        </div>
      )}

      {/* External Stop Confirm Modal */}
      {pendingExternalStop && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[2px] p-4">
          <div className="w-full max-w-md rounded-2xl bg-surface border border-hairline shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-hairline flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
              <h4 className="text-sm font-semibold text-ink">停止外部进程确认</h4>
            </div>
            <div className="px-5 py-4 text-xs text-ink-secondary leading-5">
              「<strong className="text-ink">{pendingExternalStop.service.name}</strong>」
              当前并非由 MarkLite 启动，而是检测到端口{' '}
              <code className="px-1.5 py-0.5 rounded bg-subtle text-ink font-mono">
                {runtimeMap[pendingExternalStop.serviceKey]?.port ||
                  pendingExternalStop.effectivePort}
              </code>{' '}
              已被外部进程
              {runtimeMap[pendingExternalStop.serviceKey]?.processName
                ? ` ${runtimeMap[pendingExternalStop.serviceKey]?.processName} `
                : ' '}
              占用
              {runtimeMap[pendingExternalStop.serviceKey]?.pid
                ? `（PID ${runtimeMap[pendingExternalStop.serviceKey]?.pid}）`
                : ''}
              。确定要强制结束该进程吗？
            </div>
            <div className="px-5 py-3 border-t border-hairline flex justify-end gap-2 bg-subtle/40">
              <button
                type="button"
                onClick={() => setPendingExternalStop(null)}
                className="px-3 py-1.5 rounded-lg text-xs border border-hairline bg-surface text-ink-secondary hover:text-ink hover:bg-hover cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = pendingExternalStop;
                  setPendingExternalStop(null);
                  void performStop(target);
                }}
                className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-rose-600 text-white hover:bg-rose-500 cursor-pointer"
              >
                强制停止
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Project Create/Edit Modal */}
      {projectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[2px] p-4">
          <div className="w-full max-w-md rounded-2xl bg-surface border border-hairline shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-hairline flex items-center justify-between">
              <h4 className="text-sm font-semibold text-ink">
                {projectModal.mode === 'create' ? '新建项目分组' : '编辑项目分组'}
              </h4>
              <button
                type="button"
                onClick={() => setProjectModal(null)}
                className="p-1 rounded-md text-ink-muted hover:text-ink hover:bg-hover cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="px-5 py-4 space-y-3 text-xs">
              <div>
                <label className="block mb-1.5 font-medium text-ink">项目名称</label>
                <input
                  type="text"
                  autoFocus
                  value={projectModal.name}
                  onChange={(e) =>
                    setProjectModal({ ...projectModal, name: e.target.value })
                  }
                  placeholder="例如：yeshe.booking"
                  className="w-full px-3 py-2 rounded-lg bg-subtle/60 border border-hairline text-ink outline-none focus:bg-surface focus:border-accent"
                />
              </div>
              <div>
                <label className="block mb-1.5 font-medium text-ink">
                  根目录（可选）
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={projectModal.rootDir}
                    onChange={(e) =>
                      setProjectModal({ ...projectModal, rootDir: e.target.value })
                    }
                    placeholder="例如：D:\projects\yeshe.booking"
                    className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-subtle/60 border border-hairline text-ink font-mono outline-none focus:bg-surface focus:border-accent"
                  />
                  {isNative && (
                    <button
                      type="button"
                      onClick={async () => {
                        const dir = await pickLaunchDirectoryNative(
                          '选择项目根目录',
                          projectModal.rootDir || undefined
                        );
                        if (dir) {
                          const inferredName =
                            projectModal.name.trim() ||
                            dir.split(/[\\/]+/).filter(Boolean).pop() ||
                            '';
                          setProjectModal({
                            ...projectModal,
                            rootDir: dir,
                            name: inferredName,
                          });
                        }
                      }}
                      className="shrink-0 inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-hairline bg-surface text-ink hover:bg-hover cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      选择
                    </button>
                  )}
                </div>
              </div>
            </div>
            <div className="px-5 py-3 border-t border-hairline flex justify-end gap-2 bg-subtle/40">
              <button
                type="button"
                onClick={() => setProjectModal(null)}
                className="px-3 py-1.5 rounded-lg text-xs border border-hairline bg-surface text-ink-secondary hover:text-ink hover:bg-hover cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleSaveProjectModal}
                disabled={!projectModal.name.trim()}
                className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-accent text-accent-fg hover:opacity-90 disabled:opacity-40 cursor-pointer"
              >
                保存
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Service Create/Edit Modal */}
      {serviceModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[2px] p-4">
          <div className="w-full max-w-lg rounded-2xl bg-surface border border-hairline shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-hairline flex items-center justify-between">
              <h4 className="text-sm font-semibold text-ink">
                {serviceModal.mode === 'create' ? '添加服务' : '编辑服务'}
              </h4>
              <button
                type="button"
                onClick={() => setServiceModal(null)}
                className="p-1 rounded-md text-ink-muted hover:text-ink hover:bg-hover cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="px-5 py-4 space-y-3 text-xs max-h-[72vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block mb-1.5 font-medium text-ink">
                    服务名称 *
                  </label>
                  <input
                    type="text"
                    autoFocus
                    value={serviceModal.name}
                    onChange={(e) =>
                      setServiceModal({ ...serviceModal, name: e.target.value })
                    }
                    placeholder="例如：Frontend Web"
                    className="w-full px-3 py-2 rounded-lg bg-subtle/60 border border-hairline text-ink outline-none focus:bg-surface focus:border-accent"
                  />
                </div>
                <div>
                  <label className="block mb-1.5 font-medium text-ink">
                    监听端口（可选）
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    value={serviceModal.port}
                    onChange={(e) =>
                      setServiceModal({ ...serviceModal, port: e.target.value })
                    }
                    placeholder="例如：5173"
                    className="w-full px-3 py-2 rounded-lg bg-subtle/60 border border-hairline text-ink font-mono outline-none focus:bg-surface focus:border-accent"
                  />
                </div>
              </div>

              <div>
                <label className="block mb-1.5 font-medium text-ink">
                  默认启动命令 *
                </label>
                <input
                  type="text"
                  value={serviceModal.command}
                  onChange={(e) =>
                    setServiceModal({ ...serviceModal, command: e.target.value })
                  }
                  placeholder="例如：pnpm dev 或 npm run start"
                  className="w-full px-3 py-2 rounded-lg bg-subtle/60 border border-hairline text-ink font-mono outline-none focus:bg-surface focus:border-accent"
                />
              </div>

              <div>
                <label className="block mb-1.5 font-medium text-ink">
                  工作目录 cwd（相对项目根目录或绝对路径）
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={serviceModal.cwd}
                    onChange={(e) =>
                      setServiceModal({ ...serviceModal, cwd: e.target.value })
                    }
                    placeholder="留空则使用项目根目录，如 apps/web"
                    className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-subtle/60 border border-hairline text-ink font-mono outline-none focus:bg-surface focus:border-accent"
                  />
                  {isNative && (
                    <button
                      type="button"
                      onClick={async () => {
                        const parentProj = config.projects.find(
                          (p) => p.id === serviceModal.projectId
                        );
                        const dir = await pickLaunchDirectoryNative(
                          '选择服务工作目录',
                          parentProj?.rootDir || undefined
                        );
                        if (dir) {
                          setServiceModal({ ...serviceModal, cwd: dir });
                        }
                      }}
                      className="shrink-0 inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-hairline bg-surface text-ink hover:bg-hover cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      选择
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="block mb-1.5 font-medium text-ink">
                  访问 URL（可选，默认按端口推导 localhost）
                </label>
                <input
                  type="text"
                  value={serviceModal.url}
                  onChange={(e) =>
                    setServiceModal({ ...serviceModal, url: e.target.value })
                  }
                  placeholder="http://localhost:5173"
                  className="w-full px-3 py-2 rounded-lg bg-subtle/60 border border-hairline text-ink font-mono outline-none focus:bg-surface focus:border-accent"
                />
              </div>

              <div>
                <label className="block mb-1.5 font-medium text-ink">
                  环境变量（可选，每行 KEY=VALUE）
                </label>
                <textarea
                  rows={2}
                  value={serviceModal.envText}
                  onChange={(e) =>
                    setServiceModal({ ...serviceModal, envText: e.target.value })
                  }
                  placeholder={'NODE_ENV=development\nPORT=5173'}
                  className="w-full px-3 py-2 rounded-lg bg-subtle/60 border border-hairline text-ink font-mono outline-none focus:bg-surface focus:border-accent resize-y"
                />
              </div>

              <label className="inline-flex items-center gap-2 cursor-pointer text-ink">
                <input
                  type="checkbox"
                  checked={serviceModal.autoOpen}
                  onChange={(e) =>
                    setServiceModal({
                      ...serviceModal,
                      autoOpen: e.target.checked,
                    })
                  }
                  className="rounded border-hairline"
                />
                <span>就绪后自动在浏览器打开 URL</span>
              </label>

              {/* Dependency Selector (dependsOn) */}
              {(() => {
                const parentProj = config.projects.find(
                  (p) => p.id === serviceModal.projectId
                );
                const peers = (parentProj?.services || []).filter(
                  (s) => s.id !== serviceModal.serviceId
                );
                if (peers.length === 0) return null;
                return (
                  <div className="pt-2 border-t border-hairline space-y-1.5">
                    <span className="block font-medium text-ink">
                      启动前置依赖（批量/场景启动时先等待所选服务就绪）
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {peers.map((peer) => {
                        const checked = serviceModal.dependsOn.includes(peer.id);
                        return (
                          <label
                            key={peer.id}
                            className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-subtle/70 border border-hairline text-ink-secondary cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                const next = e.target.checked
                                  ? [...serviceModal.dependsOn, peer.id]
                                  : serviceModal.dependsOn.filter((d) => d !== peer.id);
                                setServiceModal({ ...serviceModal, dependsOn: next });
                              }}
                              className="rounded border-hairline"
                            />
                            <span>{peer.name}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* Environment Profiles Editor */}
              <div className="pt-2 border-t border-hairline space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-ink">
                    多环境切换（可选，如 local / dev / release）
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setServiceModal({
                        ...serviceModal,
                        profiles: [
                          ...serviceModal.profiles,
                          {
                            id: `env-${Date.now().toString(36)}`,
                            label: '',
                            command: serviceModal.command || '',
                          },
                        ],
                      })
                    }
                    className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-subtle text-ink-secondary hover:text-ink hover:bg-hover cursor-pointer"
                  >
                    + 添加环境
                  </button>
                </div>
                {serviceModal.profiles.length > 0 && (
                  <div className="space-y-1.5">
                    {serviceModal.profiles.map((pf, idx) => (
                      <div
                        key={pf.id || idx}
                        className="flex items-center gap-1.5 p-2 rounded-lg bg-subtle/60 border border-hairline"
                      >
                        <input
                          type="text"
                          value={pf.label}
                          onChange={(e) => {
                            const next = [...serviceModal.profiles];
                            next[idx] = { ...pf, label: e.target.value };
                            setServiceModal({ ...serviceModal, profiles: next });
                          }}
                          placeholder="环境名 (dev)"
                          className="w-24 px-2 py-1 rounded-md bg-surface border border-hairline text-ink outline-none focus:border-accent"
                        />
                        <input
                          type="text"
                          value={pf.command}
                          onChange={(e) => {
                            const next = [...serviceModal.profiles];
                            next[idx] = { ...pf, command: e.target.value };
                            setServiceModal({ ...serviceModal, profiles: next });
                          }}
                          placeholder="启动命令"
                          className="flex-1 min-w-0 px-2 py-1 rounded-md bg-surface border border-hairline text-ink font-mono text-[11px] outline-none focus:border-accent"
                        />
                        <input
                          type="number"
                          value={pf.port ?? ''}
                          onChange={(e) => {
                            const n = Number.parseInt(e.target.value, 10);
                            const next = [...serviceModal.profiles];
                            next[idx] = {
                              ...pf,
                              port: Number.isFinite(n) && n > 0 ? n : undefined,
                            };
                            setServiceModal({ ...serviceModal, profiles: next });
                          }}
                          placeholder="端口"
                          className="w-18 px-2 py-1 rounded-md bg-surface border border-hairline text-ink font-mono text-[11px] outline-none focus:border-accent"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setServiceModal({
                              ...serviceModal,
                              profiles: serviceModal.profiles.filter((_, i) => i !== idx),
                            })
                          }
                          className="p-1 rounded text-ink-muted hover:text-rose-600 cursor-pointer"
                          title="移除环境"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Quick Actions Editor */}
              <div className="pt-2 border-t border-hairline space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-ink">
                    快捷动作按钮（可选，如微信开发者工具）
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const parentProj = config.projects.find(
                          (p) => p.id === serviceModal.projectId
                        );
                        const resolvedDir = resolveServiceCwd(
                          parentProj || { rootDir: '' },
                          { cwd: serviceModal.cwd },
                          docFilePath
                        );
                        const presetsList = buildWechatDevToolsActions(
                          resolvedDir || serviceModal.cwd || '.'
                        );
                        setServiceModal({
                          ...serviceModal,
                          actions: [...serviceModal.actions, ...presetsList],
                        });
                      }}
                      className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
                    >
                      + 微信开发者工具预设
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setServiceModal({
                          ...serviceModal,
                          actions: [
                            ...serviceModal.actions,
                            {
                              id: `act-${Date.now().toString(36)}`,
                              label: '',
                              command: '',
                            },
                          ],
                        })
                      }
                      className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-subtle text-ink-secondary hover:text-ink hover:bg-hover cursor-pointer"
                    >
                      + 自定义动作
                    </button>
                  </div>
                </div>
                {serviceModal.actions.length > 0 && (
                  <div className="space-y-2">
                    {serviceModal.actions.map((act, idx) => (
                      <div
                        key={act.id || idx}
                        className="p-2.5 rounded-lg bg-subtle/60 border border-hairline space-y-1.5"
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={act.label}
                            onChange={(e) => {
                              const next = [...serviceModal.actions];
                              next[idx] = { ...act, label: e.target.value };
                              setServiceModal({ ...serviceModal, actions: next });
                            }}
                            placeholder="按钮名称，如：打开模拟器 (Lite)"
                            className="flex-1 px-2.5 py-1 rounded-md bg-surface border border-hairline text-ink outline-none focus:border-accent"
                          />
                          <label className="inline-flex items-center gap-1 text-[11px] text-ink-secondary whitespace-nowrap cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(act.runOnStart)}
                              onChange={(e) => {
                                const next = [...serviceModal.actions];
                                next[idx] = { ...act, runOnStart: e.target.checked };
                                setServiceModal({ ...serviceModal, actions: next });
                              }}
                              className="rounded border-hairline"
                            />
                            启动时触发
                          </label>
                          <button
                            type="button"
                            onClick={() =>
                              setServiceModal({
                                ...serviceModal,
                                actions: serviceModal.actions.filter((_, i) => i !== idx),
                              })
                            }
                            className="p-1 rounded text-ink-muted hover:text-rose-600 cursor-pointer"
                            title="移除此动作"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <input
                          type="text"
                          value={act.command}
                          onChange={(e) => {
                            const next = [...serviceModal.actions];
                            next[idx] = { ...act, command: e.target.value };
                            setServiceModal({ ...serviceModal, actions: next });
                          }}
                          placeholder="执行命令，如：wechatide -c MarkLite open_project_window ..."
                          className="w-full px-2.5 py-1 rounded-md bg-surface border border-hairline text-ink font-mono text-[11px] outline-none focus:border-accent"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="px-5 py-3 border-t border-hairline flex items-center justify-between gap-2 bg-subtle/40">
              {serviceModal.mode === 'edit' && serviceModal.serviceId ? (
                <button
                  type="button"
                  onClick={() =>
                    handleDeleteService(
                      serviceModal.projectId,
                      serviceModal.serviceId!,
                      serviceModal.name || '服务'
                    )
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  删除服务
                </button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setServiceModal(null)}
                  className="px-3 py-1.5 rounded-lg text-xs border border-hairline bg-surface text-ink-secondary hover:text-ink hover:bg-hover cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={handleSaveServiceModal}
                  disabled={!serviceModal.name.trim() || !serviceModal.command.trim()}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-accent text-accent-fg hover:opacity-90 disabled:opacity-40 cursor-pointer"
                >
                  保存
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Git Branch Switcher Modal */}
      {branchModal && (() => {
        const isBranchBusy = Boolean(
          branchModal.fetching || branchModal.pulling || branchModal.switchingBranch
        );
        const localBranches = branchModal.data?.branches || [];
        const remoteBranches = branchModal.data?.remoteBranches || [];
        const localBranchSet = new Set(localBranches);
        const q = branchModal.query.trim().toLowerCase();
        const filteredLocal = localBranches.filter(
          (b) => !q || b.toLowerCase().includes(q)
        );
        const filteredRemote = remoteBranches.filter(
          (b) => !q || b.toLowerCase().includes(q)
        );
        const splitRemoteName = (full: string) => {
          const idx = full.indexOf('/');
          if (idx <= 0) return { remote: '', shortName: full };
          return { remote: full.slice(0, idx), shortName: full.slice(idx + 1) };
        };

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[2px] p-4"
            onClick={() => !isBranchBusy && setBranchModal(null)}
          >
            <div
              className="w-full max-w-lg rounded-2xl bg-surface border border-hairline shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && !isBranchBusy) {
                  setBranchModal(null);
                }
              }}
            >
              <div className="px-5 py-3.5 border-b border-hairline flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <GitBranch className="w-4 h-4 text-violet-500 shrink-0" />
                  <h4 className="text-sm font-semibold text-ink truncate">
                    切换分支 · {branchModal.title}
                  </h4>
                </div>
                <button
                  type="button"
                  disabled={isBranchBusy}
                  onClick={() => setBranchModal(null)}
                  className="p-1 rounded-md text-ink-muted hover:text-ink hover:bg-hover disabled:opacity-40 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="px-5 py-3.5 space-y-3 text-xs">
                {branchModal.data && (
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-ink-muted shrink-0">当前:</span>
                      <code className="px-1.5 py-0.5 rounded bg-violet-500/10 text-violet-700 dark:text-violet-300 font-mono text-[11px] truncate max-w-[210px]">
                        {branchModal.data.currentBranch || '未知'}
                      </code>
                      {branchModal.data.currentBranch && (
                        <button
                          type="button"
                          onClick={() =>
                            handleCopyBranchName(branchModal.data!.currentBranch!)
                          }
                          className="p-1 rounded text-ink-muted hover:text-ink hover:bg-hover cursor-pointer"
                          title="复制当前分支名"
                        >
                          <Copy className="w-3 h-3" />
                        </button>
                      )}
                      {branchModal.data.dirtyCount > 0 && (
                        <span
                          className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/20"
                          title="工作区存在已跟踪文件的未提交改动，若与目标分支冲突 Git 将自动阻止切换以保护改动"
                        >
                          <AlertTriangle className="w-3 h-3" />
                          {branchModal.data.dirtyCount} 处未提交
                        </span>
                      )}
                    </div>
                    {!branchModal.data.detached && (
                      <button
                        type="button"
                        disabled={isBranchBusy}
                        onClick={() => void handlePullCurrentBranch()}
                        className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md border border-hairline bg-subtle/60 text-ink hover:bg-hover disabled:opacity-50 cursor-pointer text-[11px]"
                        title="执行 git pull --ff-only 拉取当前分支最新代码"
                      >
                        {branchModal.pulling ? (
                          <RefreshCw className="w-3 h-3 animate-spin" />
                        ) : (
                          <Download className="w-3 h-3" />
                        )}
                        <span>{branchModal.pulling ? '拉取中...' : '拉取更新'}</span>
                      </button>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center rounded-lg bg-subtle/80 border border-hairline p-0.5">
                    <button
                      type="button"
                      onClick={() =>
                        setBranchModal((prev) =>
                          prev ? { ...prev, tab: 'local' } : prev
                        )
                      }
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                        branchModal.tab === 'local'
                          ? 'bg-surface text-ink shadow-xs'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      本地分支 ({localBranches.length})
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setBranchModal((prev) =>
                          prev ? { ...prev, tab: 'remote' } : prev
                        )
                      }
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                        branchModal.tab === 'remote'
                          ? 'bg-surface text-ink shadow-xs'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      远程分支 ({remoteBranches.length})
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={branchModal.loading || isBranchBusy}
                    onClick={() => void handleFetchRemotes()}
                    className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-hairline bg-subtle/60 text-ink hover:bg-hover disabled:opacity-50 cursor-pointer text-[11px]"
                    title="执行 git fetch --all --prune 同步远端最新分支列表"
                  >
                    {branchModal.fetching ? (
                      <RefreshCw className="w-3 h-3 animate-spin" />
                    ) : (
                      <CloudDownload className="w-3 h-3" />
                    )}
                    <span>{branchModal.fetching ? '同步中...' : '同步远程'}</span>
                  </button>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    autoFocus
                    value={branchModal.query}
                    onChange={(e) =>
                      setBranchModal({ ...branchModal, query: e.target.value })
                    }
                    placeholder={
                      branchModal.tab === 'local'
                        ? '搜索本地分支...'
                        : '搜索远程分支（如 origin/feat/...）...'
                    }
                    className="w-full h-8 pl-8 pr-7 text-xs rounded-lg bg-subtle/70 border border-hairline text-ink placeholder:text-ink-muted/75 outline-none focus:bg-surface focus:border-accent"
                  />
                  {branchModal.query && (
                    <button
                      type="button"
                      onClick={() => setBranchModal({ ...branchModal, query: '' })}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {branchModal.error && (
                  <div className="px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/25 text-[11px] text-rose-700 dark:text-rose-300 whitespace-pre-wrap break-all max-h-28 overflow-y-auto">
                    {branchModal.error}
                  </div>
                )}

                {branchModal.notice && !branchModal.error && (
                  <div className="px-3 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-[11px] text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{branchModal.notice}</span>
                  </div>
                )}

                <div className="max-h-64 overflow-y-auto rounded-xl border border-hairline bg-subtle/45 divide-y divide-hairline/70">
                  {branchModal.loading ? (
                    <div className="py-8 flex items-center justify-center gap-2 text-ink-muted">
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>正在读取分支列表...</span>
                    </div>
                  ) : branchModal.tab === 'local' ? (
                    filteredLocal.length === 0 ? (
                      <div className="py-8 px-4 text-center text-ink-muted space-y-2">
                        <div>未找到匹配的本地分支</div>
                        {q && filteredRemote.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setBranchModal((prev) =>
                                prev ? { ...prev, tab: 'remote' } : prev
                              )
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-violet-500/10 text-violet-700 dark:text-violet-300 hover:bg-violet-500/15 cursor-pointer text-[11px]"
                          >
                            <Globe className="w-3 h-3" />
                            <span>
                              远程分支中有 {filteredRemote.length} 个匹配，点击查看
                            </span>
                          </button>
                        )}
                      </div>
                    ) : (
                      filteredLocal.map((b) => {
                        const isCurrent =
                          !branchModal.data?.detached &&
                          branchModal.data?.currentBranch === b;
                        const isSwitchingThis = branchModal.switchingBranch === b;
                        return (
                          <button
                            key={b}
                            type="button"
                            disabled={isCurrent || isBranchBusy}
                            onClick={() => void handleCheckoutBranch(b, false)}
                            className={`w-full px-3.5 py-2 flex items-center justify-between gap-2 text-left transition-colors ${
                              isCurrent
                                ? 'bg-violet-500/8 text-violet-700 dark:text-violet-300 cursor-default'
                                : 'text-ink hover:bg-hover disabled:opacity-50 cursor-pointer'
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0 font-mono text-[11.5px]">
                              <GitBranch className="w-3 h-3 shrink-0 opacity-70" />
                              <span className="truncate">{b}</span>
                            </span>
                            {isSwitchingThis ? (
                              <span className="shrink-0 inline-flex items-center gap-1 text-[10.5px] text-accent">
                                <RefreshCw className="w-3 h-3 animate-spin" />
                                切换中
                              </span>
                            ) : isCurrent ? (
                              <Check className="w-3.5 h-3.5 shrink-0 text-violet-600 dark:text-violet-400" />
                            ) : (
                              <span className="shrink-0 text-[10.5px] text-ink-muted">
                                切换
                              </span>
                            )}
                          </button>
                        );
                      })
                    )
                  ) : filteredRemote.length === 0 ? (
                    <div className="py-8 px-4 text-center text-ink-muted space-y-2">
                      <div>
                        {q
                          ? '未找到匹配的远程分支'
                          : '暂无已缓存的远程分支，点击「同步远程」从远端拉取'}
                      </div>
                      <button
                        type="button"
                        disabled={isBranchBusy}
                        onClick={() => void handleFetchRemotes()}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-hairline bg-surface text-ink hover:bg-hover disabled:opacity-50 cursor-pointer text-[11px]"
                      >
                        <CloudDownload className="w-3 h-3" />
                        <span>立即同步远程分支</span>
                      </button>
                    </div>
                  ) : (
                    filteredRemote.map((rb) => {
                      const { remote, shortName } = splitRemoteName(rb);
                      const isCurrent =
                        !branchModal.data?.detached &&
                        branchModal.data?.currentBranch === shortName;
                      const hasLocal = localBranchSet.has(shortName);
                      const isSwitchingThis = branchModal.switchingBranch === rb;
                      return (
                        <button
                          key={rb}
                          type="button"
                          disabled={isCurrent || isBranchBusy}
                          onClick={() => void handleCheckoutBranch(rb, true)}
                          className={`w-full px-3.5 py-2 flex items-center justify-between gap-2 text-left transition-colors ${
                            isCurrent
                              ? 'bg-violet-500/8 text-violet-700 dark:text-violet-300 cursor-default'
                              : 'text-ink hover:bg-hover disabled:opacity-50 cursor-pointer'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0 font-mono text-[11.5px]">
                            <Globe className="w-3 h-3 shrink-0 opacity-70" />
                            <span className="truncate">
                              {remote && (
                                <span className="text-ink-muted">{remote}/</span>
                              )}
                              <span>{shortName}</span>
                            </span>
                          </span>
                          {isSwitchingThis ? (
                            <span className="shrink-0 inline-flex items-center gap-1 text-[10.5px] text-accent">
                              <RefreshCw className="w-3 h-3 animate-spin" />
                              拉取切换中
                            </span>
                          ) : isCurrent ? (
                            <span className="shrink-0 inline-flex items-center gap-1 text-[10.5px] text-violet-600 dark:text-violet-400">
                              <Check className="w-3.5 h-3.5" />
                              当前
                            </span>
                          ) : hasLocal ? (
                            <span className="shrink-0 text-[10.5px] text-ink-muted">
                              已有本地 · 切换
                            </span>
                          ) : (
                            <span className="shrink-0 text-[10.5px] text-sky-600 dark:text-sky-400">
                              拉取并切换
                            </span>
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

export default LaunchBoardViewer;

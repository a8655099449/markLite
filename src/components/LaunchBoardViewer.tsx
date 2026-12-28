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
  Code2,
  Copy,
  ExternalLink,
  FolderOpen,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Square,
  Terminal,
  Trash2,
  X,
} from './ThemedIcons';
import {
  buildServiceRuntimeKey,
  formatUptimeLabel,
  normalizeLaunchId,
  parseLaunchConfig,
  resolveEffectiveServiceUrl,
  resolveServiceCwd,
  serializeLaunchConfig,
  type LaunchConfig,
  type LaunchLogLine,
  type LaunchProjectConfig,
  type LaunchRuntimeStatus,
  type LaunchServiceConfig,
  type LaunchServiceRuntimeState,
} from '../utils/launchCodec';
import {
  isTauriNativeClient,
  launchClearLogsNative,
  launchGetLogsNative,
  launchGetSnapshotNative,
  launchRestartServiceNative,
  launchStartServiceNative,
  launchStopServiceNative,
  openExternalUrlNative,
  pickLaunchDirectoryNative,
  revealLocalFileInFolder,
  subscribeLaunchLogEvents,
  subscribeLaunchStateEvents,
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
  project: LaunchProjectConfig;
  service: LaunchServiceConfig;
  serviceKey: string;
  cwd: string;
}

const TRUST_STORAGE_KEY = 'marklite.launch.trusted.v1';
const MAX_UI_LOG_LINES = 1500;

function PlayGlyph({ className = 'w-3.5 h-3.5' }: { className?: string }) {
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
    // ignore storage quota errors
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

function getStatusMeta(status: LaunchRuntimeStatus | undefined): {
  label: string;
  dotClass: string;
  badgeClass: string;
} {
  switch (status) {
    case 'running':
      return {
        label: '运行中',
        dotClass: 'bg-emerald-500 shadow-[0_0_0_3px_rgba(16,185,129,0.18)]',
        badgeClass: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10',
      };
    case 'external-running':
      return {
        label: '外部运行中',
        dotClass: 'bg-sky-500 shadow-[0_0_0_3px_rgba(14,165,233,0.18)]',
        badgeClass: 'text-sky-600 dark:text-sky-400 bg-sky-500/10',
      };
    case 'starting':
      return {
        label: '启动中',
        dotClass: 'bg-amber-500 animate-pulse',
        badgeClass: 'text-amber-600 dark:text-amber-400 bg-amber-500/10',
      };
    case 'stopping':
      return {
        label: '停止中',
        dotClass: 'bg-amber-500 animate-pulse',
        badgeClass: 'text-amber-600 dark:text-amber-400 bg-amber-500/10',
      };
    case 'failed':
      return {
        label: '启动失败',
        dotClass: 'bg-rose-500',
        badgeClass: 'text-rose-600 dark:text-rose-400 bg-rose-500/10',
      };
    case 'stopped':
    default:
      return {
        label: '未启动',
        dotClass: 'bg-[var(--app-muted)]/45',
        badgeClass: 'text-[var(--app-muted)] bg-[var(--app-hover)]',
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
  const [refreshing, setRefreshing] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [collapsedProjectIds, setCollapsedProjectIds] = useState<Record<string, boolean>>({});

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
    reason?: string;
  } | null>(null);
  const [pendingExternalStop, setPendingExternalStop] = useState<FlattenedService | null>(null);

  // Title inline editing
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(config.title);
  useEffect(() => {
    setTitleDraft(config.title);
  }, [config.title]);

  // Project / Service modal editing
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
  } | null>(null);

  const allServices = useMemo<FlattenedService[]>(() => {
    const out: FlattenedService[] = [];
    for (const project of config.projects) {
      for (const service of project.services) {
        out.push({
          project,
          service,
          serviceKey: buildServiceRuntimeKey(project, service, docFilePath),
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

  const queriesRef = useRef(allServices);
  queriesRef.current = allServices;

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
            port: item.service.port ?? null,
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

  // Subscribe to Tauri runtime state & log events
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
          const url = resolveEffectiveServiceUrl(item.service, st);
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
        const seenLastSeq = existing.length > 0 ? existing[existing.length - 1].seq : 0;
        const fresh = batch.lines.filter((l) => l.seq > seenLastSeq);
        if (fresh.length === 0) return prev;
        const merged = existing.concat(fresh);
        const trimmed =
          merged.length > MAX_UI_LOG_LINES
            ? merged.slice(merged.length - MAX_UI_LOG_LINES)
            : merged;
        return { ...prev, [batch.serviceKey]: trimmed };
      });
    });

    const pollTimer = window.setInterval(() => {
      void refreshSnapshots(true);
    }, 3500);

    return () => {
      unsubState();
      unsubLogs();
      window.clearInterval(pollTimer);
    };
  }, [isNative, refreshSnapshots]);

  // Trigger a fresh snapshot when service definitions change
  const queryFingerprint = useMemo(
    () =>
      allServices
        .map((s) => `${s.serviceKey}@${s.service.port ?? ''}`)
        .join('|'),
    [allServices]
  );

  useEffect(() => {
    if (!isNative || !queryFingerprint) return;
    void refreshSnapshots(true);
  }, [isNative, queryFingerprint, refreshSnapshots]);

  // Tick uptime clock every second only when at least one managed service is running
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

  // Auto-scroll log container when new lines arrive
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
      setLogsByKey((prev) => ({
        ...prev,
        [serviceKey]: lines,
      }));
    },
    [isNative]
  );

  const runStartBatch = useCallback(
    async (items: FlattenedService[]) => {
      if (!isNative) {
        onNotify?.('当前处于网页预览模式，请在桌面客户端中启动服务');
        return;
      }
      const toLaunch = items.filter((item) => {
        const st = runtimeMap[item.serviceKey]?.status;
        return !isServiceActiveStatus(st);
      });
      if (toLaunch.length === 0) {
        onNotify?.('所选服务已在运行中');
        return;
      }
      // Open log drawer on first launched service if starting a single service
      if (toLaunch.length === 1) {
        setActiveLogKey(toLaunch[0].serviceKey);
      }
      for (const item of toLaunch) {
        const res = await launchStartServiceNative({
          serviceKey: item.serviceKey,
          cwd: item.cwd,
          command: item.service.command,
          port: item.service.port ?? null,
          env: item.service.env,
        });
        if (!res.ok) {
          onNotify?.(`启动「${item.service.name}」失败：${res.error || '未知错误'}`);
          setRuntimeMap((prev) => ({
            ...prev,
            [item.serviceKey]: {
              serviceKey: item.serviceKey,
              status: 'failed',
              pid: null,
              port: item.service.port ?? null,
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
            onNotify?.(`「${item.service.name}」端口 ${res.state.port} 已在外部运行，已跳过重复启动`);
          }
        }
      }
    },
    [isNative, onNotify, runtimeMap]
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
    const items = pendingTrustAction.items;
    setPendingTrustAction(null);
    void runStartBatch(items);
  }, [pendingTrustAction, runStartBatch, trustKey]);

  const performStop = useCallback(
    async (item: FlattenedService) => {
      if (!isNative) return;
      const res = await launchStopServiceNative(
        item.serviceKey,
        item.service.port ?? null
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
        command: item.service.command,
        port: item.service.port ?? null,
        env: item.service.env,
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
      onNotify?.(`已重启「${item.service.name}」`);
    },
    [isNative, onNotify]
  );

  // Summary counts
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

  // Filtered projects
  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return config.projects
      .map((project) => {
        const projectMatchesQuery =
          !q ||
          project.name.toLowerCase().includes(q) ||
          project.rootDir.toLowerCase().includes(q);
        const items = project.services
          .map((service) => {
            const serviceKey = buildServiceRuntimeKey(project, service, docFilePath);
            const cwd = resolveServiceCwd(project, service, docFilePath);
            const st = runtimeMap[serviceKey]?.status;
            const isActive =
              st === 'running' || st === 'external-running' || st === 'starting';
            if (statusFilter === 'running' && !isActive) return null;
            if (statusFilter === 'stopped' && isActive) return null;
            if (q && !projectMatchesQuery) {
              const hit =
                service.name.toLowerCase().includes(q) ||
                service.command.toLowerCase().includes(q) ||
                cwd.toLowerCase().includes(q) ||
                String(service.port || '').includes(q);
              if (!hit) return null;
            }
            return { project, service, serviceKey, cwd };
          })
          .filter((x): x is FlattenedService => x !== null);

        if (statusFilter !== 'all' && items.length === 0) return null;
        if (q && !projectMatchesQuery && items.length === 0) return null;
        return { project, items };
      })
      .filter(
        (x): x is { project: LaunchProjectConfig; items: FlattenedService[] } =>
          x !== null
      );
  }, [config.projects, docFilePath, runtimeMap, searchQuery, statusFilter]);

  // Modal save handlers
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
        projects: [
          ...config.projects,
          { id, name, rootDir, services: [] },
        ],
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
          };
          return { ...p, services: [...p.services, nextSvc] };
        }
        return {
          ...p,
          services: p.services.map((s) => {
            if (s.id !== serviceModal.serviceId) return s;
            return {
              id: s.id,
              name,
              command,
              ...(cwd ? { cwd } : {}),
              ...(port ? { port } : {}),
              ...(url ? { url } : {}),
              ...(serviceModal.autoOpen ? { autoOpen: true } : {}),
              ...(env ? { env } : {}),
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

  // Visible logs in drawer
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

  return (
    <div className="flex flex-col h-full min-h-0 bg-[var(--app-bg)] text-[var(--app-ink)] select-none">
      {/* Top Toolbar */}
      <div className="shrink-0 px-5 pt-4 pb-3 border-b border-[var(--app-line)]/70 bg-[var(--app-bg)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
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
                className="px-2 py-0.5 text-lg font-semibold rounded-md bg-[var(--app-surface)] border border-[var(--app-accent)] text-[var(--app-ink)] outline-none"
              />
            ) : (
              <button
                type="button"
                onClick={() => !readOnly && setEditingTitle(true)}
                className="text-lg font-semibold tracking-tight text-[var(--app-ink)] hover:text-[var(--app-accent)] transition-colors truncate"
                title={readOnly ? config.title : '点击编辑标题'}
              >
                {config.title}
              </button>
            )}
            <span className="shrink-0 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--app-surface)] border border-[var(--app-line)] text-[var(--app-muted)]">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  counts.running > 0 ? 'bg-emerald-500' : 'bg-[var(--app-muted)]/45'
                }`}
              />
              运行中 {counts.running} / {counts.total}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex items-center rounded-lg bg-[var(--app-surface)] border border-[var(--app-line)] p-0.5 text-xs">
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
                    className={`px-2.5 py-1 rounded-md transition-colors ${
                      active
                        ? 'bg-[var(--app-bg)] text-[var(--app-ink)] font-medium shadow-sm'
                        : 'text-[var(--app-muted)] hover:text-[var(--app-ink)]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--app-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="筛选项目 / 命令 / 端口"
                className="w-40 sm:w-48 pl-7 pr-6 py-1 text-xs rounded-lg bg-[var(--app-surface)] border border-[var(--app-line)] text-[var(--app-ink)] placeholder:text-[var(--app-muted)]/70 outline-none focus:border-[var(--app-accent)]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[var(--app-muted)] hover:text-[var(--app-ink)]"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {isNative && (
              <button
                type="button"
                onClick={() => void refreshSnapshots(false)}
                disabled={refreshing}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-lg bg-[var(--app-surface)] border border-[var(--app-line)] text-[var(--app-muted)] hover:text-[var(--app-ink)] hover:bg-[var(--app-hover)] transition-colors disabled:opacity-50"
                title="刷新端口与进程状态"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">刷新</span>
              </button>
            )}

            {onSwitchToSource && (
              <button
                type="button"
                onClick={onSwitchToSource}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-lg bg-[var(--app-surface)] border border-[var(--app-line)] text-[var(--app-muted)] hover:text-[var(--app-ink)] hover:bg-[var(--app-hover)] transition-colors"
                title="切换至 JSON 源码"
              >
                <Code2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">源码</span>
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
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg bg-[var(--app-accent)] text-white hover:opacity-90 transition-opacity"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>新建项目</span>
              </button>
            )}
          </div>
        </div>

        {!isNative && (
          <div className="mt-2.5 flex items-center gap-2 px-3 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-700 dark:text-amber-300">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>当前为网页预览模式，可可视化编辑配置；一键启停本地服务与查看实时日志请在 MarkLite 桌面客户端中使用。</span>
          </div>
        )}

        {parseError && (
          <div className="mt-2.5 flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/25 text-xs text-rose-700 dark:text-rose-300">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span className="truncate">{parseError}</span>
            </div>
            {onSwitchToSource && (
              <button
                type="button"
                onClick={onSwitchToSource}
                className="shrink-0 px-2.5 py-1 rounded-md bg-rose-500/15 hover:bg-rose-500/25 font-medium transition-colors"
              >
                去源码修复
              </button>
            )}
          </div>
        )}
      </div>

      {/* Main Project List */}
      <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4">
        <div className="max-w-5xl mx-auto space-y-4">
          {filteredProjects.length === 0 ? (
            <div className="py-16 text-center rounded-xl border border-dashed border-[var(--app-line)] bg-[var(--app-surface)]/40">
              <Terminal className="w-8 h-8 mx-auto text-[var(--app-muted)]/60 mb-2.5" />
              <p className="text-sm font-medium text-[var(--app-ink)]">
                {config.projects.length === 0
                  ? '还没有配置任何项目'
                  : '没有匹配筛选条件的服务'}
              </p>
              <p className="text-xs text-[var(--app-muted)] mt-1">
                {config.projects.length === 0
                  ? '添加一个本地前后端项目目录，即可在这里一键启停并查看实时日志。'
                  : '试试切换状态筛选或清空搜索关键词。'}
              </p>
              {!readOnly && config.projects.length === 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setProjectModal({ mode: 'create', name: '', rootDir: '' })
                  }
                  className="mt-4 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[var(--app-accent)] text-white hover:opacity-90"
                >
                  <Plus className="w-3.5 h-3.5" />
                  添加第一个项目
                </button>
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
              return (
                <section
                  key={project.id}
                  className="rounded-xl border border-[var(--app-line)] bg-[var(--app-surface)]/65 overflow-hidden"
                >
                  {/* Project Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-[var(--app-line)]/60 bg-[var(--app-panel)]/50">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsedProjectIds((prev) => ({
                            ...prev,
                            [project.id]: !prev[project.id],
                          }))
                        }
                        className="p-0.5 rounded text-[var(--app-muted)] hover:text-[var(--app-ink)] hover:bg-[var(--app-hover)]"
                        aria-label={collapsed ? '展开项目' : '折叠项目'}
                      >
                        {collapsed ? (
                          <ChevronRight className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </button>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <h3 className="text-sm font-semibold text-[var(--app-ink)] truncate">
                            {project.name}
                          </h3>
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[var(--app-hover)] text-[var(--app-muted)] font-medium shrink-0">
                            {activeCount}/{project.services.length} 运行
                          </span>
                        </div>
                        {project.rootDir && (
                          <button
                            type="button"
                            onClick={() =>
                              isNative && void revealLocalFileInFolder(project.rootDir)
                            }
                            className="flex items-center gap-1 text-[11px] font-mono text-[var(--app-muted)] hover:text-[var(--app-accent)] truncate max-w-full mt-0.5"
                            title="点击在资源管理器中打开目录"
                          >
                            <FolderOpen className="w-3 h-3 shrink-0 opacity-70" />
                            <span className="truncate">{project.rootDir}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {items.length > 0 && !allActive && (
                        <button
                          type="button"
                          onClick={() =>
                            requestStartWithTrust(items, `项目「${project.name}」`)
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md bg-[var(--app-accent)]/12 text-[var(--app-accent)] hover:bg-[var(--app-accent)]/20 transition-colors"
                        >
                          <PlayGlyph className="w-3 h-3" />
                          <span>启动全部</span>
                        </button>
                      )}
                      {activeCount > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleStopProjectAll(items)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 transition-colors"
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
                              })
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded-md text-[var(--app-muted)] hover:text-[var(--app-ink)] hover:bg-[var(--app-hover)] transition-colors"
                            title="添加服务"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">服务</span>
                          </button>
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
                            className="p-1.5 rounded-md text-[var(--app-muted)] hover:text-[var(--app-ink)] hover:bg-[var(--app-hover)] transition-colors"
                            title="编辑项目"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteProject(project)}
                            className="p-1.5 rounded-md text-[var(--app-muted)] hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                            title="删除项目配置"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Service Rows */}
                  {!collapsed && (
                    <div className="divide-y divide-[var(--app-line)]/50">
                      {items.length === 0 ? (
                        <div className="px-4 py-5 flex items-center justify-between text-xs text-[var(--app-muted)]">
                          <span>尚未添加子服务（如前端 dev server、后端 API）。</span>
                          {!readOnly && (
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
                                })
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[var(--app-accent)] hover:bg-[var(--app-accent)]/10 font-medium"
                            >
                              <Plus className="w-3 h-3" />
                              添加服务
                            </button>
                          )}
                        </div>
                      ) : (
                        items.map((item) => {
                          const rt = runtimeMap[item.serviceKey];
                          const status = rt?.status || 'stopped';
                          const meta = getStatusMeta(status);
                          const isActive = isServiceActiveStatus(status);
                          const isBusy = status === 'starting' || status === 'stopping';
                          const effectiveUrl = resolveEffectiveServiceUrl(item.service, rt);
                          const port = rt?.port || item.service.port;
                          const logCount =
                            logsByKey[item.serviceKey]?.length || rt?.logCount || 0;
                          const uptime =
                            !rt?.external && rt?.startedAt && (status === 'running' || status === 'starting')
                              ? formatUptimeLabel(rt.startedAt, nowMs)
                              : '';

                          return (
                            <div
                              key={`${project.id}:${item.service.id}`}
                              className="group flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 px-4 py-2.5 hover:bg-[var(--app-hover)]/50 transition-colors"
                            >
                              {/* Left: status + info */}
                              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                <span
                                  className={`mt-1.5 w-2 h-2 rounded-full shrink-0 transition-all ${meta.dotClass}`}
                                  title={meta.label}
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-[13px] font-medium text-[var(--app-ink)] truncate">
                                      {item.service.name}
                                    </span>
                                    <span
                                      className={`px-1.5 py-0.2 rounded text-[10px] font-medium leading-4 ${meta.badgeClass}`}
                                    >
                                      {meta.label}
                                    </span>
                                    {port && (
                                      <span className="px-1.5 py-0.2 rounded text-[10px] font-mono leading-4 bg-[var(--app-bg)] border border-[var(--app-line)] text-[var(--app-muted)]">
                                        :{port}
                                      </span>
                                    )}
                                    {rt?.pid && (
                                      <span className="text-[10px] font-mono text-[var(--app-muted)]/80">
                                        PID {rt.pid}
                                      </span>
                                    )}
                                    {uptime && (
                                      <span className="inline-flex items-center gap-0.5 text-[10px] font-mono text-[var(--app-muted)]/80">
                                        <Clock className="w-2.5 h-2.5" />
                                        {uptime}
                                      </span>
                                    )}
                                  </div>
                                  <div
                                    className="text-[11px] font-mono text-[var(--app-muted)] truncate mt-0.5"
                                    title={`工作目录: ${item.cwd || '(未指定)'}\n启动命令: ${item.service.command}${
                                      rt?.lastError ? `\n最近错误: ${rt.lastError}` : ''
                                    }`}
                                  >
                                    {item.service.cwd ? (
                                      <span className="opacity-70">{item.service.cwd} $ </span>
                                    ) : null}
                                    <span>{item.service.command}</span>
                                  </div>
                                  {status === 'failed' && rt?.lastError && (
                                    <div className="text-[11px] text-rose-600 dark:text-rose-400 truncate mt-0.5">
                                      {rt.lastError}
                                    </div>
                                  )}
                                </div>
                              </div>

                              {/* Right: smart actions */}
                              <div className="flex items-center gap-1 shrink-0 ml-4 sm:ml-0">
                                {isBusy ? (
                                  <button
                                    type="button"
                                    disabled
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md bg-[var(--app-hover)] text-[var(--app-muted)] cursor-wait"
                                  >
                                    <RefreshCw className="w-3 h-3 animate-spin" />
                                    <span>{status === 'starting' ? '启动中' : '停止中'}</span>
                                  </button>
                                ) : isActive ? (
                                  effectiveUrl ? (
                                    <button
                                      type="button"
                                      onClick={() => void openExternalUrlNative(effectiveUrl)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md bg-emerald-600 text-white hover:bg-emerald-500 transition-colors"
                                      title={`在浏览器中打开 ${effectiveUrl}`}
                                    >
                                      <ExternalLink className="w-3 h-3" />
                                      <span>打开</span>
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => void openLogsForService(item.serviceKey)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md bg-emerald-600 text-white hover:bg-emerald-500 transition-colors"
                                    >
                                      <Terminal className="w-3 h-3" />
                                      <span>日志</span>
                                    </button>
                                  )
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => requestStartWithTrust([item])}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md bg-[var(--app-accent)] text-white hover:opacity-90 transition-opacity"
                                  >
                                    <PlayGlyph className="w-3 h-3" />
                                    <span>启动</span>
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => void openLogsForService(item.serviceKey)}
                                  className={`relative p-1.5 rounded-md transition-colors ${
                                    logDrawerOpen && activeLogKey === item.serviceKey
                                      ? 'bg-[var(--app-accent)]/15 text-[var(--app-accent)]'
                                      : 'text-[var(--app-muted)] hover:text-[var(--app-ink)] hover:bg-[var(--app-hover)]'
                                  }`}
                                  title={
                                    logCount > 0 ? `查看日志（${logCount} 行）` : '查看日志'
                                  }
                                >
                                  <Terminal className="w-3.5 h-3.5" />
                                  {logCount > 0 && status === 'failed' && (
                                    <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-rose-500" />
                                  )}
                                </button>

                                {isActive && !isBusy && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => void handleRestartService(item)}
                                      className="p-1.5 rounded-md text-[var(--app-muted)] hover:text-[var(--app-ink)] hover:bg-[var(--app-hover)] transition-colors"
                                      title="重启服务"
                                    >
                                      <RefreshCw className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => requestStop(item)}
                                      className="p-1.5 rounded-md text-[var(--app-muted)] hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                                      title={
                                        rt?.external
                                          ? '停止外部占用端口的进程'
                                          : '停止服务进程树'
                                      }
                                    >
                                      <Square className="w-3.5 h-3.5" />
                                    </button>
                                  </>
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
                                      })
                                    }
                                    className="p-1.5 rounded-md text-[var(--app-muted)] hover:text-[var(--app-ink)] hover:bg-[var(--app-hover)] transition-colors opacity-70 group-hover:opacity-100"
                                    title="编辑服务"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })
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
        <div className="shrink-0 h-56 sm:h-64 border-t border-[var(--app-line)] bg-[#0f172a] text-slate-200 flex flex-col">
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
                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] whitespace-nowrap transition-colors ${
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
                className={`px-2 py-0.5 rounded text-[11px] border transition-colors ${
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
                className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800"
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
                className="p-1 rounded text-slate-400 hover:text-rose-300 hover:bg-slate-800"
                title="清空当前服务日志"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setLogDrawerOpen(false)}
                className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800"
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
                  : '点击任意服务的「日志」图标查看实时输出'}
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

      {/* Trust Confirmation Modal (First launch of untrusted .launch file) */}
      {pendingTrustAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <div className="w-full max-w-lg rounded-xl bg-[var(--app-bg)] border border-[var(--app-line)] shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--app-line)] flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
              <h4 className="text-sm font-semibold text-[var(--app-ink)]">
                首次启动确认
              </h4>
            </div>
            <div className="px-5 py-4 space-y-3 text-xs text-[var(--app-muted)]">
              <p>
                即将执行此 <code className="px-1 py-0.5 rounded bg-[var(--app-surface)] text-[var(--app-ink)]">.launch</code> 文件中配置的本地命令
                {pendingTrustAction.reason ? `（${pendingTrustAction.reason}）` : ''}。请确认目录与命令可信：
              </p>
              <div className="max-h-52 overflow-y-auto rounded-lg border border-[var(--app-line)] bg-[var(--app-surface)] divide-y divide-[var(--app-line)]/60">
                {pendingTrustAction.items.map((item) => (
                  <div key={item.serviceKey} className="px-3 py-2 font-mono text-[11px]">
                    <div className="font-sans font-medium text-[var(--app-ink)] mb-0.5">
                      {item.project.name} · {item.service.name}
                      {item.service.port ? ` (:${item.service.port})` : ''}
                    </div>
                    <div className="text-[var(--app-muted)] truncate">
                      目录: {item.cwd || '(未指定)'}
                    </div>
                    <div className="text-[var(--app-ink)] break-all">
                      命令: {item.service.command}
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-[11px] opacity-80">
                点击「信任并启动」后，MarkLite 会记住此配置文件路径，后续点击将直接启动。
              </p>
            </div>
            <div className="px-5 py-3 border-t border-[var(--app-line)] flex justify-end gap-2 bg-[var(--app-surface)]/40">
              <button
                type="button"
                onClick={() => setPendingTrustAction(null)}
                className="px-3 py-1.5 rounded-lg text-xs border border-[var(--app-line)] text-[var(--app-muted)] hover:text-[var(--app-ink)] hover:bg-[var(--app-hover)]"
              >
                取消
              </button>
              <button
                type="button"
                onClick={confirmTrustAndStart}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--app-accent)] text-white hover:opacity-90"
              >
                信任并启动
              </button>
            </div>
          </div>
        </div>
      )}

      {/* External Stop Confirm Modal */}
      {pendingExternalStop && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <div className="w-full max-w-md rounded-xl bg-[var(--app-bg)] border border-[var(--app-line)] shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--app-line)] flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
              <h4 className="text-sm font-semibold text-[var(--app-ink)]">
                停止外部进程确认
              </h4>
            </div>
            <div className="px-5 py-4 text-xs text-[var(--app-muted)] leading-5">
              「<strong className="text-[var(--app-ink)]">{pendingExternalStop.service.name}</strong>」
              当前并非由 MarkLite 启动，而是检测到端口{' '}
              <code className="px-1 py-0.5 rounded bg-[var(--app-surface)] text-[var(--app-ink)]">
                {runtimeMap[pendingExternalStop.serviceKey]?.port ||
                  pendingExternalStop.service.port}
              </code>{' '}
              已被外部进程占用
              {runtimeMap[pendingExternalStop.serviceKey]?.pid
                ? `（PID ${runtimeMap[pendingExternalStop.serviceKey]?.pid}）`
                : ''}
              。确定要强制结束该进程吗？
            </div>
            <div className="px-5 py-3 border-t border-[var(--app-line)] flex justify-end gap-2 bg-[var(--app-surface)]/40">
              <button
                type="button"
                onClick={() => setPendingExternalStop(null)}
                className="px-3 py-1.5 rounded-lg text-xs border border-[var(--app-line)] text-[var(--app-muted)] hover:text-[var(--app-ink)] hover:bg-[var(--app-hover)]"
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
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-rose-600 text-white hover:bg-rose-500"
              >
                强制停止
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Project Create/Edit Modal */}
      {projectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <div className="w-full max-w-md rounded-xl bg-[var(--app-bg)] border border-[var(--app-line)] shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--app-line)] flex items-center justify-between">
              <h4 className="text-sm font-semibold text-[var(--app-ink)]">
                {projectModal.mode === 'create' ? '新建项目分组' : '编辑项目分组'}
              </h4>
              <button
                type="button"
                onClick={() => setProjectModal(null)}
                className="p-1 rounded text-[var(--app-muted)] hover:text-[var(--app-ink)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="px-5 py-4 space-y-3 text-xs">
              <div>
                <label className="block mb-1 font-medium text-[var(--app-ink)]">
                  项目名称
                </label>
                <input
                  type="text"
                  autoFocus
                  value={projectModal.name}
                  onChange={(e) =>
                    setProjectModal({ ...projectModal, name: e.target.value })
                  }
                  placeholder="例如：yeshe.booking"
                  className="w-full px-3 py-1.5 rounded-lg bg-[var(--app-surface)] border border-[var(--app-line)] text-[var(--app-ink)] outline-none focus:border-[var(--app-accent)]"
                />
              </div>
              <div>
                <label className="block mb-1 font-medium text-[var(--app-ink)]">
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
                    className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-[var(--app-surface)] border border-[var(--app-line)] text-[var(--app-ink)] font-mono outline-none focus:border-[var(--app-accent)]"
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
                      className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--app-line)] bg-[var(--app-surface)] text-[var(--app-ink)] hover:bg-[var(--app-hover)]"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      选择
                    </button>
                  )}
                </div>
              </div>
            </div>
            <div className="px-5 py-3 border-t border-[var(--app-line)] flex justify-end gap-2 bg-[var(--app-surface)]/40">
              <button
                type="button"
                onClick={() => setProjectModal(null)}
                className="px-3 py-1.5 rounded-lg text-xs border border-[var(--app-line)] text-[var(--app-muted)] hover:text-[var(--app-ink)]"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleSaveProjectModal}
                disabled={!projectModal.name.trim()}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--app-accent)] text-white hover:opacity-90 disabled:opacity-40"
              >
                保存
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Service Create/Edit Modal */}
      {serviceModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <div className="w-full max-w-lg rounded-xl bg-[var(--app-bg)] border border-[var(--app-line)] shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--app-line)] flex items-center justify-between">
              <h4 className="text-sm font-semibold text-[var(--app-ink)]">
                {serviceModal.mode === 'create' ? '添加服务' : '编辑服务'}
              </h4>
              <button
                type="button"
                onClick={() => setServiceModal(null)}
                className="p-1 rounded text-[var(--app-muted)] hover:text-[var(--app-ink)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="px-5 py-4 space-y-3 text-xs max-h-[70vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block mb-1 font-medium text-[var(--app-ink)]">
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
                    className="w-full px-3 py-1.5 rounded-lg bg-[var(--app-surface)] border border-[var(--app-line)] text-[var(--app-ink)] outline-none focus:border-[var(--app-accent)]"
                  />
                </div>
                <div>
                  <label className="block mb-1 font-medium text-[var(--app-ink)]">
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
                    className="w-full px-3 py-1.5 rounded-lg bg-[var(--app-surface)] border border-[var(--app-line)] text-[var(--app-ink)] font-mono outline-none focus:border-[var(--app-accent)]"
                  />
                </div>
              </div>

              <div>
                <label className="block mb-1 font-medium text-[var(--app-ink)]">
                  启动命令 *
                </label>
                <input
                  type="text"
                  value={serviceModal.command}
                  onChange={(e) =>
                    setServiceModal({ ...serviceModal, command: e.target.value })
                  }
                  placeholder="例如：pnpm dev 或 npm run start"
                  className="w-full px-3 py-1.5 rounded-lg bg-[var(--app-surface)] border border-[var(--app-line)] text-[var(--app-ink)] font-mono outline-none focus:border-[var(--app-accent)]"
                />
              </div>

              <div>
                <label className="block mb-1 font-medium text-[var(--app-ink)]">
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
                    className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-[var(--app-surface)] border border-[var(--app-line)] text-[var(--app-ink)] font-mono outline-none focus:border-[var(--app-accent)]"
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
                      className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--app-line)] bg-[var(--app-surface)] text-[var(--app-ink)] hover:bg-[var(--app-hover)]"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      选择
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="block mb-1 font-medium text-[var(--app-ink)]">
                  访问 URL（可选，默认按端口推导 localhost）
                </label>
                <input
                  type="text"
                  value={serviceModal.url}
                  onChange={(e) =>
                    setServiceModal({ ...serviceModal, url: e.target.value })
                  }
                  placeholder="http://localhost:5173"
                  className="w-full px-3 py-1.5 rounded-lg bg-[var(--app-surface)] border border-[var(--app-line)] text-[var(--app-ink)] font-mono outline-none focus:border-[var(--app-accent)]"
                />
              </div>

              <div>
                <label className="block mb-1 font-medium text-[var(--app-ink)]">
                  环境变量（可选，每行 KEY=VALUE）
                </label>
                <textarea
                  rows={3}
                  value={serviceModal.envText}
                  onChange={(e) =>
                    setServiceModal({ ...serviceModal, envText: e.target.value })
                  }
                  placeholder={'NODE_ENV=development\nPORT=5173'}
                  className="w-full px-3 py-1.5 rounded-lg bg-[var(--app-surface)] border border-[var(--app-line)] text-[var(--app-ink)] font-mono outline-none focus:border-[var(--app-accent)] resize-y"
                />
              </div>

              <label className="inline-flex items-center gap-2 cursor-pointer text-[var(--app-ink)]">
                <input
                  type="checkbox"
                  checked={serviceModal.autoOpen}
                  onChange={(e) =>
                    setServiceModal({
                      ...serviceModal,
                      autoOpen: e.target.checked,
                    })
                  }
                  className="rounded border-[var(--app-line)]"
                />
                <span>就绪后自动在浏览器打开 URL</span>
              </label>
            </div>
            <div className="px-5 py-3 border-t border-[var(--app-line)] flex items-center justify-between gap-2 bg-[var(--app-surface)]/40">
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
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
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
                  className="px-3 py-1.5 rounded-lg text-xs border border-[var(--app-line)] text-[var(--app-muted)] hover:text-[var(--app-ink)]"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={handleSaveServiceModal}
                  disabled={!serviceModal.name.trim() || !serviceModal.command.trim()}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--app-accent)] text-white hover:opacity-90 disabled:opacity-40"
                >
                  保存
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default LaunchBoardViewer;

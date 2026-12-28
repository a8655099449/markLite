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
      if (toLaunch.length === 1) {
        setActiveLogKey(toLaunch[0].serviceKey);
        setLogDrawerOpen(true);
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
      setLogDrawerOpen(true);
      onNotify?.(`已重启「${item.service.name}」`);
    },
    [isNative, onNotify]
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
                placeholder="筛选项目 / 命令 / 端口"
                className="w-40 sm:w-48 h-8 pl-8 pr-7 text-xs rounded-lg bg-subtle/70 border border-hairline text-ink placeholder:text-ink-muted/75 outline-none focus:bg-surface focus:border-accent transition-colors"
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
                onClick={() => void refreshSnapshots(false)}
                disabled={refreshing}
                className="h-8 inline-flex items-center gap-1.5 px-2.5 text-xs rounded-lg bg-surface border border-hairline text-ink-secondary hover:text-ink hover:bg-hover transition-colors disabled:opacity-50 cursor-pointer"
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
                className="h-8 inline-flex items-center gap-1.5 px-2.5 text-xs rounded-lg bg-surface border border-hairline text-ink-secondary hover:text-ink hover:bg-hover transition-colors cursor-pointer"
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
                className="h-8 inline-flex items-center gap-1 px-3 text-xs font-medium rounded-lg bg-accent text-accent-fg hover:opacity-92 transition-opacity shadow-2xs cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>新建项目</span>
              </button>
            )}
          </div>
        </div>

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
      <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5">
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
                  ? '添加一个本地前后端项目目录，即可在这里以卡片网格一键启停并查看实时日志。'
                  : '试试切换状态筛选或清空搜索关键词。'}
              </p>
              {!readOnly && config.projects.length === 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setProjectModal({ mode: 'create', name: '', rootDir: '' })
                  }
                  className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-accent text-accent-fg hover:opacity-92 cursor-pointer"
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
                <section key={project.id} className="space-y-3">
                  {/* Clean Project Section Header (No heavy wireframe box) */}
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
                      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 min-w-0">
                        <h3 className="text-[15px] font-semibold tracking-tight text-ink truncate">
                          {project.name}
                        </h3>
                        <span className="text-[11px] font-medium text-ink-muted">
                          {activeCount}/{project.services.length} 运行
                        </span>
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
                        const effectiveUrl = resolveEffectiveServiceUrl(item.service, rt);
                        const port = rt?.port || item.service.port;
                        const logCount =
                          logsByKey[item.serviceKey]?.length || rt?.logCount || 0;
                        const uptime =
                          !rt?.external &&
                          rt?.startedAt &&
                          (status === 'running' || status === 'starting')
                            ? formatUptimeLabel(rt.startedAt, nowMs)
                            : '';

                        return (
                          <article
                            key={`${project.id}:${item.service.id}`}
                            className={`group relative flex flex-col justify-between gap-3 rounded-xl bg-surface border overflow-hidden p-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)] hover:shadow-[0_4px_14px_rgba(0,0,0,0.06)] transition-all ${meta.cardClass}`}
                          >
                            {/* Subtle top status accent line */}
                            <div
                              className={`absolute top-0 inset-x-0 h-[2px] ${meta.barClass}`}
                            />

                            {/* Card Header: Status dot + Name + Badge */}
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
                                >
                                  {meta.label}
                                </span>
                              </div>

                              {/* Port / PID / Uptime meta row */}
                              <div className="flex flex-wrap items-center gap-1.5 min-h-[20px]">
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
                                title={`工作目录: ${item.cwd || '(未指定)'}\n启动命令: ${item.service.command}${
                                  rt?.lastError ? `\n最近错误: ${rt.lastError}` : ''
                                }`}
                              >
                                <span className="text-ink-muted mr-1">$</span>
                                {item.service.command}
                              </div>

                              {status === 'failed' && rt?.lastError && (
                                <p className="text-[11px] text-rose-600 dark:text-rose-400 line-clamp-2 leading-4">
                                  {rt.lastError}
                                </p>
                              )}
                            </div>

                            {/* Card Footer Actions (Always high-contrast & clickable individually!) */}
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
                            })
                          }
                          className="min-h-[146px] rounded-xl border border-dashed border-hairline hover:border-accent/60 hover:bg-accent-soft/40 flex flex-col items-center justify-center gap-1.5 text-ink-muted hover:text-accent transition-all cursor-pointer"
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
                      {item.service.port ? ` (:${item.service.port})` : ''}
                    </div>
                    <div className="text-ink-muted truncate">
                      目录: {item.cwd || '(未指定)'}
                    </div>
                    <div className="text-ink break-all">
                      命令: {item.service.command}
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
                  pendingExternalStop.service.port}
              </code>{' '}
              已被外部进程占用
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
            <div className="px-5 py-4 space-y-3 text-xs max-h-[70vh] overflow-y-auto">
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
                  启动命令 *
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
                  rows={3}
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
    </div>
  );
};

export default LaunchBoardViewer;

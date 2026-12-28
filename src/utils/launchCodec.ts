export interface LaunchServiceAction {
  id: string;
  label: string;
  command: string;
  cwd?: string;
  runOnStart?: boolean;
}

export interface LaunchServiceProfile {
  id: string;
  label: string;
  command: string;
  port?: number;
  url?: string;
  env?: Record<string, string>;
}

export interface LaunchServiceConfig {
  id: string;
  name: string;
  cwd?: string;
  command: string;
  port?: number;
  url?: string;
  autoOpen?: boolean;
  env?: Record<string, string>;
  actions?: LaunchServiceAction[];
  profiles?: LaunchServiceProfile[];
  activeProfileId?: string;
  dependsOn?: string[];
}

export interface LaunchPresetConfig {
  id: string;
  name: string;
  /** Service refs in `${projectId}/${serviceId}` format */
  serviceRefs: string[];
}

export interface LaunchProjectConfig {
  id: string;
  name: string;
  rootDir: string;
  services: LaunchServiceConfig[];
}

export interface LaunchConfig {
  version: 1;
  title: string;
  projects: LaunchProjectConfig[];
  presets?: LaunchPresetConfig[];
}

export interface ParsedLaunchResult {
  config: LaunchConfig;
  parseError: string | null;
}

export type LaunchRuntimeStatus =
  | 'stopped'
  | 'starting'
  | 'running'
  | 'external-running'
  | 'stopping'
  | 'failed';

export interface LaunchServiceRuntimeState {
  serviceKey: string;
  status: LaunchRuntimeStatus;
  pid: number | null;
  port: number | null;
  detectedUrl: string | null;
  startedAt: number | null;
  exitCode: number | null;
  lastError: string | null;
  logCount: number;
  external: boolean;
  processName?: string | null;
}

export interface LaunchLogLine {
  seq: number;
  timestamp: number;
  stream: 'stdout' | 'stderr' | 'system';
  text: string;
}

const ANSI_ESCAPE_RE = /\x1B(?:\[[0-?]*[ -/]*[@-~]|\][^\x07]*(?:\x07|\x1B\\))/g;
const URL_SNIFF_RE =
  /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]):(\d{2,5})(?:\/[^\s"'<>)\]]*)?/i;

export function stripAnsiCodes(text: string): string {
  return (text || '').replace(ANSI_ESCAPE_RE, '');
}

export function sniffLocalUrlFromLogLine(line: string): string | null {
  const clean = stripAnsiCodes(line);
  const match = clean.match(URL_SNIFF_RE);
  if (!match) return null;
  return match[0].replace(/0\.0\.0\.0/g, 'localhost').replace(/\[::1\]/g, 'localhost');
}

export function normalizeLaunchId(raw: string, fallbackPrefix = 'item'): string {
  const slug = (raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || `${fallbackPrefix}-${Math.random().toString(36).slice(2, 7)}`;
}

function isAbsolutePath(p: string): boolean {
  const t = (p || '').trim();
  return /^[a-zA-Z]:[\\/]/.test(t) || t.startsWith('\\\\') || t.startsWith('/');
}

function joinPathClean(baseDir: string, relPath: string): string {
  const base = (baseDir || '').trim();
  const rel = (relPath || '').trim();
  if (!rel) return base;
  if (isAbsolutePath(rel)) return rel;
  if (!base) return rel;

  const isWin = base.includes('\\') || /^[a-zA-Z]:/.test(base);
  const sep = isWin ? '\\' : '/';
  const normBase = base.replace(/[\\/]+/g, '/').replace(/\/+$/, '');
  const driveMatch = normBase.match(/^([a-zA-Z]:)(?:\/(.*))?$/);
  const uncMatch = normBase.match(/^\/\/([^/]+)\/([^/]+)(?:\/(.*))?$/);

  let prefix = '';
  let stack: string[] = [];
  if (driveMatch) {
    prefix = `${driveMatch[1]}/`;
    stack = (driveMatch[2] || '').split('/').filter(Boolean);
  } else if (uncMatch) {
    prefix = `//${uncMatch[1]}/${uncMatch[2]}/`;
    stack = (uncMatch[3] || '').split('/').filter(Boolean);
  } else if (normBase.startsWith('/')) {
    prefix = '/';
    stack = normBase.slice(1).split('/').filter(Boolean);
  } else {
    stack = normBase.split('/').filter(Boolean);
  }

  for (const part of rel.replace(/[\\/]+/g, '/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (stack.length > 0) stack.pop();
    } else {
      stack.push(part);
    }
  }

  const joined = `${prefix}${stack.join('/')}` || prefix;
  return isWin ? joined.replace(/\//g, sep) : joined;
}

function parentDirOf(filePath?: string): string {
  const t = (filePath || '').trim();
  if (!t) return '';
  const norm = t.replace(/[\\/]+/g, '/');
  const idx = norm.lastIndexOf('/');
  if (idx < 0) return '';
  const raw = idx === 0 ? '/' : norm.slice(0, idx);
  if (t.includes('\\') || /^[a-zA-Z]:/.test(t)) {
    return /^[a-zA-Z]:$/.test(raw) ? `${raw}\\` : raw.replace(/\//g, '\\');
  }
  return raw;
}

/**
 * Resolves the effective working directory for a launch service.
 * Priority: service.cwd (absolute) > project.rootDir + service.cwd > docDir + service.cwd.
 */
export function resolveServiceCwd(
  project: Pick<LaunchProjectConfig, 'rootDir'>,
  service: Pick<LaunchServiceConfig, 'cwd'>,
  docFilePath?: string
): string {
  const docDir = parentDirOf(docFilePath);
  const projectBase = project.rootDir?.trim()
    ? isAbsolutePath(project.rootDir)
      ? project.rootDir.trim()
      : joinPathClean(docDir, project.rootDir)
    : docDir;
  const svcCwd = (service.cwd || '').trim();
  if (!svcCwd) return projectBase;
  return joinPathClean(projectBase, svcCwd);
}

/**
 * Computes a stable process registry key so the same service across tabs/reloads
 * always maps to one managed background process and never double-launches.
 */
export function buildServiceRuntimeKey(
  project: Pick<LaunchProjectConfig, 'rootDir'>,
  service: Pick<LaunchServiceConfig, 'cwd' | 'command'>,
  docFilePath?: string
): string {
  const resolvedCwd = resolveServiceCwd(project, service, docFilePath)
    .replace(/\\/g, '/')
    .replace(/\/+$/, '')
    .toLowerCase();
  const cmd = (service.command || '').trim().replace(/\s+/g, ' ');
  return `${resolvedCwd}::${cmd}`;
}

export function resolveEffectiveServiceUrl(
  service: Pick<LaunchServiceConfig, 'url' | 'port'>,
  runtime?: Pick<LaunchServiceRuntimeState, 'detectedUrl' | 'port'> | null
): string | null {
  if (runtime?.detectedUrl?.trim()) return runtime.detectedUrl.trim();
  if (service.url?.trim()) return service.url.trim();
  const port = runtime?.port || service.port;
  if (typeof port === 'number' && port > 0 && port <= 65535) {
    return `http://localhost:${port}`;
  }
  return null;
}

export function createEmptyLaunchConfig(title = '本地项目启动台'): LaunchConfig {
  return {
    version: 1,
    title: title.trim() || '本地项目启动台',
    projects: [
      {
        id: 'example-project',
        name: '示例项目',
        rootDir: '',
        services: [
          {
            id: 'example-backend',
            name: 'Backend API',
            cwd: 'backend',
            command: 'npm run dev',
            port: 8080,
            url: 'http://localhost:8080',
            autoOpen: false,
          },
          {
            id: 'example-frontend',
            name: 'Frontend Web',
            cwd: 'frontend',
            command: 'pnpm dev',
            port: 5173,
            url: 'http://localhost:5173',
            autoOpen: true,
          },
        ],
      },
    ],
  };
}

/**
 * Resolves effective command/port/url/env for a service taking its active environment profile into account.
 */
export function resolveEffectiveServiceConfig(service: LaunchServiceConfig): {
  command: string;
  port?: number;
  url?: string;
  env?: Record<string, string>;
  activeProfile: LaunchServiceProfile | null;
} {
  const profiles = service.profiles || [];
  const activeProfile =
    (service.activeProfileId
      ? profiles.find((p) => p.id === service.activeProfileId)
      : null) ||
    profiles[0] ||
    null;

  if (!activeProfile) {
    return {
      command: service.command,
      port: service.port,
      url: service.url,
      env: service.env,
      activeProfile: null,
    };
  }

  const mergedEnv =
    service.env || activeProfile.env
      ? { ...(service.env || {}), ...(activeProfile.env || {}) }
      : undefined;

  return {
    command: activeProfile.command?.trim() || service.command,
    port: activeProfile.port ?? service.port,
    url: activeProfile.url?.trim() || service.url,
    env: mergedEnv && Object.keys(mergedEnv).length > 0 ? mergedEnv : undefined,
    activeProfile,
  };
}

/**
 * Topologically orders services by `dependsOn` (within a project or batch) while preserving relative order
 * and safely breaking any cyclic dependencies.
 */
export function sortServicesByDependencies<
  T extends { id: string; dependsOn?: string[] }
>(items: readonly T[]): T[] {
  if (items.length <= 1) return [...items];
  const byId = new Map<string, T>();
  for (const item of items) {
    byId.set(item.id, item);
  }
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const ordered: T[] = [];

  const visit = (item: T) => {
    if (visited.has(item.id)) return;
    if (visiting.has(item.id)) return; // break cycle gracefully
    visiting.add(item.id);
    for (const depId of item.dependsOn || []) {
      const dep = byId.get(depId);
      if (dep) visit(dep);
    }
    visiting.delete(item.id);
    visited.add(item.id);
    ordered.push(item);
  };

  for (const item of items) {
    visit(item);
  }
  return ordered;
}

export function serializeLaunchConfig(config: LaunchConfig): string {
  const cleanPresets = (config.presets || [])
    .filter((p) => p.name?.trim() && Array.isArray(p.serviceRefs) && p.serviceRefs.length > 0)
    .map((p) => ({
      id: p.id || normalizeLaunchId(p.name, 'preset'),
      name: p.name.trim(),
      serviceRefs: p.serviceRefs.map((r) => r.trim()).filter(Boolean),
    }));

  return JSON.stringify(
    {
      version: 1,
      title: config.title || '本地项目启动台',
      ...(cleanPresets.length > 0 ? { presets: cleanPresets } : {}),
      projects: (config.projects || []).map((proj) => ({
        id: proj.id,
        name: proj.name,
        rootDir: proj.rootDir || '',
        services: (proj.services || []).map((svc) => {
          const out: LaunchServiceConfig = {
            id: svc.id,
            name: svc.name,
            command: svc.command,
          };
          if (svc.cwd?.trim()) out.cwd = svc.cwd.trim();
          if (typeof svc.port === 'number' && svc.port >= 1 && svc.port <= 65535) {
            out.port = Math.round(svc.port);
          }
          if (svc.url?.trim()) out.url = svc.url.trim();
          if (svc.autoOpen) out.autoOpen = true;
          if (svc.env && Object.keys(svc.env).length > 0) out.env = svc.env;
          if (svc.dependsOn && svc.dependsOn.length > 0) {
            const deps = Array.from(new Set(svc.dependsOn.map((d) => d.trim()).filter(Boolean)));
            if (deps.length > 0) out.dependsOn = deps;
          }
          if (svc.profiles && svc.profiles.length > 0) {
            const cleanProfiles = svc.profiles
              .filter((pf) => pf.label?.trim() && pf.command?.trim())
              .map((pf) => {
                const entry: LaunchServiceProfile = {
                  id: pf.id || normalizeLaunchId(pf.label, 'env'),
                  label: pf.label.trim(),
                  command: pf.command.trim(),
                };
                if (typeof pf.port === 'number' && pf.port >= 1 && pf.port <= 65535) {
                  entry.port = Math.round(pf.port);
                }
                if (pf.url?.trim()) entry.url = pf.url.trim();
                if (pf.env && Object.keys(pf.env).length > 0) entry.env = pf.env;
                return entry;
              });
            if (cleanProfiles.length > 0) {
              out.profiles = cleanProfiles;
              if (svc.activeProfileId?.trim()) {
                out.activeProfileId = svc.activeProfileId.trim();
              }
            }
          }
          if (svc.actions && svc.actions.length > 0) {
            const cleanActions = svc.actions
              .filter((a) => a.label?.trim() && a.command?.trim())
              .map((a) => {
                const act: LaunchServiceAction = {
                  id: a.id || normalizeLaunchId(a.label, 'act'),
                  label: a.label.trim(),
                  command: a.command.trim(),
                };
                if (a.cwd?.trim()) act.cwd = a.cwd.trim();
                if (a.runOnStart) act.runOnStart = true;
                return act;
              });
            if (cleanActions.length > 0) out.actions = cleanActions;
          }
          return out;
        }),
      })),
    },
    null,
    2
  );
}

function normalizePort(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const n = Math.round(raw);
    if (n >= 1 && n <= 65535) return n;
  }
  if (typeof raw === 'string' && /^\d+$/.test(raw.trim())) {
    const n = Number(raw.trim());
    if (n >= 1 && n <= 65535) return n;
  }
  return undefined;
}

function normalizeEnv(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = k.trim();
    if (!key) continue;
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      out[key] = String(v);
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function parseLaunchConfig(raw: string, fallbackTitle = '本地项目启动台'): ParsedLaunchResult {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return {
      config: { version: 1, title: fallbackTitle, projects: [] },
      parseError: null,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    return {
      config: { version: 1, title: fallbackTitle, projects: [] },
      parseError: err instanceof Error ? err.message : 'JSON 解析失败',
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      config: { version: 1, title: fallbackTitle, projects: [] },
      parseError: '根节点必须是 JSON 对象',
    };
  }

  const obj = parsed as Record<string, unknown>;
  const title =
    typeof obj.title === 'string' && obj.title.trim()
      ? obj.title.trim()
      : fallbackTitle;

  const rawProjects = Array.isArray(obj.projects) ? obj.projects : [];
  const usedProjectIds = new Set<string>();

  const projects: LaunchProjectConfig[] = rawProjects
    .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object' && !Array.isArray(p)))
    .map((p, pIdx) => {
      const name =
        typeof p.name === 'string' && p.name.trim()
          ? p.name.trim()
          : `项目 ${pIdx + 1}`;
      let id =
        typeof p.id === 'string' && p.id.trim()
          ? p.id.trim()
          : normalizeLaunchId(name, `proj-${pIdx + 1}`);
      if (usedProjectIds.has(id)) id = `${id}-${pIdx + 1}`;
      usedProjectIds.add(id);

      const rootDir = typeof p.rootDir === 'string' ? p.rootDir.trim() : '';
      const rawServices = Array.isArray(p.services) ? p.services : [];
      const usedServiceIds = new Set<string>();

      const services: LaunchServiceConfig[] = rawServices
        .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object' && !Array.isArray(s)))
        .map((s, sIdx) => {
          const sName =
            typeof s.name === 'string' && s.name.trim()
              ? s.name.trim()
              : `服务 ${sIdx + 1}`;
          let sId =
            typeof s.id === 'string' && s.id.trim()
              ? s.id.trim()
              : normalizeLaunchId(sName, `svc-${sIdx + 1}`);
          if (usedServiceIds.has(sId)) sId = `${sId}-${sIdx + 1}`;
          usedServiceIds.add(sId);

          const command = typeof s.command === 'string' ? s.command.trim() : '';
          const cwd = typeof s.cwd === 'string' ? s.cwd.trim() : undefined;
          const port = normalizePort(s.port);
          const url = typeof s.url === 'string' && s.url.trim() ? s.url.trim() : undefined;
          const autoOpen = s.autoOpen === true;
          const env = normalizeEnv(s.env);
          const dependsOn = Array.isArray(s.dependsOn)
            ? Array.from(
                new Set(
                  s.dependsOn
                    .filter((d): d is string => typeof d === 'string' && d.trim().length > 0)
                    .map((d) => d.trim())
                )
              )
            : [];

          const rawProfiles = Array.isArray(s.profiles) ? s.profiles : [];
          const usedProfileIds = new Set<string>();
          const profiles: LaunchServiceProfile[] = rawProfiles
            .filter(
              (pf): pf is Record<string, unknown> =>
                Boolean(pf && typeof pf === 'object' && !Array.isArray(pf))
            )
            .map((pf, pfIdx): LaunchServiceProfile | null => {
              const pfLabel =
                typeof pf.label === 'string' && pf.label.trim()
                  ? pf.label.trim()
                  : `环境 ${pfIdx + 1}`;
              const pfCmd = typeof pf.command === 'string' ? pf.command.trim() : '';
              if (!pfCmd) return null;
              let pfId =
                typeof pf.id === 'string' && pf.id.trim()
                  ? pf.id.trim()
                  : normalizeLaunchId(pfLabel, `env-${pfIdx + 1}`);
              if (usedProfileIds.has(pfId)) pfId = `${pfId}-${pfIdx + 1}`;
              usedProfileIds.add(pfId);
              const pfPort = normalizePort(pf.port);
              const pfUrl =
                typeof pf.url === 'string' && pf.url.trim() ? pf.url.trim() : undefined;
              const pfEnv = normalizeEnv(pf.env);
              return {
                id: pfId,
                label: pfLabel,
                command: pfCmd,
                ...(pfPort ? { port: pfPort } : {}),
                ...(pfUrl ? { url: pfUrl } : {}),
                ...(pfEnv ? { env: pfEnv } : {}),
              };
            })
            .filter((x): x is LaunchServiceProfile => x !== null);
          const activeProfileId =
            typeof s.activeProfileId === 'string' && s.activeProfileId.trim()
              ? s.activeProfileId.trim()
              : undefined;

          const rawActions = Array.isArray(s.actions) ? s.actions : [];
          const usedActionIds = new Set<string>();
          const actions: LaunchServiceAction[] = rawActions
            .filter(
              (a): a is Record<string, unknown> =>
                Boolean(a && typeof a === 'object' && !Array.isArray(a))
            )
            .map((a, aIdx): LaunchServiceAction | null => {
              const label =
                typeof a.label === 'string' && a.label.trim()
                  ? a.label.trim()
                  : `动作 ${aIdx + 1}`;
              const actCmd = typeof a.command === 'string' ? a.command.trim() : '';
              if (!actCmd) return null;
              let aId =
                typeof a.id === 'string' && a.id.trim()
                  ? a.id.trim()
                  : normalizeLaunchId(label, `act-${aIdx + 1}`);
              if (usedActionIds.has(aId)) aId = `${aId}-${aIdx + 1}`;
              usedActionIds.add(aId);
              const actCwd =
                typeof a.cwd === 'string' && a.cwd.trim() ? a.cwd.trim() : undefined;
              const runOnStart = a.runOnStart === true;
              return {
                id: aId,
                label,
                command: actCmd,
                ...(actCwd ? { cwd: actCwd } : {}),
                ...(runOnStart ? { runOnStart } : {}),
              };
            })
            .filter((x): x is LaunchServiceAction => x !== null);

          return {
            id: sId,
            name: sName,
            ...(cwd ? { cwd } : {}),
            command,
            ...(port ? { port } : {}),
            ...(url ? { url } : {}),
            ...(autoOpen ? { autoOpen } : {}),
            ...(env ? { env } : {}),
            ...(dependsOn.length > 0 ? { dependsOn } : {}),
            ...(profiles.length > 0 ? { profiles } : {}),
            ...(profiles.length > 0 && activeProfileId ? { activeProfileId } : {}),
            ...(actions.length > 0 ? { actions } : {}),
          };
        });

      return { id, name, rootDir, services };
    });

  const rawPresets = Array.isArray(obj.presets) ? obj.presets : [];
  const usedPresetIds = new Set<string>();
  const presets: LaunchPresetConfig[] = rawPresets
    .filter(
      (pr): pr is Record<string, unknown> =>
        Boolean(pr && typeof pr === 'object' && !Array.isArray(pr))
    )
    .map((pr, prIdx): LaunchPresetConfig | null => {
      const pName =
        typeof pr.name === 'string' && pr.name.trim()
          ? pr.name.trim()
          : `场景 ${prIdx + 1}`;
      const refs = Array.isArray(pr.serviceRefs)
        ? pr.serviceRefs
            .filter((r): r is string => typeof r === 'string' && r.trim().length > 0)
            .map((r) => r.trim())
        : [];
      if (refs.length === 0) return null;
      let pId =
        typeof pr.id === 'string' && pr.id.trim()
          ? pr.id.trim()
          : normalizeLaunchId(pName, `preset-${prIdx + 1}`);
      if (usedPresetIds.has(pId)) pId = `${pId}-${prIdx + 1}`;
      usedPresetIds.add(pId);
      return { id: pId, name: pName, serviceRefs: refs };
    })
    .filter((x): x is LaunchPresetConfig => x !== null);

  return {
    config: {
      version: 1,
      title,
      projects,
      ...(presets.length > 0 ? { presets } : {}),
    },
    parseError: null,
  };
}

export function extractLaunchSearchableText(raw: string): string {
  const { config } = parseLaunchConfig(raw);
  const parts: string[] = [config.title];
  for (const proj of config.projects) {
    parts.push(proj.name, proj.rootDir);
    for (const svc of proj.services) {
      parts.push(svc.name, svc.command, svc.cwd || '', svc.url || '', svc.port ? String(svc.port) : '');
      if (svc.actions) {
        for (const act of svc.actions) {
          parts.push(act.label, act.command);
        }
      }
    }
  }
  return parts.filter(Boolean).join('\n');
}

export function buildWechatDevToolsActions(projectPath: string): LaunchServiceAction[] {
  const safePath = (projectPath || '.').trim().replace(/"/g, '\\"');
  return [
    {
      id: 'wx-lite',
      label: '打开模拟器 (Lite)',
      command: `wechatide -c MarkLite open_project_window --project "${safePath}" --window-mode liteMode`,
      runOnStart: true,
    },
    {
      id: 'wx-full',
      label: '完整 IDE',
      command: `wechatide -c MarkLite open_project_window --project "${safePath}" --window-mode fullMode`,
    },
    {
      id: 'wx-preview',
      label: '推手机预览',
      command: `wechatide -c MarkLite auto_preview --project "${safePath}"`,
    },
  ];
}

export interface LaunchQuickIndexDoc {
  docKey: string;
  docFilePath?: string;
  title: string;
  updatedAt: number;
  config: LaunchConfig;
}

const LAUNCH_QUICK_INDEX_KEY = 'marklite.launch.quickIndex.v1';

export function saveLaunchQuickIndex(
  docKey: string,
  docFilePath: string | undefined,
  config: LaunchConfig
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const existing = loadLaunchQuickIndex();
    const filtered = existing.filter((d) => d.docKey !== docKey);
    const next: LaunchQuickIndexDoc[] = [
      {
        docKey,
        docFilePath,
        title: config.title || '本地项目启动台',
        updatedAt: Date.now(),
        config,
      },
      ...filtered,
    ].slice(0, 6);
    window.localStorage.setItem(LAUNCH_QUICK_INDEX_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

export function loadLaunchQuickIndex(): LaunchQuickIndexDoc[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(LAUNCH_QUICK_INDEX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is LaunchQuickIndexDoc =>
        Boolean(item && typeof item === 'object' && typeof item.docKey === 'string' && item.config)
    );
  } catch {
    return [];
  }
}

export function formatUptimeLabel(startedAtMs: number | null | undefined, nowMs = Date.now()): string {
  if (!startedAtMs || startedAtMs <= 0) return '';
  const secs = Math.max(0, Math.floor((nowMs - startedAtMs) / 1000));
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ${secs % 60}s`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m`;
}

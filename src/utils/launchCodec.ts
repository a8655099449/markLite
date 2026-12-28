export interface LaunchServiceConfig {
  id: string;
  name: string;
  cwd?: string;
  command: string;
  port?: number;
  url?: string;
  autoOpen?: boolean;
  env?: Record<string, string>;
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

export function serializeLaunchConfig(config: LaunchConfig): string {
  return JSON.stringify(
    {
      version: 1,
      title: config.title || '本地项目启动台',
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

          return {
            id: sId,
            name: sName,
            ...(cwd ? { cwd } : {}),
            command,
            ...(port ? { port } : {}),
            ...(url ? { url } : {}),
            ...(autoOpen ? { autoOpen } : {}),
            ...(env ? { env } : {}),
          };
        });

      return { id, name, rootDir, services };
    });

  return {
    config: { version: 1, title, projects },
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
    }
  }
  return parts.filter(Boolean).join('\n');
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

import { safeLocalStorage } from './safeStorage';
import type { InstalledAppEntry } from './localFileBridge';

const APP_USAGE_STORAGE_KEY = 'marklite_launcher_app_usage_v1';

export interface AppUsageRecord {
  count: number;
  lastUsedAt: number;
}

export type AppUsageMap = Record<string, AppUsageRecord>;

const listeners = new Set<() => void>();

export function normalizeAppUsageKey(path: string): string {
  return path.trim().replace(/\\/g, '/').toLowerCase();
}

export function loadAppUsageMap(): AppUsageMap {
  try {
    const raw = safeLocalStorage.getItem(APP_USAGE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: AppUsageMap = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v && typeof v === 'object') {
        const rec = v as { count?: unknown; lastUsedAt?: unknown };
        const count = typeof rec.count === 'number' && rec.count > 0 ? Math.floor(rec.count) : 0;
        const lastUsedAt =
          typeof rec.lastUsedAt === 'number' && Number.isFinite(rec.lastUsedAt)
            ? rec.lastUsedAt
            : 0;
        if (count > 0) {
          out[k] = { count, lastUsedAt };
        }
      }
    }
    return out;
  } catch {
    return {};
  }
}

function saveAppUsageMap(map: AppUsageMap): void {
  try {
    safeLocalStorage.setItem(APP_USAGE_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function recordAppLaunch(appPath: string, now = Date.now()): AppUsageMap {
  const key = normalizeAppUsageKey(appPath);
  if (!key) return loadAppUsageMap();
  const map = loadAppUsageMap();
  const prev = map[key];
  map[key] = {
    count: (prev?.count || 0) + 1,
    lastUsedAt: now,
  };
  saveAppUsageMap(map);
  for (const cb of listeners) cb();
  return map;
}

export function removeAppUsage(appPath: string): AppUsageMap {
  const key = normalizeAppUsageKey(appPath);
  if (!key) return loadAppUsageMap();
  const map = loadAppUsageMap();
  if (key in map) {
    delete map[key];
    saveAppUsageMap(map);
    for (const cb of listeners) cb();
  }
  return map;
}

export function getRecentUsedApps(
  apps: readonly InstalledAppEntry[],
  usageMap: AppUsageMap,
  maxCount = 12,
  now = Date.now()
): InstalledAppEntry[] {
  return apps
    .filter((app) => {
      const rec = usageMap[normalizeAppUsageKey(app.path)];
      return Boolean(rec && rec.count > 0);
    })
    .sort((a, b) => {
      const sa = getAppFrecencyScore(a.path, usageMap, now);
      const sb = getAppFrecencyScore(b.path, usageMap, now);
      if (sb !== sa) return sb - sa;
      const ra = usageMap[normalizeAppUsageKey(a.path)]?.lastUsedAt || 0;
      const rb = usageMap[normalizeAppUsageKey(b.path)]?.lastUsedAt || 0;
      return rb - ra;
    })
    .slice(0, maxCount);
}

/**
 * Computes a frecency score (higher = more frequently & recently used).
 * Recent launches receive an extra decay bonus so your daily apps stay on top.
 */
export function getAppFrecencyScore(
  appPath: string,
  usageMap: AppUsageMap,
  now = Date.now()
): number {
  const rec = usageMap[normalizeAppUsageKey(appPath)];
  if (!rec || rec.count <= 0) return 0;
  const ageHours = Math.max(0, (now - rec.lastUsedAt) / (1000 * 60 * 60));
  const recencyBonus =
    ageHours < 4
      ? 140
      : ageHours < 24
        ? 100
        : ageHours < 24 * 7
          ? 60
          : ageHours < 24 * 30
            ? 25
            : 10;
  return rec.count * 120 + recencyBonus;
}

export function sortAppsByFrecency(
  apps: readonly InstalledAppEntry[],
  usageMap: AppUsageMap,
  now = Date.now()
): InstalledAppEntry[] {
  return [...apps].sort((a, b) => {
    const sa = getAppFrecencyScore(a.path, usageMap, now);
    const sb = getAppFrecencyScore(b.path, usageMap, now);
    if (sb !== sa) return sb - sa;
    return a.name.localeCompare(b.name, 'zh-Hans-CN');
  });
}

export function subscribeAppUsage(cb: () => void): () => void {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === APP_USAGE_STORAGE_KEY) cb();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }
  return () => {
    listeners.delete(cb);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
}

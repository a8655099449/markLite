import { trText } from '../i18n';
import type { DiskSearchScope, EditorSettings } from '../types/editor';

export interface DiskIndexStatus {
  state: 'idle' | 'scanning' | 'ready' | 'error';
  indexedFiles: number;
  indexedDirs: number;
  approxMemoryBytes: number;
  durationMs: number;
  roots: string[];
  includeAllFiles: boolean;
  error?: string;
}

export interface DiskFileSearchHit {
  filePath: string;
  fileName: string;
  dirPath: string;
  ext: string;
  size: number;
  modified: number;
  score: number;
}

export interface DiskContentSearchHit {
  filePath: string;
  fileName: string;
  dirPath: string;
  line: number;
  colStart: number;
  colEnd: number;
  lineText: string;
  source: 'disk' | 'workspace';
}

export interface NormalizedDiskSearchConfig {
  enabled: boolean;
  scope: DiskSearchScope;
  customDirs: string[];
  includeAllFiles: boolean;
}

export const DEFAULT_DISK_INDEX_STATUS: DiskIndexStatus = {
  state: 'idle',
  indexedFiles: 0,
  indexedDirs: 0,
  approxMemoryBytes: 0,
  durationMs: 0,
  roots: [],
  includeAllFiles: false,
};

export function normalizeDiskSearchConfig(
  settings?: Partial<EditorSettings> | null
): NormalizedDiskSearchConfig {
  const scope: DiskSearchScope =
    settings?.diskSearchScope === 'user-home' ||
    settings?.diskSearchScope === 'custom' ||
    settings?.diskSearchScope === 'all-drives'
      ? settings.diskSearchScope
      : 'all-drives';

  const rawDirs = Array.isArray(settings?.diskSearchCustomDirs)
    ? settings.diskSearchCustomDirs
    : [];
  const seen = new Set<string>();
  const customDirs: string[] = [];
  for (const dir of rawDirs) {
    if (typeof dir !== 'string') continue;
    const trimmed = dir.trim();
    if (!trimmed) continue;
    const key = normalizePathForDedup(trimmed);
    if (seen.has(key)) continue;
    seen.add(key);
    customDirs.push(trimmed);
  }

  return {
    enabled: settings?.diskSearchEnabled !== false,
    scope,
    customDirs,
    includeAllFiles: Boolean(settings?.diskSearchIncludeAllFiles),
  };
}

export function normalizePathForDedup(filePath: string): string {
  return filePath.trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

export interface ParsedEverythingQuery {
  textTokens: string[];
  extFilters: string[];
}

/**
 * Parses an Everything-style query string into AND-ed filename/path tokens
 * plus optional `ext:md` / `ext:md;todo` extension filters.
 */
export function parseEverythingQuery(query: string): ParsedEverythingQuery {
  const parts = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  const textTokens: string[] = [];
  const extFilters: string[] = [];

  for (const part of parts) {
    if (part.startsWith('ext:') && part.length > 4) {
      const exts = part
        .slice(4)
        .split(/[;,]/)
        .map((s) => s.replace(/^\./, '').trim())
        .filter(Boolean);
      for (const ext of exts) {
        if (!extFilters.includes(ext)) extFilters.push(ext);
      }
      continue;
    }
    textTokens.push(part);
  }

  return { textTokens, extFilters };
}

/**
 * Scores a file against an Everything-style multi-token query.
 * Every token must match either the file name or full path (AND semantics).
 * Returns -1 when there is no match.
 */
export function scoreEverythingPathMatch(
  fileName: string,
  fullPath: string,
  query: string
): number {
  const trimmed = query.trim();
  if (!trimmed) return 10;

  const { textTokens, extFilters } = parseEverythingQuery(trimmed);
  const nameLower = fileName.toLowerCase();
  const pathLower = fullPath.replace(/\\/g, '/').toLowerCase();

  if (extFilters.length > 0) {
    const dotIdx = nameLower.lastIndexOf('.');
    const ext = dotIdx >= 0 ? nameLower.slice(dotIdx + 1) : '';
    if (!ext || !extFilters.includes(ext)) {
      return -1;
    }
  }

  if (textTokens.length === 0) {
    return 60;
  }

  let score = 0;
  for (const tok of textTokens) {
    if (nameLower === tok) {
      score += 180;
    } else if (nameLower.startsWith(tok)) {
      score += 120;
    } else {
      const nameIdx = nameLower.indexOf(tok);
      if (nameIdx !== -1) {
        score += Math.max(45, 95 - nameIdx);
      } else {
        const pathIdx = pathLower.indexOf(tok);
        if (pathIdx !== -1) {
          score += 30;
        } else {
          // Subsequence fuzzy fallback on basename for single-token queries
          if (textTokens.length === 1 && tok.length >= 2) {
            let ti = 0;
            for (let i = 0; i < nameLower.length && ti < tok.length; i++) {
              if (nameLower[i] === tok[ti]) ti++;
            }
            if (ti === tok.length) {
              score += 18;
              continue;
            }
          }
          return -1;
        }
      }
    }
  }

  // Prefer shorter filenames slightly when scores tie
  score += Math.max(0, 20 - Math.min(20, Math.floor(fileName.length / 4)));
  return score;
}

export function formatMemoryBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatScanDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '< 1 ms';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(Math.round(ms / 100) / 10).toFixed(1)} s`;
}

export interface SnippetWindow {
  before: string;
  match: string;
  after: string;
}

/**
 * Extracts a compact, centered snippet around [colStart, colEnd) for clean single-line display.
 */
export function extractMatchedSnippetWindow(
  lineText: string,
  colStart: number,
  colEnd: number,
  maxChars: number = 120
): SnippetWindow {
  const safeStart = Math.max(0, Math.min(lineText.length, colStart));
  const safeEnd = Math.max(safeStart, Math.min(lineText.length, colEnd));

  if (lineText.length <= maxChars) {
    return {
      before: lineText.slice(0, safeStart),
      match: lineText.slice(safeStart, safeEnd),
      after: lineText.slice(safeEnd),
    };
  }

  const matchLen = safeEnd - safeStart;
  const sideBudget = Math.max(18, Math.floor((maxChars - matchLen) / 2));
  const winStart = Math.max(0, safeStart - sideBudget);
  const winEnd = Math.min(lineText.length, Math.max(safeEnd + sideBudget, winStart + maxChars));

  const prefix = winStart > 0 ? '…' : '';
  const suffix = winEnd < lineText.length ? '…' : '';

  return {
    before: `${prefix}${lineText.slice(winStart, safeStart)}`,
    match: lineText.slice(safeStart, safeEnd),
    after: `${lineText.slice(safeEnd, winEnd)}${suffix}`,
  };
}

export function getDiskScopeLabel(scope: DiskSearchScope): string {
  if (scope === 'user-home') return trText('用户主目录', 'Home Directory');
  if (scope === 'custom') return trText('自定义目录', 'Custom Folders');
  return trText('全磁盘', 'All Drives');
}

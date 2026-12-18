import type { DocKind } from '../types/editor';

export interface DocumentSnapshot {
  id: string;
  docKey: string;
  title: string;
  docKind: DocKind;
  content: string;
  createdAt: number;
  reason: 'auto' | 'manual' | 'before-restore';
  charCount: number;
}

const HISTORY_STORAGE_KEY = 'marklite.localHistory.v1';
const MAX_SNAPSHOTS_PER_DOC = 20;
const MAX_TOTAL_SNAPSHOTS = 140;
const MAX_CONTENT_LENGTH = 260_000;
const MIN_AUTO_INTERVAL_MS = 25_000;

function safeLoadAll(): DocumentSnapshot[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is DocumentSnapshot =>
        item &&
        typeof item.id === 'string' &&
        typeof item.docKey === 'string' &&
        typeof item.content === 'string' &&
        typeof item.createdAt === 'number'
    );
  } catch {
    return [];
  }
}

function safeSaveAll(items: DocumentSnapshot[]): void {
  if (typeof window === 'undefined') return;
  let list = items.slice(0, MAX_TOTAL_SNAPSHOTS);
  while (list.length > 0) {
    try {
      window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(list));
      return;
    } catch {
      // Trim oldest 20% if localStorage quota is tight
      list = list.slice(0, Math.max(1, Math.floor(list.length * 0.8) - 1));
    }
  }
}

export function getSnapshotDocKey(docId: string, filePath?: string): string {
  return filePath ? `path:${filePath.trim().toLowerCase()}` : `id:${docId}`;
}

export function listDocumentSnapshots(docId: string, filePath?: string): DocumentSnapshot[] {
  const key = getSnapshotDocKey(docId, filePath);
  return safeLoadAll()
    .filter((s) => s.docKey === key)
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function recordDocumentSnapshot(params: {
  docId: string;
  filePath?: string;
  title: string;
  docKind?: DocKind;
  content: string;
  reason?: 'auto' | 'manual' | 'before-restore';
}): DocumentSnapshot | null {
  const { docId, filePath, title, docKind = 'markdown', content, reason = 'auto' } = params;
  if (docKind === 'pdf') return null;
  if (!content.trim() || content.length > MAX_CONTENT_LENGTH) return null;

  const key = getSnapshotDocKey(docId, filePath);
  const all = safeLoadAll();
  const existingForDoc = all
    .filter((s) => s.docKey === key)
    .sort((a, b) => b.createdAt - a.createdAt);

  const latest = existingForDoc[0];
  if (latest) {
    if (latest.content === content) return null;
    if (reason === 'auto' && Date.now() - latest.createdAt < MIN_AUTO_INTERVAL_MS) {
      return null;
    }
  }

  const snap: DocumentSnapshot = {
    id: `snap-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    docKey: key,
    title: title || '无标题',
    docKind,
    content,
    createdAt: Date.now(),
    reason,
    charCount: content.length,
  };

  const keptForDoc = [snap, ...existingForDoc].slice(0, MAX_SNAPSHOTS_PER_DOC);
  const others = all.filter((s) => s.docKey !== key);
  const merged = [...keptForDoc, ...others].sort((a, b) => b.createdAt - a.createdAt);
  safeSaveAll(merged);
  return snap;
}

export function deleteDocumentSnapshot(snapshotId: string): void {
  const all = safeLoadAll().filter((s) => s.id !== snapshotId);
  safeSaveAll(all);
}

export function clearDocumentSnapshots(docId: string, filePath?: string): void {
  const key = getSnapshotDocKey(docId, filePath);
  const all = safeLoadAll().filter((s) => s.docKey !== key);
  safeSaveAll(all);
}

export interface SnapshotDiffStats {
  addedLines: number;
  removedLines: number;
  previewLines: Array<{ type: 'same' | 'add' | 'remove'; text: string }>;
}

/**
 * Computes a fast line-based diff summary between a historical snapshot and current content.
 */
export function computeSimpleLineDiff(
  snapshotContent: string,
  currentContent: string
): SnapshotDiffStats {
  const oldLines = snapshotContent.split('\n');
  const newLines = currentContent.split('\n');
  const oldSet = new Map<string, number>();
  for (const l of oldLines) oldSet.set(l, (oldSet.get(l) || 0) + 1);
  const newSet = new Map<string, number>();
  for (const l of newLines) newSet.set(l, (newSet.get(l) || 0) + 1);

  let addedLines = 0;
  let removedLines = 0;
  for (const [line, count] of newSet) {
    const prev = oldSet.get(line) || 0;
    if (count > prev) addedLines += count - prev;
  }
  for (const [line, count] of oldSet) {
    const next = newSet.get(line) || 0;
    if (count > next) removedLines += count - next;
  }

  const previewLines: Array<{ type: 'same' | 'add' | 'remove'; text: string }> = [];
  const maxLen = Math.min(Math.max(oldLines.length, newLines.length), 120);
  for (let i = 0; i < maxLen; i++) {
    const o = oldLines[i];
    const n = newLines[i];
    if (o === n && o !== undefined) {
      previewLines.push({ type: 'same', text: o });
    } else {
      if (o !== undefined) previewLines.push({ type: 'remove', text: o });
      if (n !== undefined) previewLines.push({ type: 'add', text: n });
    }
    if (previewLines.length >= 90) break;
  }

  return { addedLines, removedLines, previewLines };
}

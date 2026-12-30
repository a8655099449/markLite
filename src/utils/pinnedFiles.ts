import type { DocKind, MarkdownDocument, PinnedFileEntry } from '../types/editor';

export function normalizePinnedFilePath(filePath: string): string {
  return (filePath || '').trim().replace(/\\/g, '/').toLowerCase();
}

export function parsePinnedFiles(raw: string | null): PinnedFileEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: PinnedFileEntry[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const fp = typeof item.filePath === 'string' ? item.filePath.trim() : '';
      if (!fp) continue;
      const norm = normalizePinnedFilePath(fp);
      if (seen.has(norm)) continue;
      seen.add(norm);
      out.push({
        filePath: fp,
        title:
          typeof item.title === 'string' && item.title.trim()
            ? item.title.trim()
            : fp.split(/[\\/]/).pop() || '无标题',
        ...(typeof item.docKind === 'string' ? { docKind: item.docKind as DocKind } : {}),
        pinnedAt: typeof item.pinnedAt === 'number' ? item.pinnedAt : Date.now(),
      });
    }
    return out;
  } catch {
    return [];
  }
}

export function mergeInitialPinnedFiles(
  persisted: readonly PinnedFileEntry[],
  openDocs: readonly MarkdownDocument[]
): PinnedFileEntry[] {
  const result = [...persisted];
  const seen = new Set(result.map((item) => normalizePinnedFilePath(item.filePath)));
  for (const doc of openDocs) {
    if (!doc.isPinned || !doc.filePath?.trim()) continue;
    const norm = normalizePinnedFilePath(doc.filePath);
    if (seen.has(norm)) continue;
    seen.add(norm);
    result.push({
      filePath: doc.filePath,
      title: doc.title || doc.filePath.split(/[\\/]/).pop() || '无标题',
      ...(doc.docKind ? { docKind: doc.docKind } : {}),
      pinnedAt: doc.updatedAt || Date.now(),
    });
  }
  return result;
}

export function isFilePathPinned(
  pinnedFiles: readonly PinnedFileEntry[],
  filePath?: string
): boolean {
  if (!filePath?.trim()) return false;
  const norm = normalizePinnedFilePath(filePath);
  return pinnedFiles.some((item) => normalizePinnedFilePath(item.filePath) === norm);
}

export function upsertPinnedFile(
  pinnedFiles: readonly PinnedFileEntry[],
  entry: { filePath: string; title: string; docKind?: DocKind; pinnedAt?: number }
): PinnedFileEntry[] {
  const fp = entry.filePath.trim();
  if (!fp) return [...pinnedFiles];
  const norm = normalizePinnedFilePath(fp);
  const existingIdx = pinnedFiles.findIndex(
    (item) => normalizePinnedFilePath(item.filePath) === norm
  );
  if (existingIdx !== -1) {
    const existing = pinnedFiles[existingIdx];
    const next = [...pinnedFiles];
    next[existingIdx] = {
      ...existing,
      filePath: fp,
      title: entry.title || existing.title,
      ...(entry.docKind ? { docKind: entry.docKind } : {}),
    };
    return next;
  }
  return [
    ...pinnedFiles,
    {
      filePath: fp,
      title: entry.title || fp.split(/[\\/]/).pop() || '无标题',
      ...(entry.docKind ? { docKind: entry.docKind } : {}),
      pinnedAt: entry.pinnedAt ?? Date.now(),
    },
  ];
}

export function removePinnedFile(
  pinnedFiles: readonly PinnedFileEntry[],
  filePath: string
): PinnedFileEntry[] {
  if (!filePath?.trim()) return [...pinnedFiles];
  const norm = normalizePinnedFilePath(filePath);
  return pinnedFiles.filter((item) => normalizePinnedFilePath(item.filePath) !== norm);
}

export function renamePinnedFile(
  pinnedFiles: readonly PinnedFileEntry[],
  oldPath: string,
  nextPath: string,
  nextTitle?: string
): PinnedFileEntry[] {
  if (!oldPath?.trim() || !nextPath?.trim()) return [...pinnedFiles];
  const normOld = normalizePinnedFilePath(oldPath);
  return pinnedFiles.map((item) => {
    if (normalizePinnedFilePath(item.filePath) !== normOld) return item;
    return {
      ...item,
      filePath: nextPath,
      title: nextTitle?.trim() || item.title,
    };
  });
}

export type SidebarPinnedItem =
  | {
      kind: 'open';
      key: string;
      doc: MarkdownDocument;
    }
  | {
      kind: 'closed-file';
      key: string;
      entry: PinnedFileEntry;
    };

/**
 * Combines currently open pinned tabs and persisted pinned local files (even when their tabs are closed),
 * deduplicating by normalized filePath while preserving stable order.
 */
export function mergeSidebarPinnedItems(
  documents: readonly MarkdownDocument[],
  pinnedFiles: readonly PinnedFileEntry[]
): SidebarPinnedItem[] {
  const openByPath = new Map<string, MarkdownDocument>();
  for (const doc of documents) {
    if (doc.filePath?.trim()) {
      openByPath.set(normalizePinnedFilePath(doc.filePath), doc);
    }
  }

  const items: SidebarPinnedItem[] = [];
  const emittedDocIds = new Set<string>();
  const emittedPaths = new Set<string>();

  // 1. Emit persisted pinned files in user's pinned order (bound to open doc if currently open)
  for (const entry of pinnedFiles) {
    const norm = normalizePinnedFilePath(entry.filePath);
    if (emittedPaths.has(norm)) continue;
    emittedPaths.add(norm);
    const openDoc = openByPath.get(norm);
    if (openDoc) {
      emittedDocIds.add(openDoc.id);
      items.push({ kind: 'open', key: `open:${openDoc.id}`, doc: openDoc });
    } else {
      items.push({ kind: 'closed-file', key: `file:${norm}`, entry });
    }
  }

  // 2. Emit any other open pinned docs (e.g. unsaved drafts or freshly pinned docs not yet in pinnedFiles)
  for (const doc of documents) {
    if (!doc.isPinned || emittedDocIds.has(doc.id)) continue;
    if (doc.filePath?.trim()) {
      const norm = normalizePinnedFilePath(doc.filePath);
      if (emittedPaths.has(norm)) continue;
      emittedPaths.add(norm);
    }
    emittedDocIds.add(doc.id);
    items.push({ kind: 'open', key: `open:${doc.id}`, doc });
  }

  return items;
}

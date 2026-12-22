/**
 * Clipboard History Store (uTools-grade text, code, link & screenshot history manager)
 *
 * Pure reducers + resilient localStorage persistence (`marklite:clipboard-history:v1`)
 * with automatic deduplication, smart category tagging, pin/favorite protection,
 * keyword filtering, and cross-window storage event sync.
 */

export type ClipboardItemCategory =
  | 'json'
  | 'url'
  | 'color'
  | 'timestamp'
  | 'code'
  | 'image'
  | 'text';

export interface ClipboardHistoryEntry {
  id: string;
  kind: 'text' | 'image';
  text: string;
  preview: string;
  imageDataUrl?: string;
  imagePath?: string;
  thumbnailDataUrl?: string;
  width?: number;
  height?: number;
  byteSize?: number;
  isNative?: boolean;
  charCount: number;
  category: ClipboardItemCategory;
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
}

const CLIPBOARD_STORAGE_KEY = 'marklite:clipboard-history:v1';
const MAX_CLIPBOARD_ENTRIES = 64;
const MAX_PERSISTED_TEXT_LEN = 12000;
const MAX_PERSISTED_IMAGE_URL_LEN = 96000;

type Listener = () => void;
const listeners = new Set<Listener>();
let cachedEntries: ClipboardHistoryEntry[] | null = null;

export function detectClipboardCategory(text: string, kind: 'text' | 'image'): ClipboardItemCategory {
  if (kind === 'image') return 'image';
  const s = text.trim();
  if (/^https?:\/\/\S+$/i.test(s)) return 'url';
  if (/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(s) || /^(?:rgb|hsl)a?\(/i.test(s)) {
    return 'color';
  }
  if (/^\d{10}$/.test(s) || /^\d{13}$/.test(s)) return 'timestamp';
  if ((s.startsWith('{') && s.endsWith('}')) || (s.startsWith('[') && s.endsWith(']'))) {
    try {
      const parsed = JSON.parse(s);
      if (parsed && typeof parsed === 'object') return 'json';
    } catch {
      // fall through
    }
  }
  if (
    /[{};()=>]/.test(s) &&
    (/\b(?:const|let|var|function|import|export|return|class|interface|SELECT|INSERT|FROM|def|fn|pub)\b/.test(
      s
    ) ||
      s.includes('\n'))
  ) {
    return 'code';
  }
  return 'text';
}

function makeClipId(now: number): string {
  return `clip-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function buildCompactPreview(text: string, kind: 'text' | 'image'): string {
  if (kind === 'image') {
    return text.trim() || '截图 / 图片';
  }
  return text.replace(/\s+/g, ' ').trim().slice(0, 140);
}

/**
 * Pure reducer: inserts or bumps a clipboard entry to the top while preserving pinned ordering
 * and enforcing capacity bounds.
 */
export function upsertClipboardEntryList(
  existing: ReadonlyArray<ClipboardHistoryEntry>,
  payload: {
    kind?: 'text' | 'image';
    text: string;
    imageDataUrl?: string;
    now?: number;
  }
): ClipboardHistoryEntry[] {
  const kind = payload.kind ?? (payload.imageDataUrl ? 'image' : 'text');
  const rawText = payload.text ?? '';
  if (kind === 'text' && !rawText.trim()) {
    return [...existing];
  }
  if (kind === 'image' && !payload.imageDataUrl) {
    return [...existing];
  }

  const now = payload.now ?? Date.now();
  const cappedText =
    rawText.length > MAX_PERSISTED_TEXT_LEN
      ? rawText.slice(0, MAX_PERSISTED_TEXT_LEN)
      : rawText;

  const dupIdx = existing.findIndex((item) =>
    kind === 'image'
      ? item.kind === 'image' && item.imageDataUrl === payload.imageDataUrl
      : item.kind === 'text' && item.text === cappedText
  );

  let updatedEntry: ClipboardHistoryEntry;
  const rest: ClipboardHistoryEntry[] = [];

  if (dupIdx >= 0) {
    const prev = existing[dupIdx];
    updatedEntry = {
      ...prev,
      updatedAt: now,
    };
    for (let i = 0; i < existing.length; i++) {
      if (i !== dupIdx) rest.push(existing[i]);
    }
  } else {
    updatedEntry = {
      id: makeClipId(now),
      kind,
      text: cappedText,
      preview: buildCompactPreview(cappedText, kind),
      imageDataUrl:
        payload.imageDataUrl && payload.imageDataUrl.length <= MAX_PERSISTED_IMAGE_URL_LEN
          ? payload.imageDataUrl
          : kind === 'image'
            ? payload.imageDataUrl
            : undefined,
      charCount: rawText.length,
      category: detectClipboardCategory(cappedText, kind),
      pinned: false,
      createdAt: now,
      updatedAt: now,
    };
    rest.push(...existing);
  }

  const merged = [updatedEntry, ...rest];
  const pinned = merged.filter((e) => e.pinned).sort((a, b) => b.updatedAt - a.updatedAt);
  const unpinned = merged.filter((e) => !e.pinned).sort((a, b) => b.updatedAt - a.updatedAt);
  const maxUnpinned = Math.max(8, MAX_CLIPBOARD_ENTRIES - pinned.length);
  return [...pinned, ...unpinned.slice(0, maxUnpinned)];
}

export function togglePinClipboardEntryList(
  existing: ReadonlyArray<ClipboardHistoryEntry>,
  id: string
): ClipboardHistoryEntry[] {
  const mapped = existing.map((e) => (e.id === id ? { ...e, pinned: !e.pinned } : e));
  const pinned = mapped.filter((e) => e.pinned).sort((a, b) => b.updatedAt - a.updatedAt);
  const unpinned = mapped.filter((e) => !e.pinned).sort((a, b) => b.updatedAt - a.updatedAt);
  return [...pinned, ...unpinned];
}

export function removeClipboardEntryList(
  existing: ReadonlyArray<ClipboardHistoryEntry>,
  id: string
): ClipboardHistoryEntry[] {
  return existing.filter((e) => e.id !== id);
}

export function clearUnpinnedClipboardEntryList(
  existing: ReadonlyArray<ClipboardHistoryEntry>
): ClipboardHistoryEntry[] {
  return existing.filter((e) => e.pinned);
}

export function filterClipboardEntryList(
  existing: ReadonlyArray<ClipboardHistoryEntry>,
  query: string,
  kindFilter: 'all' | 'text' | 'image' = 'all'
): ClipboardHistoryEntry[] {
  const byKind =
    kindFilter === 'all' ? existing : existing.filter((item) => item.kind === kindFilter);
  const q = query.trim().toLowerCase();
  if (!q) return [...byKind];
  const tokens = q.split(/\s+/).filter(Boolean);
  return byKind.filter((item) => {
    const dimHint = item.width && item.height ? `${item.width}x${item.height} ${item.width}×${item.height}` : '';
    const hay = `${item.text} ${item.preview} ${item.category} ${dimHint} ${item.kind === 'image' ? '图片 截图 image img png' : '文本 text'}`.toLowerCase();
    return tokens.every((tk) => hay.includes(tk));
  });
}

// ============================================================================
// Browser / Tauri localStorage Persistence & Pub-Sub
// ============================================================================

function notifyListeners(): void {
  for (const fn of listeners) {
    fn();
  }
}

export function loadClipboardHistory(): ClipboardHistoryEntry[] {
  if (cachedEntries !== null) return cachedEntries;
  if (typeof window === 'undefined') {
    cachedEntries = [];
    return cachedEntries;
  }
  try {
    const raw = window.localStorage.getItem(CLIPBOARD_STORAGE_KEY);
    if (!raw) {
      cachedEntries = [];
      return cachedEntries;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      cachedEntries = [];
      return cachedEntries;
    }
    cachedEntries = parsed.filter(
      (item): item is ClipboardHistoryEntry =>
        Boolean(item && typeof item === 'object' && typeof item.id === 'string' && typeof item.text === 'string')
    );
    return cachedEntries;
  } catch {
    cachedEntries = [];
    return cachedEntries;
  }
}

function persistClipboardHistory(next: ClipboardHistoryEntry[]): void {
  cachedEntries = next;
  if (typeof window !== 'undefined') {
    try {
      // Strip oversized inline data URLs before persisting if needed so localStorage never throws QuotaExceededError
      const serializable = next.map((item) =>
        item.imageDataUrl && item.imageDataUrl.length > MAX_PERSISTED_IMAGE_URL_LEN
          ? { ...item, imageDataUrl: undefined, kind: 'text' as const }
          : item
      );
      window.localStorage.setItem(CLIPBOARD_STORAGE_KEY, JSON.stringify(serializable));
    } catch {
      // Fallback: keep top 20 text-only entries if storage is nearly full
      try {
        const light = next
          .filter((e) => e.kind === 'text')
          .slice(0, 20);
        window.localStorage.setItem(CLIPBOARD_STORAGE_KEY, JSON.stringify(light));
      } catch {
        // Ignore storage write error in restricted private browsing
      }
    }
  }
  notifyListeners();
}

export function recordClipboardText(text: string): ClipboardHistoryEntry[] {
  const current = loadClipboardHistory();
  const next = upsertClipboardEntryList(current, { kind: 'text', text });
  persistClipboardHistory(next);
  return next;
}

export function recordClipboardImage(imageDataUrl: string, label = '剪贴板图片'): ClipboardHistoryEntry[] {
  const current = loadClipboardHistory();
  const next = upsertClipboardEntryList(current, {
    kind: 'image',
    text: label,
    imageDataUrl,
  });
  persistClipboardHistory(next);
  return next;
}

export function togglePinClipboardItem(id: string): ClipboardHistoryEntry[] {
  const next = togglePinClipboardEntryList(loadClipboardHistory(), id);
  persistClipboardHistory(next);
  return next;
}

export function deleteClipboardItem(id: string): ClipboardHistoryEntry[] {
  const next = removeClipboardEntryList(loadClipboardHistory(), id);
  persistClipboardHistory(next);
  return next;
}

export function clearUnpinnedClipboardItems(): ClipboardHistoryEntry[] {
  const next = clearUnpinnedClipboardEntryList(loadClipboardHistory());
  persistClipboardHistory(next);
  return next;
}

export function subscribeClipboardHistory(listener: Listener): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === CLIPBOARD_STORAGE_KEY) {
      cachedEntries = null;
      loadClipboardHistory();
      notifyListeners();
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }
  return () => {
    listeners.delete(listener);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
}

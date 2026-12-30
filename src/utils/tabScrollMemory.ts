export interface ScrollPaneOffset {
  scrollTop: number;
  scrollLeft: number;
}

export type DocScrollSnapshot = Record<string, ScrollPaneOffset>;

const IGNORED_CONTAINER_SELECTOR =
  '[role="dialog"], [role="menu"], [role="listbox"], [data-scroll-ignore="true"]';

/**
 * Resolves a stable scroll pane key for a scrollable element inside the editor viewport.
 * Returns null if the element is a transient overlay/modal or too small to be a main scroll pane.
 */
export function resolveScrollPaneKey(el: Element | null): string | null {
  if (!el || !(el instanceof HTMLElement)) return null;
  if (el.closest(IGNORED_CONTAINER_SELECTOR)) return null;

  const explicit = el.dataset.scrollPane?.trim();
  if (explicit) return explicit;

  // Fallback for generic viewers (Word, Spreadsheet, PDF, JSON, etc.)
  if (el.clientHeight < 120) return null;
  const scrollableY = el.scrollHeight > el.clientHeight + 4;
  const scrollableX = el.scrollWidth > el.clientWidth + 4;
  if (!scrollableY && !scrollableX) return null;

  return 'main';
}

export function isSameScrollOffset(
  a: ScrollPaneOffset | undefined,
  b: ScrollPaneOffset
): boolean {
  if (!a) return false;
  return (
    Math.abs(a.scrollTop - b.scrollTop) < 1 &&
    Math.abs(a.scrollLeft - b.scrollLeft) < 1
  );
}

/**
 * Captures current scroll offsets of all eligible scroll panes inside `viewportEl`.
 */
export function captureViewportScrollSnapshot(
  viewportEl: HTMLElement | null
): DocScrollSnapshot {
  const snapshot: DocScrollSnapshot = {};
  if (!viewportEl) return snapshot;

  const explicitPanes = viewportEl.querySelectorAll<HTMLElement>('[data-scroll-pane]');
  explicitPanes.forEach((el) => {
    const key = resolveScrollPaneKey(el);
    if (!key) return;
    snapshot[key] = {
      scrollTop: el.scrollTop,
      scrollLeft: el.scrollLeft,
    };
  });

  if (Object.keys(snapshot).length === 0) {
    const candidates = viewportEl.querySelectorAll<HTMLElement>('div, main, section, article, textarea');
    for (const el of Array.from(candidates)) {
      const key = resolveScrollPaneKey(el);
      if (key === 'main' && (el.scrollTop > 0 || el.scrollLeft > 0)) {
        snapshot.main = {
          scrollTop: el.scrollTop,
          scrollLeft: el.scrollLeft,
        };
        break;
      }
    }
  }

  return snapshot;
}

export interface RestoreViewportResult {
  appliedCount: number;
  /** True when at least one pane still has scrollHeight smaller than target scrollTop (e.g. async render/images). */
  needsMoreContent: boolean;
}

/**
 * Applies saved scroll snapshot to matching panes inside `viewportEl`.
 * For panes without saved offsets (e.g. reused SourceEditor textarea switching to a fresh doc),
 * resets them to 0 so previous document's scroll position never leaks across tabs.
 */
export function applyScrollSnapshotToViewport(
  viewportEl: HTMLElement | null,
  snapshot: DocScrollSnapshot | undefined,
  options?: {
    resetMissingToTop?: boolean;
    onAfterApplyPane?: (paneKey: string, el: HTMLElement) => void;
  }
): RestoreViewportResult {
  if (!viewportEl) return { appliedCount: 0, needsMoreContent: false };

  let appliedCount = 0;
  let needsMoreContent = false;
  const matchedExplicit = new Set<string>();

  const explicitPanes = viewportEl.querySelectorAll<HTMLElement>('[data-scroll-pane]');
  explicitPanes.forEach((el) => {
    const key = resolveScrollPaneKey(el);
    if (!key) return;
    matchedExplicit.add(key);
    const saved = snapshot?.[key];
    if (saved) {
      const maxTop = Math.max(0, el.scrollHeight - el.clientHeight);
      const maxLeft = Math.max(0, el.scrollWidth - el.clientWidth);
      if (saved.scrollTop > maxTop + 4) {
        needsMoreContent = true;
      }
      const nextTop = Math.min(maxTop, Math.max(0, saved.scrollTop));
      const nextLeft = Math.min(maxLeft, Math.max(0, saved.scrollLeft));
      if (Math.abs(el.scrollTop - nextTop) >= 1) {
        el.scrollTop = nextTop;
      }
      if (Math.abs(el.scrollLeft - nextLeft) >= 1) {
        el.scrollLeft = nextLeft;
      }
      appliedCount++;
      options?.onAfterApplyPane?.(key, el);
    } else if (options?.resetMissingToTop) {
      if (el.scrollTop !== 0) el.scrollTop = 0;
      if (el.scrollLeft !== 0) el.scrollLeft = 0;
      options?.onAfterApplyPane?.(key, el);
    }
  });

  if (matchedExplicit.size === 0 && snapshot?.main) {
    const saved = snapshot.main;
    const candidates = viewportEl.querySelectorAll<HTMLElement>('div, main, section, article, textarea');
    for (const el of Array.from(candidates)) {
      if (resolveScrollPaneKey(el) !== 'main') continue;
      const maxTop = Math.max(0, el.scrollHeight - el.clientHeight);
      const maxLeft = Math.max(0, el.scrollWidth - el.clientWidth);
      if (saved.scrollTop > maxTop + 4) {
        needsMoreContent = true;
      }
      el.scrollTop = Math.min(maxTop, Math.max(0, saved.scrollTop));
      el.scrollLeft = Math.min(maxLeft, Math.max(0, saved.scrollLeft));
      appliedCount++;
      options?.onAfterApplyPane?.('main', el);
      break;
    }
  }

  return { appliedCount, needsMoreContent };
}

export class TabScrollMemoryStore {
  private map = new Map<string, DocScrollSnapshot>();

  get(docId: string): DocScrollSnapshot | undefined {
    return this.map.get(docId);
  }

  getPaneOffset(docId: string, paneKey: string): ScrollPaneOffset | undefined {
    return this.map.get(docId)?.[paneKey];
  }

  setPaneOffset(docId: string, paneKey: string, offset: ScrollPaneOffset): void {
    if (!docId || !paneKey) return;
    const cur = this.map.get(docId) || {};
    cur[paneKey] = {
      scrollTop: Math.max(0, offset.scrollTop),
      scrollLeft: Math.max(0, offset.scrollLeft),
    };
    this.map.set(docId, cur);
  }

  mergeSnapshot(docId: string, snapshot: DocScrollSnapshot): void {
    if (!docId) return;
    const keys = Object.keys(snapshot);
    if (keys.length === 0) return;
    const cur = this.map.get(docId) || {};
    for (const k of keys) {
      cur[k] = {
        scrollTop: Math.max(0, snapshot[k].scrollTop),
        scrollLeft: Math.max(0, snapshot[k].scrollLeft),
      };
    }
    this.map.set(docId, cur);
  }

  delete(docId: string): void {
    this.map.delete(docId);
  }

  clear(): void {
    this.map.clear();
  }
}

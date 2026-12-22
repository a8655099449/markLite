const SCROLLABLE_SELECTOR =
  '.overflow-auto, .overflow-y-auto, .overflow-x-auto, .overflow-scroll, .overflow-y-scroll, .overflow-x-scroll, textarea, pre, select, [data-hover-scrollbar]';

let installed = false;

/**
 * Blink/Chromium ignores `:hover` placed before `::-webkit-scrollbar-thumb` (`crbug.com/41081523`).
 * This lightweight passive observer toggles `data-sb-visible="1"` on the currently hovered
 * (or actively scrolled) scroll container with zero React state or layout thrashing.
 */
export function installHoverScrollbarObserver(): void {
  if (installed || typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  installed = true;

  let hoveredContainer: HTMLElement | null = null;
  let lastTarget: EventTarget | null = null;
  const scrollTimers = new WeakMap<HTMLElement, number>();

  const clearIfIdle = (el: HTMLElement | null) => {
    if (!el) return;
    if (el !== hoveredContainer && !scrollTimers.has(el)) {
      el.removeAttribute('data-sb-visible');
    }
  };

  const syncHoveredFromTarget = (target: EventTarget | null) => {
    if (target === lastTarget) return;
    lastTarget = target;
    const nextContainer =
      target instanceof Element
        ? target.closest<HTMLElement>(SCROLLABLE_SELECTOR)
        : null;
    if (nextContainer === hoveredContainer) return;
    const prev = hoveredContainer;
    hoveredContainer = nextContainer;
    if (prev) {
      clearIfIdle(prev);
    }
    if (nextContainer && nextContainer.getAttribute('data-sb-visible') !== '1') {
      nextContainer.setAttribute('data-sb-visible', '1');
    }
  };

  document.addEventListener(
    'pointerover',
    (e) => {
      syncHoveredFromTarget(e.target);
    },
    { passive: true }
  );

  document.addEventListener(
    'pointermove',
    (e) => {
      syncHoveredFromTarget(e.target);
    },
    { passive: true }
  );

  document.documentElement.addEventListener(
    'pointerleave',
    () => {
      lastTarget = null;
      const prev = hoveredContainer;
      hoveredContainer = null;
      clearIfIdle(prev);
    },
    { passive: true }
  );

  document.addEventListener(
    'scroll',
    (e) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      if (!target.matches(SCROLLABLE_SELECTOR)) return;
      if (target.getAttribute('data-sb-visible') !== '1') {
        target.setAttribute('data-sb-visible', '1');
      }
      const existingTimer = scrollTimers.get(target);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
      }
      const timerId = window.setTimeout(() => {
        scrollTimers.delete(target);
        clearIfIdle(target);
      }, 850);
      scrollTimers.set(target, timerId);
    },
    { capture: true, passive: true }
  );
}

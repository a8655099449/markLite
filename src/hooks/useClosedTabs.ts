import { useCallback, useRef, useState } from 'react';
import type { MarkdownDocument } from '../types/editor';

const MAX_CLOSED_TABS = 15;

/**
 * Maintains a bounded LIFO stack of recently closed documents so users can
 * restore accidentally closed tabs via Ctrl+Shift+T or the tab context menu.
 */
export function useClosedTabs() {
  const stackRef = useRef<MarkdownDocument[]>([]);
  const [closedCount, setClosedCount] = useState(0);

  const pushClosedTab = useCallback((doc: MarkdownDocument) => {
    const next = [doc, ...stackRef.current.filter((item) => item.id !== doc.id)].slice(
      0,
      MAX_CLOSED_TABS
    );
    stackRef.current = next;
    setClosedCount(next.length);
  }, []);

  const popClosedTab = useCallback((): MarkdownDocument | null => {
    if (stackRef.current.length === 0) return null;
    const [latest, ...rest] = stackRef.current;
    stackRef.current = rest;
    setClosedCount(rest.length);
    return latest;
  }, []);

  return {
    closedCount,
    pushClosedTab,
    popClosedTab,
  };
}

import { clampSelections, type CursorSelection } from './multiCursor';

export interface EditorHistoryEntry {
  value: string;
  /** Selection state AFTER this edit (used when redoing to this entry). */
  selections: CursorSelection[];
  primaryIndex: number;
  /** Selection state immediately BEFORE this edit (used when undoing this entry). */
  beforeSelections: CursorSelection[];
  beforePrimaryIndex: number;
}

export interface EditorHistoryState {
  docId?: string;
  stack: EditorHistoryEntry[];
  index: number;
  lastInputAt: number;
}

export const MAX_EDITOR_HISTORY_ENTRIES = 200;
export const EDITOR_TYPING_COALESCE_MS = 450;

/**
 * Infers the exact selection range in `prevValue` that was replaced to produce `nextValue`.
 * This guarantees accurate pre-edit caret restoration on Ctrl+Z even if React selection state
 * had not yet caught up with a recent click before the first keystroke.
 */
export function inferPreEditSelectionFromDiff(
  prevValue: string,
  nextValue: string
): CursorSelection {
  if (prevValue === nextValue) {
    return { anchor: 0, focus: 0 };
  }

  let prefix = 0;
  const minLen = Math.min(prevValue.length, nextValue.length);
  while (prefix < minLen && prevValue.charCodeAt(prefix) === nextValue.charCodeAt(prefix)) {
    prefix++;
  }

  let prevEnd = prevValue.length;
  let nextEnd = nextValue.length;
  while (
    prevEnd > prefix &&
    nextEnd > prefix &&
    prevValue.charCodeAt(prevEnd - 1) === nextValue.charCodeAt(nextEnd - 1)
  ) {
    prevEnd--;
    nextEnd--;
  }

  return { anchor: prefix, focus: prevEnd };
}

export function createInitialEditorHistory(
  docId: string | undefined,
  value: string,
  initialSelection: CursorSelection = { anchor: 0, focus: 0 }
): EditorHistoryState {
  const clamped = clampSelections([initialSelection], value.length, 0);
  return {
    docId,
    stack: [
      {
        value,
        selections: clamped.selections,
        primaryIndex: clamped.primaryIndex,
        beforeSelections: clamped.selections,
        beforePrimaryIndex: clamped.primaryIndex,
      },
    ],
    index: 0,
    lastInputAt: 0,
  };
}

export interface CommitHistoryParams {
  nextValue: string;
  nextSelections: CursorSelection[];
  nextPrimaryIndex: number;
  beforeSelections?: CursorSelection[];
  beforePrimaryIndex?: number;
  coalesce?: boolean;
  now?: number;
}

/**
 * Records an edit into the history stack while preserving the pre-edit selection
 * of the start of each typing burst so Undo always returns to where the edit happened
 * (never snapping back to offset 0 at the top of the document).
 */
export function commitEditorHistoryEntry(
  history: EditorHistoryState,
  params: CommitHistoryParams
): { selections: CursorSelection[]; primaryIndex: number } {
  const now = params.now ?? Date.now();
  const clampedAfter = clampSelections(
    params.nextSelections,
    params.nextValue.length,
    params.nextPrimaryIndex
  );

  const current = history.stack[history.index];
  const prevValue = current ? current.value : '';

  const canCoalesce =
    Boolean(params.coalesce) &&
    history.index > 0 &&
    Boolean(current) &&
    current.selections.length === clampedAfter.selections.length &&
    now - history.lastInputAt < EDITOR_TYPING_COALESCE_MS &&
    Math.abs(params.nextValue.length - prevValue.length) <= 4;

  if (canCoalesce && current) {
    // Preserve the original beforeSelections from the beginning of this coalesced burst!
    history.stack[history.index] = {
      value: params.nextValue,
      selections: clampedAfter.selections,
      primaryIndex: clampedAfter.primaryIndex,
      beforeSelections: current.beforeSelections,
      beforePrimaryIndex: current.beforePrimaryIndex,
    };
  } else {
    let rawBefore: CursorSelection[];
    let rawBeforePrimary: number;

    if (params.beforeSelections && params.beforeSelections.length > 1) {
      rawBefore = params.beforeSelections;
      rawBeforePrimary = params.beforePrimaryIndex ?? 0;
    } else if (prevValue !== params.nextValue) {
      // For single-cursor edits, diffing prevValue vs nextValue gives the exact pre-edit range.
      rawBefore = [inferPreEditSelectionFromDiff(prevValue, params.nextValue)];
      rawBeforePrimary = 0;
    } else if (params.beforeSelections && params.beforeSelections.length > 0) {
      rawBefore = params.beforeSelections;
      rawBeforePrimary = params.beforePrimaryIndex ?? 0;
    } else {
      rawBefore = current ? current.selections : [{ anchor: 0, focus: 0 }];
      rawBeforePrimary = current ? current.primaryIndex : 0;
    }

    const clampedBefore = clampSelections(rawBefore, prevValue.length, rawBeforePrimary);
    const nextStack = history.stack.slice(0, history.index + 1);
    nextStack.push({
      value: params.nextValue,
      selections: clampedAfter.selections,
      primaryIndex: clampedAfter.primaryIndex,
      beforeSelections: clampedBefore.selections,
      beforePrimaryIndex: clampedBefore.primaryIndex,
    });
    if (nextStack.length > MAX_EDITOR_HISTORY_ENTRIES) {
      nextStack.shift();
    }
    history.stack = nextStack;
    history.index = nextStack.length - 1;
  }

  history.lastInputAt = params.coalesce ? now : 0;
  return clampedAfter;
}

export interface HistoryStepResult {
  value: string;
  selections: CursorSelection[];
  primaryIndex: number;
}

/**
 * Steps one edit backward (Undo). Restores the previous text AND the exact selection
 * from right before the undone edit began (so Undo at line 120 stays at line 120).
 */
export function stepEditorHistoryUndo(
  history: EditorHistoryState
): HistoryStepResult | null {
  if (history.index <= 0) return null;
  const undoneEntry = history.stack[history.index];
  history.index -= 1;
  history.lastInputAt = 0;
  const targetEntry = history.stack[history.index];
  const clamped = clampSelections(
    undoneEntry.beforeSelections,
    targetEntry.value.length,
    undoneEntry.beforePrimaryIndex
  );
  return {
    value: targetEntry.value,
    selections: clamped.selections,
    primaryIndex: clamped.primaryIndex,
  };
}

/**
 * Steps one edit forward (Redo). Restores the next text AND its post-edit selection.
 */
export function stepEditorHistoryRedo(
  history: EditorHistoryState
): HistoryStepResult | null {
  if (history.index >= history.stack.length - 1) return null;
  history.index += 1;
  history.lastInputAt = 0;
  const targetEntry = history.stack[history.index];
  const clamped = clampSelections(
    targetEntry.selections,
    targetEntry.value.length,
    targetEntry.primaryIndex
  );
  return {
    value: targetEntry.value,
    selections: clamped.selections,
    primaryIndex: clamped.primaryIndex,
  };
}

/**
 * Computes the minimal scrollTop needed to keep the restored caret visible without
 * unnecessarily jumping the user's current scroll position.
 */
export function resolvePreservedScrollTop(params: {
  currentScrollTop: number;
  viewportHeight: number;
  maxScrollTop: number;
  caretTop: number;
  caretBottom: number;
  margin?: number;
}): number {
  const { currentScrollTop, viewportHeight, maxScrollTop, caretTop, caretBottom } = params;
  const margin = params.margin ?? 28;
  const clampedCurrent = Math.max(0, Math.min(maxScrollTop, currentScrollTop));

  if (viewportHeight <= 0 || maxScrollTop <= 0) {
    return 0;
  }

  const visibleTop = clampedCurrent + margin;
  const visibleBottom = clampedCurrent + Math.max(margin, viewportHeight - margin);

  // Caret is already comfortably inside the viewport — keep exact scroll position!
  if (caretTop >= visibleTop && caretBottom <= visibleBottom) {
    return clampedCurrent;
  }

  if (caretTop < visibleTop) {
    return Math.max(0, Math.min(maxScrollTop, caretTop - margin));
  }

  return Math.max(0, Math.min(maxScrollTop, caretBottom - viewportHeight + margin));
}

/**
 * Computes an interpolated scroll target within a multi-line preview block so split-pane
 * scroll syncing moves smoothly instead of snapping back to the top of long blocks.
 */
export function computeInterpolatedBlockScrollTop(params: {
  lineOneBased: number;
  blockStartLine: number;
  blockEndLine: number;
  blockOffsetTop: number;
  blockHeight: number;
  topPadding?: number;
}): number {
  const {
    lineOneBased,
    blockStartLine,
    blockEndLine,
    blockOffsetTop,
    blockHeight,
    topPadding = 24,
  } = params;
  const span = Math.max(0, blockEndLine - blockStartLine);
  const frac =
    span > 0
      ? Math.max(0, Math.min(1, (lineOneBased - blockStartLine) / (span + 1)))
      : 0;
  return Math.max(0, blockOffsetTop + frac * blockHeight - topPadding);
}

/**
 * Determines whether a scroll event on a split pane should propagate to the sibling pane.
 * Suppresses programmatic scroll echoes and layout-reflow scroll clamps when the user
 * did not recently interact with this pane.
 */
export function shouldEmitUserScrollSync(params: {
  now: number;
  programmaticUntil: number;
  lastUserInteractAt: number;
  userIntentWindowMs?: number;
}): boolean {
  const {
    now,
    programmaticUntil,
    lastUserInteractAt,
    userIntentWindowMs = 650,
  } = params;
  if (now < programmaticUntil) return false;
  if (lastUserInteractAt <= 0) return false;
  return now - lastUserInteractAt <= userIntentWindowMs;
}

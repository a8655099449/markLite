import React, {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { CanvasWidthMode, FormatActionType } from '../types/editor';
import { useI18n } from '../i18n';
import {
  applyFormatAction,
  handleSmartEnter,
  insertImageMarkdown,
  navigateTableCell,
  tokenizeStructuredSourceLine,
  type TextMatch,
} from '../utils/markdown';
import {
  applyMultiBackspace,
  applyMultiDeleteForward,
  applyMultiIndent,
  applyMultiReplace,
  clampSelections,
  detectSlashTrigger,
  filterSlashCommands,
  handlePairBackspace,
  handlePairKey,
  moveMultiCursors,
  normalizeSelection,
  pickCaretOffsetFromCharBoxes,
  selectNextOccurrence,
  type CharBoundingBox,
  type CursorSelection,
  type SlashCommandItem,
} from '../utils/multiCursor';
import { convertClipboardHtmlToMarkdown } from '../utils/richPasteToMarkdown';
import { isCurlCommandText, wrapCurlAsMarkdownBlock } from '../utils/curlParser';
import {
  commitEditorHistoryEntry,
  createInitialEditorHistory,
  resolvePreservedScrollTop,
  shouldEmitUserScrollSync,
  stepEditorHistoryRedo,
  stepEditorHistoryUndo,
  type EditorHistoryState,
} from '../utils/editorHistory';
import { SlashMenuPopup } from './SlashMenuPopup';

export interface SourceEditorHandle {
  applyFormat: (action: FormatActionType) => void;
  insertImage: (alt: string, uri: string) => void;
  replaceAllText: (nextValue: string) => void;
  getSelectedText: () => string;
  cutSelection: () => string;
  pasteTextAtSelection: (text: string) => void;
  selectAll: () => void;
  jumpToLine: (lineOneBased: number) => void;
  scrollToLineSilent: (lineOneBased: number) => void;
  getTopVisibleLine: () => number;
  syncScroll: () => void;
  selectRange: (start: number, end: number, focusEditor?: boolean) => void;
  focus: () => void;
}

interface SourceEditorProps {
  docId?: string;
  language?: string;
  value: string;
  onChange: (nextValue: string) => void;
  onPasteImages?: (files: File[]) => void;
  onEditorBlur?: () => void;
  onContextMenu?: (e: React.MouseEvent<HTMLTextAreaElement>) => void;
  enableMultiCursorSelectWord?: boolean;
  typewriterScroll?: boolean;
  showLineNumbers?: boolean;
  focusMode?: boolean;
  canvasWidth?: CanvasWidthMode;
  isSplitPane?: boolean;
  onScrollRatio?: (ratio: number) => void;
  onScrollLine?: (lineOneBased: number) => void;
  searchMatches?: TextMatch[];
  activeSearchMatchIndex?: number;
}

interface SyntaxSpan {
  start: number;
  end: number;
  cls: string;
}

function tokenizeMarkdownSourceLine(
  lineText: string,
  inFence: boolean,
  fenceLanguage: string
): SyntaxSpan[] {
  if (!lineText) return [];
  if (/^\s*(?:```|~~~)/.test(lineText)) {
    return [{ start: 0, end: lineText.length, cls: 'text-ink-muted/70' }];
  }
  if (inFence) {
    const codeSpans = tokenizeStructuredSourceLine(lineText, fenceLanguage || 'code');
    if (codeSpans.length > 0) {
      return codeSpans;
    }
    return [
      {
        start: 0,
        end: lineText.length,
        cls: 'text-emerald-700/90 dark:text-emerald-400/90',
      },
    ];
  }

  const spans: SyntaxSpan[] = [];
  const headingMatch = lineText.match(/^(\s*#{1,6})(\s+)(.*)$/);
  if (headingMatch) {
    const markerEnd = headingMatch[1].length + headingMatch[2].length;
    spans.push({ start: 0, end: markerEnd, cls: 'text-ink-muted/55' });
    if (markerEnd < lineText.length) {
      spans.push({ start: markerEnd, end: lineText.length, cls: 'text-accent' });
    }
    return spans;
  }

  if (/^\s*(?:[-*_]\s*){3,}$/.test(lineText)) {
    return [{ start: 0, end: lineText.length, cls: 'text-ink-muted/50' }];
  }

  let bodyOffset = 0;
  const quoteMatch = lineText.match(/^(\s*(?:>\s*)+)/);
  if (quoteMatch) {
    spans.push({ start: 0, end: quoteMatch[1].length, cls: 'text-ink-muted/55' });
    bodyOffset = quoteMatch[1].length;
  } else {
    const listMatch = lineText.match(/^(\s*(?:[-*+]|\d+\.)\s+(?:\[[ xX]\]\s+)?)/);
    if (listMatch) {
      spans.push({ start: 0, end: listMatch[1].length, cls: 'text-accent/80' });
      bodyOffset = listMatch[1].length;
    }
  }

  const inlineRegex =
    /(`[^`\n]+`|\[\[[^\]\n]+\]\]|!?\[[^\]\n]*\]\((?:<[^>\n]+>|[^)\n]*)\)|\*\*[^*\n]+\*\*|==[^=\n]+==|~~[^~\n]+~~|\$[^$\n]+\$|(?:^|\s)#[\u4e00-\u9fa5A-Za-z][A-Za-z0-9_\u4e00-\u9fa5/-]{0,31})/g;
  inlineRegex.lastIndex = bodyOffset;
  let m: RegExpExecArray | null;
  while ((m = inlineRegex.exec(lineText)) !== null) {
    const token = m[0];
    const start = m.index;
    const end = start + token.length;
    if (token.startsWith('`')) {
      spans.push({
        start,
        end,
        cls: 'text-amber-700 dark:text-amber-400 bg-subtle/80 rounded-[3px]',
      });
    } else if (token.startsWith('[[')) {
      spans.push({ start, end, cls: 'text-sky-700 dark:text-sky-400' });
    } else if (token.startsWith('![') || token.startsWith('[')) {
      const mid = token.indexOf('](');
      if (mid !== -1) {
        spans.push({ start, end: start + mid + 1, cls: 'text-sky-700 dark:text-sky-400' });
        spans.push({ start: start + mid + 1, end, cls: 'text-ink-muted/60' });
      } else {
        spans.push({ start, end, cls: 'text-sky-700 dark:text-sky-400' });
      }
    } else if (token.startsWith('**')) {
      spans.push({ start, end: start + 2, cls: 'text-ink-muted/50' });
      spans.push({ start: start + 2, end: end - 2, cls: 'text-ink' });
      spans.push({ start: end - 2, end, cls: 'text-ink-muted/50' });
    } else if (token.startsWith('==')) {
      spans.push({
        start,
        end,
        cls: 'bg-amber-200/45 dark:bg-amber-500/25 rounded-[2px]',
      });
    } else if (token.startsWith('~~')) {
      spans.push({ start, end, cls: 'text-ink-muted/65 line-through' });
    } else if (token.startsWith('$')) {
      spans.push({ start, end, cls: 'text-violet-700 dark:text-violet-400' });
    } else if (token.trimStart().startsWith('#')) {
      const hashOffset = token.indexOf('#');
      spans.push({ start: start + hashOffset, end, cls: 'text-accent/90' });
    }
  }

  return spans;
}

export const SourceEditor = React.forwardRef<SourceEditorHandle, SourceEditorProps>(
  (
    {
      docId,
      language,
      value,
      onChange,
      onPasteImages,
      onEditorBlur,
      enableMultiCursorSelectWord = true,
      typewriterScroll = false,
      showLineNumbers = false,
      focusMode = false,
      canvasWidth = 'standard',
      isSplitPane = false,
      onScrollRatio,
      onScrollLine,
      onContextMenu,
      searchMatches = [],
      activeSearchMatchIndex = 0,
    },
    ref
  ) => {
    const { tr } = useI18n();
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const mirrorRef = useRef<HTMLDivElement>(null);
    const gutterInnerRef = useRef<HTMLDivElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const slashAnchorRef = useRef<HTMLSpanElement>(null);
    const [lineOffsets, setLineOffsets] = useState<number[]>([]);

    const [selections, setSelections] = useState<CursorSelection[]>([
      { anchor: 0, focus: 0 },
    ]);
    const [primaryIndex, setPrimaryIndex] = useState<number>(0);

    const isComposingRef = useRef(false);
    const [isComposingState, setIsComposingState] = useState(false);
    const collapseOnSelectRef = useRef(false);
    const pendingNativeSelRef = useRef<{
      sels: CursorSelection[];
      pIdx: number;
      focusEditor: boolean;
      preservedScrollTop?: number;
    } | null>(null);
    const programmaticScrollUntilRef = useRef<number>(0);
    const lastUserScrollAtRef = useRef<number>(0);
    const suppressNextInsertRef = useRef<{
      key: string;
      expectedValue: string;
      selStart: number;
      selEnd: number;
      at: number;
    } | null>(null);
    const preCompositionRef = useRef<{
      value: string;
      selections: CursorSelection[];
      primaryIndex: number;
    } | null>(null);

    const [slashDismissedAt, setSlashDismissedAt] = useState<number | null>(null);
    const [slashActiveIdx, setSlashActiveIdx] = useState<number>(0);
    const [slashPos, setSlashPos] = useState<{ left: number; top: number; above: boolean } | null>(
      null
    );

    const historyRef = useRef<EditorHistoryState>(
      createInitialEditorHistory(docId, value)
    );

    const isMulti = selections.length > 1;

    // Reset history and multi-cursor when switching documents
    useEffect(() => {
      if (historyRef.current.docId !== docId) {
        const initSel = [{ anchor: 0, focus: 0 }];
        historyRef.current = createInitialEditorHistory(docId, value);
        setSelections(initSel);
        setPrimaryIndex(0);
        setSlashDismissedAt(null);
      }
    }, [docId, value]);

    // Sync external value changes (e.g., DirectPreview edit, Find/Replace, disk reload)
    useEffect(() => {
      if (isComposingRef.current) return;
      const h = historyRef.current;
      if (h.docId !== docId) return;
      const current = h.stack[h.index];
      if (!current || current.value !== value) {
        const clamped = commitEditorHistoryEntry(h, {
          nextValue: value,
          nextSelections: selections,
          nextPrimaryIndex: primaryIndex,
          beforeSelections: selections,
          beforePrimaryIndex: primaryIndex,
          coalesce: false,
        });
        setSelections(clamped.selections);
        setPrimaryIndex(clamped.primaryIndex);
      }
    }, [docId, primaryIndex, selections, value]);

    const syncScrollToMirror = useCallback(() => {
      const el = textareaRef.current;
      const mirror = mirrorRef.current;
      if (el && mirror) {
        mirror.scrollTop = el.scrollTop;
        mirror.scrollLeft = el.scrollLeft;
      }
      if (el && gutterInnerRef.current) {
        gutterInnerRef.current.style.transform = `translateY(${-el.scrollTop}px)`;
      }
    }, []);

    const scrollToCharOffset = useCallback(
      (el: HTMLTextAreaElement, offset: number) => {
        const linesBefore = value.slice(0, offset).split('\n').length - 1;
        const totalLines = Math.max(1, value.split('\n').length);
        const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
        if (maxScroll <= 0) return;
        const approxY = (linesBefore / totalLines) * el.scrollHeight;
        el.scrollTop = Math.max(0, Math.min(maxScroll, approxY - el.clientHeight * 0.35));
        syncScrollToMirror();
      },
      [syncScrollToMirror, value]
    );

    const centerCaretInViewport = useCallback(
      (offset: number) => {
        const el = textareaRef.current;
        const mirror = mirrorRef.current;
        if (!el || !mirror) return;
        const lineIdx = value.slice(0, offset).split('\n').length - 1;
        const lineEl = mirror.querySelector<HTMLElement>(
          `[data-line-idx="${lineIdx}"]`
        );
        if (lineEl) {
          const mirrorRect = mirror.getBoundingClientRect();
          const lineRect = lineEl.getBoundingClientRect();
          const relTop = lineRect.top - mirrorRect.top + el.scrollTop;
          const targetScroll = Math.max(0, relTop - el.clientHeight * 0.45);
          el.scrollTop = targetScroll;
          syncScrollToMirror();
          return;
        }
        scrollToCharOffset(el, offset);
      },
      [scrollToCharOffset, syncScrollToMirror, value]
    );

    const applyNativeSelection = useCallback(
      (
        sels: CursorSelection[],
        pIdx: number,
        focusEditor: boolean = true,
        preservedScrollTop?: number
      ) => {
        pendingNativeSelRef.current = {
          sels,
          pIdx,
          focusEditor,
          preservedScrollTop,
        };
      },
      []
    );

    useLayoutEffect(() => {
      const pending = pendingNativeSelRef.current;
      const el = textareaRef.current;
      if (!pending) {
        if (el) {
          syncScrollToMirror();
        }
        return;
      }
      pendingNativeSelRef.current = null;
      if (!el) return;
      const scrollBeforeSelection =
        typeof pending.preservedScrollTop === 'number'
          ? pending.preservedScrollTop
          : el.scrollTop;
      if (pending.focusEditor) {
        el.focus({ preventScroll: true });
      }
      const primary =
        pending.sels[Math.min(pending.pIdx, pending.sels.length - 1)] || {
          anchor: 0,
          focus: 0,
        };
      const norm = normalizeSelection(primary);
      el.setSelectionRange(
        norm.start,
        norm.end,
        norm.reversed ? 'backward' : 'forward'
      );
      if (typewriterScroll && pending.sels.length === 1) {
        programmaticScrollUntilRef.current = performance.now() + 180;
        centerCaretInViewport(primary.focus);
      } else if (typeof pending.preservedScrollTop === 'number') {
        const mirror = mirrorRef.current;
        const maxScrollTop = Math.max(0, el.scrollHeight - el.clientHeight);
        let nextScrollTop = Math.max(0, Math.min(maxScrollTop, scrollBeforeSelection));
        if (mirror && maxScrollTop > 0) {
          const lineIdx = value.slice(0, primary.focus).split('\n').length - 1;
          const lineEl = mirror.querySelector<HTMLElement>(
            `[data-line-idx="${lineIdx}"]`
          );
          if (lineEl) {
            nextScrollTop = resolvePreservedScrollTop({
              currentScrollTop: scrollBeforeSelection,
              viewportHeight: el.clientHeight,
              maxScrollTop,
              caretTop: lineEl.offsetTop,
              caretBottom: lineEl.offsetTop + Math.max(24, lineEl.offsetHeight),
            });
          }
        }
        programmaticScrollUntilRef.current = performance.now() + 180;
        el.scrollTop = nextScrollTop;
        syncScrollToMirror();
      } else {
        syncScrollToMirror();
      }
    }, [centerCaretInViewport, selections, syncScrollToMirror, typewriterScroll, value]);

    const commitEdit = useCallback(
      (
        nextValue: string,
        nextSelections: CursorSelection[],
        nextPrimaryIndex: number,
        options?: {
          coalesce?: boolean;
          focus?: boolean;
          skipNativeSelection?: boolean;
          beforeSelections?: CursorSelection[];
          beforePrimaryIndex?: number;
        }
      ) => {
        const prevScrollTop = textareaRef.current?.scrollTop;
        const clamped = commitEditorHistoryEntry(historyRef.current, {
          nextValue,
          nextSelections,
          nextPrimaryIndex,
          beforeSelections: options?.beforeSelections ?? selections,
          beforePrimaryIndex: options?.beforePrimaryIndex ?? primaryIndex,
          coalesce: options?.coalesce,
        });

        setSelections(clamped.selections);
        setPrimaryIndex(clamped.primaryIndex);
        onChange(nextValue);

        if (!options?.skipNativeSelection) {
          applyNativeSelection(
            clamped.selections,
            clamped.primaryIndex,
            options?.focus !== false,
            prevScrollTop
          );
        }
      },
      [applyNativeSelection, onChange, primaryIndex, selections]
    );

    const performUndo = () => {
      const savedScrollTop = textareaRef.current?.scrollTop ?? 0;
      const step = stepEditorHistoryUndo(historyRef.current);
      if (!step) return;
      setSelections(step.selections);
      setPrimaryIndex(step.primaryIndex);
      onChange(step.value);
      applyNativeSelection(step.selections, step.primaryIndex, true, savedScrollTop);
    };

    const performRedo = () => {
      const savedScrollTop = textareaRef.current?.scrollTop ?? 0;
      const step = stepEditorHistoryRedo(historyRef.current);
      if (!step) return;
      setSelections(step.selections);
      setPrimaryIndex(step.primaryIndex);
      onChange(step.value);
      applyNativeSelection(step.selections, step.primaryIndex, true, savedScrollTop);
    };

    const runFormat = (action: FormatActionType) => {
      if (isMulti) {
        const prefixMap: Partial<Record<FormatActionType, [string, string, string]>> = {
          bold: ['**', '**', '加粗文本'],
          italic: ['*', '*', '斜体文本'],
          strike: ['~~', '~~', '删除线'],
          code: ['`', '`', 'code'],
        };
        const pair = prefixMap[action];
        if (pair) {
          const [pre, suf, ph] = pair;
          const reps = selections.map((sel) => {
            const { start, end } = normalizeSelection(sel);
            const selected = value.slice(start, end) || ph;
            return `${pre}${selected}${suf}`;
          });
          const res = applyMultiReplace(value, selections, reps, primaryIndex);
          commitEdit(res.value, res.selections, res.primaryIndex);
          return;
        }
      }
      const el = textareaRef.current;
      const start = el ? el.selectionStart : value.length;
      const end = el ? el.selectionEnd : value.length;
      const res = applyFormatAction(value, start, end, action);
      commitEdit(
        res.value,
        [{ anchor: res.selectionStart, focus: res.selectionEnd }],
        0
      );
    };

    useImperativeHandle(ref, () => ({
      applyFormat: runFormat,
      insertImage: (alt: string, uri: string) => {
        const el = textareaRef.current;
        const start = el ? el.selectionStart : value.length;
        const end = el ? el.selectionEnd : value.length;
        const res = insertImageMarkdown(value, start, end, alt, uri);
        commitEdit(
          res.value,
          [{ anchor: res.selectionStart, focus: res.selectionEnd }],
          0
        );
      },
      jumpToLine: (lineOneBased: number) => {
        const el = textareaRef.current;
        if (!el) return;
        const lines = value.split('\n');
        const clamped = Math.max(1, Math.min(lineOneBased, lines.length));
        let offset = 0;
        for (let i = 0; i < clamped - 1; i++) {
          offset += lines[i].length + 1;
        }
        const nextSel = [{ anchor: offset, focus: offset + (lines[clamped - 1]?.length || 0) }];
        setSelections(nextSel);
        setPrimaryIndex(0);
        el.focus();
        el.setSelectionRange(nextSel[0].anchor, nextSel[0].focus);
        const ratio = lines.length > 1 ? (clamped - 1) / (lines.length - 1) : 0;
        el.scrollTop = ratio * Math.max(0, el.scrollHeight - el.clientHeight);
        syncScrollToMirror();
      },
      scrollToLineSilent: (lineOneBased: number) => {
        const el = textareaRef.current;
        const mirror = mirrorRef.current;
        if (!el || !mirror) return;
        const lineEl = mirror.querySelector<HTMLElement>(
          `[data-line-idx="${Math.max(0, lineOneBased - 1)}"]`
        );
        if (lineEl) {
          const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
          const targetTop = Math.max(0, Math.min(maxScroll, lineEl.offsetTop - 24));
          if (Math.abs(el.scrollTop - targetTop) < 2) return;
          programmaticScrollUntilRef.current = performance.now() + 220;
          el.scrollTop = targetTop;
          syncScrollToMirror();
        }
      },
      getTopVisibleLine: () => {
        const mirror = mirrorRef.current;
        if (!mirror) return 1;
        const mirrorRect = mirror.getBoundingClientRect();
        const lineEls = mirror.querySelectorAll<HTMLElement>('[data-line-idx]');
        for (const lineEl of Array.from(lineEls)) {
          const rect = lineEl.getBoundingClientRect();
          if (rect.bottom > mirrorRect.top + 12) {
            return Number(lineEl.dataset.lineIdx || '0') + 1;
          }
        }
        return 1;
      },
      syncScroll: () => {
        programmaticScrollUntilRef.current = performance.now() + 220;
        syncScrollToMirror();
      },
      selectRange: (start: number, end: number, focusEditor: boolean = false) => {
        const el = textareaRef.current;
        if (!el) return;
        const safeStart = Math.max(0, Math.min(start, value.length));
        const safeEnd = Math.max(safeStart, Math.min(end, value.length));
        setSelections([{ anchor: safeStart, focus: safeEnd }]);
        setPrimaryIndex(0);
        if (focusEditor) {
          el.focus();
        }
        el.setSelectionRange(safeStart, safeEnd);
        scrollToCharOffset(el, safeStart);
      },
      replaceAllText: (nextValue: string) => {
        if (nextValue === value) return;
        const primary = selections[primaryIndex] || { anchor: 0, focus: 0 };
        const clampedPos = Math.max(0, Math.min(primary.focus, nextValue.length));
        commitEdit(
          nextValue,
          [{ anchor: clampedPos, focus: clampedPos }],
          0,
          { coalesce: false, focus: true }
        );
      },
      getSelectedText: () => {
        const el = textareaRef.current;
        if (isMulti) {
          return selections
            .map((s) => {
              const norm = normalizeSelection(s);
              return value.slice(norm.start, norm.end);
            })
            .filter(Boolean)
            .join('\n');
        }
        const s = el ? el.selectionStart : normalizeSelection(selections[primaryIndex] || { anchor: 0, focus: 0 }).start;
        const e = el ? el.selectionEnd : normalizeSelection(selections[primaryIndex] || { anchor: 0, focus: 0 }).end;
        return e > s ? value.slice(s, e) : '';
      },
      cutSelection: () => {
        const el = textareaRef.current;
        if (isMulti) {
          const text = selections
            .map((s) => {
              const norm = normalizeSelection(s);
              return value.slice(norm.start, norm.end);
            })
            .join('\n');
          if (!text) return '';
          const res = applyMultiReplace(value, selections, '', primaryIndex);
          commitEdit(res.value, res.selections, res.primaryIndex, { coalesce: false });
          return text;
        }
        const s = el ? el.selectionStart : 0;
        const e = el ? el.selectionEnd : 0;
        if (e <= s) return '';
        const selected = value.slice(s, e);
        const nextVal = value.slice(0, s) + value.slice(e);
        commitEdit(nextVal, [{ anchor: s, focus: s }], 0, { coalesce: false });
        return selected;
      },
      pasteTextAtSelection: (text: string) => {
        if (!text) return;
        const el = textareaRef.current;
        if (isMulti) {
          const res = applyMultiReplace(value, selections, text, primaryIndex);
          commitEdit(res.value, res.selections, res.primaryIndex, { coalesce: false });
          return;
        }
        const s = el ? el.selectionStart : value.length;
        const e = el ? el.selectionEnd : value.length;
        const nextVal = value.slice(0, s) + text + value.slice(e);
        const nextPos = s + text.length;
        commitEdit(nextVal, [{ anchor: nextPos, focus: nextPos }], 0, { coalesce: false });
      },
      selectAll: () => {
        const el = textareaRef.current;
        const nextSel = [{ anchor: 0, focus: value.length }];
        setSelections(nextSel);
        setPrimaryIndex(0);
        if (el) {
          el.focus();
          el.setSelectionRange(0, value.length);
        }
      },
      focus: () => {
        textareaRef.current?.focus();
      },
    }));

    const isStructuredLanguage = Boolean(
      language && language.trim().toLowerCase() !== 'markdown'
    );

    // Slash command detection (single collapsed cursor in Markdown mode only)
    const slashTrigger = useMemo(() => {
      if (isStructuredLanguage) return null;
      if (isMulti || selections.length !== 1) return null;
      const sel = selections[0];
      if (sel.anchor !== sel.focus) return null;
      const match = detectSlashTrigger(value, sel.focus);
      if (!match) return null;
      if (slashDismissedAt !== null && slashDismissedAt === match.triggerStart) {
        return null;
      }
      return match;
    }, [isMulti, isStructuredLanguage, selections, slashDismissedAt, value]);

    const filteredSlashItems = useMemo(() => {
      if (!slashTrigger) return [];
      return filterSlashCommands(slashTrigger.query);
    }, [slashTrigger]);

    useEffect(() => {
      if (slashDismissedAt !== null) {
        const sel = selections[0];
        if (!sel || sel.anchor !== sel.focus) {
          setSlashDismissedAt(null);
          return;
        }
        const raw = detectSlashTrigger(value, sel.focus);
        if (!raw || raw.triggerStart !== slashDismissedAt) {
          setSlashDismissedAt(null);
        }
      }
    }, [selections, slashDismissedAt, value]);

    useEffect(() => {
      setSlashActiveIdx(0);
    }, [slashTrigger?.query, slashTrigger?.triggerStart]);

    useLayoutEffect(() => {
      if (!slashTrigger || filteredSlashItems.length === 0) {
        setSlashPos(null);
        return;
      }
      const anchor = slashAnchorRef.current;
      const container = containerRef.current;
      if (!anchor || !container) return;

      const anchorRect = anchor.getBoundingClientRect();
      const containerRect = container.getBoundingClientRect();
      const menuWidth = 208;
      const menuHeight = Math.min(400, filteredSlashItems.length * 34 + 10);

      const rawLeft = anchorRect.left - containerRect.left;
      const clampedLeft = Math.max(
        12,
        Math.min(rawLeft, Math.max(12, containerRect.width - menuWidth - 12))
      );
      const spaceBelow = containerRect.bottom - anchorRect.bottom;
      const above = spaceBelow < menuHeight + 12 && anchorRect.top - containerRect.top > menuHeight;
      const top = above
        ? Math.max(8, anchorRect.top - containerRect.top - menuHeight - 6)
        : anchorRect.bottom - containerRect.top + 6;

      setSlashPos({ left: clampedLeft, top, above });
    }, [filteredSlashItems.length, slashTrigger]);

    const executeSlashCommand = useCallback(
      (item: SlashCommandItem) => {
        if (!slashTrigger) return;
        const cleaned =
          value.slice(0, slashTrigger.triggerStart) +
          value.slice(slashTrigger.triggerEnd);
        const res = applyFormatAction(
          cleaned,
          slashTrigger.triggerStart,
          slashTrigger.triggerStart,
          item.action
        );
        setSlashDismissedAt(null);
        commitEdit(
          res.value,
          [{ anchor: res.selectionStart, focus: res.selectionEnd }],
          0
        );
      },
      [commitEdit, slashTrigger, value]
    );

    // Resolve Alt+Click pixel coordinates to exact char offset via mirror DOM character boxes
    const resolveOffsetFromClientPoint = (clientX: number, clientY: number): number => {
      const mirror = mirrorRef.current;
      const el = textareaRef.current;
      if (!mirror || !el) return el ? el.selectionStart : 0;

      syncScrollToMirror();

      const lineEls = Array.from(
        mirror.querySelectorAll<HTMLElement>('[data-line-idx]')
      );
      if (lineEls.length === 0) return 0;

      // Find the line whose vertical bounds contain (or are closest to) clientY
      let targetLineEl: HTMLElement | null = null;
      let bestDist = Infinity;
      for (const lineEl of lineEls) {
        const rect = lineEl.getBoundingClientRect();
        if (clientY >= rect.top && clientY <= rect.bottom) {
          targetLineEl = lineEl;
          bestDist = 0;
          break;
        }
        const dist = clientY < rect.top ? rect.top - clientY : clientY - rect.bottom;
        if (dist < bestDist) {
          bestDist = dist;
          targetLineEl = lineEl;
        }
      }
      if (!targetLineEl) {
        const firstRect = lineEls[0].getBoundingClientRect();
        return clientY < firstRect.top ? 0 : value.length;
      }

      const lineStart = Number(targetLineEl.dataset.lineStart || '0');
      const lineLen = Number(targetLineEl.dataset.lineLen || '0');
      if (lineLen === 0) return lineStart;

      // Measure real DOM character boxes inside targetLineEl (immune to pointer-events)
      const walker = document.createTreeWalker(targetLineEl, NodeFilter.SHOW_TEXT);
      const textSegments: Array<{ node: Text; startIdx: number; len: number }> = [];
      let counted = 0;
      let currentNode: Node | null;
      while ((currentNode = walker.nextNode())) {
        const parentEl = currentNode.parentElement;
        if (parentEl?.dataset.zeroWidth === 'true') {
          continue;
        }
        const textNode = currentNode as Text;
        const len = textNode.data.length;
        if (len > 0) {
          textSegments.push({ node: textNode, startIdx: counted, len });
          counted += len;
        }
      }

      if (textSegments.length === 0) {
        return lineStart;
      }

      const probeRange = document.createRange();
      const charBoxes: CharBoundingBox[] = [];

      // Fast segment filter for very long lines (> 320 chars)
      const candidateSegments =
        counted > 320
          ? textSegments.filter((seg) => {
              probeRange.selectNodeContents(seg.node);
              const sr = probeRange.getBoundingClientRect();
              return (
                clientY >= sr.top - 24 &&
                clientY <= sr.bottom + 24
              );
            })
          : textSegments;

      const activeSegments =
        candidateSegments.length > 0 ? candidateSegments : textSegments;

      for (const seg of activeSegments) {
        for (let i = 0; i < seg.len; i++) {
          probeRange.setStart(seg.node, i);
          probeRange.setEnd(seg.node, i + 1);
          const r = probeRange.getBoundingClientRect();
          if (r.width === 0 && r.height === 0) continue;
          charBoxes.push({
            index: seg.startIdx + i,
            left: r.left,
            right: r.right,
            top: r.top,
            bottom: r.bottom,
          });
        }
      }

      if (charBoxes.length > 0) {
        const relOffset = pickCaretOffsetFromCharBoxes(
          charBoxes,
          clientX,
          clientY,
          lineLen
        );
        return lineStart + relOffset;
      }

      const lineRect = targetLineEl.getBoundingClientRect();
      return clientX <= lineRect.left + 4 ? lineStart : lineStart + lineLen;
    };

    const syncSingleSelectionFromDom = useCallback(() => {
      if (isComposingRef.current || isMulti) return;
      const el = textareaRef.current;
      if (!el) return;
      const a =
        el.selectionDirection === 'backward' ? el.selectionEnd : el.selectionStart;
      const f =
        el.selectionDirection === 'backward' ? el.selectionStart : el.selectionEnd;
      setSelections((prev) => {
        if (prev.length === 1 && prev[0].anchor === a && prev[0].focus === f) {
          return prev;
        }
        return [{ anchor: a, focus: f }];
      });
      setPrimaryIndex(0);
    }, [isMulti]);

    const handleMouseDown = (e: React.MouseEvent<HTMLTextAreaElement>) => {
      if (e.button !== 0) return;

      if (e.altKey) {
        e.preventDefault();
        const el = e.currentTarget;
        const baseSelections: CursorSelection[] = isMulti
          ? selections
          : [
              {
                anchor:
                  el.selectionDirection === 'backward'
                    ? el.selectionEnd
                    : el.selectionStart,
                focus:
                  el.selectionDirection === 'backward'
                    ? el.selectionStart
                    : el.selectionEnd,
              },
            ];

        const offset = resolveOffsetFromClientPoint(e.clientX, e.clientY);
        const existingIdx = baseSelections.findIndex((s) => {
          const n = normalizeSelection(s);
          return n.start === n.end && n.start === offset;
        });

        let nextSels: CursorSelection[];
        let nextPrimary: number;
        if (existingIdx !== -1 && baseSelections.length > 1) {
          nextSels = baseSelections.filter((_, i) => i !== existingIdx);
          nextPrimary = Math.min(primaryIndex, nextSels.length - 1);
        } else {
          const appended = [...baseSelections, { anchor: offset, focus: offset }];
          const clamped = clampSelections(appended, value.length, appended.length - 1);
          nextSels = clamped.selections;
          nextPrimary = nextSels.findIndex(
            (s) => s.anchor === offset && s.focus === offset
          );
          if (nextPrimary === -1) nextPrimary = clamped.primaryIndex;
        }

        setSelections(nextSels);
        setPrimaryIndex(nextPrimary);
        applyNativeSelection(nextSels, nextPrimary, true);
        return;
      }

      if (isMulti) {
        collapseOnSelectRef.current = true;
        const offset = resolveOffsetFromClientPoint(e.clientX, e.clientY);
        setSelections([{ anchor: offset, focus: offset }]);
        setPrimaryIndex(0);
      }
    };

    const handleSelectSync = () => {
      if (isComposingRef.current) return;
      if (isMulti && !collapseOnSelectRef.current) return;
      collapseOnSelectRef.current = false;
      const el = textareaRef.current;
      if (!el) return;
      const a = el.selectionDirection === 'backward' ? el.selectionEnd : el.selectionStart;
      const f = el.selectionDirection === 'backward' ? el.selectionStart : el.selectionEnd;
      setSelections((prev) => {
        if (prev.length === 1 && prev[0].anchor === a && prev[0].focus === f) {
          return prev;
        }
        return [{ anchor: a, focus: f }];
      });
      setPrimaryIndex(0);
    };

    const handleBeforeInput = (e: React.FormEvent<HTMLTextAreaElement>) => {
      const sup = suppressNextInsertRef.current;
      if (!sup) return;
      if (Date.now() - sup.at > 80) {
        suppressNextInsertRef.current = null;
        return;
      }
      const data = (e.nativeEvent as unknown as { data?: string | null })?.data;
      if (data === sup.key) {
        e.preventDefault();
        suppressNextInsertRef.current = null;
      }
    };

    const handleTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      const el = e.currentTarget;
      const nextVal = el.value;

      const sup = suppressNextInsertRef.current;
      if (sup && Date.now() - sup.at <= 80 && nextVal !== sup.expectedValue) {
        suppressNextInsertRef.current = null;
        el.value = sup.expectedValue;
        el.setSelectionRange(sup.selStart, sup.selEnd);
        return;
      }
      suppressNextInsertRef.current = null;

      if (isComposingRef.current) {
        onChange(nextVal);
        return;
      }

      if (!isMulti) {
        const nextSel = [{ anchor: el.selectionStart, focus: el.selectionEnd }];
        commitEdit(nextVal, nextSel, 0, {
          coalesce: true,
          focus: false,
          skipNativeSelection: !typewriterScroll,
        });
        return;
      }

      // Multi-cursor input diff against primary selection
      const primary = selections[Math.min(primaryIndex, selections.length - 1)];
      const pNorm = normalizeSelection(primary);
      const suffixLen = value.length - pNorm.end;

      if (
        pNorm.start === pNorm.end &&
        nextVal.length === value.length - 1 &&
        nextVal.slice(pNorm.start) === value.slice(pNorm.end)
      ) {
        const res = applyMultiBackspace(value, selections, primaryIndex);
        commitEdit(res.value, res.selections, res.primaryIndex, { coalesce: true });
        return;
      }

      const inserted = nextVal.slice(
        pNorm.start,
        Math.max(pNorm.start, nextVal.length - suffixLen)
      );
      const res = applyMultiReplace(value, selections, inserted, primaryIndex);
      commitEdit(res.value, res.selections, res.primaryIndex, { coalesce: true });
    };

    const handleCompositionStart = () => {
      isComposingRef.current = true;
      setIsComposingState(true);
      preCompositionRef.current = {
        value,
        selections,
        primaryIndex,
      };
    };

    const handleCompositionEnd = (e: React.CompositionEvent<HTMLTextAreaElement>) => {
      isComposingRef.current = false;
      setIsComposingState(false);
      const el = e.currentTarget;
      const pre = preCompositionRef.current;
      preCompositionRef.current = null;

      if (!pre || pre.selections.length <= 1) {
        const nextSel = [{ anchor: el.selectionStart, focus: el.selectionEnd }];
        commitEdit(el.value, nextSel, 0, {
          coalesce: true,
          focus: false,
          skipNativeSelection: !typewriterScroll,
        });
        return;
      }

      const primary = pre.selections[Math.min(pre.primaryIndex, pre.selections.length - 1)];
      const pNorm = normalizeSelection(primary);
      const suffixLen = pre.value.length - pNorm.end;
      const inserted = el.value.slice(
        pNorm.start,
        Math.max(pNorm.start, el.value.length - suffixLen)
      );
      const res = applyMultiReplace(
        pre.value,
        pre.selections,
        inserted,
        pre.primaryIndex
      );
      commitEdit(res.value, res.selections, res.primaryIndex);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.nativeEvent.isComposing || isComposingRef.current) return;
      suppressNextInsertRef.current = null;
      if (
        e.key === 'PageUp' ||
        e.key === 'PageDown' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        e.key === 'Home' ||
        e.key === 'End'
      ) {
        lastUserScrollAtRef.current = performance.now();
      }

      const el = e.currentTarget;
      const isMod = e.metaKey || e.ctrlKey;

      // 1. Slash command menu keyboard navigation
      if (slashTrigger && filteredSlashItems.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setSlashActiveIdx((idx) => (idx + 1) % filteredSlashItems.length);
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          setSlashActiveIdx(
            (idx) => (idx - 1 + filteredSlashItems.length) % filteredSlashItems.length
          );
          return;
        }
        if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault();
          const chosen = filteredSlashItems[slashActiveIdx] || filteredSlashItems[0];
          if (chosen) executeSlashCommand(chosen);
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          setSlashDismissedAt(slashTrigger.triggerStart);
          return;
        }
      }

      // 2. Escape collapses multi-cursor back to single primary cursor
      if (e.key === 'Escape' && isMulti) {
        e.preventDefault();
        const primary = selections[Math.min(primaryIndex, selections.length - 1)];
        const norm = normalizeSelection(primary);
        const collapsed = [{ anchor: norm.end, focus: norm.end }];
        setSelections(collapsed);
        setPrimaryIndex(0);
        applyNativeSelection(collapsed, 0, true);
        return;
      }

      // 3. Mod shortcuts (Undo, Redo, Ctrl+D, Format)
      if (isMod && !e.altKey) {
        const key = e.key.toLowerCase();
        if (!e.shiftKey && key === 'z') {
          e.preventDefault();
          performUndo();
          return;
        }
        if ((e.shiftKey && key === 'z') || (!e.shiftKey && key === 'y')) {
          e.preventDefault();
          performRedo();
          return;
        }
        if (!e.shiftKey && key === 'd') {
          if (enableMultiCursorSelectWord) {
            e.preventDefault();
            const currentSels = isMulti
              ? selections
              : [{ anchor: el.selectionStart, focus: el.selectionEnd }];
            const res = selectNextOccurrence(value, currentSels, primaryIndex);
            setSelections(res.selections);
            setPrimaryIndex(res.primaryIndex);
            applyNativeSelection(res.selections, res.primaryIndex, true);
            const target = res.selections[res.primaryIndex];
            if (target) {
              scrollToCharOffset(el, normalizeSelection(target).start);
            }
          }
          return;
        }
        if (!e.shiftKey) {
          if (key === 'b') {
            e.preventDefault();
            runFormat('bold');
            return;
          }
          if (key === 'i') {
            e.preventDefault();
            runFormat('italic');
            return;
          }
          if (key === 'e') {
            e.preventDefault();
            runFormat('code');
            return;
          }
          if (key === 'k') {
            e.preventDefault();
            runFormat('link');
            return;
          }
        }
      }

      // 4. Multi-cursor editing & navigation keys
      if (isMulti) {
        if (e.key === 'Backspace' && !isMod && !e.altKey) {
          e.preventDefault();
          const res = applyMultiBackspace(value, selections, primaryIndex);
          commitEdit(res.value, res.selections, res.primaryIndex);
          return;
        }
        if (e.key === 'Delete' && !isMod && !e.altKey) {
          e.preventDefault();
          const res = applyMultiDeleteForward(value, selections, primaryIndex);
          commitEdit(res.value, res.selections, res.primaryIndex);
          return;
        }
        if (e.key === 'Enter' && !isMod && !e.altKey) {
          e.preventDefault();
          const res = applyMultiReplace(value, selections, '\n', primaryIndex);
          commitEdit(res.value, res.selections, res.primaryIndex);
          return;
        }
        if (e.key === 'Tab') {
          e.preventDefault();
          const res = applyMultiIndent(value, selections, e.shiftKey, primaryIndex);
          commitEdit(res.value, res.selections, res.primaryIndex);
          return;
        }
        const arrowMap: Record<
          string,
          'left' | 'right' | 'up' | 'down' | 'home' | 'end'
        > = {
          ArrowLeft: 'left',
          ArrowRight: 'right',
          ArrowUp: 'up',
          ArrowDown: 'down',
          Home: 'home',
          End: 'end',
        };
        const dir = arrowMap[e.key];
        if (dir && !isMod && !e.altKey) {
          e.preventDefault();
          const moved = moveMultiCursors(
            value,
            selections,
            dir,
            e.shiftKey,
            primaryIndex
          );
          setSelections(moved.selections);
          setPrimaryIndex(moved.primaryIndex);
          applyNativeSelection(moved.selections, moved.primaryIndex, true);
          return;
        }
      }

      // 5. Pair wrapping / auto-close & pair backspace (works for single or multi-cursor)
      if (!isMod && !e.altKey && !e.ctrlKey && !e.metaKey) {
        const currentSels = isMulti
          ? selections
          : [{ anchor: el.selectionStart, focus: el.selectionEnd }];

        if (e.key === 'Backspace') {
          const pairDel = handlePairBackspace(value, currentSels, primaryIndex);
          if (pairDel) {
            e.preventDefault();
            commitEdit(pairDel.value, pairDel.selections, pairDel.primaryIndex);
            return;
          }
        }

        if (e.key.length === 1) {
          const pairRes = handlePairKey(value, currentSels, e.key, primaryIndex);
          if (pairRes) {
            e.preventDefault();
            const pNorm = normalizeSelection(
              pairRes.selections[Math.min(pairRes.primaryIndex, pairRes.selections.length - 1)]
            );
            suppressNextInsertRef.current = {
              key: e.key,
              expectedValue: pairRes.value,
              selStart: pNorm.start,
              selEnd: pNorm.end,
              at: Date.now(),
            };
            commitEdit(pairRes.value, pairRes.selections, pairRes.primaryIndex);
            return;
          }
        }
      }

      // 6. Single-cursor Table Tab, Indent Tab & Smart Enter
      if (e.key === 'Tab') {
        e.preventDefault();
        const sStart = Math.min(el.selectionStart, el.selectionEnd);
        const sEnd = Math.max(el.selectionStart, el.selectionEnd);
        if (sStart === sEnd || !value.slice(sStart, sEnd).includes('\n')) {
          const cellJump = navigateTableCell(value, el.selectionStart, e.shiftKey);
          if (cellJump) {
            setSelections([{ anchor: cellJump.selectionStart, focus: cellJump.selectionEnd }]);
            setPrimaryIndex(0);
            el.setSelectionRange(cellJump.selectionStart, cellJump.selectionEnd);
            return;
          }
        }
        const res = applyMultiIndent(
          value,
          [{ anchor: el.selectionStart, focus: el.selectionEnd }],
          e.shiftKey,
          0
        );
        commitEdit(res.value, res.selections, res.primaryIndex);
        return;
      }

      if (e.key === 'Enter' && !isMod && !e.shiftKey) {
        if (el.selectionStart === el.selectionEnd) {
          const smart = handleSmartEnter(value, el.selectionStart);
          if (smart) {
            e.preventDefault();
            commitEdit(
              smart.value,
              [{ anchor: smart.selectionStart, focus: smart.selectionEnd }],
              0
            );
          }
        }
      }
    };

    const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
      const items = Array.from(e.clipboardData?.files || []).filter((f) =>
        f.type.startsWith('image/')
      );
      if (items.length > 0 && onPasteImages) {
        e.preventDefault();
        onPasteImages(items);
        return;
      }

      const html = e.clipboardData?.getData('text/html') || '';
      const plain = e.clipboardData?.getData('text/plain') || '';

      // Auto-wrap pasted cURL commands into ```curl fenced blocks in Markdown mode
      if (!isStructuredLanguage && isCurlCommandText(plain)) {
        const el = e.currentTarget;
        const beforeCursor = value.slice(0, el.selectionStart);
        const fenceMatches = beforeCursor.match(/^```/gm);
        const insideFence = Boolean(fenceMatches && fenceMatches.length % 2 === 1);
        if (!insideFence) {
          e.preventDefault();
          const wrapped = wrapCurlAsMarkdownBlock(plain);
          const activeSels: CursorSelection[] = isMulti
            ? selections
            : [{ anchor: el.selectionStart, focus: el.selectionEnd }];
          const res = applyMultiReplace(value, activeSels, wrapped, primaryIndex);
          commitEdit(res.value, res.selections, res.primaryIndex);
          return;
        }
      }

      const converted =
        !isStructuredLanguage && html
          ? convertClipboardHtmlToMarkdown(html, plain)
          : null;

      if (converted) {
        e.preventDefault();
        const el = e.currentTarget;
        const activeSels: CursorSelection[] = isMulti
          ? selections
          : [{ anchor: el.selectionStart, focus: el.selectionEnd }];
        const res = applyMultiReplace(value, activeSels, converted, primaryIndex);
        commitEdit(res.value, res.selections, res.primaryIndex);
        return;
      }

      if (isMulti) {
        const text = plain;
        if (typeof text === 'string') {
          e.preventDefault();
          const lines = text.replace(/\r\n/g, '\n').split('\n');
          const insertArg = lines.length === selections.length ? lines : text;
          const res = applyMultiReplace(value, selections, insertArg, primaryIndex);
          commitEdit(res.value, res.selections, res.primaryIndex);
        }
      }
    };

    const handleCopyOrCut = (
      e: React.ClipboardEvent<HTMLTextAreaElement>,
      isCut: boolean
    ) => {
      if (!isMulti) return;
      const parts = selections.map((sel) => {
        const { start, end } = normalizeSelection(sel);
        return value.slice(start, end);
      });
      if (parts.every((p) => p === '')) return;
      e.preventDefault();
      e.clipboardData?.setData('text/plain', parts.join('\n'));
      if (isCut) {
        const res = applyMultiReplace(value, selections, '', primaryIndex);
        commitEdit(res.value, res.selections, res.primaryIndex);
      }
    };

    const primaryFocusOffset = useMemo(() => {
      const sel = selections[Math.min(primaryIndex, selections.length - 1)];
      return sel ? sel.focus : 0;
    }, [primaryIndex, selections]);

    const activeLineIndex = useMemo(() => {
      let lineIdx = 0;
      const limit = Math.min(primaryFocusOffset, value.length);
      for (let k = 0; k < limit; k++) {
        if (value[k] === '\n') lineIdx += 1;
      }
      return lineIdx;
    }, [primaryFocusOffset, value]);

    useLayoutEffect(() => {
      if (!showLineNumbers) {
        setLineOffsets([]);
        return;
      }
      const measure = () => {
        const mirror = mirrorRef.current;
        if (!mirror) return;
        const els = mirror.querySelectorAll<HTMLElement>('[data-line-idx]');
        const offsets = Array.from(els).map((node) => node.offsetTop);
        setLineOffsets(offsets);
        if (textareaRef.current && gutterInnerRef.current) {
          gutterInnerRef.current.style.transform = `translateY(${-textareaRef.current.scrollTop}px)`;
        }
      };
      measure();
      const mirror = mirrorRef.current;
      if (!mirror || typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(measure);
      observer.observe(mirror);
      return () => observer.disconnect();
    }, [canvasWidth, isSplitPane, showLineNumbers, value]);

    // Build mirror lines with syntax highlighting, selection highlights, search highlights, carets, and slash anchor
    const renderedMirrorLines = useMemo(() => {
      const rawLines = value.split('\n');
      const normalizedSels = isMulti ? selections.map(normalizeSelection) : [];
      const cursorOffsets = isMulti ? selections.map((s) => s.focus) : [];
      const slashAnchorOffset = slashTrigger ? slashTrigger.triggerEnd : -1;
      const enableSyntaxColors = value.length <= 180_000;

      // Active paragraph bounds for Focus Mode
      let focusStartLine = activeLineIndex;
      let focusEndLine = activeLineIndex;
      if (focusMode && rawLines.length > 0) {
        const clamped = Math.max(0, Math.min(activeLineIndex, rawLines.length - 1));
        focusStartLine = clamped;
        focusEndLine = clamped;
        while (focusStartLine > 0 && rawLines[focusStartLine - 1].trim() !== '') {
          focusStartLine--;
        }
        while (focusEndLine < rawLines.length - 1 && rawLines[focusEndLine + 1].trim() !== '') {
          focusEndLine++;
        }
      }

      const out: React.ReactNode[] = [];
      let lineStart = 0;
      let inCodeFence = false;
      let fenceLanguage = '';
      const activeLang = (language || '').trim().toLowerCase();

      const isLongFile = rawLines.length > 400;
      const tokenWindowStart = isLongFile ? Math.max(0, activeLineIndex - 140) : 0;
      const tokenWindowEnd = isLongFile
        ? Math.min(rawLines.length - 1, activeLineIndex + 140)
        : rawLines.length - 1;

      for (let li = 0; li < rawLines.length; li++) {
        const lineText = rawLines[li];
        const lineEnd = lineStart + lineText.length;
        const shouldTokenizeLine =
          enableSyntaxColors && li >= tokenWindowStart && li <= tokenWindowEnd;
        let syntaxSpans: SyntaxSpan[] = [];
        if (isStructuredLanguage) {
          syntaxSpans = shouldTokenizeLine
            ? tokenizeStructuredSourceLine(lineText, activeLang)
            : [];
        } else {
          const fenceMatch = lineText.match(/^\s*(?:```|~~~)\s*([A-Za-z0-9_+-]*)/);
          const isFenceToggle = Boolean(fenceMatch);
          syntaxSpans = shouldTokenizeLine
            ? tokenizeMarkdownSourceLine(lineText, inCodeFence, fenceLanguage)
            : [];
          if (isFenceToggle) {
            if (!inCodeFence) {
              inCodeFence = true;
              fenceLanguage = (fenceMatch?.[1] || '').trim().toLowerCase();
            } else {
              inCodeFence = false;
              fenceLanguage = '';
            }
          }
        }

        // Collect boundary points relative to line [0..lineText.length]
        const cuts = new Set<number>([0, lineText.length]);

        for (const sp of syntaxSpans) {
          if (sp.end > sp.start) {
            cuts.add(sp.start);
            cuts.add(sp.end);
          }
        }

        const selRanges: Array<{ start: number; end: number }> = [];
        for (const s of normalizedSels) {
          if (s.end > lineStart && s.start < lineEnd) {
            const rs = Math.max(0, s.start - lineStart);
            const re = Math.min(lineText.length, s.end - lineStart);
            if (re > rs) {
              selRanges.push({ start: rs, end: re });
              cuts.add(rs);
              cuts.add(re);
            }
          }
        }

        const searchRanges: Array<{ start: number; end: number; active: boolean }> = [];
        for (let mi = 0; mi < searchMatches.length; mi++) {
          const m = searchMatches[mi];
          if (m.end > lineStart && m.start < lineEnd) {
            const rs = Math.max(0, m.start - lineStart);
            const re = Math.min(lineText.length, m.end - lineStart);
            if (re > rs) {
              searchRanges.push({
                start: rs,
                end: re,
                active: mi === activeSearchMatchIndex,
              });
              cuts.add(rs);
              cuts.add(re);
            }
          }
        }

        const caretsHere = new Set<number>();
        for (const cOff of cursorOffsets) {
          if (cOff >= lineStart && cOff <= lineEnd) {
            const rel = cOff - lineStart;
            caretsHere.add(rel);
            cuts.add(rel);
          }
        }

        const slashRel =
          slashAnchorOffset >= lineStart && slashAnchorOffset <= lineEnd
            ? slashAnchorOffset - lineStart
            : -1;
        if (slashRel !== -1) {
          cuts.add(slashRel);
        }

        const sortedCuts = Array.from(cuts).sort((a, b) => a - b);
        const nodes: React.ReactNode[] = [];
        let nodeKey = 0;

        for (let ci = 0; ci < sortedCuts.length; ci++) {
          const pos = sortedCuts[ci];
          if (caretsHere.has(pos)) {
            nodes.push(
              <span
                key={`c-${nodeKey++}`}
                aria-hidden="true"
                className="inline-block w-[2px] -mx-[1px] h-[1.22em] align-text-bottom bg-accent animate-caret-blink"
              />
            );
          }
          if (pos === slashRel) {
            nodes.push(
              <span
                key={`sa-${nodeKey++}`}
                ref={slashAnchorRef}
                aria-hidden="true"
                className="inline-block w-0 h-[1.22em] align-text-bottom"
              />
            );
          }
          if (ci < sortedCuts.length - 1) {
            const nextPos = sortedCuts[ci + 1];
            if (nextPos > pos) {
              const segText = lineText.slice(pos, nextPos);
              const inSel = selRanges.some((r) => pos >= r.start && nextPos <= r.end);
              const searchHit = searchRanges.find(
                (r) => pos >= r.start && nextPos <= r.end
              );
              const syntaxHit = syntaxSpans.find(
                (r) => pos >= r.start && nextPos <= r.end
              );
              const clsParts: string[] = [];
              if (syntaxHit) clsParts.push(syntaxHit.cls);
              if (inSel) {
                clsParts.push('bg-[var(--selection-bg)] rounded-[2px]');
              } else if (searchHit) {
                clsParts.push(
                  searchHit.active
                    ? 'bg-amber-400/50 ring-1 ring-amber-500/70 rounded-[2px]'
                    : 'bg-amber-300/30 rounded-[2px]'
                );
              }
              const cls = clsParts.join(' ');
              nodes.push(
                cls ? (
                  <span key={`t-${nodeKey++}`} className={cls}>
                    {segText}
                  </span>
                ) : (
                  <React.Fragment key={`t-${nodeKey++}`}>{segText}</React.Fragment>
                )
              );
            }
          }
        }

        if (lineText.length === 0) {
          nodes.push(
            <span key="zw" data-zero-width="true">
              {'\u200b'}
            </span>
          );
        }

        const isActiveLine = showLineNumbers && li === activeLineIndex;
        const isDimmedByFocus =
          focusMode && (li < focusStartLine || li > focusEndLine);
        const lineClasses = [
          isActiveLine ? 'bg-ink/[0.035] rounded-[3px]' : '',
          isDimmedByFocus ? 'opacity-35 transition-opacity duration-150' : '',
        ]
          .filter(Boolean)
          .join(' ');

        out.push(
          <div
            key={li}
            data-line-idx={li}
            data-line-start={lineStart}
            data-line-len={lineText.length}
            className={lineClasses || undefined}
          >
            {nodes}
          </div>
        );

        lineStart = lineEnd + 1;
      }

      return out;
    }, [
      activeLineIndex,
      activeSearchMatchIndex,
      focusMode,
      isMulti,
      isStructuredLanguage,
      language,
      searchMatches,
      selections,
      showLineNumbers,
      slashTrigger,
      value,
    ]);

    const maxWidthClass = isSplitPane
      ? 'max-w-none'
      : canvasWidth === 'narrow'
        ? 'max-w-[620px]'
        : canvasWidth === 'wide'
          ? 'max-w-[920px]'
          : 'max-w-[740px]';

    const editorPadClass = showLineNumbers
      ? 'pl-12 sm:pl-14 md:pl-16 pr-6 sm:pr-10 md:pr-12'
      : 'px-6 sm:px-10 md:px-12';

    return (
      <div
        ref={containerRef}
        className="h-full min-h-0 min-w-0 bg-canvas flex justify-center overflow-hidden relative"
      >
        <div className={`relative w-full ${maxWidthClass} h-full min-h-0`}>
          {/* Optional Line Number Gutter */}
          {showLineNumbers && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-1 sm:left-2 md:left-3 top-0 bottom-0 w-9 overflow-hidden select-none z-10 font-code text-[11px]"
            >
              <div ref={gutterInnerRef} className="relative">
                {lineOffsets.map((top, idx) => (
                  <span
                    key={idx}
                    style={{ top: `${top}px`, lineHeight: '27.75px' }}
                    className={`absolute right-1 tabular-nums transition-colors ${
                      idx === activeLineIndex
                        ? 'text-ink-secondary font-semibold'
                        : 'text-ink-muted/55'
                    }`}
                  >
                    {idx + 1}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Mirror Layer for Syntax Highlighting, Multi-Cursor Carets, Selections, Search Highlights & Slash Anchor */}
          <div
            ref={mirrorRef}
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 ${editorPadClass} pt-10 md:pt-12 pb-[38vh] font-code text-[15px] leading-[1.85] whitespace-pre-wrap break-words overflow-y-auto [&::-webkit-scrollbar]:opacity-0 select-none ${
              isComposingState ? 'text-transparent' : 'text-ink'
            }`}
          >
            {renderedMirrorLines}
          </div>

          {/* Primary Native Textarea */}
          <textarea
            ref={textareaRef}
            data-scroll-pane="source"
            data-md-image-paste="true"
            aria-label="Markdown 源代码编辑器"
            value={value}
            onBeforeInput={handleBeforeInput}
            onChange={handleTextareaChange}
            onCompositionStart={handleCompositionStart}
            onCompositionEnd={handleCompositionEnd}
            onKeyDown={handleKeyDown}
            onKeyUp={syncSingleSelectionFromDom}
            onMouseDown={handleMouseDown}
            onMouseUp={syncSingleSelectionFromDom}
            onSelect={handleSelectSync}
            onPaste={handlePaste}
            onCopy={(e) => handleCopyOrCut(e, false)}
            onCut={(e) => handleCopyOrCut(e, true)}
            onContextMenu={onContextMenu}
            onWheel={() => {
              lastUserScrollAtRef.current = performance.now();
            }}
            onPointerDown={() => {
              lastUserScrollAtRef.current = performance.now();
            }}
            onTouchStart={() => {
              lastUserScrollAtRef.current = performance.now();
            }}
            onBlur={() => {
              onEditorBlur?.();
            }}
            onScroll={(e) => {
              syncScrollToMirror();
              const now = performance.now();
              if (
                !shouldEmitUserScrollSync({
                  now,
                  programmaticUntil: programmaticScrollUntilRef.current,
                  lastUserInteractAt: lastUserScrollAtRef.current,
                })
              ) {
                return;
              }
              lastUserScrollAtRef.current = now;
              const el = e.currentTarget;
              if (onScrollRatio) {
                const maxScroll = el.scrollHeight - el.clientHeight;
                if (maxScroll > 0) {
                  onScrollRatio(el.scrollTop / maxScroll);
                }
              }
              if (onScrollLine && mirrorRef.current) {
                const mirrorRect = mirrorRef.current.getBoundingClientRect();
                const lineEls = mirrorRef.current.querySelectorAll<HTMLElement>('[data-line-idx]');
                for (const lineEl of Array.from(lineEls)) {
                  const rect = lineEl.getBoundingClientRect();
                  if (rect.bottom > mirrorRect.top + 12) {
                    onScrollLine(Number(lineEl.dataset.lineIdx || '0') + 1);
                    break;
                  }
                }
              }
            }}
            spellCheck={false}
            placeholder={tr(
              '开始输入 Markdown，输入 / 唤起快捷菜单，Alt+点击 添加多光标...',
              'Start typing Markdown, press / for slash commands, Alt+Click for multi-cursor...'
            )}
            className={`relative z-10 w-full h-full resize-none bg-transparent ${
              isComposingState ? 'text-ink' : 'text-transparent'
            } selection:bg-[var(--selection-bg)] ${editorPadClass} pt-10 md:pt-12 pb-[38vh] font-code text-[15px] leading-[1.85] whitespace-pre-wrap break-words focus:outline-none overflow-y-auto ${
              isMulti ? 'caret-transparent multi-cursor-textarea' : 'caret-accent'
            }`}
          />

          {/* Multi-Cursor Status Pill */}
          {isMulti && (
            <div className="no-print absolute bottom-3 left-6 sm:left-10 md:left-12 z-20 px-2.5 py-1 rounded-lg bg-surface/95 border border-hairline text-[11px] text-ink-secondary shadow-sm select-none pointer-events-none">
              {tr(
                `${selections.length} 个光标 · Esc 退出`,
                `${selections.length} cursors · Esc to exit`
              )}
            </div>
          )}
        </div>

        {/* Floating Slash Command Menu */}
        {slashTrigger && filteredSlashItems.length > 0 && slashPos && (
          <SlashMenuPopup
            items={filteredSlashItems}
            activeIndex={slashActiveIdx}
            position={slashPos}
            onSelect={executeSlashCommand}
            onHover={setSlashActiveIdx}
          />
        )}
      </div>
    );
  }
);

SourceEditor.displayName = 'SourceEditor';

import type { FormatActionType } from '../types/editor';

export interface CursorSelection {
  anchor: number;
  focus: number;
}

export interface MultiEditResult {
  value: string;
  selections: CursorSelection[];
  primaryIndex: number;
}

export interface SlashCommandItem {
  id: string;
  label: string;
  hint: string;
  keywords: string[];
  action: FormatActionType;
}

export const SLASH_COMMANDS: SlashCommandItem[] = [
  {
    id: 'h1',
    label: '一级标题',
    hint: '#',
    keywords: ['h1', 'heading', 'biaoti', 'bt', '标题', '一级'],
    action: 'h1',
  },
  {
    id: 'h2',
    label: '二级标题',
    hint: '##',
    keywords: ['h2', 'heading', 'biaoti', 'bt', '标题', '二级'],
    action: 'h2',
  },
  {
    id: 'h3',
    label: '三级标题',
    hint: '###',
    keywords: ['h3', 'heading', 'biaoti', 'bt', '标题', '三级'],
    action: 'h3',
  },
  {
    id: 'table',
    label: '表格',
    hint: '| |',
    keywords: ['table', 'bg', 'biaoge', '表格'],
    action: 'table',
  },
  {
    id: 'codeblock',
    label: '代码块',
    hint: '```',
    keywords: ['code', 'codeblock', 'dm', 'daima', '代码'],
    action: 'codeblock',
  },
  {
    id: 'task',
    label: '待办列表',
    hint: '[ ]',
    keywords: ['todo', 'task', 'db', 'daiban', '待办', '任务'],
    action: 'task',
  },
  {
    id: 'ul',
    label: '无序列表',
    hint: '•',
    keywords: ['ul', 'list', 'bullet', 'lb', 'liebiao', '列表'],
    action: 'ul',
  },
  {
    id: 'ol',
    label: '有序列表',
    hint: '1.',
    keywords: ['ol', 'number', 'ordered', 'sz', '有序'],
    action: 'ol',
  },
  {
    id: 'quote',
    label: '引用',
    hint: '>',
    keywords: ['quote', 'blockquote', 'yy', 'yinyong', '引用'],
    action: 'quote',
  },
  {
    id: 'hr',
    label: '分割线',
    hint: '---',
    keywords: ['hr', 'divider', 'fgx', '分割'],
    action: 'hr',
  },
  {
    id: 'link',
    label: '链接',
    hint: '[]()',
    keywords: ['link', 'url', 'lj', 'lianjie', '链接'],
    action: 'link',
  },
];

export interface SlashTriggerMatch {
  triggerStart: number;
  triggerEnd: number;
  query: string;
}

export function detectSlashTrigger(
  text: string,
  cursorOffset: number
): SlashTriggerMatch | null {
  const safeCursor = Math.max(0, Math.min(cursorOffset, text.length));
  const lineStart = text.lastIndexOf('\n', safeCursor - 1) + 1;
  const lineBefore = text.slice(lineStart, safeCursor);

  const match = lineBefore.match(/(?:^|\s)\/([^\s/]*)$/);
  if (!match) return null;

  const query = match[1] ?? '';
  const slashIndexInLine = lineBefore.length - query.length - 1;
  return {
    triggerStart: lineStart + slashIndexInLine,
    triggerEnd: safeCursor,
    query,
  };
}

export function filterSlashCommands(query: string): SlashCommandItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return SLASH_COMMANDS;
  return SLASH_COMMANDS.filter(
    (item) =>
      item.label.toLowerCase().includes(q) ||
      item.hint.toLowerCase().includes(q) ||
      item.keywords.some((kw) => kw.includes(q))
  );
}

export function normalizeSelection(sel: CursorSelection): {
  start: number;
  end: number;
  reversed: boolean;
} {
  if (sel.anchor <= sel.focus) {
    return { start: sel.anchor, end: sel.focus, reversed: false };
  }
  return { start: sel.focus, end: sel.anchor, reversed: true };
}

export function clampSelections(
  selections: CursorSelection[],
  textLength: number,
  primaryIndex: number = 0
): { selections: CursorSelection[]; primaryIndex: number } {
  if (selections.length === 0) {
    return { selections: [{ anchor: 0, focus: 0 }], primaryIndex: 0 };
  }

  const tagged = selections.map((sel, idx) => {
    const a = Math.max(0, Math.min(sel.anchor, textLength));
    const f = Math.max(0, Math.min(sel.focus, textLength));
    const norm = normalizeSelection({ anchor: a, focus: f });
    return {
      ...norm,
      isPrimary: idx === primaryIndex,
    };
  });

  tagged.sort((x, y) => x.start - y.start || x.end - y.end);

  const merged: Array<{
    start: number;
    end: number;
    reversed: boolean;
    isPrimary: boolean;
  }> = [];

  for (const cur of tagged) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      (cur.start < prev.end ||
        (cur.start === prev.end && (prev.start === prev.end || cur.start === cur.end)))
    ) {
      prev.end = Math.max(prev.end, cur.end);
      prev.isPrimary = prev.isPrimary || cur.isPrimary;
      prev.reversed = cur.isPrimary ? cur.reversed : prev.reversed;
    } else {
      merged.push({ ...cur });
    }
  }

  let nextPrimary = merged.findIndex((m) => m.isPrimary);
  if (nextPrimary === -1) nextPrimary = merged.length - 1;

  return {
    selections: merged.map((m) =>
      m.reversed
        ? { anchor: m.end, focus: m.start }
        : { anchor: m.start, focus: m.end }
    ),
    primaryIndex: nextPrimary,
  };
}

export function applyMultiReplace(
  text: string,
  selections: CursorSelection[],
  insertValues: string | string[],
  primaryIndex: number = 0
): MultiEditResult {
  const clamped = clampSelections(selections, text.length, primaryIndex);
  const perCursor =
    Array.isArray(insertValues) && insertValues.length === clamped.selections.length
      ? insertValues
      : clamped.selections.map(() =>
          Array.isArray(insertValues) ? insertValues.join('\n') : insertValues
        );

  let out = '';
  let lastOffset = 0;
  let delta = 0;
  const nextSelections: CursorSelection[] = [];

  clamped.selections.forEach((sel, idx) => {
    const { start, end } = normalizeSelection(sel);
    const rep = perCursor[idx];
    out += text.slice(lastOffset, start) + rep;
    const newCursor = start + delta + rep.length;
    nextSelections.push({ anchor: newCursor, focus: newCursor });
    delta += rep.length - (end - start);
    lastOffset = end;
  });

  out += text.slice(lastOffset);
  return {
    value: out,
    selections: nextSelections,
    primaryIndex: Math.min(clamped.primaryIndex, nextSelections.length - 1),
  };
}

export function applyMultiBackspace(
  text: string,
  selections: CursorSelection[],
  primaryIndex: number = 0
): MultiEditResult {
  const clamped = clampSelections(selections, text.length, primaryIndex);
  const expanded = clamped.selections.map((sel) => {
    const { start, end } = normalizeSelection(sel);
    if (start !== end) {
      return { anchor: start, focus: end };
    }
    const deleteFrom = Math.max(0, start - 1);
    return { anchor: deleteFrom, focus: start };
  });
  return applyMultiReplace(text, expanded, '', clamped.primaryIndex);
}

export function applyMultiDeleteForward(
  text: string,
  selections: CursorSelection[],
  primaryIndex: number = 0
): MultiEditResult {
  const clamped = clampSelections(selections, text.length, primaryIndex);
  const expanded = clamped.selections.map((sel) => {
    const { start, end } = normalizeSelection(sel);
    if (start !== end) {
      return { anchor: start, focus: end };
    }
    const deleteTo = Math.min(text.length, end + 1);
    return { anchor: start, focus: deleteTo };
  });
  return applyMultiReplace(text, expanded, '', clamped.primaryIndex);
}

export function applyMultiIndent(
  text: string,
  selections: CursorSelection[],
  outdent: boolean,
  primaryIndex: number = 0,
  unit: string = '  '
): MultiEditResult {
  const clamped = clampSelections(selections, text.length, primaryIndex);
  const allCollapsed = clamped.selections.every((s) => s.anchor === s.focus);
  if (allCollapsed && !outdent) {
    return applyMultiReplace(text, clamped.selections, unit, clamped.primaryIndex);
  }

  const lines = text.split('\n');
  const lineStarts: number[] = [];
  let offset = 0;
  for (const line of lines) {
    lineStarts.push(offset);
    offset += line.length + 1;
  }

  const findLineIdx = (pos: number): number => {
    for (let i = lineStarts.length - 1; i >= 0; i--) {
      if (pos >= lineStarts[i]) return i;
    }
    return 0;
  };

  const targetLines = new Set<number>();
  for (const sel of clamped.selections) {
    const { start, end } = normalizeSelection(sel);
    const startLine = findLineIdx(start);
    const effEnd = end > start && text[end - 1] === '\n' ? end - 1 : end;
    const endLine = findLineIdx(effEnd);
    for (let li = startLine; li <= endLine; li++) {
      targetLines.add(li);
    }
  }

  const lineDelta: number[] = new Array(lines.length).fill(0);
  const nextLines = lines.map((line, li) => {
    if (!targetLines.has(li)) return line;
    if (!outdent) {
      lineDelta[li] = unit.length;
      return unit + line;
    }
    let removed = 0;
    if (line.startsWith(unit)) {
      removed = unit.length;
    } else if (line.startsWith('\t')) {
      removed = 1;
    } else {
      const m = line.match(/^ +/);
      if (m) removed = Math.min(unit.length, m[0].length);
    }
    lineDelta[li] = -removed;
    return line.slice(removed);
  });

  const prefixDelta = (pos: number): number => {
    const li = findLineIdx(pos);
    let sumBefore = 0;
    for (let i = 0; i < li; i++) {
      sumBefore += lineDelta[i];
    }
    const col = pos - lineStarts[li];
    const curShift = lineDelta[li] < 0 ? Math.max(lineDelta[li], -col) : lineDelta[li];
    return sumBefore + curShift;
  };

  const nextSelections = clamped.selections.map((sel) => ({
    anchor: Math.max(0, sel.anchor + prefixDelta(sel.anchor)),
    focus: Math.max(0, sel.focus + prefixDelta(sel.focus)),
  }));

  return {
    value: nextLines.join('\n'),
    selections: nextSelections,
    primaryIndex: clamped.primaryIndex,
  };
}

export function moveMultiCursors(
  text: string,
  selections: CursorSelection[],
  direction: 'left' | 'right' | 'up' | 'down' | 'home' | 'end',
  shift: boolean,
  primaryIndex: number = 0
): { selections: CursorSelection[]; primaryIndex: number } {
  const clamped = clampSelections(selections, text.length, primaryIndex);
  const lines = text.split('\n');
  const lineStarts: number[] = [];
  let acc = 0;
  for (const l of lines) {
    lineStarts.push(acc);
    acc += l.length + 1;
  }

  const getLineCol = (pos: number): { line: number; col: number } => {
    for (let i = lineStarts.length - 1; i >= 0; i--) {
      if (pos >= lineStarts[i]) {
        return { line: i, col: pos - lineStarts[i] };
      }
    }
    return { line: 0, col: 0 };
  };

  const moved = clamped.selections.map((sel) => {
    const { start, end } = normalizeSelection(sel);
    let nextFocus = sel.focus;

    if (!shift && start !== end && (direction === 'left' || direction === 'right')) {
      nextFocus = direction === 'left' ? start : end;
      return { anchor: nextFocus, focus: nextFocus };
    }

    const { line, col } = getLineCol(sel.focus);
    switch (direction) {
      case 'left':
        nextFocus = Math.max(0, sel.focus - 1);
        break;
      case 'right':
        nextFocus = Math.min(text.length, sel.focus + 1);
        break;
      case 'home':
        nextFocus = lineStarts[line];
        break;
      case 'end':
        nextFocus = lineStarts[line] + lines[line].length;
        break;
      case 'up':
        if (line > 0) {
          nextFocus = lineStarts[line - 1] + Math.min(col, lines[line - 1].length);
        } else {
          nextFocus = 0;
        }
        break;
      case 'down':
        if (line < lines.length - 1) {
          nextFocus = lineStarts[line + 1] + Math.min(col, lines[line + 1].length);
        } else {
          nextFocus = text.length;
        }
        break;
    }

    return shift
      ? { anchor: sel.anchor, focus: nextFocus }
      : { anchor: nextFocus, focus: nextFocus };
  });

  return clampSelections(moved, text.length, clamped.primaryIndex);
}

function getWordRangeAt(text: string, offset: number): { start: number; end: number } | null {
  if (!text) return null;
  const idx = Math.min(Math.max(0, offset), Math.max(0, text.length - 1));
  const isWordChar = (ch: string | undefined): boolean =>
    Boolean(ch && /[\p{L}\p{N}_-]/u.test(ch));

  let probe = offset;
  if (!isWordChar(text[probe]) && probe > 0 && isWordChar(text[probe - 1])) {
    probe -= 1;
  }
  if (!isWordChar(text[probe])) {
    if (idx < text.length && !/\s/.test(text[idx])) {
      return { start: idx, end: idx + 1 };
    }
    return null;
  }

  let start = probe;
  let end = probe + 1;
  while (start > 0 && isWordChar(text[start - 1])) start -= 1;
  while (end < text.length && isWordChar(text[end])) end += 1;
  return { start, end };
}

export function selectNextOccurrence(
  text: string,
  selections: CursorSelection[],
  primaryIndex: number = 0
): { selections: CursorSelection[]; primaryIndex: number; added: boolean } {
  const clamped = clampSelections(selections, text.length, primaryIndex);
  const current = clamped.selections[clamped.primaryIndex] || clamped.selections[0];
  const normCurrent = normalizeSelection(current);

  if (clamped.selections.length === 1 && normCurrent.start === normCurrent.end) {
    const word = getWordRangeAt(text, normCurrent.start);
    if (!word) {
      return { ...clamped, added: false };
    }
    return {
      selections: [{ anchor: word.start, focus: word.end }],
      primaryIndex: 0,
      added: true,
    };
  }

  const needle = text.slice(normCurrent.start, normCurrent.end);
  if (!needle) {
    return { ...clamped, added: false };
  }

  const existingRanges = clamped.selections.map(normalizeSelection);
  const overlapsExisting = (s: number, e: number) =>
    existingRanges.some((r) => s < r.end && e > r.start);

  const searchFrom = (startPos: number, limitPos: number): number => {
    let pos = startPos;
    while (pos <= limitPos - needle.length) {
      const found = text.indexOf(needle, pos);
      if (found === -1 || found + needle.length > limitPos) break;
      if (!overlapsExisting(found, found + needle.length)) {
        return found;
      }
      pos = found + 1;
    }
    return -1;
  };

  let nextIdx = searchFrom(normCurrent.end, text.length);
  if (nextIdx === -1) {
    nextIdx = searchFrom(0, normCurrent.end);
  }
  if (nextIdx === -1) {
    return { ...clamped, added: false };
  }

  const targetAnchor = nextIdx;
  const targetFocus = nextIdx + needle.length;
  const nextList = [
    ...clamped.selections,
    { anchor: targetAnchor, focus: targetFocus },
  ];
  const sorted = clampSelections(nextList, text.length, nextList.length - 1);
  // Ensure primaryIndex points to the newly added occurrence
  const addedIdx = sorted.selections.findIndex((s) => {
    const n = normalizeSelection(s);
    return n.start === targetAnchor && n.end === targetFocus;
  });

  return {
    selections: sorted.selections,
    primaryIndex: addedIdx !== -1 ? addedIdx : sorted.primaryIndex,
    added: true,
  };
}

const WRAP_PAIR_MAP: Record<string, [string, string]> = {
  '(': ['(', ')'],
  '[': ['[', ']'],
  '{': ['{', '}'],
  '`': ['`', '`'],
  '*': ['*', '*'],
  '_': ['_', '_'],
  '~': ['~', '~'],
  '"': ['"', '"'],
};

const AUTO_CLOSE_MAP: Record<string, string> = {
  '(': ')',
  '[': ']',
  '`': '`',
};

const AUTO_CLOSE_CLOSERS = new Set([')', ']', '`']);

export function handlePairKey(
  text: string,
  selections: CursorSelection[],
  key: string,
  primaryIndex: number = 0
): MultiEditResult | null {
  const clamped = clampSelections(selections, text.length, primaryIndex);
  const hasAnySelection = clamped.selections.some((s) => s.anchor !== s.focus);

  // 1. Wrap selected text with matching pair (works for single or multi-cursor)
  if (hasAnySelection) {
    const pair = WRAP_PAIR_MAP[key];
    if (!pair) return null;
    const [openCh, closeCh] = pair;

    let out = '';
    let lastOffset = 0;
    let delta = 0;
    const nextSelections: CursorSelection[] = [];

    for (const sel of clamped.selections) {
      const { start, end } = normalizeSelection(sel);
      const inner = text.slice(start, end);
      const rep = `${openCh}${inner}${closeCh}`;
      out += text.slice(lastOffset, start) + rep;
      if (start === end) {
        const cur = start + delta + openCh.length;
        nextSelections.push({ anchor: cur, focus: cur });
      } else {
        const newStart = start + delta + openCh.length;
        const newEnd = newStart + inner.length;
        nextSelections.push({ anchor: newStart, focus: newEnd });
      }
      delta += rep.length - (end - start);
      lastOffset = end;
    }

    out += text.slice(lastOffset);
    return {
      value: out,
      selections: nextSelections,
      primaryIndex: clamped.primaryIndex,
    };
  }

  // 2. Collapsed cursor: skip over auto-inserted closer if already right before it
  if (AUTO_CLOSE_CLOSERS.has(key)) {
    const allAtCloser = clamped.selections.every(
      (s) => s.anchor === s.focus && text[s.focus] === key
    );
    if (allAtCloser && !(key === '`' && text[clamped.selections[0].focus - 1] === '`')) {
      return {
        value: text,
        selections: clamped.selections.map((s) => ({
          anchor: s.focus + 1,
          focus: s.focus + 1,
        })),
        primaryIndex: clamped.primaryIndex,
      };
    }
  }

  // 3. Collapsed cursor: auto-close (, [, ` (skip ` if typing fenced ```)
  const closeCh = AUTO_CLOSE_MAP[key];
  if (!closeCh) return null;
  if (key === '`') {
    const nearBacktick = clamped.selections.some(
      (s) => text[s.focus - 1] === '`' || text[s.focus] === '`'
    );
    if (nearBacktick) return null;
  }

  let out = '';
  let lastOffset = 0;
  let delta = 0;
  const nextSelections: CursorSelection[] = [];

  for (const sel of clamped.selections) {
    const pos = sel.focus;
    const rep = `${key}${closeCh}`;
    out += text.slice(lastOffset, pos) + rep;
    const innerPos = pos + delta + 1;
    nextSelections.push({ anchor: innerPos, focus: innerPos });
    delta += rep.length;
    lastOffset = pos;
  }
  out += text.slice(lastOffset);

  return {
    value: out,
    selections: nextSelections,
    primaryIndex: clamped.primaryIndex,
  };
}

export function handlePairBackspace(
  text: string,
  selections: CursorSelection[],
  primaryIndex: number = 0
): MultiEditResult | null {
  const clamped = clampSelections(selections, text.length, primaryIndex);
  const allEmptyPair = clamped.selections.every((s) => {
    if (s.anchor !== s.focus || s.focus <= 0 || s.focus >= text.length) return false;
    const prev = text[s.focus - 1];
    const next = text[s.focus];
    return AUTO_CLOSE_MAP[prev] === next;
  });
  if (!allEmptyPair) return null;

  const ranges = clamped.selections.map((s) => ({
    anchor: s.focus - 1,
    focus: s.focus + 1,
  }));
  return applyMultiReplace(text, ranges, '', clamped.primaryIndex);
}

export interface CharBoundingBox {
  index: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * Resolves a line-relative character offset [0..lineLen] from measured character bounding boxes
 * and a pointer click (clientX, clientY). Handles mid-character left/right snapping and soft-wrapped visual rows.
 */
export function pickCaretOffsetFromCharBoxes(
  boxes: CharBoundingBox[],
  clientX: number,
  clientY: number,
  lineLen: number
): number {
  if (lineLen <= 0 || boxes.length === 0) return 0;

  // 1. Find the visual row closest vertically to clientY (supports soft-wrapped lines)
  let minVertDist = Infinity;
  let anchorBox = boxes[0];
  for (const b of boxes) {
    const dist =
      clientY < b.top
        ? b.top - clientY
        : clientY > b.bottom
          ? clientY - b.bottom
          : 0;
    if (dist < minVertDist) {
      minVertDist = dist;
      anchorBox = b;
      if (dist === 0) break;
    }
  }

  const anchorMidY = (anchorBox.top + anchorBox.bottom) / 2;
  const anchorHeight = Math.max(8, anchorBox.bottom - anchorBox.top);
  const rowBoxes = boxes.filter((b) => {
    const midY = (b.top + b.bottom) / 2;
    return Math.abs(midY - anchorMidY) <= anchorHeight * 0.55;
  });

  const activeRow = rowBoxes.length > 0 ? rowBoxes : boxes;
  for (const b of activeRow) {
    const midX = (b.left + b.right) / 2;
    if (clientX < midX) {
      return Math.max(0, Math.min(lineLen, b.index));
    }
  }

  const lastOnRow = activeRow[activeRow.length - 1];
  return Math.max(0, Math.min(lineLen, lastOnRow.index + 1));
}


/**
 * Pure JSON codec, outline tree operations, and Kanban board projection for MarkLite's `.todo` format (v2).
 *
 * Design philosophy:
 *  - Single source of truth (`version: 2`, `items: TodoOutlineItem[]`) powering BOTH:
 *      1. Minimalist Paper Keyboard Outline (`viewMode: 'outline'`)
 *      2. Visual Two-Column Kanban Board (`viewMode: 'board'` — 未完成 / 已完成)
 *  - Top-level tasks (`depth === 0`) act as Kanban cards, while their indented child tasks (`depth >= 1`)
 *    map 1:1 to each card's interactive subtask checklist.
 *  - Bi-directional inline token helpers keep visual priority/date/tag pickers in Board mode and
 *    `#标签` / `!高优` / `!!紧急` / `@日期` tokens in Outline mode 100% synchronized.
 */

export type TodoViewMode = 'outline' | 'board';

export type TodoOutlineItemKind = 'task' | 'section';

export type TodoTaskStatus = 'todo' | 'done';

export type TodoInlinePriority = 'urgent' | 'high' | 'low';

export type TodoSplitPriority = 'urgent' | 'high' | 'medium' | 'low';

export interface TodoCardImage {
  id: string;
  src: string;
  alt?: string;
  name?: string;
}

export interface TodoOutlineItem {
  id: string;
  kind: TodoOutlineItemKind; // 'task' = checkable todo; 'section' = lightweight group header (## )
  text: string;              // single source of truth containing title + optional #tag / !高优 / !!紧急 / !低 / @date
  done: boolean;             // true when status === 'done' (always false for 'section')
  status?: TodoTaskStatus;   // 'todo' | 'done' (synced with `done`)
  depth: number;             // 0..4 (always 0 for 'section')
  collapsed?: boolean;       // fold state for parent tasks or sections in Outline mode
  note?: string;             // optional inline note / card description
  images: TodoCardImage[];   // inline image attachments (Ctrl+V or drag-and-drop)
  createdAt: number;
  updatedAt: number;
}

export const PRIMARY_TODO_SPLIT_ID = 'main';

export interface TodoSplitPane {
  id: string;
  title: string;
  description?: string;
  priority?: TodoSplitPriority;
  items: TodoOutlineItem[];
  collapsed?: boolean;
  archived?: boolean;
  archivedAt?: number;
  updatedAt: number;
}

export interface TodoBoardDocument {
  format: 'marklite-todo';
  version: 2;
  title: string;
  priority?: TodoSplitPriority;
  hidePendingBadge?: boolean;
  mainSplitTitle?: string;
  mainSplitDescription?: string;
  mainSplitPriority?: TodoSplitPriority;
  mainSplitCollapsed?: boolean;
  mainSplitArchived?: boolean;
  mainSplitArchivedAt?: number;
  items: TodoOutlineItem[];
  splits?: TodoSplitPane[];
  updatedAt: number;
}

export interface ParsedTodoResult {
  board: TodoBoardDocument;
  parseError: string | null;
}

export interface TodoBoardStats {
  total: number;
  done: number;
  todo: number;
  remaining: number;
  completionPercent: number;
}

export type InlineSegment =
  | { type: 'text'; raw: string }
  | { type: 'tag'; raw: string; tag: string }
  | { type: 'priority'; raw: string; priority: TodoInlinePriority }
  | { type: 'due'; raw: string; dueLabel: string };

export interface ParsedInlineTokens {
  segments: InlineSegment[];
  tags: string[];
  priority: TodoInlinePriority | null;
  dueLabel: string | null;
}

export interface OutlineFilterCriteria {
  status?: 'all' | 'todo' | 'done';
  tag?: string | null;
  highPriorityOnly?: boolean;
  query?: string;
}

export interface KanbanSubtaskEntry {
  itemIndex: number;
  item: TodoOutlineItem;
  cleanTitle: string;
}

export interface KanbanCardProjection {
  itemIndex: number;
  item: TodoOutlineItem;
  status: TodoTaskStatus;
  cleanTitle: string;
  priority: TodoInlinePriority | null;
  dueLabel: string | null;
  tags: string[];
  sectionTitle: string | null;
  subtasks: KanbanSubtaskEntry[];
}

export const MAX_OUTLINE_DEPTH = 4;

const LEGACY_BOILERPLATE_DESCRIPTION =
  '基于 JSON 的轻量可视化待办卡片文档，支持描述、子任务清单与图片附件。';

export function createTodoId(prefix = 'todo'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function getItemTaskStatus(item: Pick<TodoOutlineItem, 'kind' | 'done' | 'status'>): TodoTaskStatus {
  if (item.kind === 'section') return 'todo';
  if (item.done || item.status === 'done') return 'done';
  return 'todo';
}

export function createTodoOutlineItem(
  partial?: Partial<Omit<TodoOutlineItem, 'id' | 'createdAt' | 'updatedAt'>> & {
    id?: string;
    createdAt?: number;
    updatedAt?: number;
  }
): TodoOutlineItem {
  const now = Date.now();
  const kind: TodoOutlineItemKind = partial?.kind === 'section' ? 'section' : 'task';
  const rawDepth =
    typeof partial?.depth === 'number' && Number.isFinite(partial.depth)
      ? Math.trunc(partial.depth)
      : 0;
  const depth = kind === 'section' ? 0 : Math.max(0, Math.min(MAX_OUTLINE_DEPTH, rawDepth));
  const noteTrimmed = typeof partial?.note === 'string' ? partial.note : undefined;

  const resolvedStatus: TodoTaskStatus =
    kind === 'section'
      ? 'todo'
      : partial?.status === 'done' || partial?.done === true
        ? 'done'
        : 'todo';
  const done = kind === 'section' ? false : resolvedStatus === 'done';

  const item: TodoOutlineItem = {
    id: partial?.id && partial.id.trim() ? partial.id.trim() : createTodoId('item'),
    kind,
    text: typeof partial?.text === 'string' ? partial.text : '',
    done,
    depth,
    images: Array.isArray(partial?.images) ? partial.images : [],
    createdAt:
      typeof partial?.createdAt === 'number' && Number.isFinite(partial.createdAt)
        ? partial.createdAt
        : now,
    updatedAt:
      typeof partial?.updatedAt === 'number' && Number.isFinite(partial.updatedAt)
        ? partial.updatedAt
        : now,
  };

  if (partial?.collapsed) {
    item.collapsed = true;
  }
  if (noteTrimmed !== undefined && noteTrimmed.length > 0) {
    item.note = noteTrimmed;
  }
  return item;
}

/**
 * Returns true when a task item has no text, no note, and no attached images —
 * i.e. a completely empty placeholder/draft row that should not count as a real todo.
 */
export function isEmptyTodoTask(
  item: Pick<TodoOutlineItem, 'kind' | 'text' | 'note' | 'images'>
): boolean {
  if (item.kind !== 'task') return false;
  return (
    item.text.trim().length === 0 &&
    (!item.note || item.note.trim().length === 0) &&
    (!item.images || item.images.length === 0)
  );
}

/**
 * Returns true when the board contains only the initial blank placeholder row (no user data yet).
 */
export function isBlankPlaceholderBoard(items: readonly TodoOutlineItem[]): boolean {
  return (
    items.length === 1 &&
    items[0].kind === 'task' &&
    items[0].text.trim().length === 0 &&
    !items[0].done &&
    (!items[0].note || items[0].note.trim().length === 0) &&
    items[0].images.length === 0
  );
}

/**
 * Returns true when an outline contains no sections and no non-empty tasks (all rows are completely empty).
 */
export function isOutlineEffectivelyEmpty(items: readonly TodoOutlineItem[]): boolean {
  return items.length === 0 || items.every((item) => isEmptyTodoTask(item));
}

/**
 * Initializes a brand-new `.todo` document with 1 empty focus-ready task row
 * (zero sample placeholder junk).
 */
export function createInitialTodoBoard(title = '待办清单'): TodoBoardDocument {
  const now = Date.now();
  return {
    format: 'marklite-todo',
    version: 2,
    title: title || '待办清单',
    items: [
      createTodoOutlineItem({
        kind: 'task',
        text: '',
        done: false,
        depth: 0,
        images: [],
        createdAt: now,
        updatedAt: now,
      }),
    ],
    updatedAt: now,
  };
}

/**
 * Normalizes outline depths and `done`/`status` invariants so `section` is always `depth: 0, done: false`
 * and no `task` jumps more than +1 level deeper than its preceding task (or > 0 right under a section).
 */
export function normalizeOutlineHierarchy(
  items: readonly TodoOutlineItem[]
): TodoOutlineItem[] {
  let maxAllowedTaskDepth = 0;
  return items.map((item) => {
    if (item.kind === 'section') {
      maxAllowedTaskDepth = 0;
      if (item.depth === 0 && !item.done && item.status === undefined) return item;
      const cleaned: TodoOutlineItem = { ...item, depth: 0, done: false };
      delete cleaned.status;
      return cleaned;
    }
    const clampedDepth = Math.max(
      0,
      Math.min(MAX_OUTLINE_DEPTH, maxAllowedTaskDepth, Math.trunc(item.depth || 0))
    );
    maxAllowedTaskDepth = Math.min(MAX_OUTLINE_DEPTH, clampedDepth + 1);
    const status = getItemTaskStatus(item);
    const nextDone = status === 'done';

    if (
      clampedDepth === item.depth &&
      nextDone === item.done &&
      item.status === undefined
    ) {
      return item;
    }
    const updated: TodoOutlineItem = {
      ...item,
      depth: clampedDepth,
      done: nextDone,
    };
    delete updated.status;
    return updated;
  });
}

function normalizeImage(raw: unknown, idx: number): TodoCardImage | null {
  if (typeof raw === 'string' && raw.trim()) {
    return { id: `img-${idx + 1}`, src: raw.trim() };
  }
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const src = typeof obj.src === 'string' ? obj.src.trim() : '';
  if (!src) return null;
  return {
    id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `img-${idx + 1}`,
    src,
    alt: typeof obj.alt === 'string' ? obj.alt : undefined,
    name: typeof obj.name === 'string' ? obj.name : undefined,
  };
}

function normalizeLegacyStatus(raw: unknown): TodoTaskStatus {
  if (raw === 'done' || raw === 'completed' || raw === true) return 'done';
  return 'todo';
}

function normalizeV2OutlineItem(raw: unknown, idx: number): TodoOutlineItem | null {
  if (typeof raw === 'string') {
    return createTodoOutlineItem({
      id: `item-${idx + 1}`,
      kind: 'task',
      text: raw,
    });
  }
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const now = Date.now();
  const kind: TodoOutlineItemKind = obj.kind === 'section' ? 'section' : 'task';
  const text =
    typeof obj.text === 'string'
      ? obj.text
      : typeof obj.title === 'string'
        ? obj.title
        : '';
  const images = Array.isArray(obj.images)
    ? obj.images
        .map((img, i) => normalizeImage(img, i))
        .filter((x): x is TodoCardImage => x !== null)
    : [];
  const note =
    typeof obj.note === 'string' && obj.note.length > 0
      ? obj.note
      : typeof obj.description === 'string' && obj.description.length > 0
        ? obj.description
        : undefined;

  const isDone =
    kind === 'section'
      ? false
      : Boolean(obj.done ?? obj.checked ?? obj.status === 'done');
  const status: TodoTaskStatus =
    kind === 'section'
      ? 'todo'
      : isDone
        ? 'done'
        : normalizeLegacyStatus(obj.status);

  return createTodoOutlineItem({
    id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `item-${idx + 1}`,
    kind,
    text,
    done: isDone,
    status,
    depth:
      typeof obj.depth === 'number' && Number.isFinite(obj.depth)
        ? Math.trunc(obj.depth)
        : 0,
    collapsed: Boolean(obj.collapsed),
    note,
    images,
    createdAt:
      typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt)
        ? obj.createdAt
        : now,
    updatedAt:
      typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt)
        ? obj.updatedAt
        : now,
  });
}

function normalizeSplitPriority(raw: unknown): TodoSplitPriority | undefined {
  if (typeof raw !== 'string') return undefined;
  const lower = raw.trim().toLowerCase();
  if (lower === 'urgent' || lower === 'p0') return 'urgent';
  if (lower === 'high' || lower === 'p1') return 'high';
  if (lower === 'medium' || lower === 'normal' || lower === 'p2') return 'medium';
  if (lower === 'low' || lower === 'p3') return 'low';
  return undefined;
}

function normalizeSplitPane(raw: unknown, idx: number): TodoSplitPane | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const now = Date.now();
  const rawItems = Array.isArray(obj.items) ? obj.items : [];
  const normalizedItems = normalizeOutlineHierarchy(
    rawItems
      .map((entry, itemIdx) => normalizeV2OutlineItem(entry, itemIdx))
      .filter((x): x is TodoOutlineItem => x !== null)
  );
  const rawId = typeof obj.id === 'string' ? obj.id.trim() : '';
  const id =
    rawId && rawId !== PRIMARY_TODO_SPLIT_ID
      ? rawId
      : `split-${idx + 2}-${now.toString(36)}`;
  const title =
    typeof obj.title === 'string'
      ? obj.title
      : `分栏 ${idx + 2}`;
  const updatedAt =
    typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt)
      ? obj.updatedAt
      : now;

  const pane: TodoSplitPane = {
    id,
    title,
    items:
      normalizedItems.length > 0
        ? normalizedItems
        : [createTodoOutlineItem({ text: '' })],
    updatedAt,
  };
  if (typeof obj.description === 'string' && obj.description.length > 0) {
    pane.description = obj.description;
  }
  const priority = normalizeSplitPriority(obj.priority);
  if (priority) {
    pane.priority = priority;
  }
  if (obj.collapsed) {
    pane.collapsed = true;
  }
  if (obj.archived) {
    pane.archived = true;
    if (typeof obj.archivedAt === 'number' && Number.isFinite(obj.archivedAt)) {
      pane.archivedAt = obj.archivedAt;
    }
  }
  return pane;
}

interface LegacyNormalizedCard {
  id: string;
  title: string;
  description: string;
  status: TodoTaskStatus;
  isUrgent: boolean;
  isHigh: boolean;
  tags: string[];
  dueDate?: string;
  images: TodoCardImage[];
  checklist: Array<{ id: string; text: string; done: boolean }>;
  createdAt: number;
  updatedAt: number;
}

function normalizeLegacyCard(raw: unknown, idx: number): LegacyNormalizedCard | null {
  if (typeof raw === 'string' && raw.trim()) {
    const now = Date.now();
    return {
      id: `item-${idx + 1}`,
      title: raw.trim(),
      description: '',
      status: 'todo',
      isUrgent: false,
      isHigh: false,
      tags: [],
      images: [],
      checklist: [],
      createdAt: now,
      updatedAt: now,
    };
  }
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const now = Date.now();
  const title =
    typeof obj.title === 'string' && obj.title.trim()
      ? obj.title.trim()
      : typeof obj.text === 'string' && obj.text.trim()
        ? obj.text.trim()
        : typeof obj.name === 'string' && obj.name.trim()
          ? obj.name.trim()
          : `未命名待办 ${idx + 1}`;

  const rawPriority = typeof obj.priority === 'string' ? obj.priority.toLowerCase() : '';
  const isUrgent = rawPriority === 'urgent' || rawPriority === 'p0';
  const isHigh = rawPriority === 'high' || rawPriority === 'p1';

  const tags = Array.isArray(obj.tags)
    ? obj.tags
        .map((t) => String(t).trim().replace(/^#+/, ''))
        .filter(Boolean)
    : [];

  const images = Array.isArray(obj.images)
    ? obj.images
        .map((img, i) => normalizeImage(img, i))
        .filter((x): x is TodoCardImage => x !== null)
    : [];

  const rawChecklist = Array.isArray(obj.checklist)
    ? obj.checklist
    : Array.isArray(obj.subtasks)
      ? obj.subtasks
      : [];
  const checklist = rawChecklist
    .map((chk, cIdx) => {
      if (typeof chk === 'string' && chk.trim()) {
        return { id: `chk-${idx + 1}-${cIdx + 1}`, text: chk.trim(), done: false };
      }
      if (!chk || typeof chk !== 'object') return null;
      const cObj = chk as Record<string, unknown>;
      const cText = typeof cObj.text === 'string' ? cObj.text.trim() : '';
      if (!cText) return null;
      return {
        id:
          typeof cObj.id === 'string' && cObj.id.trim()
            ? cObj.id.trim()
            : `chk-${idx + 1}-${cIdx + 1}`,
        text: cText,
        done: Boolean(cObj.done ?? cObj.checked),
      };
    })
    .filter((x): x is { id: string; text: string; done: boolean } => x !== null);

  return {
    id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `card-${idx + 1}`,
    title,
    description: typeof obj.description === 'string' ? obj.description : '',
    status: normalizeLegacyStatus(obj.status ?? obj.done),
    isUrgent,
    isHigh,
    tags,
    dueDate:
      typeof obj.dueDate === 'string' && obj.dueDate.trim()
        ? obj.dueDate.trim()
        : undefined,
    images,
    checklist,
    createdAt:
      typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt)
        ? obj.createdAt
        : now,
    updatedAt:
      typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt)
        ? obj.updatedAt
        : now,
  };
}

function synthesizeLegacyCardText(card: LegacyNormalizedCard): string {
  const parts: string[] = [card.title];
  if (card.isUrgent && !/(?:^|\s)!!/.test(card.title)) {
    parts.push('!!紧急');
  } else if (card.isHigh && !/(?:^|\s)!(?:高优|高|p0|p1|high)/i.test(card.title)) {
    parts.push('!高优');
  }
  for (const tag of card.tags) {
    if (!card.title.includes(`#${tag}`)) {
      parts.push(`#${tag}`);
    }
  }
  if (card.dueDate && !card.title.includes(`@${card.dueDate}`)) {
    parts.push(`@${card.dueDate}`);
  }
  return parts.join(' ').trim();
}

function migrateLegacyCardsToOutlineItems(
  cards: readonly LegacyNormalizedCard[],
  legacyBoardDescription?: string
): TodoOutlineItem[] {
  if (cards.length === 0) {
    const emptyItem = createTodoOutlineItem({ text: '' });
    if (
      legacyBoardDescription &&
      legacyBoardDescription.trim() &&
      legacyBoardDescription.trim() !== LEGACY_BOILERPLATE_DESCRIPTION
    ) {
      emptyItem.note = legacyBoardDescription.trim();
    }
    return [emptyItem];
  }

  const buckets: Record<TodoTaskStatus, LegacyNormalizedCard[]> = {
    todo: [],
    done: [],
  };
  for (const card of cards) {
    buckets[card.status].push(card);
  }

  const nonEmptyBuckets = (['todo', 'done'] as const).filter(
    (status) => buckets[status].length > 0
  );
  const shouldEmitStatusSections = nonEmptyBuckets.length > 1;

  const sectionLabels: Record<TodoTaskStatus, string> = {
    todo: '未完成',
    done: '已完成',
  };

  const items: TodoOutlineItem[] = [];
  for (const status of nonEmptyBuckets) {
    if (shouldEmitStatusSections) {
      items.push(
        createTodoOutlineItem({
          id: `sec-${status}`,
          kind: 'section',
          text: sectionLabels[status],
          done: false,
          depth: 0,
        })
      );
    }

    for (const card of buckets[status]) {
      items.push(
        createTodoOutlineItem({
          id: card.id,
          kind: 'task',
          text: synthesizeLegacyCardText(card),
          done: card.status === 'done',
          status: card.status,
          depth: 0,
          note: card.description.trim() ? card.description.trim() : undefined,
          images: card.images,
          createdAt: card.createdAt,
          updatedAt: card.updatedAt,
        })
      );

      for (const chk of card.checklist) {
        items.push(
          createTodoOutlineItem({
            id: chk.id,
            kind: 'task',
            text: chk.text,
            done: chk.done,
            status: chk.done ? 'done' : 'todo',
            depth: 1,
            images: [],
            createdAt: card.createdAt,
            updatedAt: card.updatedAt,
          })
        );
      }
    }
  }

  return normalizeOutlineHierarchy(items);
}

function isLikelyV2ItemsArray(obj: Record<string, unknown>): boolean {
  if (obj.version === 2) return true;
  if (!Array.isArray(obj.items)) return false;
  if (Array.isArray(obj.cards) || Array.isArray(obj.todos)) return false;
  if (obj.version === 1) return false;
  if (obj.items.length === 0) return true;
  return obj.items.some(
    (entry) =>
      entry &&
      typeof entry === 'object' &&
      ('kind' in entry || 'depth' in entry || ('text' in entry && !('checklist' in entry)))
  );
}

/**
 * Tolerantly parses `.todo` JSON text into a normalized v2 `TodoBoardDocument`.
 * Seamlessly migrates v1 Kanban boards (`cards` / `todos`) and hand-written JSON arrays,
 * while returning a non-destructive `parseError` if JSON syntax is malformed.
 */
export function parseTodoJson(rawText: string, fallbackTitle = '待办清单'): ParsedTodoResult {
  const trimmed = (rawText || '').trim();
  if (!trimmed) {
    return {
      board: createInitialTodoBoard(fallbackTitle),
      parseError: null,
    };
  }

  try {
    const parsed: unknown = JSON.parse(trimmed);

    if (Array.isArray(parsed)) {
      const looksV2 =
        parsed.length > 0 &&
        parsed.every(
          (entry) =>
            entry &&
            typeof entry === 'object' &&
            ('kind' in entry || 'depth' in entry || ('text' in entry && !('title' in entry)))
        );
      if (looksV2) {
        const v2Items = normalizeOutlineHierarchy(
          parsed
            .map((entry, idx) => normalizeV2OutlineItem(entry, idx))
            .filter((x): x is TodoOutlineItem => x !== null)
        );
        return {
          board: {
            format: 'marklite-todo',
            version: 2,
            title: fallbackTitle,
            items: v2Items.length > 0 ? v2Items : [createTodoOutlineItem({ text: '' })],
            updatedAt: Date.now(),
          },
          parseError: null,
        };
      }

      const legacyCards = parsed
        .map((entry, idx) => normalizeLegacyCard(entry, idx))
        .filter((x): x is LegacyNormalizedCard => x !== null);
      return {
        board: {
          format: 'marklite-todo',
          version: 2,
          title: fallbackTitle,
          items: migrateLegacyCardsToOutlineItems(legacyCards),
          updatedAt: Date.now(),
        },
        parseError: null,
      };
    }

    if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      const resolvedTitle =
        typeof obj.title === 'string' && obj.title.trim()
          ? obj.title.trim()
          : fallbackTitle;
      const resolvedUpdatedAt =
        typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt)
          ? obj.updatedAt
          : Date.now();

      if (isLikelyV2ItemsArray(obj)) {
        const rawItems = Array.isArray(obj.items) ? obj.items : [];
        const normalized = normalizeOutlineHierarchy(
          rawItems
            .map((entry, idx) => normalizeV2OutlineItem(entry, idx))
            .filter((x): x is TodoOutlineItem => x !== null)
        );
        const rawSplits = Array.isArray(obj.splits) ? obj.splits : [];
        const seenSplitIds = new Set<string>([PRIMARY_TODO_SPLIT_ID]);
        const normalizedSplits: TodoSplitPane[] = [];
        for (let sIdx = 0; sIdx < rawSplits.length; sIdx++) {
          const pane = normalizeSplitPane(rawSplits[sIdx], sIdx);
          if (!pane) continue;
          let uniqueId = pane.id;
          while (seenSplitIds.has(uniqueId)) {
            uniqueId = `${pane.id}-${sIdx + 1}`;
          }
          seenSplitIds.add(uniqueId);
          normalizedSplits.push(uniqueId === pane.id ? pane : { ...pane, id: uniqueId });
        }
        const mainSplitTitle =
          typeof obj.mainSplitTitle === 'string' ? obj.mainSplitTitle : undefined;

        const boardOut: TodoBoardDocument = {
          format: 'marklite-todo',
          version: 2,
          title: resolvedTitle,
          items:
            normalized.length > 0
              ? normalized
              : [createTodoOutlineItem({ text: '' })],
          updatedAt: resolvedUpdatedAt,
        };
        const boardPriority = normalizeSplitPriority(obj.priority);
        if (boardPriority) {
          boardOut.priority = boardPriority;
        }
        if (obj.hidePendingBadge === true) {
          boardOut.hidePendingBadge = true;
        }
        if (
          mainSplitTitle !== undefined &&
          (normalizedSplits.length > 0 || mainSplitTitle.trim().length > 0)
        ) {
          boardOut.mainSplitTitle = mainSplitTitle;
        }
        if (
          typeof obj.mainSplitDescription === 'string' &&
          obj.mainSplitDescription.length > 0
        ) {
          boardOut.mainSplitDescription = obj.mainSplitDescription;
        }
        const mainSplitPriority = normalizeSplitPriority(obj.mainSplitPriority);
        if (mainSplitPriority) {
          boardOut.mainSplitPriority = mainSplitPriority;
        }
        if (obj.mainSplitCollapsed) {
          boardOut.mainSplitCollapsed = true;
        }
        if (obj.mainSplitArchived) {
          boardOut.mainSplitArchived = true;
          if (
            typeof obj.mainSplitArchivedAt === 'number' &&
            Number.isFinite(obj.mainSplitArchivedAt)
          ) {
            boardOut.mainSplitArchivedAt = obj.mainSplitArchivedAt;
          }
        }
        if (normalizedSplits.length > 0) {
          boardOut.splits = normalizedSplits;
        }
        return {
          board: boardOut,
          parseError: null,
        };
      }

      const rawLegacyList = Array.isArray(obj.cards)
        ? obj.cards
        : Array.isArray(obj.todos)
          ? obj.todos
          : Array.isArray(obj.items)
            ? obj.items
            : [];
      const legacyCards = rawLegacyList
        .map((entry, idx) => normalizeLegacyCard(entry, idx))
        .filter((x): x is LegacyNormalizedCard => x !== null);
      const legacyDesc = typeof obj.description === 'string' ? obj.description : undefined;

      return {
        board: {
          format: 'marklite-todo',
          version: 2,
          title: resolvedTitle,
          items: migrateLegacyCardsToOutlineItems(legacyCards, legacyDesc),
          updatedAt: resolvedUpdatedAt,
        },
        parseError: null,
      };
    }

    return {
      board: {
        format: 'marklite-todo',
        version: 2,
        title: fallbackTitle,
        items: [],
        updatedAt: Date.now(),
      },
      parseError: 'JSON 根节点必须是对象或任务数组',
    };
  } catch (err) {
    return {
      board: {
        format: 'marklite-todo',
        version: 2,
        title: fallbackTitle,
        items: [],
        updatedAt: Date.now(),
      },
      parseError: err instanceof Error ? err.message : 'JSON 格式解析失败',
    };
  }
}

function cleanItemsForSerialization(items: readonly TodoOutlineItem[]): TodoOutlineItem[] {
  const safeList =
    items.length > 0 ? items : [createTodoOutlineItem({ text: '' })];
  return normalizeOutlineHierarchy(safeList).map((item) => {
    const status = getItemTaskStatus(item);
    const out: TodoOutlineItem = {
      id: item.id,
      kind: item.kind,
      text: item.text,
      done: item.kind === 'section' ? false : status === 'done',
      depth: item.kind === 'section' ? 0 : item.depth,
      images: item.images || [],
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    };
    if (item.collapsed) {
      out.collapsed = true;
    }
    if (item.note !== undefined && item.note.length > 0) {
      out.note = item.note;
    }
    return out;
  });
}

export function serializeTodoBoard(board: TodoBoardDocument): string {
  const normalizedItems = cleanItemsForSerialization(board.items);
  const hasExtraSplits = Array.isArray(board.splits) && board.splits.length > 0;

  const clean: TodoBoardDocument = {
    format: 'marklite-todo',
    version: 2,
    title: board.title ?? '待办清单',
    items: normalizedItems,
    updatedAt: board.updatedAt || Date.now(),
  };

  if (board.priority) {
    clean.priority = board.priority;
  }
  if (board.hidePendingBadge) {
    clean.hidePendingBadge = true;
  }
  if (
    typeof board.mainSplitDescription === 'string' &&
    board.mainSplitDescription.length > 0
  ) {
    clean.mainSplitDescription = board.mainSplitDescription;
  }
  if (board.mainSplitPriority) {
    clean.mainSplitPriority = board.mainSplitPriority;
  }
  if (board.mainSplitCollapsed) {
    clean.mainSplitCollapsed = true;
  }
  if (board.mainSplitArchived) {
    clean.mainSplitArchived = true;
    if (
      typeof board.mainSplitArchivedAt === 'number' &&
      Number.isFinite(board.mainSplitArchivedAt)
    ) {
      clean.mainSplitArchivedAt = board.mainSplitArchivedAt;
    }
  }

  if (hasExtraSplits && board.splits) {
    if (typeof board.mainSplitTitle === 'string') {
      clean.mainSplitTitle = board.mainSplitTitle;
    }
    clean.splits = board.splits.map((pane, idx) => {
      const serializedPane: TodoSplitPane = {
        id: pane.id && pane.id !== PRIMARY_TODO_SPLIT_ID ? pane.id : createTodoId('split'),
        title: typeof pane.title === 'string' ? pane.title : `分栏 ${idx + 2}`,
        items: cleanItemsForSerialization(pane.items),
        updatedAt: pane.updatedAt || clean.updatedAt,
      };
      if (typeof pane.description === 'string' && pane.description.length > 0) {
        serializedPane.description = pane.description;
      }
      if (pane.priority) {
        serializedPane.priority = pane.priority;
      }
      if (pane.collapsed) {
        serializedPane.collapsed = true;
      }
      if (pane.archived) {
        serializedPane.archived = true;
        if (
          typeof pane.archivedAt === 'number' &&
          Number.isFinite(pane.archivedAt)
        ) {
          serializedPane.archivedAt = pane.archivedAt;
        }
      }
      return serializedPane;
    });
  } else if (typeof board.mainSplitTitle === 'string' && board.mainSplitTitle.trim().length > 0) {
    clean.mainSplitTitle = board.mainSplitTitle;
  }

  return `${JSON.stringify(clean, null, 2)}\n`;
}

/**
 * Returns all Split panes of a `.todo` document in display order:
 * index 0 is always the primary pane (`id: 'main'`, backed by `board.items`),
 * followed by any additional panes in `board.splits`.
 */
export function getBoardSplitPanes(
  board: TodoBoardDocument,
  defaultMainTitle = '主分栏'
): TodoSplitPane[] {
  const primary: TodoSplitPane = {
    id: PRIMARY_TODO_SPLIT_ID,
    title:
      typeof board.mainSplitTitle === 'string'
        ? board.mainSplitTitle
        : defaultMainTitle,
    items: board.items,
    updatedAt: board.updatedAt,
  };
  if (
    typeof board.mainSplitDescription === 'string' &&
    board.mainSplitDescription.length > 0
  ) {
    primary.description = board.mainSplitDescription;
  }
  if (board.mainSplitPriority) {
    primary.priority = board.mainSplitPriority;
  }
  if (board.mainSplitCollapsed) {
    primary.collapsed = true;
  }
  if (board.mainSplitArchived) {
    primary.archived = true;
    if (
      typeof board.mainSplitArchivedAt === 'number' &&
      Number.isFinite(board.mainSplitArchivedAt)
    ) {
      primary.archivedAt = board.mainSplitArchivedAt;
    }
  }
  if (!board.splits || board.splits.length === 0) {
    return [primary];
  }
  return [primary, ...board.splits];
}

/**
 * Appends a brand-new independent Split pane to a `.todo` document.
 */
export function addBoardSplitPane(
  board: TodoBoardDocument,
  title?: string,
  defaultMainTitle = '分栏 1'
): { board: TodoBoardDocument; createdSplit: TodoSplitPane } {
  const now = Date.now();
  const existingSplits = board.splits || [];
  const nextNumber = existingSplits.length + 2;
  const createdSplit: TodoSplitPane = {
    id: createTodoId('split'),
    title: title?.trim() || `分栏 ${nextNumber}`,
    items: [
      createTodoOutlineItem({
        kind: 'task',
        text: '',
        done: false,
        depth: 0,
        images: [],
        createdAt: now,
        updatedAt: now,
      }),
    ],
    updatedAt: now,
  };

  return {
    board: {
      ...board,
      mainSplitTitle:
        typeof board.mainSplitTitle === 'string'
          ? board.mainSplitTitle
          : defaultMainTitle,
      splits: [...existingSplits, createdSplit],
      updatedAt: now,
    },
    createdSplit,
  };
}

/**
 * Updates `items` inside a specific Split pane (`'main'` or an extra split ID),
 * normalizing hierarchy and guaranteeing at least one blank row when emptied.
 */
export function updateBoardSplitItems(
  board: TodoBoardDocument,
  splitId: string,
  updater: (prevItems: TodoOutlineItem[]) => TodoOutlineItem[]
): TodoBoardDocument {
  const now = Date.now();
  const ensureNonEmpty = (nextRaw: TodoOutlineItem[]): TodoOutlineItem[] =>
    nextRaw.length > 0
      ? normalizeOutlineHierarchy(nextRaw)
      : [createTodoOutlineItem({ text: '' })];

  if (!splitId || splitId === PRIMARY_TODO_SPLIT_ID || !board.splits?.length) {
    return {
      ...board,
      items: ensureNonEmpty(updater(board.items)),
      updatedAt: now,
    };
  }

  return {
    ...board,
    splits: board.splits.map((pane) =>
      pane.id === splitId
        ? {
            ...pane,
            items: ensureNonEmpty(updater(pane.items)),
            updatedAt: now,
          }
        : pane
    ),
    updatedAt: now,
  };
}

/**
 * Renames a specific Split pane without altering `board.title`.
 */
export function renameBoardSplitPane(
  board: TodoBoardDocument,
  splitId: string,
  nextTitle: string
): TodoBoardDocument {
  const now = Date.now();
  if (splitId === PRIMARY_TODO_SPLIT_ID) {
    return {
      ...board,
      mainSplitTitle: nextTitle,
      updatedAt: now,
    };
  }
  if (!board.splits?.length) return board;
  return {
    ...board,
    splits: board.splits.map((pane) =>
      pane.id === splitId ? { ...pane, title: nextTitle, updatedAt: now } : pane
    ),
    updatedAt: now,
  };
}

/**
 * Updates metadata (`description` and/or `priority`) on a specific Split pane.
 */
export function updateBoardSplitMeta(
  board: TodoBoardDocument,
  splitId: string,
  patch: { description?: string; priority?: TodoSplitPriority | null }
): TodoBoardDocument {
  const now = Date.now();
  if (!splitId || splitId === PRIMARY_TODO_SPLIT_ID) {
    const nextBoard: TodoBoardDocument = {
      ...board,
      updatedAt: now,
    };
    if ('description' in patch) {
      if (patch.description && patch.description.length > 0) {
        nextBoard.mainSplitDescription = patch.description;
      } else {
        delete nextBoard.mainSplitDescription;
      }
    }
    if ('priority' in patch) {
      if (patch.priority) {
        nextBoard.mainSplitPriority = patch.priority;
      } else {
        delete nextBoard.mainSplitPriority;
      }
    }
    return nextBoard;
  }
  if (!board.splits?.length) return board;
  return {
    ...board,
    splits: board.splits.map((pane) => {
      if (pane.id !== splitId) return pane;
      const updatedPane: TodoSplitPane = {
        ...pane,
        updatedAt: now,
      };
      if ('description' in patch) {
        if (patch.description && patch.description.length > 0) {
          updatedPane.description = patch.description;
        } else {
          delete updatedPane.description;
        }
      }
      if ('priority' in patch) {
        if (patch.priority) {
          updatedPane.priority = patch.priority;
        } else {
          delete updatedPane.priority;
        }
      }
      return updatedPane;
    }),
    updatedAt: now,
  };
}

/**
 * Updates file-level `.todo` document metadata (`priority` and/or `hidePendingBadge`).
 */
export function updateBoardDocumentMeta(
  board: TodoBoardDocument,
  patch: { priority?: TodoSplitPriority | null; hidePendingBadge?: boolean }
): TodoBoardDocument {
  const now = Date.now();
  const nextBoard: TodoBoardDocument = {
    ...board,
    updatedAt: now,
  };
  if ('priority' in patch) {
    if (patch.priority) {
      nextBoard.priority = patch.priority;
    } else {
      delete nextBoard.priority;
    }
  }
  if ('hidePendingBadge' in patch) {
    if (patch.hidePendingBadge) {
      nextBoard.hidePendingBadge = true;
    } else {
      delete nextBoard.hidePendingBadge;
    }
  }
  return nextBoard;
}

/**
 * Closes/removes a Split pane. When `mode === 'merge'`, non-blank items in the closed
 * split are appended into the remaining neighbor split so zero tasks are lost.
 * When only 1 split remains afterward, collapses cleanly back to a standard single-pane `.todo`.
 */
export function removeBoardSplitPane(
  board: TodoBoardDocument,
  splitId: string,
  mode: 'discard' | 'merge' = 'discard'
): { board: TodoBoardDocument; nextActiveSplitId: string } {
  const panes = getBoardSplitPanes(board, '分栏 1');
  if (panes.length <= 1) {
    return { board, nextActiveSplitId: PRIMARY_TODO_SPLIT_ID };
  }
  const targetIdx = panes.findIndex((p) => p.id === splitId);
  if (targetIdx === -1) {
    return { board, nextActiveSplitId: PRIMARY_TODO_SPLIT_ID };
  }

  const removedPane = panes[targetIdx];
  const remaining = panes.filter((_, idx) => idx !== targetIdx);
  const receiverIdx = Math.max(0, targetIdx - 1);

  if (mode === 'merge' && !isOutlineEffectivelyEmpty(removedPane.items)) {
    const receiver = remaining[receiverIdx];
    const baseItems = isOutlineEffectivelyEmpty(receiver.items) ? [] : receiver.items;
    remaining[receiverIdx] = {
      ...receiver,
      items: normalizeOutlineHierarchy([...baseItems, ...removedPane.items]),
      updatedAt: Date.now(),
    };
  }

  const now = Date.now();
  const [newPrimary, ...newExtras] = remaining;
  const nextBoard: TodoBoardDocument = {
    format: 'marklite-todo',
    version: 2,
    title: board.title,
    items:
      newPrimary.items.length > 0
        ? normalizeOutlineHierarchy(newPrimary.items)
        : [createTodoOutlineItem({ text: '' })],
    updatedAt: now,
  };

  if (board.priority) {
    nextBoard.priority = board.priority;
  }
  if (board.hidePendingBadge) {
    nextBoard.hidePendingBadge = true;
  }
  if (newPrimary.description && newPrimary.description.length > 0) {
    nextBoard.mainSplitDescription = newPrimary.description;
  }
  if (newPrimary.priority) {
    nextBoard.mainSplitPriority = newPrimary.priority;
  }
  if (newPrimary.collapsed) {
    nextBoard.mainSplitCollapsed = true;
  }
  if (newPrimary.archived) {
    nextBoard.mainSplitArchived = true;
    if (
      typeof newPrimary.archivedAt === 'number' &&
      Number.isFinite(newPrimary.archivedAt)
    ) {
      nextBoard.mainSplitArchivedAt = newPrimary.archivedAt;
    }
  }
  if (newExtras.length > 0) {
    nextBoard.mainSplitTitle = newPrimary.title;
    nextBoard.splits = newExtras;
  } else if (newPrimary.title.trim()) {
    nextBoard.mainSplitTitle = newPrimary.title;
  }

  const nextActiveSplitId =
    receiverIdx === 0
      ? PRIMARY_TODO_SPLIT_ID
      : newExtras[receiverIdx - 1]?.id || PRIMARY_TODO_SPLIT_ID;

  return { board: nextBoard, nextActiveSplitId };
}

/**
 * Toggles (or explicitly sets) the folded/collapsed state of a Split pane (`'main'` or extra split).
 */
export function toggleBoardSplitCollapsed(
  board: TodoBoardDocument,
  splitId: string,
  forceCollapsed?: boolean
): TodoBoardDocument {
  const now = Date.now();
  if (!splitId || splitId === PRIMARY_TODO_SPLIT_ID) {
    const nextCollapsed =
      typeof forceCollapsed === 'boolean'
        ? forceCollapsed
        : !board.mainSplitCollapsed;
    const nextBoard: TodoBoardDocument = {
      ...board,
      mainSplitCollapsed: nextCollapsed ? true : undefined,
      updatedAt: now,
    };
    if (!nextCollapsed) {
      delete nextBoard.mainSplitCollapsed;
    }
    return nextBoard;
  }

  if (!board.splits?.length) return board;
  return {
    ...board,
    splits: board.splits.map((pane) => {
      if (pane.id !== splitId) return pane;
      const nextCollapsed =
        typeof forceCollapsed === 'boolean' ? forceCollapsed : !pane.collapsed;
      const updatedPane: TodoSplitPane = {
        ...pane,
        collapsed: nextCollapsed ? true : undefined,
        updatedAt: now,
      };
      if (!nextCollapsed) {
        delete updatedPane.collapsed;
      }
      return updatedPane;
    }),
    updatedAt: now,
  };
}

/**
 * Archives or unarchives a Split pane (`'main'` or extra split).
 * Archiving marks the split as completed: all non-empty tasks inside are marked `done: true`,
 * the split is flagged `archived: true` with `archivedAt`, and auto-collapsed to keep active work clean.
 * Restoring clears `archived`/`archivedAt` and expands the split back into the active list.
 */
export function toggleBoardSplitArchived(
  board: TodoBoardDocument,
  splitId: string,
  forceArchived?: boolean
): TodoBoardDocument {
  const now = Date.now();
  const markAllNonEmptyDone = (items: readonly TodoOutlineItem[]): TodoOutlineItem[] =>
    normalizeOutlineHierarchy(
      items.map((item) => {
        if (item.kind !== 'task' || isEmptyTodoTask(item)) return item;
        const updated: TodoOutlineItem = {
          ...item,
          done: true,
          updatedAt: now,
        };
        delete updated.status;
        return updated;
      })
    );

  if (!splitId || splitId === PRIMARY_TODO_SPLIT_ID) {
    const nextArchived =
      typeof forceArchived === 'boolean'
        ? forceArchived
        : !board.mainSplitArchived;
    const nextBoard: TodoBoardDocument = {
      ...board,
      items: nextArchived ? markAllNonEmptyDone(board.items) : board.items,
      updatedAt: now,
    };
    if (nextArchived) {
      nextBoard.mainSplitArchived = true;
      nextBoard.mainSplitArchivedAt = now;
      nextBoard.mainSplitCollapsed = true;
    } else {
      delete nextBoard.mainSplitArchived;
      delete nextBoard.mainSplitArchivedAt;
      delete nextBoard.mainSplitCollapsed;
    }
    return nextBoard;
  }

  if (!board.splits?.length) return board;
  return {
    ...board,
    splits: board.splits.map((pane) => {
      if (pane.id !== splitId) return pane;
      const nextArchived =
        typeof forceArchived === 'boolean' ? forceArchived : !pane.archived;
      const updatedPane: TodoSplitPane = {
        ...pane,
        items: nextArchived ? markAllNonEmptyDone(pane.items) : pane.items,
        updatedAt: now,
      };
      if (nextArchived) {
        updatedPane.archived = true;
        updatedPane.archivedAt = now;
        updatedPane.collapsed = true;
      } else {
        delete updatedPane.archived;
        delete updatedPane.archivedAt;
        delete updatedPane.collapsed;
      }
      return updatedPane;
    }),
    updatedAt: now,
  };
}

/**
 * Collapses or expands ALL non-archived Split panes in a `.todo` document simultaneously.
 */
export function setAllBoardSplitsCollapsed(
  board: TodoBoardDocument,
  collapsed: boolean
): TodoBoardDocument {
  const now = Date.now();
  const nextBoard: TodoBoardDocument = {
    ...board,
    mainSplitCollapsed: board.mainSplitArchived
      ? board.mainSplitCollapsed
      : collapsed
        ? true
        : undefined,
    splits: board.splits?.map((pane) => {
      if (pane.archived) return pane;
      const updatedPane: TodoSplitPane = {
        ...pane,
        collapsed: collapsed ? true : undefined,
        updatedAt: now,
      };
      if (!collapsed) {
        delete updatedPane.collapsed;
      }
      return updatedPane;
    }),
    updatedAt: now,
  };
  if (!board.mainSplitArchived && !collapsed) {
    delete nextBoard.mainSplitCollapsed;
  }
  return nextBoard;
}

/**
 * Reorders Split panes via drag-and-drop (`before` or `after` `targetSplitId`),
 * seamlessly promoting/demoting index 0 (`PRIMARY_TODO_SPLIT_ID`) and returning
 * the dragged pane's resulting `nextActiveSplitId`.
 */
export function reorderBoardSplitPanes(
  board: TodoBoardDocument,
  fromSplitId: string,
  targetSplitId: string,
  position: 'before' | 'after',
  defaultMainTitle = '分栏 1'
): { board: TodoBoardDocument; nextActiveSplitId: string } {
  const panes = getBoardSplitPanes(board, defaultMainTitle);
  if (panes.length <= 1 || fromSplitId === targetSplitId) {
    return { board, nextActiveSplitId: fromSplitId };
  }
  const fromIdx = panes.findIndex((p) => p.id === fromSplitId);
  const targetIdx = panes.findIndex((p) => p.id === targetSplitId);
  if (fromIdx === -1 || targetIdx === -1) {
    return { board, nextActiveSplitId: fromSplitId };
  }

  const rawInsertIdx = position === 'before' ? targetIdx : targetIdx + 1;
  if (rawInsertIdx === fromIdx || rawInsertIdx === fromIdx + 1) {
    return { board, nextActiveSplitId: fromSplitId };
  }

  const movedPane = panes[fromIdx];
  const remaining = panes.filter((_, idx) => idx !== fromIdx);
  const insertIdx = rawInsertIdx > fromIdx ? rawInsertIdx - 1 : rawInsertIdx;
  const reordered = [
    ...remaining.slice(0, insertIdx),
    movedPane,
    ...remaining.slice(insertIdx),
  ];

  const now = Date.now();
  const [newPrimary, ...rawExtras] = reordered;
  const usedIds = new Set<string>([PRIMARY_TODO_SPLIT_ID]);
  const newExtras: TodoSplitPane[] = rawExtras.map((pane) => {
    let resolvedId =
      pane.id && pane.id !== PRIMARY_TODO_SPLIT_ID
        ? pane.id
        : createTodoId('split');
    while (usedIds.has(resolvedId)) {
      resolvedId = createTodoId('split');
    }
    usedIds.add(resolvedId);
    const out: TodoSplitPane = {
      id: resolvedId,
      title: pane.title,
      items:
        pane.items.length > 0
          ? normalizeOutlineHierarchy(pane.items)
          : [createTodoOutlineItem({ text: '' })],
      updatedAt: pane.updatedAt || now,
    };
    if (pane.description && pane.description.length > 0) {
      out.description = pane.description;
    }
    if (pane.priority) {
      out.priority = pane.priority;
    }
    if (pane.collapsed) {
      out.collapsed = true;
    }
    if (pane.archived) {
      out.archived = true;
      if (
        typeof pane.archivedAt === 'number' &&
        Number.isFinite(pane.archivedAt)
      ) {
        out.archivedAt = pane.archivedAt;
      }
    }
    return out;
  });

  const nextBoard: TodoBoardDocument = {
    format: 'marklite-todo',
    version: 2,
    title: board.title,
    mainSplitTitle: newPrimary.title,
    items:
      newPrimary.items.length > 0
        ? normalizeOutlineHierarchy(newPrimary.items)
        : [createTodoOutlineItem({ text: '' })],
    splits: newExtras,
    updatedAt: now,
  };
  if (board.priority) {
    nextBoard.priority = board.priority;
  }
  if (board.hidePendingBadge) {
    nextBoard.hidePendingBadge = true;
  }
  if (newPrimary.description && newPrimary.description.length > 0) {
    nextBoard.mainSplitDescription = newPrimary.description;
  }
  if (newPrimary.priority) {
    nextBoard.mainSplitPriority = newPrimary.priority;
  }
  if (newPrimary.collapsed) {
    nextBoard.mainSplitCollapsed = true;
  }
  if (newPrimary.archived) {
    nextBoard.mainSplitArchived = true;
    if (
      typeof newPrimary.archivedAt === 'number' &&
      Number.isFinite(newPrimary.archivedAt)
    ) {
      nextBoard.mainSplitArchivedAt = newPrimary.archivedAt;
    }
  }

  const nextActiveSplitId =
    insertIdx === 0
      ? PRIMARY_TODO_SPLIT_ID
      : newExtras[insertIdx - 1]?.id || PRIMARY_TODO_SPLIT_ID;

  return { board: nextBoard, nextActiveSplitId };
}

/**
 * Moves an outline row (together with its governed subtask/section subtree) either
 * within the same Split or across two different Splits (`targetIndex === null` appends at the end).
 * Preserves relative indentation within the moved subtree and automatically expands a collapsed
 * destination Split so the dropped items are immediately visible.
 */
export function moveOutlineSubtreeAcrossSplits(
  board: TodoBoardDocument,
  fromSplitId: string,
  fromIndex: number,
  toSplitId: string,
  targetIndex: number | null
): TodoBoardDocument {
  const panes = getBoardSplitPanes(board, '分栏 1');
  const sourcePane = panes.find((p) => p.id === fromSplitId);
  const destPane = panes.find((p) => p.id === toSplitId);
  if (!sourcePane || !destPane) return board;
  if (fromIndex < 0 || fromIndex >= sourcePane.items.length) return board;

  if (fromSplitId === toSplitId) {
    const slot = targetIndex === null ? sourcePane.items.length : targetIndex;
    return updateBoardSplitItems(board, fromSplitId, (prev) =>
      moveItemSubtreeToIndex(prev, fromIndex, slot)
    );
  }

  if (isBlankPlaceholderBoard(sourcePane.items)) {
    return board;
  }

  const now = Date.now();
  const { start, end } = getSubtreeRange(sourcePane.items, fromIndex);
  const rawSubtree = sourcePane.items.slice(start, end + 1);
  const remainingSource = [
    ...sourcePane.items.slice(0, start),
    ...sourcePane.items.slice(end + 1),
  ];

  const destBase = isBlankPlaceholderBoard(destPane.items)
    ? []
    : [...destPane.items];
  const clampedInsert =
    targetIndex === null
      ? destBase.length
      : Math.max(0, Math.min(destBase.length, Math.trunc(targetIndex)));

  let rebasedSubtree = rawSubtree;
  const rootItem = rawSubtree[0];
  if (rootItem && rootItem.kind === 'task') {
    const prevDestItem = clampedInsert > 0 ? destBase[clampedInsert - 1] : null;
    const maxAllowedRootDepth =
      !prevDestItem || prevDestItem.kind === 'section'
        ? 0
        : Math.min(MAX_OUTLINE_DEPTH, prevDestItem.depth + 1);
    const targetRootDepth = Math.min(rootItem.depth, maxAllowedRootDepth);
    const depthDelta = targetRootDepth - rootItem.depth;
    if (depthDelta !== 0) {
      rebasedSubtree = rawSubtree.map((it) =>
        it.kind === 'task'
          ? {
              ...it,
              depth: Math.max(
                0,
                Math.min(MAX_OUTLINE_DEPTH, it.depth + depthDelta)
              ),
              updatedAt: now,
            }
          : it
      );
    }
  }

  const mergedDest = normalizeOutlineHierarchy([
    ...destBase.slice(0, clampedInsert),
    ...rebasedSubtree,
    ...destBase.slice(clampedInsert),
  ]);

  let nextBoard = updateBoardSplitItems(board, fromSplitId, () => remainingSource);
  nextBoard = updateBoardSplitItems(nextBoard, toSplitId, () => mergedDest);
  if (destPane.collapsed) {
    nextBoard = toggleBoardSplitCollapsed(nextBoard, toSplitId, false);
  }
  return nextBoard;
}

/**
 * Computes aggregate task statistics across ALL splits in a `.todo` document.
 */
export function computeBoardAggregateStats(board: TodoBoardDocument): TodoBoardStats {
  if (!board.splits || board.splits.length === 0) {
    return computeTodoStats(board.items);
  }
  let total = 0;
  let done = 0;
  for (const pane of getBoardSplitPanes(board)) {
    const st = computeTodoStats(pane.items);
    total += st.total;
    done += st.done;
  }
  const remaining = Math.max(0, total - done);
  return {
    total,
    done,
    todo: remaining,
    remaining,
    completionPercent: total > 0 ? Math.round((done / total) * 100) : 0,
  };
}

/**
 * Extracts union of `#tags` and `hasHighPriority` across all splits.
 */
export function extractBoardAggregateMetadata(board: TodoBoardDocument): {
  tags: string[];
  hasHighPriority: boolean;
} {
  if (!board.splits || board.splits.length === 0) {
    return extractOutlineMetadata(board.items);
  }
  const combinedItems: TodoOutlineItem[] = [];
  for (const pane of getBoardSplitPanes(board)) {
    combinedItems.push(...pane.items);
  }
  return extractOutlineMetadata(combinedItems);
}

const INLINE_DELIMITER_RE =
  /[\s，。；、！？：（）【】《》“”‘’]+|[^\s，。；、！？：（）【】《》“”‘’]+/g;
const IS_DELIMITER_CHUNK_RE = /^[\s，。；、！？：（）【】《》“”‘’]+$/;
const TRAILING_ASCII_PUNCT_RE = /([,.;!?\])]+)$/;
const URGENT_TOKEN_RE = /^(?:!!紧急|!!urgent|!!)$/i;
const HIGH_TOKEN_RE = /^(?:!高优|!高|!high|!p0|!p1)$/i;
const LOW_TOKEN_RE = /^(?:!低优|!低|!low|!p3)$/i;
const TAG_TOKEN_RE = /^#([\p{L}\p{N}_\-/]+)$/u;
const DUE_TOKEN_RE =
  /^@(今天|明天|后天|本周|下周|today|tomorrow|this-week|next-week|\d{4}-\d{1,2}-\d{1,2}|\d{1,2}-\d{1,2}|\d{1,2}\/\d{1,2})$/i;

function pushTextSegment(segments: InlineSegment[], raw: string): void {
  if (!raw) return;
  const last = segments[segments.length - 1];
  if (last && last.type === 'text') {
    last.raw += raw;
  } else {
    segments.push({ type: 'text', raw });
  }
}

/**
 * Real-time non-destructive inline token parser for `#标签`, `!高优` / `!!紧急` / `!低`,
 * and `@今天` / `@明天` / `@YYYY-MM-DD` / `@MM-DD`.
 * Never mutates the original string; ignores URLs (`http://a#b`), hex codes (`color:#fff`),
 * and email addresses (`user@domain.com`).
 */
export function parseInlineTokens(text: string): ParsedInlineTokens {
  if (!text) {
    return { segments: [], tags: [], priority: null, dueLabel: null };
  }

  const segments: InlineSegment[] = [];
  const tags: string[] = [];
  const seenTagsLower = new Set<string>();
  let priority: TodoInlinePriority | null = null;
  let dueLabel: string | null = null;

  const chunks = text.match(INLINE_DELIMITER_RE) || [];
  for (const chunk of chunks) {
    if (IS_DELIMITER_CHUNK_RE.test(chunk)) {
      pushTextSegment(segments, chunk);
      continue;
    }

    let core = chunk;
    let trailing = '';
    const punctMatch = chunk.match(TRAILING_ASCII_PUNCT_RE);
    if (punctMatch && punctMatch[1].length < chunk.length) {
      trailing = punctMatch[1];
      core = chunk.slice(0, chunk.length - trailing.length);
    }

    if (URGENT_TOKEN_RE.test(core)) {
      priority = 'urgent';
      segments.push({ type: 'priority', raw: core, priority: 'urgent' });
      pushTextSegment(segments, trailing);
      continue;
    }

    if (HIGH_TOKEN_RE.test(core)) {
      if (priority !== 'urgent') {
        priority = 'high';
      }
      segments.push({ type: 'priority', raw: core, priority: 'high' });
      pushTextSegment(segments, trailing);
      continue;
    }

    if (LOW_TOKEN_RE.test(core)) {
      if (priority === null) {
        priority = 'low';
      }
      segments.push({ type: 'priority', raw: core, priority: 'low' });
      pushTextSegment(segments, trailing);
      continue;
    }

    const tagMatch = core.match(TAG_TOKEN_RE);
    if (tagMatch) {
      const tagName = tagMatch[1];
      const lower = tagName.toLowerCase();
      if (!seenTagsLower.has(lower)) {
        seenTagsLower.add(lower);
        tags.push(tagName);
      }
      segments.push({ type: 'tag', raw: core, tag: tagName });
      pushTextSegment(segments, trailing);
      continue;
    }

    const dueMatch = core.match(DUE_TOKEN_RE);
    if (dueMatch) {
      if (dueLabel === null) {
        dueLabel = dueMatch[1];
      }
      segments.push({ type: 'due', raw: core, dueLabel: dueMatch[1] });
      pushTextSegment(segments, trailing);
      continue;
    }

    pushTextSegment(segments, chunk);
  }

  return {
    segments,
    tags,
    priority,
    dueLabel,
  };
}

/**
 * Extracts the human-readable plain title with `#标签`, `!高优` / `!!紧急`, and `@日期`
 * tokens stripped out cleanly (used on Kanban cards so metadata isn't duplicated in the title).
 */
export function extractCleanTaskTitle(text: string): string {
  if (!text) return '';
  const { segments } = parseInlineTokens(text);
  const plain = segments
    .filter((seg) => seg.type === 'text')
    .map((seg) => seg.raw)
    .join('')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return plain || text.trim();
}

/**
 * Updates or clears the plain title portion of `text` while preserving all existing inline
 * `#标签`, `!优先级`, and `@日期` tokens intact.
 */
export function replaceCleanTaskTitle(existingText: string, nextCleanTitle: string): string {
  const { segments } = parseInlineTokens(existingText);
  const tokenRaws = segments
    .filter((seg) => seg.type !== 'text')
    .map((seg) => seg.raw);
  const trimmedTitle = nextCleanTitle.trim();
  if (tokenRaws.length === 0) return trimmedTitle;
  return [trimmedTitle, ...tokenRaws].filter(Boolean).join(' ');
}

/**
 * Bi-directionally sets or clears `!高优` / `!!紧急` inside `text` so visual UI clicks in
 * Board/Outline stay 100% synced with inline text tokens.
 */
export function setInlinePriorityInText(
  text: string,
  priority: TodoInlinePriority | null,
  isEn = false
): string {
  const { segments } = parseInlineTokens(text);
  const kept = segments
    .filter((seg) => seg.type !== 'priority')
    .map((seg) => seg.raw)
    .join('')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (!priority) return kept;
  const token =
    priority === 'urgent'
      ? isEn
        ? '!!urgent'
        : '!!紧急'
      : priority === 'high'
        ? isEn
          ? '!high'
          : '!高优'
        : isEn
          ? '!low'
          : '!低';
  return kept ? `${kept} ${token}` : token;
}

/**
 * Bi-directionally sets or clears `@日期` inside `text`.
 */
export function setInlineDueInText(text: string, dueLabel: string | null): string {
  const { segments } = parseInlineTokens(text);
  const kept = segments
    .filter((seg) => seg.type !== 'due')
    .map((seg) => seg.raw)
    .join('')
    .replace(/\s{2,}/g, ' ')
    .trim();
  const cleanDue = (dueLabel || '').trim().replace(/^@+/, '');
  if (!cleanDue) return kept;
  return kept ? `${kept} @${cleanDue}` : `@${cleanDue}`;
}

/**
 * Appends `#tag` to `text` if not already present.
 */
export function addInlineTagToText(text: string, rawTag: string): string {
  const cleanTag = rawTag
    .trim()
    .replace(/^#+/, '')
    .replace(/[\s，。；、！？：（）【】《》“”‘’]+/g, '');
  if (!cleanTag) return text;
  const { tags } = parseInlineTokens(text);
  if (tags.some((t) => t.toLowerCase() === cleanTag.toLowerCase())) {
    return text;
  }
  const trimmed = text.trim();
  return trimmed ? `${trimmed} #${cleanTag}` : `#${cleanTag}`;
}

/**
 * Removes `#tag` from `text`.
 */
export function removeInlineTagFromText(text: string, tagToRemove: string): string {
  const targetLower = tagToRemove.trim().replace(/^#+/, '').toLowerCase();
  if (!targetLower) return text;
  const { segments } = parseInlineTokens(text);
  return segments
    .filter((seg) => !(seg.type === 'tag' && seg.tag.toLowerCase() === targetLower))
    .map((seg) => seg.raw)
    .join('')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function measureLeadingIndentLevel(line: string): number {
  const leading = line.match(/^[ \t]*/)?.[0] || '';
  let tabs = 0;
  let spaces = 0;
  for (const ch of leading) {
    if (ch === '\t') tabs += 1;
    else spaces += 1;
  }
  return tabs + Math.floor(spaces / 2);
}

/**
 * Splits multi-line pasted text (from WeChat, Feishu, Markdown checklists, numbered lists,
 * or headings) into properly indented `TodoOutlineItem[]`.
 */
export function parseMultiLinePaste(
  rawText: string,
  baseDepth = 0
): TodoOutlineItem[] {
  const normalized = (rawText || '').replace(/\r\n?/g, '\n');
  const nonEmptyLines = normalized
    .split('\n')
    .filter((line) => line.trim().length > 0);

  if (nonEmptyLines.length === 0) return [];

  const rawLevels = nonEmptyLines.map(measureLeadingIndentLevel);
  const minIndent = Math.min(...rawLevels);
  const clampedBase = Math.max(0, Math.min(MAX_OUTLINE_DEPTH, Math.trunc(baseDepth)));
  const now = Date.now();

  let maxAllowedTaskDepth = clampedBase;
  const result: TodoOutlineItem[] = [];

  for (let i = 0; i < nonEmptyLines.length; i++) {
    const line = nonEmptyLines[i];
    const trimmed = line.trim();
    const relIndent = Math.max(0, rawLevels[i] - minIndent);

    const sectionMatch = trimmed.match(/^#{1,3}\s+(.+)$/);
    if (sectionMatch) {
      maxAllowedTaskDepth = 0;
      result.push(
        createTodoOutlineItem({
          kind: 'section',
          text: sectionMatch[1].trim(),
          done: false,
          depth: 0,
          createdAt: now,
          updatedAt: now,
        })
      );
      continue;
    }

    let done = false;
    let bodyText = trimmed;

    const checkboxMatch = trimmed.match(/^[-*+]\s+\[([ xX✓✔])\]\s*(.*)$/);
    if (checkboxMatch) {
      done = checkboxMatch[1].trim().length > 0;
      bodyText = checkboxMatch[2].trim();
    } else {
      const listMatch = trimmed.match(/^(?:[-*+•·]|\d+[.)、])\s+(.+)$/);
      if (listMatch) {
        bodyText = listMatch[1].trim();
      }
    }

    const desiredDepth = clampedBase + relIndent;
    const depth = Math.max(
      0,
      Math.min(MAX_OUTLINE_DEPTH, desiredDepth, maxAllowedTaskDepth)
    );
    maxAllowedTaskDepth = Math.min(MAX_OUTLINE_DEPTH, depth + 1);

    result.push(
      createTodoOutlineItem({
        kind: 'task',
        text: bodyText,
        done,
        depth,
        createdAt: now,
        updatedAt: now,
      })
    );
  }

  return result;
}

/**
 * Returns the inclusive `[start, end]` range of an item and its governed subtree:
 *  - For `'section'`: extends up to the item right before the next `'section'`.
 *  - For `'task'`: extends across all contiguous following `'task'` items with `depth > item.depth`.
 */
export function getSubtreeRange(
  items: readonly TodoOutlineItem[],
  index: number
): { start: number; end: number } {
  if (index < 0 || index >= items.length) {
    return { start: index, end: index };
  }
  const root = items[index];
  let end = index;
  if (root.kind === 'section') {
    while (end + 1 < items.length && items[end + 1].kind !== 'section') {
      end += 1;
    }
    return { start: index, end };
  }

  while (
    end + 1 < items.length &&
    items[end + 1].kind === 'task' &&
    items[end + 1].depth > root.depth
  ) {
    end += 1;
  }
  return { start: index, end };
}

/**
 * Indents `items[index]` and its entire subtree by +1 level (capped at `MAX_OUTLINE_DEPTH`
 * and `prevTask.depth + 1`). Automatically uncollapses its new parent task if collapsed.
 */
export function indentItemSubtree(
  items: readonly TodoOutlineItem[],
  index: number
): TodoOutlineItem[] {
  if (index <= 0 || index >= items.length) return [...items];
  const target = items[index];
  if (target.kind !== 'task') return [...items];

  const prev = items[index - 1];
  if (prev.kind === 'section') return [...items];

  const maxAllowed = Math.min(MAX_OUTLINE_DEPTH, prev.depth + 1);
  const nextDepth = target.depth + 1;
  if (nextDepth > maxAllowed) return [...items];

  const { start, end } = getSubtreeRange(items, index);
  for (let i = start; i <= end; i++) {
    if (items[i].depth + 1 > MAX_OUTLINE_DEPTH) {
      return [...items];
    }
  }

  let newParentIdx = -1;
  for (let p = start - 1; p >= 0; p--) {
    if (items[p].kind === 'section') break;
    if (items[p].depth === target.depth) {
      newParentIdx = p;
      break;
    }
  }

  const now = Date.now();
  return items.map((item, idx) => {
    if (idx === newParentIdx && item.collapsed) {
      return { ...item, collapsed: undefined, updatedAt: now };
    }
    if (idx >= start && idx <= end) {
      return { ...item, depth: item.depth + 1, updatedAt: now };
    }
    return item;
  });
}

/**
 * Outdents `items[index]` and its entire subtree by -1 level (minimum 0).
 */
export function outdentItemSubtree(
  items: readonly TodoOutlineItem[],
  index: number
): TodoOutlineItem[] {
  if (index < 0 || index >= items.length) return [...items];
  const target = items[index];
  if (target.kind !== 'task' || target.depth <= 0) return [...items];

  const { start, end } = getSubtreeRange(items, index);
  const now = Date.now();
  return normalizeOutlineHierarchy(
    items.map((item, idx) => {
      if (idx >= start && idx <= end) {
        return { ...item, depth: Math.max(0, item.depth - 1), updatedAt: now };
      }
      return item;
    })
  );
}

/**
 * Moves `items[index]` together with its governed subtree up or down across sibling blocks.
 */
export function moveItemSubtree(
  items: readonly TodoOutlineItem[],
  index: number,
  direction: 'up' | 'down'
): TodoOutlineItem[] {
  if (index < 0 || index >= items.length) return [...items];
  const target = items[index];
  const { start, end } = getSubtreeRange(items, index);

  if (target.kind === 'section') {
    if (direction === 'up') {
      if (start === 0) return [...items];
      let prevBlockStart = 0;
      for (let p = start - 1; p >= 0; p--) {
        if (items[p].kind === 'section') {
          prevBlockStart = p;
          break;
        }
      }
      return moveItemSubtreeToIndex(items, index, prevBlockStart);
    }
    if (end >= items.length - 1) return [...items];
    const nextSectionRange = getSubtreeRange(items, end + 1);
    return moveItemSubtreeToIndex(items, index, nextSectionRange.end + 1);
  }

  if (direction === 'up') {
    if (start === 0) return [...items];
    let p = start - 1;
    while (p >= 0 && items[p].kind === 'task' && items[p].depth > target.depth) {
      p -= 1;
    }
    if (p >= 0 && items[p].kind === 'task' && items[p].depth === target.depth) {
      return moveItemSubtreeToIndex(items, index, p);
    }
    if (target.depth === 0 && items[start - 1].kind === 'section') {
      return moveItemSubtreeToIndex(items, index, start - 1);
    }
    return [...items];
  }

  if (end >= items.length - 1) return [...items];
  const nextItem = items[end + 1];
  if (nextItem.kind === 'task' && nextItem.depth === target.depth) {
    const nextSiblingRange = getSubtreeRange(items, end + 1);
    return moveItemSubtreeToIndex(items, index, nextSiblingRange.end + 1);
  }
  if (target.depth === 0 && nextItem.kind === 'section') {
    return moveItemSubtreeToIndex(items, index, end + 2);
  }
  return [...items];
}

/**
 * Moves `items[fromIndex]` and its subtree to raw slot `targetIndex` (`0..items.length`),
 * automatically rejecting drops inside its own subtree and normalizing depths cleanly.
 */
export function moveItemSubtreeToIndex(
  items: readonly TodoOutlineItem[],
  fromIndex: number,
  targetIndex: number
): TodoOutlineItem[] {
  if (fromIndex < 0 || fromIndex >= items.length) return [...items];
  const { start, end } = getSubtreeRange(items, fromIndex);
  const clampedTarget = Math.max(0, Math.min(items.length, Math.trunc(targetIndex)));

  if (clampedTarget >= start && clampedTarget <= end + 1) {
    return [...items];
  }

  const subtree = items.slice(start, end + 1);
  const remaining = [...items.slice(0, start), ...items.slice(end + 1)];
  const insertAt =
    clampedTarget > end ? clampedTarget - subtree.length : clampedTarget;
  const clampedInsert = Math.max(0, Math.min(remaining.length, insertAt));

  const merged = [
    ...remaining.slice(0, clampedInsert),
    ...subtree,
    ...remaining.slice(clampedInsert),
  ];
  return normalizeOutlineHierarchy(merged);
}

/**
 * Computes descendant task progress `{ total, done }` for a parent task (or section).
 */
export function getTaskChildProgress(
  items: readonly TodoOutlineItem[],
  index: number
): { total: number; done: number } {
  if (index < 0 || index >= items.length) return { total: 0, done: 0 };
  const { start, end } = getSubtreeRange(items, index);
  if (end <= start) return { total: 0, done: 0 };

  let total = 0;
  let done = 0;
  for (let i = start + 1; i <= end; i++) {
    if (items[i].kind === 'task' && !isEmptyTodoTask(items[i])) {
      total += 1;
      if (getItemTaskStatus(items[i]) === 'done') done += 1;
    }
  }
  return { total, done };
}

/**
 * Computes overall task statistics (`kind === 'task'` only, excluding completely empty tasks),
 * returning accurate `todo`, `done`, `total`, `remaining`, and `completionPercent`.
 */
export function computeTodoStats(items: readonly TodoOutlineItem[]): TodoBoardStats {
  let total = 0;
  let done = 0;
  for (const item of items) {
    if (item.kind !== 'task' || isEmptyTodoTask(item)) continue;
    total += 1;
    if (getItemTaskStatus(item) === 'done') {
      done += 1;
    }
  }
  const remaining = Math.max(0, total - done);
  return {
    total,
    done,
    todo: remaining,
    remaining,
    completionPercent: total > 0 ? Math.round((done / total) * 100) : 0,
  };
}

/**
 * Extracts all unique `#tags` (in appearance order) and whether any `!高优` / `!!紧急`
 * task exists across the document.
 */
export function extractOutlineMetadata(items: readonly TodoOutlineItem[]): {
  tags: string[];
  hasHighPriority: boolean;
} {
  const tags: string[] = [];
  const seenLower = new Set<string>();
  let hasHighPriority = false;

  for (const item of items) {
    const parsed = parseInlineTokens(item.text);
    if (parsed.priority === 'high' || parsed.priority === 'urgent') {
      hasHighPriority = true;
    }
    for (const t of parsed.tags) {
      const lower = t.toLowerCase();
      if (!seenLower.has(lower)) {
        seenLower.add(lower);
        tags.push(t);
      }
    }
  }
  return { tags, hasHighPriority };
}

/**
 * Computes indices hidden due to collapsed parent tasks or sections, plus `+N` hidden counts.
 */
export function computeCollapsedState(items: readonly TodoOutlineItem[]): {
  hiddenIndices: Set<number>;
  hiddenCountByIndex: Map<number, number>;
  collapsibleCount: number;
  anyCollapsed: boolean;
} {
  const hiddenIndices = new Set<number>();
  const hiddenCountByIndex = new Map<number, number>();
  let collapsibleCount = 0;
  let anyCollapsed = false;

  for (let i = 0; i < items.length; i++) {
    const { end } = getSubtreeRange(items, i);
    const hasChildren = end > i;
    if (hasChildren) {
      collapsibleCount += 1;
      if (items[i].collapsed) {
        anyCollapsed = true;
      }
    }
    if (hiddenIndices.has(i)) continue;
    if (hasChildren && items[i].collapsed) {
      hiddenCountByIndex.set(i, end - i);
      for (let k = i + 1; k <= end; k++) {
        hiddenIndices.add(k);
      }
    }
  }

  return {
    hiddenIndices,
    hiddenCountByIndex,
    collapsibleCount,
    anyCollapsed,
  };
}

/**
 * Filters outline items by status (`all` | `todo` | `done`), `#tag`, `!高优`/`!!紧急`,
 * and search query, automatically retaining all ancestor `task` rows and owning `section` headers
 * whenever any descendant matches.
 */
export function filterOutlineItems(
  items: readonly TodoOutlineItem[],
  criteria: OutlineFilterCriteria
): Set<number> {
  const status = criteria.status || 'all';
  const tagLower = criteria.tag ? criteria.tag.trim().toLowerCase() : '';
  const highOnly = Boolean(criteria.highPriorityOnly);
  const queryLower = (criteria.query || '').trim().toLowerCase();

  const hasFilter =
    status !== 'all' || tagLower.length > 0 || highOnly || queryLower.length > 0;

  const visible = new Set<number>();
  if (!hasFilter) {
    for (let i = 0; i < items.length; i++) {
      visible.add(i);
    }
    return visible;
  }

  const includeAncestorsOf = (childIndex: number) => {
    let neededDepth = items[childIndex].kind === 'task' ? items[childIndex].depth : 0;
    for (let p = childIndex - 1; p >= 0; p--) {
      const candidate = items[p];
      if (candidate.kind === 'task' && candidate.depth < neededDepth) {
        visible.add(p);
        neededDepth = candidate.depth;
      } else if (candidate.kind === 'section') {
        visible.add(p);
        break;
      }
    }
  };

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.kind === 'section') {
      if (
        status === 'all' &&
        !tagLower &&
        !highOnly &&
        queryLower &&
        item.text.toLowerCase().includes(queryLower)
      ) {
        visible.add(i);
      }
      continue;
    }

    const itemStatus = getItemTaskStatus(item);
    if (status === 'todo' && itemStatus === 'done') continue;
    if (status === 'done' && itemStatus !== 'done') continue;

    const tokens = parseInlineTokens(item.text);
    if (
      tagLower &&
      !tokens.tags.some((t) => t.toLowerCase() === tagLower)
    ) {
      continue;
    }
    if (
      highOnly &&
      tokens.priority !== 'high' &&
      tokens.priority !== 'urgent'
    ) {
      continue;
    }
    if (queryLower) {
      const inText = item.text.toLowerCase().includes(queryLower);
      const inNote = (item.note || '').toLowerCase().includes(queryLower);
      if (!inText && !inNote) continue;
    }

    visible.add(i);
    includeAncestorsOf(i);
  }

  return visible;
}

const GENERIC_STATUS_SECTION_NAMES = new Set([
  '待办',
  '进行中',
  '已完成',
  'todo',
  'doing',
  'in progress',
  'done',
]);

/**
 * Projects `board.items` into 3-column Kanban cards (`depth === 0` tasks) with their
 * nested subtasks (`depth >= 1` tasks), tags, priority, due label, and section kicker.
 */
export function extractKanbanCards(
  items: readonly TodoOutlineItem[],
  criteria?: Pick<OutlineFilterCriteria, 'tag' | 'highPriorityOnly' | 'query'>
): KanbanCardProjection[] {
  if (isBlankPlaceholderBoard(items)) {
    return [];
  }

  const tagLower = criteria?.tag ? criteria.tag.trim().toLowerCase() : '';
  const highOnly = Boolean(criteria?.highPriorityOnly);
  const queryLower = (criteria?.query || '').trim().toLowerCase();

  const cards: KanbanCardProjection[] = [];
  let currentSectionTitle: string | null = null;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.kind === 'section') {
      const trimmedSec = item.text.trim();
      currentSectionTitle =
        trimmedSec && !GENERIC_STATUS_SECTION_NAMES.has(trimmedSec.toLowerCase())
          ? trimmedSec
          : null;
      continue;
    }

    if (item.depth !== 0) continue;

    // Skip completely empty untitled draft rows in Kanban view unless they carry notes/images/non-empty subtasks
    const { end } = getSubtreeRange(items, i);
    let hasNonEmptySubtasks = false;
    for (let k = i + 1; k <= end; k++) {
      if (items[k].kind === 'task' && !isEmptyTodoTask(items[k])) {
        hasNonEmptySubtasks = true;
        break;
      }
    }
    if (isEmptyTodoTask(item) && !hasNonEmptySubtasks) {
      continue;
    }

    const tokens = parseInlineTokens(item.text);
    const subtasks: KanbanSubtaskEntry[] = [];
    const allTags = [...tokens.tags];
    const seenTags = new Set(tokens.tags.map((t) => t.toLowerCase()));
    let effectivePriority = tokens.priority;

    for (let k = i + 1; k <= end; k++) {
      const child = items[k];
      if (child.kind !== 'task' || isEmptyTodoTask(child)) continue;
      const childTokens = parseInlineTokens(child.text);
      for (const ct of childTokens.tags) {
        if (!seenTags.has(ct.toLowerCase())) {
          seenTags.add(ct.toLowerCase());
          allTags.push(ct);
        }
      }
      if (childTokens.priority === 'urgent') {
        effectivePriority = 'urgent';
      } else if (childTokens.priority === 'high' && effectivePriority !== 'urgent') {
        effectivePriority = 'high';
      }
      subtasks.push({
        itemIndex: k,
        item: child,
        cleanTitle: extractCleanTaskTitle(child.text) || child.text,
      });
    }

    if (tagLower && !allTags.some((t) => t.toLowerCase() === tagLower)) {
      continue;
    }
    if (highOnly && effectivePriority !== 'high' && effectivePriority !== 'urgent') {
      continue;
    }
    if (queryLower) {
      const haystacks = [
        item.text,
        item.note || '',
        currentSectionTitle || '',
        ...subtasks.map((s) => s.item.text),
      ];
      if (!haystacks.some((h) => h.toLowerCase().includes(queryLower))) {
        continue;
      }
    }

    cards.push({
      itemIndex: i,
      item,
      status: getItemTaskStatus(item),
      cleanTitle: extractCleanTaskTitle(item.text),
      priority: tokens.priority,
      dueLabel: tokens.dueLabel,
      tags: tokens.tags,
      sectionTitle: currentSectionTitle,
      subtasks,
    });
  }

  return cards;
}

/**
 * Updates a task's status (`todo` | `done`) cleanly while preserving all outline fields.
 */
export function setOutlineItemStatus(
  items: readonly TodoOutlineItem[],
  index: number,
  nextStatus: TodoTaskStatus
): TodoOutlineItem[] {
  if (index < 0 || index >= items.length) return [...items];
  const now = Date.now();
  return normalizeOutlineHierarchy(
    items.map((it, idx) => {
      if (idx !== index || it.kind !== 'task') return it;
      const updated: TodoOutlineItem = {
        ...it,
        done: nextStatus === 'done',
        updatedAt: now,
      };
      delete updated.status;
      return updated;
    })
  );
}

/**
 * Moves a Kanban card (and its subtask subtree) to `nextStatus` and optionally places it
 * right before `beforeItemIndex` (or at the end when `beforeItemIndex === null`).
 */
export function moveKanbanCardSubtree(
  items: readonly TodoOutlineItem[],
  fromItemIndex: number,
  nextStatus: TodoTaskStatus,
  beforeItemIndex: number | null = null
): TodoOutlineItem[] {
  const statusUpdated = setOutlineItemStatus(items, fromItemIndex, nextStatus);
  if (beforeItemIndex === null || beforeItemIndex === fromItemIndex) {
    return statusUpdated;
  }
  return moveItemSubtreeToIndex(statusUpdated, fromItemIndex, beforeItemIndex);
}

/**
 * Extracts all image `src` strings referenced by a `.todo` JSON document
 * so the desktop host can hydrate relative/local disk images just like Markdown.
 */
export function extractTodoImageSources(rawJson: string): string[] {
  const sources = new Set<string>();
  const trimmed = rawJson.trim();
  if (!trimmed || !trimmed.includes('"images"')) return [];
  try {
    const parsed = parseTodoJson(trimmed);
    for (const pane of getBoardSplitPanes(parsed.board)) {
      for (const item of pane.items) {
        for (const img of item.images) {
          if (img.src && img.src.trim()) {
            sources.add(img.src.trim());
          }
        }
      }
    }
  } catch {
    // Ignore malformed draft JSON while typing
  }
  return Array.from(sources);
}

function appendFormattedOutlineItems(
  lines: string[],
  items: readonly TodoOutlineItem[],
  headingLevel: '##' | '###' = '##'
): void {
  if (isOutlineEffectivelyEmpty(items)) return;
  const minDepth = items.reduce(
    (min, it) =>
      it.kind === 'task' && !isEmptyTodoTask(it)
        ? Math.min(min, Math.max(0, it.depth))
        : min,
    Infinity
  );
  const baseDepth = Number.isFinite(minDepth) ? minDepth : 0;

  for (const item of items) {
    if (item.kind === 'section') {
      lines.push('', `${headingLevel} ${item.text.trim() || '分组'}`);
      continue;
    }
    if (isEmptyTodoTask(item)) continue;

    const relDepth = Math.max(0, item.depth - baseDepth);
    const indent = '  '.repeat(relDepth);
    const status = getItemTaskStatus(item);
    lines.push(`${indent}- [${status === 'done' ? 'x' : ' '}] ${item.text}`);

    if (item.note && item.note.trim()) {
      for (const noteLine of item.note.trim().split('\n')) {
        lines.push(`${indent}  ${noteLine}`);
      }
    }

    for (const img of item.images) {
      lines.push(`${indent}  ![${img.alt || img.name || '附图'}](${img.src})`);
    }
  }
}

export interface TodoFilePendingBadge {
  /** Unfinished tasks counted for the filename badge (excludes empty rows, low-priority splits/tasks, archived splits). */
  badgeCount: number;
  /** Raw unfinished task count across the whole `.todo` file (including low-priority items). */
  totalRemaining: number;
  /** Unfinished tasks omitted from `badgeCount` because they or their split are marked `low`. */
  excludedLowCount: number;
  /** Whether the filename pending-count dot/badge should be rendered. */
  showBadge: boolean;
  /** Why `showBadge` is false, useful for informative tooltips. */
  hiddenReason?: 'disabled' | 'file-low' | 'zero';
  /** Highest priority among counted unfinished tasks/splits for subtle badge accenting. */
  highestPriority: 'urgent' | 'high' | 'normal';
}

/**
 * Computes the filename unfinished-task badge summary for a `.todo` board:
 * - Excludes completely empty placeholder tasks and archived splits.
 * - Excludes unfinished tasks in splits marked `priority: 'low'` or individual tasks tagged `!low` / `!低`.
 * - Hides the badge entirely when the file has `hidePendingBadge: true` or file-level `priority: 'low'`.
 */
export function computeTodoFilePendingBadge(
  board: TodoBoardDocument
): TodoFilePendingBadge {
  const panes = getBoardSplitPanes(board);
  let totalRemaining = 0;
  let badgeCount = 0;
  let excludedLowCount = 0;
  let highestPriority: 'urgent' | 'high' | 'normal' =
    board.priority === 'urgent'
      ? 'urgent'
      : board.priority === 'high'
        ? 'high'
        : 'normal';

  for (const pane of panes) {
    if (pane.archived) continue;
    const isLowSplit = pane.priority === 'low';
    for (const item of pane.items) {
      if (item.kind !== 'task' || isEmptyTodoTask(item)) continue;
      if (getItemTaskStatus(item) === 'done') continue;
      totalRemaining += 1;

      const tokens = parseInlineTokens(item.text);
      if (isLowSplit || tokens.priority === 'low') {
        excludedLowCount += 1;
        continue;
      }

      badgeCount += 1;
      if (tokens.priority === 'urgent' || pane.priority === 'urgent') {
        highestPriority = 'urgent';
      } else if (
        highestPriority !== 'urgent' &&
        (tokens.priority === 'high' || pane.priority === 'high')
      ) {
        highestPriority = 'high';
      }
    }
  }

  if (board.hidePendingBadge) {
    return {
      badgeCount: 0,
      totalRemaining,
      excludedLowCount,
      showBadge: false,
      hiddenReason: 'disabled',
      highestPriority: 'normal',
    };
  }

  if (board.priority === 'low') {
    return {
      badgeCount: 0,
      totalRemaining,
      excludedLowCount: totalRemaining,
      showBadge: false,
      hiddenReason: 'file-low',
      highestPriority: 'normal',
    };
  }

  if (badgeCount <= 0) {
    return {
      badgeCount: 0,
      totalRemaining,
      excludedLowCount,
      showBadge: false,
      hiddenReason: 'zero',
      highestPriority: 'normal',
    };
  }

  return {
    badgeCount,
    totalRemaining,
    excludedLowCount,
    showBadge: true,
    highestPriority,
  };
}

/**
 * Safely parses raw `.todo` JSON text and computes its filename pending-task badge.
 * Returns `null` if the content cannot be parsed as valid `.todo` JSON.
 */
export function parseTodoFilePendingBadge(
  rawText: string
): TodoFilePendingBadge | null {
  const trimmed = (rawText || '').trim();
  if (!trimmed) {
    return {
      badgeCount: 0,
      totalRemaining: 0,
      excludedLowCount: 0,
      showBadge: false,
      hiddenReason: 'zero',
      highestPriority: 'normal',
    };
  }
  const parsed = parseTodoJson(trimmed);
  if (parsed.parseError) return null;
  return computeTodoFilePendingBadge(parsed.board);
}

export function formatTodoSplitPriorityLabel(
  priority: TodoSplitPriority,
  isEn = false
): string {
  switch (priority) {
    case 'urgent':
      return isEn ? 'Urgent' : '紧急';
    case 'high':
      return isEn ? 'High' : '高优';
    case 'medium':
      return isEn ? 'Medium' : '中';
    case 'low':
      return isEn ? 'Low' : '低';
  }
}

/**
 * Exports a selected subset (or full list) of `.todo` outline items into clean indented GFM Markdown.
 * Directly carries Split priority (`> 优先级：...`) and Split description when present.
 */
export function todoItemsToMarkdown(
  title: string,
  items: readonly TodoOutlineItem[],
  options?: {
    filterSummary?: string;
    description?: string;
    priority?: TodoSplitPriority;
    isEn?: boolean;
  }
): string {
  const isEn = Boolean(options?.isEn);
  const lines: string[] = [`# ${title || (isEn ? 'Todo List' : '待办清单')}`, ''];
  const quoteMeta: string[] = [];
  if (options?.priority) {
    quoteMeta.push(
      isEn
        ? `> Priority: ${formatTodoSplitPriorityLabel(options.priority, true)}`
        : `> 优先级：${formatTodoSplitPriorityLabel(options.priority, false)}`
    );
  }
  if (options?.filterSummary && options.filterSummary.trim()) {
    quoteMeta.push(
      isEn
        ? `> Filter: ${options.filterSummary.trim()}`
        : `> 筛选条件：${options.filterSummary.trim()}`
    );
  }
  if (quoteMeta.length > 0) {
    lines.push(...quoteMeta, '');
  }
  if (options?.description && options.description.trim()) {
    lines.push(options.description.trim(), '');
  }
  appendFormattedOutlineItems(lines, items, '##');
  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`;
}

/**
 * Exports multiple Split panes (each pre-filtered or unfiltered) into clean GFM Markdown,
 * preserving each Split's priority and description.
 */
export function todoSplitsToMarkdown(
  boardTitle: string,
  paneEntries: ReadonlyArray<{
    title: string;
    items: readonly TodoOutlineItem[];
    description?: string;
    priority?: TodoSplitPriority;
  }>,
  options?: {
    filterSummary?: string;
    priority?: TodoSplitPriority;
    isEn?: boolean;
  }
): string {
  const isEn = Boolean(options?.isEn);
  if (paneEntries.length === 1) {
    return todoItemsToMarkdown(
      boardTitle || paneEntries[0].title || (isEn ? 'Todo List' : '待办清单'),
      paneEntries[0].items,
      {
        filterSummary: options?.filterSummary,
        description: paneEntries[0].description,
        priority: paneEntries[0].priority ?? options?.priority,
        isEn,
      }
    );
  }
  const lines: string[] = [`# ${boardTitle || (isEn ? 'Todo List' : '待办清单')}`, ''];
  const topQuotes: string[] = [];
  if (options?.priority) {
    topQuotes.push(
      isEn
        ? `> Priority: ${formatTodoSplitPriorityLabel(options.priority, true)}`
        : `> 优先级：${formatTodoSplitPriorityLabel(options.priority, false)}`
    );
  }
  if (options?.filterSummary && options.filterSummary.trim()) {
    topQuotes.push(
      isEn
        ? `> Filter: ${options.filterSummary.trim()}`
        : `> 筛选条件：${options.filterSummary.trim()}`
    );
  }
  if (topQuotes.length > 0) {
    lines.push(...topQuotes, '');
  }
  for (const entry of paneEntries) {
    const hasTasks = !isOutlineEffectivelyEmpty(entry.items);
    const hasDesc = Boolean(entry.description && entry.description.trim());
    if (!hasTasks && !hasDesc) continue;
    lines.push('', `## ${entry.title.trim() || (isEn ? 'Split' : '分栏')}`, '');
    if (entry.priority) {
      lines.push(
        isEn
          ? `> Priority: ${formatTodoSplitPriorityLabel(entry.priority, true)}`
          : `> 优先级：${formatTodoSplitPriorityLabel(entry.priority, false)}`,
        ''
      );
    }
    if (hasDesc && entry.description) {
      lines.push(entry.description.trim(), '');
    }
    if (hasTasks) {
      appendFormattedOutlineItems(lines, entry.items, '###');
    }
  }
  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`;
}

/**
 * Exports a v2 `TodoBoardDocument` (including all splits if multi-split) into clean indented GFM task-list Markdown.
 */
export function todoBoardToMarkdown(
  board: TodoBoardDocument,
  options?: { isEn?: boolean }
): string {
  const isEn = Boolean(options?.isEn);
  if (!board.splits || board.splits.length === 0) {
    return todoItemsToMarkdown(board.title || (isEn ? 'Todo List' : '待办清单'), board.items, {
      description: board.mainSplitDescription,
      priority: board.mainSplitPriority ?? board.priority,
      isEn,
    });
  }
  return todoSplitsToMarkdown(
    board.title || (isEn ? 'Todo List' : '待办清单'),
    getBoardSplitPanes(board, isEn ? 'Split 1' : '分栏 1'),
    { priority: board.priority, isEn }
  );
}

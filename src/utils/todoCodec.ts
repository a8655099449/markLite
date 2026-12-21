/**
 * Pure JSON codec & data model for MarkLite's native `.todo` card format (v1).
 *
 * A `.todo` file is a clean, human-readable UTF-8 JSON file so users can both:
 *  - Directly create, organize, describe, and attach images to visual Todo Cards
 *  - Switch to Source / Split mode to inspect or hand-edit the underlying JSON
 */

export type TodoCardStatus = 'todo' | 'doing' | 'done';
export type TodoCardPriority = 'high' | 'medium' | 'low';

export interface TodoCardImage {
  id: string;
  src: string;
  alt?: string;
  name?: string;
}

export interface TodoChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface TodoCard {
  id: string;
  title: string;
  description: string;
  status: TodoCardStatus;
  priority: TodoCardPriority;
  tags: string[];
  dueDate?: string;
  images: TodoCardImage[];
  checklist: TodoChecklistItem[];
  createdAt: number;
  updatedAt: number;
}

export interface TodoBoardDocument {
  format: 'marklite-todo';
  version: 1;
  title: string;
  description: string;
  cards: TodoCard[];
  updatedAt: number;
}

export interface ParsedTodoResult {
  board: TodoBoardDocument;
  parseError: string | null;
}

export interface TodoBoardStats {
  total: number;
  todo: number;
  doing: number;
  done: number;
  completionPercent: number;
}

export const TODO_STATUS_META: ReadonlyArray<{
  id: TodoCardStatus;
  label: string;
}> = [
  { id: 'todo', label: '待办' },
  { id: 'doing', label: '进行中' },
  { id: 'done', label: '已完成' },
];

export const TODO_PRIORITY_META: Record<
  TodoCardPriority,
  { label: string; shortLabel: string }
> = {
  high: { label: '高优先级', shortLabel: '高' },
  medium: { label: '中优先级', shortLabel: '中' },
  low: { label: '低优先级', shortLabel: '低' },
};

export function createTodoId(prefix = 'card'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function createTodoCard(
  partial?: Partial<Omit<TodoCard, 'id' | 'createdAt' | 'updatedAt'>> & {
    id?: string;
  }
): TodoCard {
  const now = Date.now();
  return {
    id: partial?.id || createTodoId('card'),
    title: (partial?.title ?? '').trim() || '新待办事项',
    description: partial?.description ?? '',
    status: normalizeStatus(partial?.status),
    priority: normalizePriority(partial?.priority),
    tags: Array.isArray(partial?.tags)
      ? partial.tags.map((t) => String(t).trim()).filter(Boolean)
      : [],
    dueDate:
      typeof partial?.dueDate === 'string' && partial.dueDate.trim()
        ? partial.dueDate.trim()
        : undefined,
    images: Array.isArray(partial?.images) ? partial.images : [],
    checklist: Array.isArray(partial?.checklist) ? partial.checklist : [],
    createdAt: now,
    updatedAt: now,
  };
}

export function createInitialTodoBoard(title = '待办看板'): TodoBoardDocument {
  const now = Date.now();
  return {
    format: 'marklite-todo',
    version: 1,
    title: title || '待办看板',
    description: '基于 JSON 的轻量可视化待办卡片文档，支持描述、子任务清单与图片附件。',
    updatedAt: now,
    cards: [
      {
        id: createTodoId('card'),
        title: '整理本周核心任务目标',
        description:
          '点击卡片即可直接编辑详细描述、添加子任务，或直接粘贴/上传参考截图。',
        status: 'todo',
        priority: 'high',
        tags: ['计划'],
        images: [],
        checklist: [
          { id: createTodoId('chk'), text: '拆分关键里程碑', done: true },
          { id: createTodoId('chk'), text: '补充界面参考图片', done: false },
        ],
        createdAt: now,
        updatedAt: now,
      },
      {
        id: createTodoId('card'),
        title: '体验 JSON 源码与卡片双视图',
        description:
          '点击顶部「源码模式」或按 Ctrl+2 可直接查看与编辑 .todo 的底层 JSON 结构。',
        status: 'doing',
        priority: 'medium',
        tags: ['指南'],
        images: [],
        checklist: [],
        createdAt: now,
        updatedAt: now,
      },
    ],
  };
}

function normalizeStatus(raw: unknown): TodoCardStatus {
  if (raw === 'doing' || raw === 'in_progress' || raw === 'in-progress') return 'doing';
  if (raw === 'done' || raw === 'completed' || raw === true) return 'done';
  return 'todo';
}

function normalizePriority(raw: unknown): TodoCardPriority {
  if (raw === 'high' || raw === 'urgent' || raw === 'p0' || raw === 'p1') return 'high';
  if (raw === 'low' || raw === 'p3') return 'low';
  return 'medium';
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

function normalizeChecklistItem(raw: unknown, idx: number): TodoChecklistItem | null {
  if (typeof raw === 'string' && raw.trim()) {
    return { id: `chk-${idx + 1}`, text: raw.trim(), done: false };
  }
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const text = typeof obj.text === 'string' ? obj.text.trim() : '';
  if (!text) return null;
  return {
    id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `chk-${idx + 1}`,
    text,
    done: Boolean(obj.done ?? obj.checked),
  };
}

function normalizeCard(raw: unknown, idx: number): TodoCard | null {
  if (typeof raw === 'string' && raw.trim()) {
    return createTodoCard({ id: `card-${idx + 1}`, title: raw.trim() });
  }
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const now = Date.now();
  const title =
    typeof obj.title === 'string' && obj.title.trim()
      ? obj.title.trim()
      : typeof obj.name === 'string' && obj.name.trim()
        ? obj.name.trim()
        : `未命名待办 ${idx + 1}`;

  const images = Array.isArray(obj.images)
    ? obj.images
        .map((item, i) => normalizeImage(item, i))
        .filter((x): x is TodoCardImage => x !== null)
    : [];

  const checklist = Array.isArray(obj.checklist)
    ? obj.checklist
        .map((item, i) => normalizeChecklistItem(item, i))
        .filter((x): x is TodoChecklistItem => x !== null)
    : [];

  const tags = Array.isArray(obj.tags)
    ? obj.tags.map((t) => String(t).trim()).filter(Boolean)
    : [];

  return {
    id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `card-${idx + 1}`,
    title,
    description: typeof obj.description === 'string' ? obj.description : '',
    status: normalizeStatus(obj.status ?? obj.done),
    priority: normalizePriority(obj.priority),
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

/**
 * Tolerantly parses `.todo` JSON text into a normalized TodoBoardDocument.
 * Also supports hand-written minimal JSON arrays (`[{ "title": "..." }]`) or empty files.
 */
export function parseTodoJson(rawText: string, fallbackTitle = '待办看板'): ParsedTodoResult {
  const trimmed = (rawText || '').trim();
  if (!trimmed) {
    return {
      board: {
        format: 'marklite-todo',
        version: 1,
        title: fallbackTitle,
        description: '',
        cards: [],
        updatedAt: Date.now(),
      },
      parseError: null,
    };
  }

  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      const cards = parsed
        .map((item, idx) => normalizeCard(item, idx))
        .filter((x): x is TodoCard => x !== null);
      return {
        board: {
          format: 'marklite-todo',
          version: 1,
          title: fallbackTitle,
          description: '',
          cards,
          updatedAt: Date.now(),
        },
        parseError: null,
      };
    }

    if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      const rawCards = Array.isArray(obj.cards)
        ? obj.cards
        : Array.isArray(obj.items)
          ? obj.items
          : Array.isArray(obj.todos)
            ? obj.todos
            : [];
      const cards = rawCards
        .map((item, idx) => normalizeCard(item, idx))
        .filter((x): x is TodoCard => x !== null);
      return {
        board: {
          format: 'marklite-todo',
          version: 1,
          title:
            typeof obj.title === 'string' && obj.title.trim()
              ? obj.title.trim()
              : fallbackTitle,
          description: typeof obj.description === 'string' ? obj.description : '',
          cards,
          updatedAt:
            typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt)
              ? obj.updatedAt
              : Date.now(),
        },
        parseError: null,
      };
    }

    return {
      board: {
        format: 'marklite-todo',
        version: 1,
        title: fallbackTitle,
        description: '',
        cards: [],
        updatedAt: Date.now(),
      },
      parseError: 'JSON 根节点必须是对象或任务数组',
    };
  } catch (err) {
    return {
      board: {
        format: 'marklite-todo',
        version: 1,
        title: fallbackTitle,
        description: '',
        cards: [],
        updatedAt: Date.now(),
      },
      parseError: err instanceof Error ? err.message : 'JSON 格式解析失败',
    };
  }
}

export function serializeTodoBoard(board: TodoBoardDocument): string {
  const clean: TodoBoardDocument = {
    format: 'marklite-todo',
    version: 1,
    title: board.title || '待办看板',
    description: board.description || '',
    updatedAt: board.updatedAt || Date.now(),
    cards: board.cards,
  };
  return `${JSON.stringify(clean, null, 2)}\n`;
}

export function computeTodoStats(cards: readonly TodoCard[]): TodoBoardStats {
  let todo = 0;
  let doing = 0;
  let done = 0;
  for (const c of cards) {
    if (c.status === 'done') done += 1;
    else if (c.status === 'doing') doing += 1;
    else todo += 1;
  }
  const total = cards.length;
  return {
    total,
    todo,
    doing,
    done,
    completionPercent: total > 0 ? Math.round((done / total) * 100) : 0,
  };
}

export function filterTodoCards(
  cards: readonly TodoCard[],
  options: {
    status?: TodoCardStatus | 'all';
    priority?: TodoCardPriority | 'all';
    query?: string;
  }
): TodoCard[] {
  const q = (options.query || '').trim().toLowerCase();
  return cards.filter((card) => {
    if (options.status && options.status !== 'all' && card.status !== options.status) {
      return false;
    }
    if (options.priority && options.priority !== 'all' && card.priority !== options.priority) {
      return false;
    }
    if (!q) return true;
    if (card.title.toLowerCase().includes(q)) return true;
    if (card.description.toLowerCase().includes(q)) return true;
    if (card.tags.some((t) => t.toLowerCase().includes(q))) return true;
    if (card.checklist.some((item) => item.text.toLowerCase().includes(q))) return true;
    return false;
  });
}

export function todoBoardToMarkdown(board: TodoBoardDocument): string {
  const lines: string[] = [`# ${board.title || '待办看板'}`];
  if (board.description.trim()) {
    lines.push('', board.description.trim());
  }

  for (const col of TODO_STATUS_META) {
    const colCards = board.cards.filter((c) => c.status === col.id);
    if (colCards.length === 0) continue;
    lines.push('', `## ${col.label} (${colCards.length})`);
    for (const card of colCards) {
      const check = card.status === 'done' ? 'x' : ' ';
      const meta: string[] = [TODO_PRIORITY_META[card.priority].label];
      if (card.dueDate) meta.push(`截止 ${card.dueDate}`);
      if (card.tags.length > 0) meta.push(card.tags.map((t) => `#${t}`).join(' '));
      lines.push(`- [${check}] **${card.title}**（${meta.join(' · ')}）`);
      if (card.description.trim()) {
        for (const descLine of card.description.trim().split('\n')) {
          lines.push(`  ${descLine}`);
        }
      }
      for (const item of card.checklist) {
        lines.push(`  - [${item.done ? 'x' : ' '}] ${item.text}`);
      }
      for (const img of card.images) {
        lines.push(`  ![${img.alt || img.name || '附件图片'}](${img.src})`);
      }
    }
  }

  return `${lines.join('\n')}\n`;
}

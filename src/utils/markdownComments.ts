/**
 * Single-file embedded Markdown comments / review annotations (Approach 1):
 *  - Inline anchors use standard HTML comments: `<!--ml-c:c1-->selected text<!--/ml-c:c1-->`
 *  - Thread metadata lives in a hidden HTML comment block at document bottom:
 *    `<!--marklite-comments\n{ "version": 1, "threads": [...] }\n-->`
 *
 * 100% compatible with GitHub, Typora, Obsidian, and VS Code (external renderers hide
 * HTML comments automatically so body prose stays completely clean).
 */

export interface MarkdownCommentEntry {
  id: string;
  author: string;
  content: string;
  createdAt: string;
}

export interface MarkdownCommentThread {
  id: string;
  quote: string;
  status: 'open' | 'resolved';
  createdAt: string;
  entries: MarkdownCommentEntry[];
}

export interface MarkdownCommentsPayload {
  version: 1;
  threads: MarkdownCommentThread[];
}

export const COMMENT_STORE_OPEN = '<!--marklite-comments';
const COMMENT_STORE_RE = /\n*<!--marklite-comments\s*\n([\s\S]*?)\n-->\s*$/;
const INLINE_ANCHOR_RE = /<!--ml-c:([A-Za-z0-9_-]+)-->([\s\S]*?)<!--\/ml-c:\1-->/g;

function normalizeThread(raw: unknown): MarkdownCommentThread | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  if (!id || !/^[A-Za-z0-9_-]+$/.test(id)) return null;
  const quote = typeof obj.quote === 'string' ? obj.quote : '';
  const status = obj.status === 'resolved' ? 'resolved' : 'open';
  const createdAt =
    typeof obj.createdAt === 'string' && obj.createdAt
      ? obj.createdAt
      : new Date().toISOString();

  const entries: MarkdownCommentEntry[] = [];
  if (Array.isArray(obj.entries)) {
    for (const item of obj.entries) {
      if (!item || typeof item !== 'object') continue;
      const e = item as Record<string, unknown>;
      const content = typeof e.content === 'string' ? e.content.trim() : '';
      if (!content) continue;
      entries.push({
        id:
          typeof e.id === 'string' && e.id.trim()
            ? e.id.trim()
            : `m${entries.length + 1}`,
        author:
          typeof e.author === 'string' && e.author.trim()
            ? e.author.trim()
            : '我',
        content,
        createdAt:
          typeof e.createdAt === 'string' && e.createdAt
            ? e.createdAt
            : createdAt,
      });
    }
  }
  if (entries.length === 0) return null;

  return { id, quote, status, createdAt, entries };
}

/**
 * Extracts all embedded comment threads from the trailing `<!--marklite-comments ... -->` block.
 * Also syncs each thread's displayed `quote` if its inline anchor still exists in the body.
 */
export function extractMarkdownComments(markdown: string): {
  bodyMarkdown: string;
  threads: MarkdownCommentThread[];
  hasStoreBlock: boolean;
} {
  const normalized = markdown.replace(/\r\n/g, '\n');
  const match = normalized.match(COMMENT_STORE_RE);
  if (!match) {
    return { bodyMarkdown: normalized, threads: [], hasStoreBlock: false };
  }

  const bodyMarkdown = normalized.slice(0, match.index).replace(/\n+$/, '');
  const jsonText = (match[1] || '').trim();
  const threads: MarkdownCommentThread[] = [];

  try {
    const parsed = JSON.parse(jsonText) as Partial<MarkdownCommentsPayload>;
    if (Array.isArray(parsed?.threads)) {
      for (const item of parsed.threads) {
        const t = normalizeThread(item);
        if (t) threads.push(t);
      }
    }
  } catch {
    // Gracefully ignore malformed comment JSON without losing document body
  }

  // Sync live quoted text from inline body anchors when present
  const anchorQuotes = new Map<string, string>();
  INLINE_ANCHOR_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = INLINE_ANCHOR_RE.exec(bodyMarkdown)) !== null) {
    const plain = m[2]
      .replace(/<!--\/?ml-c:[A-Za-z0-9_-]+-->/g, '')
      .replace(/[*_`~]/g, '')
      .trim();
    if (plain && !anchorQuotes.has(m[1])) {
      anchorQuotes.set(m[1], plain);
    }
  }

  for (const t of threads) {
    const liveQuote = anchorQuotes.get(t.id);
    if (liveQuote) {
      t.quote = liveQuote;
    }
  }

  return { bodyMarkdown, threads, hasStoreBlock: true };
}

/**
 * Writes (or removes if empty) the trailing `<!--marklite-comments ... -->` block cleanly.
 */
export function upsertCommentStoreBlock(
  markdown: string,
  threads: MarkdownCommentThread[]
): string {
  const normalized = markdown.replace(/\r\n/g, '\n');
  const stripped = normalized.replace(COMMENT_STORE_RE, '').replace(/\n+$/, '');

  if (threads.length === 0) {
    return stripped;
  }

  const payload: MarkdownCommentsPayload = {
    version: 1,
    threads,
  };
  const serialized = JSON.stringify(payload, null, 2).replace(/-->/g, '--\\>');
  const prefix = stripped ? `${stripped}\n\n` : '';
  return `${prefix}${COMMENT_STORE_OPEN}\n${serialized}\n-->`;
}

export function generateNextCommentId(
  existingThreads: MarkdownCommentThread[]
): string {
  let maxNum = 0;
  for (const t of existingThreads) {
    const m = t.id.match(/^c(\d+)$/);
    if (m) {
      maxNum = Math.max(maxNum, Number.parseInt(m[1], 10));
    }
  }
  return `c${maxNum + 1}`;
}

export function unwrapInlineCommentAnchor(
  markdown: string,
  commentId: string
): string {
  const escapedId = commentId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const openRe = new RegExp(`<!--ml-c:${escapedId}-->`, 'g');
  const closeRe = new RegExp(`<!--\\/ml-c:${escapedId}-->`, 'g');
  return markdown.replace(openRe, '').replace(closeRe, '');
}

/**
 * Wraps the first matching prose occurrence of `quote` (outside fenced code blocks and
 * comment store blocks) with `<!--ml-c:id-->...<!--/ml-c:id-->` when creating a comment
 * from read-only / split preview selection.
 */
export function wrapQuoteWithCommentAnchor(
  markdown: string,
  quote: string,
  commentId: string
): { markdown: string; wrapped: boolean } {
  const target = quote.trim();
  if (!target) return { markdown, wrapped: false };

  const { bodyMarkdown } = extractMarkdownComments(markdown);
  const lines = bodyMarkdown.split('\n');
  let inFence = false;
  let wrapped = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*(?:```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const idx = line.indexOf(target);
    if (idx !== -1) {
      lines[i] =
        line.slice(0, idx) +
        `<!--ml-c:${commentId}-->${target}<!--/ml-c:${commentId}-->` +
        line.slice(idx + target.length);
      wrapped = true;
      break;
    }
  }

  if (!wrapped) {
    return { markdown, wrapped: false };
  }

  const normalized = markdown.replace(/\r\n/g, '\n');
  const storeMatch = normalized.match(COMMENT_STORE_RE);
  const nextBody = lines.join('\n');
  return {
    markdown: storeMatch ? `${nextBody}${storeMatch[0]}` : nextBody,
    wrapped: true,
  };
}

export function appendCommentThread(
  markdown: string,
  params: {
    id?: string;
    quote: string;
    content: string;
    author?: string;
    wrapInBody?: boolean;
    nowIso?: string;
  }
): { markdown: string; thread: MarkdownCommentThread } {
  const { threads } = extractMarkdownComments(markdown);
  const id = params.id?.trim() || generateNextCommentId(threads);
  const createdAt = params.nowIso || new Date().toISOString();
  const thread: MarkdownCommentThread = {
    id,
    quote: params.quote.trim().slice(0, 240),
    status: 'open',
    createdAt,
    entries: [
      {
        id: 'm1',
        author: params.author?.trim() || '我',
        content: params.content.trim(),
        createdAt,
      },
    ],
  };

  let nextMd = markdown;
  if (params.wrapInBody && !nextMd.includes(`<!--ml-c:${id}-->`)) {
    nextMd = wrapQuoteWithCommentAnchor(nextMd, params.quote, id).markdown;
  }

  const nextThreads = [...threads.filter((t) => t.id !== id), thread];
  return {
    markdown: upsertCommentStoreBlock(nextMd, nextThreads),
    thread,
  };
}

export function replyToCommentThread(
  markdown: string,
  threadId: string,
  content: string,
  author = '我',
  nowIso?: string
): string {
  const trimmed = content.trim();
  if (!trimmed) return markdown;
  const { threads } = extractMarkdownComments(markdown);
  const createdAt = nowIso || new Date().toISOString();
  let updated = false;

  const nextThreads = threads.map((t) => {
    if (t.id !== threadId) return t;
    updated = true;
    return {
      ...t,
      status: 'open' as const,
      entries: [
        ...t.entries,
        {
          id: `m${t.entries.length + 1}`,
          author: author.trim() || '我',
          content: trimmed,
          createdAt,
        },
      ],
    };
  });

  return updated ? upsertCommentStoreBlock(markdown, nextThreads) : markdown;
}

export function setCommentThreadStatus(
  markdown: string,
  threadId: string,
  status: 'open' | 'resolved'
): string {
  const { threads } = extractMarkdownComments(markdown);
  let updated = false;
  const nextThreads = threads.map((t) => {
    if (t.id !== threadId) return t;
    updated = true;
    return { ...t, status };
  });
  return updated ? upsertCommentStoreBlock(markdown, nextThreads) : markdown;
}

export function deleteCommentThread(
  markdown: string,
  threadId: string
): string {
  const { threads } = extractMarkdownComments(markdown);
  const nextThreads = threads.filter((t) => t.id !== threadId);
  const unwrapped = unwrapInlineCommentAnchor(markdown, threadId);
  return upsertCommentStoreBlock(unwrapped, nextThreads);
}

/**
 * Formats open (or all) review comments into a crisp Markdown revision checklist
 * ready to paste to an AI assistant or teammate.
 */
export function formatCommentsReviewChecklist(
  threads: MarkdownCommentThread[],
  docTitle?: string,
  onlyOpen = true
): string {
  const list = onlyOpen
    ? threads.filter((t) => t.status === 'open')
    : threads;
  if (list.length === 0) return '';

  const header = docTitle
    ? `## 文档审阅批注清单（${docTitle}）`
    : '## 文档审阅批注清单';

  const items = list.map((t, idx) => {
    const statusTag = t.status === 'resolved' ? ' [已解决]' : '';
    const quoteLine = t.quote ? `> 原文：「${t.quote}」` : '';
    const commentLines = t.entries
      .map((e, eIdx) =>
        eIdx === 0
          ? `- 批注（${e.author}）：${e.content}`
          : `  - 回复（${e.author}）：${e.content}`
      )
      .join('\n');
    return [`${idx + 1}. **#${t.id}${statusTag}**`, quoteLine, commentLines]
      .filter(Boolean)
      .join('\n');
  });

  return `${header}\n\n${items.join('\n\n')}\n`;
}

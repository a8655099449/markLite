/**
 * Pure JSON codec, calendar grid projection, filtering, statistics, and Markdown export
 * for MarkLite's `.diary` personal journal file format (`format: 'marklite-diary'`, `version: 1`).
 */

export type DiaryMoodId =
  | 'calm'
  | 'joy'
  | 'focused'
  | 'grateful'
  | 'tired'
  | 'reflective';

export type DiaryWeatherId =
  | 'sunny'
  | 'cloudy'
  | 'rainy'
  | 'snowy'
  | 'windy'
  | 'night';

export interface DiaryImage {
  id: string;
  src: string;
  alt?: string;
  name?: string;
}

export interface DiaryEntry {
  id: string;
  date: string; // 'YYYY-MM-DD'
  time: string; // 'HH:mm'
  title: string;
  content: string;
  mood?: DiaryMoodId;
  weather?: DiaryWeatherId;
  location?: string;
  tags: string[];
  images: DiaryImage[];
  pinned?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface DiaryDocument {
  format: 'marklite-diary';
  version: 1;
  title: string;
  entries: DiaryEntry[];
  updatedAt: number;
}

export interface ParsedDiaryResult {
  diary: DiaryDocument;
  parseError: string | null;
}

export interface DiaryCalendarCell {
  dateStr: string;
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  inCurrentMonth: boolean;
  isToday: boolean;
  entryCount: number;
}

export interface DiaryStats {
  totalEntries: number;
  totalWords: number;
  activeDays: number;
  currentStreak: number;
  entriesByDate: Record<string, number>;
  tags: string[];
}

export interface DiaryFilterCriteria {
  query?: string;
  tag?: string | null;
  mood?: DiaryMoodId | null;
  monthPrefix?: string | null; // 'YYYY-MM'
  dateExact?: string | null; // 'YYYY-MM-DD'
}

export interface DiaryOptionMeta<T extends string> {
  id: T;
  zh: string;
  en: string;
}

export const DIARY_MOODS: ReadonlyArray<DiaryOptionMeta<DiaryMoodId>> = [
  { id: 'calm', zh: '平静', en: 'Calm' },
  { id: 'joy', zh: '愉悦', en: 'Joyful' },
  { id: 'focused', zh: '专注', en: 'Focused' },
  { id: 'grateful', zh: '充实', en: 'Fulfilled' },
  { id: 'reflective', zh: '沉思', en: 'Reflective' },
  { id: 'tired', zh: '疲惫', en: 'Tired' },
];

export const DIARY_WEATHERS: ReadonlyArray<DiaryOptionMeta<DiaryWeatherId>> = [
  { id: 'sunny', zh: '晴', en: 'Sunny' },
  { id: 'cloudy', zh: '多云', en: 'Cloudy' },
  { id: 'rainy', zh: '雨', en: 'Rainy' },
  { id: 'windy', zh: '微风', en: 'Windy' },
  { id: 'snowy', zh: '雪', en: 'Snowy' },
  { id: 'night', zh: '夜', en: 'Night' },
];

const VALID_MOOD_SET = new Set<string>(DIARY_MOODS.map((m) => m.id));
const VALID_WEATHER_SET = new Set<string>(DIARY_WEATHERS.map((w) => w.id));
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HM_TIME_RE = /^\d{2}:\d{2}$/;

export function getDiaryMoodLabel(
  mood: DiaryMoodId | undefined,
  isEn = false
): string | null {
  if (!mood) return null;
  const found = DIARY_MOODS.find((m) => m.id === mood);
  return found ? (isEn ? found.en : found.zh) : null;
}

export function getDiaryWeatherLabel(
  weather: DiaryWeatherId | undefined,
  isEn = false
): string | null {
  if (!weather) return null;
  const found = DIARY_WEATHERS.find((w) => w.id === weather);
  return found ? (isEn ? found.en : found.zh) : null;
}

export function createDiaryId(prefix = 'diary'): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

export function formatLocalDateISO(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatLocalTimeHM(date: Date = new Date()): string {
  const h = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${h}:${min}`;
}

export function parseISODateParts(
  dateStr: string
): { year: number; month: number; day: number } | null {
  if (!ISO_DATE_RE.test(dateStr)) return null;
  const [yStr, mStr, dStr] = dateStr.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  if (
    !Number.isFinite(year) ||
    !Number.isFinite(month) ||
    !Number.isFinite(day) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return null;
  }
  return { year, month, day };
}

const WEEKDAYS_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;
const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export function getWeekdayLabel(dateStr: string, isEn = false): string {
  const parts = parseISODateParts(dateStr);
  if (!parts) return '';
  const dt = new Date(parts.year, parts.month - 1, parts.day);
  const idx = dt.getDay();
  return isEn ? WEEKDAYS_EN[idx] : WEEKDAYS_ZH[idx];
}

/**
 * Counts mixed CJK characters + Latin/alphanumeric words accurately.
 */
export function countDiaryTextUnits(text: string): number {
  if (!text) return 0;
  const cleaned = text.trim();
  if (!cleaned) return 0;
  const cjkMatches = cleaned.match(/[\u3400-\u9FFF\uF900-\uFAFF\u3040-\u30FF\uAC00-\uD7AF]/g);
  const cjkCount = cjkMatches ? cjkMatches.length : 0;
  const nonCjk = cleaned.replace(/[\u3400-\u9FFF\uF900-\uFAFF\u3040-\u30FF\uAC00-\uD7AF]/g, ' ');
  const wordMatches = nonCjk.match(/[A-Za-z0-9_]+(?:['’-][A-Za-z0-9_]+)*/g);
  const wordCount = wordMatches ? wordMatches.length : 0;
  return cjkCount + wordCount;
}

function normalizeTagList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const cleaned = item.replace(/^#+/, '').trim();
    if (!cleaned) continue;
    const lower = cleaned.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    out.push(cleaned);
  }
  return out;
}

function normalizeImageList(raw: unknown): DiaryImage[] {
  if (!Array.isArray(raw)) return [];
  const out: DiaryImage[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const src = typeof obj.src === 'string' ? obj.src.trim() : '';
    if (!src) continue;
    out.push({
      id:
        typeof obj.id === 'string' && obj.id.trim()
          ? obj.id.trim()
          : createDiaryId('dimg'),
      src,
      alt: typeof obj.alt === 'string' && obj.alt.trim() ? obj.alt.trim() : undefined,
      name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : undefined,
    });
  }
  return out;
}

export function createDiaryEntry(
  partial: Partial<DiaryEntry> = {},
  now: Date = new Date()
): DiaryEntry {
  const ts = now.getTime();
  const date =
    typeof partial.date === 'string' && ISO_DATE_RE.test(partial.date.trim())
      ? partial.date.trim()
      : formatLocalDateISO(now);
  const time =
    typeof partial.time === 'string' && HM_TIME_RE.test(partial.time.trim())
      ? partial.time.trim()
      : formatLocalTimeHM(now);
  const mood =
    typeof partial.mood === 'string' && VALID_MOOD_SET.has(partial.mood)
      ? (partial.mood as DiaryMoodId)
      : undefined;
  const weather =
    typeof partial.weather === 'string' && VALID_WEATHER_SET.has(partial.weather)
      ? (partial.weather as DiaryWeatherId)
      : undefined;
  const location =
    typeof partial.location === 'string' && partial.location.trim()
      ? partial.location.trim()
      : undefined;

  return {
    id:
      typeof partial.id === 'string' && partial.id.trim()
        ? partial.id.trim()
        : createDiaryId('entry'),
    date,
    time,
    title: typeof partial.title === 'string' ? partial.title : '',
    content: typeof partial.content === 'string' ? partial.content : '',
    ...(mood ? { mood } : {}),
    ...(weather ? { weather } : {}),
    ...(location ? { location } : {}),
    tags: normalizeTagList(partial.tags),
    images: normalizeImageList(partial.images),
    ...(partial.pinned ? { pinned: true } : {}),
    createdAt:
      typeof partial.createdAt === 'number' && Number.isFinite(partial.createdAt)
        ? partial.createdAt
        : ts,
    updatedAt:
      typeof partial.updatedAt === 'number' && Number.isFinite(partial.updatedAt)
        ? partial.updatedAt
        : ts,
  };
}

export function createInitialDiaryDocument(
  title = '日记本',
  now: Date = new Date()
): DiaryDocument {
  const cleanTitle = (title || '').replace(/\.diary$/i, '').trim() || '日记本';
  return {
    format: 'marklite-diary',
    version: 1,
    title: cleanTitle,
    entries: [createDiaryEntry({}, now)],
    updatedAt: now.getTime(),
  };
}

export function sortDiaryEntries(
  entries: readonly DiaryEntry[],
  options?: { pinnedFirst?: boolean }
): DiaryEntry[] {
  const pinnedFirst = options?.pinnedFirst ?? true;
  return [...entries].sort((a, b) => {
    if (pinnedFirst && Boolean(a.pinned) !== Boolean(b.pinned)) {
      return a.pinned ? -1 : 1;
    }
    if (a.date !== b.date) {
      return b.date.localeCompare(a.date);
    }
    if (a.time !== b.time) {
      return b.time.localeCompare(a.time);
    }
    return b.updatedAt - a.updatedAt;
  });
}

export function parseDiaryJson(
  rawContent: string,
  fallbackTitle = '日记本',
  now: Date = new Date()
): ParsedDiaryResult {
  const cleanTitle = (fallbackTitle || '').replace(/\.diary$/i, '').trim() || '日记本';
  const trimmed = (rawContent || '').trim();
  if (!trimmed) {
    return {
      diary: createInitialDiaryDocument(cleanTitle, now),
      parseError: null,
    };
  }

  if (!trimmed.startsWith('{')) {
    // Graceful plain-text / Markdown fallback so opening a raw text `.diary` file never fails
    const lines = trimmed.replace(/\r\n/g, '\n').split('\n');
    let firstTitle = '';
    let bodyStart = 0;
    if (lines[0] && /^#\s+/.test(lines[0])) {
      firstTitle = lines[0].replace(/^#\s+/, '').trim();
      bodyStart = 1;
    }
    const body = lines.slice(bodyStart).join('\n').trim();
    return {
      diary: {
        format: 'marklite-diary',
        version: 1,
        title: cleanTitle,
        entries: [
          createDiaryEntry(
            {
              title: firstTitle,
              content: body,
            },
            now
          ),
        ],
        updatedAt: now.getTime(),
      },
      parseError: null,
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {
        diary: createInitialDiaryDocument(cleanTitle, now),
        parseError: 'Invalid diary JSON root object',
      };
    }

    const docTitle =
      typeof parsed.title === 'string' && parsed.title.trim()
        ? parsed.title.trim()
        : cleanTitle;
    const rawEntries = Array.isArray(parsed.entries) ? parsed.entries : [];
    const seenIds = new Set<string>();
    const entries: DiaryEntry[] = [];

    for (const rawEntry of rawEntries) {
      if (!rawEntry || typeof rawEntry !== 'object') continue;
      const obj = rawEntry as Partial<DiaryEntry>;
      const normalized = createDiaryEntry(obj, now);
      if (seenIds.has(normalized.id)) {
        normalized.id = createDiaryId('entry');
      }
      seenIds.add(normalized.id);
      entries.push(normalized);
    }

    const updatedAt =
      typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt)
        ? parsed.updatedAt
        : now.getTime();

    return {
      diary: {
        format: 'marklite-diary',
        version: 1,
        title: docTitle,
        entries: sortDiaryEntries(entries, { pinnedFirst: false }),
        updatedAt,
      },
      parseError: null,
    };
  } catch (err) {
    return {
      diary: createInitialDiaryDocument(cleanTitle, now),
      parseError: err instanceof Error ? err.message : 'JSON parse error',
    };
  }
}

export function serializeDiaryDocument(doc: DiaryDocument): string {
  const payload: DiaryDocument = {
    format: 'marklite-diary',
    version: 1,
    title: (doc.title || '').trim() || '日记本',
    entries: sortDiaryEntries(doc.entries, { pinnedFirst: false }),
    updatedAt:
      typeof doc.updatedAt === 'number' && Number.isFinite(doc.updatedAt)
        ? doc.updatedAt
        : Date.now(),
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}

export function filterDiaryEntries(
  entries: readonly DiaryEntry[],
  criteria: DiaryFilterCriteria
): DiaryEntry[] {
  const queryLower = (criteria.query || '').trim().toLowerCase();
  const tagLower = criteria.tag ? criteria.tag.trim().toLowerCase() : null;
  const moodFilter = criteria.mood || null;
  const monthPrefix = criteria.monthPrefix ? criteria.monthPrefix.trim() : null;
  const dateExact = criteria.dateExact ? criteria.dateExact.trim() : null;

  const matched = entries.filter((entry) => {
    if (dateExact && entry.date !== dateExact) {
      return false;
    }
    if (monthPrefix && !entry.date.startsWith(monthPrefix)) {
      return false;
    }
    if (moodFilter && entry.mood !== moodFilter) {
      return false;
    }
    if (tagLower && !entry.tags.some((t) => t.toLowerCase() === tagLower)) {
      return false;
    }
    if (queryLower) {
      const haystack = [
        entry.date,
        entry.title,
        entry.content,
        entry.location || '',
        ...entry.tags,
      ]
        .join('\n')
        .toLowerCase();
      if (!haystack.includes(queryLower)) {
        return false;
      }
    }
    return true;
  });

  return sortDiaryEntries(matched, { pinnedFirst: true });
}

function shiftISODateByDays(dateStr: string, deltaDays: number): string | null {
  const parts = parseISODateParts(dateStr);
  if (!parts) return null;
  const dt = new Date(parts.year, parts.month - 1, parts.day + deltaDays);
  return formatLocalDateISO(dt);
}

export function computeDiaryStats(
  doc: DiaryDocument,
  todayDateStr: string = formatLocalDateISO()
): DiaryStats {
  const entriesByDate: Record<string, number> = {};
  const tagSeen = new Map<string, string>();
  let totalWords = 0;
  let totalEntries = 0;

  for (const entry of doc.entries) {
    const entryWords =
      countDiaryTextUnits(entry.title) + countDiaryTextUnits(entry.content);
    const hasMeaningfulContent =
      entryWords > 0 ||
      entry.images.length > 0 ||
      entry.tags.length > 0 ||
      Boolean(entry.mood) ||
      Boolean(entry.weather) ||
      Boolean(entry.location);

    // Count all entries in totalEntries if doc has >1 entry or entry has content
    if (doc.entries.length > 1 || hasMeaningfulContent) {
      totalEntries += 1;
    }
    totalWords += entryWords;

    if (hasMeaningfulContent || doc.entries.length > 1) {
      entriesByDate[entry.date] = (entriesByDate[entry.date] || 0) + 1;
    }

    for (const tag of entry.tags) {
      const lower = tag.toLowerCase();
      if (!tagSeen.has(lower)) {
        tagSeen.set(lower, tag);
      }
    }
  }

  const activeDays = Object.keys(entriesByDate).length;

  // Compute consecutive day streak anchored at today (or yesterday if today isn't written yet)
  let currentStreak = 0;
  let cursor: string | null = entriesByDate[todayDateStr]
    ? todayDateStr
    : shiftISODateByDays(todayDateStr, -1);

  while (cursor && entriesByDate[cursor]) {
    currentStreak += 1;
    cursor = shiftISODateByDays(cursor, -1);
  }

  return {
    totalEntries,
    totalWords,
    activeDays,
    currentStreak,
    entriesByDate,
    tags: Array.from(tagSeen.values()),
  };
}

/**
 * Builds a Monday-first 6x7 (42-cell) calendar grid for a given year and 1-based month.
 */
export function buildMonthCalendarGrid(
  year: number,
  month1Based: number,
  entriesByDate: Record<string, number> = {},
  todayDateStr: string = formatLocalDateISO()
): DiaryCalendarCell[] {
  const firstOfMonth = new Date(year, month1Based - 1, 1);
  // JS getDay(): 0 = Sun, 1 = Mon .. 6 = Sat -> convert to Monday-first offset (0..6)
  const mondayOffset = (firstOfMonth.getDay() + 6) % 7;
  const cells: DiaryCalendarCell[] = [];

  for (let i = 0; i < 42; i += 1) {
    const cellDate = new Date(year, month1Based - 1, 1 - mondayOffset + i);
    const cellYear = cellDate.getFullYear();
    const cellMonth = cellDate.getMonth() + 1;
    const cellDay = cellDate.getDate();
    const dateStr = formatLocalDateISO(cellDate);
    cells.push({
      dateStr,
      year: cellYear,
      month: cellMonth,
      day: cellDay,
      inCurrentMonth: cellYear === year && cellMonth === month1Based,
      isToday: dateStr === todayDateStr,
      entryCount: entriesByDate[dateStr] || 0,
    });
  }

  return cells;
}

/**
 * Selects the newest entry on `dateStr` if one exists, or creates a fresh entry for `dateStr`.
 */
export function findOrCreateEntryForDate(
  doc: DiaryDocument,
  dateStr: string,
  now: Date = new Date()
): { diary: DiaryDocument; entryId: string; created: boolean } {
  const existing = sortDiaryEntries(
    doc.entries.filter((e) => e.date === dateStr),
    { pinnedFirst: true }
  );
  if (existing.length > 0) {
    return {
      diary: doc,
      entryId: existing[0].id,
      created: false,
    };
  }

  const fresh = createDiaryEntry({ date: dateStr }, now);
  const nextDoc: DiaryDocument = {
    ...doc,
    entries: sortDiaryEntries([fresh, ...doc.entries], { pinnedFirst: false }),
    updatedAt: now.getTime(),
  };
  return {
    diary: nextDoc,
    entryId: fresh.id,
    created: true,
  };
}

/**
 * Extracts all unique relative/local image `src` strings referenced in a `.diary` JSON string.
 */
export function extractDiaryImageSources(rawContent: string): string[] {
  const { diary, parseError } = parseDiaryJson(rawContent);
  if (parseError) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of diary.entries) {
    for (const img of entry.images) {
      const s = (img.src || '').trim();
      if (!s || seen.has(s)) continue;
      seen.add(s);
      out.push(s);
    }
  }
  return out;
}

/**
 * Extracts human-readable searchable lines from `.diary` JSON for cross-document workspace search.
 */
export function extractDiaryPlainSearchText(
  rawContent: string,
  fallbackTitle = '日记本'
): string {
  const { diary, parseError } = parseDiaryJson(rawContent, fallbackTitle);
  if (parseError) return rawContent;
  const lines: string[] = [diary.title];
  for (const entry of sortDiaryEntries(diary.entries, { pinnedFirst: false })) {
    const metaParts = [
      entry.date,
      entry.time,
      getDiaryWeatherLabel(entry.weather, false) || '',
      getDiaryMoodLabel(entry.mood, false) || '',
      entry.location || '',
      ...entry.tags.map((t) => `#${t}`),
    ].filter(Boolean);
    lines.push(`${metaParts.join(' · ')}${entry.title ? ` — ${entry.title}` : ''}`);
    if (entry.content.trim()) {
      lines.push(entry.content.trim());
    }
  }
  return lines.join('\n');
}

export function diaryEntryToMarkdown(entry: DiaryEntry, isEn = false): string {
  const weekday = getWeekdayLabel(entry.date, isEn);
  const headingTitle = entry.title.trim()
    ? `${entry.date} ${weekday} · ${entry.title.trim()}`
    : `${entry.date} ${weekday}`;
  const lines: string[] = [`## ${headingTitle.trim()}`];

  const metaItems: string[] = [];
  if (entry.time) metaItems.push(entry.time);
  const weatherLabel = getDiaryWeatherLabel(entry.weather, isEn);
  if (weatherLabel) metaItems.push(weatherLabel);
  const moodLabel = getDiaryMoodLabel(entry.mood, isEn);
  if (moodLabel) metaItems.push(moodLabel);
  if (entry.location) metaItems.push(entry.location);
  if (entry.tags.length > 0) {
    metaItems.push(entry.tags.map((t) => `#${t}`).join(' '));
  }

  if (metaItems.length > 0) {
    lines.push('', `> ${metaItems.join(' · ')}`);
  }

  if (entry.content.trim()) {
    lines.push('', entry.content.trim());
  }

  if (entry.images.length > 0) {
    lines.push('');
    for (const img of entry.images) {
      lines.push(`![${img.alt || img.name || (isEn ? 'Photo' : '附图')}](${img.src})`);
    }
  }

  return `${lines.join('\n').trimEnd()}\n`;
}

export function diaryDocumentToMarkdown(
  doc: DiaryDocument,
  isEn = false
): string {
  const title = (doc.title || '').trim() || (isEn ? 'Journal' : '日记本');
  const sorted = sortDiaryEntries(doc.entries, { pinnedFirst: false });
  const sections: string[] = [`# ${title}`];

  for (const entry of sorted) {
    const hasContent =
      Boolean(entry.title.trim()) ||
      Boolean(entry.content.trim()) ||
      entry.images.length > 0 ||
      entry.tags.length > 0;
    if (!hasContent && sorted.length > 1) continue;
    sections.push('', diaryEntryToMarkdown(entry, isEn).trimEnd());
  }

  return `${sections.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`;
}

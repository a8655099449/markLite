/**
 * Pure JSON codec, local-timezone calendar/week/month/list aggregation,
 * yesterday-plan carry-over, and Markdown / DingTalk / CSV export for
 * MarkLite's `.daily` worklog report file format (`format: 'marklite-daily'`, `version: 1`).
 */

export type DailyItemStatus = 'done' | 'wip';

export type DailyViewMode = 'week' | 'month' | 'list';

export interface DailyWorkItem {
  id: string;
  project: string;
  text: string;
  hours?: number;
  status: DailyItemStatus;
  sourcePlanId?: string;
}

export interface DailyPlanItem {
  id: string;
  project: string;
  text: string;
}

export interface DailyDayRecord {
  date: string; // Local 'YYYY-MM-DD'
  done: DailyWorkItem[];
  plans: DailyPlanItem[];
  blockers?: string;
  summary?: string;
  updatedAt?: number;
}

export interface DailyProjectMeta {
  id: string;
  name: string;
  color?: string;
}

export interface DailyDocument {
  format: 'marklite-daily';
  version: 1;
  title: string;
  dailyTargetHours: number;
  projects: DailyProjectMeta[];
  days: Record<string, DailyDayRecord>;
  updatedAt: number;
}

export interface ParsedDailyResult {
  doc: DailyDocument;
  parseError: string | null;
}

export interface DailyProjectHoursSummary {
  project: string;
  hours: number;
  doneCount: number;
  wipCount: number;
  totalCount: number;
  percent: number;
}

export interface DailyRangeSummary {
  startDate: string;
  endDate: string;
  activeDays: number;
  totalHours: number;
  doneCount: number;
  wipCount: number;
  totalItems: number;
  byProject: DailyProjectHoursSummary[];
  days: DailyDayRecord[];
}

export interface DailyMonthGridCell {
  date: string; // 'YYYY-MM-DD'
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  inCurrentMonth: boolean;
  isToday: boolean;
  isWeekend: boolean;
  record: DailyDayRecord | null;
  hours: number;
  itemCount: number;
  projects: string[];
}

export interface DailyMonthBadge {
  month: number; // 1..12
  activeDays: number;
  totalHours: number;
}

const DATE_ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

const PROJECT_COLOR_PALETTE = [
  '#2563eb',
  '#059669',
  '#7c3aed',
  '#d97706',
  '#e11d48',
  '#0284c7',
  '#0d9488',
  '#ea580c',
] as const;

export function createDailyId(prefix = 'di'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function roundHours(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return Math.round(raw * 100) / 100;
}

export function normalizeOptionalHours(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return roundHours(Math.min(24, raw));
  }
  if (typeof raw === 'string' && raw.trim()) {
    const n = Number(raw.trim());
    if (Number.isFinite(n) && n > 0) {
      return roundHours(Math.min(24, n));
    }
  }
  return undefined;
}

export function formatHoursLabel(hours: number): string {
  const clean = roundHours(hours);
  if (clean <= 0) return '0h';
  return Number.isInteger(clean) ? `${clean}h` : `${clean}h`;
}

/**
 * Formats a Date into local `YYYY-MM-DD` (NEVER uses toISOString() which shifts dates near UTC midnight).
 */
export function formatLocalDateISO(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseLocalDateISO(dateStr: string): Date | null {
  if (!DATE_ISO_RE.test(dateStr)) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) {
    return null;
  }
  return dt;
}

export function shiftLocalDate(dateStr: string, deltaDays: number): string {
  const dt = parseLocalDateISO(dateStr) || new Date();
  const next = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + deltaDays);
  return formatLocalDateISO(next);
}

/**
 * Returns the 7 local `YYYY-MM-DD` dates (Monday .. Sunday) for the week containing `anchorDateStr`.
 */
export function getWeekDates(anchorDateStr: string): string[] {
  const dt = parseLocalDateISO(anchorDateStr) || new Date();
  const jsDay = dt.getDay(); // 0=Sun, 1=Mon, ...
  const mondayOffset = jsDay === 0 ? -6 : 1 - jsDay;
  const monday = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + mondayOffset);
  const out: string[] = [];
  for (let i = 0; i < 7; i++) {
    out.push(
      formatLocalDateISO(
        new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i)
      )
    );
  }
  return out;
}

const WEEKDAY_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;

export function getChineseWeekday(dateStr: string): string {
  const dt = parseLocalDateISO(dateStr);
  return dt ? WEEKDAY_ZH[dt.getDay()] : '';
}

export function isWeekendDate(dateStr: string): boolean {
  const dt = parseLocalDateISO(dateStr);
  if (!dt) return false;
  const d = dt.getDay();
  return d === 0 || d === 6;
}

export function getProjectAccentColor(projectName: string, projects?: DailyProjectMeta[]): string {
  const clean = (projectName || '').trim();
  if (!clean) return '#64748b';
  const hit = projects?.find((p) => p.name.toLowerCase() === clean.toLowerCase());
  if (hit?.color) return hit.color;
  let hash = 0;
  for (let i = 0; i < clean.length; i++) {
    hash = (hash * 31 + clean.charCodeAt(i)) >>> 0;
  }
  return PROJECT_COLOR_PALETTE[hash % PROJECT_COLOR_PALETTE.length];
}

export function isDayRecordEmpty(record: DailyDayRecord | null | undefined): boolean {
  if (!record) return true;
  return (
    record.done.length === 0 &&
    record.plans.length === 0 &&
    !(record.blockers && record.blockers.trim()) &&
    !(record.summary && record.summary.trim())
  );
}

export function computeDayHours(record: DailyDayRecord | null | undefined): number {
  if (!record) return 0;
  let totalTenths = 0;
  for (const item of record.done) {
    if (typeof item.hours === 'number' && Number.isFinite(item.hours) && item.hours > 0) {
      totalTenths += Math.round(item.hours * 100);
    }
  }
  return Math.round(totalTenths) / 100;
}

export function createEmptyDailyDocument(title?: string): DailyDocument {
  const now = new Date();
  const year = now.getFullYear();
  const cleanTitle = (title || '').trim() || `${year} 工作日报`;
  return {
    format: 'marklite-daily',
    version: 1,
    title: cleanTitle,
    dailyTargetHours: 8,
    projects: [],
    days: {},
    updatedAt: Date.now(),
  };
}

export function serializeDailyDocument(doc: DailyDocument): string {
  const sortedDates = Object.keys(doc.days || {})
    .filter((d) => DATE_ISO_RE.test(d))
    .sort((a, b) => b.localeCompare(a));

  const cleanDays: Record<string, DailyDayRecord> = {};
  for (const dateKey of sortedDates) {
    const rec = doc.days[dateKey];
    if (!rec || isDayRecordEmpty(rec)) continue;
    cleanDays[dateKey] = {
      date: dateKey,
      done: rec.done
        .filter((it) => it.text?.trim())
        .map((it) => ({
          id: it.id || createDailyId('dw'),
          project: (it.project || '').trim(),
          text: it.text.trim(),
          ...(typeof it.hours === 'number' && it.hours > 0 ? { hours: roundHours(it.hours) } : {}),
          status: it.status === 'wip' ? 'wip' : 'done',
          ...(it.sourcePlanId ? { sourcePlanId: it.sourcePlanId } : {}),
        })),
      plans: rec.plans
        .filter((pl) => pl.text?.trim())
        .map((pl) => ({
          id: pl.id || createDailyId('dp'),
          project: (pl.project || '').trim(),
          text: pl.text.trim(),
        })),
      ...(rec.blockers?.trim() ? { blockers: rec.blockers.trim() } : {}),
      ...(rec.summary?.trim() ? { summary: rec.summary.trim() } : {}),
      ...(rec.updatedAt ? { updatedAt: rec.updatedAt } : {}),
    };
  }

  return JSON.stringify(
    {
      format: 'marklite-daily',
      version: 1,
      title: doc.title?.trim() || `${new Date().getFullYear()} 工作日报`,
      dailyTargetHours:
        Number.isFinite(doc.dailyTargetHours) && doc.dailyTargetHours > 0
          ? roundHours(doc.dailyTargetHours)
          : 8,
      projects: (doc.projects || [])
        .filter((p) => p.name?.trim())
        .map((p) => ({
          id: p.id || createDailyId('prj'),
          name: p.name.trim(),
          ...(p.color ? { color: p.color } : {}),
        })),
      days: cleanDays,
      updatedAt: doc.updatedAt || Date.now(),
    },
    null,
    2
  );
}

export function parseDailyDocument(raw: string, fallbackTitle?: string): ParsedDailyResult {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return {
      doc: createEmptyDailyDocument(fallbackTitle),
      parseError: null,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    return {
      doc: createEmptyDailyDocument(fallbackTitle),
      parseError: err instanceof Error ? err.message : 'JSON 解析失败',
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      doc: createEmptyDailyDocument(fallbackTitle),
      parseError: '根节点必须是 JSON 对象',
    };
  }

  const obj = parsed as Record<string, unknown>;
  const title =
    typeof obj.title === 'string' && obj.title.trim()
      ? obj.title.trim()
      : (fallbackTitle || '').trim() || `${new Date().getFullYear()} 工作日报`;
  const dailyTargetHours = normalizeOptionalHours(obj.dailyTargetHours) ?? 8;

  const projects: DailyProjectMeta[] = Array.isArray(obj.projects)
    ? obj.projects
        .filter(
          (p): p is Record<string, unknown> =>
            Boolean(p && typeof p === 'object' && !Array.isArray(p))
        )
        .map((p, idx) => ({
          id:
            typeof p.id === 'string' && p.id.trim()
              ? p.id.trim()
              : `prj-${idx + 1}`,
          name: typeof p.name === 'string' ? p.name.trim() : '',
          ...(typeof p.color === 'string' && p.color.trim()
            ? { color: p.color.trim() }
            : {}),
        }))
        .filter((p) => Boolean(p.name))
    : [];

  const days: Record<string, DailyDayRecord> = {};
  const rawDays = obj.days;
  const ingestRecord = (dateHint: string, rawRec: Record<string, unknown>) => {
    const date =
      typeof rawRec.date === 'string' && DATE_ISO_RE.test(rawRec.date.trim())
        ? rawRec.date.trim()
        : dateHint;
    if (!DATE_ISO_RE.test(date)) return;

    const done: DailyWorkItem[] = Array.isArray(rawRec.done)
      ? rawRec.done
          .filter(
            (it): it is Record<string, unknown> =>
              Boolean(it && typeof it === 'object' && !Array.isArray(it))
          )
          .map((it, idx): DailyWorkItem | null => {
            const text = typeof it.text === 'string' ? it.text.trim() : '';
            if (!text) return null;
            const hours = normalizeOptionalHours(it.hours);
            const status: DailyItemStatus = it.status === 'wip' ? 'wip' : 'done';
            const sourcePlanId =
              typeof it.sourcePlanId === 'string' && it.sourcePlanId.trim()
                ? it.sourcePlanId.trim()
                : undefined;
            return {
              id:
                typeof it.id === 'string' && it.id.trim()
                  ? it.id.trim()
                  : `dw-${date}-${idx + 1}`,
              project: typeof it.project === 'string' ? it.project.trim() : '',
              text,
              ...(hours ? { hours } : {}),
              status,
              ...(sourcePlanId ? { sourcePlanId } : {}),
            };
          })
          .filter((x): x is DailyWorkItem => x !== null)
      : [];

    const plans: DailyPlanItem[] = Array.isArray(rawRec.plans)
      ? rawRec.plans
          .filter(
            (pl): pl is Record<string, unknown> =>
              Boolean(pl && typeof pl === 'object' && !Array.isArray(pl))
          )
          .map((pl, idx): DailyPlanItem | null => {
            const text = typeof pl.text === 'string' ? pl.text.trim() : '';
            if (!text) return null;
            return {
              id:
                typeof pl.id === 'string' && pl.id.trim()
                  ? pl.id.trim()
                  : `dp-${date}-${idx + 1}`,
              project: typeof pl.project === 'string' ? pl.project.trim() : '',
              text,
            };
          })
          .filter((x): x is DailyPlanItem => x !== null)
      : [];

    const blockers =
      typeof rawRec.blockers === 'string' && rawRec.blockers.trim()
        ? rawRec.blockers.trim()
        : undefined;
    const summary =
      typeof rawRec.summary === 'string' && rawRec.summary.trim()
        ? rawRec.summary.trim()
        : undefined;
    const updatedAt =
      typeof rawRec.updatedAt === 'number' && Number.isFinite(rawRec.updatedAt)
        ? rawRec.updatedAt
        : undefined;

    const record: DailyDayRecord = {
      date,
      done,
      plans,
      ...(blockers ? { blockers } : {}),
      ...(summary ? { summary } : {}),
      ...(updatedAt ? { updatedAt } : {}),
    };
    if (!isDayRecordEmpty(record)) {
      days[date] = record;
    }
  };

  if (rawDays && typeof rawDays === 'object') {
    if (Array.isArray(rawDays)) {
      for (const item of rawDays) {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          ingestRecord('', item as Record<string, unknown>);
        }
      }
    } else {
      for (const [k, v] of Object.entries(rawDays as Record<string, unknown>)) {
        if (v && typeof v === 'object' && !Array.isArray(v)) {
          ingestRecord(k, v as Record<string, unknown>);
        }
      }
    }
  }

  return {
    doc: {
      format: 'marklite-daily',
      version: 1,
      title,
      dailyTargetHours,
      projects,
      days,
      updatedAt:
        typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt)
          ? obj.updatedAt
          : Date.now(),
    },
    parseError: null,
  };
}

export function getKnownProjectNames(doc: DailyDocument): string[] {
  const seen = new Map<string, string>();
  for (const p of doc.projects || []) {
    const clean = p.name.trim();
    if (clean) seen.set(clean.toLowerCase(), clean);
  }
  for (const rec of Object.values(doc.days || {})) {
    for (const it of rec.done) {
      const clean = it.project.trim();
      if (clean && !seen.has(clean.toLowerCase())) {
        seen.set(clean.toLowerCase(), clean);
      }
    }
    for (const pl of rec.plans) {
      const clean = pl.project.trim();
      if (clean && !seen.has(clean.toLowerCase())) {
        seen.set(clean.toLowerCase(), clean);
      }
    }
  }
  return Array.from(seen.values());
}

export function upsertDayRecord(
  doc: DailyDocument,
  date: string,
  updater: (current: DailyDayRecord) => DailyDayRecord
): DailyDocument {
  const current: DailyDayRecord = doc.days[date]
    ? {
        ...doc.days[date],
        done: [...doc.days[date].done],
        plans: [...doc.days[date].plans],
      }
    : { date, done: [], plans: [] };

  const nextRec = updater(current);
  nextRec.updatedAt = Date.now();
  const nextDays = { ...doc.days };
  if (isDayRecordEmpty(nextRec)) {
    delete nextDays[date];
  } else {
    nextDays[date] = nextRec;
  }

  // Auto-register any newly typed project names in doc.projects
  const nextProjects = [...doc.projects];
  const existingNames = new Set(nextProjects.map((p) => p.name.toLowerCase()));
  for (const name of [
    ...nextRec.done.map((i) => i.project),
    ...nextRec.plans.map((p) => p.project),
  ]) {
    const clean = name.trim();
    if (clean && !existingNames.has(clean.toLowerCase())) {
      existingNames.add(clean.toLowerCase());
      nextProjects.push({
        id: createDailyId('prj'),
        name: clean,
        color: getProjectAccentColor(clean, nextProjects),
      });
    }
  }

  return {
    ...doc,
    projects: nextProjects,
    days: nextDays,
    updatedAt: Date.now(),
  };
}

/**
 * Finds the most recent previous day (within the last 7 days) that has plans not yet carried over to `targetDate`.
 */
export function findCarryablePreviousPlans(
  doc: DailyDocument,
  targetDate: string
): { sourceDate: string; plans: DailyPlanItem[] } | null {
  const targetRec = doc.days[targetDate];
  const existingSourceIds = new Set(
    (targetRec?.done || []).map((it) => it.sourcePlanId).filter(Boolean)
  );
  const existingTexts = new Set(
    (targetRec?.done || []).map((it) => `${it.project.toLowerCase()}::${it.text.trim().toLowerCase()}`)
  );

  for (let back = 1; back <= 7; back++) {
    const prevDate = shiftLocalDate(targetDate, -back);
    const prevRec = doc.days[prevDate];
    if (!prevRec || prevRec.plans.length === 0) continue;
    const remaining = prevRec.plans.filter(
      (pl) =>
        !existingSourceIds.has(pl.id) &&
        !existingTexts.has(`${pl.project.toLowerCase()}::${pl.text.trim().toLowerCase()}`)
    );
    if (remaining.length > 0) {
      return { sourceDate: prevDate, plans: remaining };
    }
    return null;
  }
  return null;
}

export function carryPlansToDate(
  doc: DailyDocument,
  targetDate: string,
  plans: DailyPlanItem[]
): DailyDocument {
  if (plans.length === 0) return doc;
  return upsertDayRecord(doc, targetDate, (cur) => {
    const existingSourceIds = new Set(
      cur.done.map((it) => it.sourcePlanId).filter(Boolean)
    );
    const existingTexts = new Set(
      cur.done.map((it) => `${it.project.toLowerCase()}::${it.text.trim().toLowerCase()}`)
    );
    const toAdd: DailyWorkItem[] = [];
    for (const pl of plans) {
      const textKey = `${pl.project.toLowerCase()}::${pl.text.trim().toLowerCase()}`;
      if (existingSourceIds.has(pl.id) || existingTexts.has(textKey)) continue;
      toAdd.push({
        id: createDailyId('dw'),
        project: pl.project,
        text: pl.text,
        status: 'wip',
        sourcePlanId: pl.id,
      });
    }
    return {
      ...cur,
      done: [...cur.done, ...toAdd],
    };
  });
}

export function computeRangeSummary(
  doc: DailyDocument,
  startDate: string,
  endDate: string
): DailyRangeSummary {
  const days: DailyDayRecord[] = [];
  for (const [d, rec] of Object.entries(doc.days || {})) {
    if (d >= startDate && d <= endDate && !isDayRecordEmpty(rec)) {
      days.push(rec);
    }
  }
  days.sort((a, b) => a.date.localeCompare(b.date));

  let totalTenths = 0;
  let doneCount = 0;
  let wipCount = 0;
  const projectMap = new Map<
    string,
    { hoursTenths: number; doneCount: number; wipCount: number }
  >();

  for (const rec of days) {
    for (const it of rec.done) {
      const projKey = it.project.trim() || '未分类';
      const cur = projectMap.get(projKey) || {
        hoursTenths: 0,
        doneCount: 0,
        wipCount: 0,
      };
      const hTenths =
        typeof it.hours === 'number' && Number.isFinite(it.hours) && it.hours > 0
          ? Math.round(it.hours * 100)
          : 0;
      cur.hoursTenths += hTenths;
      totalTenths += hTenths;
      if (it.status === 'wip') {
        cur.wipCount += 1;
        wipCount += 1;
      } else {
        cur.doneCount += 1;
        doneCount += 1;
      }
      projectMap.set(projKey, cur);
    }
  }

  const totalHours = Math.round(totalTenths) / 100;
  const totalItems = doneCount + wipCount;

  const byProject: DailyProjectHoursSummary[] = Array.from(projectMap.entries())
    .map(([project, stat]) => {
      const hours = Math.round(stat.hoursTenths) / 100;
      const itemTotal = stat.doneCount + stat.wipCount;
      const percent =
        totalHours > 0
          ? Math.round((hours / totalHours) * 100)
          : totalItems > 0
          ? Math.round((itemTotal / totalItems) * 100)
          : 0;
      return {
        project,
        hours,
        doneCount: stat.doneCount,
        wipCount: stat.wipCount,
        totalCount: itemTotal,
        percent,
      };
    })
    .sort((a, b) => b.hours - a.hours || b.totalCount - a.totalCount);

  return {
    startDate,
    endDate,
    activeDays: days.length,
    totalHours,
    doneCount,
    wipCount,
    totalItems,
    byProject,
    days,
  };
}

export function computeYearMonthBadges(doc: DailyDocument, year: number): DailyMonthBadge[] {
  const badges: DailyMonthBadge[] = [];
  for (let m = 1; m <= 12; m++) {
    const mm = String(m).padStart(2, '0');
    const prefix = `${year}-${mm}-`;
    let activeDays = 0;
    let hoursTenths = 0;
    for (const [d, rec] of Object.entries(doc.days || {})) {
      if (d.startsWith(prefix) && !isDayRecordEmpty(rec)) {
        activeDays += 1;
        hoursTenths += Math.round(computeDayHours(rec) * 100);
      }
    }
    badges.push({
      month: m,
      activeDays,
      totalHours: Math.round(hoursTenths) / 100,
    });
  }
  return badges;
}

/**
 * Builds a Monday-first 35 or 42 cell month calendar grid for `(year, month)` (1-indexed month).
 */
export function buildDailyMonthGrid(
  doc: DailyDocument,
  year: number,
  month: number,
  todayStr = formatLocalDateISO()
): DailyMonthGridCell[] {
  const firstOfMonth = new Date(year, month - 1, 1);
  const firstWeekday = firstOfMonth.getDay(); // 0=Sun..6=Sat
  const leadDays = firstWeekday === 0 ? 6 : firstWeekday - 1; // Monday-first
  const daysInMonth = new Date(year, month, 0).getDate();
  const totalCells = leadDays + daysInMonth > 35 ? 42 : 35;

  const cells: DailyMonthGridCell[] = [];
  for (let i = 0; i < totalCells; i++) {
    const dt = new Date(year, month - 1, 1 - leadDays + i);
    const date = formatLocalDateISO(dt);
    const rec = doc.days[date] && !isDayRecordEmpty(doc.days[date]) ? doc.days[date] : null;
    const hours = computeDayHours(rec);
    const projSet = new Set<string>();
    if (rec) {
      for (const it of rec.done) {
        if (it.project.trim()) projSet.add(it.project.trim());
      }
    }
    const dow = dt.getDay();
    cells.push({
      date,
      year: dt.getFullYear(),
      month: dt.getMonth() + 1,
      day: dt.getDate(),
      inCurrentMonth: dt.getFullYear() === year && dt.getMonth() + 1 === month,
      isToday: date === todayStr,
      isWeekend: dow === 0 || dow === 6,
      record: rec,
      hours,
      itemCount: rec ? rec.done.length : 0,
      projects: Array.from(projSet),
    });
  }
  return cells;
}

export function formatSingleDayReportText(
  record: DailyDayRecord | null | undefined,
  dateStr: string
): string {
  const weekday = getChineseWeekday(dateStr);
  const lines: string[] = [`工作日报 ${dateStr} (${weekday})`];
  if (!record || isDayRecordEmpty(record)) {
    lines.push('暂无工作记录');
    return lines.join('\n');
  }
  const totalHours = computeDayHours(record);
  if (totalHours > 0) {
    lines[0] += ` · 共 ${formatHoursLabel(totalHours)}`;
  }

  if (record.done.length > 0) {
    lines.push('', '【今日完成】');
    const grouped = new Map<string, DailyWorkItem[]>();
    for (const it of record.done) {
      const k = it.project.trim() || '其他';
      const arr = grouped.get(k) || [];
      arr.push(it);
      grouped.set(k, arr);
    }
    for (const [proj, items] of grouped.entries()) {
      lines.push(`- ${proj}`);
      items.forEach((it, idx) => {
        const statusTag = it.status === 'wip' ? '[进行中] ' : '';
        const hTag = it.hours ? ` (${formatHoursLabel(it.hours)})` : '';
        lines.push(`  ${idx + 1}. ${statusTag}${it.text}${hTag}`);
      });
    }
  }

  if (record.plans.length > 0) {
    lines.push('', '【明日计划】');
    record.plans.forEach((pl, idx) => {
      const pTag = pl.project.trim() ? `[${pl.project.trim()}] ` : '';
      lines.push(`${idx + 1}. ${pTag}${pl.text}`);
    });
  }

  if (record.blockers?.trim()) {
    lines.push('', '【问题与阻塞】', record.blockers.trim());
  }
  if (record.summary?.trim()) {
    lines.push('', '【备注】', record.summary.trim());
  }
  return lines.join('\n');
}

export function formatRangeReportMarkdown(
  doc: DailyDocument,
  startDate: string,
  endDate: string,
  heading: string,
  groupBy: 'project' | 'date' = 'project'
): string {
  const summary = computeRangeSummary(doc, startDate, endDate);
  const lines: string[] = [
    `# ${heading}`,
    '',
    `> 周期：${startDate} ~ ${endDate} · 记录 ${summary.activeDays} 天 · 完成 ${summary.doneCount} 项${
      summary.wipCount > 0 ? ` / 进行中 ${summary.wipCount} 项` : ''
    }${summary.totalHours > 0 ? ` · 合计 ${formatHoursLabel(summary.totalHours)}` : ''}`,
    '',
  ];

  if (summary.days.length === 0) {
    lines.push('暂无工作记录。');
    return lines.join('\n');
  }

  if (groupBy === 'project') {
    const byProj = new Map<string, Array<{ date: string; item: DailyWorkItem }>>();
    for (const rec of summary.days) {
      for (const item of rec.done) {
        const k = item.project.trim() || '未分类';
        const arr = byProj.get(k) || [];
        arr.push({ date: rec.date, item });
        byProj.set(k, arr);
      }
    }
    for (const projStat of summary.byProject) {
      const rows = byProj.get(projStat.project) || [];
      const hSuffix = projStat.hours > 0 ? `（${formatHoursLabel(projStat.hours)}）` : '';
      lines.push(`## ${projStat.project}${hSuffix}`);
      for (const { date, item } of rows) {
        const mark = item.status === 'wip' ? '[ ]' : '[x]';
        const hTag = item.hours ? ` \`${formatHoursLabel(item.hours)}\`` : '';
        lines.push(`- ${mark} ${item.text}${hTag} _(${date.slice(5)})_`);
      }
      lines.push('');
    }
  } else {
    for (const rec of summary.days) {
      const h = computeDayHours(rec);
      lines.push(
        `## ${rec.date} (${getChineseWeekday(rec.date)})${h > 0 ? ` · ${formatHoursLabel(h)}` : ''}`
      );
      for (const item of rec.done) {
        const mark = item.status === 'wip' ? '[ ]' : '[x]';
        const pTag = item.project.trim() ? `**${item.project.trim()}**：` : '';
        const hTag = item.hours ? ` \`${formatHoursLabel(item.hours)}\`` : '';
        lines.push(`- ${mark} ${pTag}${item.text}${hTag}`);
      }
      if (rec.blockers?.trim()) {
        lines.push(`- **阻塞**：${rec.blockers.trim()}`);
      }
      lines.push('');
    }
  }

  return lines.join('\n').trim() + '\n';
}

function escapeCsvField(raw: string): string {
  if (/[",\r\n]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

export function exportRangeToCsv(
  doc: DailyDocument,
  startDate: string,
  endDate: string
): string {
  const summary = computeRangeSummary(doc, startDate, endDate);
  const rows: string[] = ['日期,星期,项目,事项,状态,工时(h)'];
  for (const rec of summary.days) {
    const wd = getChineseWeekday(rec.date);
    for (const item of rec.done) {
      rows.push(
        [
          rec.date,
          wd,
          item.project || '未分类',
          item.text,
          item.status === 'wip' ? '进行中' : '已完成',
          item.hours ? String(roundHours(item.hours)) : '',
        ]
          .map(escapeCsvField)
          .join(',')
      );
    }
  }
  return rows.join('\n');
}

export function extractDailySearchableText(raw: string): string {
  const { doc } = parseDailyDocument(raw);
  const parts: string[] = [doc.title];
  for (const rec of Object.values(doc.days)) {
    parts.push(rec.date);
    for (const it of rec.done) {
      parts.push(it.project, it.text);
    }
    for (const pl of rec.plans) {
      parts.push(pl.project, pl.text);
    }
    if (rec.blockers) parts.push(rec.blockers);
    if (rec.summary) parts.push(rec.summary);
  }
  return parts.filter(Boolean).join('\n');
}

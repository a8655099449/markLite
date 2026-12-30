import React, {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Code2,
  Copy,
  Download,
  FileText,
  List,
  Plus,
  Search,
  Sparkles,
  Table,
  Trash2,
  X,
} from './ThemedIcons';
import {
  buildDailyMonthGrid,
  carryPlansToDate,
  computeDayHours,
  computeRangeSummary,
  computeYearMonthBadges,
  createDailyId,
  exportRangeToCsv,
  findCarryablePreviousPlans,
  formatHoursLabel,
  formatLocalDateISO,
  formatRangeReportMarkdown,
  formatSingleDayReportText,
  getChineseWeekday,
  getKnownProjectNames,
  getProjectAccentColor,
  getWeekDates,
  isDayRecordEmpty,
  isWeekendDate,
  normalizeOptionalHours,
  parseDailyDocument,
  parseLocalDateISO,
  serializeDailyDocument,
  shiftLocalDate,
  upsertDayRecord,
  type DailyDayRecord,
  type DailyDocument,
  type DailyViewMode,
} from '../utils/dailyCodec';

export interface DailyReportViewerProps {
  docId: string;
  title: string;
  content: string;
  readOnly?: boolean;
  onChange: (nextJsonContent: string) => void;
  onSwitchToSource?: () => void;
  onConvertToMarkdown?: (markdown: string, suggestedTitle: string) => void;
  onNotify?: (message: string) => void;
}

const WEEKDAY_HEADERS = ['一', '二', '三', '四', '五', '六', '日'] as const;

function triggerCsvDownload(filename: string, csvText: string): void {
  const blob = new Blob([`\uFEFF${csvText}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface DayEditorPanelProps {
  doc: DailyDocument;
  dateStr: string;
  knownProjects: string[];
  readOnly: boolean;
  onUpdateDoc: (next: DailyDocument) => void;
  onCopyDay: (dateStr: string) => void;
  onNotify?: (msg: string) => void;
}

const DayEditorPanel: React.FC<DayEditorPanelProps> = ({
  doc,
  dateStr,
  knownProjects,
  readOnly,
  onUpdateDoc,
  onCopyDay,
  onNotify,
}) => {
  const record: DailyDayRecord | undefined = doc.days[dateStr];
  const dayHours = useMemo(() => computeDayHours(record), [record]);
  const targetHours = doc.dailyTargetHours || 8;
  const pct = Math.min(100, Math.round((dayHours / Math.max(0.5, targetHours)) * 100));

  const [newProject, setNewProject] = useState('');
  const [newText, setNewText] = useState('');
  const [newHours, setNewHours] = useState('');
  const [newPlanProject, setNewPlanProject] = useState('');
  const [newPlanText, setNewPlanText] = useState('');
  const [showExtras, setShowExtras] = useState(false);

  const carryable = useMemo(
    () => (readOnly ? null : findCarryablePreviousPlans(doc, dateStr)),
    [dateStr, doc, readOnly]
  );

  // Sync extra notes drawer visibility when date already has blockers/summary
  useEffect(() => {
    setShowExtras(Boolean(record?.blockers?.trim() || record?.summary?.trim()));
  }, [dateStr, record?.blockers, record?.summary]);

  // Pre-fill last used project name for frictionless continuous entry
  useEffect(() => {
    if (!newProject && knownProjects.length > 0) {
      setNewProject(knownProjects[0]);
    }
  }, [knownProjects, newProject]);

  const handleAddWorkItem = useCallback(() => {
    const cleanText = newText.trim();
    if (!cleanText || readOnly) return;
    const hrs = normalizeOptionalHours(newHours);
    const proj = newProject.trim();
    onUpdateDoc(
      upsertDayRecord(doc, dateStr, (cur) => ({
        ...cur,
        done: [
          ...cur.done,
          {
            id: createDailyId('dw'),
            project: proj,
            text: cleanText,
            ...(hrs ? { hours: hrs } : {}),
            status: 'done',
          },
        ],
      }))
    );
    setNewText('');
    setNewHours('');
  }, [dateStr, doc, newHours, newProject, newText, onUpdateDoc, readOnly]);

  const handleAddPlanItem = useCallback(() => {
    const cleanText = newPlanText.trim();
    if (!cleanText || readOnly) return;
    const proj = (newPlanProject || newProject).trim();
    onUpdateDoc(
      upsertDayRecord(doc, dateStr, (cur) => ({
        ...cur,
        plans: [
          ...cur.plans,
          {
            id: createDailyId('dp'),
            project: proj,
            text: cleanText,
          },
        ],
      }))
    );
    setNewPlanText('');
  }, [dateStr, doc, newPlanProject, newPlanText, newProject, onUpdateDoc, readOnly]);

  const weekday = getChineseWeekday(dateStr);
  const isToday = dateStr === formatLocalDateISO();
  const projectListId = `daily-projects-${dateStr}`;

  return (
    <div className="rounded-2xl bg-surface border border-hairline shadow-[0_1px_3px_rgba(0,0,0,0.03)] overflow-hidden">
      {/* Selected Day Header */}
      <div className="px-4 py-3 border-b border-hairline bg-subtle/40 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex items-baseline gap-2">
            <h3 className="text-[15px] font-semibold text-ink font-mono tracking-tight">
              {dateStr}
            </h3>
            <span className="text-xs font-medium text-ink-secondary">{weekday}</span>
            {isToday && (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-accent-soft text-accent">
                今天
              </span>
            )}
          </div>
          <div className="hidden sm:flex items-center gap-2 ml-2">
            <div className="w-24 h-1.5 rounded-full bg-subtle overflow-hidden border border-hairline/60">
              <div
                className={`h-full rounded-full transition-all ${
                  dayHours >= targetHours ? 'bg-emerald-500' : 'bg-accent'
                }`}
                style={{ width: `${pct}%` }}
              />
            </div>
            <span className="text-[11px] font-mono text-ink-muted">
              {formatHoursLabel(dayHours)} / {formatHoursLabel(targetHours)}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onCopyDay(dateStr)}
            className="h-7 inline-flex items-center gap-1 px-2.5 rounded-lg text-[11px] font-medium bg-surface border border-hairline text-ink-secondary hover:text-ink hover:bg-hover transition-colors cursor-pointer"
            title="复制当日日报（适配钉钉 / 飞书）"
          >
            <Copy className="w-3 h-3" />
            <span>复制日报</span>
          </button>
        </div>
      </div>

      <div className="p-4 space-y-4">
        {/* Carry-over Banner */}
        {carryable && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-accent-soft/65 border border-accent/20 text-xs">
            <div className="flex items-center gap-2 min-w-0 text-ink">
              <Sparkles className="w-3.5 h-3.5 text-accent shrink-0" />
              <span className="truncate">
                <span className="font-mono font-medium">{carryable.sourceDate}</span>{' '}
                留有 <strong>{carryable.plans.length}</strong> 条明日计划待处理
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                onUpdateDoc(carryPlansToDate(doc, dateStr, carryable.plans));
                onNotify?.(`已结转 ${carryable.plans.length} 条计划到 ${dateStr}`);
              }}
              className="shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-accent text-accent-fg hover:opacity-90 cursor-pointer"
            >
              一键结转到今日
            </button>
          </div>
        )}

        {/* Work Items Section */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-ink">
              工作事项
              {record?.done.length ? (
                <span className="ml-1.5 text-[11px] font-normal text-ink-muted">
                  ({record.done.length})
                </span>
              ) : null}
            </span>
            <span className="sm:hidden text-[11px] font-mono text-ink-muted">
              {formatHoursLabel(dayHours)} / {formatHoursLabel(targetHours)}
            </span>
          </div>

          {/* Quick Add Row */}
          {!readOnly && (
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5">
              <datalist id={projectListId}>
                {knownProjects.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
              <input
                type="text"
                list={projectListId}
                value={newProject}
                onChange={(e) => setNewProject(e.target.value)}
                placeholder="项目标签"
                className="w-28 sm:w-32 h-8 px-2.5 text-xs rounded-lg bg-subtle/70 border border-hairline text-ink placeholder:text-ink-muted/70 outline-none focus:bg-surface focus:border-accent"
              />
              <input
                type="text"
                value={newText}
                onChange={(e) => setNewText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    handleAddWorkItem();
                  }
                }}
                placeholder="输入今天完成或推进的工作事项，回车快速添加…"
                className="flex-1 min-w-[180px] h-8 px-3 text-xs rounded-lg bg-subtle/70 border border-hairline text-ink placeholder:text-ink-muted/70 outline-none focus:bg-surface focus:border-accent"
              />
              <input
                type="number"
                step="0.5"
                min="0"
                max="24"
                value={newHours}
                onChange={(e) => setNewHours(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddWorkItem();
                  }
                }}
                placeholder="工时h"
                className="w-18 h-8 px-2 text-xs font-mono rounded-lg bg-subtle/70 border border-hairline text-ink placeholder:text-ink-muted/70 outline-none focus:bg-surface focus:border-accent"
              />
              <button
                type="button"
                onClick={handleAddWorkItem}
                disabled={!newText.trim()}
                className="h-8 px-3 inline-flex items-center gap-1 rounded-lg text-xs font-medium bg-accent text-accent-fg hover:opacity-90 disabled:opacity-40 cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>添加</span>
              </button>
            </div>
          )}

          {/* Work Items List */}
          {!record || record.done.length === 0 ? (
            <div className="py-5 text-center text-xs text-ink-muted rounded-xl border border-dashed border-hairline bg-subtle/25">
              这一天还没有记录事项，在上方输入后按回车即可速记
            </div>
          ) : (
            <div className="divide-y divide-hairline/60 rounded-xl border border-hairline/80 bg-canvas/40 overflow-hidden">
              {record.done.map((item) => {
                const projColor = getProjectAccentColor(item.project, doc.projects);
                return (
                  <div
                    key={item.id}
                    className="group flex items-center gap-2 px-3 py-2 hover:bg-hover/50 transition-colors"
                  >
                    <button
                      type="button"
                      disabled={readOnly}
                      onClick={() =>
                        onUpdateDoc(
                          upsertDayRecord(doc, dateStr, (cur) => ({
                            ...cur,
                            done: cur.done.map((x) =>
                              x.id === item.id
                                ? { ...x, status: x.status === 'done' ? 'wip' : 'done' }
                                : x
                            ),
                          }))
                        )
                      }
                      className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                        item.status === 'done'
                          ? 'bg-emerald-500 border-emerald-500 text-white'
                          : 'border-amber-500/70 bg-amber-500/10 text-amber-600'
                      }`}
                      title={
                        item.status === 'done'
                          ? '已完成（点击切为进行中）'
                          : '进行中（点击标为已完成）'
                      }
                    >
                      {item.status === 'done' ? (
                        <Check className="w-2.5 h-2.5" />
                      ) : (
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                      )}
                    </button>

                    {item.project && (
                      <span
                        className="shrink-0 px-2 py-0.5 rounded-md text-[10.5px] font-medium border"
                        style={{
                          color: projColor,
                          backgroundColor: `${projColor}14`,
                          borderColor: `${projColor}33`,
                        }}
                      >
                        {item.project}
                      </span>
                    )}

                    <input
                      type="text"
                      readOnly={readOnly}
                      value={item.text}
                      onChange={(e) =>
                        onUpdateDoc(
                          upsertDayRecord(doc, dateStr, (cur) => ({
                            ...cur,
                            done: cur.done.map((x) =>
                              x.id === item.id ? { ...x, text: e.target.value } : x
                            ),
                          }))
                        )
                      }
                      className="flex-1 min-w-0 bg-transparent text-xs text-ink outline-none focus:underline"
                    />

                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      max="24"
                      readOnly={readOnly}
                      value={item.hours ?? ''}
                      onChange={(e) => {
                        const hrs = normalizeOptionalHours(e.target.value);
                        onUpdateDoc(
                          upsertDayRecord(doc, dateStr, (cur) => ({
                            ...cur,
                            done: cur.done.map((x) => {
                              if (x.id !== item.id) return x;
                              const next = { ...x };
                              if (hrs) next.hours = hrs;
                              else delete next.hours;
                              return next;
                            }),
                          }))
                        );
                      }}
                      placeholder="— h"
                      className="w-14 px-1.5 py-0.5 text-right text-[11px] font-mono rounded bg-subtle/70 border border-transparent focus:border-accent text-ink-secondary outline-none"
                      title="工时（小时）"
                    />

                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateDoc(
                            upsertDayRecord(doc, dateStr, (cur) => ({
                              ...cur,
                              done: cur.done.filter((x) => x.id !== item.id),
                            }))
                          )
                        }
                        className="p-1 rounded text-ink-muted opacity-0 group-hover:opacity-100 hover:text-rose-600 hover:bg-rose-500/10 transition-all cursor-pointer"
                        title="删除此条"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Tomorrow Plans Section */}
        <div className="space-y-2 pt-1 border-t border-hairline/60">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-ink">
              明日计划
              {record?.plans.length ? (
                <span className="ml-1.5 text-[11px] font-normal text-ink-muted">
                  ({record.plans.length})
                </span>
              ) : null}
            </span>
            <button
              type="button"
              onClick={() => setShowExtras((v) => !v)}
              className="text-[11px] text-ink-muted hover:text-accent cursor-pointer"
            >
              {showExtras ? '收起阻塞/备注' : '+ 阻塞 / 备注'}
            </button>
          </div>

          {!readOnly && (
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                list={projectListId}
                value={newPlanProject}
                onChange={(e) => setNewPlanProject(e.target.value)}
                placeholder={newProject || '项目'}
                className="w-24 sm:w-28 h-7 px-2 text-xs rounded-lg bg-subtle/60 border border-hairline text-ink placeholder:text-ink-muted/65 outline-none focus:bg-surface focus:border-accent"
              />
              <input
                type="text"
                value={newPlanText}
                onChange={(e) => setNewPlanText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    handleAddPlanItem();
                  }
                }}
                placeholder="写下明天准备做的事（次日可一键结转）…"
                className="flex-1 min-w-0 h-7 px-2.5 text-xs rounded-lg bg-subtle/60 border border-hairline text-ink placeholder:text-ink-muted/65 outline-none focus:bg-surface focus:border-accent"
              />
              <button
                type="button"
                onClick={handleAddPlanItem}
                disabled={!newPlanText.trim()}
                className="h-7 px-2.5 rounded-lg text-[11px] font-medium bg-subtle border border-hairline text-ink-secondary hover:text-ink hover:bg-hover disabled:opacity-40 cursor-pointer"
              >
                添加
              </button>
            </div>
          )}

          {record && record.plans.length > 0 && (
            <div className="space-y-1">
              {record.plans.map((pl) => (
                <div
                  key={pl.id}
                  className="group flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-subtle/50 text-xs"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-accent/70 shrink-0" />
                  {pl.project && (
                    <span className="text-[10.5px] font-medium text-ink-muted shrink-0">
                      [{pl.project}]
                    </span>
                  )}
                  <span className="flex-1 min-w-0 text-ink truncate">{pl.text}</span>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateDoc(
                          upsertDayRecord(doc, dateStr, (cur) => ({
                            ...cur,
                            plans: cur.plans.filter((x) => x.id !== pl.id),
                          }))
                        )
                      }
                      className="p-0.5 rounded text-ink-muted opacity-0 group-hover:opacity-100 hover:text-rose-600 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Optional Blockers & Summary */}
        {showExtras && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-hairline/60">
            <div>
              <label className="block text-[11px] font-medium text-ink-secondary mb-1">
                问题与阻塞
              </label>
              <textarea
                rows={2}
                readOnly={readOnly}
                value={record?.blockers || ''}
                onChange={(e) =>
                  onUpdateDoc(
                    upsertDayRecord(doc, dateStr, (cur) => ({
                      ...cur,
                      blockers: e.target.value,
                    }))
                  )
                }
                placeholder="记录需要协调或等待外部回复的风险…"
                className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-subtle/60 border border-hairline text-ink outline-none focus:bg-surface focus:border-accent resize-y"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-ink-secondary mb-1">
                当日备注
              </label>
              <textarea
                rows={2}
                readOnly={readOnly}
                value={record?.summary || ''}
                onChange={(e) =>
                  onUpdateDoc(
                    upsertDayRecord(doc, dateStr, (cur) => ({
                      ...cur,
                      summary: e.target.value,
                    }))
                  )
                }
                placeholder="补充复盘、会议结论等…"
                className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-subtle/60 border border-hairline text-ink outline-none focus:bg-surface focus:border-accent resize-y"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export const DailyReportViewer: React.FC<DailyReportViewerProps> = ({
  title,
  content,
  readOnly = false,
  onChange,
  onSwitchToSource,
  onConvertToMarkdown,
  onNotify,
}) => {
  const todayStr = useMemo(() => formatLocalDateISO(), []);
  const parsed = useMemo(() => parseDailyDocument(content, title), [content, title]);
  const doc = parsed.doc;
  const parseError = parsed.parseError;

  const [viewMode, setViewMode] = useState<DailyViewMode>('week');
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [activeYear, setActiveYear] = useState<number>(() => new Date().getFullYear());
  const [activeMonth, setActiveMonth] = useState<number>(() => new Date().getMonth() + 1);

  // List view filters
  const [listScope, setListScope] = useState<'month' | 'year' | 'all'>('month');
  const [listProject, setListProject] = useState<string>('__all__');
  const [listStatus, setListStatus] = useState<'all' | 'done' | 'wip'>('all');
  const [listQuery, setListQuery] = useState('');

  // Title inline editing
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(doc.title);
  useEffect(() => {
    setTitleDraft(doc.title);
  }, [doc.title]);

  const commitDoc = useCallback(
    (next: DailyDocument) => {
      if (readOnly) return;
      onChange(serializeDailyDocument(next));
    },
    [onChange, readOnly]
  );

  const knownProjects = useMemo(() => getKnownProjectNames(doc), [doc]);
  const monthBadges = useMemo(
    () => computeYearMonthBadges(doc, activeYear),
    [activeYear, doc]
  );

  const weekDates = useMemo(() => getWeekDates(selectedDate), [selectedDate]);
  const weekSummary = useMemo(
    () => computeRangeSummary(doc, weekDates[0], weekDates[6]),
    [doc, weekDates]
  );

  const monthRange = useMemo(() => {
    const mm = String(activeMonth).padStart(2, '0');
    const lastDay = new Date(activeYear, activeMonth, 0).getDate();
    return {
      start: `${activeYear}-${mm}-01`,
      end: `${activeYear}-${mm}-${String(lastDay).padStart(2, '0')}`,
    };
  }, [activeMonth, activeYear]);

  const monthSummary = useMemo(
    () => computeRangeSummary(doc, monthRange.start, monthRange.end),
    [doc, monthRange.end, monthRange.start]
  );

  const monthGrid = useMemo(
    () => buildDailyMonthGrid(doc, activeYear, activeMonth, todayStr),
    [activeMonth, activeYear, doc, todayStr]
  );

  const selectDateAndSyncCalendar = useCallback((nextDate: string) => {
    setSelectedDate(nextDate);
    const dt = parseLocalDateISO(nextDate);
    if (dt) {
      setActiveYear(dt.getFullYear());
      setActiveMonth(dt.getMonth() + 1);
    }
  }, []);

  const handleSelectMonth = useCallback(
    (year: number, month: number) => {
      setActiveYear(year);
      setActiveMonth(month);
      const mm = String(month).padStart(2, '0');
      const prefix = `${year}-${mm}-`;
      if (todayStr.startsWith(prefix)) {
        setSelectedDate(todayStr);
        return;
      }
      // Prefer the latest recorded day in that month, otherwise the 1st of that month
      const recorded = Object.keys(doc.days)
        .filter((d) => d.startsWith(prefix) && !isDayRecordEmpty(doc.days[d]))
        .sort((a, b) => b.localeCompare(a));
      setSelectedDate(recorded[0] || `${year}-${mm}-01`);
    },
    [doc.days, todayStr]
  );

  const handleCopyDayReport = useCallback(
    (dateStr: string) => {
      const text = formatSingleDayReportText(doc.days[dateStr], dateStr);
      void navigator.clipboard?.writeText(text).then(
        () => onNotify?.(`已复制 ${dateStr} 工作日报`),
        () => onNotify?.('复制失败')
      );
    },
    [doc.days, onNotify]
  );

  const handleCopyWeekReport = useCallback(
    (groupBy: 'project' | 'date' = 'project') => {
      const md = formatRangeReportMarkdown(
        doc,
        weekDates[0],
        weekDates[6],
        `工作周报（${weekDates[0]} ~ ${weekDates[6]}）`,
        groupBy
      );
      void navigator.clipboard?.writeText(md).then(
        () => onNotify?.('已复制本周周报（Markdown）'),
        () => onNotify?.('复制失败')
      );
    },
    [doc, onNotify, weekDates]
  );

  const handleExportCurrentRangeMarkdown = useCallback(() => {
    const isWeek = viewMode === 'week';
    const start = isWeek ? weekDates[0] : monthRange.start;
    const end = isWeek ? weekDates[6] : monthRange.end;
    const heading = isWeek
      ? `工作周报（${start} ~ ${end}）`
      : `${activeYear}年${activeMonth}月工作月报`;
    const md = formatRangeReportMarkdown(doc, start, end, heading, 'project');
    if (onConvertToMarkdown) {
      onConvertToMarkdown(md, heading);
    } else {
      void navigator.clipboard?.writeText(md).then(() => {
        onNotify?.(`已复制${heading}到剪贴板`);
      });
    }
  }, [
    activeMonth,
    activeYear,
    doc,
    monthRange.end,
    monthRange.start,
    onConvertToMarkdown,
    onNotify,
    viewMode,
    weekDates,
  ]);

  const handleExportCsv = useCallback(() => {
    const start =
      viewMode === 'week'
        ? weekDates[0]
        : listScope === 'year' && viewMode === 'list'
        ? `${activeYear}-01-01`
        : listScope === 'all' && viewMode === 'list'
        ? '0000-01-01'
        : monthRange.start;
    const end =
      viewMode === 'week'
        ? weekDates[6]
        : listScope === 'year' && viewMode === 'list'
        ? `${activeYear}-12-31`
        : listScope === 'all' && viewMode === 'list'
        ? '9999-12-31'
        : monthRange.end;
    const csv = exportRangeToCsv(doc, start, end);
    const fname =
      viewMode === 'week'
        ? `worklog-${weekDates[0]}_${weekDates[6]}.csv`
        : `worklog-${activeYear}-${String(activeMonth).padStart(2, '0')}.csv`;
    triggerCsvDownload(fname, csv);
    onNotify?.(`已导出工时 CSV：${fname}`);
  }, [
    activeMonth,
    activeYear,
    doc,
    listScope,
    monthRange.end,
    monthRange.start,
    onNotify,
    viewMode,
    weekDates,
  ]);

  // Filtered records for List View
  const filteredListDays = useMemo(() => {
    const q = listQuery.trim().toLowerCase();
    const mm = String(activeMonth).padStart(2, '0');
    const monthPrefix = `${activeYear}-${mm}-`;
    const yearPrefix = `${activeYear}-`;

    return Object.values(doc.days)
      .filter((rec) => {
        if (isDayRecordEmpty(rec)) return false;
        if (listScope === 'month' && !rec.date.startsWith(monthPrefix)) return false;
        if (listScope === 'year' && !rec.date.startsWith(yearPrefix)) return false;
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((rec) => {
        const items = rec.done.filter((it) => {
          if (listProject !== '__all__' && (it.project || '未分类') !== listProject) {
            return false;
          }
          if (listStatus !== 'all' && it.status !== listStatus) return false;
          if (q) {
            const hay = `${rec.date} ${it.project} ${it.text} ${rec.blockers || ''} ${rec.summary || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });
        if (
          items.length === 0 &&
          (listProject !== '__all__' || listStatus !== 'all' || q)
        ) {
          return null;
        }
        return { rec, items };
      })
      .filter(
        (x): x is { rec: DailyDayRecord; items: DailyDayRecord['done'] } => x !== null
      );
  }, [activeMonth, activeYear, doc.days, listProject, listQuery, listScope, listStatus]);

  const listTotals = useMemo(() => {
    let tenths = 0;
    let count = 0;
    for (const row of filteredListDays) {
      for (const it of row.items) {
        count += 1;
        if (it.hours) tenths += Math.round(it.hours * 100);
      }
    }
    return {
      days: filteredListDays.length,
      items: count,
      hours: Math.round(tenths) / 100,
    };
  }, [filteredListDays]);

  const handleSaveTitle = useCallback(() => {
    setEditingTitle(false);
    const clean = titleDraft.trim() || `${activeYear} 工作日报`;
    if (clean === doc.title) return;
    commitDoc({ ...doc, title: clean });
  }, [activeYear, commitDoc, doc, titleDraft]);

  return (
    <div className="flex-1 w-full h-full min-w-0 min-h-0 flex flex-col bg-canvas text-ink overflow-hidden">
      {/* Master Panel Header */}
      <header className="shrink-0 px-6 pt-3.5 pb-3 border-b border-hairline bg-surface/90 backdrop-blur-sm">
        <div className="max-w-6xl mx-auto space-y-3">
          {/* Row 1: Title + View Switcher + Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {editingTitle && !readOnly ? (
                <input
                  type="text"
                  autoFocus
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onBlur={handleSaveTitle}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSaveTitle();
                    if (e.key === 'Escape') {
                      setTitleDraft(doc.title);
                      setEditingTitle(false);
                    }
                  }}
                  className="px-2 py-0.5 text-[17px] font-semibold rounded-lg bg-surface border border-accent text-ink outline-none"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => !readOnly && setEditingTitle(true)}
                  className="text-[17px] font-semibold tracking-tight text-ink hover:text-accent transition-colors truncate cursor-pointer"
                  title={readOnly ? doc.title : '点击编辑标题'}
                >
                  {doc.title}
                </button>
              )}

              <span className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-subtle border border-hairline text-ink-secondary">
                <Clock className="w-3 h-3 text-accent" />
                {activeMonth}月 {monthSummary.activeDays}天 ·{' '}
                {formatHoursLabel(monthSummary.totalHours)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* 3-View Switcher: Week / Month / List */}
              <div
                role="tablist"
                aria-label="日报视图切换"
                className="inline-flex items-center rounded-lg bg-subtle border border-hairline p-0.5 text-xs"
              >
                {(
                  [
                    { id: 'week', label: '周视图' },
                    { id: 'month', label: '月视图' },
                    { id: 'list', label: '列表视图' },
                  ] as const
                ).map((tab) => {
                  const active = viewMode === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setViewMode(tab.id)}
                      className={`px-3 py-1 rounded-md transition-all cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-surface text-ink font-medium shadow-2xs'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => selectDateAndSyncCalendar(todayStr)}
                className="h-8 px-2.5 text-xs rounded-lg bg-surface border border-hairline text-ink-secondary hover:text-accent hover:border-accent/50 transition-colors cursor-pointer"
              >
                今天
              </button>

              <button
                type="button"
                onClick={() =>
                  viewMode === 'week'
                    ? handleCopyWeekReport('project')
                    : handleCopyDayReport(selectedDate)
                }
                className="h-8 inline-flex items-center gap-1.5 px-2.5 text-xs rounded-lg bg-surface border border-hairline text-ink-secondary hover:text-ink hover:bg-hover transition-colors cursor-pointer"
                title={viewMode === 'week' ? '复制本周周报' : '复制选中日日报'}
              >
                <Copy className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">
                  {viewMode === 'week' ? '复制周报' : '复制日报'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleExportCurrentRangeMarkdown}
                className="h-8 inline-flex items-center gap-1 px-2.5 text-xs rounded-lg bg-surface border border-hairline text-ink-secondary hover:text-ink hover:bg-hover transition-colors cursor-pointer"
                title="生成 Markdown 汇报文档"
              >
                <FileText className="w-3.5 h-3.5" />
                <span className="hidden md:inline">汇总</span>
              </button>

              <button
                type="button"
                onClick={handleExportCsv}
                className="h-8 inline-flex items-center gap-1 px-2.5 text-xs rounded-lg bg-surface border border-hairline text-ink-secondary hover:text-ink hover:bg-hover transition-colors cursor-pointer"
                title="导出 CSV 工时明细"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden md:inline">CSV</span>
              </button>

              {onSwitchToSource && (
                <button
                  type="button"
                  onClick={onSwitchToSource}
                  className="h-8 inline-flex items-center gap-1 px-2.5 text-xs rounded-lg bg-surface border border-hairline text-ink-secondary hover:text-ink hover:bg-hover transition-colors cursor-pointer"
                  title="查看 JSON 源码"
                >
                  <Code2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Row 2: Master Year & 1-12 Month Switcher Bar */}
          <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
            <div className="shrink-0 inline-flex items-center gap-0.5 rounded-lg bg-subtle border border-hairline px-1 py-0.5">
              <button
                type="button"
                onClick={() => handleSelectMonth(activeYear - 1, activeMonth)}
                className="p-1 rounded text-ink-muted hover:text-ink hover:bg-surface cursor-pointer"
                title="上一年"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="px-1.5 text-xs font-semibold font-mono text-ink">
                {activeYear}年
              </span>
              <button
                type="button"
                onClick={() => handleSelectMonth(activeYear + 1, activeMonth)}
                className="p-1 rounded text-ink-muted hover:text-ink hover:bg-surface cursor-pointer"
                title="下一年"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-1 flex-1 min-w-0">
              {monthBadges.map((mb) => {
                const isSelected = mb.month === activeMonth;
                const hasData = mb.activeDays > 0;
                return (
                  <button
                    key={mb.month}
                    type="button"
                    onClick={() => handleSelectMonth(activeYear, mb.month)}
                    className={`relative flex-1 min-w-[46px] px-2 py-1 rounded-lg text-xs transition-all cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap ${
                      isSelected
                        ? 'bg-accent text-accent-fg font-medium shadow-2xs'
                        : hasData
                        ? 'bg-subtle/90 text-ink hover:bg-hover border border-hairline/80'
                        : 'text-ink-muted hover:text-ink hover:bg-subtle/60'
                    }`}
                    title={
                      hasData
                        ? `${activeYear}年${mb.month}月：记录 ${mb.activeDays} 天 · ${formatHoursLabel(mb.totalHours)}`
                        : `${activeYear}年${mb.month}月：暂无记录`
                    }
                  >
                    <span>{mb.month}月</span>
                    {hasData && (
                      <span
                        className={`text-[10px] font-mono ${
                          isSelected ? 'text-accent-fg/85' : 'text-accent'
                        }`}
                      >
                        {mb.activeDays}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {parseError && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/25 text-xs text-rose-700 dark:text-rose-300">
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span className="truncate">{parseError}</span>
              </div>
              {onSwitchToSource && (
                <button
                  type="button"
                  onClick={onSwitchToSource}
                  className="shrink-0 px-2.5 py-1 rounded-md bg-rose-500/15 hover:bg-rose-500/25 font-medium cursor-pointer"
                >
                  去源码修复
                </button>
              )}
            </div>
          )}
        </div>
      </header>

      {/* Main Content Area */}
      <div data-scroll-pane="daily" className="flex-1 min-h-0 overflow-y-auto px-6 py-5">
        <div className="max-w-6xl mx-auto">
          {/* ================= 1. WEEK VIEW ================= */}
          {viewMode === 'week' && (
            <div className="space-y-4">
              {/* Week Navigation + Summary Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => selectDateAndSyncCalendar(shiftLocalDate(selectedDate, -7))}
                    className="h-7 px-2 inline-flex items-center gap-1 rounded-lg bg-surface border border-hairline text-xs text-ink-secondary hover:text-ink hover:bg-hover cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    上周
                  </button>
                  <span className="text-sm font-semibold font-mono text-ink">
                    {weekDates[0]} ~ {weekDates[6]}
                  </span>
                  <button
                    type="button"
                    onClick={() => selectDateAndSyncCalendar(shiftLocalDate(selectedDate, 7))}
                    className="h-7 px-2 inline-flex items-center gap-1 rounded-lg bg-surface border border-hairline text-xs text-ink-secondary hover:text-ink hover:bg-hover cursor-pointer"
                  >
                    下周
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                  <span>
                    本周记录 <strong className="text-ink">{weekSummary.activeDays}</strong> 天
                  </span>
                  <span>·</span>
                  <span>
                    事项 <strong className="text-ink">{weekSummary.totalItems}</strong> 项
                  </span>
                  <span>·</span>
                  <span>
                    工时{' '}
                    <strong className="text-ink font-mono">
                      {formatHoursLabel(weekSummary.totalHours)}
                    </strong>
                  </span>
                </div>
              </div>

              {/* 7-Day Horizontal Strip Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                {weekDates.map((d) => {
                  const rec = doc.days[d];
                  const hrs = computeDayHours(rec);
                  const isSel = d === selectedDate;
                  const isToday = d === todayStr;
                  const weekend = isWeekendDate(d);
                  const pct = Math.min(
                    100,
                    Math.round((hrs / Math.max(0.5, doc.dailyTargetHours || 8)) * 100)
                  );
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() => selectDateAndSyncCalendar(d)}
                      className={`text-left rounded-xl p-3 border transition-all flex flex-col justify-between min-h-[126px] cursor-pointer ${
                        isSel
                          ? 'bg-surface border-accent ring-2 ring-accent/20 shadow-sm'
                          : weekend
                          ? 'bg-subtle/45 border-hairline/80 hover:border-strong'
                          : 'bg-surface border-hairline hover:border-strong'
                      }`}
                    >
                      <div className="space-y-1.5 w-full">
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className={`text-[11px] font-medium ${
                              isToday ? 'text-accent' : 'text-ink-muted'
                            }`}
                          >
                            {getChineseWeekday(d)}
                          </span>
                          <span
                            className={`text-xs font-mono font-semibold ${
                              isToday
                                ? 'px-1.5 py-0.2 rounded-full bg-accent text-accent-fg'
                                : 'text-ink'
                            }`}
                          >
                            {d.slice(5)}
                          </span>
                        </div>

                        {/* Item previews */}
                        <div className="space-y-1 pt-0.5">
                          {rec && rec.done.length > 0 ? (
                            <>
                              {rec.done.slice(0, 2).map((it) => (
                                <div
                                  key={it.id}
                                  className="text-[11px] text-ink-secondary truncate leading-4 flex items-center gap-1"
                                >
                                  <span
                                    className="w-1.5 h-1.5 rounded-full shrink-0"
                                    style={{
                                      backgroundColor: getProjectAccentColor(
                                        it.project,
                                        doc.projects
                                      ),
                                    }}
                                  />
                                  <span className="truncate">{it.text}</span>
                                </div>
                              ))}
                              {rec.done.length > 2 && (
                                <div className="text-[10px] text-ink-muted">
                                  +{rec.done.length - 2} 项
                                </div>
                              )}
                            </>
                          ) : (
                            <div className="text-[11px] text-ink-muted/55 italic">
                              无记录
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="pt-2 w-full space-y-1">
                        <div className="flex items-center justify-between text-[10.5px] font-mono text-ink-muted">
                          <span>{rec?.done.length || 0} 项</span>
                          <span className={hrs > 0 ? 'text-ink font-medium' : ''}>
                            {hrs > 0 ? formatHoursLabel(hrs) : '—'}
                          </span>
                        </div>
                        <div className="h-1 rounded-full bg-subtle overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              hrs >= (doc.dailyTargetHours || 8)
                                ? 'bg-emerald-500'
                                : 'bg-accent'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Week View Bottom Split: Selected Day Editor + Weekly Project Breakdown */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
                <div className="lg:col-span-2">
                  <DayEditorPanel
                    doc={doc}
                    dateStr={selectedDate}
                    knownProjects={knownProjects}
                    readOnly={readOnly}
                    onUpdateDoc={commitDoc}
                    onCopyDay={handleCopyDayReport}
                    onNotify={onNotify}
                  />
                </div>

                {/* Weekly Project Breakdown Card */}
                <aside className="rounded-2xl bg-surface border border-hairline p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-semibold text-ink">本周项目分布</h4>
                    <button
                      type="button"
                      onClick={() => handleCopyWeekReport('project')}
                      className="text-[11px] text-accent hover:underline cursor-pointer"
                    >
                      复制周报
                    </button>
                  </div>
                  {weekSummary.byProject.length === 0 ? (
                    <p className="text-xs text-ink-muted py-4 text-center">
                      本周还没有记录任何事项
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {weekSummary.byProject.map((p) => {
                        const color = getProjectAccentColor(p.project, doc.projects);
                        return (
                          <div key={p.project} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-medium text-ink truncate">
                                {p.project}
                              </span>
                              <span className="font-mono text-[11px] text-ink-muted shrink-0">
                                {p.hours > 0 ? `${formatHoursLabel(p.hours)} · ` : ''}
                                {p.totalCount}项 ({p.percent}%)
                              </span>
                            </div>
                            <div className="h-1.5 rounded-full bg-subtle overflow-hidden">
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${Math.max(4, p.percent)}%`,
                                  backgroundColor: color,
                                }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </aside>
              </div>
            </div>
          )}

          {/* ================= 2. MONTH VIEW ================= */}
          {viewMode === 'month' && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
              {/* Left: Full Month Calendar Grid */}
              <div className="xl:col-span-7 space-y-3">
                <div className="rounded-2xl bg-surface border border-hairline overflow-hidden shadow-[0_1px_3px_rgba(0,0,0,0.03)]">
                  <div className="grid grid-cols-7 border-b border-hairline bg-subtle/50">
                    {WEEKDAY_HEADERS.map((wd, idx) => (
                      <div
                        key={wd}
                        className={`py-2 text-center text-[11px] font-medium ${
                          idx >= 5 ? 'text-ink-muted/75' : 'text-ink-secondary'
                        }`}
                      >
                        周{wd}
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-7 divide-x divide-y divide-hairline/70">
                    {monthGrid.map((cell) => {
                      const isSel = cell.date === selectedDate;
                      return (
                        <button
                          key={cell.date}
                          type="button"
                          onClick={() => selectDateAndSyncCalendar(cell.date)}
                          className={`min-h-[84px] p-2 text-left flex flex-col justify-between transition-colors cursor-pointer ${
                            isSel
                              ? 'bg-accent-soft/70 ring-1 ring-inset ring-accent'
                              : !cell.inCurrentMonth
                              ? 'bg-subtle/30 opacity-45 hover:opacity-75'
                              : cell.isWeekend
                              ? 'bg-subtle/20 hover:bg-hover/60'
                              : 'bg-surface hover:bg-hover/60'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1 w-full">
                            <span
                              className={`text-xs font-mono ${
                                cell.isToday
                                  ? 'w-5 h-5 rounded-full bg-accent text-accent-fg inline-flex items-center justify-center font-semibold'
                                  : isSel
                                  ? 'text-accent font-semibold'
                                  : 'text-ink'
                              }`}
                            >
                              {cell.day}
                            </span>
                            {cell.hours > 0 && (
                              <span className="text-[10px] font-mono px-1 rounded bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
                                {formatHoursLabel(cell.hours)}
                              </span>
                            )}
                          </div>

                          <div className="space-y-0.5 mt-1 w-full">
                            {cell.projects.slice(0, 2).map((proj) => {
                              const color = getProjectAccentColor(proj, doc.projects);
                              return (
                                <div
                                  key={proj}
                                  className="text-[10px] truncate px-1 py-0.2 rounded"
                                  style={{
                                    color,
                                    backgroundColor: `${color}15`,
                                  }}
                                >
                                  {proj}
                                </div>
                              );
                            })}
                            {cell.itemCount > 0 && cell.projects.length === 0 && (
                              <div className="text-[10px] text-ink-muted truncate">
                                {cell.itemCount} 条记录
                              </div>
                            )}
                            {cell.projects.length > 2 && (
                              <div className="text-[9.5px] text-ink-muted">
                                +{cell.projects.length - 2}
                              </div>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Month Project Hours Summary Card */}
                <div className="rounded-2xl bg-surface border border-hairline p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-semibold text-ink">
                      {activeYear}年{activeMonth}月 项目工时统计
                    </h4>
                    <span className="text-[11px] font-mono text-ink-muted">
                      共 {monthSummary.activeDays} 天 · {monthSummary.totalItems} 项 ·{' '}
                      {formatHoursLabel(monthSummary.totalHours)}
                    </span>
                  </div>
                  {monthSummary.byProject.length === 0 ? (
                    <p className="text-xs text-ink-muted py-3 text-center">
                      本月暂无记录，点击上方任意日期即可开始填写
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {monthSummary.byProject.map((p) => {
                        const color = getProjectAccentColor(p.project, doc.projects);
                        return (
                          <div key={p.project} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-medium text-ink truncate">
                                {p.project}
                              </span>
                              <span className="font-mono text-[11px] text-ink-muted shrink-0">
                                {p.hours > 0 ? `${formatHoursLabel(p.hours)} · ` : ''}
                                {p.totalCount}项 ({p.percent}%)
                              </span>
                            </div>
                            <div className="h-1.5 rounded-full bg-subtle overflow-hidden">
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${Math.max(4, p.percent)}%`,
                                  backgroundColor: color,
                                }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Right: Selected Day Editor */}
              <div className="xl:col-span-5">
                <DayEditorPanel
                  doc={doc}
                  dateStr={selectedDate}
                  knownProjects={knownProjects}
                  readOnly={readOnly}
                  onUpdateDoc={commitDoc}
                  onCopyDay={handleCopyDayReport}
                  onNotify={onNotify}
                />
              </div>
            </div>
          )}

          {/* ================= 3. LIST VIEW ================= */}
          {viewMode === 'list' && (
            <div className="space-y-4">
              {/* List Filter Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 p-3 rounded-xl bg-surface border border-hairline">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex rounded-lg bg-subtle border border-hairline p-0.5 text-xs">
                    {(
                      [
                        { id: 'month', label: `${activeMonth}月` },
                        { id: 'year', label: `${activeYear}全年` },
                        { id: 'all', label: '全部' },
                      ] as const
                    ).map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setListScope(s.id)}
                        className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors ${
                          listScope === s.id
                            ? 'bg-surface text-ink font-medium shadow-2xs'
                            : 'text-ink-muted hover:text-ink'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>

                  <select
                    value={listProject}
                    onChange={(e) => setListProject(e.target.value)}
                    className="h-7 px-2 text-xs rounded-lg bg-subtle border border-hairline text-ink outline-none focus:border-accent cursor-pointer"
                  >
                    <option value="__all__">全部项目</option>
                    {knownProjects.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                    <option value="未分类">未分类</option>
                  </select>

                  <select
                    value={listStatus}
                    onChange={(e) =>
                      setListStatus(e.target.value as 'all' | 'done' | 'wip')
                    }
                    className="h-7 px-2 text-xs rounded-lg bg-subtle border border-hairline text-ink outline-none focus:border-accent cursor-pointer"
                  >
                    <option value="all">全部状态</option>
                    <option value="done">已完成</option>
                    <option value="wip">进行中</option>
                  </select>

                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={listQuery}
                      onChange={(e) => setListQuery(e.target.value)}
                      placeholder="搜索事项 / 项目…"
                      className="w-40 sm:w-48 h-7 pl-8 pr-6 text-xs rounded-lg bg-subtle/70 border border-hairline text-ink placeholder:text-ink-muted/70 outline-none focus:bg-surface focus:border-accent"
                    />
                    {listQuery && (
                      <button
                        type="button"
                        onClick={() => setListQuery('')}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 text-xs text-ink-muted">
                  <span className="font-mono">
                    {listTotals.days}天 · {listTotals.items}项 ·{' '}
                    {formatHoursLabel(listTotals.hours)}
                  </span>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => {
                        selectDateAndSyncCalendar(todayStr);
                        setViewMode('week');
                      }}
                      className="h-7 inline-flex items-center gap-1 px-2.5 rounded-lg text-xs font-medium bg-accent text-accent-fg hover:opacity-90 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      记今天
                    </button>
                  )}
                </div>
              </div>

              {/* Chronological Day Cards */}
              {filteredListDays.length === 0 ? (
                <div className="py-16 text-center rounded-2xl border border-dashed border-strong bg-surface/60">
                  <List className="w-8 h-8 mx-auto text-ink-muted/60 mb-2.5" />
                  <p className="text-sm font-medium text-ink">当前筛选条件下暂无日报记录</p>
                  <p className="text-xs text-ink-muted mt-1">
                    可切换顶部月份或点击「记今天」快速开始记录。
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredListDays.map(({ rec, items }) => {
                    const dayHours = computeDayHours(rec);
                    return (
                      <article
                        key={rec.date}
                        className="rounded-xl bg-surface border border-hairline overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
                      >
                        <div className="px-4 py-2.5 border-b border-hairline/70 bg-subtle/40 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold font-mono text-ink">
                              {rec.date}
                            </span>
                            <span className="text-xs text-ink-muted">
                              {getChineseWeekday(rec.date)}
                            </span>
                            {rec.date === todayStr && (
                              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-accent-soft text-accent">
                                今天
                              </span>
                            )}
                            {dayHours > 0 && (
                              <span className="px-2 py-0.5 rounded-full text-[10.5px] font-mono bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
                                {formatHoursLabel(dayHours)}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleCopyDayReport(rec.date)}
                              className="px-2 py-1 rounded-md text-[11px] text-ink-muted hover:text-ink hover:bg-hover inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Copy className="w-3 h-3" />
                              复制
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                selectDateAndSyncCalendar(rec.date);
                                setViewMode('week');
                              }}
                              className="px-2 py-1 rounded-md text-[11px] text-accent hover:bg-accent-soft inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Table className="w-3 h-3" />
                              编辑
                            </button>
                          </div>
                        </div>

                        <div className="px-4 py-3 space-y-2">
                          <div className="space-y-1.5">
                            {items.map((it) => {
                              const color = getProjectAccentColor(it.project, doc.projects);
                              return (
                                <div
                                  key={it.id}
                                  className="flex items-center gap-2 text-xs"
                                >
                                  <button
                                    type="button"
                                    disabled={readOnly}
                                    onClick={() =>
                                      commitDoc(
                                        upsertDayRecord(doc, rec.date, (cur) => ({
                                          ...cur,
                                          done: cur.done.map((x) =>
                                            x.id === it.id
                                              ? {
                                                  ...x,
                                                  status: x.status === 'done' ? 'wip' : 'done',
                                                }
                                              : x
                                          ),
                                        }))
                                      )
                                    }
                                    className={`w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 cursor-pointer ${
                                      it.status === 'done'
                                        ? 'bg-emerald-500 border-emerald-500 text-white'
                                        : 'border-amber-500/70 bg-amber-500/10'
                                    }`}
                                  >
                                    {it.status === 'done' ? (
                                      <Check className="w-2.5 h-2.5" />
                                    ) : (
                                      <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                                    )}
                                  </button>
                                  {it.project && (
                                    <span
                                      className="shrink-0 px-1.5 py-0.2 rounded text-[10.5px] font-medium border"
                                      style={{
                                        color,
                                        backgroundColor: `${color}14`,
                                        borderColor: `${color}33`,
                                      }}
                                    >
                                      {it.project}
                                    </span>
                                  )}
                                  <span className="flex-1 min-w-0 text-ink break-words">
                                    {it.text}
                                  </span>
                                  {it.hours && (
                                    <span className="shrink-0 font-mono text-[11px] text-ink-muted">
                                      {formatHoursLabel(it.hours)}
                                    </span>
                                  )}
                                </div>
                              );
                            })}
                          </div>

                          {rec.plans.length > 0 && (
                            <div className="pt-2 border-t border-hairline/50 text-[11.5px] text-ink-secondary">
                              <span className="font-medium text-ink-muted mr-1.5">
                                明日计划:
                              </span>
                              {rec.plans.map((p) => p.text).join('；')}
                            </div>
                          )}

                          {rec.blockers && (
                            <div className="text-[11.5px] text-rose-600 dark:text-rose-400">
                              <span className="font-medium mr-1.5">阻塞:</span>
                              {rec.blockers}
                            </div>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default DailyReportViewer;

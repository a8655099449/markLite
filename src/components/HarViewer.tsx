import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Code2,
  Copy,
  FileText,
  Globe,
  Search,
  X,
} from './ThemedIcons';
import {
  formatHarBytes,
  harArchiveToMarkdown,
  harEntryToCurl,
  parseHarContent,
  type HarEntryItem,
  type HarResourceType,
} from '../utils/harParser';

export interface HarViewerProps {
  docId: string;
  title: string;
  content: string;
  onSwitchToSource?: () => void;
  onConvertToMarkdown?: (markdown: string, suggestedTitle: string) => void;
  onNotify?: (message: string) => void;
}

type HarFilterScope = 'all' | 'xhr' | 'doc' | 'assets' | 'image' | 'error';
type HarDetailTab = 'overview' | 'request' | 'response';

function statusBadgeClass(status: number): string {
  if (status >= 200 && status < 300) {
    return 'text-emerald-600 dark:text-emerald-400';
  }
  if (status >= 300 && status < 400) {
    return 'text-sky-600 dark:text-sky-400';
  }
  if (status >= 400 || status === 0) {
    return 'text-rose-600 dark:text-rose-400 font-semibold';
  }
  return 'text-ink-muted';
}

function methodTextClass(method: string): string {
  switch (method) {
    case 'GET':
      return 'text-emerald-600 dark:text-emerald-400';
    case 'POST':
      return 'text-sky-600 dark:text-sky-400';
    case 'PATCH':
      return 'text-violet-600 dark:text-violet-400';
    case 'PUT':
      return 'text-amber-600 dark:text-amber-400';
    case 'DELETE':
      return 'text-rose-600 dark:text-rose-400';
    default:
      return 'text-ink-secondary';
  }
}

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

const MAX_RENDERED_HAR_ROWS = 400;

export const HarViewer: React.FC<HarViewerProps> = React.memo(
  ({
    title,
    content,
    onSwitchToSource,
    onConvertToMarkdown,
    onNotify,
  }) => {
    const archive = useMemo(() => parseHarContent(content), [content]);
    const [searchQuery, setSearchQuery] = useState('');
    const [scope, setScope] = useState<HarFilterScope>('all');
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [detailTab, setDetailTab] = useState<HarDetailTab>('response');
    const [copiedKey, setCopiedKey] = useState<string | null>(null);

    const filteredEntries = useMemo(() => {
      const q = searchQuery.trim().toLowerCase();
      return archive.entries.filter((entry) => {
        if (scope === 'xhr' && entry.resourceType !== 'xhr') return false;
        if (scope === 'doc' && entry.resourceType !== 'doc') return false;
        if (
          scope === 'assets' &&
          entry.resourceType !== 'script' &&
          entry.resourceType !== 'style' &&
          entry.resourceType !== 'font'
        ) {
          return false;
        }
        if (scope === 'image' && entry.resourceType !== 'image') return false;
        if (scope === 'error' && entry.status > 0 && entry.status < 400) {
          return false;
        }
        if (!q) return true;
        return (
          entry.url.toLowerCase().includes(q) ||
          entry.method.toLowerCase().includes(q) ||
          String(entry.status).includes(q) ||
          entry.mimeType.toLowerCase().includes(q) ||
          (entry.requestBody && entry.requestBody.toLowerCase().includes(q)) ||
          (entry.responseBody &&
            entry.responseBody.length < 200000 &&
            entry.responseBody.toLowerCase().includes(q))
        );
      });
    }, [archive.entries, scope, searchQuery]);

    const selectedEntry: HarEntryItem | null = useMemo(() => {
      if (filteredEntries.length === 0) return null;
      return (
        filteredEntries.find((e) => e.id === selectedId) || filteredEntries[0]
      );
    }, [filteredEntries, selectedId]);

    const doCopy = async (text: string, key: string, toastMsg: string) => {
      const ok = await copyTextSafe(text);
      if (!ok) return;
      setCopiedKey(key);
      onNotify?.(toastMsg);
      window.setTimeout(() => {
        setCopiedKey((cur) => (cur === key ? null : cur));
      }, 1400);
    };

    if (archive.parseError) {
      return (
        <div className="flex-1 flex items-center justify-center bg-canvas p-6">
          <div className="max-w-md w-full rounded-xl border border-hairline bg-surface p-6 text-center space-y-3">
            <div className="mx-auto w-10 h-10 rounded-full bg-rose-500/10 text-rose-500 flex items-center justify-center">
              <AlertCircle className="w-5 h-5" />
            </div>
            <h3 className="text-sm font-semibold text-ink">无法解析 HAR 文件</h3>
            <p className="text-xs text-ink-muted leading-relaxed">
              {archive.parseError}
            </p>
            {onSwitchToSource && (
              <button
                type="button"
                onClick={onSwitchToSource}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-hairline bg-canvas text-xs text-ink hover:bg-subtle cursor-pointer"
              >
                <Code2 className="w-3.5 h-3.5" />
                <span>切换到源码模式查看</span>
              </button>
            )}
          </div>
        </div>
      );
    }

    const timelineMax = Math.max(1, archive.totalDurationMs);

    const resourceTypeLabel = (rt: HarResourceType): string => {
      switch (rt) {
        case 'xhr':
          return 'XHR/API';
        case 'doc':
          return 'Doc';
        case 'script':
          return 'JS';
        case 'style':
          return 'CSS';
        case 'image':
          return 'Img';
        case 'font':
          return 'Font';
        default:
          return 'Other';
      }
    };

    return (
      <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-canvas text-ink overflow-hidden">
        {/* Top Control & Summary Bar */}
        <div className="px-4 py-2.5 border-b border-hairline bg-surface/65 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2.5 flex-wrap min-w-0">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="过滤 URL / Method / 状态码 / 内容…"
                aria-label="过滤 HAR 请求"
                className="h-7 w-56 pl-8 pr-6 rounded-lg border border-hairline bg-canvas text-xs text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="清空过滤"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="inline-flex items-center gap-0.5 rounded-lg bg-subtle p-0.5 text-[11px]">
              {(
                [
                  { id: 'all', label: `全部 ${archive.entries.length}` },
                  { id: 'xhr', label: 'XHR/API' },
                  { id: 'doc', label: '文档' },
                  { id: 'assets', label: 'JS/CSS' },
                  { id: 'image', label: '图片' },
                  {
                    id: 'error',
                    label:
                      archive.errorCount > 0
                        ? `异常 ${archive.errorCount}`
                        : '异常',
                  },
                ] as const
              ).map((tab) => {
                const active = scope === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setScope(tab.id)}
                    className={`px-2 py-0.5 rounded-md transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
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
          </div>

          <div className="flex items-center gap-2 text-[11px] text-ink-muted tabular-nums shrink-0">
            <span className="hidden md:inline">
              {formatHarBytes(archive.totalSize)} · {archive.totalDurationMs} ms
            </span>
            {onConvertToMarkdown && (
              <button
                type="button"
                onClick={() =>
                  onConvertToMarkdown(
                    harArchiveToMarkdown(archive, title || 'HAR 抓包分析'),
                    `${title || 'HAR'} 抓包报告`
                  )
                }
                className="h-7 px-2.5 rounded-lg border border-hairline bg-surface hover:bg-subtle text-xs text-ink inline-flex items-center gap-1 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-ink-muted" />
                <span>导出报告</span>
              </button>
            )}
            {onSwitchToSource && (
              <button
                type="button"
                onClick={onSwitchToSource}
                className="h-7 px-2.5 rounded-lg border border-hairline bg-surface hover:bg-subtle text-xs text-ink inline-flex items-center gap-1 cursor-pointer"
              >
                <Code2 className="w-3.5 h-3.5 text-ink-muted" />
                <span>源码</span>
              </button>
            )}
          </div>
        </div>

        {/* Main Split Pane: Request List (Left) + Inspector (Right) */}
        <div className="flex-1 min-w-0 min-h-0 flex overflow-hidden">
          {/* Left Request Waterfall List */}
          <aside className="w-[44%] min-w-[280px] max-w-[560px] border-r border-hairline bg-surface/40 flex flex-col min-h-0">
            <div className="px-3 py-1.5 border-b border-hairline/70 text-[10px] text-ink-muted flex items-center justify-between tabular-nums">
              <span>
                显示 {Math.min(filteredEntries.length, MAX_RENDERED_HAR_ROWS)} /{' '}
                {filteredEntries.length} 条请求
              </span>
              <span>{archive.creator}</span>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-hairline/50">
              {filteredEntries.length === 0 ? (
                <div className="py-12 text-center text-xs text-ink-muted">
                  当前过滤条件下没有匹配的请求
                </div>
              ) : (
                filteredEntries.slice(0, MAX_RENDERED_HAR_ROWS).map((entry) => {
                  const isSelected = selectedEntry?.id === entry.id;
                  const barLeft = Math.min(
                    96,
                    (entry.startOffsetMs / timelineMax) * 100
                  );
                  const barWidth = Math.max(
                    2,
                    Math.min(100 - barLeft, (entry.timeMs / timelineMax) * 100)
                  );
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => setSelectedId(entry.id)}
                      className={`w-full px-3 py-2 text-left transition-colors cursor-pointer space-y-1 ${
                        isSelected
                          ? 'bg-accent/10 border-l-2 border-l-accent'
                          : 'hover:bg-subtle/60 border-l-2 border-l-transparent'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0 flex items-center gap-1.5 flex-1">
                          <span
                            className={`font-code text-[11px] font-semibold shrink-0 w-11 ${methodTextClass(
                              entry.method
                            )}`}
                          >
                            {entry.method}
                          </span>
                          <span
                            className={`font-code text-[11px] tabular-nums shrink-0 w-8 ${statusBadgeClass(
                              entry.status
                            )}`}
                          >
                            {entry.status || 'ERR'}
                          </span>
                          <span
                            title={entry.url}
                            className="font-code text-[11.5px] text-ink truncate flex-1"
                          >
                            {entry.pathname}
                          </span>
                        </div>
                        <span className="text-[10px] font-code text-ink-muted tabular-nums shrink-0">
                          {Math.round(entry.timeMs)}ms
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[10px] text-ink-muted">
                        <span className="truncate flex-1">{entry.host || entry.url}</span>
                        <span className="shrink-0">
                          {resourceTypeLabel(entry.resourceType)} ·{' '}
                          {formatHarBytes(entry.responseSize)}
                        </span>
                      </div>

                      <div className="h-1 rounded-full bg-subtle overflow-hidden relative">
                        <div
                          className={`absolute top-0 bottom-0 rounded-full ${
                            entry.status >= 400 || entry.status === 0
                              ? 'bg-rose-500/75'
                              : 'bg-accent/65'
                          }`}
                          style={{ left: `${barLeft}%`, width: `${barWidth}%` }}
                        />
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* Right Detail Inspector */}
          <section className="flex-1 min-w-0 min-h-0 flex flex-col bg-canvas">
            {!selectedEntry ? (
              <div className="flex-1 flex items-center justify-center text-xs text-ink-muted">
                选择左侧请求查看详情
              </div>
            ) : (
              <>
                {/* Selected Request Header */}
                <div className="px-4 py-3 border-b border-hairline bg-surface/60 space-y-2 shrink-0">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`font-code text-xs font-semibold ${methodTextClass(
                            selectedEntry.method
                          )}`}
                        >
                          {selectedEntry.method}
                        </span>
                        <span
                          className={`font-code text-xs tabular-nums ${statusBadgeClass(
                            selectedEntry.status
                          )}`}
                        >
                          {selectedEntry.status || 'ERR'}{' '}
                          {selectedEntry.statusText}
                        </span>
                        <span className="text-[11px] text-ink-muted tabular-nums">
                          {Math.round(selectedEntry.timeMs)} ms ·{' '}
                          {formatHarBytes(selectedEntry.responseSize)}
                        </span>
                      </div>
                      <div className="font-code text-xs text-ink break-all select-text">
                        {selectedEntry.url}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          void doCopy(
                            selectedEntry.url,
                            'url',
                            '已复制请求 URL'
                          )
                        }
                        className="px-2 py-1 rounded-md border border-hairline bg-surface hover:bg-subtle text-[11px] text-ink inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedKey === 'url' ? (
                          <Check className="w-3 h-3 text-emerald-500" />
                        ) : (
                          <Globe className="w-3 h-3" />
                        )}
                        <span>URL</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void doCopy(
                            harEntryToCurl(selectedEntry),
                            'curl',
                            '已复制为 cURL（粘贴到 Markdown 自动展示卡片）'
                          )
                        }
                        className="px-2 py-1 rounded-md border border-hairline bg-surface hover:bg-subtle text-[11px] text-ink inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedKey === 'curl' ? (
                          <Check className="w-3 h-3 text-emerald-500" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>复制 cURL</span>
                      </button>
                    </div>
                  </div>

                  {/* Detail Tabs */}
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { id: 'response', label: '响应体与头' },
                        { id: 'request', label: '请求参数与头' },
                        { id: 'overview', label: '概览与耗时' },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setDetailTab(t.id)}
                        className={`px-2.5 py-1 rounded-md text-xs transition-colors cursor-pointer ${
                          detailTab === t.id
                            ? 'bg-accent/12 text-accent font-medium'
                            : 'text-ink-muted hover:text-ink hover:bg-subtle'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Detail Body */}
                <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
                  {detailTab === 'response' && (
                    <>
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-ink-secondary">
                            响应正文 ({selectedEntry.mimeType || 'unknown'})
                          </span>
                          {selectedEntry.responseBody && (
                            <button
                              type="button"
                              onClick={() =>
                                void doCopy(
                                  selectedEntry.responseBodyPretty ??
                                    selectedEntry.responseBody ??
                                    '',
                                  'resBody',
                                  '已复制响应内容'
                                )
                              }
                              className="px-2 py-0.5 rounded border border-hairline bg-surface hover:bg-subtle text-[11px] text-ink-secondary hover:text-ink cursor-pointer"
                            >
                              {copiedKey === 'resBody' ? '已复制' : '复制正文'}
                            </button>
                          )}
                        </div>
                        {selectedEntry.responseBody &&
                        selectedEntry.responseEncoding === 'base64' &&
                        selectedEntry.mimeType.startsWith('image/') ? (
                          <div className="p-4 rounded-xl border border-hairline bg-surface flex justify-center">
                            <img
                              src={`data:${selectedEntry.mimeType};base64,${selectedEntry.responseBody}`}
                              alt={selectedEntry.pathname}
                              className="max-w-full max-h-72 object-contain rounded"
                            />
                          </div>
                        ) : selectedEntry.responseBody ? (
                          <pre className="m-0 p-3 rounded-xl border border-code-border bg-code-bg font-code text-[11.5px] leading-relaxed text-ink overflow-x-auto max-h-[420px]">
                            {(
                              selectedEntry.responseBodyPretty ??
                              selectedEntry.responseBody
                            ).slice(0, 200000)}
                          </pre>
                        ) : (
                          <div className="p-4 rounded-xl border border-dashed border-hairline text-ink-muted text-center">
                            该响应无文本正文内容
                          </div>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <div className="text-[11px] font-semibold text-ink-secondary">
                          Response Headers ({selectedEntry.responseHeaders.length})
                        </div>
                        <div className="rounded-xl border border-hairline bg-surface divide-y divide-hairline/70">
                          {selectedEntry.responseHeaders.map((h, idx) => (
                            <div
                              key={`${h.name}-${idx}`}
                              className="px-3 py-1.5 flex items-start gap-3 font-code text-[11px]"
                            >
                              <span className="w-40 shrink-0 text-ink-secondary font-medium break-all">
                                {h.name}
                              </span>
                              <span className="flex-1 text-ink break-all">
                                {h.value}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </>
                  )}

                  {detailTab === 'request' && (
                    <>
                      {selectedEntry.queryString.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-semibold text-ink-secondary">
                            Query Parameters ({selectedEntry.queryString.length})
                          </div>
                          <div className="rounded-xl border border-hairline bg-surface divide-y divide-hairline/70">
                            {selectedEntry.queryString.map((q, idx) => (
                              <div
                                key={`${q.name}-${idx}`}
                                className="px-3 py-1.5 flex items-start gap-3 font-code text-[11px]"
                              >
                                <span className="w-36 shrink-0 text-ink-secondary font-medium break-all">
                                  {q.name}
                                </span>
                                <span className="flex-1 text-ink break-all">
                                  {q.value}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {selectedEntry.requestBody && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-semibold text-ink-secondary">
                              Request Body
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                void doCopy(
                                  selectedEntry.requestBodyPretty ??
                                    selectedEntry.requestBody ??
                                    '',
                                  'reqBody',
                                  '已复制请求 Body'
                                )
                              }
                              className="px-2 py-0.5 rounded border border-hairline bg-surface hover:bg-subtle text-[11px] text-ink-secondary hover:text-ink cursor-pointer"
                            >
                              {copiedKey === 'reqBody' ? '已复制' : '复制 Body'}
                            </button>
                          </div>
                          <pre className="m-0 p-3 rounded-xl border border-code-border bg-code-bg font-code text-[11.5px] leading-relaxed text-ink overflow-x-auto max-h-80">
                            {selectedEntry.requestBodyPretty ??
                              selectedEntry.requestBody}
                          </pre>
                        </div>
                      )}

                      <div className="space-y-1.5">
                        <div className="text-[11px] font-semibold text-ink-secondary">
                          Request Headers ({selectedEntry.requestHeaders.length})
                        </div>
                        <div className="rounded-xl border border-hairline bg-surface divide-y divide-hairline/70">
                          {selectedEntry.requestHeaders.map((h, idx) => (
                            <div
                              key={`${h.name}-${idx}`}
                              className="px-3 py-1.5 flex items-start gap-3 font-code text-[11px]"
                            >
                              <span className="w-40 shrink-0 text-ink-secondary font-medium break-all">
                                {h.name}
                              </span>
                              <span className="flex-1 text-ink break-all">
                                {h.value}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </>
                  )}

                  {detailTab === 'overview' && (
                    <>
                      <div className="rounded-xl border border-hairline bg-surface divide-y divide-hairline/70">
                        {[
                          { label: '协议版本', value: selectedEntry.httpVersion },
                          {
                            label: '远端地址',
                            value: selectedEntry.serverIPAddress || '—',
                          },
                          {
                            label: '开始时间',
                            value: selectedEntry.startedDateTime || '—',
                          },
                          {
                            label: '相对起点',
                            value: `+${Math.round(selectedEntry.startOffsetMs)} ms`,
                          },
                          {
                            label: 'MIME 类型',
                            value: selectedEntry.mimeType || '—',
                          },
                        ].map((row) => (
                          <div
                            key={row.label}
                            className="px-3 py-2 flex items-center justify-between gap-3"
                          >
                            <span className="text-ink-muted">{row.label}</span>
                            <span className="font-code text-ink">{row.value}</span>
                          </div>
                        ))}
                      </div>

                      <div className="rounded-xl border border-hairline bg-surface p-3.5 space-y-2.5">
                        <div className="text-[11px] font-semibold text-ink-secondary">
                          耗时分解（总计 {Math.round(selectedEntry.timeMs)} ms）
                        </div>
                        {(
                          [
                            ['Blocked 排队', selectedEntry.timings.blocked, 'bg-slate-400'],
                            ['DNS 解析', selectedEntry.timings.dns, 'bg-teal-500'],
                            ['TCP 连接', selectedEntry.timings.connect, 'bg-amber-500'],
                            ['SSL/TLS', selectedEntry.timings.ssl, 'bg-violet-500'],
                            ['发送请求', selectedEntry.timings.send, 'bg-sky-500'],
                            ['等待首包 (TTFB)', selectedEntry.timings.wait, 'bg-emerald-500'],
                            ['下载响应', selectedEntry.timings.receive, 'bg-blue-500'],
                          ] as const
                        ).map(([label, ms, color]) => {
                          const pct =
                            selectedEntry.timeMs > 0
                              ? Math.min(100, (ms / selectedEntry.timeMs) * 100)
                              : 0;
                          return (
                            <div key={label} className="space-y-1">
                              <div className="flex items-center justify-between text-[11px] tabular-nums">
                                <span className="text-ink-secondary">{label}</span>
                                <span className="font-code text-ink">
                                  {ms.toFixed(1)} ms
                                </span>
                              </div>
                              <div className="h-1.5 rounded-full bg-subtle overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${color}`}
                                  style={{ width: `${Math.max(ms > 0 ? 2 : 0, pct)}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>
              </>
            )}
          </section>
        </div>
      </div>
    );
  }
);

HarViewer.displayName = 'HarViewer';
export default HarViewer;

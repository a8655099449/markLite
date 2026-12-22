import React, { useMemo, useState } from 'react';
import { Check, Code2, Copy, Globe, Lock } from './ThemedIcons';
import { parseCurlCommand, type ParsedCurlRequest } from '../utils/curlParser';

export interface CurlCardBlockProps {
  code: string;
  onEditRaw?: () => void;
}

type CurlTabId = 'body' | 'headers' | 'query' | 'cookies' | 'raw';

function methodBadgeStyle(method: string): string {
  switch (method.toUpperCase()) {
    case 'GET':
      return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/25';
    case 'POST':
      return 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/25';
    case 'PATCH':
      return 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/25';
    case 'PUT':
      return 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/25';
    case 'DELETE':
      return 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/25';
    default:
      return 'bg-subtle text-ink-secondary border-hairline';
  }
}

async function copySafe(text: string): Promise<boolean> {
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

export const CurlCardBlock: React.FC<CurlCardBlockProps> = ({
  code,
  onEditRaw,
}) => {
  const parsed: ParsedCurlRequest | null = useMemo(
    () => parseCurlCommand(code),
    [code]
  );

  const defaultTab: CurlTabId = useMemo(() => {
    if (!parsed) return 'raw';
    if (parsed.body) return 'body';
    if (parsed.queryParams.length > 0) return 'query';
    if (parsed.headers.length > 0) return 'headers';
    if (parsed.cookies.length > 0) return 'cookies';
    return 'raw';
  }, [parsed]);

  const [activeTab, setActiveTab] = useState<CurlTabId>(defaultTab);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  if (!parsed) return null;

  const doCopy = async (text: string, key: string) => {
    const ok = await copySafe(text);
    if (!ok) return;
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((cur) => (cur === key ? null : cur));
    }, 1400);
  };

  const tabs: Array<{ id: CurlTabId; label: string; count?: number }> = [];
  if (parsed.body !== null) {
    tabs.push({
      id: 'body',
      label: parsed.bodyJsonPretty ? 'Body (JSON)' : 'Body',
    });
  }
  if (parsed.queryParams.length > 0) {
    tabs.push({ id: 'query', label: 'Query', count: parsed.queryParams.length });
  }
  if (parsed.headers.length > 0) {
    tabs.push({ id: 'headers', label: 'Headers', count: parsed.headers.length });
  }
  if (parsed.cookies.length > 0) {
    tabs.push({ id: 'cookies', label: 'Cookies', count: parsed.cookies.length });
  }
  tabs.push({ id: 'raw', label: 'Raw cURL' });

  const resolvedTab = tabs.some((t) => t.id === activeTab)
    ? activeTab
    : tabs[0].id;

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="my-4 rounded-xl border border-hairline bg-surface shadow-2xs overflow-hidden not-prose"
    >
      {/* Top Request Line */}
      <div className="px-3.5 py-2.5 bg-canvas/65 border-b border-hairline flex items-center justify-between gap-2.5 flex-wrap">
        <div className="min-w-0 flex items-center gap-2 flex-1">
          <span
            className={`px-2 py-0.5 rounded-md border text-[11px] font-code font-semibold tracking-wide shrink-0 ${methodBadgeStyle(
              parsed.method
            )}`}
          >
            {parsed.method}
          </span>
          <div className="min-w-0 flex-1 flex items-center gap-1.5 font-code text-xs">
            {parsed.origin && (
              <span className="text-ink-muted shrink-0 hidden sm:inline">
                {parsed.origin}
              </span>
            )}
            <span
              title={parsed.url}
              className="text-ink font-medium truncate"
            >
              {parsed.origin ? parsed.pathname : parsed.url}
            </span>
          </div>
        </div>

        <div className="no-print flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => void doCopy(parsed.url, 'url')}
            title="复制完整 URL"
            className="px-2 py-1 rounded-md border border-hairline bg-surface hover:bg-subtle text-[11px] text-ink-secondary hover:text-ink inline-flex items-center gap-1 transition-colors cursor-pointer"
          >
            {copiedKey === 'url' ? (
              <Check className="w-3 h-3 text-emerald-500" aria-hidden="true" />
            ) : (
              <Globe className="w-3 h-3" aria-hidden="true" />
            )}
            <span>{copiedKey === 'url' ? '已复制' : 'URL'}</span>
          </button>

          <button
            type="button"
            onClick={() => void doCopy(parsed.raw, 'curl')}
            title="复制原始 cURL 命令"
            className="px-2 py-1 rounded-md border border-hairline bg-surface hover:bg-subtle text-[11px] text-ink-secondary hover:text-ink inline-flex items-center gap-1 transition-colors cursor-pointer"
          >
            {copiedKey === 'curl' ? (
              <Check className="w-3 h-3 text-emerald-500" aria-hidden="true" />
            ) : (
              <Copy className="w-3 h-3" aria-hidden="true" />
            )}
            <span>{copiedKey === 'curl' ? '已复制' : '复制 cURL'}</span>
          </button>

          {onEditRaw && (
            <button
              type="button"
              onClick={onEditRaw}
              title="编辑源码"
              className="px-2 py-1 rounded-md border border-hairline bg-surface hover:bg-subtle text-[11px] text-ink-secondary hover:text-ink inline-flex items-center gap-1 transition-colors cursor-pointer"
            >
              <Code2 className="w-3 h-3" aria-hidden="true" />
              <span>编辑</span>
            </button>
          )}
        </div>
      </div>

      {/* Section Tabs */}
      <div className="px-3.5 py-1.5 border-b border-hairline/70 bg-surface flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 flex-wrap">
          {tabs.map((tab) => {
            const active = resolvedTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-2 py-0.5 rounded-md text-[11px] transition-colors cursor-pointer inline-flex items-center gap-1 ${
                  active
                    ? 'bg-accent/12 text-accent font-medium'
                    : 'text-ink-muted hover:text-ink hover:bg-subtle/70'
                }`}
              >
                <span>{tab.label}</span>
                {typeof tab.count === 'number' && (
                  <span className="text-[10px] opacity-75 tabular-nums">
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {parsed.contentType && (
          <span className="text-[10px] font-code text-ink-muted truncate max-w-[200px]">
            {parsed.contentType}
          </span>
        )}
      </div>

      {/* Tab Content */}
      <div className="p-3 bg-surface text-xs">
        {resolvedTab === 'body' && parsed.body !== null && (
          <div className="relative group/body">
            <button
              type="button"
              onClick={() =>
                void doCopy(parsed.bodyJsonPretty ?? parsed.body ?? '', 'body')
              }
              className="no-print absolute top-2 right-2 px-2 py-0.5 rounded border border-hairline bg-surface/95 text-[10px] text-ink-secondary hover:text-ink opacity-0 group-hover/body:opacity-100 transition-opacity cursor-pointer"
            >
              {copiedKey === 'body' ? '已复制' : '复制 Body'}
            </button>
            <pre className="m-0 p-2.5 rounded-lg bg-code-bg border border-code-border font-code text-[11.5px] leading-relaxed text-ink overflow-x-auto max-h-72">
              {parsed.bodyJsonPretty ?? parsed.body}
            </pre>
          </div>
        )}

        {resolvedTab === 'query' && (
          <div className="divide-y divide-hairline/70 max-h-60 overflow-y-auto">
            {parsed.queryParams.map((q, idx) => (
              <div
                key={`${q.name}-${idx}`}
                className="py-1.5 flex items-start gap-3 font-code text-[11.5px]"
              >
                <span className="w-36 shrink-0 text-ink-secondary font-medium break-all">
                  {q.name}
                </span>
                <span className="flex-1 text-ink break-all">{q.value}</span>
              </div>
            ))}
          </div>
        )}

        {resolvedTab === 'headers' && (
          <div className="divide-y divide-hairline/70 max-h-64 overflow-y-auto">
            {parsed.headers.map((h, idx) => (
              <div
                key={`${h.name}-${idx}`}
                className="py-1.5 flex items-start gap-3 font-code text-[11.5px]"
              >
                <span className="w-40 shrink-0 text-ink-secondary font-medium break-all inline-flex items-center gap-1">
                  {h.sensitive && (
                    <Lock
                      className="w-3 h-3 text-amber-500 shrink-0"
                      aria-hidden="true"
                    />
                  )}
                  <span>{h.name}</span>
                </span>
                <span className="flex-1 text-ink break-all">{h.value}</span>
              </div>
            ))}
          </div>
        )}

        {resolvedTab === 'cookies' && (
          <div className="divide-y divide-hairline/70 max-h-60 overflow-y-auto">
            {parsed.cookies.map((c, idx) => (
              <div
                key={`${c.name}-${idx}`}
                className="py-1.5 flex items-start gap-3 font-code text-[11.5px]"
              >
                <span className="w-44 shrink-0 text-ink-secondary font-medium break-all">
                  {c.name}
                </span>
                <span className="flex-1 text-ink break-all">{c.value}</span>
              </div>
            ))}
          </div>
        )}

        {resolvedTab === 'raw' && (
          <pre className="m-0 p-2.5 rounded-lg bg-code-bg border border-code-border font-code text-[11px] leading-relaxed text-ink-secondary overflow-x-auto max-h-72 whitespace-pre-wrap break-all">
            {parsed.raw}
          </pre>
        )}
      </div>
    </div>
  );
};

export default CurlCardBlock;

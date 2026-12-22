/**
 * Zero-dependency HTTP Archive (.har) v1.2 parser, filter, cURL exporter, and Markdown reporter.
 */

export type HarResourceType =
  | 'xhr'
  | 'doc'
  | 'script'
  | 'style'
  | 'image'
  | 'font'
  | 'other';

export interface HarNameValue {
  name: string;
  value: string;
}

export interface HarTimings {
  blocked: number;
  dns: number;
  connect: number;
  ssl: number;
  send: number;
  wait: number;
  receive: number;
}

export interface HarEntryItem {
  id: string;
  index: number;
  startedDateTime: string;
  startOffsetMs: number;
  timeMs: number;
  method: string;
  url: string;
  origin: string;
  host: string;
  pathname: string;
  status: number;
  statusText: string;
  httpVersion: string;
  serverIPAddress: string;
  mimeType: string;
  resourceType: HarResourceType;
  requestHeaders: HarNameValue[];
  requestCookies: HarNameValue[];
  queryString: HarNameValue[];
  requestBody: string | null;
  requestBodyPretty: string | null;
  requestContentType: string | null;
  responseHeaders: HarNameValue[];
  responseCookies: HarNameValue[];
  responseBody: string | null;
  responseBodyPretty: string | null;
  responseEncoding: string | null;
  responseSize: number;
  timings: HarTimings;
}

export interface ParsedHarArchive {
  version: string;
  creator: string;
  entries: HarEntryItem[];
  totalSize: number;
  totalDurationMs: number;
  errorCount: number;
  parseError: string | null;
}

function safeNum(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0;
}

function normalizePairs(raw: unknown): HarNameValue[] {
  if (!Array.isArray(raw)) return [];
  const out: HarNameValue[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const name = typeof rec.name === 'string' ? rec.name : '';
    const value =
      typeof rec.value === 'string'
        ? rec.value
        : rec.value != null
          ? String(rec.value)
          : '';
    if (name) out.push({ name, value });
  }
  return out;
}

function tryPrettyJson(raw: string | null, mimeType?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (trimmed.length > 2 * 1024 * 1024) return null;
  const looksJson =
    (mimeType && /json/i.test(mimeType)) ||
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'));
  if (!looksJson) return null;
  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2);
  } catch {
    return null;
  }
}

function classifyResourceType(
  mimeType: string,
  url: string,
  rawResourceType?: unknown
): HarResourceType {
  if (typeof rawResourceType === 'string') {
    const rt = rawResourceType.toLowerCase();
    if (rt === 'xhr' || rt === 'fetch') return 'xhr';
    if (rt === 'document') return 'doc';
    if (rt === 'script') return 'script';
    if (rt === 'stylesheet') return 'style';
    if (rt === 'image') return 'image';
    if (rt === 'font') return 'font';
  }
  const mime = mimeType.toLowerCase();
  const pathLower = url.split('?')[0].toLowerCase();
  if (mime.includes('json') || mime.includes('xml') || mime.includes('graphql')) {
    return 'xhr';
  }
  if (mime.includes('html')) return 'doc';
  if (mime.includes('javascript') || /\.(m?js|ts)$/i.test(pathLower)) return 'script';
  if (mime.includes('css') || /\.css$/i.test(pathLower)) return 'style';
  if (mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|svg|ico|avif)$/i.test(pathLower)) {
    return 'image';
  }
  if (mime.includes('font') || /\.(woff2?|ttf|otf|eot)$/i.test(pathLower)) {
    return 'font';
  }
  if (/\/api\/|\/v\d+\//i.test(pathLower)) return 'xhr';
  return 'other';
}

export function formatHarBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function parseHarContent(rawText: string): ParsedHarArchive {
  const trimmed = (rawText || '').trim();
  if (!trimmed) {
    return {
      version: '1.2',
      creator: 'Unknown',
      entries: [],
      totalSize: 0,
      totalDurationMs: 0,
      errorCount: 0,
      parseError: 'HAR 文件内容为空',
    };
  }

  try {
    const root = JSON.parse(trimmed) as Record<string, unknown>;
    const log =
      root && typeof root.log === 'object' && root.log !== null
        ? (root.log as Record<string, unknown>)
        : null;
    if (!log || !Array.isArray(log.entries)) {
      return {
        version: '1.2',
        creator: 'Unknown',
        entries: [],
        totalSize: 0,
        totalDurationMs: 0,
        errorCount: 0,
        parseError: '不是有效的 HAR 1.2 文件（缺少 log.entries 数组）',
      };
    }

    const version = typeof log.version === 'string' ? log.version : '1.2';
    const creatorObj =
      log.creator && typeof log.creator === 'object'
        ? (log.creator as Record<string, unknown>)
        : null;
    const creator = creatorObj
      ? [creatorObj.name, creatorObj.version].filter(Boolean).join(' ')
      : 'Unknown';

    const rawEntries = log.entries as unknown[];
    const timestamps = rawEntries.map((item) => {
      if (!item || typeof item !== 'object') return Number.NaN;
      const dt = (item as Record<string, unknown>).startedDateTime;
      return typeof dt === 'string' ? Date.parse(dt) : Number.NaN;
    });
    const validStarts = timestamps.filter((t) => Number.isFinite(t));
    const minStart = validStarts.length > 0 ? Math.min(...validStarts) : 0;

    const entries: HarEntryItem[] = [];
    let totalSize = 0;
    let maxEndOffset = 0;
    let errorCount = 0;

    for (let i = 0; i < rawEntries.length; i += 1) {
      const item = rawEntries[i];
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const req =
        obj.request && typeof obj.request === 'object'
          ? (obj.request as Record<string, unknown>)
          : {};
      const res =
        obj.response && typeof obj.response === 'object'
          ? (obj.response as Record<string, unknown>)
          : {};
      const content =
        res.content && typeof res.content === 'object'
          ? (res.content as Record<string, unknown>)
          : {};
      const postData =
        req.postData && typeof req.postData === 'object'
          ? (req.postData as Record<string, unknown>)
          : null;
      const rawTimings =
        obj.timings && typeof obj.timings === 'object'
          ? (obj.timings as Record<string, unknown>)
          : {};

      const url = typeof req.url === 'string' ? req.url : '';
      let origin = '';
      let host = '';
      let pathname = url || '/';
      const parsedQuery: HarNameValue[] = [];
      try {
        const u = new URL(url);
        origin = u.origin;
        host = u.host;
        pathname = u.pathname + (u.search || '');
        u.searchParams.forEach((value, name) => parsedQuery.push({ name, value }));
      } catch {
        // non-standard URL
      }

      const queryString = normalizePairs(req.queryString);
      const effectiveQuery = queryString.length > 0 ? queryString : parsedQuery;
      const requestHeaders = normalizePairs(req.headers);
      const responseHeaders = normalizePairs(res.headers);
      const requestCookies = normalizePairs(req.cookies);
      const responseCookies = normalizePairs(res.cookies);

      const method =
        typeof req.method === 'string' && req.method.trim()
          ? req.method.trim().toUpperCase()
          : 'GET';
      const status = typeof res.status === 'number' ? res.status : 0;
      const statusText = typeof res.statusText === 'string' ? res.statusText : '';
      const httpVersion =
        typeof res.httpVersion === 'string' && res.httpVersion
          ? res.httpVersion
          : typeof req.httpVersion === 'string'
            ? req.httpVersion
            : 'HTTP/1.1';
      const serverIPAddress =
        typeof obj.serverIPAddress === 'string' ? obj.serverIPAddress : '';

      const mimeType =
        typeof content.mimeType === 'string'
          ? content.mimeType
          : responseHeaders.find((h) => h.name.toLowerCase() === 'content-type')
              ?.value || '';

      const requestBody =
        postData && typeof postData.text === 'string'
          ? postData.text
          : postData && Array.isArray(postData.params) && postData.params.length > 0
            ? normalizePairs(postData.params)
                .map((p) => `${p.name}=${p.value}`)
                .join('&')
            : null;
      const requestContentType =
        (postData && typeof postData.mimeType === 'string' ? postData.mimeType : null) ||
        requestHeaders.find((h) => h.name.toLowerCase() === 'content-type')?.value ||
        null;

      const responseBody =
        typeof content.text === 'string' ? content.text : null;
      const responseEncoding =
        typeof content.encoding === 'string' ? content.encoding : null;

      const bodySize =
        typeof res.bodySize === 'number' && res.bodySize > 0
          ? res.bodySize
          : typeof content.size === 'number' && content.size > 0
            ? content.size
            : responseBody
              ? responseBody.length
              : 0;

      const timeMs = safeNum(obj.time);
      const ts = timestamps[i];
      const startOffsetMs = Number.isFinite(ts) ? Math.max(0, ts - minStart) : 0;

      totalSize += bodySize;
      if (startOffsetMs + timeMs > maxEndOffset) {
        maxEndOffset = startOffsetMs + timeMs;
      }
      if (status >= 400 || status === 0) {
        errorCount += 1;
      }

      entries.push({
        id: `har-${i}`,
        index: i + 1,
        startedDateTime:
          typeof obj.startedDateTime === 'string' ? obj.startedDateTime : '',
        startOffsetMs,
        timeMs,
        method,
        url,
        origin,
        host,
        pathname,
        status,
        statusText,
        httpVersion,
        serverIPAddress,
        mimeType,
        resourceType: classifyResourceType(mimeType, url, obj._resourceType),
        requestHeaders,
        requestCookies,
        queryString: effectiveQuery,
        requestBody,
        requestBodyPretty: tryPrettyJson(
          requestBody,
          requestContentType || undefined
        ),
        requestContentType,
        responseHeaders,
        responseCookies,
        responseBody,
        responseBodyPretty:
          responseEncoding === 'base64'
            ? null
            : tryPrettyJson(responseBody, mimeType),
        responseEncoding,
        responseSize: bodySize,
        timings: {
          blocked: safeNum(rawTimings.blocked),
          dns: safeNum(rawTimings.dns),
          connect: safeNum(rawTimings.connect),
          ssl: safeNum(rawTimings.ssl),
          send: safeNum(rawTimings.send),
          wait: safeNum(rawTimings.wait),
          receive: safeNum(rawTimings.receive),
        },
      });
    }

    return {
      version,
      creator: creator || 'Unknown',
      entries,
      totalSize,
      totalDurationMs: Math.round(maxEndOffset),
      errorCount,
      parseError: null,
    };
  } catch (err) {
    return {
      version: '1.2',
      creator: 'Unknown',
      entries: [],
      totalSize: 0,
      totalDurationMs: 0,
      errorCount: 0,
      parseError: err instanceof Error ? err.message : 'HAR JSON 解析失败',
    };
  }
}

function shellEscapeSingle(str: string): string {
  return `'${str.replace(/'/g, `'\\''`)}'`;
}

/**
 * Generates a clean copy-ready Bash cURL command for a HAR entry.
 */
export function harEntryToCurl(entry: HarEntryItem): string {
  const parts: string[] = [`curl ${shellEscapeSingle(entry.url)}`];
  if (entry.method !== 'GET') {
    parts.push(`-X ${entry.method}`);
  }
  const skipped = new Set(['content-length', 'host', 'connection', ':authority', ':method', ':path', ':scheme']);
  for (const h of entry.requestHeaders) {
    if (skipped.has(h.name.toLowerCase()) || h.name.startsWith(':')) continue;
    parts.push(`-H ${shellEscapeSingle(`${h.name}: ${h.value}`)}`);
  }
  if (entry.requestBody !== null && entry.requestBody.length > 0) {
    parts.push(`--data-raw ${shellEscapeSingle(entry.requestBody)}`);
  }
  return parts.join(' \\\n  ');
}

export function harArchiveToMarkdown(
  archive: ParsedHarArchive,
  title = 'HAR 网络抓包分析'
): string {
  const lines: string[] = [
    `# ${title}`,
    '',
    `- **HAR 版本**: ${archive.version}`,
    `- **采集工具**: ${archive.creator}`,
    `- **总请求数**: ${archive.entries.length}（异常/4xx-5xx: ${archive.errorCount}）`,
    `- **总传输体积**: ${formatHarBytes(archive.totalSize)}`,
    `- **整体时间跨度**: ${archive.totalDurationMs} ms`,
    '',
    '## 请求清单',
    '',
    '| # | Method | Status | 耗时 | 体积 | URL |',
    '| --- | --- | --- | --- | --- | --- |',
  ];

  for (const e of archive.entries.slice(0, 120)) {
    const safeUrl = e.url.replace(/\|/g, '\\|');
    lines.push(
      `| ${e.index} | \`${e.method}\` | ${e.status || 'ERR'} | ${Math.round(e.timeMs)} ms | ${formatHarBytes(e.responseSize)} | \`${safeUrl}\` |`
    );
  }
  if (archive.entries.length > 120) {
    lines.push('', `> 共 ${archive.entries.length} 条请求，已导出前 120 条摘要。`);
  }
  return `${lines.join('\n')}\n`;
}

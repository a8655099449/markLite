/**
 * Zero-dependency cURL command parser supporting:
 *  - Bash / POSIX cURL (single/double quotes, `\` line continuations, `$'...'`)
 *  - Windows CMD cURL copied from Chrome/Edge DevTools (`^"` quotes, `^` line continuations, `^\^"`, `^{`, `^$`, etc.)
 *  - PowerShell cURL (`` ` `` line continuations)
 */

export interface CurlKeyValue {
  name: string;
  value: string;
  sensitive?: boolean;
}

export interface ParsedCurlRequest {
  method: string;
  url: string;
  origin: string;
  pathname: string;
  queryParams: CurlKeyValue[];
  headers: CurlKeyValue[];
  cookies: CurlKeyValue[];
  body: string | null;
  bodyJsonPretty: string | null;
  contentType: string | null;
  raw: string;
}

const SENSITIVE_HEADER_RE = /^(authorization|cookie|set-cookie|x-api-key|x-auth-token|x-admin-token|x-access-token|token|api-key)$/i;

/**
 * Returns true if the clipboard/block text looks like a valid cURL command.
 */
export function isCurlCommandText(raw: string): boolean {
  const trimmed = (raw || '').trim().replace(/^\$\s+/, '');
  if (!/^curl(?:\.exe)?\s+/i.test(trimmed)) return false;
  return (
    /https?:\/\//i.test(trimmed) ||
    /(?:^|\s)(?:--url|-X|--request|-H|--header|-d|--data|--data-raw|--data-binary|-b|--cookie)(?:\s|$)/i.test(
      trimmed
    )
  );
}

/**
 * Wraps a pasted cURL command in a fenced ```curl Markdown code block.
 */
export function wrapCurlAsMarkdownBlock(raw: string): string {
  const cleaned = raw.replace(/\r\n/g, '\n').trim();
  const fence = cleaned.includes('```') ? '````' : '```';
  return `${fence}curl\n${cleaned}\n${fence}`;
}

function isWindowsCmdCurl(raw: string): boolean {
  return /\^"/.test(raw) || /\^\s*\r?\n/.test(raw);
}

function tokenizeCmdCurl(raw: string): string[] {
  // Join Windows CMD `^` line continuations
  const joined = raw.replace(/\^[ \t]*\r?\n[ \t]*/g, ' ').trim();
  const tokens: string[] = [];
  let cur = '';
  let inQuote = false;
  let hasToken = false;

  const flush = () => {
    if (hasToken) {
      tokens.push(cur);
      cur = '';
      hasToken = false;
    }
  };

  for (let i = 0; i < joined.length; i += 1) {
    const ch = joined[i];

    if (inQuote) {
      // Chrome CMD escaped inner quote: ^\^"
      if (
        ch === '^' &&
        joined[i + 1] === '\\' &&
        joined[i + 2] === '^' &&
        joined[i + 3] === '"'
      ) {
        cur += '"';
        i += 3;
        continue;
      }
      // Closing ^"
      if (ch === '^' && joined[i + 1] === '"') {
        inQuote = false;
        i += 1;
        continue;
      }
      // Backslash-escaped quote inside quotes
      if (ch === '\\' && joined[i + 1] === '"') {
        cur += '"';
        i += 1;
        continue;
      }
      // Caret-escaped special character inside CMD string (e.g. ^{ ^} ^$ ^( ^) ^& ^^)
      if (ch === '^' && i + 1 < joined.length) {
        cur += joined[i + 1];
        i += 1;
        continue;
      }
      if (ch === '"') {
        inQuote = false;
        continue;
      }
      cur += ch;
      continue;
    }

    // Outside quotes
    if (/\s/.test(ch)) {
      flush();
      continue;
    }
    if (ch === '^' && joined[i + 1] === '"') {
      inQuote = true;
      hasToken = true;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inQuote = true;
      hasToken = true;
      continue;
    }
    if (ch === '^' && i + 1 < joined.length) {
      cur += joined[i + 1];
      hasToken = true;
      i += 1;
      continue;
    }
    cur += ch;
    hasToken = true;
  }

  flush();
  return tokens;
}

function tokenizePosixCurl(raw: string): string[] {
  // Join POSIX `\` and PowerShell `` ` `` line continuations
  const joined = raw
    .replace(/\\[ \t]*\r?\n[ \t]*/g, ' ')
    .replace(/`[ \t]*\r?\n[ \t]*/g, ' ')
    .trim();

  const tokens: string[] = [];
  let cur = '';
  let quote: "'" | '"' | null = null;
  let isAnsiC = false;
  let hasToken = false;

  const flush = () => {
    if (hasToken) {
      tokens.push(cur);
      cur = '';
      hasToken = false;
    }
  };

  for (let i = 0; i < joined.length; i += 1) {
    const ch = joined[i];

    if (quote === "'") {
      if (isAnsiC && ch === '\\' && i + 1 < joined.length) {
        const next = joined[i + 1];
        cur +=
          next === 'n'
            ? '\n'
            : next === 'r'
              ? '\r'
              : next === 't'
                ? '\t'
                : next;
        i += 1;
        continue;
      }
      if (ch === "'") {
        quote = null;
        isAnsiC = false;
        continue;
      }
      cur += ch;
      continue;
    }

    if (quote === '"') {
      if (ch === '\\' && i + 1 < joined.length) {
        const next = joined[i + 1];
        if (next === '"' || next === '\\' || next === '$' || next === '`') {
          cur += next;
          i += 1;
          continue;
        }
      }
      if (ch === '"') {
        quote = null;
        continue;
      }
      cur += ch;
      continue;
    }

    if (/\s/.test(ch)) {
      flush();
      continue;
    }

    if (ch === '$' && joined[i + 1] === "'") {
      quote = "'";
      isAnsiC = true;
      hasToken = true;
      i += 1;
      continue;
    }

    if (ch === "'" || ch === '"') {
      quote = ch;
      hasToken = true;
      continue;
    }

    if (ch === '\\' && i + 1 < joined.length) {
      cur += joined[i + 1];
      hasToken = true;
      i += 1;
      continue;
    }

    cur += ch;
    hasToken = true;
  }

  flush();
  return tokens;
}

function parseCookieHeaderString(rawCookie: string): CurlKeyValue[] {
  const out: CurlKeyValue[] = [];
  for (const part of rawCookie.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    if (eq > 0) {
      out.push({
        name: trimmed.slice(0, eq).trim(),
        value: trimmed.slice(eq + 1).trim(),
      });
    } else {
      out.push({ name: trimmed, value: '' });
    }
  }
  return out;
}

function tryFormatJson(raw: string): string | null {
  const trimmed = raw.trim();
  if (
    !(trimmed.startsWith('{') && trimmed.endsWith('}')) &&
    !(trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    return null;
  }
  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2);
  } catch {
    return null;
  }
}

/**
 * Parses a cURL command (Bash, Windows CMD, or PowerShell) into structured HTTP fields.
 */
export function parseCurlCommand(raw: string): ParsedCurlRequest | null {
  const trimmed = (raw || '').trim().replace(/^\$\s+/, '');
  if (!isCurlCommandText(trimmed)) return null;

  const tokens = isWindowsCmdCurl(trimmed)
    ? tokenizeCmdCurl(trimmed)
    : tokenizePosixCurl(trimmed);

  if (tokens.length < 2 || !/^curl(?:\.exe)?$/i.test(tokens[0])) {
    return null;
  }

  let explicitMethod: string | null = null;
  let url = '';
  const headers: CurlKeyValue[] = [];
  const cookies: CurlKeyValue[] = [];
  const dataParts: string[] = [];
  let hasForm = false;
  let forceGet = false;

  const consumeNext = (idx: number): [string, number] => {
    if (idx + 1 < tokens.length) {
      return [tokens[idx + 1], idx + 1];
    }
    return ['', idx];
  };

  for (let i = 1; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (!tok) continue;

    if (tok === '-X' || tok === '--request') {
      const [val, nextI] = consumeNext(i);
      if (val) explicitMethod = val.toUpperCase();
      i = nextI;
      continue;
    }
    if (tok.startsWith('-X') && tok.length > 2) {
      explicitMethod = tok.slice(2).toUpperCase();
      continue;
    }
    if (tok.startsWith('--request=')) {
      explicitMethod = tok.slice('--request='.length).toUpperCase();
      continue;
    }

    if (tok === '--url') {
      const [val, nextI] = consumeNext(i);
      if (val) url = val;
      i = nextI;
      continue;
    }
    if (tok.startsWith('--url=')) {
      url = tok.slice('--url='.length);
      continue;
    }

    if (tok === '-H' || tok === '--header') {
      const [val, nextI] = consumeNext(i);
      i = nextI;
      const colon = val.indexOf(':');
      if (colon > 0) {
        const name = val.slice(0, colon).trim();
        const value = val.slice(colon + 1).trim();
        if (name.toLowerCase() === 'cookie') {
          cookies.push(...parseCookieHeaderString(value));
        } else {
          headers.push({
            name,
            value,
            sensitive: SENSITIVE_HEADER_RE.test(name),
          });
        }
      }
      continue;
    }

    if (tok === '-b' || tok === '--cookie') {
      const [val, nextI] = consumeNext(i);
      i = nextI;
      if (val) {
        cookies.push(...parseCookieHeaderString(val));
      }
      continue;
    }

    if (tok === '-A' || tok === '--user-agent') {
      const [val, nextI] = consumeNext(i);
      i = nextI;
      if (val) headers.push({ name: 'User-Agent', value: val });
      continue;
    }

    if (tok === '-e' || tok === '--referer') {
      const [val, nextI] = consumeNext(i);
      i = nextI;
      if (val) headers.push({ name: 'Referer', value: val });
      continue;
    }

    if (tok === '-u' || tok === '--user') {
      const [val, nextI] = consumeNext(i);
      i = nextI;
      if (val) headers.push({ name: 'Authorization', value: `Basic (${val})`, sensitive: true });
      continue;
    }

    if (
      tok === '-d' ||
      tok === '--data' ||
      tok === '--data-raw' ||
      tok === '--data-binary' ||
      tok === '--data-ascii' ||
      tok === '--data-urlencode'
    ) {
      const [val, nextI] = consumeNext(i);
      i = nextI;
      if (val !== '') dataParts.push(val);
      continue;
    }
    if (
      tok.startsWith('--data=') ||
      tok.startsWith('--data-raw=') ||
      tok.startsWith('--data-binary=')
    ) {
      const eq = tok.indexOf('=');
      dataParts.push(tok.slice(eq + 1));
      continue;
    }

    if (tok === '-F' || tok === '--form') {
      const [val, nextI] = consumeNext(i);
      i = nextI;
      hasForm = true;
      if (val) dataParts.push(val);
      continue;
    }

    if (tok === '-G' || tok === '--get') {
      forceGet = true;
      continue;
    }
    if (tok === '-I' || tok === '--head') {
      explicitMethod = 'HEAD';
      continue;
    }

    // Known flags taking a value we don't need to treat as URL
    if (
      tok === '-o' ||
      tok === '--output' ||
      tok === '-x' ||
      tok === '--proxy' ||
      tok === '--connect-timeout' ||
      tok === '-m' ||
      tok === '--max-time' ||
      tok === '--resolve'
    ) {
      i = consumeNext(i)[1];
      continue;
    }

    if (tok.startsWith('-')) {
      continue;
    }

    if (!url) {
      url = tok;
    }
  }

  if (!url) return null;

  const body = dataParts.length > 0 ? dataParts.join('&') : null;
  const method = explicitMethod
    ? explicitMethod
    : forceGet
      ? 'GET'
      : body !== null || hasForm
        ? 'POST'
        : 'GET';

  let origin = '';
  let pathname = url;
  const queryParams: CurlKeyValue[] = [];
  try {
    const parsed = new URL(url);
    origin = parsed.origin;
    pathname = parsed.pathname || '/';
    parsed.searchParams.forEach((value, name) => {
      queryParams.push({ name, value });
    });
  } catch {
    // Keep raw URL if not a full URL (e.g. relative/variable placeholder)
  }

  const contentType =
    headers.find((h) => h.name.toLowerCase() === 'content-type')?.value || null;
  const bodyJsonPretty = body ? tryFormatJson(body) : null;

  return {
    method,
    url,
    origin,
    pathname,
    queryParams,
    headers,
    cookies,
    body,
    bodyJsonPretty,
    contentType,
    raw: trimmed,
  };
}

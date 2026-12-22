/**
 * MarkLite Super Launcher Engine (uTools-grade zero-dependency smart recognition & dev toolkit)
 *
 * Pure TypeScript module with zero external runtime dependencies:
 * - Smart auto-recognition for pasted/typed Timestamps, JSON (+ TypeScript interface generator),
 *   JWT tokens, Base64 / URL / Unicode encodings, MD5 & SHA-256 hashes, Color values (HEX/RGB/HSL),
 *   safe recursive-descent Math & Programmer Calculator (no eval!), Byte unit conversions,
 *   Cron schedule explanation + next 5 execution times, Regex live matcher, Case naming converter,
 *   UUID v4 / Strong Password generator, Quick Todo (`todo ...`), and System commands (`port`, `ip`, `clip`).
 */

export type SuperCardCategory =
  | 'timestamp'
  | 'json'
  | 'jwt'
  | 'codec'
  | 'hash'
  | 'calc'
  | 'color'
  | 'uuid'
  | 'case'
  | 'cron'
  | 'regex'
  | 'todo'
  | 'port'
  | 'ip'
  | 'clip';

export interface SuperResultRow {
  id: string;
  label: string;
  value: string;
  copyText: string;
  insertText?: string;
  mono?: boolean;
  badge?: string;
  swatchColor?: string;
  openAsDoc?: {
    title: string;
    content: string;
  };
}

export interface SuperToolCard {
  id: string;
  category: SuperCardCategory;
  title: string;
  subtitle?: string;
  priority: number;
  rows: SuperResultRow[];
  quickTodoText?: string;
  portQuery?: number | null;
  isNativePortPanel?: boolean;
  isNativeIpPanel?: boolean;
  isClipboardPanel?: boolean;
}

export interface SuperBuiltinCatalogItem {
  id: string;
  prefix: string;
  titleZh: string;
  titleEn: string;
  descZh: string;
  descEn: string;
  sampleQuery: string;
  category: SuperCardCategory;
}

export const SUPER_BUILTIN_CATALOG: ReadonlyArray<SuperBuiltinCatalogItem> = [
  {
    id: 'tool-json',
    prefix: 'json ',
    titleZh: 'JSON 格式化 & 转 TypeScript',
    titleEn: 'JSON Formatter & TypeScript Types',
    descZh: '粘贴任意 JSON 自动美化、压缩并生成 TS 接口定义',
    descEn: 'Prettify, minify JSON and generate TypeScript interfaces',
    sampleQuery: '{"id":101,"name":"MarkLite","tags":["fast","rust"],"active":true}',
    category: 'json',
  },
  {
    id: 'tool-ts',
    prefix: 'now',
    titleZh: '时间戳 ⇄ 日期时间互转',
    titleEn: 'Unix Timestamp ⇄ Date Converter',
    descZh: '输入 now、10/13 位时间戳或日期字符串即时互转',
    descEn: 'Type now, 10/13-digit Unix timestamp, or date string',
    sampleQuery: 'now',
    category: 'timestamp',
  },
  {
    id: 'tool-calc',
    prefix: '= ',
    titleZh: '科学 / 程序员计算器 & 字节换算',
    titleEn: 'Math / Hex / Byte Calculator',
    descZh: '支持四则运算、幂运算、0x十六进制、0b二进制与 GB/MB 换算',
    descEn: 'Arithmetic, powers, 0x hex, 0b binary, and byte units',
    sampleQuery: '(1280 * 0.85) + 256',
    category: 'calc',
  },
  {
    id: 'tool-codec',
    prefix: 'b64 ',
    titleZh: 'Base64 / URL / Unicode 编解码',
    titleEn: 'Base64 / URL / Unicode Codec',
    descZh: '支持 b64、url、unicode 前缀或直接粘贴密文自动解码',
    descEn: 'Encode/decode UTF-8 Base64, URL percent, and Unicode escapes',
    sampleQuery: 'b64 MarkLite 极速工作台',
    category: 'codec',
  },
  {
    id: 'tool-hash',
    prefix: 'hash ',
    titleZh: 'MD5 / SHA-256 哈希摘要',
    titleEn: 'MD5 & SHA-256 Hash Generator',
    descZh: '本地零网络同步计算 MD5 与 SHA-256 大小写摘要',
    descEn: 'Compute local offline MD5 and SHA-256 digests instantaneously',
    sampleQuery: 'hash marklite-2026',
    category: 'hash',
  },
  {
    id: 'tool-jwt',
    prefix: 'jwt ',
    titleZh: 'JWT 令牌解码与过期校验',
    titleEn: 'JWT Token Decoder',
    descZh: '粘贴 eyJ... 令牌自动解析 Header、Payload 与过期状态',
    descEn: 'Paste eyJ... JWT to inspect Header, Payload, and expiration',
    sampleQuery:
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyXzQyIiwibmFtZSI6Ik1hcmtMaXRlIiwiaWF0IjoxNzM0NzAwMDAwfQ.signature',
    category: 'jwt',
  },
  {
    id: 'tool-color',
    prefix: '#',
    titleZh: '颜色空间互转 (HEX / RGB / HSL)',
    titleEn: 'Color Space Converter (HEX / RGB / HSL)',
    descZh: '粘贴 #3B82F6 或 rgb(...) 实时预览色块并转换格式',
    descEn: 'Convert between HEX, RGB, HSL, and CSS alpha values',
    sampleQuery: '#3B82F6',
    category: 'color',
  },
  {
    id: 'tool-case',
    prefix: 'case ',
    titleZh: '变量命名风格转换',
    titleEn: 'Variable Case Converter',
    descZh: '一键输出 camelCase、PascalCase、snake_case、CONSTANT_CASE',
    descEn: 'Convert identifiers to camelCase, snake_case, PascalCase, kebab-case',
    sampleQuery: 'case user access token',
    category: 'case',
  },
  {
    id: 'tool-uuid',
    prefix: 'uuid',
    titleZh: 'UUID v4 & 高强度随机密码',
    titleEn: 'UUID v4 & Strong Password Generator',
    descZh: '输入 uuid 或 pwd 24 生成加密级随机标识符与口令',
    descEn: 'Type uuid or pwd 24 to generate cryptographic IDs and passwords',
    sampleQuery: 'uuid',
    category: 'uuid',
  },
  {
    id: 'tool-cron',
    prefix: 'cron ',
    titleZh: 'Cron 定时表达式解析 & 执行预测',
    titleEn: 'Cron Schedule Parser & Next Runs',
    descZh: '解析 5 段 Cron 定时规则并预测未来 5 次触发时间',
    descEn: 'Explain 5-field Cron expressions and list next 5 trigger times',
    sampleQuery: 'cron */15 9-18 * * 1-5',
    category: 'cron',
  },
  {
    id: 'tool-todo',
    prefix: 'todo ',
    titleZh: '随手记待办 (直达 .todo 清单)',
    titleEn: 'Quick Todo Capture (.todo)',
    descZh: '输入 todo + 任务内容回车，直接追加进你的 .todo 待办清单',
    descEn: 'Type todo + task and press Enter to append directly to .todo',
    sampleQuery: 'todo 核对发版配置 #研发 !高优 @今天',
    category: 'todo',
  },
  {
    id: 'tool-port',
    prefix: 'port ',
    titleZh: '本机端口占用查询与进程释放',
    titleEn: 'Port Inspector & Process Kill',
    descZh: '输入 port 或 port 3000 秒查监听进程 PID 并支持一键结束',
    descEn: 'Inspect listening TCP ports, PIDs, and terminate stuck processes',
    sampleQuery: 'port 3000',
    category: 'port',
  },
  {
    id: 'tool-ip',
    prefix: 'ip',
    titleZh: '本机局域网 IP 与网络环境',
    titleEn: 'Local LAN IP & Network Info',
    descZh: '查看本机局域网 IPv4 / IPv6、主机名与网卡地址并一键复制',
    descEn: 'Inspect local LAN IPv4/IPv6 addresses, hostname, and interfaces',
    sampleQuery: 'ip',
    category: 'ip',
  },
  {
    id: 'tool-clip',
    prefix: 'clip',
    titleZh: '剪贴板历史管家',
    titleEn: 'Clipboard History Manager',
    descZh: '搜索最近复制过的文本、代码与图片，支持收藏固定与回车复制',
    descEn: 'Search recent copied text, code, and images with pin & 1-click copy',
    sampleQuery: 'clip',
    category: 'clip',
  },
];

// ============================================================================
// 1. Pure UTF-8 Base64, MD5 (RFC 1321) & SHA-256 (FIPS 180-4)
// ============================================================================

export function encodeBase64Utf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  if (typeof btoa === 'function') {
    return btoa(binary);
  }
  return Buffer.from(bytes).toString('base64');
}

export function decodeBase64Utf8(b64Input: string): string | null {
  const cleaned = b64Input.trim().replace(/-/g, '+').replace(/_/g, '/');
  if (!cleaned || cleaned.length < 2) return null;
  const padMod = cleaned.length % 4;
  if (padMod === 1) return null;
  const padded = padMod === 0 ? cleaned : cleaned + '='.repeat(4 - padMod);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(padded)) return null;

  try {
    let bytes: Uint8Array;
    if (typeof atob === 'function') {
      const bin = atob(padded);
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
      }
    } else {
      bytes = new Uint8Array(Buffer.from(padded, 'base64'));
    }
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    // Reject binary garbage containing non-whitespace control characters
    for (let i = 0; i < decoded.length; i++) {
      const code = decoded.charCodeAt(i);
      if (code < 32 && code !== 9 && code !== 10 && code !== 13) {
        return null;
      }
    }
    return decoded;
  } catch {
    return null;
  }
}

const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

const MD5_K = Array.from({ length: 64 }, (_, i) =>
  Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0
);

export function computeMd5Hex(input: string): string {
  const msg = new TextEncoder().encode(input);
  const bitLen = msg.length * 8;
  const padLen = ((56 - ((msg.length + 1) % 64)) + 64) % 64;
  const totalLen = msg.length + 1 + padLen + 8;
  const buf = new Uint8Array(totalLen);
  buf.set(msg);
  buf[msg.length] = 0x80;

  const view = new DataView(buf.buffer);
  view.setUint32(totalLen - 8, bitLen >>> 0, true);
  view.setUint32(totalLen - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  const M = new Uint32Array(16);
  for (let offset = 0; offset < totalLen; offset += 64) {
    for (let j = 0; j < 16; j++) {
      M[j] = view.getUint32(offset + j * 4, true);
    }
    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;

    for (let i = 0; i < 64; i++) {
      let F = 0;
      let g = 0;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) % 16;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) % 16;
      }
      F = (F + A + MD5_K[i] + M[g]) >>> 0;
      A = D;
      D = C;
      C = B;
      const rot = ((F << MD5_S[i]) | (F >>> (32 - MD5_S[i]))) >>> 0;
      B = (B + rot) >>> 0;
    }

    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  const out = new Uint8Array(16);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, a0, true);
  outView.setUint32(4, b0, true);
  outView.setUint32(8, c0, true);
  outView.setUint32(12, d0, true);
  return Array.from(out, (b) => b.toString(16).padStart(2, '0')).join('');
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr32(x: number, n: number): number {
  return ((x >>> n) | (x << (32 - n))) >>> 0;
}

export function computeSha256Hex(input: string): string {
  const msg = new TextEncoder().encode(input);
  const bitLen = msg.length * 8;
  const padLen = ((56 - ((msg.length + 1) % 64)) + 64) % 64;
  const totalLen = msg.length + 1 + padLen + 8;
  const buf = new Uint8Array(totalLen);
  buf.set(msg);
  buf[msg.length] = 0x80;

  const view = new DataView(buf.buffer);
  view.setUint32(totalLen - 8, Math.floor(bitLen / 0x100000000) >>> 0, false);
  view.setUint32(totalLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const W = new Uint32Array(64);
  for (let offset = 0; offset < totalLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      W[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr32(W[i - 15], 7) ^ rotr32(W[i - 15], 18) ^ (W[i - 15] >>> 3);
      const s1 = rotr32(W[i - 2], 17) ^ rotr32(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + W[i]) >>> 0;
      const S0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((v) => v.toString(16).padStart(8, '0'))
    .join('');
}

// ============================================================================
// 2. Safe Recursive-Descent Math & Programmer Calculator (Zero eval)
// ============================================================================

type CalcToken =
  | { kind: 'num'; value: number }
  | { kind: 'op'; value: '+' | '-' | '*' | '/' | '%' | '^' }
  | { kind: 'paren'; value: '(' | ')' }
  | { kind: 'fn'; value: 'sqrt' | 'abs' | 'round' | 'floor' | 'ceil' | 'sin' | 'cos' | 'log' };

function tokenizeMathExpr(expr: string): CalcToken[] | null {
  const tokens: CalcToken[] = [];
  let i = 0;
  const s = expr.trim();
  if (!s) return null;

  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '(' || ch === ')') {
      tokens.push({ kind: 'paren', value: ch });
      i++;
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '%' || ch === '^') {
      if (ch === '*' && s[i + 1] === '*') {
        tokens.push({ kind: 'op', value: '^' });
        i += 2;
        continue;
      }
      tokens.push({ kind: 'op', value: ch });
      i++;
      continue;
    }
    // Hex / Binary / Octal / Decimal numbers
    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      if (ch === '0' && (s[i + 1] === 'x' || s[i + 1] === 'X')) {
        i += 2;
        while (i < s.length && /[0-9a-fA-F_]/.test(s[i])) {
          if (s[i] !== '_') numStr += s[i];
          i++;
        }
        if (!numStr) return null;
        tokens.push({ kind: 'num', value: parseInt(numStr, 16) });
        continue;
      }
      if (ch === '0' && (s[i + 1] === 'b' || s[i + 1] === 'B')) {
        i += 2;
        while (i < s.length && /[01_]/.test(s[i])) {
          if (s[i] !== '_') numStr += s[i];
          i++;
        }
        if (!numStr) return null;
        tokens.push({ kind: 'num', value: parseInt(numStr, 2) });
        continue;
      }
      let dotCount = 0;
      while (i < s.length && /[0-9._]/.test(s[i])) {
        if (s[i] === '.') dotCount++;
        if (dotCount > 1) return null;
        if (s[i] !== '_') numStr += s[i];
        i++;
      }
      const parsed = Number(numStr);
      if (!Number.isFinite(parsed)) return null;
      tokens.push({ kind: 'num', value: parsed });
      continue;
    }
    // Constants & functions
    if (/[a-zA-Z]/.test(ch)) {
      let ident = '';
      while (i < s.length && /[a-zA-Z0-9]/.test(s[i])) {
        ident += s[i];
        i++;
      }
      const lower = ident.toLowerCase();
      if (lower === 'pi') {
        tokens.push({ kind: 'num', value: Math.PI });
      } else if (lower === 'e') {
        tokens.push({ kind: 'num', value: Math.E });
      } else if (
        lower === 'sqrt' ||
        lower === 'abs' ||
        lower === 'round' ||
        lower === 'floor' ||
        lower === 'ceil' ||
        lower === 'sin' ||
        lower === 'cos' ||
        lower === 'log'
      ) {
        tokens.push({ kind: 'fn', value: lower });
      } else {
        return null;
      }
      continue;
    }
    return null;
  }
  return tokens;
}

export function evaluateSafeMath(rawExpr: string): number | null {
  const cleaned = rawExpr.trim().replace(/^=\s*/, '').replace(/×/g, '*').replace(/÷/g, '/');
  // Must contain at least one operator, hex/bin literal, or function call (unless explicit '= ...')
  const hasExplicitEq = rawExpr.trim().startsWith('=');
  const looksLikeMath =
    hasExplicitEq ||
    /[+\-*/%^()]/.test(cleaned) ||
    /^0[xXbB][0-9a-fA-F]+$/.test(cleaned);
  if (!looksLikeMath) return null;
  // Avoid matching plain YYYY-MM-DD dates as subtraction!
  if (!hasExplicitEq && /^\d{4}-\d{1,2}-\d{1,2}$/.test(cleaned)) return null;
  // Avoid matching simple negative/positive single integer without '='
  if (!hasExplicitEq && /^[+-]?\d+(\.\d+)?$/.test(cleaned)) return null;

  const tokens = tokenizeMathExpr(cleaned);
  if (!tokens || tokens.length === 0) return null;

  let pos = 0;

  function parseAddSub(): number | null {
    let left = parseMulDiv();
    if (left === null) return null;
    while (pos < tokens!.length) {
      const t = tokens![pos];
      if (t.kind === 'op' && (t.value === '+' || t.value === '-')) {
        pos++;
        const right = parseMulDiv();
        if (right === null) return null;
        left = t.value === '+' ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  }

  function parseMulDiv(): number | null {
    let left = parsePower();
    if (left === null) return null;
    while (pos < tokens!.length) {
      const t = tokens![pos];
      if (t.kind === 'op' && (t.value === '*' || t.value === '/' || t.value === '%')) {
        pos++;
        const right = parsePower();
        if (right === null) return null;
        if ((t.value === '/' || t.value === '%') && right === 0) return null;
        left =
          t.value === '*'
            ? left * right
            : t.value === '/'
              ? left / right
              : left % right;
      } else {
        break;
      }
    }
    return left;
  }

  function parsePower(): number | null {
    const base = parseUnary();
    if (base === null) return null;
    if (pos < tokens!.length) {
      const t = tokens![pos];
      if (t.kind === 'op' && t.value === '^') {
        pos++;
        const exp = parsePower();
        if (exp === null) return null;
        return Math.pow(base, exp);
      }
    }
    return base;
  }

  function parseUnary(): number | null {
    if (pos >= tokens!.length) return null;
    const t = tokens![pos];
    if (t.kind === 'op' && (t.value === '+' || t.value === '-')) {
      pos++;
      const inner = parseUnary();
      if (inner === null) return null;
      return t.value === '-' ? -inner : inner;
    }
    if (t.kind === 'fn') {
      pos++;
      if (pos >= tokens!.length) return null;
      const open = tokens![pos];
      if (open.kind !== 'paren' || open.value !== '(') return null;
      pos++;
      const arg = parseAddSub();
      if (arg === null || pos >= tokens!.length) return null;
      const close = tokens![pos];
      if (close.kind !== 'paren' || close.value !== ')') return null;
      pos++;
      switch (t.value) {
        case 'sqrt':
          return arg < 0 ? null : Math.sqrt(arg);
        case 'abs':
          return Math.abs(arg);
        case 'round':
          return Math.round(arg);
        case 'floor':
          return Math.floor(arg);
        case 'ceil':
          return Math.ceil(arg);
        case 'sin':
          return Math.sin(arg);
        case 'cos':
          return Math.cos(arg);
        case 'log':
          return arg <= 0 ? null : Math.log(arg);
      }
    }
    if (t.kind === 'paren' && t.value === '(') {
      pos++;
      const val = parseAddSub();
      if (val === null || pos >= tokens!.length) return null;
      const close = tokens![pos];
      if (close.kind !== 'paren' || close.value !== ')') return null;
      pos++;
      return val;
    }
    if (t.kind === 'num') {
      pos++;
      return t.value;
    }
    return null;
  }

  const result = parseAddSub();
  if (result === null || pos !== tokens.length || !Number.isFinite(result)) {
    return null;
  }
  // Avoid floating point noise like 0.1 + 0.2 = 0.30000000000000004
  return Number(result.toPrecision(14));
}

// ============================================================================
// 3. JSON Formatter & TypeScript Interface Generator
// ============================================================================

function toPascalIdentifier(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_]+/g, ' ').trim();
  if (!cleaned) return 'Item';
  const pascal = cleaned
    .split(/\s+|_/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join('');
  return /^[0-9]/.test(pascal) ? `T${pascal}` : pascal;
}

export function jsonToTypeScriptInterfaces(value: unknown, rootName = 'RootObject'): string {
  const declarations: string[] = [];
  const seenNames = new Set<string>();

  function uniqueName(base: string): string {
    let candidate = toPascalIdentifier(base);
    let idx = 2;
    while (seenNames.has(candidate)) {
      candidate = `${toPascalIdentifier(base)}${idx++}`;
    }
    seenNames.add(candidate);
    return candidate;
  }

  function inferType(val: unknown, hintName: string): string {
    if (val === null) return 'null';
    if (val === undefined) return 'undefined';
    const t = typeof val;
    if (t === 'string' || t === 'number' || t === 'boolean') return t;
    if (Array.isArray(val)) {
      if (val.length === 0) return 'unknown[]';
      const elemTypes = Array.from(
        new Set(val.slice(0, 12).map((item) => inferType(item, `${hintName}Item`)))
      );
      const union = elemTypes.join(' | ');
      return elemTypes.length > 1 ? `(${union})[]` : `${union}[]`;
    }
    if (t === 'object') {
      const obj = val as Record<string, unknown>;
      const keys = Object.keys(obj);
      if (keys.length === 0) return 'Record<string, unknown>';
      const ifaceName = uniqueName(hintName);
      const lines = keys.map((k) => {
        const propKey = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(k) ? k : JSON.stringify(k);
        const propType = inferType(obj[k], k);
        return `  ${propKey}: ${propType};`;
      });
      declarations.push(`export interface ${ifaceName} {\n${lines.join('\n')}\n}`);
      return ifaceName;
    }
    return 'unknown';
  }

  if (Array.isArray(value)) {
    const arrType = inferType(value, rootName);
    if (declarations.length === 0) {
      return `export type ${rootName} = ${arrType};`;
    }
    return [...declarations, `export type ${rootName}List = ${arrType};`].join('\n\n');
  }
  if (value && typeof value === 'object') {
    inferType(value, rootName);
    return declarations.join('\n\n');
  }
  return `export type ${rootName} = ${typeof value};`;
}

// ============================================================================
// 4. Color Space Converter (HEX <-> RGB <-> HSL)
// ============================================================================

export interface ParsedColorInfo {
  r: number;
  g: number;
  b: number;
  a: number;
  hex: string;
  rgb: string;
  hsl: string;
  alphaCss: string;
}

export function parseColorString(raw: string): ParsedColorInfo | null {
  const s = raw.trim();
  let r = 0;
  let g = 0;
  let b = 0;
  let a = 1;

  const hex3 = s.match(/^#([0-9a-fA-F]{3})$/);
  const hex6 = s.match(/^#([0-9a-fA-F]{6})$/);
  const hex8 = s.match(/^#([0-9a-fA-F]{8})$/);
  const rgbMatch = s.match(
    /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*([0-9.]+))?\s*\)$/i
  );
  const hslMatch = s.match(
    /^hsla?\(\s*(\d{1,3}(?:\.\d+)?)\s*,\s*(\d{1,3}(?:\.\d+)?)%\s*,\s*(\d{1,3}(?:\.\d+)?)%(?:\s*,\s*([0-9.]+))?\s*\)$/i
  );

  if (hex3) {
    const h = hex3[1];
    r = parseInt(h[0] + h[0], 16);
    g = parseInt(h[1] + h[1], 16);
    b = parseInt(h[2] + h[2], 16);
  } else if (hex6) {
    const h = hex6[1];
    r = parseInt(h.slice(0, 2), 16);
    g = parseInt(h.slice(2, 4), 16);
    b = parseInt(h.slice(4, 6), 16);
  } else if (hex8) {
    const h = hex8[1];
    r = parseInt(h.slice(0, 2), 16);
    g = parseInt(h.slice(2, 4), 16);
    b = parseInt(h.slice(4, 6), 16);
    a = Number((parseInt(h.slice(6, 8), 16) / 255).toFixed(2));
  } else if (rgbMatch) {
    r = Number(rgbMatch[1]);
    g = Number(rgbMatch[2]);
    b = Number(rgbMatch[3]);
    if (r > 255 || g > 255 || b > 255) return null;
    if (rgbMatch[4] !== undefined) {
      a = Math.max(0, Math.min(1, Number(rgbMatch[4])));
    }
  } else if (hslMatch) {
    const hDeg = (Number(hslMatch[1]) % 360) / 360;
    const sat = Number(hslMatch[2]) / 100;
    const light = Number(hslMatch[3]) / 100;
    if (sat > 1 || light > 1) return null;
    if (hslMatch[4] !== undefined) {
      a = Math.max(0, Math.min(1, Number(hslMatch[4])));
    }
    if (sat === 0) {
      r = g = b = Math.round(light * 255);
    } else {
      const hue2rgb = (p: number, q: number, t: number) => {
        let tt = t;
        if (tt < 0) tt += 1;
        if (tt > 1) tt -= 1;
        if (tt < 1 / 6) return p + (q - p) * 6 * tt;
        if (tt < 1 / 2) return q;
        if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
        return p;
      };
      const q = light < 0.5 ? light * (1 + sat) : light + sat - light * sat;
      const p = 2 * light - q;
      r = Math.round(hue2rgb(p, q, hDeg + 1 / 3) * 255);
      g = Math.round(hue2rgb(p, q, hDeg) * 255);
      b = Math.round(hue2rgb(p, q, hDeg - 1 / 3) * 255);
    }
  } else {
    return null;
  }

  const hex =
    '#' +
    [r, g, b]
      .map((v) => v.toString(16).padStart(2, '0').toUpperCase())
      .join('');
  const rgb = a < 1 ? `rgba(${r}, ${g}, ${b}, ${a})` : `rgb(${r}, ${g}, ${b})`;

  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let sPct = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    sPct = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      case bn:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }
  const hsl = `hsl(${Math.round(h * 360)}, ${Math.round(sPct * 100)}%, ${Math.round(l * 100)}%)`;

  return {
    r,
    g,
    b,
    a,
    hex,
    rgb,
    hsl,
    alphaCss: `rgba(${r}, ${g}, ${b}, 0.15)`,
  };
}

// ============================================================================
// 5. Variable Naming Case Converter, UUID & Strong Password, Cron, Byte Units
// ============================================================================

export function splitIdentifierWords(raw: string): string[] {
  return raw
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[\s_\-./:]+/)
    .map((w) => w.trim().toLowerCase())
    .filter(Boolean);
}

export function convertIdentifierCases(raw: string): Record<string, string> | null {
  const words = splitIdentifierWords(raw);
  if (words.length === 0) return null;
  const camel =
    words[0] +
    words
      .slice(1)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join('');
  const pascal = words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('');
  const snake = words.join('_');
  const kebab = words.join('-');
  const constant = words.join('_').toUpperCase();
  return {
    camelCase: camel,
    PascalCase: pascal,
    snake_case: snake,
    'kebab-case': kebab,
    CONSTANT_CASE: constant,
  };
}

function getRandomBytes(len: number): Uint8Array {
  const arr = new Uint8Array(len);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < len; i++) {
      arr[i] = Math.floor(Math.random() * 256);
    }
  }
  return arr;
}

export function generateUuidV4(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const b = getRandomBytes(16);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function generateStrongPassword(length = 20, includeSymbols = true): string {
  const clamped = Math.max(6, Math.min(64, Math.floor(length) || 20));
  const alphabet = includeSymbols
    ? 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*_-+='
    : 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = getRandomBytes(clamped);
  let out = '';
  for (let i = 0; i < clamped; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

function parseCronField(field: string, min: number, max: number): Set<number> | null {
  const allowed = new Set<number>();
  for (const part of field.split(',')) {
    const stepParts = part.split('/');
    if (stepParts.length > 2) return null;
    const step = stepParts.length === 2 ? Number(stepParts[1]) : 1;
    if (!Number.isInteger(step) || step <= 0) return null;

    let rangeMin = min;
    let rangeMax = max;
    if (stepParts[0] !== '*') {
      const dash = stepParts[0].split('-');
      if (dash.length === 1) {
        const single = Number(dash[0]);
        if (!Number.isInteger(single)) return null;
        const norm = max === 6 && single === 7 ? 0 : single;
        if (norm < min || norm > max) return null;
        if (stepParts.length === 1) {
          allowed.add(norm);
          continue;
        }
        rangeMin = norm;
      } else if (dash.length === 2) {
        rangeMin = Number(dash[0]);
        rangeMax = Number(dash[1]);
        if (max === 6 && rangeMax === 7) rangeMax = 6;
        if (
          !Number.isInteger(rangeMin) ||
          !Number.isInteger(rangeMax) ||
          rangeMin < min ||
          rangeMax > max ||
          rangeMin > rangeMax
        ) {
          return null;
        }
      } else {
        return null;
      }
    }
    for (let v = rangeMin; v <= rangeMax; v += step) {
      allowed.add(v);
    }
  }
  return allowed.size > 0 ? allowed : null;
}

export function computeNextCronRuns(
  expr: string,
  count = 5,
  fromDate = new Date()
): Date[] | null {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) return null;
  const mins = parseCronField(parts[0], 0, 59);
  const hours = parseCronField(parts[1], 0, 23);
  const doms = parseCronField(parts[2], 1, 31);
  const months = parseCronField(parts[3], 1, 12);
  const dows = parseCronField(parts[4], 0, 6);
  if (!mins || !hours || !doms || !months || !dows) return null;

  const domWild = parts[2] === '*';
  const dowWild = parts[4] === '*';

  const results: Date[] = [];
  const cursor = new Date(fromDate.getTime());
  cursor.setSeconds(0, 0);
  cursor.setMinutes(cursor.getMinutes() + 1);

  const maxIterations = 525600; // 1 year in minutes
  for (let i = 0; i < maxIterations && results.length < count; i++) {
    const mo = cursor.getMonth() + 1;
    if (!months.has(mo)) {
      cursor.setMonth(cursor.getMonth() + 1, 1);
      cursor.setHours(0, 0, 0, 0);
      continue;
    }
    const domMatch = doms.has(cursor.getDate());
    const dowMatch = dows.has(cursor.getDay());
    const dayOk =
      domWild && dowWild
        ? true
        : domWild
          ? dowMatch
          : dowWild
            ? domMatch
            : domMatch || dowMatch;

    if (!dayOk) {
      cursor.setDate(cursor.getDate() + 1);
      cursor.setHours(0, 0, 0, 0);
      continue;
    }
    if (!hours.has(cursor.getHours())) {
      cursor.setHours(cursor.getHours() + 1, 0, 0, 0);
      continue;
    }
    if (!mins.has(cursor.getMinutes())) {
      cursor.setMinutes(cursor.getMinutes() + 1, 0, 0);
      continue;
    }
    results.push(new Date(cursor.getTime()));
    cursor.setMinutes(cursor.getMinutes() + 1, 0, 0);
  }

  return results.length > 0 ? results : null;
}

export function formatLocalDateTime(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function formatRelativeOffset(targetMs: number, nowMs: number, isEn: boolean): string {
  const diffSec = Math.round((targetMs - nowMs) / 1000);
  const absSec = Math.abs(diffSec);
  if (absSec < 5) return isEn ? 'Just now' : '刚刚';
  const suffix = diffSec > 0 ? (isEn ? ' later' : '后') : isEn ? ' ago' : '前';
  if (absSec < 60) return `${absSec}${isEn ? 's' : ' 秒'}${suffix}`;
  if (absSec < 3600) return `${Math.round(absSec / 60)}${isEn ? 'm' : ' 分钟'}${suffix}`;
  if (absSec < 86400) return `${(absSec / 3600).toFixed(1)}${isEn ? 'h' : ' 小时'}${suffix}`;
  return `${(absSec / 86400).toFixed(1)}${isEn ? 'd' : ' 天'}${suffix}`;
}

function parseByteSizeExpression(raw: string): number | null {
  const m = raw
    .trim()
    .match(/^(\d+(?:\.\d+)?)\s*(b|bytes?|kb|kib|mb|mib|gb|gib|tb|tib)(?:\s+(?:to|in)\s+[a-z]+)?$/i);
  if (!m) return null;
  const num = Number(m[1]);
  if (!Number.isFinite(num)) return null;
  const unit = m[2].toLowerCase();
  const mult: Record<string, number> = {
    b: 1,
    byte: 1,
    bytes: 1,
    kb: 1024,
    kib: 1024,
    mb: 1024 ** 2,
    mib: 1024 ** 2,
    gb: 1024 ** 3,
    gib: 1024 ** 3,
    tb: 1024 ** 4,
    tib: 1024 ** 4,
  };
  return num * (mult[unit] || 1);
}

// ============================================================================
// 6. Unified Smart Query & Clipboard Evaluator
// ============================================================================

export function evaluateSuperQuery(
  rawInput: string,
  options?: {
    isEn?: boolean;
    nowMs?: number;
    isAutoClipboard?: boolean;
  }
): SuperToolCard[] {
  const isEn = Boolean(options?.isEn);
  const nowMs = options?.nowMs ?? Date.now();
  const isAutoClip = Boolean(options?.isAutoClipboard);
  const tr = (zh: string, en: string) => (isEn ? en : zh);

  const trimmed = rawInput.trim();
  if (!trimmed) return [];

  const cards: SuperToolCard[] = [];

  // --- A. Quick Todo Capture (`todo <task>`, `td <task>`, `待办 <task>`) ---
  if (!isAutoClip) {
    const todoMatch = trimmed.match(/^(?:todo|td|待办)\s+(.+)$/i);
    if (todoMatch && todoMatch[1].trim()) {
      const taskText = todoMatch[1].trim();
      cards.push({
        id: 'card-quick-todo',
        category: 'todo',
        title: tr('随手记 · 追加到 .todo 待办清单', 'Quick Todo · Append to .todo'),
        subtitle: tr('按 Enter 直接写入待办清单', 'Press Enter to append directly to your .todo list'),
        priority: 200,
        quickTodoText: taskText,
        rows: [
          {
            id: 'todo-append',
            label: tr('待办内容', 'Task'),
            value: taskText,
            copyText: taskText,
            badge: tr('Enter 写入待办', 'Enter to Add'),
          },
        ],
      });
    } else if (/^(?:todo|td|待办)$/i.test(trimmed)) {
      cards.push({
        id: 'card-quick-todo-hint',
        category: 'todo',
        title: tr('随手记待办 (todo + 空格 + 内容)', 'Quick Todo (todo + task)'),
        subtitle: tr(
          '例如：todo 修复登录弹窗 #前端 !高优 @今天',
          'Example: todo Fix login dialog #frontend !high @today'
        ),
        priority: 190,
        rows: [],
      });
    }
  }

  // --- B. System & Clipboard Prefix Commands (`port`, `ip`, `clip`) ---
  if (!isAutoClip) {
    const portMatch = trimmed.match(/^(?:port|端口)(?:\s+(\d{1,5}))?$/i);
    if (portMatch) {
      const pNum = portMatch[1] ? Number(portMatch[1]) : null;
      cards.push({
        id: 'card-port-inspector',
        category: 'port',
        title:
          pNum !== null
            ? tr(`端口占用查询 · :${pNum}`, `Port Inspector · :${pNum}`)
            : tr('本机监听端口与进程管理', 'Listening TCP Ports & Process Manager'),
        subtitle: tr(
          '查看监听端口对应的 PID 与进程名，支持一键结束占用进程',
          'Inspect listening TCP PIDs/processes and terminate stuck ports'
        ),
        priority: 195,
        portQuery: pNum,
        isNativePortPanel: true,
        rows: [],
      });
    }

    if (/^(?:ip|net|network|本机ip|网络)$/i.test(trimmed)) {
      cards.push({
        id: 'card-ip-inspector',
        category: 'ip',
        title: tr('本机 IP 与网络环境信息', 'Local IP & Network Interfaces'),
        subtitle: tr('点击任意地址即可复制', 'Click or press Enter on any address to copy'),
        priority: 195,
        isNativeIpPanel: true,
        rows: [],
      });
    }

    if (/^(?:clip|clipboard|剪贴板)$/i.test(trimmed)) {
      cards.push({
        id: 'card-clip-switch',
        category: 'clip',
        title: tr('剪贴板历史管家', 'Clipboard History Manager'),
        subtitle: tr('回车切换到剪贴板历史列表', 'Press Enter to browse clipboard history'),
        priority: 195,
        isClipboardPanel: true,
        rows: [],
      });
    }
  }

  // --- C. JWT Token Inspector (`eyJ...` or `jwt ...`) ---
  const jwtCandidate = trimmed.replace(/^jwt\s+/i, '').trim();
  const jwtParts = jwtCandidate.split('.');
  if (
    jwtParts.length === 3 &&
    jwtParts[0].startsWith('eyJ') &&
    jwtParts[1].startsWith('eyJ')
  ) {
    const headerStr = decodeBase64Utf8(jwtParts[0]);
    const payloadStr = decodeBase64Utf8(jwtParts[1]);
    if (headerStr && payloadStr) {
      try {
        const headerObj = JSON.parse(headerStr) as Record<string, unknown>;
        const payloadObj = JSON.parse(payloadStr) as Record<string, unknown>;
        const prettyPayload = JSON.stringify(payloadObj, null, 2);
        const prettyHeader = JSON.stringify(headerObj);
        let expBadge = tr('无过期字段', 'No exp claim');
        if (typeof payloadObj.exp === 'number') {
          const expMs = payloadObj.exp * 1000;
          const expired = expMs < nowMs;
          expBadge = expired
            ? tr(
                `已过期 (${formatLocalDateTime(new Date(expMs))})`,
                `Expired (${formatLocalDateTime(new Date(expMs))})`
              )
            : tr(
                `有效至 ${formatLocalDateTime(new Date(expMs))}`,
                `Valid until ${formatLocalDateTime(new Date(expMs))}`
              );
        }
        cards.push({
          id: 'card-jwt',
          category: 'jwt',
          title: tr('JWT 令牌解析', 'JWT Token Decoded'),
          subtitle: expBadge,
          priority: 185,
          rows: [
            {
              id: 'jwt-payload',
              label: 'Payload',
              value: JSON.stringify(payloadObj),
              copyText: prettyPayload,
              insertText: `\`\`\`json\n${prettyPayload}\n\`\`\``,
              mono: true,
              openAsDoc: { title: 'jwt-payload.json', content: `${prettyPayload}\n` },
            },
            {
              id: 'jwt-header',
              label: 'Header',
              value: prettyHeader,
              copyText: JSON.stringify(headerObj, null, 2),
              mono: true,
            },
          ],
        });
      } catch {
        // Not valid JSON inside JWT
      }
    }
  }

  // --- D. JSON Formatter / Minifier / TypeScript Interface Generator ---
  const hasExplicitJsonPrefix = /^json\s+/i.test(trimmed);
  const jsonCandidate = hasExplicitJsonPrefix ? trimmed.replace(/^json\s+/i, '').trim() : trimmed;
  if (
    (jsonCandidate.startsWith('{') && jsonCandidate.endsWith('}')) ||
    (jsonCandidate.startsWith('[') && jsonCandidate.endsWith(']')) ||
    hasExplicitJsonPrefix
  ) {
    try {
      const parsed = JSON.parse(jsonCandidate);
      if (parsed !== null && typeof parsed === 'object') {
        const pretty = JSON.stringify(parsed, null, 2);
        const minified = JSON.stringify(parsed);
        const tsInterfaces = jsonToTypeScriptInterfaces(parsed, 'RootPayload');
        const summary = Array.isArray(parsed)
          ? tr(`JSON 数组 · 共 ${parsed.length} 项`, `JSON Array · ${parsed.length} items`)
          : tr(
              `JSON 对象 · 共 ${Object.keys(parsed as object).length} 个字段`,
              `JSON Object · ${Object.keys(parsed as object).length} keys`
            );

        cards.push({
          id: 'card-json',
          category: 'json',
          title: tr('JSON 格式化与 TypeScript 类型生成', 'JSON Formatter & TypeScript Generator'),
          subtitle: summary,
          priority: 182,
          rows: [
            {
              id: 'json-pretty',
              label: tr('美化 JSON', 'Pretty JSON'),
              value: pretty.replace(/\s+/g, ' ').slice(0, 120),
              copyText: pretty,
              insertText: `\`\`\`json\n${pretty}\n\`\`\``,
              mono: true,
              badge: tr('复制美化版', 'Copy Pretty'),
              openAsDoc: { title: 'formatted.json', content: `${pretty}\n` },
            },
            {
              id: 'json-ts',
              label: 'TypeScript',
              value: tsInterfaces.replace(/\s+/g, ' ').slice(0, 120),
              copyText: tsInterfaces,
              insertText: `\`\`\`ts\n${tsInterfaces}\n\`\`\``,
              mono: true,
              badge: tr('复制 TS 接口', 'Copy TS Types'),
              openAsDoc: { title: 'types.ts', content: `${tsInterfaces}\n` },
            },
            {
              id: 'json-min',
              label: tr('单行压缩', 'Minified'),
              value: minified.slice(0, 120),
              copyText: minified,
              insertText: minified,
              mono: true,
            },
          ],
        });
      }
    } catch (err) {
      if (hasExplicitJsonPrefix) {
        const msg = err instanceof Error ? err.message : String(err);
        cards.push({
          id: 'card-json-err',
          category: 'json',
          title: tr('JSON 语法校验未通过', 'Invalid JSON Syntax'),
          subtitle: msg,
          priority: 180,
          rows: [],
        });
      }
    }
  }

  // --- E. Timestamp <-> Date/Time Converter ---
  const isNowKeyword = !isAutoClip && /^(?:now|time|timestamp|ts|时间戳|当前时间)$/i.test(trimmed);
  const tsPrefixMatch = !isAutoClip ? trimmed.match(/^(?:ts|time|date)\s+(.+)$/i) : null;
  const tsCandidate = tsPrefixMatch ? tsPrefixMatch[1].trim() : trimmed;

  if (isNowKeyword) {
    const d = new Date(nowMs);
    const sec = String(Math.floor(nowMs / 1000));
    const ms = String(nowMs);
    cards.push({
      id: 'card-ts-now',
      category: 'timestamp',
      title: tr('当前时间戳与标准时间', 'Current Unix Timestamp & Time'),
      subtitle: formatLocalDateTime(d),
      priority: 180,
      rows: [
        {
          id: 'ts-sec',
          label: tr('秒级时间戳 (s)', 'Unix Seconds'),
          value: sec,
          copyText: sec,
          mono: true,
        },
        {
          id: 'ts-ms',
          label: tr('毫秒时间戳 (ms)', 'Unix Milliseconds'),
          value: ms,
          copyText: ms,
          mono: true,
        },
        {
          id: 'ts-local',
          label: tr('本地时间', 'Local DateTime'),
          value: formatLocalDateTime(d),
          copyText: formatLocalDateTime(d),
          mono: true,
        },
        {
          id: 'ts-iso',
          label: 'ISO 8601 (UTC)',
          value: d.toISOString(),
          copyText: d.toISOString(),
          mono: true,
        },
      ],
    });
  } else if (/^\d{10}$/.test(tsCandidate) || /^\d{13}$/.test(tsCandidate)) {
    const num = Number(tsCandidate);
    const targetMs = tsCandidate.length === 10 ? num * 1000 : num;
    // Reasonable range: 1995-01-01 to 2100-01-01
    if (targetMs >= 788918400000 && targetMs <= 4102444800000) {
      const d = new Date(targetMs);
      const localStr = formatLocalDateTime(d);
      const rel = formatRelativeOffset(targetMs, nowMs, isEn);
      cards.push({
        id: 'card-ts-parsed',
        category: 'timestamp',
        title: tr('时间戳智能转换', 'Unix Timestamp Converted'),
        subtitle: `${tsCandidate.length === 10 ? tr('10位秒级', '10-digit sec') : tr('13位毫秒级', '13-digit ms')} · ${rel}`,
        priority: 178,
        rows: [
          {
            id: 'ts-p-local',
            label: tr('本地时间', 'Local Time'),
            value: localStr,
            copyText: localStr,
            mono: true,
          },
          {
            id: 'ts-p-iso',
            label: 'UTC / ISO',
            value: d.toISOString(),
            copyText: d.toISOString(),
            mono: true,
          },
          {
            id: 'ts-p-other',
            label:
              tsCandidate.length === 10
                ? tr('毫秒时间戳', 'Milliseconds')
                : tr('秒级时间戳', 'Seconds'),
            value:
              tsCandidate.length === 10
                ? String(targetMs)
                : String(Math.floor(targetMs / 1000)),
            copyText:
              tsCandidate.length === 10
                ? String(targetMs)
                : String(Math.floor(targetMs / 1000)),
            mono: true,
          },
        ],
      });
    }
  } else if (
    /^\d{4}[-/]\d{1,2}[-/]\d{1,2}(?:[T\s]\d{1,2}:\d{1,2}(?::\d{1,2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.test(
      tsCandidate
    )
  ) {
    const normalizedDateStr = tsCandidate.replace(/\//g, '-');
    const parsedMs = Date.parse(normalizedDateStr);
    if (!Number.isNaN(parsedMs)) {
      const d = new Date(parsedMs);
      const sec = String(Math.floor(parsedMs / 1000));
      const ms = String(parsedMs);
      cards.push({
        id: 'card-date-to-ts',
        category: 'timestamp',
        title: tr('日期时间 ➔ 时间戳', 'Date String ➔ Unix Timestamp'),
        subtitle: formatRelativeOffset(parsedMs, nowMs, isEn),
        priority: 176,
        rows: [
          {
            id: 'dt-sec',
            label: tr('秒级时间戳 (s)', 'Unix Seconds'),
            value: sec,
            copyText: sec,
            mono: true,
          },
          {
            id: 'dt-ms',
            label: tr('毫秒时间戳 (ms)', 'Unix Milliseconds'),
            value: ms,
            copyText: ms,
            mono: true,
          },
          {
            id: 'dt-iso',
            label: 'ISO 8601',
            value: d.toISOString(),
            copyText: d.toISOString(),
            mono: true,
          },
        ],
      });
    }
  }

  // --- F. Color Space Converter ---
  const parsedColor = parseColorString(trimmed);
  if (parsedColor) {
    cards.push({
      id: 'card-color',
      category: 'color',
      title: tr('颜色格式互转', 'Color Space Converter'),
      subtitle: `${parsedColor.hex} · ${parsedColor.rgb}`,
      priority: 175,
      rows: [
        {
          id: 'col-hex',
          label: 'HEX',
          value: parsedColor.hex,
          copyText: parsedColor.hex,
          mono: true,
          swatchColor: parsedColor.hex,
        },
        {
          id: 'col-rgb',
          label: 'RGB',
          value: parsedColor.rgb,
          copyText: parsedColor.rgb,
          mono: true,
          swatchColor: parsedColor.hex,
        },
        {
          id: 'col-hsl',
          label: 'HSL',
          value: parsedColor.hsl,
          copyText: parsedColor.hsl,
          mono: true,
          swatchColor: parsedColor.hex,
        },
        {
          id: 'col-alpha',
          label: 'Alpha 15%',
          value: parsedColor.alphaCss,
          copyText: parsedColor.alphaCss,
          mono: true,
          swatchColor: parsedColor.hex,
        },
      ],
    });
  }

  // --- G. Safe Math / Programmer Calculator & Byte Unit Conversion ---
  const byteVal = parseByteSizeExpression(trimmed);
  if (byteVal !== null) {
    const bExact = Math.round(byteVal).toLocaleString();
    const kb = (byteVal / 1024).toFixed(2).replace(/\.00$/, '');
    const mb = (byteVal / 1024 ** 2).toFixed(3).replace(/\.?0+$/, '');
    const gb = (byteVal / 1024 ** 3).toFixed(4).replace(/\.?0+$/, '');
    cards.push({
      id: 'card-bytes',
      category: 'calc',
      title: tr('存储容量单位换算', 'Byte Size Unit Conversion'),
      priority: 174,
      rows: [
        {
          id: 'byte-summary',
          label: 'KB / MB / GB',
          value: `${kb} KB · ${mb} MB · ${gb} GB`,
          copyText: `${mb} MB`,
          mono: true,
        },
        {
          id: 'byte-raw',
          label: 'Bytes',
          value: `${bExact} Bytes`,
          copyText: String(Math.round(byteVal)),
          mono: true,
        },
      ],
    });
  }

  const hexCmd = !isAutoClip ? trimmed.match(/^(?:hex|0x)\s+(\d+)$/i) : null;
  const binCmd = !isAutoClip ? trimmed.match(/^(?:bin|0b)\s+(\d+)$/i) : null;
  if (hexCmd || binCmd) {
    const n = Number((hexCmd || binCmd)![1]);
    if (Number.isSafeInteger(n)) {
      const hexStr = `0x${n.toString(16).toUpperCase()}`;
      const binStr = `0b${n.toString(2)}`;
      cards.push({
        id: 'card-radix',
        category: 'calc',
        title: tr('程序员进制转换', 'Programmer Radix Conversion'),
        priority: 174,
        rows: [
          { id: 'rx-hex', label: 'HEX', value: hexStr, copyText: hexStr, mono: true },
          { id: 'rx-dec', label: 'DEC', value: String(n), copyText: String(n), mono: true },
          { id: 'rx-bin', label: 'BIN', value: binStr, copyText: binStr, mono: true },
        ],
      });
    }
  } else {
    const mathVal = evaluateSafeMath(trimmed);
    if (mathVal !== null) {
      const strVal = String(mathVal);
      const rows: SuperResultRow[] = [
        {
          id: 'calc-dec',
          label: tr('计算结果', 'Result'),
          value: strVal,
          copyText: strVal,
          insertText: strVal,
          mono: true,
          badge: tr('Enter 复制', 'Enter to Copy'),
        },
      ];
      if (Number.isSafeInteger(mathVal) && mathVal >= 0 && mathVal <= 0xffffffff) {
        const hexStr = `0x${mathVal.toString(16).toUpperCase()}`;
        const binStr = `0b${mathVal.toString(2)}`;
        rows.push({
          id: 'calc-hex-bin',
          label: 'HEX / BIN',
          value: `${hexStr} · ${binStr}`,
          copyText: hexStr,
          mono: true,
        });
      }
      cards.push({
        id: 'card-calc',
        category: 'calc',
        title: tr('算式即时计算', 'Instant Calculator'),
        subtitle: `${trimmed.replace(/^=\s*/, '')} = ${mathVal.toLocaleString()}`,
        priority: 173,
        rows,
      });
    }
  }

  // --- H. Explicit & Auto Codec / Hash (`b64`, `url`, `unicode`, `md5`, `sha256`, `hash`) ---
  const b64Prefix = !isAutoClip ? trimmed.match(/^(?:b64|base64)\s+([\s\S]+)$/i) : null;
  const b64DecPrefix = !isAutoClip ? trimmed.match(/^(?:b64d|base64d)\s+([\s\S]+)$/i) : null;
  const urlPrefix = !isAutoClip ? trimmed.match(/^url\s+([\s\S]+)$/i) : null;
  const uniPrefix = !isAutoClip ? trimmed.match(/^unicode\s+([\s\S]+)$/i) : null;
  const hashPrefix = !isAutoClip
    ? trimmed.match(/^(?:hash|md5|sha256|sha)\s+([\s\S]+)$/i)
    : null;

  if (b64Prefix) {
    const target = b64Prefix[1];
    const encoded = encodeBase64Utf8(target);
    const decoded = decodeBase64Utf8(target);
    const rows: SuperResultRow[] = [];
    if (decoded && decoded !== target) {
      rows.push({
        id: 'b64-dec',
        label: tr('Base64 解码', 'Base64 Decoded'),
        value: decoded,
        copyText: decoded,
        mono: true,
      });
    }
    rows.push({
      id: 'b64-enc',
      label: tr('Base64 编码', 'Base64 Encoded'),
      value: encoded,
      copyText: encoded,
      mono: true,
    });
    cards.push({
      id: 'card-b64',
      category: 'codec',
      title: 'Base64 (UTF-8)',
      priority: 172,
      rows,
    });
  } else if (b64DecPrefix) {
    const decoded = decodeBase64Utf8(b64DecPrefix[1]);
    if (decoded !== null) {
      cards.push({
        id: 'card-b64d',
        category: 'codec',
        title: tr('Base64 解码结果', 'Base64 Decoded'),
        priority: 172,
        rows: [
          {
            id: 'b64d-val',
            label: 'UTF-8',
            value: decoded,
            copyText: decoded,
            mono: true,
          },
        ],
      });
    }
  } else {
    // Auto-detect standalone Base64 strings (e.g. copied ciphertexts with padding or length >= 12)
    const looksLikeB64 =
      trimmed.length >= 8 &&
      !/\s/.test(trimmed) &&
      (/^[A-Za-z0-9+/]+={1,2}$/.test(trimmed) ||
        (trimmed.length >= 16 &&
          trimmed.length % 4 === 0 &&
          /^[A-Za-z0-9+/]+$/.test(trimmed) &&
          /[0-9+/]/.test(trimmed) &&
          /[A-Z]/.test(trimmed) &&
          /[a-z]/.test(trimmed)));
    if (looksLikeB64 && !jwtCandidate.includes('.')) {
      const decoded = decodeBase64Utf8(trimmed);
      if (decoded && decoded.trim().length > 0) {
        cards.push({
          id: 'card-auto-b64',
          category: 'codec',
          title: tr('智能识别 · Base64 解码', 'Smart Match · Base64 Decoded'),
          priority: 165,
          rows: [
            {
              id: 'auto-b64-val',
              label: tr('解码明文', 'Plaintext'),
              value: decoded,
              copyText: decoded,
              mono: true,
            },
          ],
        });
      }
    }
  }

  if (urlPrefix) {
    const target = urlPrefix[1];
    let decoded: string | null = null;
    try {
      const d = decodeURIComponent(target);
      if (d !== target) decoded = d;
    } catch {
      // ignore malformed %
    }
    const encoded = encodeURIComponent(target);
    const rows: SuperResultRow[] = [];
    if (decoded) {
      rows.push({
        id: 'url-dec',
        label: tr('URL 解码', 'URL Decoded'),
        value: decoded,
        copyText: decoded,
        mono: true,
      });
    }
    rows.push({
      id: 'url-enc',
      label: tr('URL 编码', 'URL Encoded'),
      value: encoded,
      copyText: encoded,
      mono: true,
    });
    cards.push({
      id: 'card-url',
      category: 'codec',
      title: tr('URL 编解码', 'URL Encode / Decode'),
      priority: 171,
      rows,
    });
  } else if (/%[0-9A-Fa-f]{2}/.test(trimmed)) {
    try {
      const decoded = decodeURIComponent(trimmed);
      if (decoded !== trimmed) {
        cards.push({
          id: 'card-auto-url',
          category: 'codec',
          title: tr('智能识别 · URL 解码', 'Smart Match · URL Decoded'),
          priority: 164,
          rows: [
            {
              id: 'auto-url-val',
              label: tr('解码内容', 'Decoded'),
              value: decoded,
              copyText: decoded,
              mono: true,
            },
          ],
        });
      }
    } catch {
      // malformed percent sequence
    }
  }

  if (uniPrefix) {
    const target = uniPrefix[1];
    const hasEscapes = /\\u[0-9a-fA-F]{4}/.test(target);
    const unescaped = target.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) =>
      String.fromCharCode(parseInt(h, 16))
    );
    const escaped = Array.from(target)
      .map((ch) => {
        const code = ch.charCodeAt(0);
        return code > 127 ? `\\u${code.toString(16).padStart(4, '0')}` : ch;
      })
      .join('');
    const rows: SuperResultRow[] = [];
    if (hasEscapes) {
      rows.push({
        id: 'uni-dec',
        label: tr('Unicode 转中文', 'Unicode Unescaped'),
        value: unescaped,
        copyText: unescaped,
        mono: true,
      });
    }
    rows.push({
      id: 'uni-enc',
      label: tr('中文转 \\uXXXX', 'Unicode Escaped'),
      value: escaped,
      copyText: escaped,
      mono: true,
    });
    cards.push({
      id: 'card-unicode',
      category: 'codec',
      title: 'Unicode (\\uXXXX)',
      priority: 171,
      rows,
    });
  } else if (/(\\u[0-9a-fA-F]{4}){2,}/.test(trimmed)) {
    const unescaped = trimmed.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) =>
      String.fromCharCode(parseInt(h, 16))
    );
    cards.push({
      id: 'card-auto-unicode',
      category: 'codec',
      title: tr('智能识别 · Unicode 解码', 'Smart Match · Unicode Decoded'),
      priority: 164,
      rows: [
        {
          id: 'auto-uni-val',
          label: tr('解码文本', 'Unescaped'),
          value: unescaped,
          copyText: unescaped,
          mono: true,
        },
      ],
    });
  }

  if (hashPrefix) {
    const target = hashPrefix[1];
    const md5 = computeMd5Hex(target);
    const sha256 = computeSha256Hex(target);
    cards.push({
      id: 'card-hash',
      category: 'hash',
      title: tr('MD5 & SHA-256 摘要', 'MD5 & SHA-256 Digests'),
      subtitle: tr(`输入长度 ${target.length} 字符`, `Input length: ${target.length} chars`),
      priority: 172,
      rows: [
        { id: 'h-md5', label: 'MD5 (32)', value: md5, copyText: md5, mono: true },
        {
          id: 'h-md5-up',
          label: 'MD5 (UPPER)',
          value: md5.toUpperCase(),
          copyText: md5.toUpperCase(),
          mono: true,
        },
        { id: 'h-sha256', label: 'SHA-256', value: sha256, copyText: sha256, mono: true },
      ],
    });
  }

  // --- I. UUID v4 & Strong Password Generator ---
  if (!isAutoClip && /^(?:uuid|guid)$/i.test(trimmed)) {
    const u1 = generateUuidV4();
    const compact = u1.replace(/-/g, '');
    cards.push({
      id: 'card-uuid',
      category: 'uuid',
      title: tr('UUID v4 生成器', 'UUID v4 Generator'),
      priority: 175,
      rows: [
        { id: 'uuid-std', label: 'UUID v4', value: u1, copyText: u1, mono: true },
        {
          id: 'uuid-compact',
          label: tr('无连字符 (32位)', 'Compact (32 chars)'),
          value: compact,
          copyText: compact,
          mono: true,
        },
        {
          id: 'uuid-upper',
          label: tr('大写 UUID', 'Uppercase'),
          value: u1.toUpperCase(),
          copyText: u1.toUpperCase(),
          mono: true,
        },
      ],
    });
  }

  const pwdMatch = !isAutoClip
    ? trimmed.match(/^(?:pwd|pass|password|密码)(?:\s+(\d{1,2}))?$/i)
    : null;
  if (pwdMatch) {
    const len = pwdMatch[1] ? Number(pwdMatch[1]) : 20;
    const strong = generateStrongPassword(len, true);
    const alnum = generateStrongPassword(len, false);
    cards.push({
      id: 'card-pwd',
      category: 'uuid',
      title: tr(`随机高强度密码 (${Math.max(6, Math.min(64, len))} 位)`, `Strong Random Password (${Math.max(6, Math.min(64, len))} chars)`),
      priority: 175,
      rows: [
        {
          id: 'pwd-sym',
          label: tr('含特殊符号', 'With Symbols'),
          value: strong,
          copyText: strong,
          mono: true,
        },
        {
          id: 'pwd-alnum',
          label: tr('纯字母数字', 'Alphanumeric'),
          value: alnum,
          copyText: alnum,
          mono: true,
        },
      ],
    });
  }

  // --- J. Variable Naming Case Converter (`case ...` / `camel ...` / `snake ...`) ---
  const caseMatch = !isAutoClip
    ? trimmed.match(/^(?:case|camel|snake|pascal|kebab|命名)\s+(.+)$/i)
    : null;
  if (caseMatch) {
    const converted = convertIdentifierCases(caseMatch[1]);
    if (converted) {
      cards.push({
        id: 'card-case',
        category: 'case',
        title: tr('变量命名风格转换', 'Identifier Case Converter'),
        priority: 173,
        rows: Object.entries(converted).map(([k, v]) => ({
          id: `case-${k}`,
          label: k,
          value: v,
          copyText: v,
          mono: true,
        })),
      });
    }
  }

  // --- K. Cron Schedule Parser & Next 5 Trigger Times ---
  const cronPrefix = trimmed.match(/^cron\s+(.+)$/i);
  const cronCandidate = cronPrefix ? cronPrefix[1].trim() : trimmed;
  if (
    cronPrefix ||
    (/^[\d*/,-]+(?:\s+[\d*/,-]+){4}$/.test(cronCandidate) && cronCandidate.includes('*'))
  ) {
    const nextRuns = computeNextCronRuns(cronCandidate, 5, new Date(nowMs));
    if (nextRuns) {
      const formattedList = nextRuns.map((d) => formatLocalDateTime(d));
      cards.push({
        id: 'card-cron',
        category: 'cron',
        title: tr(`Cron 定时执行预测 (${cronCandidate})`, `Cron Next 5 Executions (${cronCandidate})`),
        subtitle: tr(`下次执行：${formattedList[0]}`, `Next trigger: ${formattedList[0]}`),
        priority: 172,
        rows: formattedList.map((tsStr, i) => ({
          id: `cron-run-${i}`,
          label: tr(`第 ${i + 1} 次`, `Run #${i + 1}`),
          value: tsStr,
          copyText: tsStr,
          mono: true,
        })),
      });
    }
  }

  // --- L. Regex Live Tester (`regex /pattern/flags sample` or `/pattern/flags sample`) ---
  const regexMatch = !isAutoClip
    ? trimmed.match(/^(?:regex\s+)?\/(.+)\/([gimsuy]*)\s+([\s\S]+)$/)
    : null;
  if (regexMatch) {
    const [, pattern, flags, sample] = regexMatch;
    try {
      const globalFlags = flags.includes('g') ? flags : `${flags}g`;
      const re = new RegExp(pattern, globalFlags);
      const matches = Array.from(sample.matchAll(re)).slice(0, 8);
      cards.push({
        id: 'card-regex',
        category: 'regex',
        title: tr(
          `正则匹配测试 · 命中 ${matches.length} 处`,
          `Regex Match Test · ${matches.length} match(es)`
        ),
        subtitle: `/${pattern}/${flags}`,
        priority: 172,
        rows:
          matches.length > 0
            ? matches.map((m, idx) => ({
                id: `re-m-${idx}`,
                label:
                  m.length > 1
                    ? tr(`匹配 #${idx + 1} (含分组)`, `Match #${idx + 1} (+groups)`)
                    : tr(`匹配 #${idx + 1}`, `Match #${idx + 1}`),
                value:
                  m.length > 1
                    ? `${m[0]}  ➔  [${m.slice(1).join(', ')}]`
                    : m[0],
                copyText: m[0],
                mono: true,
              }))
            : [
                {
                  id: 're-none',
                  label: tr('结果', 'Result'),
                  value: tr('无匹配项', 'No matches found'),
                  copyText: '',
                },
              ],
      });
    } catch (err) {
      cards.push({
        id: 'card-regex-err',
        category: 'regex',
        title: tr('正则表达式语法错误', 'Invalid Regular Expression'),
        subtitle: err instanceof Error ? err.message : String(err),
        priority: 170,
        rows: [],
      });
    }
  }

  return cards.sort((a, b) => b.priority - a.priority);
}

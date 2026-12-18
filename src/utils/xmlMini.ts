export interface MiniXmlNode {
  tag: string;
  attrs: Record<string, string>;
  children: Array<MiniXmlNode | string>;
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
};

export function decodeXmlEntities(input: string): string {
  if (!input.includes('&')) return input;
  return input.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (full, code: string) => {
    if (code.startsWith('#x') || code.startsWith('#X')) {
      const cp = Number.parseInt(code.slice(2), 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : full;
    }
    if (code.startsWith('#')) {
      const cp = Number.parseInt(code.slice(1), 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : full;
    }
    return NAMED_ENTITIES[code] ?? full;
  });
}

export function escapeXml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = attrRe.exec(raw)) !== null) {
    const key = m[1];
    if (!key) continue;
    const val = m[2] ?? m[3] ?? m[4] ?? '';
    attrs[key] = decodeXmlEntities(val);
  }
  return attrs;
}

const HTML_VOID_TAGS = new Set(['br', 'hr', 'img', 'input', 'meta', 'link', 'col']);

/**
 * Lightweight zero-dependency XML/HTML-fragment parser supporting namespaces,
 * CDATA, comments, self-closing tags, and optional HTML void-tag semantics.
 */
export function parseXml(source: string, options?: { htmlMode?: boolean }): MiniXmlNode {
  const htmlMode = Boolean(options?.htmlMode);
  const root: MiniXmlNode = { tag: '#root', attrs: {}, children: [] };
  const stack: MiniXmlNode[] = [root];

  const len = source.length;
  let pos = 0;

  while (pos < len) {
    const lt = source.indexOf('<', pos);
    if (lt === -1) {
      const text = decodeXmlEntities(source.slice(pos));
      if (text) stack[stack.length - 1].children.push(text);
      break;
    }

    if (lt > pos) {
      const text = decodeXmlEntities(source.slice(pos, lt));
      if (text) stack[stack.length - 1].children.push(text);
    }

    if (source.startsWith('<!--', lt)) {
      const endComment = source.indexOf('-->', lt + 4);
      pos = endComment === -1 ? len : endComment + 3;
      continue;
    }

    if (source.startsWith('<![CDATA[', lt)) {
      const endCdata = source.indexOf(']]>', lt + 9);
      if (endCdata === -1) {
        stack[stack.length - 1].children.push(source.slice(lt + 9));
        break;
      }
      stack[stack.length - 1].children.push(source.slice(lt + 9, endCdata));
      pos = endCdata + 3;
      continue;
    }

    if (source.startsWith('<?', lt) || source.startsWith('<!', lt)) {
      const endPi = source.indexOf('>', lt + 2);
      pos = endPi === -1 ? len : endPi + 1;
      continue;
    }

    // Find closing '>' outside quoted attribute values
    let gt = lt + 1;
    let quote: '"' | "'" | null = null;
    while (gt < len) {
      const ch = source[gt];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        break;
      }
      gt += 1;
    }

    if (gt >= len) break;
    const rawInside = source.slice(lt + 1, gt).trim();
    pos = gt + 1;

    if (!rawInside) continue;

    if (rawInside.startsWith('/')) {
      const closeName = rawInside.slice(1).trim();
      const closeLower = closeName.toLowerCase();
      for (let i = stack.length - 1; i >= 1; i--) {
        const stackTag = stack[i].tag;
        if (htmlMode ? stackTag.toLowerCase() === closeLower : stackTag === closeName) {
          stack.length = i;
          break;
        }
      }
      continue;
    }

    const selfClosing = rawInside.endsWith('/');
    const body = selfClosing ? rawInside.slice(0, -1).trim() : rawInside;
    const spaceIdx = body.search(/\s/);
    const tagRaw = spaceIdx === -1 ? body : body.slice(0, spaceIdx);
    const tag = htmlMode ? tagRaw.toLowerCase() : tagRaw;
    const attrStr = spaceIdx === -1 ? '' : body.slice(spaceIdx + 1);
    const node: MiniXmlNode = {
      tag,
      attrs: attrStr ? parseAttributes(attrStr) : {},
      children: [],
    };
    stack[stack.length - 1].children.push(node);

    const isVoid = selfClosing || (htmlMode && HTML_VOID_TAGS.has(tag));
    if (!isVoid) {
      stack.push(node);
    }
  }

  return root;
}

export function isXmlNode(child: MiniXmlNode | string): child is MiniXmlNode {
  return typeof child !== 'string';
}

export function matchTagName(actual: string, expected: string): boolean {
  if (actual === expected) return true;
  const colonIdx = actual.indexOf(':');
  if (colonIdx !== -1 && actual.slice(colonIdx + 1) === expected) return true;
  return false;
}

export function findChild(node: MiniXmlNode, tagName: string): MiniXmlNode | undefined {
  for (const child of node.children) {
    if (isXmlNode(child) && matchTagName(child.tag, tagName)) {
      return child;
    }
  }
  return undefined;
}

export function findChildren(node: MiniXmlNode, tagName: string): MiniXmlNode[] {
  const out: MiniXmlNode[] = [];
  for (const child of node.children) {
    if (isXmlNode(child) && matchTagName(child.tag, tagName)) {
      out.push(child);
    }
  }
  return out;
}

export function findDescendants(node: MiniXmlNode, tagName: string): MiniXmlNode[] {
  const out: MiniXmlNode[] = [];
  const walk = (cur: MiniXmlNode) => {
    for (const child of cur.children) {
      if (!isXmlNode(child)) continue;
      if (matchTagName(child.tag, tagName)) {
        out.push(child);
      }
      walk(child);
    }
  };
  walk(node);
  return out;
}

export function getAttr(node: MiniXmlNode | undefined, name: string): string | undefined {
  if (!node) return undefined;
  if (name in node.attrs) return node.attrs[name];
  const suffix = `:${name}`;
  for (const [k, v] of Object.entries(node.attrs)) {
    if (k === name || k.endsWith(suffix)) return v;
  }
  return undefined;
}

export function getTextContent(node: MiniXmlNode): string {
  let out = '';
  for (const child of node.children) {
    if (typeof child === 'string') {
      out += child;
    } else {
      out += getTextContent(child);
    }
  }
  return out;
}

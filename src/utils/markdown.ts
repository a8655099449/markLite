import type {
  CodeToken,
  DocumentStats,
  FormatActionType,
  HeadingItem,
  InlineToken,
  ListItemNode,
  ParsedBlock,
  TableAlign,
} from '../types/editor';

export function slugifyHeading(text: string, index: number): string {
  const cleaned = text
    .trim()
    .toLowerCase()
    .replace(/[`*_~[\]()!<>]/g, '')
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}-]/gu, '');
  return cleaned ? `h-${cleaned}-${index}` : `h-section-${index}`;
}

export function sanitizeUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '#';
  const lower = trimmed.toLowerCase().replace(/\s+/g, '');
  if (lower.startsWith('javascript:') || lower.startsWith('vbscript:')) {
    return '#';
  }
  if (lower.startsWith('data:')) {
    if (/^data:image\/(png|jpeg|jpg|gif|webp);base64,[a-z0-9+/=]+$/i.test(lower)) {
      return trimmed;
    }
    return '#';
  }
  return trimmed;
}

export function resolveImageSrc(
  rawSrc: string,
  assets?: Record<string, string>,
  docFilePath?: string
): string {
  const safe = sanitizeUrl(rawSrc);
  if (docFilePath) {
    const scoped = assets?.[`${docFilePath}::${safe}`];
    if (scoped) return sanitizeUrl(scoped);
  }
  const directMapped = assets?.[safe];
  if (directMapped) return sanitizeUrl(directMapped);

  if (safe.startsWith('asset://')) {
    const assetId = safe.slice('asset://'.length);
    const mapped = assets?.[assetId];
    return mapped ? sanitizeUrl(mapped) : '';
  }
  return safe;
}

export function extractImageSources(markdown: string): string[] {
  const sources = new Set<string>();
  const blocks = parseMarkdownBlocks(markdown);

  const collectTokens = (tokens: InlineToken[]) => {
    for (const tok of tokens) {
      if (tok.type === 'image' && tok.src) {
        sources.add(tok.src);
      } else if (
        tok.type === 'bold' ||
        tok.type === 'italic' ||
        tok.type === 'strike' ||
        tok.type === 'highlight'
      ) {
        collectTokens(tok.children);
      } else if (tok.type === 'link') {
        collectTokens(tok.label);
      }
    }
  };

  for (const block of blocks) {
    if (block.type === 'heading') {
      collectTokens(block.tokens);
    } else if (block.type === 'paragraph') {
      block.lines.forEach(collectTokens);
    } else if (block.type === 'blockquote') {
      block.paragraphs.forEach(collectTokens);
    } else if (block.type === 'list') {
      block.items.forEach((item) => collectTokens(item.tokens));
    } else if (block.type === 'table') {
      block.headers.forEach(collectTokens);
      block.rows.forEach((row) => row.forEach(collectTokens));
    }
  }

  return Array.from(sources);
}

export function parseInlineTokens(input: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  let i = 0;
  let plainBuffer = '';

  const flushPlain = () => {
    if (plainBuffer) {
      tokens.push({ type: 'text', value: plainBuffer });
      plainBuffer = '';
    }
  };

  while (i < input.length) {
    // Escaped character
    if (input[i] === '\\' && i + 1 < input.length) {
      plainBuffer += input[i + 1];
      i += 2;
      continue;
    }

    // Inline code `...`
    if (input[i] === '`') {
      const closeIdx = input.indexOf('`', i + 1);
      if (closeIdx !== -1) {
        flushPlain();
        tokens.push({ type: 'code', value: input.slice(i + 1, closeIdx) });
        i = closeIdx + 1;
        continue;
      }
    }

    // Image ![alt](src)
    if (input[i] === '!' && input[i + 1] === '[') {
      const closeBracket = input.indexOf(']', i + 2);
      if (closeBracket !== -1 && input[closeBracket + 1] === '(') {
        const closeParen = input.indexOf(')', closeBracket + 2);
        if (closeParen !== -1) {
          flushPlain();
          const alt = input.slice(i + 2, closeBracket);
          const src = sanitizeUrl(input.slice(closeBracket + 2, closeParen));
          tokens.push({ type: 'image', alt, src });
          i = closeParen + 1;
          continue;
        }
      }
    }

    // Link [label](href)
    if (input[i] === '[') {
      const closeBracket = input.indexOf(']', i + 1);
      if (closeBracket !== -1 && input[closeBracket + 1] === '(') {
        const closeParen = input.indexOf(')', closeBracket + 2);
        if (closeParen !== -1) {
          flushPlain();
          const labelRaw = input.slice(i + 1, closeBracket);
          const href = sanitizeUrl(input.slice(closeBracket + 2, closeParen));
          tokens.push({
            type: 'link',
            label: parseInlineTokens(labelRaw),
            href,
          });
          i = closeParen + 1;
          continue;
        }
      }
    }

    // Bold **...** or __...__
    if (
      (input[i] === '*' && input[i + 1] === '*') ||
      (input[i] === '_' && input[i + 1] === '_')
    ) {
      const marker = input.slice(i, i + 2);
      const closeIdx = input.indexOf(marker, i + 2);
      if (closeIdx !== -1 && closeIdx > i + 2) {
        flushPlain();
        tokens.push({
          type: 'bold',
          children: parseInlineTokens(input.slice(i + 2, closeIdx)),
        });
        i = closeIdx + 2;
        continue;
      }
    }

    // Strikethrough ~~...~~
    if (input[i] === '~' && input[i + 1] === '~') {
      const closeIdx = input.indexOf('~~', i + 2);
      if (closeIdx !== -1 && closeIdx > i + 2) {
        flushPlain();
        tokens.push({
          type: 'strike',
          children: parseInlineTokens(input.slice(i + 2, closeIdx)),
        });
        i = closeIdx + 2;
        continue;
      }
    }

    // Highlight ==...==
    if (input[i] === '=' && input[i + 1] === '=') {
      const closeIdx = input.indexOf('==', i + 2);
      if (closeIdx !== -1 && closeIdx > i + 2) {
        flushPlain();
        tokens.push({
          type: 'highlight',
          children: parseInlineTokens(input.slice(i + 2, closeIdx)),
        });
        i = closeIdx + 2;
        continue;
      }
    }

    // Italic *...* or _..._
    if (input[i] === '*' || input[i] === '_') {
      const marker = input[i];
      const closeIdx = input.indexOf(marker, i + 1);
      if (
        closeIdx !== -1 &&
        closeIdx > i + 1 &&
        input[i + 1] !== ' ' &&
        input[closeIdx - 1] !== ' '
      ) {
        flushPlain();
        tokens.push({
          type: 'italic',
          children: parseInlineTokens(input.slice(i + 1, closeIdx)),
        });
        i = closeIdx + 1;
        continue;
      }
    }

    plainBuffer += input[i];
    i += 1;
  }

  flushPlain();
  return tokens;
}

const CODE_KEYWORDS = new Set([
  'const',
  'let',
  'var',
  'function',
  'return',
  'if',
  'else',
  'for',
  'while',
  'import',
  'from',
  'export',
  'default',
  'interface',
  'type',
  'class',
  'extends',
  'async',
  'await',
  'new',
  'try',
  'catch',
  'fn',
  'pub',
  'struct',
  'enum',
  'impl',
  'use',
  'mod',
  'match',
  'mut',
  'def',
  'elif',
  'None',
  'True',
  'False',
  'true',
  'false',
  'null',
  'undefined',
]);

export function highlightCodeTokens(code: string): CodeToken[] {
  const tokens: CodeToken[] = [];
  const regex =
    /(\/\/[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\b(\d+(?:\.\d+)?)\b|\b([A-Za-z_][A-Za-z0-9_]*)\b/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(code)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: 'plain', value: code.slice(lastIndex, match.index) });
    }
    const [full, comment, str, num, word] = match;
    if (comment) {
      tokens.push({ type: 'comment', value: full });
    } else if (str) {
      tokens.push({ type: 'string', value: full });
    } else if (num) {
      tokens.push({ type: 'number', value: full });
    } else if (word && CODE_KEYWORDS.has(word)) {
      tokens.push({ type: 'keyword', value: full });
    } else {
      tokens.push({ type: 'plain', value: full });
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < code.length) {
    tokens.push({ type: 'plain', value: code.slice(lastIndex) });
  }

  return tokens;
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  const cells = stripTableOuterPipes(trimmed);
  if (cells.length === 0) return false;
  return cells.every((cell) => /^:?-{2,}:?$/.test(cell.trim()));
}

function stripTableOuterPipes(line: string): string[] {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  return s.split('|');
}

function parseTableAlignments(sepLine: string): TableAlign[] {
  return stripTableOuterPipes(sepLine).map((cell) => {
    const c = cell.trim();
    if (c.startsWith(':') && c.endsWith(':')) return 'center';
    if (c.endsWith(':')) return 'right';
    return 'left';
  });
}

function isListLine(line: string): boolean {
  return /^\s*(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+\.\s+)/.test(line);
}

function isHrLine(line: string): boolean {
  return /^(?:-\s*){3,}$|^(?:\*\s*){3,}$|^(?:_\s*){3,}$/.test(line.trim());
}

function matchHeadingLine(
  line: string
): { level: 1 | 2 | 3 | 4 | 5 | 6; text: string } | null {
  const m = line.match(/^(#{1,6})(?:\s+(.*?))?\s*$/);
  if (!m) return null;
  const level = m[1].length as 1 | 2 | 3 | 4 | 5 | 6;
  const rawText = (m[2] ?? '').replace(/\s+#+\s*$/, '').trim();
  return { level, text: rawText };
}

function isFenceStart(line: string): RegExpMatchArray | null {
  return line.match(/^(\s*)(```+|~~~+)\s*([^\s`~]*)/);
}

function isTableStart(lines: string[], idx: number): boolean {
  return (
    lines[idx].includes('|') &&
    idx + 1 < lines.length &&
    isTableSeparatorLine(lines[idx + 1])
  );
}

function startsSpecialBlock(lines: string[], idx: number): boolean {
  const line = lines[idx];
  if (line.trim() === '') return true;
  if (isFenceStart(line)) return true;
  if (matchHeadingLine(line)) return true;
  if (isHrLine(line)) return true;
  if (isTableStart(lines, idx)) return true;
  if (line.trimStart().startsWith('>')) return true;
  if (isListLine(line)) return true;
  return false;
}

export function parseMarkdownBlocks(markdown: string): ParsedBlock[] {
  const normalized = markdown.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const blocks: ParsedBlock[] = [];
  let i = 0;
  let headingCounter = 0;

  while (i < lines.length) {
    const prevI = i;
    const line = lines[i];

    // Skip blank lines
    if (line.trim() === '') {
      i += 1;
      continue;
    }

    // 1. Fenced code block ``` or ~~~
    const fenceMatch = isFenceStart(line);
    if (fenceMatch) {
      const fence = fenceMatch[2];
      const language = fenceMatch[3] || '';
      const startLine = i;
      i += 1;
      const codeLines: string[] = [];
      while (i < lines.length && !lines[i].trim().startsWith(fence)) {
        codeLines.push(lines[i]);
        i += 1;
      }
      const endLine = i < lines.length ? i : lines.length - 1;
      if (i < lines.length) {
        i += 1;
      }
      const code = codeLines.join('\n');
      blocks.push({
        id: `blk-${startLine}`,
        type: 'code',
        language,
        code,
        codeTokens: highlightCodeTokens(code),
        raw: lines.slice(startLine, endLine + 1).join('\n'),
        startLine,
        endLine,
      });
      continue;
    }

    // 2. ATX Heading # .. ###### (including empty "# " / "## " while typing)
    const headingMatch = matchHeadingLine(line);
    if (headingMatch) {
      const { level, text } = headingMatch;
      const headingId = slugifyHeading(text || 'heading', headingCounter++);
      blocks.push({
        id: `blk-${i}`,
        type: 'heading',
        level,
        headingId,
        text,
        tokens: text ? parseInlineTokens(text) : [],
        raw: line,
        startLine: i,
        endLine: i,
      });
      i += 1;
      continue;
    }

    // 3. Horizontal rule
    if (isHrLine(line)) {
      blocks.push({
        id: `blk-${i}`,
        type: 'hr',
        raw: line,
        startLine: i,
        endLine: i,
      });
      i += 1;
      continue;
    }

    // 4. GFM Table
    if (isTableStart(lines, i)) {
      const startLine = i;
      const headerCells = stripTableOuterPipes(lines[i]).map((cell) =>
        parseInlineTokens(cell.trim())
      );
      const alignments = parseTableAlignments(lines[i + 1]);
      i += 2;
      const rows: InlineToken[][][] = [];
      while (i < lines.length && lines[i].trim() !== '' && lines[i].includes('|')) {
        const rowCells = stripTableOuterPipes(lines[i]).map((cell) =>
          parseInlineTokens(cell.trim())
        );
        rows.push(rowCells);
        i += 1;
      }
      const endLine = i - 1;
      blocks.push({
        id: `blk-${startLine}`,
        type: 'table',
        headers: headerCells,
        alignments,
        rows,
        raw: lines.slice(startLine, endLine + 1).join('\n'),
        startLine,
        endLine,
      });
      continue;
    }

    // 5. Blockquote > ...
    if (line.trimStart().startsWith('>')) {
      const startLine = i;
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trimStart().startsWith('>')) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
        i += 1;
      }
      const endLine = i - 1;
      const paragraphs: InlineToken[][] = [];
      let currentPara: string[] = [];
      for (const qLine of quoteLines) {
        if (qLine.trim() === '') {
          if (currentPara.length > 0) {
            paragraphs.push(parseInlineTokens(currentPara.join(' ')));
            currentPara = [];
          }
        } else {
          currentPara.push(qLine.trim());
        }
      }
      if (currentPara.length > 0) {
        paragraphs.push(parseInlineTokens(currentPara.join(' ')));
      }
      blocks.push({
        id: `blk-${startLine}`,
        type: 'blockquote',
        paragraphs: paragraphs.length > 0 ? paragraphs : [[{ type: 'text', value: '' }]],
        raw: lines.slice(startLine, endLine + 1).join('\n'),
        startLine,
        endLine,
      });
      continue;
    }

    // 6. List (unordered, ordered, task list)
    if (isListLine(line)) {
      const startLine = i;
      const items: ListItemNode[] = [];
      while (i < lines.length && isListLine(lines[i])) {
        const current = lines[i];
        const indentMatch = current.match(/^(\s*)/);
        const indent = indentMatch ? Math.floor(indentMatch[1].length / 2) : 0;

        const taskMatch = current.match(/^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/);
        if (taskMatch) {
          items.push({
            lineIndex: i,
            indent,
            ordered: false,
            isTask: true,
            checked: taskMatch[1].toLowerCase() === 'x',
            tokens: parseInlineTokens(taskMatch[2]),
          });
        } else {
          const orderedMatch = current.match(/^\s*(\d+)\.\s+(.*)$/);
          if (orderedMatch) {
            items.push({
              lineIndex: i,
              indent,
              ordered: true,
              orderNumber: Number(orderedMatch[1]),
              isTask: false,
              tokens: parseInlineTokens(orderedMatch[2]),
            });
          } else {
            const ulMatch = current.match(/^\s*[-*+]\s+(.*)$/);
            items.push({
              lineIndex: i,
              indent,
              ordered: false,
              isTask: false,
              tokens: parseInlineTokens(ulMatch ? ulMatch[1] : current.trim()),
            });
          }
        }
        i += 1;
      }
      const endLine = i - 1;
      const firstOrdered = items.length > 0 ? items[0].ordered : false;
      blocks.push({
        id: `blk-${startLine}`,
        type: 'list',
        ordered: firstOrdered,
        items,
        raw: lines.slice(startLine, endLine + 1).join('\n'),
        startLine,
        endLine,
      });
      continue;
    }

    // 7. Paragraph fallback — unconditionally consume current line first so i strictly advances
    const startLine = i;
    const paraLines: string[] = [lines[i]];
    i += 1;
    while (i < lines.length && !startsSpecialBlock(lines, i)) {
      paraLines.push(lines[i]);
      i += 1;
    }
    if (i <= prevI) {
      i = prevI + 1;
    }
    const endLine = i - 1;
    blocks.push({
      id: `blk-${startLine}`,
      type: 'paragraph',
      lines: paraLines.map((l) => parseInlineTokens(l)),
      raw: lines.slice(startLine, endLine + 1).join('\n'),
      startLine,
      endLine,
    });
  }

  return blocks;
}

export function extractHeadings(markdown: string): HeadingItem[] {
  const blocks = parseMarkdownBlocks(markdown);
  const headings: HeadingItem[] = [];
  for (const block of blocks) {
    if (block.type === 'heading' && block.text.trim() !== '') {
      headings.push({
        id: block.headingId,
        level: block.level,
        text: block.text.replace(/[`*_~]/g, ''),
        line: block.startLine + 1,
      });
    }
  }
  return headings;
}

export function toggleTaskAtLine(markdown: string, lineIndex: number): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  if (lineIndex < 0 || lineIndex >= lines.length) return markdown;
  const target = lines[lineIndex];
  if (/^(\s*[-*+]\s+\[) (\].*)$/.test(target)) {
    lines[lineIndex] = target.replace(/^(\s*[-*+]\s+\[) (\].*)$/, '$1x$2');
  } else if (/^(\s*[-*+]\s+\[)[xX](\].*)$/.test(target)) {
    lines[lineIndex] = target.replace(/^(\s*[-*+]\s+\[)[xX](\].*)$/, '$1 $2');
  }
  return lines.join('\n');
}

export function replaceBlockLines(
  markdown: string,
  startLine: number,
  endLine: number,
  replacement: string
): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const before = lines.slice(0, startLine);
  const after = lines.slice(endLine + 1);
  const mid = replacement === '' ? [] : replacement.replace(/\r\n/g, '\n').split('\n');
  return [...before, ...mid, ...after].join('\n');
}

export function calculateStats(markdown: string): DocumentStats {
  const normalized = markdown.replace(/\r\n/g, '\n');
  const cjkMatches = normalized.match(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g);
  const cjkChars = cjkMatches ? cjkMatches.length : 0;

  const withoutCjk = normalized
    .replace(/^\s*[-*+]\s+\[[ xX]\]\s+/gm, ' ')
    .replace(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g, ' ')
    .replace(/[`#*_\-[\]()>|~]/g, ' ');
  const latinMatches = withoutCjk.trim().match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g);
  const latinWords = latinMatches ? latinMatches.length : 0;

  const totalUnits = cjkChars + latinWords;
  const charCount = normalized.replace(/\s/g, '').length;
  const lineCount = normalized === '' ? 1 : normalized.split('\n').length;
  const readingMinutes = totalUnits === 0 ? 0 : Math.max(1, Math.ceil(totalUnits / 320));
  const byteSize = new TextEncoder().encode(normalized).length;

  const openTasks = normalized.match(/^\s*[-*+]\s+\[ \]\s+/gm);
  const doneTasks = normalized.match(/^\s*[-*+]\s+\[[xX]\]\s+/gm);
  const taskDone = doneTasks ? doneTasks.length : 0;
  const taskTotal = (openTasks ? openTasks.length : 0) + taskDone;

  return {
    cjkChars,
    latinWords,
    totalUnits,
    charCount,
    lineCount,
    readingMinutes,
    byteSize,
    taskTotal,
    taskDone,
  };
}

export interface TextEditResult {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

export function applyFormatAction(
  text: string,
  selStart: number,
  selEnd: number,
  action: FormatActionType
): TextEditResult {
  const before = text.slice(0, selStart);
  const selected = text.slice(selStart, selEnd);
  const after = text.slice(selEnd);

  const wrapInline = (prefix: string, suffix: string, placeholder: string): TextEditResult => {
    if (
      selected.startsWith(prefix) &&
      selected.endsWith(suffix) &&
      selected.length >= prefix.length + suffix.length
    ) {
      const unwrapped = selected.slice(prefix.length, selected.length - suffix.length);
      return {
        value: before + unwrapped + after,
        selectionStart: selStart,
        selectionEnd: selStart + unwrapped.length,
      };
    }
    const content = selected || placeholder;
    const next = before + prefix + content + suffix + after;
    return {
      value: next,
      selectionStart: selStart + prefix.length,
      selectionEnd: selStart + prefix.length + content.length,
    };
  };

  const prefixLine = (prefix: string, placeholder: string): TextEditResult => {
    const lineStart = before.lastIndexOf('\n') + 1;
    const linePrefix = text.slice(lineStart, selStart);
    const content = selected || placeholder;
    if (linePrefix === '' && text.slice(selStart).startsWith(prefix)) {
      return {
        value: text.slice(0, selStart) + text.slice(selStart + prefix.length),
        selectionStart: selStart,
        selectionEnd: Math.max(selStart, selEnd - prefix.length),
      };
    }
    const needNewline = lineStart < selStart && linePrefix.trim() !== '' ? '\n' : '';
    const insert = `${needNewline}${prefix}${content}`;
    const startPos = selStart + needNewline.length + prefix.length;
    return {
      value: before + insert + after,
      selectionStart: startPos,
      selectionEnd: startPos + content.length,
    };
  };

  switch (action) {
    case 'bold':
      return wrapInline('**', '**', '加粗文本');
    case 'italic':
      return wrapInline('*', '*', '斜体文本');
    case 'strike':
      return wrapInline('~~', '~~', '删除线');
    case 'code':
      return wrapInline('`', '`', 'code');
    case 'link': {
      const label = selected || '链接标题';
      const url = 'https://example.com';
      const insert = `[${label}](${url})`;
      return {
        value: before + insert + after,
        selectionStart: selStart + label.length + 3,
        selectionEnd: selStart + label.length + 3 + url.length,
      };
    }
    case 'h1':
      return prefixLine('# ', '一级标题');
    case 'h2':
      return prefixLine('## ', '二级标题');
    case 'h3':
      return prefixLine('### ', '三级标题');
    case 'quote':
      return prefixLine('> ', '引用内容');
    case 'ul':
      return prefixLine('- ', '列表项');
    case 'ol':
      return prefixLine('1. ', '列表项');
    case 'task':
      return prefixLine('- [ ] ', '待办事项');
    case 'codeblock': {
      const body = selected || '// 在此输入代码';
      const prefix = before.endsWith('\n') || before === '' ? '```ts\n' : '\n```ts\n';
      const suffix = '\n```\n';
      const start = selStart + prefix.length;
      return {
        value: before + prefix + body + suffix + after,
        selectionStart: start,
        selectionEnd: start + body.length,
      };
    }
    case 'table': {
      const tpl =
        (before.endsWith('\n') || before === '' ? '' : '\n') +
        '| 模块 | 体积占用 | 说明 |\n| :--- | :---: | :--- |\n| 核心解析器 | 4.2 KB | 零依赖纯 TypeScript 实现 |\n| 主题引擎 | 1.8 KB | CSS 变量瞬时切换 |\n';
      return {
        value: before + tpl + after,
        selectionStart: selStart + tpl.length,
        selectionEnd: selStart + tpl.length,
      };
    }
    case 'hr': {
      const tpl = (before.endsWith('\n') || before === '' ? '' : '\n') + '\n---\n\n';
      return {
        value: before + tpl + after,
        selectionStart: selStart + tpl.length,
        selectionEnd: selStart + tpl.length,
      };
    }
  }
}

export function handleSmartEnter(
  text: string,
  cursorPos: number
): TextEditResult | null {
  const before = text.slice(0, cursorPos);
  const after = text.slice(cursorPos);
  const lineStart = before.lastIndexOf('\n') + 1;
  const currentLine = before.slice(lineStart);

  // Task item continuation
  const taskMatch = currentLine.match(/^(\s*[-*+]\s+)\[[ xX]\]\s+(.*)$/);
  if (taskMatch) {
    if (taskMatch[2].trim() === '') {
      // Empty task item -> exit list
      const next = text.slice(0, lineStart) + '\n' + after;
      return {
        value: next,
        selectionStart: lineStart + 1,
        selectionEnd: lineStart + 1,
      };
    }
    const prefix = `\n${taskMatch[1]}[ ] `;
    return {
      value: before + prefix + after,
      selectionStart: cursorPos + prefix.length,
      selectionEnd: cursorPos + prefix.length,
    };
  }

  // Unordered list continuation
  const ulMatch = currentLine.match(/^(\s*[-*+]\s+)(.*)$/);
  if (ulMatch) {
    if (ulMatch[2].trim() === '') {
      const next = text.slice(0, lineStart) + '\n' + after;
      return {
        value: next,
        selectionStart: lineStart + 1,
        selectionEnd: lineStart + 1,
      };
    }
    const prefix = `\n${ulMatch[1]}`;
    return {
      value: before + prefix + after,
      selectionStart: cursorPos + prefix.length,
      selectionEnd: cursorPos + prefix.length,
    };
  }

  // Ordered list continuation
  const olMatch = currentLine.match(/^(\s*)(\d+)\.\s+(.*)$/);
  if (olMatch) {
    if (olMatch[3].trim() === '') {
      const next = text.slice(0, lineStart) + '\n' + after;
      return {
        value: next,
        selectionStart: lineStart + 1,
        selectionEnd: lineStart + 1,
      };
    }
    const nextNum = Number(olMatch[2]) + 1;
    const prefix = `\n${olMatch[1]}${nextNum}. `;
    return {
      value: before + prefix + after,
      selectionStart: cursorPos + prefix.length,
      selectionEnd: cursorPos + prefix.length,
    };
  }

  return null;
}

export function insertImageMarkdown(
  text: string,
  selStart: number,
  selEnd: number,
  alt: string,
  uri: string
): TextEditResult {
  const before = text.slice(0, selStart);
  const after = text.slice(selEnd);
  const safeAlt = alt.replace(/[[\]\n\r]/g, '').trim() || '图片';
  const lead = before === '' || before.endsWith('\n') ? '' : '\n';
  const trail = after.startsWith('\n') ? '' : '\n';
  const snippet = `${lead}![${safeAlt}](${uri})${trail}`;
  const cursor = selStart + snippet.length;
  return {
    value: before + snippet + after,
    selectionStart: cursor,
    selectionEnd: cursor,
  };
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function inlineTokensToSafeHtml(
  tokens: InlineToken[],
  assets?: Record<string, string>,
  docFilePath?: string
): string {
  return tokens
    .map((tok) => {
      switch (tok.type) {
        case 'text':
          return escapeHtml(tok.value);
        case 'code':
          return `<code>${escapeHtml(tok.value)}</code>`;
        case 'bold':
          return `<strong>${inlineTokensToSafeHtml(tok.children, assets, docFilePath)}</strong>`;
        case 'italic':
          return `<em>${inlineTokensToSafeHtml(tok.children, assets, docFilePath)}</em>`;
        case 'strike':
          return `<del>${inlineTokensToSafeHtml(tok.children, assets, docFilePath)}</del>`;
        case 'highlight':
          return `<mark>${inlineTokensToSafeHtml(tok.children, assets, docFilePath)}</mark>`;
        case 'link':
          return `<a href="${escapeHtml(sanitizeUrl(tok.href))}" target="_blank" rel="noopener noreferrer">${inlineTokensToSafeHtml(tok.label, assets, docFilePath)}</a>`;
        case 'image': {
          const resolved = resolveImageSrc(tok.src, assets, docFilePath) || '#';
          return `<img src="${escapeHtml(resolved)}" alt="${escapeHtml(tok.alt)}" class="md-export-img" />`;
        }
      }
    })
    .join('');
}

export function exportStandaloneHtml(
  title: string,
  markdown: string,
  assets?: Record<string, string>,
  docFilePath?: string
): string {
  const blocks = parseMarkdownBlocks(markdown);
  const bodyHtml = blocks
    .map((blk) => {
      switch (blk.type) {
        case 'heading':
          return `<h${blk.level} id="${escapeHtml(blk.headingId)}">${inlineTokensToSafeHtml(blk.tokens, assets, docFilePath)}</h${blk.level}>`;
        case 'paragraph':
          return `<p>${blk.lines.map((l) => inlineTokensToSafeHtml(l, assets, docFilePath)).join('<br />')}</p>`;
        case 'code':
          return `<pre><code>${escapeHtml(blk.code)}</code></pre>`;
        case 'blockquote':
          return `<blockquote>${blk.paragraphs.map((p) => `<p>${inlineTokensToSafeHtml(p, assets, docFilePath)}</p>`).join('')}</blockquote>`;
        case 'hr':
          return '<hr />';
        case 'list': {
          const tag = blk.ordered ? 'ol' : 'ul';
          const items = blk.items
            .map((item) => {
              if (item.isTask) {
                const checkedAttr = item.checked ? ' checked disabled' : ' disabled';
                return `<li class="task-li"><input type="checkbox"${checkedAttr} /> ${inlineTokensToSafeHtml(item.tokens, assets, docFilePath)}</li>`;
              }
              return `<li>${inlineTokensToSafeHtml(item.tokens, assets, docFilePath)}</li>`;
            })
            .join('');
          return `<${tag}>${items}</${tag}>`;
        }
        case 'table': {
          const ths = blk.headers
            .map(
              (h, idx) =>
                `<th class="align-${blk.alignments[idx] || 'left'}">${inlineTokensToSafeHtml(h, assets, docFilePath)}</th>`
            )
            .join('');
          const trs = blk.rows
            .map(
              (row) =>
                `<tr>${row
                  .map(
                    (cell, idx) =>
                      `<td class="align-${blk.alignments[idx] || 'left'}">${inlineTokensToSafeHtml(cell, assets, docFilePath)}</td>`
                  )
                  .join('')}</tr>`
            )
            .join('');
          return `<table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>`;
        }
      }
    })
    .join('\n');

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(title)}</title>
<style>
  body { max-width: 760px; margin: 48px auto; padding: 0 24px; font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif; color: #18181b; line-height: 1.75; background: #fafafa; }
  h1, h2, h3 { line-height: 1.3; letter-spacing: -0.02em; }
  h1 { border-bottom: 1px solid #e4e4e7; padding-bottom: 10px; }
  pre { background: #f4f4f5; border: 1px solid #e4e4e7; border-radius: 10px; padding: 16px; overflow-x: auto; }
  code { font-family: "JetBrains Mono", Menlo, monospace; font-size: 0.9em; background: #f4f4f5; padding: 2px 5px; border-radius: 4px; }
  pre code { background: none; padding: 0; }
  blockquote { margin: 16px 0; padding: 12px 18px; background: #f3f4f6; border: 1px solid #e4e4e7; border-radius: 10px; color: #52525b; }
  table { width: 100%; border-collapse: collapse; margin: 16px 0; }
  th, td { border: 1px solid #e4e4e7; padding: 8px 12px; }
  th { background: #f3f4f6; }
  .md-export-img { max-width: 100%; border-radius: 10px; margin: 12px 0; }
  .task-li { list-style: none; }
  .align-left { text-align: left; }
  .align-center { text-align: center; }
  .align-right { text-align: right; }
</style>
</head>
<body>
${bodyHtml}
</body>
</html>`;
}

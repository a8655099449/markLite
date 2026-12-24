/**
 * DOM selection, inline formatting, and live Markdown input-rule helpers
 * for MarkLite's true WYSIWYG `contentEditable` canvas and table cells.
 */

export function findAncestorInside(
  node: Node | null,
  rootEl: HTMLElement,
  predicate: (el: HTMLElement) => boolean
): HTMLElement | null {
  let cur: Node | null = node;
  while (cur && cur !== rootEl) {
    if (cur instanceof HTMLElement && predicate(cur)) {
      return cur;
    }
    cur = cur.parentNode;
  }
  return null;
}

export function placeCaretAtStart(el: HTMLElement): void {
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  // Prefer first text node if present so typing lands directly in text
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const firstText = walker.nextNode();
  if (firstText) {
    range.setStart(firstText, 0);
    range.collapse(true);
  } else {
    range.setStart(el, 0);
    range.collapse(true);
  }
  sel.removeAllRanges();
  sel.addRange(range);
}

export function placeCaretAtEnd(el: HTMLElement): void {
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  sel.removeAllRanges();
  sel.addRange(range);
}

/**
 * Toggles semantic inline formatting (`CODE`, `MARK`, `DEL`) on the active selection inside `rootEl`.
 * Also lets `Ctrl+E` step out when the caret is collapsed inside `<code>`.
 */
export function toggleDomInlineTag(
  rootEl: HTMLElement,
  tagName: 'CODE' | 'MARK' | 'DEL'
): boolean {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return false;
  const range = sel.getRangeAt(0);
  if (!rootEl.contains(range.commonAncestorContainer)) return false;

  const existing =
    findAncestorInside(
      range.startContainer,
      rootEl,
      (el) => el.tagName === tagName
    ) ||
    findAncestorInside(
      range.endContainer,
      rootEl,
      (el) => el.tagName === tagName
    );

  if (existing) {
    // If caret is collapsed inside <code>, step right outside <code> cleanly
    if (range.collapsed && tagName === 'CODE' && existing.parentNode) {
      const anchor = document.createTextNode('\u200B');
      existing.parentNode.insertBefore(anchor, existing.nextSibling);
      const nextRange = document.createRange();
      nextRange.setStart(anchor, 1);
      nextRange.collapse(true);
      sel.removeAllRanges();
      sel.addRange(nextRange);
      return true;
    }

    const parent = existing.parentNode;
    if (!parent) return false;
    const frag = document.createDocumentFragment();
    let firstInserted: ChildNode | null = null;
    let lastInserted: ChildNode | null = null;
    while (existing.firstChild) {
      const child = existing.firstChild;
      if (!firstInserted) firstInserted = child;
      lastInserted = child;
      frag.appendChild(child);
    }
    parent.replaceChild(frag, existing);
    if (firstInserted && lastInserted) {
      const nextRange = document.createRange();
      nextRange.setStartBefore(firstInserted);
      nextRange.setEndAfter(lastInserted);
      sel.removeAllRanges();
      sel.addRange(nextRange);
    }
    return true;
  }

  if (range.collapsed) return false;

  const wrapper = document.createElement(tagName.toLowerCase());
  try {
    if (tagName === 'CODE') {
      wrapper.textContent = range.toString();
      range.deleteContents();
    } else {
      wrapper.appendChild(range.extractContents());
    }
    range.insertNode(wrapper);
    const nextRange = document.createRange();
    nextRange.selectNodeContents(wrapper);
    sel.removeAllRanges();
    sel.addRange(nextRange);
    return true;
  } catch {
    return false;
  }
}

/**
 * Allows pressing `ArrowRight` at the trailing edge of an inline `<code>` chip
 * to step cleanly outside `<code>` when `<code>` is at the end of a line/cell.
 */
export function handleInlineCodeArrowRightEscape(
  e: {
    key: string;
    shiftKey: boolean;
    metaKey: boolean;
    ctrlKey: boolean;
    altKey: boolean;
    preventDefault: () => void;
  },
  rootEl: HTMLElement
): boolean {
  if (
    e.key !== 'ArrowRight' ||
    e.shiftKey ||
    e.metaKey ||
    e.ctrlKey ||
    e.altKey
  ) {
    return false;
  }
  const sel = window.getSelection();
  if (!sel || !sel.isCollapsed || sel.rangeCount === 0) return false;
  const range = sel.getRangeAt(0);
  if (!rootEl.contains(range.startContainer)) return false;

  // Ignore <pre><code> blocks
  if (
    findAncestorInside(range.startContainer, rootEl, (el) => el.tagName === 'PRE')
  ) {
    return false;
  }

  const codeEl = findAncestorInside(
    range.startContainer,
    rootEl,
    (el) => el.tagName === 'CODE'
  );
  if (!codeEl || !codeEl.parentNode) return false;

  // Check if caret is at the very end of codeEl
  const tailRange = document.createRange();
  tailRange.selectNodeContents(codeEl);
  tailRange.setStart(range.endContainer, range.endOffset);
  if (tailRange.toString().length > 0) {
    return false;
  }

  const nextSib = codeEl.nextSibling;
  if (
    nextSib &&
    nextSib.nodeType === Node.TEXT_NODE &&
    (nextSib.nodeValue || '').length > 0
  ) {
    // Move directly into existing next text node
    e.preventDefault();
    const nextRange = document.createRange();
    nextRange.setStart(nextSib, 0);
    nextRange.collapse(true);
    sel.removeAllRanges();
    sel.addRange(nextRange);
    return true;
  }

  e.preventDefault();
  const zwsp = document.createTextNode('\u200B');
  codeEl.parentNode.insertBefore(zwsp, codeEl.nextSibling);
  const nextRange = document.createRange();
  nextRange.setStart(zwsp, 1);
  nextRange.collapse(true);
  sel.removeAllRanges();
  sel.addRange(nextRange);
  return true;
}

/**
 * Live inline Markdown input rules inside `contentEditable` (works in both prose and table cells):
 * - `` `code` `` -> `<code>code</code>`
 * - `**bold**` -> `<strong>bold</strong>`
 * - `~~strike~~` -> `<del>strike</del>`
 * - `==highlight==` -> `<mark>highlight</mark>`
 * - `*italic*` -> `<em>italic</em>` (without clashing with `**bold**`)
 */
export function applyLiveInlineMarkdownRule(rootEl: HTMLElement): boolean {
  const sel = window.getSelection();
  if (!sel || !sel.isCollapsed || sel.rangeCount === 0) return false;
  const range = sel.getRangeAt(0);
  const container = range.startContainer;
  if (container.nodeType !== Node.TEXT_NODE || !rootEl.contains(container)) {
    return false;
  }
  if (
    findAncestorInside(
      container,
      rootEl,
      (el) => el.tagName === 'CODE' || el.tagName === 'PRE'
    )
  ) {
    return false;
  }

  const textNode = container as Text;
  const fullText = textNode.nodeValue || '';
  const offset = range.startOffset;
  const before = fullText.slice(0, offset);

  const rules: Array<{
    re: RegExp;
    tag: 'code' | 'strong' | 'del' | 'mark' | 'em';
    hasPrefixGroup?: boolean;
  }> = [
    { re: /(?<!`)`([^`\n]+)`$/, tag: 'code' },
    { re: /\*\*([^*\n]+)\*\*$/, tag: 'strong' },
    { re: /~~([^~\n]+)~~$/, tag: 'del' },
    { re: /==([^=\n]+)==$/, tag: 'mark' },
    { re: /(^|[^*])\*([^*\s][^*\n]*)\*$/, tag: 'em', hasPrefixGroup: true },
  ];

  for (const rule of rules) {
    const m = before.match(rule.re);
    if (!m) continue;
    const prefixKeep = rule.hasPrefixGroup ? m[1] || '' : '';
    const innerContent = rule.hasPrefixGroup ? m[2] : m[1];
    if (!innerContent) continue;

    const matchStart = m.index! + prefixKeep.length;
    const headText = fullText.slice(0, matchStart);
    const tailText = fullText.slice(offset);

    const parent = textNode.parentNode;
    if (!parent) return false;

    const frag = document.createDocumentFragment();
    if (headText) {
      frag.appendChild(document.createTextNode(headText));
    }
    const el = document.createElement(rule.tag);
    el.textContent = innerContent;
    frag.appendChild(el);

    const afterNode = document.createTextNode(`\u200B${tailText}`);
    frag.appendChild(afterNode);

    parent.replaceChild(frag, textNode);

    const nextRange = document.createRange();
    nextRange.setStart(afterNode, 1);
    nextRange.collapse(true);
    sel.removeAllRanges();
    sel.addRange(nextRange);
    return true;
  }

  return false;
}

export function createTaskListItemElement(checked = false): HTMLLIElement {
  const li = document.createElement('li');
  li.className = 'md-task-item';
  li.setAttribute('data-task-item', '1');
  li.setAttribute('data-task-checked', checked ? 'true' : 'false');

  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.checked = checked;
  if (checked) {
    checkbox.setAttribute('checked', '');
  }
  checkbox.setAttribute('contenteditable', 'false');
  checkbox.tabIndex = -1;
  checkbox.className =
    'wysiwyg-task-checkbox mt-1.5 w-4 h-4 rounded cursor-pointer shrink-0 accent-accent';

  const body = document.createElement('div');
  body.className = `wysiwyg-task-body min-w-0 flex-1 ${
    checked ? 'line-through text-ink-muted' : 'text-ink'
  }`;

  li.appendChild(checkbox);
  li.appendChild(body);
  return li;
}

/**
 * Live block-start Markdown shortcut rules when typing Space (` `) inside `WysiwygProseSegment`:
 * - `# `..`###### ` -> `<h1>`..`<h6>`
 * - `- ` / `* ` / `+ ` -> `<ul><li>`
 * - `1. ` -> `<ol><li>`
 * - `[] ` / `[ ] ` / `- [ ] ` / `[x] ` -> task checkbox `<li>`
 * - `> ` -> `<blockquote><p>`
 */
export function applyLiveBlockMarkdownSpaceRule(rootEl: HTMLElement): boolean {
  const sel = window.getSelection();
  if (!sel || !sel.isCollapsed || sel.rangeCount === 0) return false;
  const range = sel.getRangeAt(0);
  const container = range.startContainer;
  if (container.nodeType !== Node.TEXT_NODE || !rootEl.contains(container)) {
    return false;
  }

  // Do not trigger block transformations inside existing lists, code blocks, or tables
  if (
    findAncestorInside(
      container,
      rootEl,
      (el) =>
        el.tagName === 'LI' ||
        el.tagName === 'PRE' ||
        el.tagName === 'TABLE' ||
        el.tagName === 'CODE'
    )
  ) {
    return false;
  }

  const blockEl = findAncestorInside(container, rootEl, (el) =>
    /^(P|DIV|H[1-6])$/.test(el.tagName) &&
    !el.hasAttribute('data-md-callout') &&
    !el.classList.contains('wysiwyg-callout-body') &&
    !el.classList.contains('wysiwyg-list-wrap')
  );
  if (!blockEl || !blockEl.parentNode) return false;

  // Ensure container is at the very beginning of blockEl (no non-empty preceding sibling nodes)
  const prefixRange = document.createRange();
  prefixRange.selectNodeContents(blockEl);
  prefixRange.setEnd(container, range.startOffset);
  const rawPrefix = prefixRange.toString().replace(/\u200B/g, '');

  if (!/[\u0020\u00A0]$/.test(rawPrefix)) {
    return false;
  }
  const token = rawPrefix.slice(0, -1);

  const stripMatchedPrefixFromBlock = () => {
    prefixRange.deleteContents();
    // Remove empty wrapper text nodes at start
    while (
      blockEl.firstChild &&
      blockEl.firstChild.nodeType === Node.TEXT_NODE &&
      (blockEl.firstChild.nodeValue || '') === ''
    ) {
      blockEl.removeChild(blockEl.firstChild);
    }
  };

  // 1. Heading # .. ######
  const headingMatch = token.match(/^(#{1,6})$/);
  if (headingMatch) {
    const lvl = headingMatch[1].length;
    stripMatchedPrefixFromBlock();
    const hEl = document.createElement(`h${lvl}`);
    while (blockEl.firstChild) {
      hEl.appendChild(blockEl.firstChild);
    }
    if (!hEl.firstChild) {
      hEl.appendChild(document.createElement('br'));
    }
    blockEl.parentNode.replaceChild(hEl, blockEl);
    placeCaretAtStart(hEl);
    return true;
  }

  // 2. Task item: [], [ ], [x], - [ ], - []
  const taskMatch = token.match(/^(?:[-*+]\s*)?\[([ xX]?)\]$/);
  if (taskMatch) {
    const checked = taskMatch[1].toLowerCase() === 'x';
    stripMatchedPrefixFromBlock();
    const ul = document.createElement('ul');
    const li = createTaskListItemElement(checked);
    const body = li.querySelector<HTMLElement>('.wysiwyg-task-body')!;
    while (blockEl.firstChild) {
      body.appendChild(blockEl.firstChild);
    }
    if (!body.firstChild) {
      body.appendChild(document.createElement('br'));
    }
    ul.appendChild(li);
    blockEl.parentNode.replaceChild(ul, blockEl);
    placeCaretAtStart(body);
    return true;
  }

  // 3. Unordered list: -, *, +
  if (/^[-*+]$/.test(token)) {
    stripMatchedPrefixFromBlock();
    const ul = document.createElement('ul');
    const li = document.createElement('li');
    while (blockEl.firstChild) {
      li.appendChild(blockEl.firstChild);
    }
    if (!li.firstChild) {
      li.appendChild(document.createElement('br'));
    }
    ul.appendChild(li);
    blockEl.parentNode.replaceChild(ul, blockEl);
    placeCaretAtStart(li);
    return true;
  }

  // 4. Ordered list: 1.
  const olMatch = token.match(/^(\d+)\.$/);
  if (olMatch) {
    const startNum = Math.max(1, Number.parseInt(olMatch[1], 10) || 1);
    stripMatchedPrefixFromBlock();
    const ol = document.createElement('ol');
    if (startNum !== 1) {
      ol.start = startNum;
    }
    const li = document.createElement('li');
    while (blockEl.firstChild) {
      li.appendChild(blockEl.firstChild);
    }
    if (!li.firstChild) {
      li.appendChild(document.createElement('br'));
    }
    ol.appendChild(li);
    blockEl.parentNode.replaceChild(ol, blockEl);
    placeCaretAtStart(li);
    return true;
  }

  // 5. Blockquote: >
  if (token === '>') {
    stripMatchedPrefixFromBlock();
    const bq = document.createElement('blockquote');
    const p = document.createElement('p');
    while (blockEl.firstChild) {
      p.appendChild(blockEl.firstChild);
    }
    if (!p.firstChild) {
      p.appendChild(document.createElement('br'));
    }
    bq.appendChild(p);
    blockEl.parentNode.replaceChild(bq, blockEl);
    placeCaretAtStart(p);
    return true;
  }

  return false;
}

/**
 * Converts the block containing the current selection inside `rootEl` to `p` or `h1..h6`.
 */
export function convertCurrentBlockTag(
  rootEl: HTMLElement,
  targetTag: 'p' | 'h1' | 'h2' | 'h3'
): boolean {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return false;
  const range = sel.getRangeAt(0);
  if (!rootEl.contains(range.commonAncestorContainer)) return false;

  const blockEl = findAncestorInside(
    range.startContainer,
    rootEl,
    (el) =>
      /^(P|H[1-6]|DIV)$/.test(el.tagName) &&
      !el.hasAttribute('data-md-callout') &&
      !el.classList.contains('wysiwyg-callout-body') &&
      !el.classList.contains('wysiwyg-task-body') &&
      !el.classList.contains('wysiwyg-list-wrap')
  );
  if (!blockEl || !blockEl.parentNode) return false;

  const desiredUpper = targetTag.toUpperCase();
  const effectiveTag =
    blockEl.tagName === desiredUpper && desiredUpper !== 'P'
      ? 'p'
      : targetTag;

  const replacement = document.createElement(effectiveTag);
  while (blockEl.firstChild) {
    replacement.appendChild(blockEl.firstChild);
  }
  if (!replacement.firstChild) {
    replacement.appendChild(document.createElement('br'));
  }
  blockEl.parentNode.replaceChild(replacement, blockEl);
  placeCaretAtEnd(replacement);
  return true;
}

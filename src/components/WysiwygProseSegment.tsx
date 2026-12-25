import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Bold,
  Check,
  Code2,
  Highlighter,
  Italic,
  Link2,
  MessageSquarePlus,
  Send,
  Strikethrough,
  X,
} from './ThemedIcons';
import { SlashMenuPopup } from './SlashMenuPopup';
import { useI18n } from '../i18n';
import type { ParsedBlock } from '../types/editor';
import {
  isCurlCommandText,
  wrapCurlAsMarkdownBlock,
} from '../utils/curlParser';
import {
  isRelativeMarkdownHref,
  parseMarkdownBlocks,
  sanitizeUrl,
} from '../utils/markdown';
import {
  filterSlashCommands,
  type SlashCommandItem,
} from '../utils/multiCursor';
import { convertClipboardHtmlToMarkdown } from '../utils/richPasteToMarkdown';
import {
  applyLiveBlockMarkdownSpaceRule,
  applyLiveInlineMarkdownRule,
  convertCurrentBlockTag,
  createTaskListItemElement,
  findAncestorInside,
  handleInlineCodeArrowRightEscape,
  placeCaretAtEnd,
  placeCaretAtStart,
  toggleDomInlineTag,
} from '../utils/wysiwygDomActions';
import {
  escapeHtml,
  isProseEditableBlock,
  proseBlocksToWysiwygHtml,
  wysiwygHtmlToMarkdown,
} from '../utils/wysiwygMarkdownCodec';

export interface WysiwygPastedImageItem {
  altText: string;
  markdownSrc: string;
}

interface FloatingBubbleState {
  left: number;
  top: number;
  bold: boolean;
  italic: boolean;
  strike: boolean;
  code: boolean;
  highlight: boolean;
  headingLevel: 0 | 1 | 2 | 3;
  existingHref: string;
}

interface DomSlashMatchState {
  textNode: Text;
  startOffset: number;
  endOffset: number;
  query: string;
  position: { left: number; top: number };
}

interface WysiwygProseSegmentProps {
  segmentId: string;
  startLine: number;
  endLine: number;
  blocks: ParsedBlock[];
  raw: string;
  isTrailingEmpty?: boolean;
  hasOtherSegments?: boolean;
  isEmptyDocument?: boolean;
  placeholder?: string;
  ariaLabel: string;
  imageAssets?: Record<string, string>;
  docFilePath?: string;
  onPasteImages?: (files: File[]) => Promise<WysiwygPastedImageItem[]>;
  onOpenRelativeDoc?: (href: string) => void;
  onZoomImage?: (resolvedSrc: string, alt: string) => void;
  onCommitSegment: (
    startLine: number,
    endLine: number,
    nextSegmentMarkdown: string,
    isTrailingEmpty: boolean
  ) => void;
  commentStatusMap?: Record<string, 'open' | 'resolved'>;
  activeCommentId?: string | null;
  nextCommentId?: string;
  onCreateComment?: (payload: {
    startLine: number;
    endLine: number;
    nextSegmentMarkdown: string;
    isTrailingEmpty: boolean;
    commentId: string;
    quote: string;
    content: string;
  }) => void;
  onSelectComment?: (commentId: string) => void;
  onEditorBlur?: () => void;
}

export const WysiwygProseSegment: React.FC<WysiwygProseSegmentProps> = ({
  startLine,
  endLine,
  blocks,
  raw,
  isTrailingEmpty = false,
  hasOtherSegments = false,
  isEmptyDocument = false,
  placeholder,
  ariaLabel,
  imageAssets,
  docFilePath,
  onPasteImages,
  onOpenRelativeDoc,
  onZoomImage,
  onCommitSegment,
  commentStatusMap,
  activeCommentId,
  nextCommentId,
  onCreateComment,
  onSelectComment,
  onEditorBlur,
}) => {
  const { tr } = useI18n();
  const containerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const linkInputRef = useRef<HTMLInputElement>(null);
  const commentInputRef = useRef<HTMLInputElement>(null);

  const lastEmittedMdRef = useRef<string>(raw);
  const isComposingRef = useRef<boolean>(false);
  const isFocusedRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(false);
  const pendingEmptyFlushRef = useRef<boolean>(false);
  const savedRangeRef = useRef<Range | null>(null);

  const boundsRef = useRef({
    startLine,
    endLine,
    isTrailingEmpty,
    hasOtherSegments,
  });
  boundsRef.current = {
    startLine,
    endLine,
    isTrailingEmpty,
    hasOtherSegments,
  };

  const [bubble, setBubble] = useState<FloatingBubbleState | null>(null);
  const [linkEditOpen, setLinkEditOpen] = useState(false);
  const [linkUrlDraft, setLinkUrlDraft] = useState('https://');
  const [commentEditOpen, setCommentEditOpen] = useState(false);
  const [commentDraft, setCommentDraft] = useState('');
  const [slashMatch, setSlashMatch] = useState<DomSlashMatchState | null>(null);
  const [slashActiveIdx, setSlashActiveIdx] = useState(0);

  // Sync external Markdown changes into contentEditable DOM without clobbering active typing or IME composition
  useLayoutEffect(() => {
    const el = editorRef.current;
    if (!el) return;

    if (!mountedRef.current) {
      mountedRef.current = true;
      lastEmittedMdRef.current = raw;
      el.innerHTML = proseBlocksToWysiwygHtml(blocks, {
        imageAssets,
        docFilePath,
      });
      return;
    }

    if (isComposingRef.current) return;

    if (raw !== lastEmittedMdRef.current) {
      lastEmittedMdRef.current = raw;
      pendingEmptyFlushRef.current = false;
      const nextHtml = proseBlocksToWysiwygHtml(blocks, {
        imageAssets,
        docFilePath,
      });
      if (el.innerHTML !== nextHtml) {
        el.innerHTML = nextHtml;
      }
    }
  }, [blocks, docFilePath, imageAssets, raw]);

  // Synchronize comment highlight visual states (resolved / active) without resetting innerHTML
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    const marks = el.querySelectorAll<HTMLElement>('[data-md-comment-id]');
    marks.forEach((mark) => {
      const cid = mark.getAttribute('data-md-comment-id') || '';
      const isResolved = commentStatusMap?.[cid] === 'resolved';
      const isActive = Boolean(activeCommentId && activeCommentId === cid);
      if (isResolved) {
        mark.setAttribute('data-comment-resolved', 'true');
      } else {
        mark.removeAttribute('data-comment-resolved');
      }
      if (isActive) {
        mark.setAttribute('data-comment-active', 'true');
      } else {
        mark.removeAttribute('data-comment-active');
      }
    });
  }, [activeCommentId, commentStatusMap, raw]);

  const isSelectionInside = useCallback((sel: Selection | null): boolean => {
    const el = editorRef.current;
    if (!el || !sel || sel.rangeCount === 0) return false;
    return el.contains(sel.getRangeAt(0).commonAncestorContainer);
  }, []);

  const refreshSelectionUi = useCallback(() => {
    const el = editorRef.current;
    const sel = window.getSelection();
    if (!el || !isSelectionInside(sel) || !sel) {
      if (!linkEditOpen && !commentEditOpen) {
        setBubble(null);
      }
      return;
    }

    const range = sel.getRangeAt(0);
    savedRangeRef.current = range.cloneRange();

    if (range.collapsed || !range.toString().trim()) {
      if (!linkEditOpen && !commentEditOpen) {
        setBubble(null);
      }
      return;
    }

    const rect = range.getBoundingClientRect();
    if (rect.width <= 0 && rect.height <= 0) {
      setBubble(null);
      return;
    }

    const estHalfW = 175;
    const centerX = rect.left + rect.width / 2;
    const clampedLeft = Math.max(
      estHalfW + 12,
      Math.min(window.innerWidth - estHalfW - 12, centerX)
    );
    const showBelow = rect.top < 96;
    const top = showBelow
      ? Math.min(window.innerHeight - 56, rect.bottom + 8)
      : Math.max(48, rect.top - 44);

    let bold = false;
    let italic = false;
    let strike = false;
    try {
      bold = document.queryCommandState('bold');
      italic = document.queryCommandState('italic');
      strike = document.queryCommandState('strikeThrough');
    } catch {
      // Ignore queryCommandState errors
    }

    const code = Boolean(
      findAncestorInside(range.startContainer, el, (n) => n.tagName === 'CODE')
    );
    const highlight = Boolean(
      findAncestorInside(range.startContainer, el, (n) => n.tagName === 'MARK')
    );
    const headingEl = findAncestorInside(range.startContainer, el, (n) =>
      /^H[1-3]$/.test(n.tagName)
    );
    const headingLevel = headingEl
      ? (Number(headingEl.tagName[1]) as 1 | 2 | 3)
      : 0;
    const linkEl = findAncestorInside(
      range.startContainer,
      el,
      (n) => n.tagName === 'A'
    );
    const existingHref =
      linkEl?.getAttribute('data-md-href') ||
      linkEl?.getAttribute('href') ||
      '';

    setBubble({
      left: clampedLeft,
      top,
      bold,
      italic,
      strike,
      code,
      highlight,
      headingLevel,
      existingHref,
    });
  }, [commentEditOpen, isSelectionInside, linkEditOpen]);

  const restoreSavedSelection = useCallback((): Range | null => {
    const el = editorRef.current;
    if (!el) return null;
    el.focus({ preventScroll: true });
    const sel = window.getSelection();
    if (!sel) return null;
    if (
      savedRangeRef.current &&
      el.contains(savedRangeRef.current.commonAncestorContainer)
    ) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
      return savedRangeRef.current;
    }
    if (
      sel.rangeCount > 0 &&
      el.contains(sel.getRangeAt(0).commonAncestorContainer)
    ) {
      return sel.getRangeAt(0);
    }
    return null;
  }, []);

  const detectSlashMenu = useCallback(() => {
    const el = editorRef.current;
    const host = containerRef.current;
    const sel = window.getSelection();
    if (!el || !host || !isSelectionInside(sel) || !sel || !sel.isCollapsed) {
      setSlashMatch(null);
      return;
    }
    const range = sel.getRangeAt(0);
    const container = range.startContainer;
    if (container.nodeType !== Node.TEXT_NODE) {
      setSlashMatch(null);
      return;
    }
    if (
      findAncestorInside(
        container,
        el,
        (n) => n.tagName === 'CODE' || n.tagName === 'PRE'
      )
    ) {
      setSlashMatch(null);
      return;
    }

    const textNode = container as Text;
    const offset = range.startOffset;
    const before = (textNode.nodeValue || '').slice(0, offset);
    const match = before.match(/(?:^|\s)\/([^\s/]*)$/);
    if (!match) {
      setSlashMatch(null);
      return;
    }

    const query = match[1] ?? '';
    const slashStartOffset = offset - query.length - 1;
    const hostRect = host.getBoundingClientRect();
    const caretRect = range.getBoundingClientRect();
    const rawLeft = (caretRect.left || hostRect.left + 24) - hostRect.left;
    const rawTop =
      (caretRect.bottom || caretRect.top || hostRect.top + 28) -
      hostRect.top +
      6;
    const left = Math.max(
      8,
      Math.min(Math.max(8, hostRect.width - 230), rawLeft)
    );
    const top = Math.max(8, rawTop);

    setSlashMatch({
      textNode,
      startOffset: slashStartOffset,
      endOffset: offset,
      query,
      position: { left, top },
    });
    setSlashActiveIdx(0);
  }, [isSelectionInside]);

  const slashItems = useMemo(() => {
    if (!slashMatch) return [];
    return filterSlashCommands(slashMatch.query);
  }, [slashMatch]);

  const emitFromDom = useCallback(
    (forceFlushEmpty = false) => {
      const el = editorRef.current;
      if (!el) return;
      const nextMd = wysiwygHtmlToMarkdown(el.innerHTML);
      const {
        startLine: sLine,
        endLine: eLine,
        isTrailingEmpty: trailing,
        hasOtherSegments: hasOthers,
      } = boundsRef.current;

      // Avoid unmounting an actively focused non-trailing prose segment above a widget mid-backspace;
      // flush removal cleanly on blur instead.
      if (
        nextMd === '' &&
        !trailing &&
        hasOthers &&
        isFocusedRef.current &&
        !forceFlushEmpty
      ) {
        pendingEmptyFlushRef.current = true;
        return;
      }

      pendingEmptyFlushRef.current = false;
      if (nextMd !== lastEmittedMdRef.current) {
        lastEmittedMdRef.current = nextMd;
        onCommitSegment(sLine, eLine, nextMd, trailing);
      }
    },
    [onCommitSegment]
  );

  // Commit structural Markdown insertion (e.g. Table / Code Block / cURL card) so React widget islands mount immediately
  const commitStructuralDomMutation = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    const nextMd = wysiwygHtmlToMarkdown(el.innerHTML);
    const {
      startLine: sLine,
      endLine: eLine,
      isTrailingEmpty: trailing,
    } = boundsRef.current;
    // Force layout sync if part of the segment split into a widget island
    lastEmittedMdRef.current = '__STRUCTURAL_SPLIT__';
    onCommitSegment(sLine, eLine, nextMd, trailing);
  }, [onCommitSegment]);

  const handleInput = useCallback(() => {
    const el = editorRef.current;
    if (!el || isComposingRef.current) return;

    // Ensure segment never collapses to zero child nodes
    if (!el.firstChild) {
      el.innerHTML = '<p><br></p>';
      placeCaretAtStart(el.firstElementChild as HTMLElement);
    }

    applyLiveBlockMarkdownSpaceRule(el);
    applyLiveInlineMarkdownRule(el);
    emitFromDom(false);
    detectSlashMenu();
    refreshSelectionUi();
  }, [detectSlashMenu, emitFromDom, refreshSelectionUi]);

  const applyBubbleFormat = useCallback(
    (
      action:
        | 'h1'
        | 'h2'
        | 'h3'
        | 'bold'
        | 'italic'
        | 'strike'
        | 'code'
        | 'highlight'
        | 'link'
    ) => {
      const el = editorRef.current;
      if (!el) return;
      const range = restoreSavedSelection();
      if (!range) return;

      if (action === 'link') {
        setLinkUrlDraft(bubble?.existingHref || 'https://');
        setLinkEditOpen(true);
        requestAnimationFrame(() => {
          linkInputRef.current?.focus();
          linkInputRef.current?.select();
        });
        return;
      }

      if (action === 'h1' || action === 'h2' || action === 'h3') {
        convertCurrentBlockTag(el, action);
      } else if (action === 'bold') {
        document.execCommand('bold');
      } else if (action === 'italic') {
        document.execCommand('italic');
      } else if (action === 'strike') {
        toggleDomInlineTag(el, 'DEL');
      } else if (action === 'code') {
        toggleDomInlineTag(el, 'CODE');
      } else if (action === 'highlight') {
        toggleDomInlineTag(el, 'MARK');
      }

      emitFromDom(false);
      refreshSelectionUi();
    },
    [bubble?.existingHref, emitFromDom, refreshSelectionUi, restoreSavedSelection]
  );

  const commitLinkPopover = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    const range = restoreSavedSelection();
    const trimmedUrl = linkUrlDraft.trim();
    setLinkEditOpen(false);
    if (!range) return;

    const existingLink = findAncestorInside(
      range.startContainer,
      el,
      (n) => n.tagName === 'A'
    );

    if (!trimmedUrl) {
      if (existingLink && existingLink.parentNode) {
        const text = document.createTextNode(existingLink.textContent || '');
        existingLink.parentNode.replaceChild(text, existingLink);
      }
      emitFromDom(false);
      setBubble(null);
      return;
    }

    const safeHref = sanitizeUrl(trimmedUrl);
    if (existingLink) {
      existingLink.setAttribute('href', safeHref);
      existingLink.setAttribute('data-md-href', safeHref);
    } else {
      const labelText = range.toString() || safeHref;
      const a = document.createElement('a');
      a.setAttribute('href', safeHref);
      a.setAttribute('data-md-href', safeHref);
      a.textContent = labelText;
      range.deleteContents();
      range.insertNode(a);
      placeCaretAtEnd(a);
    }

    emitFromDom(false);
    setBubble(null);
  }, [emitFromDom, linkUrlDraft, restoreSavedSelection]);

  const openCommentPopover = useCallback(() => {
    setLinkEditOpen(false);
    setCommentDraft('');
    setCommentEditOpen(true);
    requestAnimationFrame(() => {
      commentInputRef.current?.focus();
    });
  }, []);

  const commitCommentPopover = useCallback(() => {
    const el = editorRef.current;
    const content = commentDraft.trim();
    setCommentEditOpen(false);
    setCommentDraft('');
    if (!el || !content || !onCreateComment) {
      setBubble(null);
      return;
    }

    const range = restoreSavedSelection();
    if (!range || range.collapsed) {
      setBubble(null);
      return;
    }

    // Clamp cross-block selections to the starting block so inline comment anchors remain valid Markdown
    const blockMatcher = (n: HTMLElement) =>
      /^(P|H[1-6]|LI|BLOCKQUOTE|DIV)$/.test(n.tagName) &&
      !n.classList.contains('wysiwyg-list-wrap');
    const startBlock = findAncestorInside(range.startContainer, el, blockMatcher);
    const endBlock = findAncestorInside(range.endContainer, el, blockMatcher);
    if (startBlock && endBlock && startBlock !== endBlock) {
      range.setEnd(startBlock, startBlock.childNodes.length);
    }

    const quote = range.toString().trim();
    if (!quote) {
      setBubble(null);
      return;
    }

    const commentId = nextCommentId || `c${Date.now()}`;
    const span = document.createElement('span');
    span.className = 'ml-comment-mark';
    span.setAttribute('data-md-comment-id', commentId);
    span.setAttribute('data-comment-active', 'true');

    const extracted = range.extractContents();
    span.appendChild(extracted);
    range.insertNode(span);

    const sel = window.getSelection();
    if (sel) {
      sel.removeAllRanges();
    }

    const nextMd = wysiwygHtmlToMarkdown(el.innerHTML);
    const {
      startLine: sLine,
      endLine: eLine,
      isTrailingEmpty: trailing,
    } = boundsRef.current;
    lastEmittedMdRef.current = nextMd;
    pendingEmptyFlushRef.current = false;
    setBubble(null);

    onCreateComment({
      startLine: sLine,
      endLine: eLine,
      nextSegmentMarkdown: nextMd,
      isTrailingEmpty: trailing,
      commentId,
      quote,
      content,
    });
  }, [commentDraft, nextCommentId, onCreateComment, restoreSavedSelection]);

  const applySlashCommand = useCallback(
    (item: SlashCommandItem) => {
      const el = editorRef.current;
      if (!el || !slashMatch) return;

      const { textNode, startOffset, endOffset } = slashMatch;
      setSlashMatch(null);

      // Remove `/query` trigger text from the DOM Text node
      if (el.contains(textNode)) {
        const full = textNode.nodeValue || '';
        const keepLeadingSpace =
          startOffset < full.length && /\s/.test(full[startOffset]);
        const realSlashStart = keepLeadingSpace ? startOffset + 1 : startOffset;
        textNode.nodeValue =
          full.slice(0, realSlashStart) + full.slice(endOffset);

        const sel = window.getSelection();
        if (sel) {
          const r = document.createRange();
          r.setStart(
            textNode,
            Math.min(realSlashStart, textNode.nodeValue.length)
          );
          r.collapse(true);
          sel.removeAllRanges();
          sel.addRange(r);
          savedRangeRef.current = r.cloneRange();
        }
      }

      const findCurrentBlock = (): HTMLElement | null => {
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return null;
        return findAncestorInside(
          sel.getRangeAt(0).startContainer,
          el,
          (n) =>
            /^(P|DIV|H[1-6]|LI|BLOCKQUOTE)$/.test(n.tagName) &&
            !n.classList.contains('wysiwyg-list-wrap')
        );
      };

      const insertStructuralBlockHtml = (blockHtml: string) => {
        const curBlock = findCurrentBlock();
        const temp = document.createElement('div');
        temp.innerHTML = blockHtml;
        const newEl = temp.firstElementChild as HTMLElement | null;
        if (!newEl) return;

        if (curBlock && curBlock.parentNode) {
          const isCurEmpty = (curBlock.textContent || '').trim() === '';
          if (isCurEmpty && /^(P|DIV)$/.test(curBlock.tagName)) {
            curBlock.parentNode.replaceChild(newEl, curBlock);
          } else {
            curBlock.parentNode.insertBefore(newEl, curBlock.nextSibling);
          }
        } else {
          el.appendChild(newEl);
        }
        commitStructuralDomMutation();
      };

      switch (item.action) {
        case 'h1':
        case 'h2':
        case 'h3':
          convertCurrentBlockTag(el, item.action);
          emitFromDom(false);
          return;
        case 'ul':
        case 'ol': {
          const curBlock = findCurrentBlock();
          const listEl = document.createElement(
            item.action === 'ol' ? 'ol' : 'ul'
          );
          const li = document.createElement('li');
          if (
            curBlock &&
            curBlock.parentNode &&
            /^(P|DIV|H[1-6])$/.test(curBlock.tagName)
          ) {
            while (curBlock.firstChild) {
              li.appendChild(curBlock.firstChild);
            }
            if (!li.firstChild || (li.textContent || '') === '') {
              li.innerHTML = '<br>';
            }
            listEl.appendChild(li);
            curBlock.parentNode.replaceChild(listEl, curBlock);
          } else {
            li.innerHTML = '<br>';
            listEl.appendChild(li);
            el.appendChild(listEl);
          }
          placeCaretAtStart(li);
          emitFromDom(false);
          return;
        }
        case 'task': {
          const curBlock = findCurrentBlock();
          const ul = document.createElement('ul');
          const li = createTaskListItemElement(false);
          const body = li.querySelector<HTMLElement>('.wysiwyg-task-body')!;
          if (
            curBlock &&
            curBlock.parentNode &&
            /^(P|DIV|H[1-6])$/.test(curBlock.tagName)
          ) {
            while (curBlock.firstChild) {
              body.appendChild(curBlock.firstChild);
            }
            if (!body.firstChild || (body.textContent || '') === '') {
              body.innerHTML = '<br>';
            }
            ul.appendChild(li);
            curBlock.parentNode.replaceChild(ul, curBlock);
          } else {
            body.innerHTML = '<br>';
            ul.appendChild(li);
            el.appendChild(ul);
          }
          placeCaretAtStart(body);
          emitFromDom(false);
          return;
        }
        case 'quote': {
          const curBlock = findCurrentBlock();
          const bq = document.createElement('blockquote');
          const p = document.createElement('p');
          if (
            curBlock &&
            curBlock.parentNode &&
            /^(P|DIV|H[1-6])$/.test(curBlock.tagName)
          ) {
            while (curBlock.firstChild) {
              p.appendChild(curBlock.firstChild);
            }
            if (!p.firstChild || (p.textContent || '') === '') {
              p.innerHTML = '<br>';
            }
            bq.appendChild(p);
            curBlock.parentNode.replaceChild(bq, curBlock);
          } else {
            p.innerHTML = '<br>';
            bq.appendChild(p);
            el.appendChild(bq);
          }
          placeCaretAtStart(p);
          emitFromDom(false);
          return;
        }
        case 'hr': {
          const curBlock = findCurrentBlock();
          const hr = document.createElement('hr');
          hr.setAttribute('contenteditable', 'false');
          const nextP = document.createElement('p');
          nextP.innerHTML = '<br>';
          if (curBlock && curBlock.parentNode) {
            const isCurEmpty = (curBlock.textContent || '').trim() === '';
            if (isCurEmpty && /^(P|DIV)$/.test(curBlock.tagName)) {
              curBlock.parentNode.insertBefore(hr, curBlock);
              curBlock.parentNode.replaceChild(nextP, curBlock);
            } else {
              curBlock.parentNode.insertBefore(hr, curBlock.nextSibling);
              curBlock.parentNode.insertBefore(nextP, hr.nextSibling);
            }
          } else {
            el.appendChild(hr);
            el.appendChild(nextP);
          }
          placeCaretAtStart(nextP);
          emitFromDom(false);
          return;
        }
        case 'link': {
          const a = document.createElement('a');
          a.setAttribute('href', 'https://example.com');
          a.setAttribute('data-md-href', 'https://example.com');
          a.textContent = tr('链接标题', 'Link title');
          const sel = window.getSelection();
          if (sel && sel.rangeCount > 0) {
            const r = sel.getRangeAt(0);
            r.insertNode(a);
            const selRange = document.createRange();
            selRange.selectNodeContents(a);
            sel.removeAllRanges();
            sel.addRange(selRange);
            savedRangeRef.current = selRange.cloneRange();
          }
          emitFromDom(false);
          refreshSelectionUi();
          return;
        }
        case 'table':
          insertStructuralBlockHtml(
            '<table><thead><tr><th>列 1</th><th>列 2</th><th>列 3</th></tr></thead>' +
              '<tbody><tr><td>内容</td><td>内容</td><td>内容</td></tr></tbody></table>'
          );
          return;
        case 'codeblock':
          insertStructuralBlockHtml(
            '<pre data-lang="ts"><code data-lang="ts"></code></pre>'
          );
          return;
        default:
          return;
      }
    },
    [
      commitStructuralDomMutation,
      emitFromDom,
      refreshSelectionUi,
      slashMatch,
      tr,
    ]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.nativeEvent.isComposing || isComposingRef.current) return;
      const el = editorRef.current;
      if (!el) return;

      // 1. Slash Menu navigation
      if (slashMatch && slashItems.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setSlashActiveIdx((idx) => (idx + 1) % slashItems.length);
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          setSlashActiveIdx(
            (idx) => (idx - 1 + slashItems.length) % slashItems.length
          );
          return;
        }
        if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault();
          applySlashCommand(slashItems[slashActiveIdx] || slashItems[0]);
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          setSlashMatch(null);
          return;
        }
      }

      // 2. Step out of trailing inline <code> with ArrowRight
      if (handleInlineCodeArrowRightEscape(e, el)) {
        return;
      }

      const isMod = e.metaKey || e.ctrlKey;

      // 3. Rich formatting shortcuts (Ctrl/Cmd + B / I / E / K)
      if (isMod && !e.altKey && !e.shiftKey) {
        const key = e.key.toLowerCase();
        if (key === 'b' || key === 'i' || key === 'e' || key === 'k') {
          e.preventDefault();
          const sel = window.getSelection();
          if (sel && sel.rangeCount > 0) {
            savedRangeRef.current = sel.getRangeAt(0).cloneRange();
          }
          if (key === 'b') {
            document.execCommand('bold');
            emitFromDom(false);
            refreshSelectionUi();
          } else if (key === 'i') {
            document.execCommand('italic');
            emitFromDom(false);
            refreshSelectionUi();
          } else if (key === 'e') {
            toggleDomInlineTag(el, 'CODE');
            emitFromDom(false);
            refreshSelectionUi();
          } else if (key === 'k') {
            applyBubbleFormat('link');
          }
          return;
        }
      }

      // 4. Tab / Shift+Tab inside lists for clean indent / outdent
      if (e.key === 'Tab') {
        const sel = window.getSelection();
        const liEl =
          sel && sel.rangeCount > 0
            ? findAncestorInside(
                sel.getRangeAt(0).startContainer,
                el,
                (n) => n.tagName === 'LI'
              )
            : null;
        if (liEl) {
          e.preventDefault();
          document.execCommand(e.shiftKey ? 'outdent' : 'indent');
          emitFromDom(false);
          return;
        }
      }

      // 5. Special Enter handling: Task list items, Headings, `---`, and ```lang fences
      if (e.key === 'Enter' && !e.shiftKey && !isMod && !e.altKey) {
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0) {
          const range = sel.getRangeAt(0);

          // 5a. Enter inside a Task list item `<li data-task-item="1">`
          const taskLi = findAncestorInside(
            range.startContainer,
            el,
            (n) =>
              n.tagName === 'LI' && n.getAttribute('data-task-item') === '1'
          );
          if (taskLi && taskLi.parentNode) {
            e.preventDefault();
            const taskBody =
              taskLi.querySelector<HTMLElement>(':scope > .wysiwyg-task-body') ||
              taskLi;
            const bodyClone = taskBody.cloneNode(true) as HTMLElement;
            bodyClone
              .querySelectorAll('ul, ol')
              .forEach((sub) => sub.remove());
            const plainText = (bodyClone.textContent || '')
              .replace(/\u200B/g, '')
              .trim();

            if (!plainText) {
              // Empty task item -> exit task list into a clean <p>
              const listParent = taskLi.parentElement;
              const nextP = document.createElement('p');
              nextP.innerHTML = '<br>';
              if (listParent && listParent.parentNode) {
                const containerToInsertAfter = listParent.parentElement?.classList.contains(
                  'wysiwyg-list-wrap'
                )
                  ? listParent.parentElement
                  : listParent;
                taskLi.remove();
                if (containerToInsertAfter.parentNode) {
                  containerToInsertAfter.parentNode.insertBefore(
                    nextP,
                    containerToInsertAfter.nextSibling
                  );
                }
                if (listParent.children.length === 0) {
                  if (containerToInsertAfter !== listParent) {
                    containerToInsertAfter.remove();
                  } else {
                    listParent.remove();
                  }
                }
                placeCaretAtStart(nextP);
                emitFromDom(false);
                return;
              }
            }

            // Split current task item at caret into a fresh unchecked task item below
            if (!range.collapsed) {
              range.deleteContents();
            }
            const tailRange = document.createRange();
            tailRange.selectNodeContents(taskBody);
            tailRange.setStart(range.endContainer, range.endOffset);
            const extractedTail = tailRange.extractContents();

            if (!taskBody.firstChild || (taskBody.textContent || '') === '') {
              taskBody.innerHTML = '<br>';
            }

            const newLi = createTaskListItemElement(false);
            const newBody =
              newLi.querySelector<HTMLElement>('.wysiwyg-task-body')!;
            newBody.appendChild(extractedTail);
            if (!newBody.firstChild || (newBody.textContent || '') === '') {
              newBody.innerHTML = '<br>';
            }

            taskLi.parentNode.insertBefore(newLi, taskLi.nextSibling);
            placeCaretAtStart(newBody);
            emitFromDom(false);
            return;
          }

          // 5b. Check block-level Enter triggers (`---` divider, ```lang code fence, Heading Enter at end)
          const blockEl = findAncestorInside(
            range.startContainer,
            el,
            (n) =>
              /^(P|DIV|H[1-6])$/.test(n.tagName) &&
              !n.hasAttribute('data-md-callout') &&
              !n.classList.contains('wysiwyg-callout-body') &&
              !n.classList.contains('wysiwyg-list-wrap')
          );

          if (blockEl && blockEl.parentNode) {
            const lineText = (blockEl.textContent || '')
              .replace(/\u200B/g, '')
              .trim();

            // `---` or `***` + Enter -> horizontal divider + new paragraph
            if (/^(?:---|___|\*\*\*)$/.test(lineText)) {
              e.preventDefault();
              const hr = document.createElement('hr');
              hr.setAttribute('contenteditable', 'false');
              const nextP = document.createElement('p');
              nextP.innerHTML = '<br>';
              blockEl.parentNode.insertBefore(hr, blockEl);
              blockEl.parentNode.replaceChild(nextP, blockEl);
              placeCaretAtStart(nextP);
              emitFromDom(false);
              return;
            }

            // ``` or ```lang + Enter -> mount interactive CodeBlockCard / MermaidDiagramCard immediately!
            const fenceMatch = lineText.match(/^```([a-zA-Z0-9+#._-]*)$/);
            if (fenceMatch) {
              e.preventDefault();
              const lang = fenceMatch[1] || '';
              const pre = document.createElement('pre');
              if (lang) pre.setAttribute('data-lang', lang);
              const code = document.createElement('code');
              if (lang) code.setAttribute('data-lang', lang);
              pre.appendChild(code);
              blockEl.parentNode.replaceChild(pre, blockEl);
              commitStructuralDomMutation();
              return;
            }

            // Pressing Enter at the end of an H1..H6 always creates a clean <p> below
            if (/^H[1-6]$/.test(blockEl.tagName) && range.collapsed) {
              const tailCheck = document.createRange();
              tailCheck.selectNodeContents(blockEl);
              tailCheck.setStart(range.endContainer, range.endOffset);
              if (tailCheck.toString().replace(/\u200B/g, '').length === 0) {
                e.preventDefault();
                const nextP = document.createElement('p');
                nextP.innerHTML = '<br>';
                blockEl.parentNode.insertBefore(nextP, blockEl.nextSibling);
                placeCaretAtStart(nextP);
                emitFromDom(false);
                return;
              }
            }
          }
        }
      }

      // 6. Backspace at offset 0 of Heading or Task item converts cleanly back to Paragraph
      if (e.key === 'Backspace' && !isMod && !e.altKey && !e.shiftKey) {
        const sel = window.getSelection();
        if (sel && sel.isCollapsed && sel.rangeCount > 0) {
          const range = sel.getRangeAt(0);

          // Backspace at start of Task item -> convert to normal paragraph
          const taskLi = findAncestorInside(
            range.startContainer,
            el,
            (n) =>
              n.tagName === 'LI' && n.getAttribute('data-task-item') === '1'
          );
          if (taskLi) {
            const taskBody =
              taskLi.querySelector<HTMLElement>(
                ':scope > .wysiwyg-task-body'
              ) || taskLi;
            const headCheck = document.createRange();
            headCheck.selectNodeContents(taskBody);
            headCheck.setEnd(range.startContainer, range.startOffset);
            if (headCheck.toString().replace(/\u200B/g, '').length === 0) {
              e.preventDefault();
              const p = document.createElement('p');
              while (taskBody.firstChild) {
                if (
                  taskBody.firstChild instanceof HTMLElement &&
                  /^(UL|OL)$/.test(taskBody.firstChild.tagName)
                ) {
                  break;
                }
                p.appendChild(taskBody.firstChild);
              }
              if (!p.firstChild) {
                p.appendChild(document.createElement('br'));
              }
              const listParent = taskLi.parentElement;
              const listWrap = listParent?.parentElement?.classList.contains(
                'wysiwyg-list-wrap'
              )
                ? listParent.parentElement
                : listParent;
              if (listWrap && listWrap.parentNode) {
                listWrap.parentNode.insertBefore(p, listWrap);
                taskLi.remove();
                if (listParent && listParent.children.length === 0) {
                  listWrap.remove();
                }
                placeCaretAtStart(p);
                emitFromDom(false);
                return;
              }
            }
          }

          // Backspace at start of Heading -> convert Heading back to Paragraph
          const headingEl = findAncestorInside(range.startContainer, el, (n) =>
            /^H[1-6]$/.test(n.tagName)
          );
          if (headingEl && headingEl.parentNode) {
            const headCheck = document.createRange();
            headCheck.selectNodeContents(headingEl);
            headCheck.setEnd(range.startContainer, range.startOffset);
            if (headCheck.toString().replace(/\u200B/g, '').length === 0) {
              e.preventDefault();
              convertCurrentBlockTag(el, 'p');
              emitFromDom(false);
              return;
            }
          }
        }
      }
    },
    [
      applyBubbleFormat,
      applySlashCommand,
      commitStructuralDomMutation,
      emitFromDom,
      refreshSelectionUi,
      slashActiveIdx,
      slashItems,
      slashMatch,
    ]
  );

  const handlePaste = useCallback(
    async (e: React.ClipboardEvent<HTMLDivElement>) => {
      const el = editorRef.current;
      if (!el) return;

      // 1. Pasted image files
      const imageFiles = Array.from(e.clipboardData?.files || []).filter((f) =>
        f.type.startsWith('image/')
      );
      if (imageFiles.length > 0 && onPasteImages) {
        e.preventDefault();
        e.stopPropagation();
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0) {
          savedRangeRef.current = sel.getRangeAt(0).cloneRange();
        }
        const uploaded = await onPasteImages(imageFiles);
        if (uploaded.length === 0) return;

        restoreSavedSelection();
        const imgHtml = uploaded
          .map((item) => {
            const alt = escapeHtml(item.altText || '插图');
            const src = escapeHtml(item.markdownSrc);
            return `<p><img src="${src}" alt="${alt}" data-md-image-src="${src}" data-md-image-alt="${alt}" referrerpolicy="no-referrer" class="max-w-full rounded-xl border border-hairline inline-block my-2" /></p>`;
          })
          .join('');
        document.execCommand('insertHTML', false, imgHtml);
        emitFromDom(false);
        return;
      }

      const html = e.clipboardData?.getData('text/html') || '';
      const plain = e.clipboardData?.getData('text/plain') || '';

      // 2. Auto-detect pasted cURL commands -> structural commit to mount CurlCardBlock!
      if (isCurlCommandText(plain)) {
        e.preventDefault();
        e.stopPropagation();
        const wrapped = wrapCurlAsMarkdownBlock(plain);
        const parsed = parseMarkdownBlocks(wrapped);
        const codeBlk = parsed.find((b) => b.type === 'code');
        const codeBody = codeBlk && codeBlk.type === 'code' ? codeBlk.code : plain;
        document.execCommand(
          'insertHTML',
          false,
          `<pre data-lang="curl"><code data-lang="curl">${escapeHtml(codeBody)}</code></pre>`
        );
        commitStructuralDomMutation();
        return;
      }

      // 3. Rich clipboard HTML (Feishu Docs, DingTalk Docs, Notion, web articles)
      const convertedMd = html
        ? convertClipboardHtmlToMarkdown(html, plain)
        : null;
      if (convertedMd) {
        e.preventDefault();
        e.stopPropagation();
        const pastedBlocks = parseMarkdownBlocks(convertedMd);
        const allProse = pastedBlocks.every((b) => isProseEditableBlock(b));
        if (allProse) {
          const safeHtml = proseBlocksToWysiwygHtml(pastedBlocks, {
            imageAssets,
            docFilePath,
          });
          document.execCommand('insertHTML', false, safeHtml);
          emitFromDom(false);
        } else {
          // Contains tables or code blocks -> splice cleanly and mount widget islands!
          const marker = `MLPASTE${Date.now()}MARKER`;
          document.execCommand('insertText', false, marker);
          const mdWithMarker = wysiwygHtmlToMarkdown(el.innerHTML);
          const nextMd = mdWithMarker.replace(marker, `\n\n${convertedMd}\n\n`);
          const {
            startLine: sLine,
            endLine: eLine,
            isTrailingEmpty: trailing,
          } = boundsRef.current;
          lastEmittedMdRef.current = '__STRUCTURAL_SPLIT__';
          onCommitSegment(sLine, eLine, nextMd.trim(), trailing);
        }
        return;
      }

      // 4. Plain text paste (sanitize to plain text so external inline styles never leak into DOM)
      if (plain) {
        e.preventDefault();
        e.stopPropagation();
        // If pasted plain text itself contains multi-block Markdown (fences or tables), parse and render it!
        if (/^(?:```|~~~|\|.+\|\r?\n\|[-:| ]+\|)/m.test(plain)) {
          const marker = `MLPASTE${Date.now()}MARKER`;
          document.execCommand('insertText', false, marker);
          const mdWithMarker = wysiwygHtmlToMarkdown(el.innerHTML);
          const nextMd = mdWithMarker.replace(marker, `\n\n${plain}\n\n`);
          const {
            startLine: sLine,
            endLine: eLine,
            isTrailingEmpty: trailing,
          } = boundsRef.current;
          lastEmittedMdRef.current = '__STRUCTURAL_SPLIT__';
          onCommitSegment(sLine, eLine, nextMd.trim(), trailing);
          return;
        }
        document.execCommand('insertText', false, plain);
        emitFromDom(false);
      }
    },
    [
      commitStructuralDomMutation,
      docFilePath,
      emitFromDom,
      imageAssets,
      onCommitSegment,
      onPasteImages,
      restoreSavedSelection,
    ]
  );

  const handleClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const el = editorRef.current;
      if (!el) return;
      const target = e.target as HTMLElement;

      // 1. Task checkbox toggle directly inside WYSIWYG list
      if (
        target instanceof HTMLInputElement &&
        target.type === 'checkbox' &&
        target.classList.contains('wysiwyg-task-checkbox')
      ) {
        e.stopPropagation();
        const nextChecked = target.checked;
        if (nextChecked) {
          target.setAttribute('checked', '');
        } else {
          target.removeAttribute('checked');
        }
        const taskLi = findAncestorInside(
          target,
          el,
          (n) => n.tagName === 'LI' && n.getAttribute('data-task-item') === '1'
        );
        if (taskLi) {
          taskLi.setAttribute(
            'data-task-checked',
            nextChecked ? 'true' : 'false'
          );
          const body = taskLi.querySelector<HTMLElement>(
            ':scope > .wysiwyg-task-body'
          );
          if (body) {
            body.classList.toggle('line-through', nextChecked);
            body.classList.toggle('text-ink-muted', nextChecked);
            body.classList.toggle('text-ink', !nextChecked);
          }
        }
        emitFromDom(false);
        return;
      }

      // 1b. Clicking an embedded inline comment highlight opens/focuses its comment thread
      const commentMarkEl = target.closest<HTMLElement>('[data-md-comment-id]');
      if (commentMarkEl && el.contains(commentMarkEl) && onSelectComment) {
        const sel = window.getSelection();
        if (!sel || sel.isCollapsed) {
          const cid = commentMarkEl.getAttribute('data-md-comment-id');
          if (cid) {
            onSelectComment(cid);
          }
        }
      }

      // 2. Footnote reference click or Mod+Click on Links
      const anchor = target.closest('a');
      if (anchor && el.contains(anchor)) {
        const href = anchor.getAttribute('href') || '';
        const isFootnote = Boolean(anchor.closest('[data-md-fnref]'));
        if (isFootnote && href.startsWith('#fn-')) {
          e.preventDefault();
          e.stopPropagation();
          document
            .getElementById(href.slice(1))
            ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          return;
        }
        if (e.metaKey || e.ctrlKey || e.altKey) {
          e.preventDefault();
          e.stopPropagation();
          if (href.startsWith('#wikilink:') && onOpenRelativeDoc) {
            const wikiTarget = decodeURIComponent(
              href.slice('#wikilink:'.length)
            );
            onOpenRelativeDoc(wikiTarget);
          } else if (isRelativeMarkdownHref(href) && onOpenRelativeDoc) {
            onOpenRelativeDoc(href);
          } else if (href.startsWith('#')) {
            document
              .getElementById(href.slice(1))
              ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
          return;
        }
      }

      // 3. Alt+Click on Image -> open zoom lightbox
      if (target instanceof HTMLImageElement && (e.altKey || e.metaKey || e.ctrlKey) && onZoomImage) {
        e.preventDefault();
        e.stopPropagation();
        onZoomImage(target.src, target.alt || 'Markdown 插图');
      }
    },
    [emitFromDom, onOpenRelativeDoc, onSelectComment, onZoomImage]
  );

  const handleDoubleClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement;
      if (target instanceof HTMLImageElement && onZoomImage) {
        e.preventDefault();
        e.stopPropagation();
        onZoomImage(target.src, target.alt || 'Markdown 插图');
      }
    },
    [onZoomImage]
  );

  // Keep floating selection formatting bubble synchronized with native DOM selectionchange
  useEffect(() => {
    const onSelectionChange = () => {
      const el = editorRef.current;
      const sel = window.getSelection();
      if (!el || !sel || sel.rangeCount === 0) return;
      const inside = el.contains(sel.getRangeAt(0).commonAncestorContainer);
      if (inside) {
        refreshSelectionUi();
      } else if (!linkEditOpen && !commentEditOpen) {
        setBubble((prev) => (prev ? null : prev));
      }
    };
    document.addEventListener('selectionchange', onSelectionChange);
    return () =>
      document.removeEventListener('selectionchange', onSelectionChange);
  }, [commentEditOpen, linkEditOpen, refreshSelectionUi]);

  // Dismiss floating selection bubble when clicking outside this prose segment and bubble
  useEffect(() => {
    if (!bubble && !slashMatch) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        bubbleRef.current?.contains(target) ||
        containerRef.current?.contains(target)
      ) {
        return;
      }
      setBubble(null);
      setLinkEditOpen(false);
      setCommentEditOpen(false);
      setSlashMatch(null);
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [bubble, slashMatch]);

  return (
    <div ref={containerRef} className="relative">
      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={ariaLabel}
        data-wysiwyg-prose="true"
        data-empty={isEmptyDocument ? 'true' : undefined}
        data-placeholder={placeholder || ''}
        onFocus={() => {
          isFocusedRef.current = true;
          try {
            document.execCommand('defaultParagraphSeparator', false, 'p');
          } catch {
            // Ignore if unsupported
          }
        }}
        onBlur={() => {
          isFocusedRef.current = false;
          setSlashMatch(null);
          if (pendingEmptyFlushRef.current) {
            emitFromDom(true);
          }
          onEditorBlur?.();
        }}
        onInput={handleInput}
        onCompositionStart={() => {
          isComposingRef.current = true;
        }}
        onCompositionEnd={() => {
          isComposingRef.current = false;
          handleInput();
        }}
        onKeyDown={handleKeyDown}
        onKeyUp={() => {
          refreshSelectionUi();
          detectSlashMenu();
        }}
        onMouseUp={() => {
          refreshSelectionUi();
        }}
        onPaste={(e) => {
          void handlePaste(e);
        }}
        onClick={handleClick}
        onDoubleClick={handleDoubleClick}
        className={`wysiwyg-prose-canvas w-full ${
          isTrailingEmpty
            ? isEmptyDocument
              ? 'min-h-[220px]'
              : 'min-h-[96px] pt-1'
            : ''
        }`}
      />

      {/* Floating Rich Selection Formatting Bubble (Notion / Feishu style, Zero Input Boxes!) */}
      {bubble && (
        <div
          ref={bubbleRef}
          role="toolbar"
          aria-label={tr('选中文字格式工具栏', 'Selected text formatting toolbar')}
          style={{
            left: `${bubble.left}px`,
            top: `${bubble.top}px`,
            transform: 'translateX(-50%)',
          }}
          onMouseDown={(e) => {
            if (!(e.target instanceof HTMLInputElement)) {
              e.preventDefault();
            }
          }}
          className="no-print fixed z-40 inline-flex items-center gap-0.5 rounded-xl border border-hairline bg-surface/95 backdrop-blur-xs px-1.5 py-1 shadow-lg text-ink-secondary"
        >
          {commentEditOpen ? (
            <div className="flex items-center gap-1 px-0.5">
              <input
                ref={commentInputRef}
                type="text"
                value={commentDraft}
                onChange={(e) => setCommentDraft(e.target.value)}
                placeholder={tr('输入批注内容，Enter 提交…', 'Add a comment, press Enter...')}
                aria-label={tr('批注内容', 'Comment text')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    commitCommentPopover();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setCommentEditOpen(false);
                    setCommentDraft('');
                    restoreSavedSelection();
                  }
                }}
                className="w-56 h-6 px-2 rounded-md border border-hairline bg-canvas text-xs text-ink focus:outline-none focus:border-amber-500"
              />
              <button
                type="button"
                onClick={commitCommentPopover}
                disabled={!commentDraft.trim()}
                aria-label={tr('提交批注', 'Submit comment')}
                className="w-6 h-6 rounded-md flex items-center justify-center bg-amber-500 text-white disabled:opacity-40 cursor-pointer"
              >
                <Send className="w-3 h-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setCommentEditOpen(false);
                  setCommentDraft('');
                  restoreSavedSelection();
                }}
                aria-label={tr('取消批注', 'Cancel comment')}
                className="w-6 h-6 rounded-md flex items-center justify-center text-ink-muted hover:text-ink hover:bg-subtle cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : linkEditOpen ? (
            <div className="flex items-center gap-1 px-0.5">
              <input
                ref={linkInputRef}
                type="url"
                value={linkUrlDraft}
                onChange={(e) => setLinkUrlDraft(e.target.value)}
                placeholder="https://example.com"
                aria-label={tr('链接地址', 'Link URL')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitLinkPopover();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setLinkEditOpen(false);
                    restoreSavedSelection();
                  }
                }}
                className="w-48 h-6 px-2 rounded-md border border-hairline bg-canvas text-xs text-ink focus:outline-none focus:border-accent"
              />
              <button
                type="button"
                onClick={commitLinkPopover}
                aria-label={tr('确认链接', 'Apply link')}
                className="w-6 h-6 rounded-md flex items-center justify-center text-accent hover:bg-subtle cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setLinkEditOpen(false);
                  restoreSavedSelection();
                }}
                aria-label={tr('取消链接', 'Cancel link')}
                className="w-6 h-6 rounded-md flex items-center justify-center text-ink-muted hover:text-ink hover:bg-subtle cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <>
              {(['h1', 'h2', 'h3'] as const).map((hTag, idx) => {
                const lvl = (idx + 1) as 1 | 2 | 3;
                const active = bubble.headingLevel === lvl;
                return (
                  <button
                    key={hTag}
                    type="button"
                    onClick={() => applyBubbleFormat(hTag)}
                    title={tr(`${lvl} 级标题`, `Heading ${lvl}`)}
                    className={`h-6 px-1.5 rounded-md text-[11px] font-semibold flex items-center justify-center cursor-pointer ${
                      active
                        ? 'bg-accent-soft text-accent'
                        : 'hover:bg-subtle hover:text-ink'
                    }`}
                  >
                    H{lvl}
                  </button>
                );
              })}

              <span className="w-px h-3.5 bg-hairline mx-0.5" aria-hidden="true" />

              <button
                type="button"
                onClick={() => applyBubbleFormat('bold')}
                aria-label={tr('加粗', 'Bold')}
                title={tr('加粗 (Ctrl+B)', 'Bold (Ctrl+B)')}
                className={`w-6 h-6 rounded-md flex items-center justify-center cursor-pointer ${
                  bubble.bold
                    ? 'bg-accent-soft text-accent'
                    : 'hover:bg-subtle hover:text-ink'
                }`}
              >
                <Bold className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => applyBubbleFormat('italic')}
                aria-label={tr('斜体', 'Italic')}
                title={tr('斜体 (Ctrl+I)', 'Italic (Ctrl+I)')}
                className={`w-6 h-6 rounded-md flex items-center justify-center cursor-pointer ${
                  bubble.italic
                    ? 'bg-accent-soft text-accent'
                    : 'hover:bg-subtle hover:text-ink'
                }`}
              >
                <Italic className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => applyBubbleFormat('strike')}
                aria-label={tr('删除线', 'Strikethrough')}
                title={tr('删除线', 'Strikethrough')}
                className={`w-6 h-6 rounded-md flex items-center justify-center cursor-pointer ${
                  bubble.strike
                    ? 'bg-accent-soft text-accent'
                    : 'hover:bg-subtle hover:text-ink'
                }`}
              >
                <Strikethrough className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => applyBubbleFormat('code')}
                aria-label={tr('行内代码', 'Inline code')}
                title={tr('行内代码 (Ctrl+E)', 'Inline code (Ctrl+E)')}
                className={`w-6 h-6 rounded-md flex items-center justify-center cursor-pointer ${
                  bubble.code
                    ? 'bg-accent-soft text-accent'
                    : 'hover:bg-subtle hover:text-ink'
                }`}
              >
                <Code2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => applyBubbleFormat('highlight')}
                aria-label={tr('高亮标注', 'Highlight')}
                title={tr('高亮标注', 'Highlight')}
                className={`w-6 h-6 rounded-md flex items-center justify-center cursor-pointer ${
                  bubble.highlight
                    ? 'bg-accent-soft text-accent'
                    : 'hover:bg-subtle hover:text-ink'
                }`}
              >
                <Highlighter className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => applyBubbleFormat('link')}
                aria-label={tr('插入链接', 'Insert link')}
                title={tr('插入链接 (Ctrl+K)', 'Insert link (Ctrl+K)')}
                className={`w-6 h-6 rounded-md flex items-center justify-center cursor-pointer ${
                  bubble.existingHref
                    ? 'bg-accent-soft text-accent'
                    : 'hover:bg-subtle hover:text-ink'
                }`}
              >
                <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>

              {onCreateComment && (
                <>
                  <span className="w-px h-3.5 bg-hairline mx-0.5" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={openCommentPopover}
                    aria-label={tr('添加评论', 'Add comment')}
                    title={tr('对选中文字添加内嵌评论', 'Add embedded comment on selection')}
                    className="h-6 px-1.5 rounded-md inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-400 hover:bg-amber-500/15 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <MessageSquarePlus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{tr('评论', 'Comment')}</span>
                  </button>
                </>
              )}
            </>
          )}
        </div>
      )}

      {/* Slash Command Popup inside WYSIWYG Canvas */}
      {slashMatch && slashItems.length > 0 && (
        <SlashMenuPopup
          items={slashItems}
          activeIndex={slashActiveIdx}
          position={slashMatch.position}
          onSelect={applySlashCommand}
          onHover={setSlashActiveIdx}
        />
      )}
    </div>
  );
};

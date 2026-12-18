import React, { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  ChevronDown,
  Code2,
  Indent,
  Italic,
  Link2,
  Strikethrough,
  Type,
  Underline,
} from './ThemedIcons';
import { sanitizeRichWordHtml } from '../utils/docxCodec';
import { compressImageFile } from '../utils/imageStore';
import { sanitizeUrl } from '../utils/markdown';
import { SLASH_COMMANDS, type SlashCommandItem } from '../utils/multiCursor';
import { ImageLightbox } from './ImageLightbox';
import { SlashMenuPopup } from './SlashMenuPopup';
import { WordColorPopover } from './WordColorPopover';

export interface WordEditorHandle {
  getHtml: () => string;
  focus: () => void;
  insertImages: (files: FileList | File[]) => Promise<void>;
  scrollToHeadingIndex: (headingIndex: number) => void;
}

interface WordEditorProps {
  docId: string;
  html: string;
  onChange: (nextHtml: string) => void;
  onEditorBlur?: () => void;
  onNotify: (msg: string) => void;
}

interface SlashMatchState {
  textNode: Text;
  startOffset: number;
  endOffset: number;
  query: string;
  position: { left: number; top: number };
}

interface BubbleState {
  left: number;
  top: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  code: boolean;
}

const WORD_SLASH_COMMANDS: SlashCommandItem[] = [
  ...SLASH_COMMANDS,
  {
    id: 'image',
    label: '插入图片',
    hint: 'img',
    keywords: ['image', 'img', 'pic', 'tp', 'tupian', '图片'],
    action: 'image',
  },
  {
    id: 'pagebreak',
    label: '分页符',
    hint: 'page',
    keywords: ['page', 'break', 'fy', 'fenye', '分页'],
    action: 'pagebreak',
  },
];

function filterWordSlashCommands(query: string): SlashCommandItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return WORD_SLASH_COMMANDS;
  return WORD_SLASH_COMMANDS.filter(
    (item) =>
      item.label.toLowerCase().includes(q) ||
      item.hint.toLowerCase().includes(q) ||
      item.keywords.some((kw) => kw.includes(q))
  );
}

const WORD_HISTORY_CACHE = new Map<
  string,
  {
    docId: string;
    stack: string[];
    index: number;
    lastPushAt: number;
  }
>();

/**
 * Pure distraction-free A4 Word editor with slash-command insertion,
 * floating selection formatting bubble, image lightbox, and table controls.
 */
export const WordEditor = React.forwardRef<WordEditorHandle, WordEditorProps>(
  ({ docId, html, onChange, onEditorBlur, onNotify }, ref) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const editorRef = useRef<HTMLDivElement>(null);
    const imageInputRef = useRef<HTMLInputElement>(null);
    const bubbleRef = useRef<HTMLDivElement>(null);
    const savedRangeRef = useRef<Range | null>(null);
    const lastEmittedHtmlRef = useRef<string>('');
    const activeDocIdRef = useRef<string | null>(null);

    const [insideTable, setInsideTable] = useState(false);
    const [textColor, setTextColor] = useState<string | null>('#DC2626');
    const [highlightColor, setHighlightColor] = useState<string | null>('#FEF08A');

    const [bubble, setBubble] = useState<BubbleState | null>(null);
    const [bubbleSubmenu, setBubbleSubmenu] = useState<'block' | 'align' | 'color' | null>(null);

    const [slashMatch, setSlashMatch] = useState<SlashMatchState | null>(null);
    const [slashActiveIdx, setSlashActiveIdx] = useState(0);

    const [lightboxImgEl, setLightboxImgEl] = useState<HTMLImageElement | null>(null);
    const [lightboxTarget, setLightboxTarget] = useState<{ src: string; alt?: string } | null>(
      null
    );
    const [selectedImgEl, setSelectedImgEl] = useState<HTMLImageElement | null>(null);
    const [selectedImgWidthPct, setSelectedImgWidthPct] = useState<number>(100);
    const [linkPopoverOpen, setLinkPopoverOpen] = useState<boolean>(false);
    const [linkUrlDraft, setLinkUrlDraft] = useState<string>('https://');
    const linkInputRef = useRef<HTMLInputElement>(null);

    const [showPageGuides, setShowPageGuides] = useState<boolean>(false);

    // Controlled independent Undo/Redo stack persisted per docId across tab switches
    const historyRef = useRef<{
      docId: string;
      stack: string[];
      index: number;
      lastPushAt: number;
    }>(
      WORD_HISTORY_CACHE.get(docId) ?? {
        docId,
        stack: [sanitizeRichWordHtml(html)],
        index: 0,
        lastPushAt: 0,
      }
    );

    const slashItems = useMemo(
      () => (slashMatch ? filterWordSlashCommands(slashMatch.query) : []),
      [slashMatch]
    );

    const pushHistorySnapshot = useCallback((cleaned: string, coalesce: boolean) => {
      const h = historyRef.current;
      if (h.stack[h.index] === cleaned) return;
      const now = Date.now();
      if (coalesce && now - h.lastPushAt < 420 && h.index === h.stack.length - 1 && h.index > 0) {
        h.stack[h.index] = cleaned;
        h.lastPushAt = now;
        return;
      }
      const nextStack = h.stack.slice(0, h.index + 1);
      nextStack.push(cleaned);
      if (nextStack.length > 100) {
        nextStack.shift();
      }
      h.stack = nextStack;
      h.index = nextStack.length - 1;
      h.lastPushAt = now;
      WORD_HISTORY_CACHE.set(h.docId, h);
    }, []);

    const emitChange = useCallback(
      (coalesce: boolean = false) => {
        const el = editorRef.current;
        if (!el) return;
        const cleaned = sanitizeRichWordHtml(el.innerHTML);
        pushHistorySnapshot(cleaned, coalesce);
        lastEmittedHtmlRef.current = cleaned;
        onChange(cleaned);
      },
      [onChange, pushHistorySnapshot]
    );

    const applyHistoryDelta = useCallback(
      (delta: -1 | 1) => {
        const h = historyRef.current;
        const nextIdx = h.index + delta;
        if (nextIdx < 0 || nextIdx >= h.stack.length) return;
        h.index = nextIdx;
        const nextHtml = h.stack[nextIdx];
        const el = editorRef.current;
        if (el) {
          el.innerHTML = nextHtml;
          el.focus();
        }
        lastEmittedHtmlRef.current = nextHtml;
        setSelectedImgEl(null);
        setBubble(null);
        onChange(nextHtml);
      },
      [onChange]
    );

    const isSelectionInsideEditor = useCallback((sel: Selection | null): boolean => {
      if (!sel || sel.rangeCount === 0 || !editorRef.current) return false;
      const range = sel.getRangeAt(0);
      return editorRef.current.contains(range.commonAncestorContainer);
    }, []);

    const saveCurrentRange = useCallback(() => {
      const sel = window.getSelection();
      if (isSelectionInsideEditor(sel) && sel) {
        savedRangeRef.current = sel.getRangeAt(0).cloneRange();
      }
    }, [isSelectionInsideEditor]);

    const restoreSavedRange = useCallback((): Range | null => {
      const editor = editorRef.current;
      if (!editor) return null;
      editor.focus();
      const sel = window.getSelection();
      if (!sel) return null;
      if (savedRangeRef.current && editor.contains(savedRangeRef.current.commonAncestorContainer)) {
        sel.removeAllRanges();
        sel.addRange(savedRangeRef.current);
        return savedRangeRef.current;
      }
      if (sel.rangeCount > 0 && editor.contains(sel.getRangeAt(0).commonAncestorContainer)) {
        return sel.getRangeAt(0);
      }
      return null;
    }, []);

    const findAncestorTag = useCallback((node: Node | null, tagRegex: RegExp): HTMLElement | null => {
      let cur: Node | null = node;
      while (cur && cur !== editorRef.current) {
        if (cur instanceof HTMLElement && tagRegex.test(cur.tagName)) {
          return cur;
        }
        cur = cur.parentNode;
      }
      return null;
    }, []);

    const refreshSelectionUi = useCallback(() => {
      const sel = window.getSelection();
      if (!isSelectionInsideEditor(sel) || !sel) {
        setInsideTable(false);
        setBubble(null);
        return;
      }

      const range = sel.getRangeAt(0);
      savedRangeRef.current = range.cloneRange();
      setInsideTable(Boolean(findAncestorTag(sel.anchorNode, /^TABLE$/)));

      if (range.collapsed || !range.toString().trim()) {
        setBubble(null);
        setBubbleSubmenu(null);
        return;
      }

      const rect = range.getBoundingClientRect();
      if (rect.width <= 0 && rect.height <= 0) {
        setBubble(null);
        return;
      }

      const estHalfW = 195;
      const centerX = rect.left + rect.width / 2;
      const clampedLeft = Math.max(
        estHalfW + 12,
        Math.min(window.innerWidth - estHalfW - 12, centerX)
      );
      const showBelow = rect.top < 110;
      const top = showBelow
        ? Math.min(window.innerHeight - 60, rect.bottom + 8)
        : Math.max(54, rect.top - 48);

      const isCode = Boolean(findAncestorTag(sel.anchorNode, /^CODE$/));
      let bold = false;
      let italic = false;
      let underline = false;
      let strike = false;
      try {
        bold = document.queryCommandState('bold');
        italic = document.queryCommandState('italic');
        underline = document.queryCommandState('underline');
        strike = document.queryCommandState('strikeThrough');
      } catch {
        // Ignore queryCommandState errors
      }

      setBubble({
        left: clampedLeft,
        top,
        bold,
        italic,
        underline,
        strike,
        code: isCode,
      });
    }, [findAncestorTag, isSelectionInsideEditor]);

    const detectSlashInEditor = useCallback(() => {
      const sel = window.getSelection();
      if (!isSelectionInsideEditor(sel) || !sel || !sel.isCollapsed) {
        setSlashMatch(null);
        return;
      }
      const range = sel.getRangeAt(0);
      const container = range.startContainer;
      if (container.nodeType !== Node.TEXT_NODE) {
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
      const hostRect = containerRef.current?.getBoundingClientRect();
      const caretRect = range.getBoundingClientRect();
      if (!hostRect) {
        setSlashMatch(null);
        return;
      }
      const rawLeft = (caretRect.left || hostRect.left + 48) - hostRect.left;
      const rawTop = (caretRect.bottom || caretRect.top || hostRect.top + 48) - hostRect.top + 6;
      const left = Math.max(16, Math.min(Math.max(16, hostRect.width - 230), rawLeft));
      const top = Math.max(16, Math.min(Math.max(16, hostRect.height - 240), rawTop));

      setSlashMatch({
        textNode,
        startOffset: slashStartOffset,
        endOffset: offset,
        query,
        position: { left, top },
      });
      setSlashActiveIdx(0);
    }, [isSelectionInsideEditor]);

    const insertHtmlAtCursor = useCallback(
      (snippet: string) => {
        restoreSavedRange();
        document.execCommand('insertHTML', false, snippet);
        emitChange();
        refreshSelectionUi();
      },
      [emitChange, refreshSelectionUi, restoreSavedRange]
    );

    const handleInsertImages = useCallback(
      async (files: FileList | File[]) => {
        const imgs = Array.from(files).filter((f) => f.type.startsWith('image/'));
        if (imgs.length === 0) return;
        for (const file of imgs) {
          try {
            const compressed = await compressImageFile(file, { persistToDb: false });
            insertHtmlAtCursor(
              `<img src="${compressed.dataUrl}" alt="${compressed.altText}" style="max-width:100%;height:auto" />`
            );
          } catch {
            onNotify(`插入图片 ${file.name} 失败`);
          }
        }
      },
      [insertHtmlAtCursor, onNotify]
    );

    useImperativeHandle(
      ref,
      () => ({
        getHtml: () => {
          const el = editorRef.current;
          return el ? sanitizeRichWordHtml(el.innerHTML) : html;
        },
        focus: () => editorRef.current?.focus(),
        insertImages: handleInsertImages,
        scrollToHeadingIndex: (headingIndex: number) => {
          const el = editorRef.current;
          if (!el) return;
          const headings = el.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6');
          const target = headings[headingIndex];
          if (target) {
            target.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        },
      }),
      [handleInsertImages, html]
    );

    useEffect(() => {
      const el = editorRef.current;
      if (!el) return;
      const isDocSwitched = activeDocIdRef.current !== docId;
      if (isDocSwitched || html !== lastEmittedHtmlRef.current) {
        activeDocIdRef.current = docId;
        const safe = sanitizeRichWordHtml(html);
        el.innerHTML = safe;
        lastEmittedHtmlRef.current = safe;
        if (isDocSwitched) {
          const cached = WORD_HISTORY_CACHE.get(docId);
          if (cached && cached.stack[cached.index] === safe) {
            historyRef.current = cached;
          } else {
            const fresh = {
              docId,
              stack: [safe],
              index: 0,
              lastPushAt: 0,
            };
            WORD_HISTORY_CACHE.set(docId, fresh);
            historyRef.current = fresh;
          }
        } else {
          pushHistorySnapshot(safe, false);
        }
        setBubble(null);
        setSlashMatch(null);
        setSelectedImgEl(null);
      }
    }, [docId, html, pushHistorySnapshot]);

    useEffect(() => {
      const onPointerDown = (e: MouseEvent) => {
        const target = e.target as Node | null;
        if (bubbleSubmenu && bubbleRef.current && !bubbleRef.current.contains(target)) {
          setBubbleSubmenu(null);
        }
        if (
          bubble &&
          bubbleRef.current &&
          !bubbleRef.current.contains(target) &&
          editorRef.current &&
          !editorRef.current.contains(target)
        ) {
          setBubble(null);
          setBubbleSubmenu(null);
        }
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          setBubbleSubmenu(null);
          setSlashMatch(null);
        }
      };
      window.addEventListener('mousedown', onPointerDown);
      window.addEventListener('keydown', onKey);
      return () => {
        window.removeEventListener('mousedown', onPointerDown);
        window.removeEventListener('keydown', onKey);
      };
    }, [bubble, bubbleSubmenu]);

    useEffect(() => {
      const onSelChange = () => {
        const sel = window.getSelection();
        if (!sel || !editorRef.current) return;
        if (sel.rangeCount > 0 && editorRef.current.contains(sel.getRangeAt(0).commonAncestorContainer)) {
          savedRangeRef.current = sel.getRangeAt(0).cloneRange();
        }
      };
      document.addEventListener('selectionchange', onSelChange);
      return () => document.removeEventListener('selectionchange', onSelChange);
    }, []);

    const exec = useCallback(
      (command: string, value?: string) => {
        restoreSavedRange();
        try {
          document.execCommand('styleWithCSS', false, 'true');
        } catch {
          // Ignore if unsupported
        }
        document.execCommand(command, false, value);
        saveCurrentRange();
        emitChange();
        refreshSelectionUi();
      },
      [emitChange, refreshSelectionUi, restoreSavedRange, saveCurrentRange]
    );

    const applyColorToSelection = useCallback(
      (prop: 'color' | 'backgroundColor', color: string | null) => {
        const range = restoreSavedRange();
        if (!range) return;

        if (prop === 'color') {
          setTextColor(color);
        } else {
          setHighlightColor(color);
        }

        if (color === null) {
          if (prop === 'backgroundColor') {
            try {
              document.execCommand('styleWithCSS', false, 'true');
            } catch {
              // Ignore
            }
            document.execCommand('hiliteColor', false, 'transparent');
          } else if (!range.collapsed) {
            const frag = range.extractContents();
            const walker = document.createTreeWalker(frag, NodeFilter.SHOW_ELEMENT);
            let cur = walker.nextNode() as HTMLElement | null;
            while (cur) {
              cur.style.color = '';
              if (cur.tagName === 'FONT') {
                cur.removeAttribute('color');
              }
              cur = walker.nextNode() as HTMLElement | null;
            }
            const coloredParent = findAncestorTag(range.startContainer, /^(SPAN|FONT)$/);
            if (
              coloredParent &&
              (coloredParent.style.color || coloredParent.getAttribute('color'))
            ) {
              const resetSpan = document.createElement('span');
              resetSpan.style.color = 'initial';
              resetSpan.appendChild(frag);
              range.insertNode(resetSpan);
              range.selectNodeContents(resetSpan);
            } else {
              const wrapper = document.createElement('span');
              wrapper.appendChild(frag);
              const firstChild = wrapper.firstChild;
              const lastChild = wrapper.lastChild;
              while (wrapper.firstChild) {
                range.insertNode(wrapper.lastChild!);
              }
              if (firstChild && lastChild) {
                range.setStartBefore(firstChild);
                range.setEndAfter(lastChild);
              }
            }
            const sel = window.getSelection();
            if (sel) {
              sel.removeAllRanges();
              sel.addRange(range);
            }
          }
          saveCurrentRange();
          emitChange();
          refreshSelectionUi();
          return;
        }

        try {
          document.execCommand('styleWithCSS', false, 'true');
        } catch {
          // Ignore
        }
        document.execCommand(prop === 'color' ? 'foreColor' : 'hiliteColor', false, color);
        saveCurrentRange();
        emitChange();
        refreshSelectionUi();
      },
      [emitChange, findAncestorTag, refreshSelectionUi, restoreSavedRange, saveCurrentRange]
    );

    const toggleInlineCode = useCallback(() => {
      const range = restoreSavedRange();
      if (!range) return;
      const existingCode = findAncestorTag(range.startContainer, /^CODE$/);
      if (existingCode) {
        const parent = existingCode.parentNode;
        if (parent) {
          const textNode = document.createTextNode(existingCode.textContent || '');
          parent.replaceChild(textNode, existingCode);
          const sel = window.getSelection();
          if (sel) {
            const nextRange = document.createRange();
            nextRange.selectNodeContents(textNode);
            sel.removeAllRanges();
            sel.addRange(nextRange);
          }
        }
      } else if (!range.collapsed) {
        const codeEl = document.createElement('code');
        try {
          codeEl.appendChild(range.extractContents());
          range.insertNode(codeEl);
          const sel = window.getSelection();
          if (sel) {
            const nextRange = document.createRange();
            nextRange.selectNodeContents(codeEl);
            sel.removeAllRanges();
            sel.addRange(nextRange);
          }
        } catch {
          // Ignore invalid range split
        }
      }
      saveCurrentRange();
      emitChange();
      refreshSelectionUi();
    }, [emitChange, findAncestorTag, refreshSelectionUi, restoreSavedRange, saveCurrentRange]);

    const toggleFirstLineIndent = () => {
      const range = restoreSavedRange();
      if (!range) return;
      const block = findAncestorTag(range.startContainer, /^(P|H[1-6]|LI|BLOCKQUOTE|DIV|TD|TH)$/);
      if (!block) return;
      block.style.textIndent = block.style.textIndent === '2em' ? '' : '2em';
      emitChange();
    };

    const handleInsertTable = useCallback(() => {
      const tableHtml =
        '<table><tbody>' +
        '<tr><th>列 1</th><th>列 2</th><th>列 3</th></tr>' +
        '<tr><td>内容</td><td>内容</td><td>内容</td></tr>' +
        '<tr><td>内容</td><td>内容</td><td>内容</td></tr>' +
        '</tbody></table><p><br /></p>';
      insertHtmlAtCursor(tableHtml);
    }, [insertHtmlAtCursor]);

    const handleInsertLink = useCallback(() => {
      saveCurrentRange();
      setBubble(null);
      setBubbleSubmenu(null);
      setLinkUrlDraft('https://');
      setLinkPopoverOpen(true);
      requestAnimationFrame(() => {
        linkInputRef.current?.focus();
        linkInputRef.current?.select();
      });
    }, [saveCurrentRange]);

    const commitInsertLink = useCallback(() => {
      const rawUrl = linkUrlDraft.trim();
      setLinkPopoverOpen(false);
      if (!rawUrl || rawUrl === 'https://') return;
      const safe = sanitizeUrl(rawUrl);
      if (safe === '#') {
        onNotify('请输入合法的链接地址');
        return;
      }
      const range = restoreSavedRange();
      if (range && !range.collapsed) {
        const sel = window.getSelection();
        if (sel) {
          sel.removeAllRanges();
          sel.addRange(range);
        }
        document.execCommand('createLink', false, safe);
        emitChange();
        refreshSelectionUi();
      } else {
        insertHtmlAtCursor(
          `<a href="${safe}" target="_blank" rel="noopener noreferrer">${safe}</a>`
        );
      }
    }, [emitChange, insertHtmlAtCursor, linkUrlDraft, onNotify, refreshSelectionUi, restoreSavedRange]);

    const executeSlashCommand = useCallback(
      (item: SlashCommandItem) => {
        if (!slashMatch) return;
        const editor = editorRef.current;
        if (!editor) return;

        editor.focus();
        const sel = window.getSelection();
        if (sel && editor.contains(slashMatch.textNode)) {
          const delRange = document.createRange();
          const maxLen = slashMatch.textNode.nodeValue?.length ?? 0;
          delRange.setStart(slashMatch.textNode, Math.min(slashMatch.startOffset, maxLen));
          delRange.setEnd(slashMatch.textNode, Math.min(slashMatch.endOffset, maxLen));
          delRange.deleteContents();
          sel.removeAllRanges();
          sel.addRange(delRange);
          savedRangeRef.current = delRange.cloneRange();
        }
        setSlashMatch(null);

        switch (item.action) {
          case 'h1':
            exec('formatBlock', 'h1');
            break;
          case 'h2':
            exec('formatBlock', 'h2');
            break;
          case 'h3':
            exec('formatBlock', 'h3');
            break;
          case 'quote':
            exec('formatBlock', 'blockquote');
            break;
          case 'codeblock':
            exec('formatBlock', 'pre');
            break;
          case 'ul':
            exec('insertUnorderedList');
            break;
          case 'ol':
            exec('insertOrderedList');
            break;
          case 'task':
            insertHtmlAtCursor('<span>☐ </span>');
            break;
          case 'table':
            handleInsertTable();
            break;
          case 'hr':
            insertHtmlAtCursor('<hr /><p><br /></p>');
            break;
          case 'link':
            handleInsertLink();
            break;
          case 'image':
            imageInputRef.current?.click();
            break;
          case 'pagebreak':
            insertHtmlAtCursor('<hr data-page-break="true" /><p><br /></p>');
            break;
          default:
            break;
        }
      },
      [exec, handleInsertLink, handleInsertTable, insertHtmlAtCursor, slashMatch]
    );

    const mutateCurrentTable = (action: 'add-row' | 'del-row' | 'add-col' | 'del-col' | 'del-table') => {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return;
      let node: Node | null = sel.anchorNode;
      let cell: HTMLTableCellElement | null = null;
      let row: HTMLTableRowElement | null = null;
      let table: HTMLTableElement | null = null;
      while (node && node !== editorRef.current) {
        if (!cell && node instanceof HTMLTableCellElement) cell = node;
        if (!row && node instanceof HTMLTableRowElement) row = node;
        if (!table && node instanceof HTMLTableElement) {
          table = node;
          break;
        }
        node = node.parentNode;
      }
      if (!table) return;

      if (action === 'del-table') {
        table.remove();
        setInsideTable(false);
        emitChange();
        return;
      }
      if (!row || !cell) return;

      const rowIdx = row.rowIndex;
      const cellIdx = cell.cellIndex;

      if (action === 'add-row') {
        const nextRow = table.insertRow(rowIdx + 1);
        const colCount = row.cells.length || 1;
        for (let i = 0; i < colCount; i++) {
          const td = nextRow.insertCell();
          td.innerHTML = '内容';
        }
      } else if (action === 'del-row') {
        if (table.rows.length <= 1) table.remove();
        else table.deleteRow(rowIdx);
      } else if (action === 'add-col') {
        for (let r = 0; r < table.rows.length; r++) {
          const targetRow = table.rows[r];
          const newCell = document.createElement(r === 0 ? 'th' : 'td');
          newCell.innerHTML = r === 0 ? '新列' : '内容';
          const refCell = targetRow.cells[cellIdx + 1] || null;
          targetRow.insertBefore(newCell, refCell);
        }
      } else if (action === 'del-col') {
        const colCount = row.cells.length;
        if (colCount <= 1) {
          table.remove();
        } else {
          for (let r = 0; r < table.rows.length; r++) {
            if (table.rows[r].cells[cellIdx]) {
              table.rows[r].deleteCell(cellIdx);
            }
          }
        }
      }
      emitChange();
      refreshSelectionUi();
    };

    const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
      e.stopPropagation();
      const imageFiles = Array.from(e.clipboardData?.files || []).filter((f) =>
        f.type.startsWith('image/')
      );
      if (imageFiles.length > 0) {
        e.preventDefault();
        void handleInsertImages(imageFiles);
        return;
      }
      const htmlClip = e.clipboardData?.getData('text/html');
      if (htmlClip) {
        e.preventDefault();
        insertHtmlAtCursor(sanitizeRichWordHtml(htmlClip));
      }
    };

    const handleSheetClick = (e: React.MouseEvent<HTMLDivElement>) => {
      const target = e.target;
      if (target instanceof HTMLImageElement && target.src) {
        e.preventDefault();
        setSelectedImgEl(target);
        const wStyle = target.style.width || '';
        const pctMatch = wStyle.match(/^(\d+)%$/);
        setSelectedImgWidthPct(pctMatch ? Number(pctMatch[1]) : 100);
        return;
      }
      if (selectedImgEl) {
        setSelectedImgEl(null);
      }
    };

    const handleSheetDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
      const target = e.target;
      if (target instanceof HTMLImageElement && target.src) {
        e.preventDefault();
        setLightboxImgEl(target);
        setLightboxTarget({ src: target.src, alt: target.alt || undefined });
      }
    };

    const applySelectedImageWidth = (pct: number) => {
      if (!selectedImgEl) return;
      selectedImgEl.style.width = `${pct}%`;
      selectedImgEl.style.maxWidth = '100%';
      selectedImgEl.style.height = 'auto';
      setSelectedImgWidthPct(pct);
      emitChange(false);
    };

    const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && !e.altKey) {
        const lower = e.key.toLowerCase();
        if (lower === 'z' && !e.shiftKey) {
          e.preventDefault();
          applyHistoryDelta(-1);
          return;
        }
        if (lower === 'y' || (lower === 'z' && e.shiftKey)) {
          e.preventDefault();
          applyHistoryDelta(1);
          return;
        }
      }

      if (slashMatch && slashItems.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setSlashActiveIdx((prev) => (prev + 1) % slashItems.length);
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          setSlashActiveIdx((prev) => (prev - 1 + slashItems.length) % slashItems.length);
          return;
        }
        if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault();
          const chosen = slashItems[Math.min(slashActiveIdx, slashItems.length - 1)];
          if (chosen) executeSlashCommand(chosen);
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          setSlashMatch(null);
          return;
        }
      }
    };

    return (
      <div ref={containerRef} className="relative flex-1 flex flex-col min-w-0 min-h-0 bg-canvas">
        <input
          ref={imageInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files) {
              void handleInsertImages(e.target.files);
            }
            e.target.value = '';
          }}
        />

        {/* Pure A4 Paper Writing Surface (No Top Toolbar Clutter) */}
        <div
          onScroll={() => {
            if (bubble) setBubble(null);
            if (slashMatch) setSlashMatch(null);
          }}
          className="flex-1 overflow-y-auto px-4 py-6 sm:px-8 sm:py-8 bg-subtle/50 print:p-0 print:bg-white"
        >
          <div
            ref={editorRef}
            contentEditable
            suppressContentEditableWarning
            role="textbox"
            aria-multiline="true"
            aria-label="Word 文档编辑区"
            onInput={() => {
              emitChange(true);
              detectSlashInEditor();
            }}
            onClick={handleSheetClick}
            onDoubleClick={handleSheetDoubleClick}
            onKeyDown={handleEditorKeyDown}
            onKeyUp={() => {
              refreshSelectionUi();
              detectSlashInEditor();
            }}
            onMouseUp={() => {
              refreshSelectionUi();
              setSlashMatch(null);
            }}
            onPaste={handlePaste}
            onBlur={() => onEditorBlur?.()}
            style={
              showPageGuides
                ? {
                    backgroundImage:
                      'repeating-linear-gradient(to bottom, transparent 0, transparent 1039px, color-mix(in srgb, var(--accent) 45%, transparent) 1039px, color-mix(in srgb, var(--accent) 45%, transparent) 1041px)',
                  }
                : undefined
            }
            className="word-a4-sheet mx-auto w-full max-w-[794px] min-h-[1040px] bg-surface border border-hairline shadow-sm rounded-sm px-10 py-10 sm:px-16 sm:py-14 text-ink focus:outline-none print:border-0 print:shadow-none print:p-0"
          />
          <button
            type="button"
            onClick={() => setShowPageGuides((v) => !v)}
            aria-pressed={showPageGuides}
            title="显示或隐藏 A4 打印分页参考线"
            className={`no-print fixed bottom-10 right-6 z-20 px-2.5 py-1 rounded-lg border text-[11px] backdrop-blur-xs transition-colors cursor-pointer ${
              showPageGuides
                ? 'border-accent/45 bg-accent/12 text-accent font-medium'
                : 'border-hairline bg-surface/85 text-ink-muted hover:text-ink hover:bg-subtle'
            }`}
          >
            {showPageGuides ? 'A4 分页线：开' : 'A4 分页线'}
          </button>
        </div>

        {/* Contextual Image Resize Pill (When an image is selected) */}
        {selectedImgEl && !insideTable && (
          <div
            onMouseDown={(e) => e.preventDefault()}
            className="no-print absolute bottom-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1 px-2.5 py-1 rounded-xl border border-hairline bg-surface/95 backdrop-blur-sm shadow-lg text-[11px] text-ink"
          >
            <span className="text-ink-muted mr-1">图片缩放:</span>
            {[30, 50, 75, 100].map((pct) => (
              <button
                key={pct}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applySelectedImageWidth(pct)}
                className={`px-1.5 py-0.5 rounded cursor-pointer ${
                  selectedImgWidthPct === pct
                    ? 'bg-accent text-white'
                    : 'bg-subtle hover:bg-hover'
                }`}
              >
                {pct}%
              </button>
            ))}
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setLightboxImgEl(selectedImgEl);
                setLightboxTarget({
                  src: selectedImgEl.src,
                  alt: selectedImgEl.alt || undefined,
                });
              }}
              className="px-1.5 py-0.5 rounded bg-subtle hover:bg-hover cursor-pointer"
            >
              放大预览
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                selectedImgEl.remove();
                setSelectedImgEl(null);
                emitChange(false);
              }}
              className="px-1.5 py-0.5 rounded text-rose-600 hover:bg-rose-500/10 cursor-pointer"
            >
              删除
            </button>
          </div>
        )}

        {/* Subtle Contextual Table Pill (Only visible when cursor is inside a table) */}
        {insideTable && (
          <div
            onMouseDown={(e) => e.preventDefault()}
            className="no-print absolute bottom-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1 px-2.5 py-1 rounded-xl border border-hairline bg-surface/95 backdrop-blur-sm shadow-lg text-[11px] text-ink"
          >
            <span className="text-ink-muted mr-1">表格:</span>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => mutateCurrentTable('add-row')}
              className="px-1.5 py-0.5 rounded bg-subtle hover:bg-hover cursor-pointer"
            >
              +行
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => mutateCurrentTable('add-col')}
              className="px-1.5 py-0.5 rounded bg-subtle hover:bg-hover cursor-pointer"
            >
              +列
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => mutateCurrentTable('del-row')}
              className="px-1.5 py-0.5 rounded bg-subtle hover:bg-hover cursor-pointer"
            >
              -行
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => mutateCurrentTable('del-col')}
              className="px-1.5 py-0.5 rounded bg-subtle hover:bg-hover cursor-pointer"
            >
              -列
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => mutateCurrentTable('del-table')}
              className="px-1.5 py-0.5 rounded text-rose-600 hover:bg-rose-500/10 cursor-pointer"
            >
              删表
            </button>
          </div>
        )}

        {/* Slash (/) Quick Insert Menu */}
        {slashMatch && (
          <SlashMenuPopup
            items={slashItems}
            activeIndex={slashActiveIdx}
            position={slashMatch.position}
            onSelect={executeSlashCommand}
            onHover={setSlashActiveIdx}
          />
        )}

        {/* Inline Hyperlink Input Bar (Iframe-safe replacement for window.prompt) */}
        {linkPopoverOpen && (
          <div
            role="dialog"
            aria-label="插入超链接"
            className="no-print absolute top-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-1.5 px-3 py-2 rounded-xl border border-hairline bg-surface shadow-xl text-xs text-ink"
          >
            <Link2 className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
            <input
              ref={linkInputRef}
              type="url"
              value={linkUrlDraft}
              onChange={(e) => setLinkUrlDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitInsertLink();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setLinkPopoverOpen(false);
                  restoreSavedRange();
                }
              }}
              placeholder="https://example.com"
              className="w-60 px-2 py-1 rounded-md border border-hairline bg-canvas text-xs text-ink focus:outline-none focus:border-accent"
            />
            <button
              type="button"
              onClick={commitInsertLink}
              className="px-2.5 py-1 rounded-md bg-accent text-accent-fg font-medium hover:opacity-90 cursor-pointer"
            >
              插入
            </button>
            <button
              type="button"
              onClick={() => {
                setLinkPopoverOpen(false);
                restoreSavedRange();
              }}
              className="px-2 py-1 rounded-md border border-hairline text-ink-secondary hover:text-ink hover:bg-subtle cursor-pointer"
            >
              取消
            </button>
          </div>
        )}

        {/* Floating Selection Bubble Toolbar */}
        {bubble && !linkPopoverOpen && (
          <div
            ref={bubbleRef}
            role="toolbar"
            aria-label="选中文字快捷编辑工具条"
            onMouseDown={(e) => e.preventDefault()}
            style={{
              left: bubble.left,
              top: bubble.top,
              transform: 'translateX(-50%)',
            }}
            className="no-print fixed z-40 flex items-center gap-0.5 px-1.5 py-1 rounded-xl border border-hairline bg-surface/98 backdrop-blur-sm shadow-xl text-xs text-ink select-none"
          >
            {/* Block Style Dropdown */}
            <div className="relative">
              <button
                type="button"
                title="文本样式"
                aria-label="文本样式"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setBubbleSubmenu((prev) => (prev === 'block' ? null : 'block'))}
                className="h-7 px-1.5 rounded-lg inline-flex items-center gap-0.5 text-ink-secondary hover:text-ink hover:bg-subtle cursor-pointer"
              >
                <Type className="w-3.5 h-3.5" aria-hidden="true" />
                <ChevronDown className="w-2.5 h-2.5 text-ink-muted" aria-hidden="true" />
              </button>
              {bubbleSubmenu === 'block' && (
                <div className="absolute left-0 top-full mt-1.5 w-28 rounded-xl border border-hairline bg-surface p-1 shadow-xl z-50">
                  {[
                    { label: '正文', val: 'p' },
                    { label: '标题 1', val: 'h1' },
                    { label: '标题 2', val: 'h2' },
                    { label: '标题 3', val: 'h3' },
                    { label: '引用', val: 'blockquote' },
                  ].map((item) => (
                    <button
                      key={item.val}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        exec('formatBlock', item.val);
                        setBubbleSubmenu(null);
                      }}
                      className="w-full px-2 py-1 rounded-lg text-left text-xs hover:bg-subtle cursor-pointer"
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Alignment & Indent Dropdown */}
            <div className="relative">
              <button
                type="button"
                title="对齐与缩进"
                aria-label="对齐方式"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setBubbleSubmenu((prev) => (prev === 'align' ? null : 'align'))}
                className="h-7 px-1.5 rounded-lg inline-flex items-center gap-0.5 text-ink-secondary hover:text-ink hover:bg-subtle cursor-pointer"
              >
                <AlignLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <ChevronDown className="w-2.5 h-2.5 text-ink-muted" aria-hidden="true" />
              </button>
              {bubbleSubmenu === 'align' && (
                <div className="absolute left-0 top-full mt-1.5 w-32 rounded-xl border border-hairline bg-surface p-1 shadow-xl z-50">
                  {[
                    { label: '左对齐', cmd: 'justifyLeft', Icon: AlignLeft },
                    { label: '居中对齐', cmd: 'justifyCenter', Icon: AlignCenter },
                    { label: '右对齐', cmd: 'justifyRight', Icon: AlignRight },
                    { label: '两端对齐', cmd: 'justifyFull', Icon: AlignJustify },
                  ].map(({ label, cmd, Icon }) => (
                    <button
                      key={cmd}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        exec(cmd);
                        setBubbleSubmenu(null);
                      }}
                      className="w-full flex items-center gap-1.5 px-2 py-1 rounded-lg text-left text-xs hover:bg-subtle cursor-pointer"
                    >
                      <Icon className="w-3 h-3 text-ink-muted" aria-hidden="true" />
                      <span>{label}</span>
                    </button>
                  ))}
                  <div className="my-1 h-px bg-hairline" aria-hidden="true" />
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      toggleFirstLineIndent();
                      setBubbleSubmenu(null);
                    }}
                    className="w-full flex items-center gap-1.5 px-2 py-1 rounded-lg text-left text-xs hover:bg-subtle cursor-pointer"
                  >
                    <Indent className="w-3 h-3 text-ink-muted" aria-hidden="true" />
                    <span>首行缩进</span>
                  </button>
                </div>
              )}
            </div>

            <div className="w-px h-4 bg-hairline mx-0.5" aria-hidden="true" />

            <button
              type="button"
              title="加粗"
              aria-label="悬浮加粗"
              aria-pressed={bubble.bold}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => exec('bold')}
              className={`w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer ${
                bubble.bold ? 'bg-subtle text-accent' : 'text-ink-secondary hover:text-ink hover:bg-subtle'
              }`}
            >
              <Bold className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              title="删除线"
              aria-label="悬浮删除线"
              aria-pressed={bubble.strike}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => exec('strikeThrough')}
              className={`w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer ${
                bubble.strike ? 'bg-subtle text-accent' : 'text-ink-secondary hover:text-ink hover:bg-subtle'
              }`}
            >
              <Strikethrough className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              title="斜体"
              aria-label="悬浮斜体"
              aria-pressed={bubble.italic}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => exec('italic')}
              className={`w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer ${
                bubble.italic ? 'bg-subtle text-accent' : 'text-ink-secondary hover:text-ink hover:bg-subtle'
              }`}
            >
              <Italic className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              title="下划线"
              aria-label="悬浮下划线"
              aria-pressed={bubble.underline}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => exec('underline')}
              className={`w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer ${
                bubble.underline ? 'bg-subtle text-accent' : 'text-ink-secondary hover:text-ink hover:bg-subtle'
              }`}
            >
              <Underline className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              title="添加超链接"
              aria-label="悬浮超链接"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleInsertLink}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-ink-secondary hover:text-ink hover:bg-subtle cursor-pointer"
            >
              <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              title="行内代码"
              aria-label="悬浮行内代码"
              aria-pressed={bubble.code}
              onMouseDown={(e) => e.preventDefault()}
              onClick={toggleInlineCode}
              className={`w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer ${
                bubble.code ? 'bg-subtle text-accent' : 'text-ink-secondary hover:text-ink hover:bg-subtle'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>

            {/* Combined Text & Highlight Color Dropdown */}
            <div className="relative">
              <button
                type="button"
                title="文字与背景颜色"
                aria-label="悬浮颜色选择"
                aria-expanded={bubbleSubmenu === 'color'}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setBubbleSubmenu((prev) => (prev === 'color' ? null : 'color'))}
                className={`h-7 px-1.5 rounded-lg inline-flex items-center gap-0.5 cursor-pointer ${
                  bubbleSubmenu === 'color'
                    ? 'bg-subtle text-ink'
                    : 'text-ink-secondary hover:text-ink hover:bg-subtle'
                }`}
              >
                <span
                  className="px-1 py-0.5 rounded font-bold text-[11px] leading-none border border-black/10"
                  style={{
                    color: textColor || 'currentColor',
                    backgroundColor: highlightColor || 'transparent',
                  }}
                >
                  A
                </span>
                <ChevronDown className="w-2.5 h-2.5 text-ink-muted" aria-hidden="true" />
              </button>
              {bubbleSubmenu === 'color' && (
                <div className="absolute right-0 top-full mt-1.5 z-50">
                  <WordColorPopover
                    mode="combined"
                    activeTextColor={textColor}
                    activeBgColor={highlightColor}
                    onSelectTextColor={(c) => applyColorToSelection('color', c)}
                    onSelectBgColor={(c) => applyColorToSelection('backgroundColor', c)}
                  />
                </div>
              )}
            </div>
          </div>
        )}

        <ImageLightbox
          image={lightboxTarget}
          onClose={() => {
            setLightboxTarget(null);
            setLightboxImgEl(null);
          }}
          onDelete={
            lightboxImgEl
              ? () => {
                  lightboxImgEl.remove();
                  setLightboxTarget(null);
                  setLightboxImgEl(null);
                  emitChange();
                }
              : undefined
          }
        />
      </div>
    );
  }
);

WordEditor.displayName = 'WordEditor';
export default WordEditor;

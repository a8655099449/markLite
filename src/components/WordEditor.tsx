import React, { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  ChevronDown,
  Code2,
  FileDown,
  FileText,
  Highlighter,
  Image as ImageIcon,
  Indent,
  Italic,
  Link2,
  List,
  ListOrdered,
  Printer,
  Redo2,
  SeparatorHorizontal,
  Strikethrough,
  Table2,
  Type,
  Underline,
  Undo2,
} from 'lucide-react';
import { sanitizeRichWordHtml } from '../utils/docxCodec';
import { compressImageFile } from '../utils/imageStore';
import { sanitizeUrl } from '../utils/markdown';
import { filterSlashCommands, type SlashCommandItem } from '../utils/multiCursor';
import { FileTypeIcon } from './FileTypeIcon';
import { ImageLightbox } from './ImageLightbox';
import { SlashMenuPopup } from './SlashMenuPopup';
import { WordColorPopover } from './WordColorPopover';

export interface WordEditorHandle {
  getHtml: () => string;
  focus: () => void;
  insertImages: (files: FileList | File[]) => Promise<void>;
}

interface WordEditorProps {
  docId: string;
  title: string;
  html: string;
  onChange: (nextHtml: string) => void;
  onEditorBlur?: () => void;
  onExportDocx: () => void;
  onConvertToMarkdown: () => void;
  onPrintPdf: () => void;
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
  placement: 'above' | 'below';
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  code: boolean;
}

const FONT_FAMILIES = [
  { label: '默认字体', value: '' },
  { label: '微软雅黑', value: 'Microsoft YaHei' },
  { label: '宋体', value: 'SimSun' },
  { label: '黑体', value: 'SimHei' },
  { label: '楷体', value: 'KaiTi' },
  { label: '仿宋', value: 'FangSong' },
  { label: '等宽 Consolas', value: 'Consolas' },
];

const FONT_SIZES = [
  { label: '10pt (五号)', value: '10pt' },
  { label: '11pt', value: '11pt' },
  { label: '12pt (小四)', value: '12pt' },
  { label: '14pt (四号)', value: '14pt' },
  { label: '16pt (三号)', value: '16pt' },
  { label: '18pt (小二)', value: '18pt' },
  { label: '22pt (二号)', value: '22pt' },
  { label: '26pt (一号)', value: '26pt' },
];

const LINE_HEIGHTS = [
  { label: '1.15 倍', value: '1.15' },
  { label: '1.5 倍', value: '1.5' },
  { label: '1.75 倍', value: '1.75' },
  { label: '2.0 倍', value: '2' },
];

export const WordEditor = React.forwardRef<WordEditorHandle, WordEditorProps>(
  (
    {
      docId,
      title,
      html,
      onChange,
      onEditorBlur,
      onExportDocx,
      onConvertToMarkdown,
      onPrintPdf,
      onNotify,
    },
    ref
  ) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const editorRef = useRef<HTMLDivElement>(null);
    const imageInputRef = useRef<HTMLInputElement>(null);
    const topColorBarRef = useRef<HTMLDivElement>(null);
    const bubbleRef = useRef<HTMLDivElement>(null);
    const savedRangeRef = useRef<Range | null>(null);
    const lastEmittedHtmlRef = useRef<string>('');
    const activeDocIdRef = useRef<string | null>(null);

    const [insideTable, setInsideTable] = useState(false);
    const [textColor, setTextColor] = useState<string | null>('#DC2626');
    const [highlightColor, setHighlightColor] = useState<string | null>('#FEF08A');
    const [topColorMenu, setTopColorMenu] = useState<'text' | 'bg' | null>(null);

    const [bubble, setBubble] = useState<BubbleState | null>(null);
    const [bubbleSubmenu, setBubbleSubmenu] = useState<'block' | 'align' | 'color' | null>(null);

    const [slashMatch, setSlashMatch] = useState<SlashMatchState | null>(null);
    const [slashActiveIdx, setSlashActiveIdx] = useState(0);

    const [lightboxImgEl, setLightboxImgEl] = useState<HTMLImageElement | null>(null);
    const [lightboxTarget, setLightboxTarget] = useState<{ src: string; alt?: string } | null>(
      null
    );

    const slashItems = useMemo(
      () => (slashMatch ? filterSlashCommands(slashMatch.query) : []),
      [slashMatch]
    );

    const emitChange = useCallback(() => {
      const el = editorRef.current;
      if (!el) return;
      const cleaned = sanitizeRichWordHtml(el.innerHTML);
      lastEmittedHtmlRef.current = cleaned;
      onChange(cleaned);
    }, [onChange]);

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
        placement: showBelow ? 'below' : 'above',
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
      const rawTop = (caretRect.bottom || caretRect.top || hostRect.top + 80) - hostRect.top + 6;
      const left = Math.max(16, Math.min(Math.max(16, hostRect.width - 230), rawLeft));
      const top = Math.max(52, Math.min(Math.max(52, hostRect.height - 240), rawTop));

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
        setBubble(null);
        setSlashMatch(null);
      }
    }, [docId, html]);

    // Close popovers when clicking outside
    useEffect(() => {
      const onPointerDown = (e: MouseEvent) => {
        const target = e.target as Node | null;
        if (topColorMenu && topColorBarRef.current && !topColorBarRef.current.contains(target)) {
          setTopColorMenu(null);
        }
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
          setTopColorMenu(null);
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
    }, [bubble, bubbleSubmenu, topColorMenu]);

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

    const getSelectedBlockElement = (): HTMLElement | null => {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return null;
      return findAncestorTag(sel.anchorNode, /^(P|H[1-6]|LI|BLOCKQUOTE|DIV|TD|TH|PRE)$/);
    };

    const applyInlineSpanStyle = (cssProp: 'fontFamily' | 'fontSize', cssVal: string) => {
      const range = restoreSavedRange();
      if (!range) return;
      if (range.collapsed) {
        const block = getSelectedBlockElement();
        if (block) {
          block.style[cssProp] = cssVal;
          emitChange();
        }
        return;
      }
      const span = document.createElement('span');
      span.style[cssProp] = cssVal;
      try {
        span.appendChild(range.extractContents());
        range.insertNode(span);
        const sel = window.getSelection();
        if (sel) {
          sel.removeAllRanges();
          const nextRange = document.createRange();
          nextRange.selectNodeContents(span);
          sel.addRange(nextRange);
        }
        saveCurrentRange();
        emitChange();
        refreshSelectionUi();
      } catch {
        // Fallback when selection spans complex table boundary
      }
    };

    const toggleFirstLineIndent = () => {
      const block = getSelectedBlockElement();
      if (!block) return;
      block.style.textIndent = block.style.textIndent === '2em' ? '' : '2em';
      emitChange();
    };

    const applyLineHeight = (lh: string) => {
      const block = getSelectedBlockElement();
      if (!block) return;
      block.style.lineHeight = lh;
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
      const range = restoreSavedRange();
      const rawUrl = window.prompt('请输入链接地址（如 https://example.com）：', 'https://');
      if (!rawUrl) return;
      const safe = sanitizeUrl(rawUrl);
      if (safe === '#') {
        onNotify('请输入合法的链接地址');
        return;
      }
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
    }, [emitChange, insertHtmlAtCursor, onNotify, refreshSelectionUi, restoreSavedRange]);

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
        setLightboxImgEl(target);
        setLightboxTarget({ src: target.src, alt: target.alt || undefined });
      }
    };

    const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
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
        {/* Hidden Image Input */}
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

        {/* Compact Word Formatting Bar */}
        <div
          ref={topColorBarRef}
          className="no-print px-3 py-1.5 border-b border-hairline bg-surface flex flex-wrap items-center gap-1 text-xs shrink-0 relative z-20"
        >
          <div className="flex items-center gap-1.5 mr-1 pr-2 border-r border-hairline">
            <FileTypeIcon kind="docx" className="w-4 h-4 shrink-0" />
            <span className="font-medium text-ink truncate max-w-[130px]">{title || 'Word 文档'}</span>
          </div>

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => exec('undo')}
            title="撤销 (Ctrl+Z)"
            className="p-1.5 rounded hover:bg-subtle text-ink-secondary hover:text-ink cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => exec('redo')}
            title="重做 (Ctrl+Y)"
            className="p-1.5 rounded hover:bg-subtle text-ink-secondary hover:text-ink cursor-pointer"
          >
            <Redo2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <div className="w-px h-4 bg-hairline mx-0.5" aria-hidden="true" />

          <select
            aria-label="段落样式"
            defaultValue="p"
            onChange={(e) => {
              const v = e.target.value;
              if (v === 'blockquote') exec('formatBlock', 'blockquote');
              else if (v === 'pre') exec('formatBlock', 'pre');
              else exec('formatBlock', v);
            }}
            className="h-7 px-1.5 rounded border border-hairline bg-canvas text-ink text-xs cursor-pointer focus:outline-none"
          >
            <option value="p">正文</option>
            <option value="h1">标题 1</option>
            <option value="h2">标题 2</option>
            <option value="h3">标题 3</option>
            <option value="h4">标题 4</option>
            <option value="blockquote">引用块</option>
            <option value="pre">代码块</option>
          </select>

          <select
            aria-label="字体"
            defaultValue=""
            onChange={(e) => applyInlineSpanStyle('fontFamily', e.target.value)}
            className="h-7 px-1.5 rounded border border-hairline bg-canvas text-ink text-xs cursor-pointer focus:outline-none"
          >
            {FONT_FAMILIES.map((f) => (
              <option key={f.label} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>

          <select
            aria-label="字号"
            defaultValue="12pt"
            onChange={(e) => applyInlineSpanStyle('fontSize', e.target.value)}
            className="h-7 px-1.5 rounded border border-hairline bg-canvas text-ink text-xs cursor-pointer focus:outline-none"
          >
            {FONT_SIZES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>

          <div className="w-px h-4 bg-hairline mx-0.5" aria-hidden="true" />

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => exec('bold')}
            title="加粗 (Ctrl+B)"
            className="p-1.5 rounded hover:bg-subtle text-ink-secondary hover:text-ink cursor-pointer"
          >
            <Bold className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => exec('italic')}
            title="斜体 (Ctrl+I)"
            className="p-1.5 rounded hover:bg-subtle text-ink-secondary hover:text-ink cursor-pointer"
          >
            <Italic className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => exec('underline')}
            title="下划线 (Ctrl+U)"
            className="p-1.5 rounded hover:bg-subtle text-ink-secondary hover:text-ink cursor-pointer"
          >
            <Underline className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => exec('strikeThrough')}
            title="删除线"
            className="p-1.5 rounded hover:bg-subtle text-ink-secondary hover:text-ink cursor-pointer"
          >
            <Strikethrough className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          {/* Text Color Swatch Popover */}
          <div className="relative">
            <button
              type="button"
              aria-label="文字颜色"
              aria-expanded={topColorMenu === 'text'}
              title="文字颜色"
              onMouseDown={(e) => {
                e.preventDefault();
                saveCurrentRange();
              }}
              onClick={() => setTopColorMenu((prev) => (prev === 'text' ? null : 'text'))}
              className={`h-7 px-1.5 rounded inline-flex items-center gap-0.5 cursor-pointer transition-colors ${
                topColorMenu === 'text'
                  ? 'bg-subtle text-ink'
                  : 'hover:bg-subtle text-ink-secondary hover:text-ink'
              }`}
            >
              <span className="flex flex-col items-center leading-none">
                <span className="font-bold text-[12px]">A</span>
                <span
                  className="w-3.5 h-[2.5px] rounded-full mt-0.5"
                  style={{ backgroundColor: textColor || 'currentColor' }}
                />
              </span>
              <ChevronDown className="w-2.5 h-2.5 text-ink-muted" aria-hidden="true" />
            </button>
            {topColorMenu === 'text' && (
              <div className="absolute right-0 top-full mt-1.5 z-50">
                <WordColorPopover
                  mode="text"
                  activeTextColor={textColor}
                  onSelectTextColor={(c) => {
                    applyColorToSelection('color', c);
                    setTopColorMenu(null);
                  }}
                  onSelectBgColor={() => {}}
                />
              </div>
            )}
          </div>

          {/* Highlight / Background Color Swatch Popover */}
          <div className="relative">
            <button
              type="button"
              aria-label="文字背景颜色"
              aria-expanded={topColorMenu === 'bg'}
              title="文字背景颜色"
              onMouseDown={(e) => {
                e.preventDefault();
                saveCurrentRange();
              }}
              onClick={() => setTopColorMenu((prev) => (prev === 'bg' ? null : 'bg'))}
              className={`h-7 px-1.5 rounded inline-flex items-center gap-0.5 cursor-pointer transition-colors ${
                topColorMenu === 'bg'
                  ? 'bg-subtle text-ink'
                  : 'hover:bg-subtle text-ink-secondary hover:text-ink'
              }`}
            >
              <span className="flex flex-col items-center leading-none">
                <Highlighter className="w-3 h-3" aria-hidden="true" />
                <span
                  className="w-3.5 h-[2.5px] rounded-full mt-0.5 border border-black/10"
                  style={{ backgroundColor: highlightColor || 'transparent' }}
                />
              </span>
              <ChevronDown className="w-2.5 h-2.5 text-ink-muted" aria-hidden="true" />
            </button>
            {topColorMenu === 'bg' && (
              <div className="absolute right-0 top-full mt-1.5 z-50">
                <WordColorPopover
                  mode="bg"
                  activeBgColor={highlightColor}
                  onSelectTextColor={() => {}}
                  onSelectBgColor={(c) => {
                    applyColorToSelection('backgroundColor', c);
                    setTopColorMenu(null);
                  }}
                />
              </div>
            )}
          </div>

          <div className="w-px h-4 bg-hairline mx-0.5" aria-hidden="true" />

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => exec('justifyLeft')}
            title="左对齐"
            className="p-1.5 rounded hover:bg-subtle text-ink-secondary hover:text-ink cursor-pointer"
          >
            <AlignLeft className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => exec('justifyCenter')}
            title="居中对齐"
            className="p-1.5 rounded hover:bg-subtle text-ink-secondary hover:text-ink cursor-pointer"
          >
            <AlignCenter className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => exec('justifyRight')}
            title="右对齐"
            className="p-1.5 rounded hover:bg-subtle text-ink-secondary hover:text-ink cursor-pointer"
          >
            <AlignRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => exec('justifyFull')}
            title="两端对齐"
            className="p-1.5 rounded hover:bg-subtle text-ink-secondary hover:text-ink cursor-pointer"
          >
            <AlignJustify className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={toggleFirstLineIndent}
            title="首行缩进（中文两字符）"
            className="p-1.5 rounded hover:bg-subtle text-ink-secondary hover:text-ink cursor-pointer"
          >
            <Indent className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <select
            aria-label="行距"
            defaultValue="1.5"
            onChange={(e) => applyLineHeight(e.target.value)}
            title="段落行距"
            className="h-7 px-1 rounded border border-hairline bg-canvas text-ink text-xs cursor-pointer focus:outline-none"
          >
            {LINE_HEIGHTS.map((l) => (
              <option key={l.value} value={l.value}>
                行距 {l.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => exec('insertUnorderedList')}
            title="无序列表"
            className="p-1.5 rounded hover:bg-subtle text-ink-secondary hover:text-ink cursor-pointer"
          >
            <List className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => exec('insertOrderedList')}
            title="有序列表"
            className="p-1.5 rounded hover:bg-subtle text-ink-secondary hover:text-ink cursor-pointer"
          >
            <ListOrdered className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <div className="w-px h-4 bg-hairline mx-0.5" aria-hidden="true" />

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleInsertTable}
            title="插入表格"
            className="p-1.5 rounded hover:bg-subtle text-ink-secondary hover:text-ink cursor-pointer"
          >
            <Table2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => imageInputRef.current?.click()}
            title="插入图片"
            className="p-1.5 rounded hover:bg-subtle text-ink-secondary hover:text-ink cursor-pointer"
          >
            <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleInsertLink}
            title="插入超链接"
            className="p-1.5 rounded hover:bg-subtle text-ink-secondary hover:text-ink cursor-pointer"
          >
            <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => insertHtmlAtCursor('<hr data-page-break="true" /><p><br /></p>')}
            title="插入分页符"
            className="p-1.5 rounded hover:bg-subtle text-ink-secondary hover:text-ink cursor-pointer"
          >
            <SeparatorHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          {insideTable && (
            <div className="flex items-center gap-0.5 ml-1 pl-1.5 border-l border-hairline">
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => mutateCurrentTable('add-row')}
                className="px-1.5 py-0.5 rounded bg-subtle hover:bg-hover text-[11px] cursor-pointer"
              >
                +行
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => mutateCurrentTable('add-col')}
                className="px-1.5 py-0.5 rounded bg-subtle hover:bg-hover text-[11px] cursor-pointer"
              >
                +列
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => mutateCurrentTable('del-row')}
                className="px-1.5 py-0.5 rounded bg-subtle hover:bg-hover text-[11px] cursor-pointer"
              >
                -行
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => mutateCurrentTable('del-col')}
                className="px-1.5 py-0.5 rounded bg-subtle hover:bg-hover text-[11px] cursor-pointer"
              >
                -列
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => mutateCurrentTable('del-table')}
                className="px-1.5 py-0.5 rounded text-rose-600 hover:bg-rose-500/10 text-[11px] cursor-pointer"
              >
                删表
              </button>
            </div>
          )}

          <div className="ml-auto flex items-center gap-1.5 pl-2">
            <button
              type="button"
              onClick={onConvertToMarkdown}
              title="将当前 Word 文档转为 Markdown 副本"
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-hairline bg-canvas text-ink-secondary hover:text-ink hover:bg-subtle cursor-pointer"
            >
              <FileText className="w-3 h-3" aria-hidden="true" />
              <span>转 Markdown</span>
            </button>
            <button
              type="button"
              onClick={onPrintPdf}
              title="打印 / 导出 PDF (Ctrl+P)"
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-hairline bg-canvas text-ink-secondary hover:text-ink hover:bg-subtle cursor-pointer"
            >
              <Printer className="w-3 h-3" aria-hidden="true" />
              <span>打印 PDF</span>
            </button>
            <button
              type="button"
              onClick={onExportDocx}
              title="保存或导出为兼容 WPS / Office 的 .docx 文件"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-blue-600 text-white hover:bg-blue-700 font-medium cursor-pointer"
            >
              <FileDown className="w-3 h-3" aria-hidden="true" />
              <span>保存 .docx</span>
            </button>
          </div>
        </div>

        {/* A4 Paper Writing Surface */}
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
              emitChange();
              detectSlashInEditor();
            }}
            onClick={handleSheetClick}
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
            className="word-a4-sheet mx-auto w-full max-w-[794px] min-h-[1040px] bg-surface border border-hairline shadow-sm rounded-sm px-10 py-10 sm:px-16 sm:py-14 text-ink focus:outline-none print:border-0 print:shadow-none print:p-0"
          />
        </div>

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

        {/* Floating Selection Bubble Toolbar */}
        {bubble && (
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

            {/* Alignment Dropdown */}
            <div className="relative">
              <button
                type="button"
                title="对齐方式"
                aria-label="对齐方式"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setBubbleSubmenu((prev) => (prev === 'align' ? null : 'align'))}
                className="h-7 px-1.5 rounded-lg inline-flex items-center gap-0.5 text-ink-secondary hover:text-ink hover:bg-subtle cursor-pointer"
              >
                <AlignLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <ChevronDown className="w-2.5 h-2.5 text-ink-muted" aria-hidden="true" />
              </button>
              {bubbleSubmenu === 'align' && (
                <div className="absolute left-0 top-full mt-1.5 w-28 rounded-xl border border-hairline bg-surface p-1 shadow-xl z-50">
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

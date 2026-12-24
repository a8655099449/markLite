import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Bold,
  Check,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  Italic,
  Plus,
  RotateCcw,
  Trash2,
} from './ThemedIcons';
import { useI18n } from '../i18n';
import type { TableAlign } from '../types/editor';
import {
  computeSmartColumnProfiles,
  deleteTableColAt,
  deleteTableRowAt,
  insertTableColAt,
  insertTableRowAt,
  parseGfmTableRaw,
  serializeGfmTable,
  setTableColAlignment,
  tableModelToTsv,
  updateTableCell,
  type EditableTableModel,
} from '../utils/markdownTableModel';
import { convertClipboardHtmlToMarkdown } from '../utils/richPasteToMarkdown';
import {
  applyLiveInlineMarkdownRule,
  handleInlineCodeArrowRightEscape,
  placeCaretAtEnd,
  toggleDomInlineTag,
} from '../utils/wysiwygDomActions';
import {
  cellMarkdownToWysiwygHtml,
  wysiwygCellHtmlToMarkdown,
} from '../utils/wysiwygMarkdownCodec';

export interface ActiveTableCellCoord {
  /** `-1` = header row (`<th>`), `0..N-1` = data row (`<td>`) */
  row: number;
  col: number;
}

interface InteractiveMarkdownTableProps {
  raw: string;
  editable: boolean;
  imageAssets?: Record<string, string>;
  docFilePath?: string;
  renderCellTokens: (cellMarkdown: string) => React.ReactNode;
  onCommitTableRaw: (nextTableRaw: string) => void;
  onEditorBlur?: () => void;
}

function alignClass(align?: TableAlign): string {
  if (align === 'center') return 'text-center';
  if (align === 'right') return 'text-right';
  return 'text-left';
}

function cellKey(row: number, col: number): string {
  return `${row}:${col}`;
}

interface WysiwygTableCellProps {
  row: number;
  col: number;
  value: string;
  align: TableAlign;
  isHeader: boolean;
  ariaLabel: string;
  placeholder?: string;
  imageAssets?: Record<string, string>;
  docFilePath?: string;
  registerCellEl: (key: string, el: HTMLDivElement | null) => void;
  onFocusCell: (row: number, col: number) => void;
  onChangeCell: (row: number, col: number, nextMarkdown: string) => void;
  onKeyDownCell: (
    e: React.KeyboardEvent<HTMLDivElement>,
    row: number,
    col: number,
    el: HTMLDivElement
  ) => void;
}

const WysiwygTableCell: React.FC<WysiwygTableCellProps> = React.memo(
  ({
    row,
    col,
    value,
    align,
    isHeader,
    ariaLabel,
    placeholder,
    imageAssets,
    docFilePath,
    registerCellEl,
    onFocusCell,
    onChangeCell,
    onKeyDownCell,
  }) => {
    const elRef = useRef<HTMLDivElement | null>(null);
    const lastEmittedRef = useRef<string>(value);
    const isComposingRef = useRef<boolean>(false);
    const mountedRef = useRef<boolean>(false);

    const setRef = useCallback(
      (node: HTMLDivElement | null) => {
        elRef.current = node;
        registerCellEl(cellKey(row, col), node);
      },
      [col, registerCellEl, row]
    );

    useLayoutEffect(() => {
      const el = elRef.current;
      if (!el) return;
      if (!mountedRef.current || value !== lastEmittedRef.current) {
        mountedRef.current = true;
        lastEmittedRef.current = value;
        const nextHtml = cellMarkdownToWysiwygHtml(value, {
          imageAssets,
          docFilePath,
        });
        if (el.innerHTML !== nextHtml) {
          el.innerHTML = nextHtml;
        }
      }
    }, [docFilePath, imageAssets, value]);

    const emitFromDom = useCallback(() => {
      const el = elRef.current;
      if (!el) return;
      const nextMd = wysiwygCellHtmlToMarkdown(el.innerHTML);
      if (nextMd !== lastEmittedRef.current) {
        lastEmittedRef.current = nextMd;
        onChangeCell(row, col, nextMd);
      }
    }, [col, onChangeCell, row]);

    const handleInput = useCallback(() => {
      const el = elRef.current;
      if (!el || isComposingRef.current) return;
      applyLiveInlineMarkdownRule(el);
      emitFromDom();
    }, [emitFromDom]);

    const handlePaste = useCallback(
      (e: React.ClipboardEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.stopPropagation();
        const html = e.clipboardData?.getData('text/html') || '';
        const plain = e.clipboardData?.getData('text/plain') || '';
        const converted = html
          ? convertClipboardHtmlToMarkdown(html, plain)
          : null;
        const textToInsert = (converted || plain)
          .replace(/\r\n/g, '\n')
          .trim();
        if (!textToInsert) return;

        const inlineHtml = cellMarkdownToWysiwygHtml(textToInsert, {
          imageAssets,
          docFilePath,
        });
        document.execCommand('insertHTML', false, inlineHtml);
        emitFromDom();
      },
      [docFilePath, emitFromDom, imageAssets]
    );

    return (
      <div
        ref={setRef}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={ariaLabel}
        data-placeholder={placeholder || ''}
        onFocus={() => onFocusCell(row, col)}
        onInput={handleInput}
        onCompositionStart={() => {
          isComposingRef.current = true;
        }}
        onCompositionEnd={() => {
          isComposingRef.current = false;
          handleInput();
        }}
        onPaste={handlePaste}
        onKeyDown={(e) => {
          if (elRef.current) {
            onKeyDownCell(e, row, col, elRef.current);
          }
        }}
        className={`wysiwyg-table-cell w-full ${
          isHeader ? 'font-semibold text-ink' : 'text-ink'
        } ${alignClass(align)}`}
      />
    );
  }
);

WysiwygTableCell.displayName = 'WysiwygTableCell';

export const InteractiveMarkdownTable: React.FC<InteractiveMarkdownTableProps> = ({
  raw,
  editable,
  imageAssets,
  docFilePath,
  renderCellTokens,
  onCommitTableRaw,
  onEditorBlur,
}) => {
  const { tr } = useI18n();
  const [model, setModel] = useState<EditableTableModel>(() =>
    parseGfmTableRaw(raw)
  );
  const [activeCell, setActiveCell] = useState<ActiveTableCellCoord | null>(null);
  const [colWidths, setColWidths] = useState<Record<number, number>>({});
  const [resizingCol, setResizingCol] = useState<number | null>(null);
  const [copiedMode, setCopiedMode] = useState<'md' | 'tsv' | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const cellElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const thRefs = useRef<Array<HTMLTableCellElement | null>>([]);
  const lastEmittedRawRef = useRef<string>(raw);
  const modelRef = useRef<EditableTableModel>(model);
  modelRef.current = model;

  const registerCellEl = useCallback(
    (key: string, el: HTMLDivElement | null) => {
      if (el) {
        cellElsRef.current.set(key, el);
      } else {
        cellElsRef.current.delete(key);
      }
    },
    []
  );

  // Sync external Markdown changes (Undo/Redo or Source pane edits) without clobbering active typing
  useEffect(() => {
    if (raw === lastEmittedRawRef.current) return;
    lastEmittedRawRef.current = raw;
    const nextModel = parseGfmTableRaw(raw);
    setModel(nextModel);
    setActiveCell((prev) => {
      if (!prev) return null;
      const maxCol = Math.max(0, nextModel.headers.length - 1);
      const maxRow = nextModel.rows.length - 1;
      if (prev.row > maxRow || prev.col > maxCol) {
        return null;
      }
      return prev;
    });
  }, [raw]);

  const commitModel = useCallback(
    (nextModel: EditableTableModel) => {
      modelRef.current = nextModel;
      setModel(nextModel);
      const serialized = serializeGfmTable(nextModel);
      lastEmittedRawRef.current = serialized;
      onCommitTableRaw(serialized);
    },
    [onCommitTableRaw]
  );

  // Clear active cell state cleanly when clicking outside the table widget
  useEffect(() => {
    if (!activeCell) return;
    const handleOutsidePointerDown = (e: PointerEvent) => {
      const root = rootRef.current;
      if (!root) return;
      if (!root.contains(e.target as Node)) {
        setActiveCell(null);
        onEditorBlur?.();
      }
    };
    window.addEventListener('pointerdown', handleOutsidePointerDown);
    return () =>
      window.removeEventListener('pointerdown', handleOutsidePointerDown);
  }, [activeCell, onEditorBlur]);

  const columnProfiles = useMemo(
    () => computeSmartColumnProfiles(model),
    [model]
  );

  const hasCustomWidths = Object.keys(colWidths).length > 0;

  const focusCellDom = useCallback(
    (row: number, col: number, selectMode: 'end' | 'all' = 'end') => {
      if (!editable) return;
      setActiveCell({ row, col });

      const applyDomFocus = (el: HTMLDivElement) => {
        el.focus({ preventScroll: true });
        if (selectMode === 'all' && (el.textContent || '').length > 0) {
          const sel = window.getSelection();
          if (sel) {
            const range = document.createRange();
            range.selectNodeContents(el);
            sel.removeAllRanges();
            sel.addRange(range);
          }
        } else {
          placeCaretAtEnd(el);
        }
      };

      const immediateEl = cellElsRef.current.get(cellKey(row, col));
      if (immediateEl) {
        applyDomFocus(immediateEl);
        return;
      }

      // Newly inserted row/column mounts on next commit frame
      requestAnimationFrame(() => {
        const deferredEl = cellElsRef.current.get(cellKey(row, col));
        if (deferredEl) {
          applyDomFocus(deferredEl);
        }
      });
    },
    [editable]
  );

  const handleCellContainerClick = (
    e: React.MouseEvent<HTMLTableCellElement>,
    row: number,
    col: number
  ) => {
    if (!editable) return;
    e.stopPropagation();

    const target = e.target as HTMLElement;
    if (
      target.closest('a[href]') ||
      target.closest('button') ||
      target.closest('[data-col-resizer="1"]')
    ) {
      return;
    }

    // If user clicked directly inside the contentEditable div, browser already placed the exact caret!
    if (target.closest('.wysiwyg-table-cell')) {
      setActiveCell({ row, col });
      return;
    }

    // User clicked cell padding around the contentEditable div -> focus at end
    focusCellDom(row, col, 'end');
  };

  const handleCellChange = useCallback(
    (row: number, col: number, nextVal: string) => {
      const nextModel = updateTableCell(modelRef.current, row, col, nextVal);
      commitModel(nextModel);
    },
    [commitModel]
  );

  const applyActiveCellDomFormat = useCallback(
    (action: 'bold' | 'italic' | 'code' | 'link') => {
      if (!activeCell) return;
      const el = cellElsRef.current.get(
        cellKey(activeCell.row, activeCell.col)
      );
      if (!el) return;
      el.focus({ preventScroll: true });

      if (action === 'bold') {
        document.execCommand('bold');
      } else if (action === 'italic') {
        document.execCommand('italic');
      } else if (action === 'code') {
        toggleDomInlineTag(el, 'CODE');
      } else if (action === 'link') {
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
          const label = sel.toString();
          document.execCommand(
            'insertHTML',
            false,
            `<a href="https://example.com" data-md-href="https://example.com">${label}</a>`
          );
        }
      }

      const nextMd = wysiwygCellHtmlToMarkdown(el.innerHTML);
      handleCellChange(activeCell.row, activeCell.col, nextMd);
    },
    [activeCell, handleCellChange]
  );

  const handleInsertRow = (position: 'above' | 'below') => {
    const curModel = modelRef.current;
    const targetRow =
      activeCell === null
        ? Math.max(0, curModel.rows.length - 1)
        : activeCell.row === -1
          ? 0
          : activeCell.row;
    const effectivePosition = activeCell?.row === -1 ? 'above' : position;
    const { model: nextModel, insertedRowIndex } = insertTableRowAt(
      curModel,
      targetRow,
      effectivePosition
    );
    commitModel(nextModel);
    focusCellDom(insertedRowIndex, activeCell ? activeCell.col : 0, 'end');
  };

  const handleDeleteActiveRow = () => {
    if (!activeCell || activeCell.row < 0) return;
    const { model: nextModel, nextFocusRowIndex } = deleteTableRowAt(
      modelRef.current,
      activeCell.row
    );
    commitModel(nextModel);
    focusCellDom(nextFocusRowIndex, activeCell.col, 'end');
  };

  const handleInsertCol = (position: 'left' | 'right') => {
    const curModel = modelRef.current;
    const targetCol = activeCell
      ? activeCell.col
      : Math.max(0, curModel.headers.length - 1);
    const defaultHeader = tr(
      `列 ${curModel.headers.length + 1}`,
      `Column ${curModel.headers.length + 1}`
    );
    const { model: nextModel, insertedColIndex } = insertTableColAt(
      curModel,
      targetCol,
      position,
      defaultHeader
    );
    setColWidths((prev) => {
      if (Object.keys(prev).length === 0) return prev;
      const shifted: Record<number, number> = {};
      for (const [k, v] of Object.entries(prev)) {
        const idx = Number(k);
        shifted[idx >= insertedColIndex ? idx + 1 : idx] = v;
      }
      return shifted;
    });
    commitModel(nextModel);
    focusCellDom(activeCell ? activeCell.row : -1, insertedColIndex, 'all');
  };

  const handleDeleteActiveCol = () => {
    if (!activeCell) return;
    const removedCol = activeCell.col;
    const { model: nextModel, nextFocusColIndex } = deleteTableColAt(
      modelRef.current,
      removedCol
    );
    setColWidths((prev) => {
      if (Object.keys(prev).length === 0) return prev;
      const next: Record<number, number> = {};
      for (const [k, v] of Object.entries(prev)) {
        const idx = Number(k);
        if (idx < removedCol) next[idx] = v;
        else if (idx > removedCol) next[idx - 1] = v;
      }
      return next;
    });
    commitModel(nextModel);
    focusCellDom(activeCell.row, nextFocusColIndex, 'end');
  };

  const handleSetColAlign = (align: TableAlign) => {
    if (!activeCell) return;
    const nextModel = setTableColAlignment(
      modelRef.current,
      activeCell.col,
      align
    );
    commitModel(nextModel);
  };

  const handleCopyTable = async (format: 'md' | 'tsv') => {
    try {
      const payload =
        format === 'md'
          ? serializeGfmTable(modelRef.current)
          : tableModelToTsv(modelRef.current);
      await navigator.clipboard.writeText(payload);
      setCopiedMode(format);
      window.setTimeout(() => setCopiedMode(null), 1500);
    } catch {
      // Ignore clipboard failures
    }
  };

  const startResizeColumn = (
    e: React.PointerEvent<HTMLDivElement>,
    colIndex: number
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const thEl = thRefs.current[colIndex];
    const startWidth =
      colWidths[colIndex] ??
      (thEl ? Math.round(thEl.getBoundingClientRect().width) : 140);
    const startX = e.clientX;
    setResizingCol(colIndex);

    const onMove = (ev: PointerEvent) => {
      const delta = ev.clientX - startX;
      const nextW = Math.max(64, Math.min(760, Math.round(startWidth + delta)));
      setColWidths((prev) => ({ ...prev, [colIndex]: nextW }));
    };

    const onUp = () => {
      setResizingCol(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleCellKeyDown = useCallback(
    (
      e: React.KeyboardEvent<HTMLDivElement>,
      row: number,
      col: number,
      cellEl: HTMLDivElement
    ) => {
      if (e.nativeEvent.isComposing) return;

      if (handleInlineCodeArrowRightEscape(e, cellEl)) {
        return;
      }

      const isMod = e.metaKey || e.ctrlKey;
      const curModel = modelRef.current;
      const colCount = Math.max(1, curModel.headers.length);
      const rowCount = curModel.rows.length;

      // Rich inline shortcuts inside contentEditable cell
      if (isMod && !e.altKey && !e.shiftKey) {
        const key = e.key.toLowerCase();
        if (key === 'b' || key === 'i' || key === 'e' || key === 'k') {
          e.preventDefault();
          if (key === 'b') {
            document.execCommand('bold');
          } else if (key === 'i') {
            document.execCommand('italic');
          } else if (key === 'e') {
            toggleDomInlineTag(cellEl, 'CODE');
          } else if (key === 'k') {
            const sel = window.getSelection();
            if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
              const label = sel.toString();
              document.execCommand(
                'insertHTML',
                false,
                `<a href="https://example.com" data-md-href="https://example.com">${label}</a>`
              );
            }
          }
          const nextMd = wysiwygCellHtmlToMarkdown(cellEl.innerHTML);
          handleCellChange(row, col, nextMd);
          return;
        }
      }

      // Tab / Shift+Tab navigation across cells (appends new row at end of table)
      if (e.key === 'Tab') {
        e.preventDefault();
        if (!e.shiftKey) {
          if (col + 1 < colCount) {
            focusCellDom(row, col + 1, 'end');
            return;
          }
          if (row + 1 < rowCount) {
            focusCellDom(row + 1, 0, 'end');
            return;
          }
          const { model: nextModel, insertedRowIndex } = insertTableRowAt(
            curModel,
            Math.max(0, rowCount - 1),
            'below'
          );
          commitModel(nextModel);
          focusCellDom(insertedRowIndex, 0, 'end');
          return;
        } else {
          if (col - 1 >= 0) {
            focusCellDom(row, col - 1, 'end');
            return;
          }
          if (row - 1 >= -1) {
            focusCellDom(row - 1, colCount - 1, 'end');
            return;
          }
        }
        return;
      }

      // Shift+Enter or Alt+Enter -> insert soft line break (<br>) inside cell
      if (e.key === 'Enter' && (e.shiftKey || e.altKey)) {
        e.preventDefault();
        document.execCommand('insertLineBreak');
        const nextMd = wysiwygCellHtmlToMarkdown(cellEl.innerHTML);
        handleCellChange(row, col, nextMd);
        return;
      }

      // Plain Enter -> move to next row in same column (or blur on last row)
      if (e.key === 'Enter') {
        e.preventDefault();
        if (!isMod && row + 1 < rowCount) {
          focusCellDom(row + 1, col, 'end');
        } else {
          cellEl.blur();
          setActiveCell(null);
          onEditorBlur?.();
        }
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        cellEl.blur();
        setActiveCell(null);
        onEditorBlur?.();
      }
    },
    [commitModel, focusCellDom, handleCellChange, onEditorBlur]
  );

  const getColumnCellStyle = (colIndex: number): React.CSSProperties => {
    const customW = colWidths[colIndex];
    if (typeof customW === 'number') {
      return {
        width: `${customW}px`,
        minWidth: `${customW}px`,
        maxWidth: `${customW}px`,
      };
    }
    const profile = columnProfiles[colIndex];
    if (!profile) return {};
    return {
      minWidth: `${profile.minWidthPx}px`,
    };
  };

  const getColumnWrapClass = (colIndex: number): string => {
    if (typeof colWidths[colIndex] === 'number') {
      return 'whitespace-normal';
    }
    const profile = columnProfiles[colIndex];
    return profile?.nowrap ? 'whitespace-nowrap' : 'whitespace-normal';
  };

  const activeColAlign: TableAlign = activeCell
    ? model.alignments[activeCell.col] || 'left'
    : 'left';

  return (
    <div
      ref={rootRef}
      contentEditable={false}
      data-testid="interactive-markdown-table"
      onClick={(e) => e.stopPropagation()}
      className="group/tbl relative mt-9 mb-6"
    >
      {/* Floating Out-of-Flow Table Toolbar (Sits inside mt-9 margin: zero overlap & zero vertical jump!) */}
      {editable && activeCell !== null && (
        <div
          role="toolbar"
          aria-label={tr('表格操作工具栏', 'Table actions toolbar')}
          onMouseDown={(e) => {
            e.preventDefault();
          }}
          className="no-print absolute -top-8 right-0 z-20 max-w-full px-2 py-0.5 rounded-lg border border-hairline bg-surface/95 backdrop-blur-xs shadow-sm flex items-center gap-0.5 overflow-x-auto text-xs text-ink-secondary"
        >
          <span className="text-[11px] text-ink-muted tabular-nums px-1 select-none whitespace-nowrap">
            {activeCell.row === -1
              ? tr(`表头·C${activeCell.col + 1}`, `Hdr·C${activeCell.col + 1}`)
              : `R${activeCell.row + 1}·C${activeCell.col + 1}`}
          </span>

          <span className="w-px h-3.5 bg-hairline mx-0.5 shrink-0" aria-hidden="true" />

          <button
            type="button"
            onClick={() => applyActiveCellDomFormat('bold')}
            aria-label={tr('加粗', 'Bold')}
            title={tr('加粗 (Ctrl+B)', 'Bold (Ctrl+B)')}
            className="w-6 h-6 rounded flex items-center justify-center hover:bg-subtle hover:text-ink cursor-pointer shrink-0"
          >
            <Bold className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => applyActiveCellDomFormat('italic')}
            aria-label={tr('斜体', 'Italic')}
            title={tr('斜体 (Ctrl+I)', 'Italic (Ctrl+I)')}
            className="w-6 h-6 rounded flex items-center justify-center hover:bg-subtle hover:text-ink cursor-pointer shrink-0"
          >
            <Italic className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => applyActiveCellDomFormat('code')}
            aria-label={tr('行内代码', 'Inline code')}
            title={tr('行内代码 (Ctrl+E)', 'Inline code (Ctrl+E)')}
            className="w-6 h-6 rounded flex items-center justify-center hover:bg-subtle hover:text-ink cursor-pointer shrink-0"
          >
            <Code2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <span className="w-px h-3.5 bg-hairline mx-0.5 shrink-0" aria-hidden="true" />

          <button
            type="button"
            onClick={() => handleSetColAlign('left')}
            aria-label={tr('当前列左对齐', 'Align column left')}
            title={tr('当前列左对齐', 'Align column left')}
            className={`w-6 h-6 rounded flex items-center justify-center cursor-pointer shrink-0 ${
              activeColAlign === 'left'
                ? 'bg-accent-soft text-accent'
                : 'hover:bg-subtle hover:text-ink'
            }`}
          >
            <AlignLeft className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => handleSetColAlign('center')}
            aria-label={tr('当前列居中', 'Align column center')}
            title={tr('当前列居中', 'Align column center')}
            className={`w-6 h-6 rounded flex items-center justify-center cursor-pointer shrink-0 ${
              activeColAlign === 'center'
                ? 'bg-accent-soft text-accent'
                : 'hover:bg-subtle hover:text-ink'
            }`}
          >
            <AlignCenter className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => handleSetColAlign('right')}
            aria-label={tr('当前列右对齐', 'Align column right')}
            title={tr('当前列右对齐', 'Align column right')}
            className={`w-6 h-6 rounded flex items-center justify-center cursor-pointer shrink-0 ${
              activeColAlign === 'right'
                ? 'bg-accent-soft text-accent'
                : 'hover:bg-subtle hover:text-ink'
            }`}
          >
            <AlignRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <span className="w-px h-3.5 bg-hairline mx-0.5 shrink-0" aria-hidden="true" />

          <button
            type="button"
            onClick={() => handleInsertRow('above')}
            disabled={activeCell.row === -1}
            aria-label={tr('在上方插入一行', 'Insert row above')}
            title={tr('在上方插入一行', 'Insert row above')}
            className="h-6 px-1.5 rounded inline-flex items-center gap-0.5 text-[11px] hover:bg-subtle hover:text-ink disabled:opacity-35 disabled:pointer-events-none cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowUp className="w-3 h-3" aria-hidden="true" />
            <span>{tr('上插行', 'Row Up')}</span>
          </button>
          <button
            type="button"
            onClick={() => handleInsertRow('below')}
            aria-label={tr('在下方插入一行', 'Insert row below')}
            title={tr('在下方插入一行', 'Insert row below')}
            className="h-6 px-1.5 rounded inline-flex items-center gap-0.5 text-[11px] hover:bg-subtle hover:text-ink cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowDown className="w-3 h-3" aria-hidden="true" />
            <span>{tr('下插行', 'Row Down')}</span>
          </button>
          <button
            type="button"
            onClick={handleDeleteActiveRow}
            disabled={activeCell.row === -1}
            aria-label={tr('删除当前行', 'Delete current row')}
            title={tr('删除当前行', 'Delete current row')}
            className="h-6 px-1.5 rounded inline-flex items-center gap-0.5 text-[11px] hover:bg-subtle hover:text-rose-600 disabled:opacity-35 disabled:pointer-events-none cursor-pointer whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-3 h-3" aria-hidden="true" />
            <span>{tr('删行', 'Del Row')}</span>
          </button>

          <span className="w-px h-3.5 bg-hairline mx-0.5 shrink-0" aria-hidden="true" />

          <button
            type="button"
            onClick={() => handleInsertCol('left')}
            aria-label={tr('在左侧插入一列', 'Insert column left')}
            title={tr('在左侧插入一列', 'Insert column left')}
            className="h-6 px-1.5 rounded inline-flex items-center gap-0.5 text-[11px] hover:bg-subtle hover:text-ink cursor-pointer whitespace-nowrap shrink-0"
          >
            <ChevronLeft className="w-3 h-3" aria-hidden="true" />
            <span>{tr('左列', 'Col L')}</span>
          </button>
          <button
            type="button"
            onClick={() => handleInsertCol('right')}
            aria-label={tr('在右侧插入一列', 'Insert column right')}
            title={tr('在右侧插入一列', 'Insert column right')}
            className="h-6 px-1.5 rounded inline-flex items-center gap-0.5 text-[11px] hover:bg-subtle hover:text-ink cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>{tr('右列', 'Col R')}</span>
            <ChevronRight className="w-3 h-3" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={handleDeleteActiveCol}
            aria-label={tr('删除当前列', 'Delete current column')}
            title={tr('删除当前列', 'Delete current column')}
            className="h-6 px-1.5 rounded inline-flex items-center gap-0.5 text-[11px] hover:bg-subtle hover:text-rose-600 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-3 h-3" aria-hidden="true" />
            <span>{tr('删列', 'Del Col')}</span>
          </button>

          {hasCustomWidths && (
            <button
              type="button"
              onClick={() => setColWidths({})}
              aria-label={tr('重置列宽', 'Auto Width')}
              title={tr('恢复智能自适应列宽', 'Reset auto column widths')}
              className="w-6 h-6 rounded inline-flex items-center justify-center hover:bg-subtle hover:text-ink cursor-pointer shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleCopyTable('md')}
            aria-label={tr('复制 Markdown 表格', 'Copy Markdown table')}
            title={tr('复制 Markdown 表格', 'Copy Markdown table')}
            className="w-6 h-6 rounded inline-flex items-center justify-center hover:bg-subtle hover:text-ink cursor-pointer shrink-0"
          >
            {copiedMode === 'md' ? (
              <Check className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
            ) : (
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      )}

      {/* Subtle Hover Quick-Add Strip when table is hovered without active cell (also out-of-flow!) */}
      {editable && activeCell === null && (
        <div className="no-print opacity-0 group-hover/tbl:opacity-100 pointer-events-none group-hover/tbl:pointer-events-auto absolute -top-8 right-0 z-10 flex items-center gap-1 transition-opacity">
          {hasCustomWidths && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setColWidths({});
              }}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-hairline bg-surface/95 text-[11px] text-ink-secondary hover:text-ink hover:bg-subtle shadow-2xs cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>{tr('重置列宽', 'Auto Width')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleInsertRow('below');
            }}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-hairline bg-surface/95 text-[11px] text-ink-secondary hover:text-ink hover:bg-subtle shadow-2xs cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3 h-3" aria-hidden="true" />
            <span>{tr('添加行', 'Add Row')}</span>
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleInsertCol('right');
            }}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-hairline bg-surface/95 text-[11px] text-ink-secondary hover:text-ink hover:bg-subtle shadow-2xs cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3 h-3" aria-hidden="true" />
            <span>{tr('添加列', 'Add Col')}</span>
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void handleCopyTable('tsv');
            }}
            title={tr('复制为 Excel / 飞书可粘贴的 TSV', 'Copy as TSV for Excel / Docs')}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-hairline bg-surface/95 text-[11px] text-ink-secondary hover:text-ink hover:bg-subtle shadow-2xs cursor-pointer whitespace-nowrap"
          >
            {copiedMode === 'tsv' ? (
              <Check className="w-3 h-3 text-accent" aria-hidden="true" />
            ) : (
              <Copy className="w-3 h-3" aria-hidden="true" />
            )}
            <span>
              {copiedMode === 'tsv'
                ? tr('已复制', 'Copied')
                : tr('复制表格', 'Copy TSV')}
            </span>
          </button>
        </div>
      )}

      {/* Main Rich WYSIWYG Table Surface (Zero <textarea>, Zero Input Box Borders!) */}
      <div className="ml-table-wrap overflow-x-auto">
        <table className="!my-0">
          <thead>
            <tr>
              {model.headers.map((headerCell, cIdx) => {
                const isEditingCell =
                  editable &&
                  activeCell?.row === -1 &&
                  activeCell?.col === cIdx;
                const align = model.alignments[cIdx] || 'left';

                return (
                  <th
                    key={cIdx}
                    ref={(el) => {
                      thRefs.current[cIdx] = el;
                    }}
                    style={getColumnCellStyle(cIdx)}
                    onClick={(e) => handleCellContainerClick(e, -1, cIdx)}
                    className={`relative group/th transition-colors ${alignClass(align)} ${
                      editable ? 'cursor-text' : ''
                    } ${isEditingCell ? '!bg-accent-soft/15' : ''}`}
                  >
                    {editable ? (
                      <WysiwygTableCell
                        row={-1}
                        col={cIdx}
                        value={headerCell}
                        align={align}
                        isHeader={true}
                        ariaLabel={tr(
                          `编辑表头第 ${cIdx + 1} 列`,
                          `Edit table header column ${cIdx + 1}`
                        )}
                        placeholder={tr(`列 ${cIdx + 1}`, `Col ${cIdx + 1}`)}
                        imageAssets={imageAssets}
                        docFilePath={docFilePath}
                        registerCellEl={registerCellEl}
                        onFocusCell={(r, c) => setActiveCell({ row: r, col: c })}
                        onChangeCell={handleCellChange}
                        onKeyDownCell={handleCellKeyDown}
                      />
                    ) : (
                      <div className="min-h-[20px]">
                        {headerCell.trim() ? renderCellTokens(headerCell) : null}
                      </div>
                    )}

                    {/* Drag-to-Resize Column Handle */}
                    <div
                      data-col-resizer="1"
                      role="separator"
                      aria-orientation="vertical"
                      aria-label={tr(
                        `拖拽调整第 ${cIdx + 1} 列宽度`,
                        `Drag to resize column ${cIdx + 1}`
                      )}
                      title={tr(
                        '左右拖拽调整列宽（双击恢复自适应）',
                        'Drag to resize column (double-click to auto-fit)'
                      )}
                      onClick={(e) => e.stopPropagation()}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        setColWidths((prev) => {
                          const copy = { ...prev };
                          delete copy[cIdx];
                          return copy;
                        });
                      }}
                      onPointerDown={(e) => startResizeColumn(e, cIdx)}
                      className="no-print absolute top-0 -right-[3px] bottom-0 w-[7px] z-10 cursor-col-resize flex justify-center select-none touch-none"
                    >
                      <span
                        className={`w-[2px] h-full transition-colors ${
                          resizingCol === cIdx
                            ? 'bg-accent'
                            : 'bg-transparent group-hover/th:bg-border-strong hover:!bg-accent'
                        }`}
                      />
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody>
            {model.rows.map((row, rIdx) => {
              return (
                <tr key={rIdx}>
                  {row.map((cellText, cIdx) => {
                    const isEditingCell =
                      editable &&
                      activeCell?.row === rIdx &&
                      activeCell?.col === cIdx;
                    const align = model.alignments[cIdx] || 'left';
                    const wrapCls = getColumnWrapClass(cIdx);

                    return (
                      <td
                        key={cIdx}
                        style={getColumnCellStyle(cIdx)}
                        onClick={(e) => handleCellContainerClick(e, rIdx, cIdx)}
                        className={`relative transition-colors ${alignClass(align)} ${wrapCls} ${
                          editable ? 'cursor-text' : ''
                        } ${isEditingCell ? '!bg-accent-soft/10' : ''}`}
                      >
                        {editable ? (
                          <WysiwygTableCell
                            row={rIdx}
                            col={cIdx}
                            value={cellText}
                            align={align}
                            isHeader={false}
                            ariaLabel={tr(
                              `编辑表格第 ${rIdx + 1} 行第 ${cIdx + 1} 列`,
                              `Edit table row ${rIdx + 1} column ${cIdx + 1}`
                            )}
                            imageAssets={imageAssets}
                            docFilePath={docFilePath}
                            registerCellEl={registerCellEl}
                            onFocusCell={(r, c) =>
                              setActiveCell({ row: r, col: c })
                            }
                            onChangeCell={handleCellChange}
                            onKeyDownCell={handleCellKeyDown}
                          />
                        ) : (
                          <div className="min-h-[21px]">
                            {cellText.trim() ? renderCellTokens(cellText) : null}
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

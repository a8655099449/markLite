import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArrowDown,
  ArrowUp,
  Download,
  FileDown,
  FileText,
  Minus,
  Pin,
  PinOff,
  Plus,
  Redo2,
  Search,
  Undo2,
  X,
} from './ThemedIcons';
import {
  colIndexToLetters,
  deserializeWorkbookState,
  normalizeGridDimensions,
  serializeDelimitedRows,
  serializeWorkbookState,
  sheetToMarkdownTable,
  workbookToMarkdownDocument,
  type SheetTab,
  type WorkbookData,
} from '../utils/sheetCodec';
import {
  computeNumericStats,
  evaluateSheetFormula,
  parseClipboardGrid,
  sortSheetRows,
} from '../utils/multiFormatUtils';

export interface SpreadsheetViewerHandle {
  jumpToCell: (sheetIndex: number, row: number, col: number) => void;
}

interface SpreadsheetViewerProps {
  docId: string;
  title: string;
  serializedContent: string;
  onChange: (nextSerialized: string) => void;
  onSaveSheet: () => void;
  onExportCsv: (csvText: string, sheetName: string) => void;
  onConvertToMarkdown: (markdown: string, suggestedTitle: string) => void;
  onNotify?: (msg: string) => void;
}

interface SheetUndoState {
  stack: string[];
  index: number;
}

const SHEET_UNDO_CACHE = new Map<string, SheetUndoState>();
const MAX_SHEET_UNDO = 40;
const ROW_HEIGHT_PX = 36;
const VIRTUALIZE_THRESHOLD = 80;
const OVERSCAN_ROWS = 12;

function isNumericLookingCell(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  return /^-?[\d,]+(\.\d+)?%?$/.test(trimmed);
}

export const SpreadsheetViewer = forwardRef<
  SpreadsheetViewerHandle,
  SpreadsheetViewerProps
>(
  (
    {
      docId,
      title,
      serializedContent,
      onChange,
      onSaveSheet,
      onExportCsv,
      onConvertToMarkdown,
      onNotify,
    },
    ref
  ) => {
    const workbook = useMemo<WorkbookData>(
      () => deserializeWorkbookState(serializedContent, title),
      [serializedContent, title]
    );

    const [filterQuery, setFilterQuery] = useState('');
    const [selectedCell, setSelectedCell] = useState<{ row: number; col: number }>({
      row: 0,
      col: 0,
    });
    const [editingCell, setEditingCell] = useState<{ row: number; col: number } | null>(
      null
    );
    const [freezeHeaderRow, setFreezeHeaderRow] = useState<boolean>(true);
    const [sortState, setSortState] = useState<{
      col: number;
      dir: 'asc' | 'desc';
    } | null>(null);
    const [renamingSheetIdx, setRenamingSheetIdx] = useState<number | null>(null);
    const [sheetNameDraft, setSheetNameDraft] = useState('');
    const sheetRenameInputRef = useRef<HTMLInputElement>(null);

    // Virtualization scroll state for large tables
    const gridScrollRef = useRef<HTMLDivElement>(null);
    const [scrollTop, setScrollTop] = useState(0);
    const [viewportHeight, setViewportHeight] = useState(520);

    // Per-document Undo/Redo stack persisted across tab switches
    const [, setHistoryTick] = useState(0);
    const ensureHistory = useCallback((): SheetUndoState => {
      let entry = SHEET_UNDO_CACHE.get(docId);
      if (!entry) {
        entry = { stack: [serializedContent], index: 0 };
        SHEET_UNDO_CACHE.set(docId, entry);
      }
      return entry;
    }, [docId, serializedContent]);

    useEffect(() => {
      const entry = ensureHistory();
      if (entry.stack[entry.index] !== serializedContent) {
        const nextStack = entry.stack.slice(0, entry.index + 1);
        nextStack.push(serializedContent);
        if (nextStack.length > MAX_SHEET_UNDO) nextStack.shift();
        entry.stack = nextStack;
        entry.index = nextStack.length - 1;
        setHistoryTick((t) => t + 1);
      }
    }, [ensureHistory, serializedContent]);

    useEffect(() => {
      const el = gridScrollRef.current;
      if (!el) return;
      const updateHeight = () => setViewportHeight(el.clientHeight || 520);
      updateHeight();
      if (typeof ResizeObserver !== 'undefined') {
        const ro = new ResizeObserver(updateHeight);
        ro.observe(el);
        return () => ro.disconnect();
      }
      return undefined;
    }, []);

    const safeSheetIdx = Math.min(
      Math.max(0, workbook.activeSheetIndex),
      workbook.sheets.length - 1
    );
    const activeSheet: SheetTab = workbook.sheets[safeSheetIdx] || workbook.sheets[0];
    const rows = useMemo(
      () => normalizeGridDimensions(activeSheet.rows),
      [activeSheet.rows]
    );
    const rowCount = rows.length;
    const colCount = rows[0]?.length || 1;

    const commitWorkbook = useCallback(
      (next: WorkbookData) => {
        const serialized = serializeWorkbookState(next);
        const entry = ensureHistory();
        if (entry.stack[entry.index] !== serialized) {
          const nextStack = entry.stack.slice(0, entry.index + 1);
          nextStack.push(serialized);
          if (nextStack.length > MAX_SHEET_UNDO) nextStack.shift();
          entry.stack = nextStack;
          entry.index = nextStack.length - 1;
          setHistoryTick((t) => t + 1);
        }
        onChange(serialized);
      },
      [ensureHistory, onChange]
    );

    const historyEntry = ensureHistory();
    const canUndo = historyEntry.index > 0;
    const canRedo = historyEntry.index < historyEntry.stack.length - 1;

    const handleUndo = useCallback(() => {
      const entry = ensureHistory();
      if (entry.index <= 0) return;
      entry.index -= 1;
      setHistoryTick((t) => t + 1);
      onChange(entry.stack[entry.index]);
    }, [ensureHistory, onChange]);

    const handleRedo = useCallback(() => {
      const entry = ensureHistory();
      if (entry.index >= entry.stack.length - 1) return;
      entry.index += 1;
      setHistoryTick((t) => t + 1);
      onChange(entry.stack[entry.index]);
    }, [ensureHistory, onChange]);

    useImperativeHandle(
      ref,
      () => ({
        jumpToCell: (sheetIndex: number, row: number, col: number) => {
          const clampedSheet = Math.min(
            Math.max(0, sheetIndex),
            workbook.sheets.length - 1
          );
          if (clampedSheet !== safeSheetIdx) {
            commitWorkbook({ ...workbook, activeSheetIndex: clampedSheet });
          }
          setFilterQuery('');
          setSelectedCell({ row: Math.max(0, row), col: Math.max(0, col) });
          if (gridScrollRef.current) {
            gridScrollRef.current.scrollTop = Math.max(0, (row - 3) * ROW_HEIGHT_PX);
          }
        },
      }),
      [commitWorkbook, safeSheetIdx, workbook]
    );

    const updateCell = (rowIdx: number, colIdx: number, value: string) => {
      const nextRows = rows.map((r, rI) =>
        rI === rowIdx ? r.map((c, cI) => (cI === colIdx ? value : c)) : r
      );
      const nextSheets = workbook.sheets.map((s, idx) =>
        idx === safeSheetIdx ? { ...s, rows: nextRows } : s
      );
      commitWorkbook({ ...workbook, sheets: nextSheets });
    };

    const handleGridPaste = (
      e: React.ClipboardEvent<HTMLInputElement>,
      startRow: number,
      startCol: number
    ) => {
      const rawText = e.clipboardData?.getData('text/plain');
      if (!rawText) return;
      if (!rawText.includes('\t') && !rawText.includes('\n')) {
        return; // Let native single-cell paste work normally
      }
      const pastedGrid = parseClipboardGrid(rawText);
      if (pastedGrid.length === 0) return;
      e.preventDefault();

      const pastedMaxCols = Math.max(...pastedGrid.map((r) => r.length), 1);
      const targetRowCount = Math.max(rows.length, startRow + pastedGrid.length);
      const targetColCount = Math.max(colCount, startCol + pastedMaxCols);

      const nextRows: string[][] = Array.from({ length: targetRowCount }, (_, rIdx) => {
        const srcRow = rows[rIdx] || [];
        return Array.from({ length: targetColCount }, (_, cIdx) => srcRow[cIdx] ?? '');
      });

      for (let r = 0; r < pastedGrid.length; r++) {
        for (let c = 0; c < pastedGrid[r].length; c++) {
          nextRows[startRow + r][startCol + c] = pastedGrid[r][c];
        }
      }

      const nextSheets = workbook.sheets.map((s, idx) =>
        idx === safeSheetIdx ? { ...s, rows: nextRows } : s
      );
      commitWorkbook({ ...workbook, sheets: nextSheets });
      onNotify?.(
        `已粘贴 ${pastedGrid.length} × ${pastedMaxCols} 单元格区域（起始 ${colIndexToLetters(startCol)}${startRow + 1}）`
      );
    };

    const handleSortColumn = (colIdx: number) => {
      const nextDir: 'asc' | 'desc' =
        sortState && sortState.col === colIdx && sortState.dir === 'asc' ? 'desc' : 'asc';
      const sortedRows = sortSheetRows(rows, colIdx, nextDir);
      const nextSheets = workbook.sheets.map((s, idx) =>
        idx === safeSheetIdx ? { ...s, rows: sortedRows } : s
      );
      setSortState({ col: colIdx, dir: nextDir });
      commitWorkbook({ ...workbook, sheets: nextSheets });
      onNotify?.(
        `已按 ${colIndexToLetters(colIdx)} 列${nextDir === 'asc' ? '升序' : '降序'}排列`
      );
    };

    const handleAddRow = () => {
      const insertAfter = Math.min(Math.max(0, selectedCell.row), rows.length - 1);
      const blankRow = Array.from({ length: colCount }, () => '');
      const nextRows = [
        ...rows.slice(0, insertAfter + 1),
        blankRow,
        ...rows.slice(insertAfter + 1),
      ];
      const nextSheets = workbook.sheets.map((s, idx) =>
        idx === safeSheetIdx ? { ...s, rows: nextRows } : s
      );
      commitWorkbook({ ...workbook, sheets: nextSheets });
      setSelectedCell({ row: insertAfter + 1, col: selectedCell.col });
    };

    const handleRemoveRow = () => {
      if (rows.length <= 1) return;
      const targetRow = Math.min(Math.max(0, selectedCell.row), rows.length - 1);
      const nextRows = rows.filter((_, idx) => idx !== targetRow);
      const nextSheets = workbook.sheets.map((s, idx) =>
        idx === safeSheetIdx ? { ...s, rows: nextRows } : s
      );
      commitWorkbook({ ...workbook, sheets: nextSheets });
      setSelectedCell({
        row: Math.min(targetRow, nextRows.length - 1),
        col: selectedCell.col,
      });
    };

    const handleAddColumn = () => {
      const insertAfter = Math.min(Math.max(0, selectedCell.col), colCount - 1);
      const nextRows = rows.map((r) => [
        ...r.slice(0, insertAfter + 1),
        '',
        ...r.slice(insertAfter + 1),
      ]);
      const nextSheets = workbook.sheets.map((s, idx) =>
        idx === safeSheetIdx ? { ...s, rows: nextRows } : s
      );
      commitWorkbook({ ...workbook, sheets: nextSheets });
      setSelectedCell({ row: selectedCell.row, col: insertAfter + 1 });
    };

    const handleRemoveColumn = () => {
      if (colCount <= 1) return;
      const targetCol = Math.min(Math.max(0, selectedCell.col), colCount - 1);
      const nextRows = rows.map((r) => r.filter((_, idx) => idx !== targetCol));
      const nextSheets = workbook.sheets.map((s, idx) =>
        idx === safeSheetIdx ? { ...s, rows: nextRows } : s
      );
      commitWorkbook({ ...workbook, sheets: nextSheets });
      setSelectedCell({
        row: selectedCell.row,
        col: Math.min(targetCol, colCount - 2),
      });
    };

    const handleSelectSheet = (idx: number) => {
      if (idx === safeSheetIdx) return;
      setSelectedCell({ row: 0, col: 0 });
      setSortState(null);
      commitWorkbook({ ...workbook, activeSheetIndex: idx });
    };

    const handleAddSheet = () => {
      const nextIndex = workbook.sheets.length + 1;
      const newSheet: SheetTab = {
        id: `sheet-${Date.now()}`,
        name: `Sheet${nextIndex}`,
        rows: [
          ['列 A', '列 B', '列 C'],
          ['', '', ''],
          ['', '', ''],
        ],
      };
      commitWorkbook({
        ...workbook,
        activeSheetIndex: workbook.sheets.length,
        sheets: [...workbook.sheets, newSheet],
      });
      setSelectedCell({ row: 0, col: 0 });
    };

    const handleDeleteSheet = (idx: number) => {
      if (workbook.sheets.length <= 1) return;
      const nextSheets = workbook.sheets.filter((_, i) => i !== idx);
      const nextActive = Math.min(safeSheetIdx, nextSheets.length - 1);
      commitWorkbook({
        ...workbook,
        activeSheetIndex: nextActive,
        sheets: nextSheets,
      });
    };

    const commitSheetRename = () => {
      if (renamingSheetIdx === null) return;
      const trimmed = sheetNameDraft.trim();
      const targetIdx = renamingSheetIdx;
      setRenamingSheetIdx(null);
      if (!trimmed) return;
      const nextSheets = workbook.sheets.map((s, i) =>
        i === targetIdx ? { ...s, name: trimmed.slice(0, 31) } : s
      );
      commitWorkbook({ ...workbook, sheets: nextSheets });
    };

    // Pre-compute display grid (evaluates =SUM/AVG/COUNT/MIN/MAX & arithmetic)
    const displayRows = useMemo(
      () =>
        rows.map((r, rIdx) =>
          r.map((cell, cIdx) =>
            cell.trim().startsWith('=')
              ? evaluateSheetFormula(cell, rows, rIdx, cIdx)
              : cell
          )
        ),
      [rows]
    );

    const visibleRowEntries = useMemo(() => {
      const q = filterQuery.trim().toLowerCase();
      if (!q) {
        return rows.map((row, rowIndex) => ({
          row,
          displayRow: displayRows[rowIndex] || row,
          rowIndex,
        }));
      }
      return rows
        .map((row, rowIndex) => ({
          row,
          displayRow: displayRows[rowIndex] || row,
          rowIndex,
        }))
        .filter(
          ({ row, displayRow, rowIndex }) =>
            rowIndex === 0 ||
            row.some((cell) => (cell || '').toLowerCase().includes(q)) ||
            displayRow.some((cell) => (cell || '').toLowerCase().includes(q))
        );
    }, [displayRows, filterQuery, rows]);

    // Windowed row slice for large tables (> 80 rows)
    const shouldVirtualize = visibleRowEntries.length > VIRTUALIZE_THRESHOLD;
    const pinnedFirstEntry =
      freezeHeaderRow && visibleRowEntries[0]?.rowIndex === 0
        ? visibleRowEntries[0]
        : null;
    const scrollableEntries = pinnedFirstEntry
      ? visibleRowEntries.slice(1)
      : visibleRowEntries;

    const { renderedEntries, topSpacerHeight, bottomSpacerHeight } = useMemo(() => {
      if (!shouldVirtualize) {
        return {
          renderedEntries: scrollableEntries,
          topSpacerHeight: 0,
          bottomSpacerHeight: 0,
        };
      }
      const startIdx = Math.max(
        0,
        Math.floor(scrollTop / ROW_HEIGHT_PX) - OVERSCAN_ROWS
      );
      const visibleCount = Math.ceil(viewportHeight / ROW_HEIGHT_PX) + OVERSCAN_ROWS * 2;
      const endIdx = Math.min(scrollableEntries.length, startIdx + visibleCount);
      return {
        renderedEntries: scrollableEntries.slice(startIdx, endIdx),
        topSpacerHeight: startIdx * ROW_HEIGHT_PX,
        bottomSpacerHeight: Math.max(0, scrollableEntries.length - endIdx) * ROW_HEIGHT_PX,
      };
    }, [scrollTop, scrollableEntries, shouldVirtualize, viewportHeight]);

    // Numeric summary for the active column (excluding row 0 header)
    const activeColStats = useMemo(() => {
      const colValues: string[] = [];
      for (let r = 1; r < displayRows.length; r++) {
        colValues.push(displayRows[r]?.[selectedCell.col] ?? '');
      }
      return computeNumericStats(colValues);
    }, [displayRows, selectedCell.col]);

    const activeCellCoord = `${colIndexToLetters(selectedCell.col)}${selectedCell.row + 1}`;
    const activeCellRaw = rows[selectedCell.row]?.[selectedCell.col] ?? '';
    const activeCellDisplay = displayRows[selectedCell.row]?.[selectedCell.col] ?? '';
    const isActiveFormula = activeCellRaw.trim().startsWith('=');

    const renderDataRow = (
      entry: { row: string[]; displayRow: string[]; rowIndex: number },
      isPinnedHeader: boolean
    ) => {
      const { row, displayRow, rowIndex } = entry;
      const isRowActive = selectedCell.row === rowIndex;
      const isHeaderRow = rowIndex === 0;
      return (
        <tr
          key={rowIndex}
          className={`group hover:bg-subtle/40 transition-colors ${
            isPinnedHeader ? 'sticky top-8 z-[15] bg-surface shadow-[0_1px_0_var(--border-hairline)]' : ''
          }`}
        >
          <td
            className={`sticky left-0 ${
              isPinnedHeader ? 'z-20' : 'z-10'
            } w-11 min-w-[44px] h-9 px-2 border-b border-r border-hairline text-center font-mono text-[11px] select-none ${
              isRowActive
                ? 'bg-accent/12 text-accent font-medium'
                : 'bg-surface text-ink-muted'
            }`}
          >
            {rowIndex + 1}
          </td>
          {row.map((cellVal, colIdx) => {
            const isCellSelected =
              selectedCell.row === rowIndex && selectedCell.col === colIdx;
            const isEditingThis =
              editingCell?.row === rowIndex && editingCell?.col === colIdx;
            const isFormulaCell = cellVal.trim().startsWith('=');
            const shownValue = isEditingThis
              ? cellVal
              : displayRow[colIdx] ?? cellVal;
            const numericAlign =
              !isHeaderRow && !isEditingThis && isNumericLookingCell(shownValue);
            return (
              <td
                key={colIdx}
                onClick={() => setSelectedCell({ row: rowIndex, col: colIdx })}
                className={`h-9 p-0 border-b border-r border-hairline relative ${
                  isCellSelected
                    ? 'ring-1 ring-inset ring-accent bg-accent/5'
                    : isHeaderRow
                      ? 'bg-surface/95'
                      : ''
                }`}
              >
                <input
                  type="text"
                  aria-label={`单元格 ${colIndexToLetters(colIdx)}${rowIndex + 1}`}
                  value={shownValue}
                  onFocus={() => {
                    setSelectedCell({ row: rowIndex, col: colIdx });
                    setEditingCell({ row: rowIndex, col: colIdx });
                  }}
                  onBlur={() => {
                    setEditingCell((cur) =>
                      cur && cur.row === rowIndex && cur.col === colIdx ? null : cur
                    );
                  }}
                  onPaste={(e) => handleGridPaste(e, rowIndex, colIdx)}
                  onChange={(e) => updateCell(rowIndex, colIdx, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      setEditingCell(null);
                      setSelectedCell({
                        row: Math.min(rowCount - 1, rowIndex + 1),
                        col: colIdx,
                      });
                    }
                  }}
                  className={`w-full h-9 px-2.5 bg-transparent text-xs focus:outline-none tabular-nums ${
                    isHeaderRow
                      ? 'font-semibold text-ink'
                      : isFormulaCell && !isEditingThis
                        ? 'text-accent font-medium'
                        : 'text-ink-secondary focus:text-ink'
                  } ${numericAlign ? 'text-right font-mono' : 'text-left'}`}
                />
              </td>
            );
          })}
        </tr>
      );
    };

    return (
      <div
        className="flex-1 min-w-0 min-h-0 flex flex-col bg-canvas text-ink select-none overflow-hidden"
        onKeyDown={(e) => {
          const mod = e.metaKey || e.ctrlKey;
          if (!mod) return;
          if (e.key.toLowerCase() === 'z' && !e.shiftKey) {
            e.preventDefault();
            handleUndo();
          } else if (
            (e.key.toLowerCase() === 'z' && e.shiftKey) ||
            e.key.toLowerCase() === 'y'
          ) {
            e.preventDefault();
            handleRedo();
          }
        }}
      >
        {/* Top Action & Formula Bar */}
        <div className="no-print px-4 py-2 border-b border-hairline bg-surface flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-xs text-ink-muted tabular-nums whitespace-nowrap shrink-0">
              <span className="font-mono font-medium text-ink px-1.5 py-0.5 rounded bg-subtle border border-hairline">
                {activeCellCoord}
              </span>
              <span>{rowCount} 行</span>
              <span aria-hidden="true">·</span>
              <span>{colCount} 列</span>
              <span aria-hidden="true">·</span>
              <span>{workbook.format.toUpperCase()}</span>
            </div>

            <div className="hidden md:flex items-center gap-1.5 flex-1 min-w-[180px] max-w-md">
              <span className="text-[11px] font-mono text-ink-muted shrink-0">fx</span>
              <input
                type="text"
                aria-label={`编辑单元格 ${activeCellCoord} 内容或公式`}
                value={activeCellRaw}
                onChange={(e) =>
                  updateCell(selectedCell.row, selectedCell.col, e.target.value)
                }
                placeholder="输入值或公式（如 =SUM(B2:B5)、=AVG(B2:B5)）..."
                className="flex-1 min-w-0 h-7 px-2.5 rounded-md border border-hairline bg-canvas text-xs text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent font-mono"
              />
              {isActiveFormula && (
                <span className="text-[11px] font-mono text-accent bg-accent/10 px-1.5 py-0.5 rounded whitespace-nowrap shrink-0">
                  = {activeCellDisplay}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap min-w-0 max-w-full">
            {/* Undo / Redo */}
            <button
              type="button"
              disabled={!canUndo}
              onClick={handleUndo}
              title="撤销 (Ctrl+Z)"
              aria-label="撤销表格修改"
              className="h-7 w-7 rounded-md border border-hairline bg-canvas hover:bg-subtle disabled:opacity-35 inline-flex items-center justify-center text-ink-secondary hover:text-ink transition-colors cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={!canRedo}
              onClick={handleRedo}
              title="重做 (Ctrl+Shift+Z)"
              aria-label="重做表格修改"
              className="h-7 w-7 rounded-md border border-hairline bg-canvas hover:bg-subtle disabled:opacity-35 inline-flex items-center justify-center text-ink-secondary hover:text-ink transition-colors cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => setFreezeHeaderRow((p) => !p)}
              aria-pressed={freezeHeaderRow}
              title={freezeHeaderRow ? '取消冻结第 1 行表头' : '冻结第 1 行表头'}
              className={`h-7 px-2 rounded-md border text-xs inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                freezeHeaderRow
                  ? 'border-accent/40 bg-accent/10 text-accent font-medium'
                  : 'border-hairline bg-canvas hover:bg-subtle text-ink-secondary hover:text-ink'
              }`}
            >
              {freezeHeaderRow ? (
                <Pin className="w-3 h-3" aria-hidden="true" />
              ) : (
                <PinOff className="w-3 h-3" aria-hidden="true" />
              )}
              <span>冻结首行</span>
            </button>

            {/* Live Row Filter */}
            <div className="relative flex items-center">
              <Search
                className="w-3.5 h-3.5 text-ink-muted absolute left-2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
                aria-label="筛选表格行"
                placeholder="筛选行..."
                className="h-7 w-28 sm:w-36 pl-7 pr-6 rounded-md border border-hairline bg-canvas text-xs text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
              />
              {filterQuery && (
                <button
                  type="button"
                  onClick={() => setFilterQuery('')}
                  aria-label="清除筛选"
                  className="absolute right-1.5 text-ink-muted hover:text-ink cursor-pointer"
                >
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="h-4 w-px bg-hairline mx-0.5" aria-hidden="true" />

            <button
              type="button"
              onClick={handleAddRow}
              title="在当前选中行下方插入一行"
              className="h-7 px-2 rounded-md border border-hairline bg-canvas hover:bg-subtle text-xs text-ink-secondary hover:text-ink inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3 h-3" aria-hidden="true" />
              <span>行</span>
            </button>
            <button
              type="button"
              onClick={handleRemoveRow}
              disabled={rowCount <= 1}
              title="删除当前选中行"
              className="h-7 px-2 rounded-md border border-hairline bg-canvas hover:bg-subtle disabled:opacity-40 text-xs text-ink-secondary hover:text-ink inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Minus className="w-3 h-3" aria-hidden="true" />
              <span>行</span>
            </button>

            <button
              type="button"
              onClick={handleAddColumn}
              title="在当前选中列右侧插入一列"
              className="h-7 px-2 rounded-md border border-hairline bg-canvas hover:bg-subtle text-xs text-ink-secondary hover:text-ink inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3 h-3" aria-hidden="true" />
              <span>列</span>
            </button>
            <button
              type="button"
              onClick={handleRemoveColumn}
              disabled={colCount <= 1}
              title="删除当前选中列"
              className="h-7 px-2 rounded-md border border-hairline bg-canvas hover:bg-subtle disabled:opacity-40 text-xs text-ink-secondary hover:text-ink inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Minus className="w-3 h-3" aria-hidden="true" />
              <span>列</span>
            </button>

            <div className="h-4 w-px bg-hairline mx-0.5" aria-hidden="true" />

            <button
              type="button"
              onClick={() => {
                const md =
                  workbook.sheets.length > 1
                    ? workbookToMarkdownDocument(workbook, title)
                    : `${sheetToMarkdownTable({ ...activeSheet, rows: displayRows })}\n`;
                onConvertToMarkdown(md, `${title || activeSheet.name} (表格)`);
              }}
              className="h-7 px-2.5 rounded-md border border-hairline bg-canvas hover:bg-subtle text-xs text-ink inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
              <span>转 Markdown</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const csv = serializeDelimitedRows(displayRows, ',');
                onExportCsv(csv, activeSheet.name || title || '表格');
              }}
              title="导出当前工作表为 UTF-8 CSV"
              className="h-7 px-2.5 rounded-md border border-hairline bg-canvas hover:bg-subtle text-xs text-ink-secondary hover:text-ink inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>CSV</span>
            </button>

            <button
              type="button"
              onClick={onSaveSheet}
              title="保存表格文件 (Ctrl+S)"
              className="h-7 px-3 rounded-md bg-accent text-accent-fg hover:opacity-90 text-xs font-medium inline-flex items-center gap-1.5 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
              <span>保存 .{workbook.format}</span>
            </button>
          </div>
        </div>

        {/* High-Density Data Grid with Virtualized Rows & Column Sort */}
        <div
          ref={gridScrollRef}
          onScroll={(e) => {
            if (shouldVirtualize) {
              setScrollTop(e.currentTarget.scrollTop);
            }
          }}
          className="flex-1 overflow-auto bg-canvas"
        >
          {visibleRowEntries.length === 0 ? (
            <div className="py-16 text-center text-xs text-ink-muted space-y-2">
              <p>没有匹配「{filterQuery}」的数据行</p>
              <button
                type="button"
                onClick={() => setFilterQuery('')}
                className="px-3 py-1.5 rounded-lg border border-hairline bg-surface text-ink hover:bg-subtle transition-colors cursor-pointer"
              >
                清除筛选条件
              </button>
            </div>
          ) : (
            <table
              aria-label={`${activeSheet.name} 数据表格`}
              className="border-collapse text-xs tabular-nums min-w-full"
            >
              <thead className="sticky top-0 z-20 bg-subtle text-ink-muted">
                <tr>
                  <th
                    scope="col"
                    className="sticky left-0 z-30 w-11 min-w-[44px] h-8 px-2 border-b border-r border-hairline bg-subtle text-center font-mono font-medium text-[11px]"
                  >
                    #
                  </th>
                  {Array.from({ length: colCount }, (_, colIdx) => {
                    const isColActive = selectedCell.col === colIdx;
                    const isSorted = sortState?.col === colIdx;
                    return (
                      <th
                        key={colIdx}
                        scope="col"
                        className={`min-w-[132px] h-8 px-2 border-b border-r border-hairline text-center font-mono font-medium text-[11px] transition-colors ${
                          isColActive ? 'bg-accent/12 text-accent' : ''
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleSortColumn(colIdx)}
                          title={`点击按 ${colIndexToLetters(colIdx)} 列升序/降序排序`}
                          className="w-full h-full inline-flex items-center justify-center gap-1 hover:text-ink cursor-pointer"
                        >
                          <span>{colIndexToLetters(colIdx)}</span>
                          {isSorted &&
                            (sortState.dir === 'asc' ? (
                              <ArrowUp className="w-3 h-3 text-accent" aria-hidden="true" />
                            ) : (
                              <ArrowDown className="w-3 h-3 text-accent" aria-hidden="true" />
                            ))}
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {pinnedFirstEntry && renderDataRow(pinnedFirstEntry, true)}
                {topSpacerHeight > 0 && (
                  <tr aria-hidden="true">
                    <td colSpan={colCount + 1} style={{ height: topSpacerHeight, padding: 0 }} />
                  </tr>
                )}
                {renderedEntries.map((entry) => renderDataRow(entry, false))}
                {bottomSpacerHeight > 0 && (
                  <tr aria-hidden="true">
                    <td
                      colSpan={colCount + 1}
                      style={{ height: bottomSpacerHeight, padding: 0 }}
                    />
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>

        {/* Bottom Workbook Sheet Switcher + Column Numeric Summary */}
        <div className="no-print h-8 px-3 border-t border-hairline bg-surface flex items-center justify-between gap-2 shrink-0 overflow-x-auto">
          <div
            role="tablist"
            aria-label="工作表标签"
            className="flex items-center gap-1 min-w-0"
          >
            {workbook.sheets.map((sheet, idx) => {
              const active = idx === safeSheetIdx;
              const isRenaming = renamingSheetIdx === idx;
              return (
                <div
                  key={sheet.id}
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleSelectSheet(idx)}
                  onDoubleClick={() => {
                    setRenamingSheetIdx(idx);
                    setSheetNameDraft(sheet.name);
                    requestAnimationFrame(() => {
                      sheetRenameInputRef.current?.focus();
                      sheetRenameInputRef.current?.select();
                    });
                  }}
                  title="点击切换工作表 · 双击重命名"
                  className={`h-6 px-2.5 rounded-md text-[11px] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-subtle text-ink font-medium border border-hairline'
                      : 'text-ink-muted hover:text-ink hover:bg-subtle/60'
                  }`}
                >
                  {isRenaming ? (
                    <input
                      ref={sheetRenameInputRef}
                      type="text"
                      value={sheetNameDraft}
                      onChange={(e) => setSheetNameDraft(e.target.value)}
                      onBlur={commitSheetRename}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          commitSheetRename();
                        } else if (e.key === 'Escape') {
                          setRenamingSheetIdx(null);
                        }
                      }}
                      onClick={(e) => e.stopPropagation()}
                      className="w-20 bg-canvas border border-accent rounded px-1 text-[11px] text-ink focus:outline-none"
                    />
                  ) : (
                    <span>{sheet.name}</span>
                  )}
                  {workbook.sheets.length > 1 && !isRenaming && (
                    <button
                      type="button"
                      aria-label={`删除工作表 ${sheet.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteSheet(idx);
                      }}
                      className="text-ink-muted hover:text-ink rounded p-0.5 cursor-pointer"
                    >
                      <X className="w-2.5 h-2.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              );
            })}

            <button
              type="button"
              onClick={handleAddSheet}
              aria-label="新建工作表"
              title="新建工作表"
              className="h-6 px-2 rounded-md text-[11px] text-ink-muted hover:text-ink hover:bg-subtle inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3 h-3" aria-hidden="true" />
              <span>工作表</span>
            </button>
          </div>

          <div className="flex items-center gap-3 text-[11px] text-ink-muted whitespace-nowrap shrink-0 tabular-nums">
            {activeColStats.count > 0 ? (
              <>
                <span>
                  {colIndexToLetters(selectedCell.col)} 列数值：{activeColStats.count} 项
                </span>
                <span>
                  求和{' '}
                  <strong className="text-ink font-mono">
                    {activeColStats.sum.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}
                  </strong>
                </span>
                <span className="hidden md:inline">
                  均值{' '}
                  <strong className="text-ink font-mono">
                    {activeColStats.avg.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}
                  </strong>
                </span>
              </>
            ) : (
              <span className="hidden sm:inline">
                支持 =SUM/AVG 公式 · Excel 多格粘贴 · 列头排序
              </span>
            )}
          </div>
        </div>
      </div>
    );
  }
);

SpreadsheetViewer.displayName = 'SpreadsheetViewer';
export default SpreadsheetViewer;

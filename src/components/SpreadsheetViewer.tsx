import React, { useMemo, useRef, useState } from 'react';
import {
  Download,
  FileDown,
  FileText,
  Minus,
  Plus,
  Search,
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

interface SpreadsheetViewerProps {
  docId: string;
  title: string;
  serializedContent: string;
  onChange: (nextSerialized: string) => void;
  onSaveSheet: () => void;
  onExportCsv: (csvText: string, sheetName: string) => void;
  onConvertToMarkdown: (markdown: string, suggestedTitle: string) => void;
}

function isNumericLookingCell(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  return /^-?[\d,]+(\.\d+)?%?$/.test(trimmed);
}

export const SpreadsheetViewer: React.FC<SpreadsheetViewerProps> = ({
  title,
  serializedContent,
  onChange,
  onSaveSheet,
  onExportCsv,
  onConvertToMarkdown,
}) => {
  const workbook = useMemo<WorkbookData>(
    () => deserializeWorkbookState(serializedContent, title),
    [serializedContent, title]
  );

  const [filterQuery, setFilterQuery] = useState('');
  const [selectedCell, setSelectedCell] = useState<{ row: number; col: number }>({
    row: 0,
    col: 0,
  });
  const [renamingSheetIdx, setRenamingSheetIdx] = useState<number | null>(null);
  const [sheetNameDraft, setSheetNameDraft] = useState('');
  const sheetRenameInputRef = useRef<HTMLInputElement>(null);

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

  const commitWorkbook = (next: WorkbookData) => {
    onChange(serializeWorkbookState(next));
  };

  const updateCell = (rowIdx: number, colIdx: number, value: string) => {
    const nextRows = rows.map((r, rI) =>
      rI === rowIdx ? r.map((c, cI) => (cI === colIdx ? value : c)) : r
    );
    const nextSheets = workbook.sheets.map((s, idx) =>
      idx === safeSheetIdx ? { ...s, rows: nextRows } : s
    );
    commitWorkbook({ ...workbook, sheets: nextSheets });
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

  const visibleRowEntries = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) {
      return rows.map((row, rowIndex) => ({ row, rowIndex }));
    }
    return rows
      .map((row, rowIndex) => ({ row, rowIndex }))
      .filter(
        ({ row, rowIndex }) =>
          rowIndex === 0 || row.some((cell) => (cell || '').toLowerCase().includes(q))
      );
  }, [filterQuery, rows]);

  const activeCellCoord = `${colIndexToLetters(selectedCell.col)}${selectedCell.row + 1}`;
  const activeCellValue = rows[selectedCell.row]?.[selectedCell.col] ?? '';

  return (
    <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-canvas text-ink select-none">
      {/* Top Single-Row Action & Formula Bar */}
      <div className="no-print px-4 py-2 border-b border-hairline bg-surface flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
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

          <input
            type="text"
            aria-label={`编辑单元格 ${activeCellCoord} 内容`}
            value={activeCellValue}
            onChange={(e) =>
              updateCell(selectedCell.row, selectedCell.col, e.target.value)
            }
            placeholder="在此输入或点击下方单元格编辑..."
            className="hidden md:block flex-1 min-w-[160px] max-w-md h-7 px-2.5 rounded-md border border-hairline bg-canvas text-xs text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
          />
        </div>

        <div className="flex items-center gap-1.5 flex-wrap shrink-0">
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
              className="h-7 w-32 sm:w-40 pl-7 pr-6 rounded-md border border-hairline bg-canvas text-xs text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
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
                  : `${sheetToMarkdownTable(activeSheet)}\n`;
              onConvertToMarkdown(md, `${title || activeSheet.name} (表格)`);
            }}
            className="h-7 px-2.5 rounded-md border border-hairline bg-canvas hover:bg-subtle text-xs text-ink inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
            <span>转为 Markdown 表格</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const csv = serializeDelimitedRows(rows, ',');
              onExportCsv(csv, activeSheet.name || title || '表格');
            }}
            title="导出当前工作表为 UTF-8 CSV"
            className="h-7 px-2.5 rounded-md border border-hairline bg-canvas hover:bg-subtle text-xs text-ink-secondary hover:text-ink inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>导出 CSV</span>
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

      {/* High-Density Data Grid */}
      <div className="flex-1 overflow-auto bg-canvas">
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
            <thead className="sticky top-0 z-10 bg-subtle text-ink-muted">
              <tr>
                <th
                  scope="col"
                  className="sticky left-0 z-20 w-11 min-w-[44px] h-8 px-2 border-b border-r border-hairline bg-subtle text-center font-mono font-medium text-[11px]"
                >
                  #
                </th>
                {Array.from({ length: colCount }, (_, colIdx) => {
                  const isColActive = selectedCell.col === colIdx;
                  return (
                    <th
                      key={colIdx}
                      scope="col"
                      className={`min-w-[132px] h-8 px-2.5 border-b border-r border-hairline text-center font-mono font-medium text-[11px] transition-colors ${
                        isColActive ? 'bg-accent/12 text-accent' : ''
                      }`}
                    >
                      {colIndexToLetters(colIdx)}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {visibleRowEntries.map(({ row, rowIndex }) => {
                const isRowActive = selectedCell.row === rowIndex;
                const isHeaderRow = rowIndex === 0;
                return (
                  <tr
                    key={rowIndex}
                    className="group hover:bg-subtle/40 transition-colors"
                  >
                    <td
                      className={`sticky left-0 z-10 w-11 min-w-[44px] h-9 px-2 border-b border-r border-hairline text-center font-mono text-[11px] select-none ${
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
                      const numericAlign = !isHeaderRow && isNumericLookingCell(cellVal);
                      return (
                        <td
                          key={colIdx}
                          onClick={() =>
                            setSelectedCell({ row: rowIndex, col: colIdx })
                          }
                          className={`h-9 p-0 border-b border-r border-hairline relative ${
                            isCellSelected
                              ? 'ring-1 ring-inset ring-accent bg-accent/5'
                              : isHeaderRow
                                ? 'bg-surface/70'
                                : ''
                          }`}
                        >
                          <input
                            type="text"
                            aria-label={`单元格 ${colIndexToLetters(colIdx)}${rowIndex + 1}`}
                            value={cellVal}
                            onFocus={() =>
                              setSelectedCell({ row: rowIndex, col: colIdx })
                            }
                            onChange={(e) =>
                              updateCell(rowIndex, colIdx, e.target.value)
                            }
                            className={`w-full h-9 px-2.5 bg-transparent text-xs focus:outline-none tabular-nums ${
                              isHeaderRow
                                ? 'font-semibold text-ink'
                                : 'text-ink-secondary focus:text-ink'
                            } ${numericAlign ? 'text-right font-mono' : 'text-left'}`}
                          />
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Bottom Workbook Sheet Switcher */}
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

        <span className="text-[11px] text-ink-muted whitespace-nowrap shrink-0 hidden sm:inline">
          双击底部标签可重命名工作表
        </span>
      </div>
    </div>
  );
};

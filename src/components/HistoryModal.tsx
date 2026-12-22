import React, { useEffect, useMemo, useState } from 'react';
import { Camera, Clock, History, RotateCcw, Trash2, X } from './ThemedIcons';
import { useI18n } from '../i18n';
import type { MarkdownDocument } from '../types/editor';
import { getDocumentKind } from '../utils/docType';
import { computeLineDiff } from '../utils/diffAndLinks';
import {
  clearDocumentSnapshots,
  deleteDocumentSnapshot,
  listDocumentSnapshots,
  recordDocumentSnapshot,
  type DocumentSnapshot,
} from '../utils/localHistory';

interface HistoryModalProps {
  open: boolean;
  doc: MarkdownDocument | null;
  onClose: () => void;
  onRestoreContent: (docId: string, content: string, snapshotTime: number) => void;
}

type HistoryViewMode = 'diff' | 'changes' | 'raw';

function formatTime(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export const HistoryModal: React.FC<HistoryModalProps> = ({
  open,
  doc,
  onClose,
  onRestoreContent,
}) => {
  const { tr } = useI18n();
  const [snapshots, setSnapshots] = useState<DocumentSnapshot[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<HistoryViewMode>('diff');

  const reload = () => {
    if (!doc) {
      setSnapshots([]);
      setSelectedId(null);
      return;
    }
    const list = listDocumentSnapshots(doc.id, doc.filePath);
    setSnapshots(list);
    setSelectedId((prev) => (prev && list.some((s) => s.id === prev) ? prev : list[0]?.id || null));
  };

  useEffect(() => {
    if (!open) return;
    reload();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [doc?.id, doc?.filePath, open]);

  const selectedSnap = useMemo(
    () => snapshots.find((s) => s.id === selectedId) || snapshots[0] || null,
    [selectedId, snapshots]
  );

  const lineDiff = useMemo(() => {
    if (!selectedSnap || !doc) return null;
    return computeLineDiff(selectedSnap.content, doc.content);
  }, [doc, selectedSnap]);

  const displayedDiffLines = useMemo(() => {
    if (!lineDiff) return [];
    if (viewMode === 'changes') {
      return lineDiff.lines.filter((l) => l.kind !== 'equal');
    }
    return lineDiff.lines;
  }, [lineDiff, viewMode]);

  if (!open || !doc) return null;

  const docKind = getDocumentKind(doc);

  const handleManualSnapshot = () => {
    recordDocumentSnapshot({
      docId: doc.id,
      filePath: doc.filePath,
      title: doc.title,
      docKind,
      content: doc.content,
      reason: 'manual',
    });
    reload();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={tr('本地历史快照', 'Local History')}
      onClick={onClose}
      className="no-print fixed inset-0 z-50 bg-black/35 backdrop-blur-[1px] flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl h-[78vh] max-h-[680px] rounded-2xl border border-hairline bg-surface shadow-2xl overflow-hidden flex flex-col"
      >
        <div className="px-4 py-3 border-b border-hairline flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <History className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-ink truncate">
              {tr(
                `本地历史快照 · ${doc.title || '无标题'}`,
                `Local History · ${doc.title || 'Untitled'}`
              )}
            </h2>
            <span className="text-[11px] text-ink-muted shrink-0">
              {tr('（最多保留 20 份）', '(up to 20 snapshots)')}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleManualSnapshot}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-hairline bg-canvas text-xs text-ink-secondary hover:text-ink hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
            >
              <Camera className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{tr('立即存快照', 'Take Snapshot')}</span>
            </button>
            {snapshots.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  clearDocumentSnapshots(doc.id, doc.filePath);
                  reload();
                }}
                className="px-2 py-1 rounded-lg text-xs text-ink-muted hover:text-rose-600 hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
              >
                {tr('清空', 'Clear')}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={tr('关闭历史快照窗口', 'Close local history')}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-ink-muted hover:text-ink hover:bg-subtle cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 flex">
          {/* Left Timeline */}
          <div className="w-52 sm:w-60 shrink-0 border-r border-hairline overflow-y-auto p-2 space-y-1 bg-canvas/35">
            {snapshots.length === 0 ? (
              <div className="px-3 py-10 text-center text-xs text-ink-muted leading-relaxed">
                {tr(
                  '暂无历史快照。保存文档时会自动记录，也可以点击右上角「立即存快照」。',
                  'No history snapshots yet. Snapshots are recorded automatically on save, or click "Take Snapshot".'
                )}
              </div>
            ) : (
              snapshots.map((snap) => {
                const active = selectedSnap?.id === snap.id;
                const reasonLabel =
                  snap.reason === 'manual'
                    ? tr('手动快照', 'Manual')
                    : snap.reason === 'before-restore'
                      ? tr('恢复前备份', 'Pre-restore')
                      : tr('保存节点', 'Saved');
                return (
                  <div
                    key={snap.id}
                    className={`group rounded-lg px-2.5 py-2 flex items-center justify-between gap-1.5 cursor-pointer transition-colors ${
                      active
                        ? 'bg-subtle text-ink'
                        : 'text-ink-secondary hover:bg-hover/70 hover:text-ink'
                    }`}
                    onClick={() => setSelectedId(snap.id)}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-xs font-medium">
                        <Clock className="w-3 h-3 text-ink-muted shrink-0" aria-hidden="true" />
                        <span className="truncate tabular-nums">{formatTime(snap.createdAt)}</span>
                      </div>
                      <div className="mt-0.5 text-[10px] text-ink-muted flex items-center gap-1.5">
                        <span>{reasonLabel}</span>
                        <span>·</span>
                        <span className="tabular-nums">
                          {tr(`${snap.charCount} 字符`, `${snap.charCount} chars`)}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteDocumentSnapshot(snap.id);
                        reload();
                      }}
                      title={tr('删除此快照', 'Delete snapshot')}
                      aria-label={tr('删除此快照', 'Delete snapshot')}
                      className="opacity-0 group-hover:opacity-100 p-1 rounded text-ink-muted hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {/* Right Diff Preview */}
          <div className="flex-1 min-w-0 flex flex-col bg-canvas">
            {selectedSnap && lineDiff ? (
              <>
                <div className="px-4 py-2 border-b border-hairline bg-surface/60 flex flex-wrap items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <div
                      role="tablist"
                      aria-label={tr('历史快照查看模式', 'Snapshot view mode')}
                      className="inline-flex items-center rounded-lg border border-hairline bg-canvas p-0.5 text-[11px]"
                    >
                      {(
                        [
                          { id: 'diff', label: tr('差异对比', 'Diff') },
                          { id: 'changes', label: tr('仅看改动', 'Changes Only') },
                          { id: 'raw', label: tr('快照全文', 'Raw Text') },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={viewMode === tab.id}
                          onClick={() => setViewMode(tab.id)}
                          className={`px-2 py-0.5 rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                            viewMode === tab.id
                              ? 'bg-subtle text-ink font-medium'
                              : 'text-ink-muted hover:text-ink'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>

                    <div className="text-xs text-ink-secondary flex items-center gap-2 tabular-nums">
                      <span className="text-emerald-600 dark:text-emerald-400 font-mono">
                        +{lineDiff.addedCount}
                      </span>
                      <span className="text-rose-600 dark:text-rose-400 font-mono">
                        -{lineDiff.removedCount}
                      </span>
                      {lineDiff.addedCount === 0 && lineDiff.removedCount === 0 && (
                        <span className="text-[11px] text-ink-muted">
                          {tr('与当前版本完全一致', 'Identical to current')}
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      recordDocumentSnapshot({
                        docId: doc.id,
                        filePath: doc.filePath,
                        title: doc.title,
                        docKind,
                        content: doc.content,
                        reason: 'before-restore',
                      });
                      onRestoreContent(doc.id, selectedSnap.content, selectedSnap.createdAt);
                      onClose();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent text-accent-fg text-xs font-medium hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{tr('恢复到此版本', 'Restore This Version')}</span>
                  </button>
                </div>

                {viewMode === 'raw' ? (
                  <pre className="flex-1 overflow-y-auto p-4 font-mono text-xs leading-relaxed text-ink whitespace-pre-wrap break-words">
                    {selectedSnap.content}
                  </pre>
                ) : displayedDiffLines.length === 0 ? (
                  <div className="flex-1 flex items-center justify-center text-xs text-ink-muted">
                    {tr('此快照与当前内容没有差异', 'No differences from current version')}
                  </div>
                ) : (
                  <div className="flex-1 overflow-y-auto p-3 font-mono text-xs leading-relaxed">
                    {displayedDiffLines.slice(0, 1500).map((line, i) => (
                      <div
                        key={i}
                        className={`flex items-start gap-2 px-2 py-0.5 rounded-[3px] whitespace-pre-wrap break-all ${
                          line.kind === 'add'
                            ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                            : line.kind === 'remove'
                              ? 'bg-rose-500/12 text-rose-700 dark:text-rose-300'
                              : 'text-ink-secondary'
                        }`}
                      >
                        <span className="w-7 text-right text-[10px] opacity-45 select-none shrink-0 tabular-nums">
                          {line.oldLineNumber ?? ''}
                        </span>
                        <span className="w-7 text-right text-[10px] opacity-45 select-none shrink-0 tabular-nums">
                          {line.newLineNumber ?? ''}
                        </span>
                        <span className="w-3 select-none opacity-70 shrink-0">
                          {line.kind === 'add' ? '+' : line.kind === 'remove' ? '-' : ' '}
                        </span>
                        <span className="flex-1 min-w-0">{line.text || ' '}</span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center text-xs text-ink-muted">
                {tr('选择左侧时间节点以对比差异并恢复', 'Select a snapshot on the left to compare & restore')}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default HistoryModal;

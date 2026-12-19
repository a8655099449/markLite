import React, { useEffect, useMemo, useState } from 'react';
import { Camera, Clock, History, RotateCcw, Trash2, X } from './ThemedIcons';
import type { MarkdownDocument } from '../types/editor';
import { getDocumentKind } from '../utils/docType';
import {
  clearDocumentSnapshots,
  deleteDocumentSnapshot,
  listDocumentSnapshots,
  recordDocumentSnapshot,
  type DocumentSnapshot,
} from '../utils/localHistory';
import { computeLcsLineDiff } from '../utils/diffEngine';

interface HistoryModalProps {
  open: boolean;
  doc: MarkdownDocument | null;
  onClose: () => void;
  onRestoreContent: (docId: string, content: string, snapshotTime: number) => void;
}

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
  const [snapshots, setSnapshots] = useState<DocumentSnapshot[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'diff' | 'raw'>('diff');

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

  const diffStats = useMemo(() => {
    if (!selectedSnap || !doc) return null;
    return computeLcsLineDiff(selectedSnap.content, doc.content, { contextLines: 2, maxLines: 500 });
  }, [doc, selectedSnap]);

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
      aria-label="本地历史快照"
      onClick={onClose}
      className="no-print fixed inset-0 z-50 bg-black/35 backdrop-blur-[1px] flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl h-[74vh] max-h-[620px] rounded-2xl border border-hairline bg-surface shadow-2xl overflow-hidden flex flex-col"
      >
        <div className="px-4 py-3 border-b border-hairline flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <History className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-ink truncate">
              本地历史快照 · {doc.title || '无标题'}
            </h2>
            <span className="text-[11px] text-ink-muted shrink-0">
              （最多保留 20 份）
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleManualSnapshot}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-hairline bg-canvas text-xs text-ink-secondary hover:text-ink hover:bg-subtle transition-colors cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" aria-hidden="true" />
              <span>立即存快照</span>
            </button>
            {snapshots.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  clearDocumentSnapshots(doc.id, doc.filePath);
                  reload();
                }}
                className="px-2 py-1 rounded-lg text-xs text-ink-muted hover:text-rose-600 hover:bg-subtle transition-colors cursor-pointer"
              >
                清空
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭历史快照窗口"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-ink-muted hover:text-ink hover:bg-subtle cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 flex">
          {/* Left Timeline */}
          <div className="w-56 sm:w-64 shrink-0 border-r border-hairline overflow-y-auto p-2 space-y-1 bg-canvas/35">
            {snapshots.length === 0 ? (
              <div className="px-3 py-10 text-center text-xs text-ink-muted leading-relaxed">
                暂无历史快照。保存文档时会自动记录，也可以点击右上角「立即存快照」。
              </div>
            ) : (
              snapshots.map((snap) => {
                const active = selectedSnap?.id === snap.id;
                const reasonLabel =
                  snap.reason === 'manual'
                    ? '手动快照'
                    : snap.reason === 'before-restore'
                      ? '恢复前备份'
                      : '保存节点';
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
                        <span className="truncate">{formatTime(snap.createdAt)}</span>
                      </div>
                      <div className="mt-0.5 text-[10px] text-ink-muted flex items-center gap-1.5">
                        <span>{reasonLabel}</span>
                        <span>·</span>
                        <span>{snap.charCount} 字符</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteDocumentSnapshot(snap.id);
                        reload();
                      }}
                      title="删除此快照"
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
            {selectedSnap && diffStats ? (
              <>
                <div className="px-4 py-2.5 border-b border-hairline bg-surface/60 flex items-center justify-between gap-2 shrink-0">
                  <div className="text-xs text-ink-secondary flex items-center gap-2 min-w-0">
                    <div className="flex items-center p-0.5 rounded-lg bg-subtle border border-hairline shrink-0">
                      <button
                        type="button"
                        onClick={() => setViewMode('diff')}
                        className={`px-2 py-0.5 rounded text-[11px] transition-colors cursor-pointer ${
                          viewMode === 'diff'
                            ? 'bg-surface text-ink font-semibold'
                            : 'text-ink-muted hover:text-ink'
                        }`}
                      >
                        差异对比
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode('raw')}
                        className={`px-2 py-0.5 rounded text-[11px] transition-colors cursor-pointer ${
                          viewMode === 'raw'
                            ? 'bg-surface text-ink font-semibold'
                            : 'text-ink-muted hover:text-ink'
                        }`}
                      >
                        快照原文
                      </button>
                    </div>
                    <span className="text-emerald-600 dark:text-emerald-400 font-code shrink-0">
                      +{diffStats.added}
                    </span>
                    <span className="text-rose-600 dark:text-rose-400 font-code shrink-0">
                      -{diffStats.removed}
                    </span>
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
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent text-white text-xs font-medium hover:opacity-90 transition-opacity cursor-pointer shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>恢复到此版本</span>
                  </button>
                </div>

                {viewMode === 'raw' ? (
                  <pre className="flex-1 overflow-y-auto p-4 font-code text-xs leading-relaxed text-ink whitespace-pre-wrap break-all">
                    {selectedSnap.content}
                  </pre>
                ) : diffStats.lines.length === 0 ? (
                  <div className="flex-1 flex items-center justify-center text-xs text-ink-muted">
                    此快照与当前文档内容完全一致，无行级差异。
                  </div>
                ) : (
                  <div className="flex-1 overflow-y-auto p-3 font-code text-xs leading-relaxed">
                    {diffStats.lines.map((line, i) => (
                      <div
                        key={i}
                        className={`flex items-start gap-2 px-2 py-0.5 rounded-[3px] whitespace-pre-wrap break-all ${
                          line.kind === 'add'
                            ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                            : line.kind === 'remove'
                              ? 'bg-rose-500/12 text-rose-700 dark:text-rose-300'
                              : line.kind === 'hunk'
                                ? 'bg-subtle/60 text-ink-muted justify-center my-1 select-none'
                                : 'text-ink-secondary'
                        }`}
                      >
                        {line.kind === 'hunk' ? (
                          <span>··· 省略相同上下文 ···</span>
                        ) : (
                          <>
                            <span className="w-8 shrink-0 text-right text-[10px] opacity-45 select-none tabular-nums">
                              {line.oldLineNo ?? ''}
                            </span>
                            <span className="w-8 shrink-0 text-right text-[10px] opacity-45 select-none tabular-nums">
                              {line.newLineNo ?? ''}
                            </span>
                            <span className="w-3 shrink-0 select-none opacity-70">
                              {line.kind === 'add' ? '+' : line.kind === 'remove' ? '-' : ' '}
                            </span>
                            <span className="min-w-0 flex-1">{line.text || ' '}</span>
                          </>
                        )}
                      </div>
                    ))}
                    {diffStats.truncated && (
                      <div className="mt-2 text-center text-[11px] text-ink-muted">
                        差异行数过多，已截断显示前部分改动。
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center text-xs text-ink-muted">
                选择左侧时间节点以对比差异并恢复
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

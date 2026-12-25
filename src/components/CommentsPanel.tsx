import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  MessageSquare,
  RotateCcw,
  Send,
  Trash2,
  X,
} from './ThemedIcons';
import { useI18n } from '../i18n';
import {
  formatCommentsReviewChecklist,
  type MarkdownCommentThread,
} from '../utils/markdownComments';

interface CommentsPanelProps {
  open: boolean;
  threads: MarkdownCommentThread[];
  activeCommentId?: string | null;
  docTitle?: string;
  readOnly?: boolean;
  onSelectThread: (threadId: string) => void;
  onReplyThread: (threadId: string, content: string) => void;
  onToggleThreadStatus: (threadId: string, nextStatus: 'open' | 'resolved') => void;
  onDeleteThread: (threadId: string) => void;
  onCopyChecklist?: (markdown: string) => void;
  onClose: () => void;
}

type CommentFilterTab = 'open' | 'all' | 'resolved';

function formatShortTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}`;
}

export const CommentsPanel: React.FC<CommentsPanelProps> = React.memo(({
  open,
  threads,
  activeCommentId,
  docTitle,
  readOnly = false,
  onSelectThread,
  onReplyThread,
  onToggleThreadStatus,
  onDeleteThread,
  onCopyChecklist,
  onClose,
}) => {
  const { tr } = useI18n();
  const [filter, setFilter] = useState<CommentFilterTab>('all');
  const [replyingId, setReplyingId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [copiedChecklist, setCopiedChecklist] = useState(false);
  const replyInputRef = useRef<HTMLInputElement>(null);

  const openCount = useMemo(
    () => threads.filter((t) => t.status === 'open').length,
    [threads]
  );
  const resolvedCount = threads.length - openCount;

  const visibleThreads = useMemo(() => {
    if (filter === 'open') return threads.filter((t) => t.status === 'open');
    if (filter === 'resolved') return threads.filter((t) => t.status === 'resolved');
    return threads;
  }, [filter, threads]);

  if (!open) return null;

  const handleCopyChecklist = async () => {
    const onlyOpen = filter === 'open' || (filter === 'all' && openCount > 0);
    const md = formatCommentsReviewChecklist(threads, docTitle, onlyOpen);
    if (!md) return;
    if (onCopyChecklist) {
      onCopyChecklist(md);
    } else {
      try {
        await navigator.clipboard.writeText(md);
      } catch {
        return;
      }
    }
    setCopiedChecklist(true);
    setTimeout(() => setCopiedChecklist(false), 1600);
  };

  const handleStartReply = (threadId: string) => {
    setReplyingId(threadId);
    setReplyDraft('');
    requestAnimationFrame(() => {
      replyInputRef.current?.focus();
    });
  };

  const handleSubmitReply = (threadId: string) => {
    const trimmed = replyDraft.trim();
    if (!trimmed) return;
    onReplyThread(threadId, trimmed);
    setReplyDraft('');
    setReplyingId(null);
  };

  return (
    <aside
      aria-label={tr('文档批注面板', 'Document comments panel')}
      className="no-print w-72 xl:w-80 shrink-0 h-full border-l border-hairline bg-surface/95 flex flex-col select-none z-10"
    >
      {/* Header */}
      <div className="h-9 px-2.5 border-b border-hairline/80 flex items-center justify-between gap-1.5 shrink-0">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink min-w-0">
          <MessageSquare className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
          <span className="truncate">{tr('文档批注', 'Comments')}</span>
          {threads.length > 0 && (
            <span className="px-1.5 py-0.2 rounded-full bg-subtle text-[10px] text-ink-muted font-normal tabular-nums">
              {openCount > 0 ? `${openCount}/${threads.length}` : threads.length}
            </span>
          )}
        </span>

        <div className="flex items-center gap-1 shrink-0">
          {threads.length > 0 && (
            <button
              type="button"
              onClick={() => void handleCopyChecklist()}
              title={tr(
                '复制批注清单（可直接发给同事或 AI 按条修改）',
                'Copy comments as a Markdown review checklist'
              )}
              className="h-6 px-1.5 rounded text-[11px] inline-flex items-center gap-1 text-ink-secondary hover:text-ink hover:bg-subtle transition-colors cursor-pointer"
            >
              {copiedChecklist ? (
                <>
                  <Check className="w-3 h-3 text-emerald-600" aria-hidden="true" />
                  <span>{tr('已复制', 'Copied')}</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" aria-hidden="true" />
                  <span>{tr('清单', 'Copy')}</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            title={tr('收起批注面板', 'Collapse comments panel')}
            aria-label={tr('收起批注面板', 'Collapse comments panel')}
            className="w-5 h-5 rounded flex items-center justify-center text-ink-muted hover:text-ink hover:bg-subtle transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Filter Tabs */}
      {threads.length > 0 && (
        <div className="px-2.5 py-1.5 border-b border-hairline/60 shrink-0">
          <div
            role="tablist"
            aria-label={tr('批注状态筛选', 'Filter comments by status')}
            className="grid grid-cols-3 gap-0.5 p-0.5 rounded-md bg-subtle border border-hairline/70 text-[11px]"
          >
            {(
              [
                { id: 'all', label: tr('全部', 'All'), count: threads.length },
                { id: 'open', label: tr('待处理', 'Open'), count: openCount },
                { id: 'resolved', label: tr('已解决', 'Resolved'), count: resolvedCount },
              ] as const
            ).map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(tab.id)}
                  className={`py-0.5 px-1.5 rounded text-center transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-surface text-ink font-medium shadow-2xs'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {tab.label}
                  <span className="ml-0.5 text-[10px] opacity-75 tabular-nums">
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Thread List */}
      <div className="flex-1 overflow-y-auto px-2.5 py-2.5 space-y-2.5">
        {threads.length === 0 ? (
          <div className="px-2 py-8 text-center space-y-2.5">
            <div className="w-9 h-9 mx-auto rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <MessageSquare className="w-4 h-4" aria-hidden="true" />
            </div>
            <p className="text-xs font-medium text-ink">
              {tr('当前文档暂无批注', 'No comments yet')}
            </p>
            <p className="text-[11px] text-ink-muted leading-relaxed">
              {tr(
                '在「直接预览」或「双屏预览」中划选任意正文，点击浮动栏里的「评论」即可添加批注。',
                'Select any text in Preview or Split Preview and click Comment in the floating toolbar.'
              )}
            </p>
            <p className="text-[10px] text-ink-muted/80 leading-relaxed pt-1 border-t border-hairline/60">
              {tr(
                '批注以内嵌 HTML 注释保存在当前 .md 单文件中，在 GitHub / Typora / VS Code 打开时自动隐藏、零侵入。',
                'Saved inside this single .md file as standard HTML comments — cleanly hidden in GitHub, Typora, and VS Code.'
              )}
            </p>
          </div>
        ) : visibleThreads.length === 0 ? (
          <div className="px-2 py-8 text-center text-[11px] text-ink-muted">
            {filter === 'open'
              ? tr('所有批注都已解决', 'All comments have been resolved')
              : tr('暂无已解决的批注', 'No resolved comments yet')}
          </div>
        ) : (
          visibleThreads.map((thread) => {
            const isActive = Boolean(activeCommentId && activeCommentId === thread.id);
            const isResolved = thread.status === 'resolved';
            const isReplying = replyingId === thread.id;

            return (
              <div
                key={thread.id}
                data-comment-card-id={thread.id}
                className={`rounded-xl border p-2.5 transition-colors space-y-2 ${
                  isActive
                    ? 'border-amber-500/70 bg-amber-500/[0.06] shadow-2xs'
                    : isResolved
                      ? 'border-hairline/70 bg-subtle/35 opacity-80 hover:opacity-100'
                      : 'border-hairline bg-canvas/70 hover:border-strong'
                }`}
              >
                {/* Card Header: #id + status + quick actions */}
                <div className="flex items-center justify-between gap-1.5">
                  <button
                    type="button"
                    onClick={() => onSelectThread(thread.id)}
                    className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer min-w-0"
                    title={tr('定位到正文批注位置', 'Jump to highlighted text')}
                  >
                    <span className="font-code text-[10px] px-1.5 py-0.2 rounded bg-subtle border border-hairline text-ink-secondary">
                      #{thread.id}
                    </span>
                    <span
                      className={`text-[10px] font-medium px-1.5 py-0.2 rounded-full ${
                        isResolved
                          ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
                          : 'bg-amber-500/14 text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {isResolved ? tr('已解决', 'Resolved') : tr('待处理', 'Open')}
                    </span>
                  </button>

                  {!readOnly && (
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          onToggleThreadStatus(
                            thread.id,
                            isResolved ? 'open' : 'resolved'
                          )
                        }
                        title={
                          isResolved
                            ? tr('重新打开批注', 'Reopen comment')
                            : tr('标记为已解决', 'Mark as resolved')
                        }
                        aria-label={
                          isResolved
                            ? tr('重新打开批注', 'Reopen comment')
                            : tr('标记为已解决', 'Mark as resolved')
                        }
                        className="w-6 h-6 rounded-md flex items-center justify-center text-ink-muted hover:text-emerald-600 hover:bg-subtle transition-colors cursor-pointer"
                      >
                        {isResolved ? (
                          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteThread(thread.id)}
                        title={tr('删除批注并移除正文标记', 'Delete comment and unwrap highlight')}
                        aria-label={tr('删除批注', 'Delete comment')}
                        className="w-6 h-6 rounded-md flex items-center justify-center text-ink-muted hover:text-rose-600 hover:bg-subtle transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Quoted Anchor Snippet */}
                {thread.quote && (
                  <button
                    type="button"
                    onClick={() => onSelectThread(thread.id)}
                    title={tr('点击定位到正文选中片段', 'Click to scroll to quote')}
                    className="w-full text-left border-l-2 border-amber-500/70 bg-subtle/75 hover:bg-subtle rounded-r-md px-2 py-1 text-[11px] text-ink-secondary line-clamp-2 leading-snug transition-colors cursor-pointer"
                  >
                    {thread.quote}
                  </button>
                )}

                {/* Entries */}
                <div className="space-y-1.5">
                  {thread.entries.map((entry, idx) => (
                    <div
                      key={entry.id}
                      className={
                        idx > 0
                          ? 'pt-1.5 border-t border-hairline/60 space-y-0.5'
                          : 'space-y-0.5'
                      }
                    >
                      <div className="flex items-center justify-between gap-2 text-[10px] text-ink-muted">
                        <span className="font-medium text-ink-secondary truncate">
                          {entry.author}
                        </span>
                        <span className="tabular-nums shrink-0">
                          {formatShortTimestamp(entry.createdAt)}
                        </span>
                      </div>
                      <p className="text-xs text-ink leading-relaxed whitespace-pre-wrap break-words select-text">
                        {entry.content}
                      </p>
                    </div>
                  ))}
                </div>

                {/* Reply Footer */}
                {!readOnly && (
                  <div className="pt-1 border-t border-hairline/50">
                    {isReplying ? (
                      <div className="flex items-center gap-1">
                        <input
                          ref={replyInputRef}
                          type="text"
                          value={replyDraft}
                          onChange={(e) => setReplyDraft(e.target.value)}
                          placeholder={tr('回复批注，Enter 发送…', 'Reply, press Enter...')}
                          aria-label={tr('回复批注', 'Reply to comment')}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                              e.preventDefault();
                              handleSubmitReply(thread.id);
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              setReplyingId(null);
                              setReplyDraft('');
                            }
                          }}
                          className="flex-1 min-w-0 h-7 px-2 rounded-md border border-hairline bg-surface text-xs text-ink focus:outline-none focus:border-accent select-text"
                        />
                        <button
                          type="button"
                          onClick={() => handleSubmitReply(thread.id)}
                          disabled={!replyDraft.trim()}
                          aria-label={tr('发送回复', 'Send reply')}
                          className="w-7 h-7 rounded-md flex items-center justify-center bg-accent text-accent-fg disabled:opacity-40 cursor-pointer shrink-0"
                        >
                          <Send className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleStartReply(thread.id)}
                        className="text-[11px] text-ink-muted hover:text-accent transition-colors cursor-pointer"
                      >
                        {tr('回复…', 'Reply...')}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
});
CommentsPanel.displayName = 'CommentsPanel';

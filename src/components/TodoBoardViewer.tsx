import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Code2,
  FileText,
  Image,
  Plus,
  Search,
  Trash2,
  X,
} from './ThemedIcons';
import {
  computeTodoStats,
  createTodoCard,
  createTodoId,
  filterTodoCards,
  parseTodoJson,
  serializeTodoBoard,
  TODO_PRIORITY_META,
  TODO_STATUS_META,
  todoBoardToMarkdown,
  type TodoBoardDocument,
  type TodoCard,
  type TodoCardImage,
  type TodoCardPriority,
  type TodoCardStatus,
} from '../utils/todoCodec';
import { compressImageFile } from '../utils/imageStore';

export interface TodoBoardViewerProps {
  docId: string;
  title: string;
  content: string;
  readOnly?: boolean;
  onChange: (nextJsonContent: string) => void;
  onSwitchToSource?: () => void;
  onConvertToMarkdown?: (markdown: string, suggestedTitle: string) => void;
  onNotify?: (message: string) => void;
}

type TodoLayoutMode = 'board' | 'list';

function nextStatusOf(status: TodoCardStatus): TodoCardStatus {
  if (status === 'todo') return 'doing';
  if (status === 'doing') return 'done';
  return 'todo';
}

function priorityTextClass(priority: TodoCardPriority): string {
  if (priority === 'high') return 'text-red-600 dark:text-red-400 font-medium';
  if (priority === 'medium') return 'text-amber-600 dark:text-amber-400';
  return 'text-ink-muted';
}

export const TodoBoardViewer: React.FC<TodoBoardViewerProps> = React.memo(
  ({
    title,
    content,
    readOnly = false,
    onChange,
    onSwitchToSource,
    onConvertToMarkdown,
    onNotify,
  }) => {
    const parsed = useMemo(() => parseTodoJson(content, title || '待办看板'), [content, title]);
    const board = parsed.board;
    const stats = useMemo(() => computeTodoStats(board.cards), [board.cards]);

    const [layoutMode, setLayoutMode] = useState<TodoLayoutMode>('board');
    const [statusFilter, setStatusFilter] = useState<TodoCardStatus | 'all'>('all');
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
    const [quickDrafts, setQuickDrafts] = useState<Record<TodoCardStatus, string>>({
      todo: '',
      doing: '',
      done: '',
    });
    const [draggingCardId, setDraggingCardId] = useState<string | null>(null);
    const [dragOverColumn, setDragOverColumn] = useState<TodoCardStatus | null>(null);
    const [lightboxImage, setLightboxImage] = useState<TodoCardImage | null>(null);
    const [newSubtaskText, setNewSubtaskText] = useState('');
    const [tagInput, setTagInput] = useState('');
    const [uploadingImages, setUploadingImages] = useState(false);

    const imageInputRef = useRef<HTMLInputElement>(null);

    const commitBoard = useCallback(
      (updater: (prev: TodoBoardDocument) => TodoBoardDocument) => {
        if (readOnly) return;
        const next = updater(board);
        onChange(
          serializeTodoBoard({
            ...next,
            updatedAt: Date.now(),
          })
        );
      },
      [board, onChange, readOnly]
    );

    const selectedCard = useMemo(
      () => board.cards.find((c) => c.id === selectedCardId) || null,
      [board.cards, selectedCardId]
    );

    const visibleCards = useMemo(
      () =>
        filterTodoCards(board.cards, {
          status: layoutMode === 'list' ? statusFilter : 'all',
          query: searchQuery,
        }),
      [board.cards, layoutMode, searchQuery, statusFilter]
    );

    const handleQuickAdd = useCallback(
      (status: TodoCardStatus, explicitTitle?: string) => {
        const draft = (explicitTitle ?? quickDrafts[status]).trim();
        if (!draft) return;
        const card = createTodoCard({ title: draft, status });
        commitBoard((prev) => ({
          ...prev,
          cards: [card, ...prev.cards],
        }));
        setQuickDrafts((prev) => ({ ...prev, [status]: '' }));
        setSelectedCardId(card.id);
      },
      [commitBoard, quickDrafts]
    );

    const handleCreateEmptyCard = useCallback(() => {
      const targetStatus: TodoCardStatus =
        layoutMode === 'list' && statusFilter !== 'all' ? statusFilter : 'todo';
      const card = createTodoCard({ title: '新待办卡片', status: targetStatus });
      commitBoard((prev) => ({
        ...prev,
        cards: [card, ...prev.cards],
      }));
      setSelectedCardId(card.id);
    }, [commitBoard, layoutMode, statusFilter]);

    const handleUpdateCard = useCallback(
      (cardId: string, patch: Partial<TodoCard>) => {
        commitBoard((prev) => ({
          ...prev,
          cards: prev.cards.map((c) =>
            c.id === cardId ? { ...c, ...patch, updatedAt: Date.now() } : c
          ),
        }));
      },
      [commitBoard]
    );

    const handleDeleteCard = useCallback(
      (cardId: string) => {
        commitBoard((prev) => ({
          ...prev,
          cards: prev.cards.filter((c) => c.id !== cardId),
        }));
        if (selectedCardId === cardId) {
          setSelectedCardId(null);
        }
        onNotify?.('已删除待办卡片');
      },
      [commitBoard, onNotify, selectedCardId]
    );

    const handleToggleCardDone = useCallback(
      (card: TodoCard) => {
        const nextStatus: TodoCardStatus = card.status === 'done' ? 'todo' : 'done';
        handleUpdateCard(card.id, { status: nextStatus });
      },
      [handleUpdateCard]
    );

    const attachImagesToCard = useCallback(
      async (cardId: string, files: File[]) => {
        const imageFiles = files.filter((f) => f.type.startsWith('image/'));
        if (imageFiles.length === 0) return;
        setUploadingImages(true);
        try {
          const added: TodoCardImage[] = [];
          for (const file of imageFiles) {
            const compressed = await compressImageFile(file);
            added.push({
              id: createTodoId('img'),
              src: compressed.dataUrl,
              alt: compressed.altText || file.name.replace(/\.[^.]+$/, ''),
              name: file.name,
            });
          }
          if (added.length > 0) {
            commitBoard((prev) => ({
              ...prev,
              cards: prev.cards.map((c) =>
                c.id === cardId
                  ? { ...c, images: [...c.images, ...added], updatedAt: Date.now() }
                  : c
              ),
            }));
            onNotify?.(`已插入 ${added.length} 张图片到待办卡片`);
          }
        } catch {
          onNotify?.('图片处理失败，请重试');
        } finally {
          setUploadingImages(false);
        }
      },
      [commitBoard, onNotify]
    );

    const handleEditorPaste = useCallback(
      (e: React.ClipboardEvent) => {
        if (!selectedCard || readOnly) return;
        const files = Array.from(e.clipboardData?.files || []).filter((f) =>
          f.type.startsWith('image/')
        );
        if (files.length === 0) return;
        e.preventDefault();
        e.stopPropagation();
        void attachImagesToCard(selectedCard.id, files);
      },
      [attachImagesToCard, readOnly, selectedCard]
    );

    const handleAddSubtask = useCallback(() => {
      if (!selectedCard) return;
      const text = newSubtaskText.trim();
      if (!text) return;
      handleUpdateCard(selectedCard.id, {
        checklist: [
          ...selectedCard.checklist,
          { id: createTodoId('chk'), text, done: false },
        ],
      });
      setNewSubtaskText('');
    }, [handleUpdateCard, newSubtaskText, selectedCard]);

    const handleAddTag = useCallback(() => {
      if (!selectedCard) return;
      const clean = tagInput.trim().replace(/^#/, '');
      if (!clean || selectedCard.tags.includes(clean)) {
        setTagInput('');
        return;
      }
      handleUpdateCard(selectedCard.id, {
        tags: [...selectedCard.tags, clean],
      });
      setTagInput('');
    }, [handleUpdateCard, selectedCard, tagInput]);

    const renderCardItem = (card: TodoCard) => {
      const isSelected = selectedCardId === card.id;
      const doneSubtasks = card.checklist.filter((i) => i.done).length;
      const isDone = card.status === 'done';

      return (
        <article
          key={card.id}
          draggable={!readOnly}
          onDragStart={(e) => {
            setDraggingCardId(card.id);
            e.dataTransfer.setData('text/plain', card.id);
            e.dataTransfer.effectAllowed = 'move';
          }}
          onDragEnd={() => {
            setDraggingCardId(null);
            setDragOverColumn(null);
          }}
          onClick={() => setSelectedCardId(card.id)}
          className={`group rounded-lg border bg-surface p-3.5 transition-colors cursor-pointer ${
            isSelected
              ? 'border-accent ring-1 ring-accent/25'
              : 'border-hairline hover:border-ink-muted/40'
          } ${draggingCardId === card.id ? 'opacity-50' : ''}`}
        >
          {/* Card Header */}
          <div className="flex items-start gap-2.5">
            <button
              type="button"
              disabled={readOnly}
              onClick={(e) => {
                e.stopPropagation();
                handleToggleCardDone(card);
              }}
              aria-label={isDone ? `标记「${card.title}」为未完成` : `完成「${card.title}」`}
              className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors cursor-pointer ${
                isDone
                  ? 'bg-accent border-accent text-white'
                  : 'border-ink-muted/50 hover:border-accent text-transparent'
              }`}
            >
              <Check className="w-3 h-3" aria-hidden="true" />
            </button>

            <div className="min-w-0 flex-1">
              <h3
                className={`text-sm font-medium leading-snug break-words ${
                  isDone ? 'line-through text-ink-muted' : 'text-ink'
                }`}
              >
                {card.title}
              </h3>

              {/* Clean unboxed typographic metadata */}
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-ink-muted tabular-nums">
                <span className={priorityTextClass(card.priority)}>
                  {TODO_PRIORITY_META[card.priority].label}
                </span>
                {card.dueDate && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>截止 {card.dueDate}</span>
                  </>
                )}
                {card.checklist.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      清单 {doneSubtasks}/{card.checklist.length}
                    </span>
                  </>
                )}
                {card.tags.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="truncate max-w-[160px]">
                      {card.tags.map((t) => `#${t}`).join(' ')}
                    </span>
                  </>
                )}
              </div>
            </div>

            {!readOnly && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleUpdateCard(card.id, { status: nextStatusOf(card.status) });
                }}
                title={`流转状态到「${
                  TODO_STATUS_META.find((s) => s.id === nextStatusOf(card.status))?.label
                }」`}
                aria-label={`流转「${card.title}」状态`}
                className="opacity-0 group-hover:opacity-100 focus:opacity-100 px-1.5 py-0.5 rounded text-[11px] text-ink-muted hover:text-ink hover:bg-subtle transition-opacity shrink-0 cursor-pointer"
              >
                {card.status === 'todo' ? '开始' : card.status === 'doing' ? '完成' : '重开'}
              </button>
            )}
          </div>

          {/* Description */}
          {card.description.trim() && (
            <p className="mt-2 pl-6.5 text-xs text-ink-secondary leading-relaxed line-clamp-3 whitespace-pre-wrap break-words">
              {card.description}
            </p>
          )}

          {/* Embedded Image Gallery */}
          {card.images.length > 0 && (
            <div className="mt-2.5 pl-6.5 grid grid-cols-2 gap-1.5">
              {card.images.slice(0, 4).map((img, idx) => (
                <button
                  key={img.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setLightboxImage(img);
                  }}
                  aria-label={`查看图片 ${img.alt || img.name || idx + 1}`}
                  className="relative aspect-[16/10] rounded-md overflow-hidden border border-hairline bg-subtle cursor-pointer group/img"
                >
                  <img
                    src={img.src}
                    alt={img.alt || img.name || '待办附图'}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover transition-transform duration-150 group-hover/img:scale-[1.02]"
                  />
                  {idx === 3 && card.images.length > 4 && (
                    <span className="absolute inset-0 bg-black/55 text-white text-xs font-medium flex items-center justify-center tabular-nums">
                      +{card.images.length - 4}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}

          {/* Compact checklist progress bar */}
          {card.checklist.length > 0 && (
            <div className="mt-2.5 pl-6.5 flex items-center gap-2">
              <div className="flex-1 h-1 rounded-full bg-subtle overflow-hidden">
                <div
                  className="h-full bg-accent transition-[width] duration-150"
                  style={{
                    width: `${Math.round((doneSubtasks / card.checklist.length) * 100)}%`,
                  }}
                />
              </div>
            </div>
          )}
        </article>
      );
    };

    return (
      <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-canvas text-ink">
        {/* Top Workspace Control Bar */}
        <div className="px-6 py-3.5 border-b border-hairline bg-surface/60 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="min-w-[260px] flex-1">
            <div className="flex items-center gap-3 min-w-0">
              <input
                type="text"
                aria-label="待办看板标题"
                value={board.title}
                disabled={readOnly}
                onChange={(e) =>
                  commitBoard((prev) => ({ ...prev, title: e.target.value }))
                }
                className="text-base font-semibold text-ink bg-transparent border-none focus:outline-none focus:ring-1 focus:ring-accent/40 rounded px-1 -ml-1 min-w-[120px] max-w-[280px] truncate"
              />
              <span className="text-xs text-ink-muted tabular-nums whitespace-nowrap">
                已完成 {stats.done}/{stats.total} · {stats.completionPercent}%
              </span>
            </div>
            <input
              type="text"
              aria-label="待办看板简介"
              value={board.description}
              disabled={readOnly}
              placeholder="添加看板说明（自动保存为 .todo JSON）..."
              onChange={(e) =>
                commitBoard((prev) => ({ ...prev, description: e.target.value }))
              }
              className="mt-0.5 w-full text-xs text-ink-muted bg-transparent border-none focus:outline-none focus:text-ink px-1 -ml-1"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Search */}
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索卡片..."
                aria-label="搜索待办卡片"
                className="h-8 w-40 pl-8 pr-2.5 rounded-lg border border-hairline bg-canvas text-xs text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent"
              />
            </div>

            {/* Layout Switcher */}
            <div
              role="group"
              aria-label="待办布局切换"
              className="flex items-center gap-0.5 p-0.5 rounded-lg bg-subtle border border-hairline"
            >
              <button
                type="button"
                aria-pressed={layoutMode === 'board'}
                onClick={() => setLayoutMode('board')}
                className={`h-7 px-2.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  layoutMode === 'board'
                    ? 'bg-surface text-ink shadow-2xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                看板
              </button>
              <button
                type="button"
                aria-pressed={layoutMode === 'list'}
                onClick={() => setLayoutMode('list')}
                className={`h-7 px-2.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  layoutMode === 'list'
                    ? 'bg-surface text-ink shadow-2xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                列表
              </button>
            </div>

            {onConvertToMarkdown && (
              <button
                type="button"
                onClick={() =>
                  onConvertToMarkdown(
                    todoBoardToMarkdown(board),
                    `${board.title || '待办看板'} (Markdown)`
                  )
                }
                className="h-8 px-2.5 rounded-lg border border-hairline bg-surface hover:bg-subtle text-xs text-ink inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                <span>导出 Markdown</span>
              </button>
            )}

            {!readOnly && (
              <button
                type="button"
                onClick={handleCreateEmptyCard}
                className="h-8 px-3 rounded-lg bg-accent text-white hover:opacity-90 text-xs font-medium inline-flex items-center gap-1.5 transition-opacity cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>新建待办</span>
              </button>
            )}
          </div>
        </div>

        {/* JSON Parse Error Banner (non-destructive) */}
        {parsed.parseError && (
          <div className="mx-6 mt-4 px-4 py-2.5 rounded-lg border border-red-500/30 bg-red-500/5 flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 text-red-600 dark:text-red-400 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="truncate">
                当前 .todo JSON 语法不完整：{parsed.parseError}
              </span>
            </div>
            {onSwitchToSource && (
              <button
                type="button"
                onClick={onSwitchToSource}
                className="px-2.5 py-1 rounded-md border border-hairline bg-surface text-ink hover:bg-subtle inline-flex items-center gap-1 shrink-0 cursor-pointer"
              >
                <Code2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>切到源码修复</span>
              </button>
            )}
          </div>
        )}

        {/* Main Content Area + Right Inspector Drawer */}
        <div className="flex-1 min-w-0 min-h-0 flex overflow-hidden">
          <div className="flex-1 min-w-0 min-h-0 overflow-auto p-6">
            {layoutMode === 'board' ? (
              <div className="grid grid-cols-[repeat(auto-fit,minmax(250px,1fr))] gap-4 items-start max-w-6xl mx-auto">
                {TODO_STATUS_META.map((col) => {
                  const colCards = visibleCards.filter((c) => c.status === col.id);
                  const isDropActive = dragOverColumn === col.id;
                  return (
                    <section
                      key={col.id}
                      aria-label={`${col.label}列表`}
                      onDragOver={(e) => {
                        if (readOnly) return;
                        e.preventDefault();
                        if (dragOverColumn !== col.id) setDragOverColumn(col.id);
                      }}
                      onDragLeave={() => {
                        if (dragOverColumn === col.id) setDragOverColumn(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragOverColumn(null);
                        const cardId = e.dataTransfer.getData('text/plain') || draggingCardId;
                        if (cardId) {
                          handleUpdateCard(cardId, { status: col.id });
                        }
                        setDraggingCardId(null);
                      }}
                      className={`rounded-xl border p-3.5 transition-colors min-h-[240px] ${
                        isDropActive
                          ? 'border-accent bg-accent/5'
                          : 'border-hairline bg-subtle/40'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-3 px-0.5">
                        <h2 className="text-xs font-semibold text-ink">{col.label}</h2>
                        <span className="text-xs text-ink-muted tabular-nums">
                          {colCards.length}
                        </span>
                      </div>

                      {!readOnly && (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            handleQuickAdd(col.id);
                          }}
                          className="mb-3 flex items-center gap-1.5"
                        >
                          <input
                            type="text"
                            value={quickDrafts[col.id]}
                            onChange={(e) =>
                              setQuickDrafts((prev) => ({
                                ...prev,
                                [col.id]: e.target.value,
                              }))
                            }
                            placeholder={`快速添加到「${col.label}」...`}
                            aria-label={`快速添加到${col.label}`}
                            className="flex-1 min-w-0 h-8 px-2.5 rounded-lg border border-hairline bg-surface text-xs text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent"
                          />
                          <button
                            type="submit"
                            disabled={!quickDrafts[col.id].trim()}
                            aria-label={`添加卡片到${col.label}`}
                            className="h-8 w-8 rounded-lg border border-hairline bg-surface hover:bg-subtle disabled:opacity-40 flex items-center justify-center text-ink cursor-pointer shrink-0"
                          >
                            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </form>
                      )}

                      <div className="space-y-2.5">
                        {colCards.map(renderCardItem)}
                        {colCards.length === 0 && (
                          <div className="py-8 text-center text-xs text-ink-muted border border-dashed border-hairline rounded-lg">
                            暂无{col.label}卡片
                          </div>
                        )}
                      </div>
                    </section>
                  );
                })}
              </div>
            ) : (
              <div className="max-w-4xl mx-auto space-y-4">
                {/* Status Filter Bar in List Mode */}
                <div className="flex items-center gap-1 p-1 rounded-lg bg-subtle border border-hairline w-fit">
                  {(
                    [
                      { id: 'all', label: `全部 (${stats.total})` },
                      { id: 'todo', label: `待办 (${stats.todo})` },
                      { id: 'doing', label: `进行中 (${stats.doing})` },
                      { id: 'done', label: `已完成 (${stats.done})` },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setStatusFilter(tab.id)}
                      className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer tabular-nums whitespace-nowrap ${
                        statusFilter === tab.id
                          ? 'bg-surface text-ink shadow-2xs'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {visibleCards.length > 0 ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    {visibleCards.map(renderCardItem)}
                  </div>
                ) : (
                  <div className="py-16 text-center rounded-xl border border-dashed border-hairline bg-surface/40">
                    <CheckCircle2
                      className="w-8 h-8 text-ink-muted mx-auto mb-2"
                      aria-hidden="true"
                    />
                    <p className="text-sm text-ink-secondary">当前筛选下暂无待办卡片</p>
                    {!readOnly && (
                      <button
                        type="button"
                        onClick={handleCreateEmptyCard}
                        className="mt-3 px-3.5 py-1.5 rounded-lg bg-accent text-white text-xs font-medium cursor-pointer"
                      >
                        创建第一张待办卡片
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right Card Inspector / Direct Editor Panel */}
          {selectedCard && (
            <aside
              aria-label="编辑待办卡片详情"
              onPaste={handleEditorPaste}
              className="w-[360px] max-w-full shrink-0 border-l border-hairline bg-surface flex flex-col min-h-0"
            >
              <div className="px-4 py-3 border-b border-hairline flex items-center justify-between gap-2 shrink-0">
                <span className="text-xs font-semibold text-ink">卡片详情与编辑</span>
                <div className="flex items-center gap-1">
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => handleDeleteCard(selectedCard.id)}
                      aria-label="删除当前待办卡片"
                      title="删除卡片"
                      className="w-7 h-7 rounded-md text-ink-muted hover:text-red-500 hover:bg-subtle flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedCardId(null)}
                    aria-label="关闭卡片详情"
                    className="w-7 h-7 rounded-md text-ink-muted hover:text-ink hover:bg-subtle flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {/* Title */}
                <div>
                  <label
                    htmlFor="todo-card-title"
                    className="block text-[11px] font-medium text-ink-muted mb-1"
                  >
                    卡片标题
                  </label>
                  <input
                    id="todo-card-title"
                    type="text"
                    disabled={readOnly}
                    value={selectedCard.title}
                    onChange={(e) =>
                      handleUpdateCard(selectedCard.id, { title: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-hairline bg-canvas text-sm font-medium text-ink focus:outline-none focus:border-accent"
                  />
                </div>

                {/* Status & Priority */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="todo-card-status"
                      className="block text-[11px] font-medium text-ink-muted mb-1"
                    >
                      状态
                    </label>
                    <select
                      id="todo-card-status"
                      disabled={readOnly}
                      value={selectedCard.status}
                      onChange={(e) =>
                        handleUpdateCard(selectedCard.id, {
                          status: e.target.value as TodoCardStatus,
                        })
                      }
                      className="w-full h-8 px-2.5 rounded-lg border border-hairline bg-canvas text-xs text-ink focus:outline-none focus:border-accent cursor-pointer"
                    >
                      {TODO_STATUS_META.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="todo-card-priority"
                      className="block text-[11px] font-medium text-ink-muted mb-1"
                    >
                      优先级
                    </label>
                    <select
                      id="todo-card-priority"
                      disabled={readOnly}
                      value={selectedCard.priority}
                      onChange={(e) =>
                        handleUpdateCard(selectedCard.id, {
                          priority: e.target.value as TodoCardPriority,
                        })
                      }
                      className="w-full h-8 px-2.5 rounded-lg border border-hairline bg-canvas text-xs text-ink focus:outline-none focus:border-accent cursor-pointer"
                    >
                      <option value="high">高优先级</option>
                      <option value="medium">中优先级</option>
                      <option value="low">低优先级</option>
                    </select>
                  </div>
                </div>

                {/* Due Date */}
                <div>
                  <label
                    htmlFor="todo-card-due"
                    className="block text-[11px] font-medium text-ink-muted mb-1"
                  >
                    截止日期
                  </label>
                  <input
                    id="todo-card-due"
                    type="date"
                    disabled={readOnly}
                    value={selectedCard.dueDate || ''}
                    onChange={(e) =>
                      handleUpdateCard(selectedCard.id, {
                        dueDate: e.target.value || undefined,
                      })
                    }
                    className="w-full h-8 px-2.5 rounded-lg border border-hairline bg-canvas text-xs text-ink focus:outline-none focus:border-accent"
                  />
                </div>

                {/* Description */}
                <div>
                  <label
                    htmlFor="todo-card-desc"
                    className="block text-[11px] font-medium text-ink-muted mb-1"
                  >
                    详细描述（支持直接 Ctrl+V 粘贴截图）
                  </label>
                  <textarea
                    id="todo-card-desc"
                    rows={5}
                    disabled={readOnly}
                    value={selectedCard.description}
                    onChange={(e) =>
                      handleUpdateCard(selectedCard.id, { description: e.target.value })
                    }
                    placeholder="记录任务背景、验收标准或注意事项..."
                    className="w-full px-3 py-2 rounded-lg border border-hairline bg-canvas text-xs text-ink leading-relaxed resize-y focus:outline-none focus:border-accent"
                  />
                </div>

                {/* Images Attachment Section */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[11px] font-medium text-ink-muted">
                      图片附件 ({selectedCard.images.length})
                    </span>
                    {!readOnly && (
                      <button
                        type="button"
                        disabled={uploadingImages}
                        onClick={() => imageInputRef.current?.click()}
                        className="px-2 py-1 rounded-md border border-hairline bg-canvas hover:bg-subtle text-[11px] text-ink inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Image className="w-3 h-3" aria-hidden="true" />
                        <span>{uploadingImages ? '处理中...' : '插入图片'}</span>
                      </button>
                    )}
                    <input
                      ref={imageInputRef}
                      type="file"
                      accept="image/*"
                      multiple
                      aria-label="为待办卡片插入图片"
                      className="hidden"
                      onChange={(e) => {
                        const files = Array.from(e.target.files || []);
                        if (files.length > 0 && selectedCard) {
                          void attachImagesToCard(selectedCard.id, files);
                        }
                        e.target.value = '';
                      }}
                    />
                  </div>

                  <div
                    onDragOver={(e) => {
                      if (readOnly) return;
                      e.preventDefault();
                    }}
                    onDrop={(e) => {
                      if (readOnly) return;
                      const files = Array.from(e.dataTransfer?.files || []).filter((f) =>
                        f.type.startsWith('image/')
                      );
                      if (files.length > 0) {
                        e.preventDefault();
                        e.stopPropagation();
                        void attachImagesToCard(selectedCard.id, files);
                      }
                    }}
                    className="rounded-lg border border-dashed border-hairline bg-canvas/60 p-2.5"
                  >
                    {selectedCard.images.length > 0 ? (
                      <div className="grid grid-cols-2 gap-2">
                        {selectedCard.images.map((img) => (
                          <div
                            key={img.id}
                            className="relative group/att rounded-md overflow-hidden border border-hairline bg-subtle aspect-[4/3]"
                          >
                            <button
                              type="button"
                              onClick={() => setLightboxImage(img)}
                              className="w-full h-full block cursor-pointer"
                              aria-label={`放大查看 ${img.alt || img.name || '图片'}`}
                            >
                              <img
                                src={img.src}
                                alt={img.alt || img.name || '待办图片'}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            </button>
                            {!readOnly && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateCard(selectedCard.id, {
                                    images: selectedCard.images.filter(
                                      (x) => x.id !== img.id
                                    ),
                                  })
                                }
                                aria-label="移除该图片"
                                className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/65 text-white flex items-center justify-center opacity-0 group-hover/att:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
                              >
                                <X className="w-3 h-3" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-ink-muted text-center py-3">
                        点击「插入图片」、拖入图片，或直接 Ctrl+V 粘贴截图
                      </p>
                    )}
                  </div>
                </div>

                {/* Checklist / Subtasks */}
                <div>
                  <span className="block text-[11px] font-medium text-ink-muted mb-1.5">
                    子任务清单 ({selectedCard.checklist.filter((i) => i.done).length}/
                    {selectedCard.checklist.length})
                  </span>
                  <div className="space-y-1.5 mb-2">
                    {selectedCard.checklist.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center gap-2 px-2 py-1.5 rounded-md bg-canvas border border-hairline"
                      >
                        <button
                          type="button"
                          disabled={readOnly}
                          onClick={() =>
                            handleUpdateCard(selectedCard.id, {
                              checklist: selectedCard.checklist.map((c) =>
                                c.id === item.id ? { ...c, done: !c.done } : c
                              ),
                            })
                          }
                          aria-label={item.done ? `取消完成 ${item.text}` : `完成 ${item.text}`}
                          className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 cursor-pointer ${
                            item.done
                              ? 'bg-accent border-accent text-white'
                              : 'border-ink-muted/50 text-transparent'
                          }`}
                        >
                          <Check className="w-2.5 h-2.5" aria-hidden="true" />
                        </button>
                        <span
                          className={`flex-1 text-xs break-words ${
                            item.done ? 'line-through text-ink-muted' : 'text-ink'
                          }`}
                        >
                          {item.text}
                        </span>
                        {!readOnly && (
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateCard(selectedCard.id, {
                                checklist: selectedCard.checklist.filter(
                                  (c) => c.id !== item.id
                                ),
                              })
                            }
                            aria-label={`删除子任务 ${item.text}`}
                            className="text-ink-muted hover:text-red-500 cursor-pointer"
                          >
                            <X className="w-3 h-3" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                  {!readOnly && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleAddSubtask();
                      }}
                      className="flex items-center gap-1.5"
                    >
                      <input
                        type="text"
                        value={newSubtaskText}
                        onChange={(e) => setNewSubtaskText(e.target.value)}
                        placeholder="新增子任务..."
                        aria-label="新增子任务"
                        className="flex-1 min-w-0 h-8 px-2.5 rounded-lg border border-hairline bg-canvas text-xs text-ink focus:outline-none focus:border-accent"
                      />
                      <button
                        type="submit"
                        disabled={!newSubtaskText.trim()}
                        aria-label="添加子任务"
                        className="h-8 px-2.5 rounded-lg border border-hairline bg-canvas hover:bg-subtle disabled:opacity-40 text-xs text-ink cursor-pointer"
                      >
                        添加
                      </button>
                    </form>
                  )}
                </div>

                {/* Tags */}
                <div>
                  <span className="block text-[11px] font-medium text-ink-muted mb-1.5">
                    标签
                  </span>
                  <div className="flex flex-wrap items-center gap-2 mb-2 text-xs text-ink-secondary">
                    {selectedCard.tags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 text-ink-secondary"
                      >
                        <span>#{tag}</span>
                        {!readOnly && (
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateCard(selectedCard.id, {
                                tags: selectedCard.tags.filter((t) => t !== tag),
                              })
                            }
                            aria-label={`移除标签 ${tag}`}
                            className="text-ink-muted hover:text-ink cursor-pointer"
                          >
                            <X className="w-3 h-3" aria-hidden="true" />
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                  {!readOnly && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleAddTag();
                      }}
                      className="flex items-center gap-1.5"
                    >
                      <input
                        type="text"
                        value={tagInput}
                        onChange={(e) => setTagInput(e.target.value)}
                        placeholder="输入标签后回车..."
                        aria-label="添加标签"
                        className="flex-1 min-w-0 h-8 px-2.5 rounded-lg border border-hairline bg-canvas text-xs text-ink focus:outline-none focus:border-accent"
                      />
                      <button
                        type="submit"
                        disabled={!tagInput.trim()}
                        className="h-8 px-2.5 rounded-lg border border-hairline bg-canvas hover:bg-subtle disabled:opacity-40 text-xs text-ink cursor-pointer"
                      >
                        添加
                      </button>
                    </form>
                  )}
                </div>
              </div>
            </aside>
          )}
        </div>

        {/* Lightbox Image Modal */}
        {lightboxImage && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={lightboxImage.alt || '查看卡片图片'}
            onClick={() => setLightboxImage(null)}
            className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-6"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative max-w-4xl max-h-[85vh] flex flex-col items-center gap-2"
            >
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                aria-label="关闭大图预览"
                className="self-end w-8 h-8 rounded-full bg-black/60 text-white hover:bg-black/80 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
              <img
                src={lightboxImage.src}
                alt={lightboxImage.alt || lightboxImage.name || '卡片大图'}
                referrerPolicy="no-referrer"
                className="max-w-full max-h-[78vh] rounded-lg object-contain bg-surface"
              />
              {(lightboxImage.alt || lightboxImage.name) && (
                <p className="text-xs text-white/85">
                  {lightboxImage.alt || lightboxImage.name}
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }
);

TodoBoardViewer.displayName = 'TodoBoardViewer';
export default TodoBoardViewer;

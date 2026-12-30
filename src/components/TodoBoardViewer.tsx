import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  FileText,
  Image,
  ListTree,
  Plus,
  Search,
  StretchHorizontal,
  Trash2,
  X,
} from './ThemedIcons';
import { AlignLeft, Archive, ArchiveRestore, Bell, BellOff, Flag } from 'lucide-react';
import { useI18n } from '../i18n';
import { compressImageFile } from '../utils/imageStore';
import { resolveImageSrc } from '../utils/markdown';
import {
  isTauriNativeClient,
  readLocalImageForDocument,
  recordNativeClipboardTextNative,
} from '../utils/localFileBridge';
import {
  MAX_OUTLINE_DEPTH,
  PRIMARY_TODO_SPLIT_ID,
  addBoardSplitPane,
  addInlineTagToText,
  computeBoardAggregateStats,
  computeCollapsedState,
  computeTodoStats,
  createInitialTodoBoard,
  createTodoId,
  createTodoOutlineItem,
  extractBoardAggregateMetadata,
  extractCleanTaskTitle,
  extractKanbanCards,
  filterOutlineItems,
  getBoardSplitPanes,
  getSubtreeRange,
  getTaskChildProgress,
  indentItemSubtree,
  isBlankPlaceholderBoard,
  isOutlineEffectivelyEmpty,
  moveItemSubtree,
  moveKanbanCardSubtree,
  moveOutlineSubtreeAcrossSplits,
  normalizeOutlineHierarchy,
  outdentItemSubtree,
  parseInlineTokens,
  parseMultiLinePaste,
  parseTodoJson,
  removeBoardSplitPane,
  removeInlineTagFromText,
  renameBoardSplitPane,
  reorderBoardSplitPanes,
  replaceCleanTaskTitle,
  serializeTodoBoard,
  setAllBoardSplitsCollapsed,
  setInlineDueInText,
  setInlinePriorityInText,
  setOutlineItemStatus,
  todoBoardToMarkdown,
  todoItemsToMarkdown,
  todoSplitsToMarkdown,
  toggleBoardSplitArchived,
  toggleBoardSplitCollapsed,
  updateBoardDocumentMeta,
  updateBoardSplitItems,
  updateBoardSplitMeta,
  type KanbanCardProjection,
  type TodoBoardDocument,
  type TodoCardImage,
  type TodoInlinePriority,
  type TodoOutlineItem,
  type TodoSplitPane,
  type TodoSplitPriority,
  type TodoTaskStatus,
  type TodoViewMode,
} from '../utils/todoCodec';

export interface TodoBoardViewerProps {
  docId: string;
  title: string;
  content: string;
  docFilePath?: string;
  imageAssets?: Record<string, string>;
  readOnly?: boolean;
  viewMode?: TodoViewMode;
  onViewModeChange?: (nextMode: TodoViewMode) => void;
  onChange: (nextJsonContent: string) => void;
  onPersistImages?: (
    files: File[]
  ) => Promise<Array<{ altText: string; markdownSrc: string }>>;
  onSwitchToSource?: () => void;
  onConvertToMarkdown?: (markdown: string, suggestedTitle: string) => void;
  onNotify?: (message: string) => void;
}

type TodoStatusFilter = 'all' | 'todo' | 'done';

const SPLIT_PRIORITY_OPTIONS: ReadonlyArray<{
  id: TodoSplitPriority;
  zh: string;
  en: string;
  dotClass: string;
  pillClass: string;
}> = [
  {
    id: 'urgent',
    zh: '紧急',
    en: 'Urgent',
    dotClass: 'bg-red-500',
    pillClass:
      'border-red-500/35 bg-red-500/12 text-red-600 dark:text-red-400',
  },
  {
    id: 'high',
    zh: '高优',
    en: 'High',
    dotClass: 'bg-amber-500',
    pillClass:
      'border-amber-500/35 bg-amber-500/12 text-amber-600 dark:text-amber-400',
  },
  {
    id: 'medium',
    zh: '中',
    en: 'Medium',
    dotClass: 'bg-sky-500',
    pillClass:
      'border-sky-500/35 bg-sky-500/12 text-sky-600 dark:text-sky-400',
  },
  {
    id: 'low',
    zh: '低',
    en: 'Low',
    dotClass: 'bg-ink-muted/60',
    pillClass: 'border-hairline bg-subtle text-ink-muted',
  },
];

function getSplitPriorityOption(priority?: TodoSplitPriority) {
  if (!priority) return null;
  return SPLIT_PRIORITY_OPTIONS.find((opt) => opt.id === priority) || null;
}

interface PendingFocusRequest {
  itemId: string;
  target: 'main' | 'note';
  cursor?: number | 'start' | 'end';
}

interface DropIndicatorState {
  splitId: string;
  targetIndex: number | null;
  position: 'before' | 'after' | 'inside';
}

interface SplitDropIndicatorState {
  targetSplitId: string;
  position: 'before' | 'after';
}

const DEPTH_PAD_CLASSES = [
  'pl-0',
  'pl-6',
  'pl-12',
  'pl-[72px]',
  'pl-24',
] as const;

const GUIDE_LEFT_CLASSES = [
  'left-6',
  'left-12',
  'left-[72px]',
  'left-24',
] as const;

const KANBAN_COLUMNS: ReadonlyArray<{
  id: TodoTaskStatus;
  zh: string;
  en: string;
  placeholderZh: string;
  placeholderEn: string;
}> = [
  {
    id: 'todo',
    zh: '未完成',
    en: 'To Do',
    placeholderZh: '添加待办，回车创建…',
    placeholderEn: 'Add task, press Enter…',
  },
  {
    id: 'done',
    zh: '已完成',
    en: 'Done',
    placeholderZh: '添加已完成记录，回车创建…',
    placeholderEn: 'Add completed item…',
  },
];

const SixDotGripSvg: React.FC = () => (
  <svg
    viewBox="0 0 12 16"
    width="12"
    height="14"
    fill="currentColor"
    aria-hidden="true"
  >
    <circle cx="3.5" cy="3.5" r="1.2" />
    <circle cx="8.5" cy="3.5" r="1.2" />
    <circle cx="3.5" cy="8" r="1.2" />
    <circle cx="8.5" cy="8" r="1.2" />
    <circle cx="3.5" cy="12.5" r="1.2" />
    <circle cx="8.5" cy="12.5" r="1.2" />
  </svg>
);

const OutdentStepSvg: React.FC<{ className?: string }> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M6.5 4.5L3 8l3.5 3.5" />
    <path d="M3.5 8h7.5" />
    <path d="M13 3.5v9" />
  </svg>
);

const SplitColumnsSvg: React.FC<{ className?: string }> = ({ className = 'w-3 h-3' }) => (
  <svg
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <rect x="2" y="2.5" width="12" height="11" rx="2" />
    <path d="M8 2.5v11" />
  </svg>
);

function extractClipboardImageFiles(dt: DataTransfer | null | undefined): File[] {
  if (!dt) return [];
  const directFiles = Array.from(dt.files || []).filter((f) =>
    f.type.startsWith('image/')
  );
  if (directFiles.length > 0) return directFiles;

  const fromItems: File[] = [];
  for (const item of Array.from(dt.items || [])) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const f = item.getAsFile();
      if (f) fromItems.push(f);
    }
  }
  return fromItems;
}

function autoResizeTextarea(el: HTMLTextAreaElement | null, minPx = 22): void {
  if (!el) return;
  el.style.height = '0px';
  el.style.height = `${Math.max(el.scrollHeight, minPx)}px`;
}

async function copyTodoMarkdownSafe(markdown: string): Promise<boolean> {
  if (!markdown) return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(markdown);
      if (isTauriNativeClient()) {
        void recordNativeClipboardTextNative(markdown);
      }
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = markdown;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    if (isTauriNativeClient()) {
      void recordNativeClipboardTextNative(markdown);
    }
    return true;
  } catch {
    return false;
  }
}

export const TodoBoardViewer: React.FC<TodoBoardViewerProps> = React.memo(
  ({
    docId,
    title,
    content,
    docFilePath,
    imageAssets,
    readOnly = false,
    viewMode: controlledViewMode,
    onViewModeChange,
    onChange,
    onPersistImages,
    onConvertToMarkdown,
    onNotify,
  }) => {
    const { tr, isEn } = useI18n();
    const fallbackTitle = title || tr('待办清单', 'Todo List');

    const [uncontrolledMode, setUncontrolledMode] = useState<TodoViewMode>('outline');
    const activeViewMode: TodoViewMode = controlledViewMode ?? uncontrolledMode;

    const handleSwitchViewMode = useCallback(
      (nextMode: TodoViewMode) => {
        if (onViewModeChange) {
          onViewModeChange(nextMode);
        } else {
          setUncontrolledMode(nextMode);
        }
      },
      [onViewModeChange]
    );

    const parsed = useMemo(
      () => parseTodoJson(content, fallbackTitle),
      [content, fallbackTitle]
    );

    const [localBoard, setLocalBoard] = useState<TodoBoardDocument>(() => parsed.board);
    const localBoardRef = useRef<TodoBoardDocument>(parsed.board);
    const lastEmittedContentRef = useRef<string>(content);

    useEffect(() => {
      if (content !== lastEmittedContentRef.current) {
        lastEmittedContentRef.current = content;
        const nextParsedBoard = parseTodoJson(content, fallbackTitle).board;
        localBoardRef.current = nextParsedBoard;
        setLocalBoard(nextParsedBoard);
      }
    }, [content, fallbackTitle]);

    const board = parsed.parseError ? parsed.board : localBoard;

    const commitBoard = useCallback(
      (updater: (prev: TodoBoardDocument) => TodoBoardDocument) => {
        if (readOnly || parsed.parseError) return;
        const updated = updater(localBoardRef.current);
        const ensuredItems =
          updated.items.length > 0
            ? normalizeOutlineHierarchy(updated.items)
            : [createTodoOutlineItem({ text: '' })];
        const nextBoard: TodoBoardDocument = {
          ...updated,
          format: 'marklite-todo',
          version: 2,
          items: ensuredItems,
          updatedAt: Date.now(),
        };
        const serialized = serializeTodoBoard(nextBoard);
        localBoardRef.current = nextBoard;
        lastEmittedContentRef.current = serialized;
        setLocalBoard(nextBoard);
        onChange(serialized);
      },
      [onChange, parsed.parseError, readOnly]
    );

    const commitSplitItems = useCallback(
      (
        splitId: string,
        updater: (prevItems: TodoOutlineItem[]) => TodoOutlineItem[]
      ) => {
        commitBoard((prev) => updateBoardSplitItems(prev, splitId, updater));
      },
      [commitBoard]
    );

    // Filter & Search state — `.todo` defaults to showing Incomplete ('todo' / 未完成)
    const [statusFilter, setStatusFilter] = useState<TodoStatusFilter>('todo');
    const [activeTag, setActiveTag] = useState<string | null>(null);
    const [highPriorityOnly, setHighPriorityOnly] = useState<boolean>(false);
    const [searchOpen, setSearchOpen] = useState<boolean>(false);
    const [searchQuery, setSearchQuery] = useState<string>('');

    // Multi-Split Workspace state
    const [activeSplitId, setActiveSplitId] = useState<string>(PRIMARY_TODO_SPLIT_ID);
    const [copiedSplitId, setCopiedSplitId] = useState<string | null>(null);
    const [confirmCloseSplitId, setConfirmCloseSplitId] = useState<string | null>(null);
    const [archivedDrawerOpen, setArchivedDrawerOpen] = useState<boolean>(false);
    const [openPriorityMenuId, setOpenPriorityMenuId] = useState<string | null>(null);
    const [editingDescSplitIds, setEditingDescSplitIds] = useState<Record<string, boolean>>({});

    // Outline Focus & Inline Edit state
    const [focusedId, setFocusedId] = useState<string | null>(null);
    const [noteFocusedId, setNoteFocusedId] = useState<string | null>(null);
    const [lightboxImage, setLightboxImage] = useState<TodoCardImage | null>(null);
    const [imageTargetItemId, setImageTargetItemId] = useState<string | null>(null);

    // Kanban Board state
    const [columnDrafts, setColumnDrafts] = useState<Record<TodoTaskStatus, string>>({
      todo: '',
      done: '',
    });
    const [editingCardId, setEditingCardId] = useState<string | null>(null);
    const [modalTagDraft, setModalTagDraft] = useState<string>('');
    const [modalSubtaskDraft, setModalSubtaskDraft] = useState<string>('');
    const [kanbanDraggingCardId, setKanbanDraggingCardId] = useState<string | null>(null);
    const [kanbanDragOverColumn, setKanbanDragOverColumn] = useState<TodoTaskStatus | null>(null);
    const [kanbanDropCardTarget, setKanbanDropCardTarget] = useState<{
      cardId: string;
      position: 'before' | 'after';
      beforeItemIndex: number | null;
    } | null>(null);
    const [kanbanPointerGhost, setKanbanPointerGhost] = useState<{
      cardId: string;
      title: string;
      x: number;
      y: number;
      width: number;
    } | null>(null);
    const [copiedFilteredMd, setCopiedFilteredMd] = useState(false);
    const [localResolvedImages, setLocalResolvedImages] = useState<Record<string, string>>({});

    // Outline Row & Split Drag & Drop state
    const [draggingRow, setDraggingRow] = useState<{
      splitId: string;
      index: number;
    } | null>(null);
    const [dropIndicator, setDropIndicator] = useState<DropIndicatorState | null>(null);
    const [outlineRowGhost, setOutlineRowGhost] = useState<{
      title: string;
      extraCount: number;
      x: number;
      y: number;
    } | null>(null);
    const [draggingSplitId, setDraggingSplitId] = useState<string | null>(null);
    const [splitDropIndicator, setSplitDropIndicator] =
      useState<SplitDropIndicatorState | null>(null);
    const [splitDragGhost, setSplitDragGhost] = useState<{
      title: string;
      x: number;
      y: number;
    } | null>(null);
    const [imageDropOverId, setImageDropOverId] = useState<string | null>(null);

    // Refs for IME protection & deterministic cursor placement
    const composingRef = useRef<boolean>(false);
    const mainInputRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map());
    const noteTextareaRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map());
    const splitDescInputRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map());
    const searchInputRef = useRef<HTMLInputElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const pendingFocusRef = useRef<PendingFocusRequest | null>(null);
    const suppressNextCardClickRef = useRef<boolean>(false);
    const fetchedLocalImgKeysRef = useRef<Set<string>>(new Set());

    useEffect(() => {
      if (!openPriorityMenuId) return;
      const handleOutsidePointerDown = (e: PointerEvent) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest('[data-todo-priority-popover="true"]')) return;
        setOpenPriorityMenuId(null);
      };
      const handleEscape = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          setOpenPriorityMenuId(null);
        }
      };
      window.addEventListener('pointerdown', handleOutsidePointerDown);
      window.addEventListener('keydown', handleEscape);
      return () => {
        window.removeEventListener('pointerdown', handleOutsidePointerDown);
        window.removeEventListener('keydown', handleEscape);
      };
    }, [openPriorityMenuId]);

    const requestItemFocus = useCallback(
      (
        itemId: string,
        target: 'main' | 'note' = 'main',
        cursor: number | 'start' | 'end' = 'end'
      ) => {
        pendingFocusRef.current = { itemId, target, cursor };
        if (target === 'main') {
          setNoteFocusedId(null);
          setFocusedId(itemId);
        } else {
          setFocusedId(null);
          setNoteFocusedId(itemId);
        }
      },
      []
    );

    // Auto-focus initial blank row when opening a brand-new empty `.todo` in Outline mode
    const autoFocusedDocIdRef = useRef<string | null>(null);
    useEffect(() => {
      if (readOnly || parsed.parseError || activeViewMode !== 'outline') return;
      if (autoFocusedDocIdRef.current === docId) return;
      autoFocusedDocIdRef.current = docId;

      if (isBlankPlaceholderBoard(board.items)) {
        requestItemFocus(board.items[0].id, 'main', 'start');
      }
    }, [activeViewMode, board.items, docId, parsed.parseError, readOnly, requestItemFocus]);

    // Apply pending focus & exact cursor offset synchronously after render
    useLayoutEffect(() => {
      if (activeViewMode !== 'outline') return;
      const req = pendingFocusRef.current;
      if (!req) return;

      if (req.target === 'main') {
        const input = mainInputRefs.current.get(req.itemId);
        if (input) {
          pendingFocusRef.current = null;
          autoResizeTextarea(input, 24);
          input.focus();
          const len = input.value.length;
          const pos =
            req.cursor === 'start'
              ? 0
              : req.cursor === 'end' || req.cursor === undefined
                ? len
                : Math.max(0, Math.min(len, req.cursor));
          try {
            input.setSelectionRange(pos, pos);
          } catch {
            // Ignore
          }
        }
      } else {
        const textarea = noteTextareaRefs.current.get(req.itemId);
        if (textarea) {
          pendingFocusRef.current = null;
          autoResizeTextarea(textarea, 20);
          textarea.focus();
          const len = textarea.value.length;
          const pos =
            req.cursor === 'start'
              ? 0
              : req.cursor === 'end' || req.cursor === undefined
                ? len
                : Math.max(0, Math.min(len, req.cursor));
          try {
            textarea.setSelectionRange(pos, pos);
          } catch {
            // Ignore
          }
        }
      }
    });

    // Keep focused outline textarea and visible note textareas auto-fitted with zero scrollbars
    useLayoutEffect(() => {
      if (focusedId) {
        autoResizeTextarea(mainInputRefs.current.get(focusedId) || null, 24);
      }
      noteTextareaRefs.current.forEach((el) => {
        autoResizeTextarea(el, 20);
      });
    }, [board.items, board.splits, focusedId, noteFocusedId, activeViewMode]);

    const splitPanes = useMemo(
      () => getBoardSplitPanes(board, tr('分栏 1', 'Split 1')),
      [board, tr]
    );
    const isMultiSplit = splitPanes.length > 1;
    const resolvedActiveSplitId = useMemo(
      () =>
        splitPanes.some((p) => p.id === activeSplitId)
          ? activeSplitId
          : PRIMARY_TODO_SPLIT_ID,
      [activeSplitId, splitPanes]
    );
    const activeKanbanPane = useMemo(
      () =>
        splitPanes.find((p) => p.id === resolvedActiveSplitId) || splitPanes[0],
      [resolvedActiveSplitId, splitPanes]
    );

    // Resolve local relative/custom-dir images referenced across ALL splits on desktop
    useEffect(() => {
      if (!isTauriNativeClient()) return;
      const allSrcs = new Set<string>();
      for (const pane of splitPanes) {
        for (const item of pane.items) {
          for (const img of item.images) {
            const s = (img.src || '').trim();
            if (
              !s ||
              /^(?:https?:|data:|blob:|asset:\/\/)/i.test(s)
            ) {
              continue;
            }
            allSrcs.add(s);
          }
        }
      }
      for (const rawSrc of allSrcs) {
        const cacheKey = docFilePath ? `${docFilePath}::${rawSrc}` : rawSrc;
        if (
          imageAssets?.[cacheKey] ||
          imageAssets?.[rawSrc] ||
          localResolvedImages[cacheKey] ||
          fetchedLocalImgKeysRef.current.has(cacheKey)
        ) {
          continue;
        }
        fetchedLocalImgKeysRef.current.add(cacheKey);
        void readLocalImageForDocument(docFilePath, rawSrc).then((dataUrl) => {
          if (dataUrl) {
            setLocalResolvedImages((prev) =>
              prev[cacheKey] === dataUrl ? prev : { ...prev, [cacheKey]: dataUrl }
            );
          }
        });
      }
    }, [docFilePath, imageAssets, localResolvedImages, splitPanes]);

    const resolveTodoImgSrc = useCallback(
      (rawSrc: string): string => {
        const merged =
          Object.keys(localResolvedImages).length > 0
            ? { ...localResolvedImages, ...(imageAssets || {}) }
            : imageAssets;
        return resolveImageSrc(rawSrc, merged, docFilePath);
      },
      [docFilePath, imageAssets, localResolvedImages]
    );

    // Close lightbox or card detail modal on Escape
    useEffect(() => {
      if (!lightboxImage && !editingCardId) return;
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          if (lightboxImage) {
            setLightboxImage(null);
          } else if (editingCardId) {
            setEditingCardId(null);
          }
        }
      };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
    }, [editingCardId, lightboxImage]);

    // Derived aggregate metadata, stats, collapse state, and per-split filtered visibility
    const stats = useMemo(() => computeBoardAggregateStats(board), [board]);

    const outlineMeta = useMemo(
      () => extractBoardAggregateMetadata(board),
      [board]
    );

    useEffect(() => {
      if (
        activeTag &&
        !outlineMeta.tags.some((t) => t.toLowerCase() === activeTag.toLowerCase())
      ) {
        setActiveTag(null);
      }
    }, [activeTag, outlineMeta.tags]);

    const hasNarrowingSearchFilter =
      activeTag !== null ||
      highPriorityOnly ||
      searchQuery.trim().length > 0;

    const hasActiveOutlineFilter =
      statusFilter !== 'all' || hasNarrowingSearchFilter;

    const hasActiveBoardFilter = hasNarrowingSearchFilter;

    const splitPaneViews = useMemo(() => {
      return splitPanes.map((pane) => {
        const paneStats = computeTodoStats(pane.items);
        const paneCollapsed = computeCollapsedState(pane.items);
        const matchedSet = filterOutlineItems(pane.items, {
          status: pane.archived ? 'all' : statusFilter,
          tag: activeTag,
          highPriorityOnly,
          query: searchQuery,
        });
        const visIndices: number[] = [];
        for (let i = 0; i < pane.items.length; i++) {
          if (!matchedSet.has(i)) continue;
          if (!hasNarrowingSearchFilter && paneCollapsed.hiddenIndices.has(i)) {
            continue;
          }
          visIndices.push(i);
        }
        return {
          pane,
          paneStats,
          paneCollapsed,
          matchedSet,
          visibleIndices: visIndices,
        };
      });
    }, [
      activeTag,
      hasNarrowingSearchFilter,
      highPriorityOnly,
      searchQuery,
      splitPanes,
      statusFilter,
    ]);

    const activeSplitPaneViews = useMemo(
      () => splitPaneViews.filter((v) => !v.pane.archived),
      [splitPaneViews]
    );
    const archivedSplitPaneViews = useMemo(
      () => splitPaneViews.filter((v) => Boolean(v.pane.archived)),
      [splitPaneViews]
    );
    const isArchivedDrawerExpanded =
      archivedDrawerOpen || statusFilter === 'done';

    const aggregateCollapsibleInfo = useMemo(() => {
      let collapsibleCount = 0;
      let anyCollapsed = false;
      for (const view of splitPaneViews) {
        collapsibleCount += view.paneCollapsed.collapsibleCount;
        if (view.paneCollapsed.anyCollapsed) anyCollapsed = true;
      }
      return { collapsibleCount, anyCollapsed };
    }, [splitPaneViews]);

    const primaryPaneVisibleIndices =
      splitPaneViews[0]?.visibleIndices || [];

    // Kanban cards projection (scoped to active split pane when multi-split)
    const kanbanCards = useMemo(
      () =>
        extractKanbanCards(activeKanbanPane.items, {
          tag: activeTag,
          highPriorityOnly,
          query: searchQuery,
        }),
      [activeKanbanPane.items, activeTag, highPriorityOnly, searchQuery]
    );

    const allUnfilteredKanbanCards = useMemo(
      () => extractKanbanCards(activeKanbanPane.items),
      [activeKanbanPane.items]
    );

    const editingCardProjection = useMemo<KanbanCardProjection | null>(
      () =>
        editingCardId
          ? allUnfilteredKanbanCards.find((c) => c.item.id === editingCardId) || null
          : null,
      [allUnfilteredKanbanCards, editingCardId]
    );

    const clearNarrowingFilters = useCallback(() => {
      setActiveTag(null);
      setHighPriorityOnly(false);
      setSearchQuery('');
    }, []);

    const clearAllFilters = useCallback(() => {
      setStatusFilter('all');
      setActiveTag(null);
      setHighPriorityOnly(false);
      setSearchQuery('');
    }, []);

    const handleToggleAllCollapse = useCallback(() => {
      const shouldCollapse = !aggregateCollapsibleInfo.anyCollapsed;
      const collapseItemsList = (list: readonly TodoOutlineItem[]) =>
        list.map((item, idx) => {
          const { end } = getSubtreeRange(list, idx);
          if (end > idx) {
            return { ...item, collapsed: shouldCollapse ? true : undefined };
          }
          return item.collapsed ? { ...item, collapsed: undefined } : item;
        });

      commitBoard((prev) => ({
        ...prev,
        items: collapseItemsList(prev.items),
        splits: prev.splits?.map((sp) => ({
          ...sp,
          items: collapseItemsList(sp.items),
        })),
      }));
    }, [aggregateCollapsibleInfo.anyCollapsed, commitBoard]);

    const handleToggleSplitCollapsed = useCallback(
      (splitId: string) => {
        if (parsed.parseError) return;
        commitBoard((prev) => toggleBoardSplitCollapsed(prev, splitId));
      },
      [commitBoard, parsed.parseError]
    );

    const handleToggleSplitArchived = useCallback(
      (splitId: string, forceArchived?: boolean) => {
        if (readOnly || parsed.parseError) return;
        const targetPane = splitPanes.find((p) => p.id === splitId);
        const willArchive =
          typeof forceArchived === 'boolean'
            ? forceArchived
            : !targetPane?.archived;
        commitBoard((prev) =>
          toggleBoardSplitArchived(prev, splitId, willArchive)
        );
        setConfirmCloseSplitId(null);
        const paneName = targetPane?.title?.trim() || tr('分栏', 'Split');
        onNotify?.(
          willArchive
            ? tr(
                `已归档「${paneName}」并标记为已完成`,
                `Archived "${paneName}" as completed`
              )
            : tr(
                `已取消归档「${paneName}」`,
                `Restored "${paneName}" from archive`
              )
        );
      },
      [commitBoard, onNotify, parsed.parseError, readOnly, splitPanes, tr]
    );

    const activeSplitPanes = useMemo(
      () => splitPanes.filter((p) => !p.archived),
      [splitPanes]
    );

    const anySplitPaneCollapsed = useMemo(
      () => activeSplitPanes.some((p) => Boolean(p.collapsed)),
      [activeSplitPanes]
    );

    const allSplitPanesCollapsed = useMemo(
      () =>
        activeSplitPanes.length > 0 &&
        activeSplitPanes.every((p) => Boolean(p.collapsed)),
      [activeSplitPanes]
    );

    const handleToggleAllSplitsCollapsed = useCallback(() => {
      if (parsed.parseError) return;
      const shouldCollapse = !allSplitPanesCollapsed;
      commitBoard((prev) => setAllBoardSplitsCollapsed(prev, shouldCollapse));
    }, [allSplitPanesCollapsed, commitBoard, parsed.parseError]);

    const handleCreateNewSplit = useCallback(() => {
      if (readOnly || parsed.parseError) return;
      if (activeViewMode !== 'outline') {
        handleSwitchViewMode('outline');
      }
      const { board: nextBoard, createdSplit } = addBoardSplitPane(
        localBoardRef.current,
        undefined,
        tr('分栏 1', 'Split 1')
      );
      const serialized = serializeTodoBoard(nextBoard);
      localBoardRef.current = nextBoard;
      lastEmittedContentRef.current = serialized;
      setLocalBoard(nextBoard);
      onChange(serialized);
      setActiveSplitId(createdSplit.id);
      setConfirmCloseSplitId(null);
      if (createdSplit.items[0]) {
        requestItemFocus(createdSplit.items[0].id, 'main', 0);
      }
      onNotify?.(
        tr(
          `已新建「${createdSplit.title}」`,
          `Created "${createdSplit.title}"`
        )
      );
    }, [
      activeViewMode,
      handleSwitchViewMode,
      onChange,
      onNotify,
      parsed.parseError,
      readOnly,
      requestItemFocus,
      tr,
    ]);

    const handleCloseSplit = useCallback(
      (splitId: string, mode: 'discard' | 'merge') => {
        if (readOnly || parsed.parseError) return;
        const { board: nextBoard, nextActiveSplitId } = removeBoardSplitPane(
          localBoardRef.current,
          splitId,
          mode
        );
        const serialized = serializeTodoBoard(nextBoard);
        localBoardRef.current = nextBoard;
        lastEmittedContentRef.current = serialized;
        setLocalBoard(nextBoard);
        onChange(serialized);
        setActiveSplitId(nextActiveSplitId);
        setConfirmCloseSplitId(null);
      },
      [onChange, parsed.parseError, readOnly]
    );

    const persistTodoImages = useCallback(
      async (files: File[]): Promise<TodoCardImage[]> => {
        const imageFiles = files.filter((f) => f.type.startsWith('image/'));
        if (imageFiles.length === 0) return [];

        if (onPersistImages) {
          const persisted = await onPersistImages(imageFiles);
          return persisted.map((item, idx) => ({
            id: createTodoId('img'),
            src: item.markdownSrc,
            alt:
              item.altText ||
              imageFiles[idx]?.name?.replace(/\.[^.]+$/, '') ||
              'image',
            name: imageFiles[idx]?.name,
          }));
        }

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
        return added;
      },
      [onPersistImages]
    );

    const attachImagesToItem = useCallback(
      async (itemId: string, files: File[]) => {
        const imageFiles = files.filter((f) => f.type.startsWith('image/'));
        if (imageFiles.length === 0 || readOnly) return;
        try {
          const added = await persistTodoImages(imageFiles);
          if (added.length > 0) {
            const appendImgs = (list: readonly TodoOutlineItem[]) =>
              list.map((it) =>
                it.id === itemId
                  ? { ...it, images: [...it.images, ...added], updatedAt: Date.now() }
                  : it
              );
            commitBoard((prev) => ({
              ...prev,
              items: appendImgs(prev.items),
              splits: prev.splits?.map((sp) => ({
                ...sp,
                items: appendImgs(sp.items),
              })),
            }));
            if (!onPersistImages) {
              onNotify?.(
                tr(
                  `已贴入 ${added.length} 张图片`,
                  `Attached ${added.length} image(s)`
                )
              );
            }
          }
        } catch {
          onNotify?.(tr('图片处理失败，请重试', 'Failed to process image'));
        }
      },
      [commitBoard, onNotify, onPersistImages, persistTodoImages, readOnly, tr]
    );

    const buildCurrentFilterSummary = useCallback((): string | undefined => {
      const filterParts: string[] = [];
      if (activeViewMode === 'outline' && statusFilter !== 'all') {
        const statusLabel =
          statusFilter === 'todo'
            ? tr('未完成', 'Active')
            : tr('已完成', 'Done');
        filterParts.push(statusLabel);
      }
      if (highPriorityOnly) {
        filterParts.push(tr('!高优', '!High'));
      }
      if (activeTag) {
        filterParts.push(`#${activeTag}`);
      }
      if (searchQuery.trim()) {
        filterParts.push(`"${searchQuery.trim()}"`);
      }
      return filterParts.length > 0 ? filterParts.join(' · ') : undefined;
    }, [activeTag, activeViewMode, highPriorityOnly, searchQuery, statusFilter, tr]);

    // One-click copy a SINGLE Split pane's filtered tasks as Markdown (including split priority & description)
    const handleCopySingleSplitMarkdown = useCallback(
      async (pane: TodoSplitPane, matchedSet: Set<number>) => {
        const selectedItems = pane.items.filter((_, idx) => matchedSet.has(idx));
        const taskCount = selectedItems.filter(
          (it) => it.kind === 'task' && !isBlankPlaceholderBoard([it])
        ).length;
        const hasDescription = Boolean(pane.description && pane.description.trim());
        if (taskCount === 0 && !hasDescription) {
          onNotify?.(
            tr(
              `「${pane.title}」当前筛选下暂无可复制的待办`,
              `No matching tasks to copy in "${pane.title}"`
            )
          );
          return;
        }
        const headingTitle =
          pane.title?.trim() || board.title?.trim() || fallbackTitle;
        const markdown = todoItemsToMarkdown(headingTitle, selectedItems, {
          filterSummary: buildCurrentFilterSummary(),
          description: pane.description,
          priority: pane.priority,
          isEn,
        });
        const ok = await copyTodoMarkdownSafe(markdown);
        if (ok) {
          setCopiedSplitId(pane.id);
          window.setTimeout(() => {
            setCopiedSplitId((cur) => (cur === pane.id ? null : cur));
          }, 1600);
          onNotify?.(
            tr(
              `已复制「${pane.title}」中 ${taskCount} 条待办`,
              `Copied ${taskCount} task(s) from "${pane.title}"`
            )
          );
        } else {
          onNotify?.(tr('复制失败，请检查剪贴板权限', 'Failed to copy to clipboard'));
        }
      },
      [board.title, buildCurrentFilterSummary, fallbackTitle, isEn, onNotify, tr]
    );

    // One-click copy currently filtered todo items across the document as clean Markdown
    const handleCopyFilteredMarkdown = useCallback(async () => {
      const filterSummary = buildCurrentFilterSummary();
      let markdown = '';
      let taskCount = 0;

      if (activeViewMode === 'board') {
        const selectedItems: TodoOutlineItem[] = [];
        for (const card of kanbanCards) {
          selectedItems.push(card.item);
          for (const sub of card.subtasks) {
            selectedItems.push(sub.item);
          }
        }
        taskCount = selectedItems.filter((it) => it.kind === 'task').length;
        if (taskCount === 0 && !activeKanbanPane.description?.trim()) {
          onNotify?.(tr('当前筛选结果为空，暂无可复制的待办', 'No filtered tasks to copy'));
          return;
        }
        const targetTitle = isMultiSplit
          ? `${board.title || fallbackTitle} · ${activeKanbanPane.title}`
          : board.title || fallbackTitle;
        markdown = todoItemsToMarkdown(targetTitle, selectedItems, {
          filterSummary,
          description: activeKanbanPane.description,
          priority: activeKanbanPane.priority ?? board.priority,
          isEn,
        });
      } else if (!isMultiSplit) {
        const primaryView = splitPaneViews[0];
        const selectedItems = primaryView
          ? primaryView.pane.items.filter((_, idx) => primaryView.matchedSet.has(idx))
          : [];
        taskCount = selectedItems.filter(
          (it) => it.kind === 'task' && !isBlankPlaceholderBoard(selectedItems)
        ).length;
        const primaryDesc = primaryView?.pane.description;
        if (taskCount === 0 && !primaryDesc?.trim()) {
          onNotify?.(tr('当前筛选结果为空，暂无可复制的待办', 'No filtered tasks to copy'));
          return;
        }
        markdown = todoItemsToMarkdown(board.title || fallbackTitle, selectedItems, {
          filterSummary,
          description: primaryDesc,
          priority: primaryView?.pane.priority ?? board.priority,
          isEn,
        });
      } else {
        const entries: Array<{
          title: string;
          description?: string;
          priority?: TodoSplitPriority;
          items: TodoOutlineItem[];
        }> = [];
        for (const view of splitPaneViews) {
          const subset = view.pane.items.filter((_, idx) => view.matchedSet.has(idx));
          const count = subset.filter(
            (it) => it.kind === 'task' && !isBlankPlaceholderBoard(subset)
          ).length;
          if (count > 0 || (Boolean(view.pane.description?.trim()) && !hasNarrowingSearchFilter)) {
            taskCount += count;
            entries.push({
              title: view.pane.title,
              description: view.pane.description,
              priority: view.pane.priority,
              items: subset,
            });
          }
        }
        if (entries.length === 0) {
          onNotify?.(tr('当前筛选结果为空，暂无可复制的待办', 'No filtered tasks to copy'));
          return;
        }
        markdown = todoSplitsToMarkdown(board.title || fallbackTitle, entries, {
          filterSummary,
          priority: board.priority,
          isEn,
        });
      }

      const ok = await copyTodoMarkdownSafe(markdown);
      if (ok) {
        setCopiedFilteredMd(true);
        window.setTimeout(() => setCopiedFilteredMd(false), 1600);
        onNotify?.(
          tr(
            `已复制 ${taskCount} 条待办为 Markdown`,
            `Copied ${taskCount} task(s) as Markdown`
          )
        );
      } else {
        onNotify?.(tr('复制失败，请检查剪贴板权限', 'Failed to copy to clipboard'));
      }
    }, [
      activeKanbanPane.description,
      activeKanbanPane.priority,
      activeKanbanPane.title,
      activeViewMode,
      board.priority,
      board.title,
      buildCurrentFilterSummary,
      fallbackTitle,
      hasNarrowingSearchFilter,
      isEn,
      isMultiSplit,
      kanbanCards,
      onNotify,
      splitPaneViews,
      tr,
    ]);

    // Pointer-event Kanban card drag & drop (100% immune to Tauri WebView2 native DnD interception)
    const startKanbanCardPointerDrag = useCallback(
      (e: React.PointerEvent<HTMLElement>, card: KanbanCardProjection) => {
        if (readOnly || e.button !== 0) return;
        const targetEl = e.target as HTMLElement | null;
        if (
          targetEl?.closest(
            'button, input, textarea, a, [role="checkbox"], [data-no-card-drag="true"]'
          )
        ) {
          return;
        }

        const startX = e.clientX;
        const startY = e.clientY;
        const cardRect = e.currentTarget.getBoundingClientRect();
        const cardTitle = card.cleanTitle || tr('未命名待办', 'Untitled task');
        const targetSplitId = resolvedActiveSplitId;
        const getLatestSplitItems = () => {
          const panes = getBoardSplitPanes(localBoardRef.current);
          return (panes.find((p) => p.id === targetSplitId) || panes[0]).items;
        };

        let dragStarted = false;
        let latestColumn: TodoTaskStatus | null = null;
        let latestBeforeItemIndex: number | null = null;

        const onPointerMove = (ev: PointerEvent) => {
          const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
          if (!dragStarted) {
            if (dist < 6) return;
            dragStarted = true;
            setKanbanDraggingCardId(card.item.id);
          }

          setKanbanPointerGhost({
            cardId: card.item.id,
            title: cardTitle,
            x: ev.clientX,
            y: ev.clientY,
            width: Math.min(Math.max(cardRect.width, 200), 320),
          });

          const hitEls = document.elementsFromPoint(ev.clientX, ev.clientY);
          const colEl = hitEls.find(
            (el) => el instanceof HTMLElement && el.dataset.kanbanCol
          ) as HTMLElement | undefined;
          const colId = (colEl?.dataset.kanbanCol as TodoTaskStatus | undefined) || null;
          latestColumn = colId;
          setKanbanDragOverColumn(colId);

          const cardEl = hitEls.find(
            (el) =>
              el instanceof HTMLElement &&
              el.dataset.kanbanCardId &&
              el.dataset.kanbanCardId !== card.item.id
          ) as HTMLElement | undefined;

          if (cardEl && colId) {
            const targetCardId = cardEl.dataset.kanbanCardId!;
            const targetCard = allUnfilteredKanbanCards.find(
              (c) => c.item.id === targetCardId
            );
            if (targetCard) {
              const rect = cardEl.getBoundingClientRect();
              const pos: 'before' | 'after' =
                ev.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
              const beforeIdx =
                pos === 'before'
                  ? targetCard.itemIndex
                  : getSubtreeRange(getLatestSplitItems(), targetCard.itemIndex).end + 1;
              latestBeforeItemIndex = beforeIdx;
              setKanbanDropCardTarget({
                cardId: targetCardId,
                position: pos,
                beforeItemIndex: beforeIdx,
              });
              return;
            }
          }

          latestBeforeItemIndex = null;
          setKanbanDropCardTarget(null);
        };

        const cleanup = () => {
          window.removeEventListener('pointermove', onPointerMove);
          window.removeEventListener('pointerup', onPointerUp);
          window.removeEventListener('pointercancel', onPointerCancel);
          setKanbanDraggingCardId(null);
          setKanbanDragOverColumn(null);
          setKanbanDropCardTarget(null);
          setKanbanPointerGhost(null);
        };

        const onPointerUp = () => {
          const didDrag = dragStarted;
          const dropCol = latestColumn;
          const dropBefore = latestBeforeItemIndex;
          cleanup();
          if (!didDrag) return;
          suppressNextCardClickRef.current = true;
          window.setTimeout(() => {
            suppressNextCardClickRef.current = false;
          }, 160);

          if (!dropCol) return;
          const latestCards = extractKanbanCards(getLatestSplitItems());
          const freshCard = latestCards.find((c) => c.item.id === card.item.id);
          if (!freshCard) return;
          if (freshCard.status === dropCol && dropBefore === null) return;
          commitSplitItems(targetSplitId, (prevItems) =>
            moveKanbanCardSubtree(
              prevItems,
              freshCard.itemIndex,
              dropCol,
              dropBefore
            )
          );
        };

        const onPointerCancel = () => {
          cleanup();
        };

        window.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', onPointerUp);
        window.addEventListener('pointercancel', onPointerCancel);
      },
      [allUnfilteredKanbanCards, commitSplitItems, readOnly, resolvedActiveSplitId, tr]
    );

    // Pointer-event Outline six-dot grip drag & drop (supports both intra-split and cross-split task subtree moves)
    const startOutlineRowPointerDrag = useCallback(
      (
        e: React.PointerEvent<HTMLSpanElement>,
        fromSplitId: string,
        fromIndex: number
      ) => {
        if (readOnly || e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();

        const getPaneItems = (paneId: string) => {
          const panes = getBoardSplitPanes(localBoardRef.current);
          return (panes.find((p) => p.id === paneId) || panes[0]).items;
        };

        const sourceItems = getPaneItems(fromSplitId);
        const sourceRoot = sourceItems[fromIndex];
        if (!sourceRoot) return;
        const sourceRange = getSubtreeRange(sourceItems, fromIndex);
        const ghostTitle =
          extractCleanTaskTitle(sourceRoot.text) ||
          sourceRoot.text.trim() ||
          (sourceRoot.kind === 'section'
            ? tr('未命名分组', 'Untitled section')
            : tr('未命名待办', 'Untitled task'));
        const extraCount = Math.max(0, sourceRange.end - sourceRange.start);

        setActiveSplitId(fromSplitId);
        setDraggingRow({ splitId: fromSplitId, index: fromIndex });
        let latestDrop: DropIndicatorState | null = null;
        let hasMoved = false;
        const startX = e.clientX;
        const startY = e.clientY;

        const onPointerMove = (ev: PointerEvent) => {
          if (!hasMoved && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 3) {
            return;
          }
          hasMoved = true;
          setOutlineRowGhost({
            title: ghostTitle,
            extraCount,
            x: ev.clientX,
            y: ev.clientY,
          });

          const hitEls = document.elementsFromPoint(ev.clientX, ev.clientY);
          const rowEl = hitEls.find(
            (el) =>
              el instanceof HTMLElement &&
              el.dataset.outlineIndex !== undefined &&
              Boolean(el.dataset.outlineSplitId)
          ) as HTMLElement | undefined;

          if (rowEl) {
            const targetSplitId = rowEl.dataset.outlineSplitId!;
            const targetIdx = Number(rowEl.dataset.outlineIndex);
            if (!Number.isFinite(targetIdx)) return;
            if (targetSplitId === fromSplitId) {
              const dragRange = getSubtreeRange(getPaneItems(fromSplitId), fromIndex);
              if (targetIdx >= dragRange.start && targetIdx <= dragRange.end) {
                latestDrop = null;
                setDropIndicator(null);
                return;
              }
            }
            const rect = rowEl.getBoundingClientRect();
            const pos: 'before' | 'after' =
              ev.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
            latestDrop = {
              splitId: targetSplitId,
              targetIndex: targetIdx,
              position: pos,
            };
            setDropIndicator(latestDrop);
            return;
          }

          const splitEl = hitEls.find(
            (el) =>
              el instanceof HTMLElement &&
              Boolean(el.dataset.todoSplitDropId)
          ) as HTMLElement | undefined;

          if (splitEl) {
            const targetSplitId = splitEl.dataset.todoSplitDropId!;
            if (targetSplitId !== fromSplitId) {
              latestDrop = {
                splitId: targetSplitId,
                targetIndex: null,
                position: 'inside',
              };
              setDropIndicator(latestDrop);
              return;
            }
          }

          latestDrop = null;
          setDropIndicator(null);
        };

        const cleanup = () => {
          window.removeEventListener('pointermove', onPointerMove);
          window.removeEventListener('pointerup', onPointerUp);
          window.removeEventListener('pointercancel', onPointerCancel);
          setDraggingRow(null);
          setDropIndicator(null);
          setOutlineRowGhost(null);
        };

        const onPointerUp = () => {
          const drop = latestDrop;
          cleanup();
          if (!drop) return;
          if (drop.position === 'inside' || drop.targetIndex === null) {
            commitBoard((prev) =>
              moveOutlineSubtreeAcrossSplits(
                prev,
                fromSplitId,
                fromIndex,
                drop.splitId,
                null
              )
            );
            setActiveSplitId(drop.splitId);
            return;
          }

          const destItems = getPaneItems(drop.splitId);
          const slot =
            drop.position === 'before'
              ? drop.targetIndex
              : getSubtreeRange(destItems, drop.targetIndex).end + 1;
          commitBoard((prev) =>
            moveOutlineSubtreeAcrossSplits(
              prev,
              fromSplitId,
              fromIndex,
              drop.splitId,
              slot
            )
          );
          setActiveSplitId(drop.splitId);
        };

        const onPointerCancel = () => {
          cleanup();
        };

        window.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', onPointerUp);
        window.addEventListener('pointercancel', onPointerCancel);
      },
      [commitBoard, readOnly, tr]
    );

    // Pointer-event Split header drag-to-reorder in Outline mode
    const startSplitHeaderPointerDrag = useCallback(
      (
        e: React.PointerEvent<HTMLElement>,
        fromSplitId: string,
        splitTitle: string
      ) => {
        if (readOnly || e.button !== 0 || splitPanes.length <= 1) return;
        e.preventDefault();
        e.stopPropagation();

        setDraggingSplitId(fromSplitId);
        let latestSplitDrop: SplitDropIndicatorState | null = null;
        let hasMoved = false;
        const startX = e.clientX;
        const startY = e.clientY;

        const onPointerMove = (ev: PointerEvent) => {
          if (!hasMoved && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 3) {
            return;
          }
          hasMoved = true;
          setSplitDragGhost({
            title: splitTitle,
            x: ev.clientX,
            y: ev.clientY,
          });

          const hitEls = document.elementsFromPoint(ev.clientX, ev.clientY);
          const targetSplitEl = hitEls.find(
            (el) =>
              el instanceof HTMLElement &&
              Boolean(el.dataset.todoSplitDropId) &&
              el.dataset.todoSplitDropId !== fromSplitId
          ) as HTMLElement | undefined;

          if (!targetSplitEl) {
            latestSplitDrop = null;
            setSplitDropIndicator(null);
            return;
          }

          const targetSplitId = targetSplitEl.dataset.todoSplitDropId!;
          const rect = targetSplitEl.getBoundingClientRect();
          const position: 'before' | 'after' =
            ev.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
          latestSplitDrop = { targetSplitId, position };
          setSplitDropIndicator(latestSplitDrop);
        };

        const cleanup = () => {
          window.removeEventListener('pointermove', onPointerMove);
          window.removeEventListener('pointerup', onPointerUp);
          window.removeEventListener('pointercancel', onPointerCancel);
          setDraggingSplitId(null);
          setSplitDropIndicator(null);
          setSplitDragGhost(null);
        };

        const onPointerUp = () => {
          const drop = latestSplitDrop;
          cleanup();
          if (!drop) return;
          const { board: nextBoard, nextActiveSplitId } = reorderBoardSplitPanes(
            localBoardRef.current,
            fromSplitId,
            drop.targetSplitId,
            drop.position,
            tr('分栏 1', 'Split 1')
          );
          if (nextBoard === localBoardRef.current) return;
          const serialized = serializeTodoBoard(nextBoard);
          localBoardRef.current = nextBoard;
          lastEmittedContentRef.current = serialized;
          setLocalBoard(nextBoard);
          onChange(serialized);
          setActiveSplitId(nextActiveSplitId);
        };

        const onPointerCancel = () => {
          cleanup();
        };

        window.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', onPointerUp);
        window.addEventListener('pointercancel', onPointerCancel);
      },
      [onChange, readOnly, splitPanes.length, tr]
    );

    const handleUpdateItemText = useCallback(
      (splitId: string, item: TodoOutlineItem, rawNextText: string) => {
        if (
          !composingRef.current &&
          item.kind === 'task' &&
          /^#{1,2}\s/.test(rawNextText)
        ) {
          const stripped = rawNextText.replace(/^#{1,2}\s+/, '');
          commitSplitItems(splitId, (prevItems) =>
            prevItems.map((it) =>
              it.id === item.id
                ? {
                    ...it,
                    kind: 'section',
                    depth: 0,
                    done: false,
                    status: undefined,
                    text: stripped,
                    updatedAt: Date.now(),
                  }
                : it
            )
          );
          requestItemFocus(item.id, 'main', 0);
          return;
        }

        commitSplitItems(splitId, (prevItems) =>
          prevItems.map((it) =>
            it.id === item.id
              ? { ...it, text: rawNextText, updatedAt: Date.now() }
              : it
          )
        );
      },
      [commitSplitItems, requestItemFocus]
    );

    const handleDeleteItem = useCallback(
      (
        splitId: string,
        paneItems: readonly TodoOutlineItem[],
        paneVisibleIndices: readonly number[],
        index: number,
        focusPrevious = false
      ) => {
        if (readOnly) return;
        const target = paneItems[index];
        if (!target) return;

        if (paneItems.length <= 1) {
          const fresh = createTodoOutlineItem({ text: '' });
          commitSplitItems(splitId, () => [fresh]);
          if (focusPrevious) {
            requestItemFocus(fresh.id, 'main', 0);
          }
          return;
        }

        const visPos = paneVisibleIndices.indexOf(index);
        const prevVisibleIdx =
          visPos > 0 ? paneVisibleIndices[visPos - 1] : index > 0 ? index - 1 : 1;
        const nextFocusId = paneItems[prevVisibleIdx]?.id || null;

        commitSplitItems(splitId, (prevItems) =>
          prevItems.filter((_, idx) => idx !== index)
        );

        if (focusPrevious && nextFocusId) {
          requestItemFocus(nextFocusId, 'main', 'end');
        }
      },
      [commitSplitItems, readOnly, requestItemFocus]
    );

    const handleDeleteKanbanCard = useCallback(
      (card: KanbanCardProjection) => {
        if (readOnly) return;
        const { start, end } = getSubtreeRange(activeKanbanPane.items, card.itemIndex);
        if (editingCardId === card.item.id) {
          setEditingCardId(null);
        }
        commitSplitItems(resolvedActiveSplitId, (prevItems) => {
          const remaining = prevItems.filter((_, idx) => idx < start || idx > end);
          return remaining.length > 0 ? remaining : [createTodoOutlineItem({ text: '' })];
        });
      },
      [activeKanbanPane.items, commitSplitItems, editingCardId, readOnly, resolvedActiveSplitId]
    );

    const handleCreateKanbanCardInColumn = useCallback(
      (columnStatus: TodoTaskStatus, rawTitle?: string, initialImages?: TodoCardImage[]) => {
        if (readOnly || parsed.parseError) return;
        const text = (rawTitle ?? columnDrafts[columnStatus]).trim();
        if (!text && (!initialImages || initialImages.length === 0)) return;

        const created = createTodoOutlineItem({
          kind: 'task',
          text: text || tr('图片待办', 'Image task'),
          status: columnStatus,
          done: columnStatus === 'done',
          depth: 0,
          images: initialImages || [],
        });

        commitSplitItems(resolvedActiveSplitId, (prevItems) =>
          isBlankPlaceholderBoard(prevItems) ? [created] : [...prevItems, created]
        );

        if (rawTitle === undefined) {
          setColumnDrafts((prev) => ({ ...prev, [columnStatus]: '' }));
        }
      },
      [columnDrafts, commitSplitItems, parsed.parseError, readOnly, resolvedActiveSplitId, tr]
    );

    const handleAppendBottomTask = useCallback(
      (targetSplitId?: string) => {
        if (readOnly || parsed.parseError) return;
        const splitId = targetSplitId || resolvedActiveSplitId;
        setActiveSplitId(splitId);

        // Keep 'todo' (未完成) filter intact! Only clear filters that would hide a brand-new blank task.
        if (statusFilter === 'done') {
          setStatusFilter('todo');
        }
        if (hasNarrowingSearchFilter) {
          clearNarrowingFilters();
        }

        const pane =
          splitPanes.find((p) => p.id === splitId) || splitPanes[0];
        if (pane.collapsed) {
          commitBoard((prev) => toggleBoardSplitCollapsed(prev, splitId, false));
        }
        const last = pane.items[pane.items.length - 1];
        if (
          last &&
          last.kind === 'task' &&
          last.text === '' &&
          !last.done &&
          !last.note &&
          last.images.length === 0
        ) {
          requestItemFocus(last.id, 'main', 0);
          return;
        }
        const created = createTodoOutlineItem({
          kind: 'task',
          text: '',
          depth: 0,
        });
        commitBoard((prev) => {
          const uncollapsed = toggleBoardSplitCollapsed(prev, splitId, false);
          return updateBoardSplitItems(uncollapsed, splitId, (prevItems) => [
            ...prevItems,
            created,
          ]);
        });
        requestItemFocus(created.id, 'main', 0);
      },
      [
        clearNarrowingFilters,
        commitBoard,
        hasNarrowingSearchFilter,
        parsed.parseError,
        readOnly,
        requestItemFocus,
        resolvedActiveSplitId,
        splitPanes,
        statusFilter,
      ]
    );

    const handleRowKeyDown = useCallback(
      (
        e: React.KeyboardEvent<HTMLTextAreaElement>,
        splitId: string,
        paneItems: readonly TodoOutlineItem[],
        paneVisibleIndices: readonly number[],
        item: TodoOutlineItem,
        index: number
      ) => {
        if (
          e.nativeEvent.isComposing ||
          composingRef.current ||
          e.keyCode === 229
        ) {
          return;
        }

        const isMod = e.ctrlKey || e.metaKey;
        const input = e.currentTarget;
        const selStart = input.selectionStart ?? item.text.length;
        const selEnd = input.selectionEnd ?? item.text.length;

        // Ctrl+Enter / Cmd+Enter -> toggle task done
        if (e.key === 'Enter' && isMod && !e.shiftKey && !e.altKey) {
          if (item.kind === 'task') {
            e.preventDefault();
            const nextStatus: TodoTaskStatus = item.done ? 'todo' : 'done';
            commitSplitItems(splitId, (prevItems) =>
              setOutlineItemStatus(prevItems, index, nextStatus)
            );
            requestItemFocus(item.id, 'main', selStart);
          }
          return;
        }

        // Shift+Enter -> expand & focus inline note
        if (e.key === 'Enter' && e.shiftKey && !isMod && !e.altKey) {
          e.preventDefault();
          requestItemFocus(item.id, 'note', 'end');
          return;
        }

        // Enter -> split line or insert new sibling/child row
        if (e.key === 'Enter' && !isMod && !e.shiftKey && !e.altKey) {
          e.preventDefault();
          const beforeText = item.text.slice(0, selStart);
          const afterText = item.text.slice(selEnd);

          if (item.kind === 'section') {
            const newTask = createTodoOutlineItem({
              kind: 'task',
              text: afterText,
              depth: 0,
            });
            commitSplitItems(splitId, (prevItems) => {
              const next = [...prevItems];
              next[index] = { ...item, text: beforeText, updatedAt: Date.now() };
              next.splice(index + 1, 0, newTask);
              return next;
            });
            requestItemFocus(newTask.id, 'main', 0);
            return;
          }

          const { end: subtreeEnd } = getSubtreeRange(paneItems, index);
          const hasChildren = subtreeEnd > index;
          const atLineEnd = selStart === item.text.length && selEnd === item.text.length;

          let insertAt = index + 1;
          let nextDepth = item.depth;

          if (atLineEnd && hasChildren) {
            if (item.collapsed) {
              insertAt = subtreeEnd + 1;
              nextDepth = item.depth;
            } else {
              insertAt = index + 1;
              nextDepth = Math.min(MAX_OUTLINE_DEPTH, item.depth + 1);
            }
          }

          const newTask = createTodoOutlineItem({
            kind: 'task',
            text: afterText,
            depth: nextDepth,
          });

          commitSplitItems(splitId, (prevItems) => {
            const next = [...prevItems];
            next[index] = { ...item, text: beforeText, updatedAt: Date.now() };
            next.splice(insertAt, 0, newTask);
            return next;
          });
          requestItemFocus(newTask.id, 'main', 0);
          return;
        }

        // Tab / Shift+Tab -> indent or outdent subtree
        if (e.key === 'Tab' && !isMod && !e.altKey) {
          e.preventDefault();
          if (item.kind !== 'task') return;
          commitSplitItems(splitId, (prevItems) =>
            e.shiftKey
              ? outdentItemSubtree(prevItems, index)
              : indentItemSubtree(prevItems, index)
          );
          requestItemFocus(item.id, 'main', selStart);
          return;
        }

        // Alt+ArrowUp / Alt+ArrowDown -> move item + subtree
        if (
          (e.key === 'ArrowUp' || e.key === 'ArrowDown') &&
          e.altKey &&
          !isMod &&
          !e.shiftKey
        ) {
          e.preventDefault();
          const dir = e.key === 'ArrowUp' ? 'up' : 'down';
          commitSplitItems(splitId, (prevItems) =>
            moveItemSubtree(prevItems, index, dir)
          );
          requestItemFocus(item.id, 'main', selStart);
          return;
        }

        // ArrowUp / ArrowDown -> navigate across currently visible rows in this split
        if (
          (e.key === 'ArrowUp' || e.key === 'ArrowDown') &&
          !e.altKey &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.shiftKey
        ) {
          const isSingleVisualLine = input.scrollHeight <= 34;
          const atStart = selStart === 0 && selEnd === 0;
          const atEnd = selStart === item.text.length && selEnd === item.text.length;
          const shouldJumpRow =
            isSingleVisualLine ||
            (e.key === 'ArrowUp' ? atStart : atEnd);
          if (!shouldJumpRow) return;

          const visPos = paneVisibleIndices.indexOf(index);
          if (visPos === -1) return;
          const targetVisIdx =
            e.key === 'ArrowUp'
              ? paneVisibleIndices[visPos - 1]
              : paneVisibleIndices[visPos + 1];
          if (targetVisIdx !== undefined && paneItems[targetVisIdx]) {
            e.preventDefault();
            requestItemFocus(
              paneItems[targetVisIdx].id,
              'main',
              e.key === 'ArrowUp' ? 'end' : 'start'
            );
          }
          return;
        }

        // Backspace at column 0:
        //  1) If indented subtask (`depth > 0`), outdent by 1 level FIRST instead of deleting/merging!
        //  2) If empty section header, convert back to top-level task.
        //  3) Otherwise delete empty row or merge with previous visible task.
        if (e.key === 'Backspace' && !isMod && !e.altKey && selStart === 0 && selEnd === 0) {
          if (item.kind === 'task' && item.depth > 0) {
            e.preventDefault();
            commitSplitItems(splitId, (prevItems) =>
              outdentItemSubtree(prevItems, index)
            );
            requestItemFocus(item.id, 'main', 0);
            return;
          }

          if (item.kind === 'section' && item.text.length === 0) {
            e.preventDefault();
            commitSplitItems(splitId, (prevItems) =>
              prevItems.map((it) =>
                it.id === item.id
                  ? { ...it, kind: 'task', depth: 0, updatedAt: Date.now() }
                  : it
              )
            );
            requestItemFocus(item.id, 'main', 0);
            return;
          }

          const hasNote = Boolean(item.note && item.note.trim().length > 0);
          const hasImages = item.images.length > 0;

          if (item.text.length === 0 && !hasNote && !hasImages) {
            if (paneItems.length > 1) {
              e.preventDefault();
              handleDeleteItem(splitId, paneItems, paneVisibleIndices, index, true);
            }
            return;
          }

          const visPos = paneVisibleIndices.indexOf(index);
          const prevIdx = visPos > 0 ? paneVisibleIndices[visPos - 1] : index - 1;
          const prevItem = prevIdx >= 0 ? paneItems[prevIdx] : undefined;
          if (item.kind === 'task' && prevItem && prevItem.kind === 'task') {
            e.preventDefault();
            const joinOffset = prevItem.text.length;
            const mergedText = `${prevItem.text}${item.text}`;
            const mergedNote =
              [prevItem.note, item.note]
                .filter((s): s is string => Boolean(s && s.trim()))
                .join('\n') || undefined;
            const mergedImages = [...prevItem.images, ...item.images];

            commitSplitItems(splitId, (prevItems) =>
              prevItems
                .map((it, idx) =>
                  idx === prevIdx
                    ? {
                        ...it,
                        text: mergedText,
                        note: mergedNote,
                        images: mergedImages,
                        updatedAt: Date.now(),
                      }
                    : it
                )
                .filter((_, idx) => idx !== index)
            );
            requestItemFocus(prevItem.id, 'main', joinOffset);
          }
        }
      },
      [commitSplitItems, handleDeleteItem, requestItemFocus]
    );

    const handleRowPaste = useCallback(
      (
        e: React.ClipboardEvent<HTMLTextAreaElement>,
        splitId: string,
        item: TodoOutlineItem,
        index: number
      ) => {
        if (readOnly) return;
        const imageFiles = extractClipboardImageFiles(e.clipboardData);
        if (imageFiles.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          void attachImagesToItem(item.id, imageFiles);
          return;
        }

        const rawText = e.clipboardData?.getData('text/plain') || '';
        if (!rawText.includes('\n')) return;

        const parsedItems = parseMultiLinePaste(
          rawText,
          item.kind === 'task' ? item.depth : 0
        );
        if (parsedItems.length === 0) return;

        e.preventDefault();
        e.stopPropagation();

        const isCurrentEmpty =
          item.text.trim().length === 0 &&
          !item.note?.trim() &&
          item.images.length === 0;

        commitSplitItems(splitId, (prevItems) => {
          const next = [...prevItems];
          if (isCurrentEmpty) {
            next.splice(index, 1, ...parsedItems);
          } else {
            next.splice(index + 1, 0, ...parsedItems);
          }
          return next;
        });

        const lastInserted = parsedItems[parsedItems.length - 1];
        requestItemFocus(lastInserted.id, 'main', 'end');
        onNotify?.(
          tr(
            `已智能拆解 ${parsedItems.length} 条待办`,
            `Smart-pasted ${parsedItems.length} outline items`
          )
        );
      },
      [attachImagesToItem, commitSplitItems, onNotify, readOnly, requestItemFocus, tr]
    );

    const renderInlineRichSegments = (item: TodoOutlineItem) => {
      if (!item.text.trim()) {
        return (
          <span className="text-ink-muted/45 select-none">
            {item.kind === 'section'
              ? tr('未命名分组', 'Untitled section')
              : tr('输入待办内容…', 'Type a task…')}
          </span>
        );
      }

      const { segments } = parseInlineTokens(item.text);
      return segments.map((seg, sIdx) => {
        if (seg.type === 'tag') {
          const isTagActive =
            activeTag !== null &&
            activeTag.toLowerCase() === seg.tag.toLowerCase();
          return (
            <button
              key={`${item.id}-seg-${sIdx}`}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setActiveTag((prev) =>
                  prev && prev.toLowerCase() === seg.tag.toLowerCase()
                    ? null
                    : seg.tag
                );
              }}
              title={tr(`按 #${seg.tag} 筛选`, `Filter by #${seg.tag}`)}
              className={`inline-flex items-center px-1.5 py-0.5 rounded text-[11px] leading-4 font-medium hover:underline cursor-pointer align-middle transition-colors ${
                isTagActive
                  ? 'bg-accent text-accent-fg'
                  : 'bg-accent-soft text-accent'
              }`}
            >
              {seg.raw}
            </button>
          );
        }

        if (seg.type === 'priority') {
          return (
            <span
              key={`${item.id}-seg-${sIdx}`}
              className={
                seg.priority === 'urgent'
                  ? 'inline-flex items-center px-1.5 py-0.5 rounded bg-red-500/12 text-red-600 dark:text-red-400 text-[11px] leading-4 font-medium align-middle'
                  : seg.priority === 'low'
                    ? 'inline-flex items-center px-1.5 py-0.5 rounded bg-subtle text-ink-muted text-[11px] leading-4 font-medium align-middle'
                    : 'inline-flex items-center px-1.5 py-0.5 rounded bg-amber-500/12 text-amber-600 dark:text-amber-400 text-[11px] leading-4 font-medium align-middle'
              }
            >
              {seg.raw}
            </span>
          );
        }

        if (seg.type === 'due') {
          return (
            <span
              key={`${item.id}-seg-${sIdx}`}
              className="inline-flex items-center px-1.5 py-0.5 rounded bg-subtle text-ink-secondary text-[11px] leading-4 tabular-nums align-middle"
            >
              {seg.raw}
            </span>
          );
        }

        return (
          <span
            key={`${item.id}-seg-${sIdx}`}
            className={
              item.done
                ? 'line-through text-ink-muted'
                : item.kind === 'section'
                  ? 'text-ink font-semibold'
                  : 'text-ink'
            }
          >
            {seg.raw}
          </span>
        );
      });
    };

    const renderSharedHeaderAndFilters = () => {
      const hasAnyFilter =
        activeViewMode === 'outline' ? hasActiveOutlineFilter : hasActiveBoardFilter;

      return (
        <>
          {/* Non-destructive JSON recovery banner (with self-contained reset if file on disk was corrupted) */}
          {parsed.parseError && (
            <div
              role="alert"
              className="mb-6 px-4 py-2.5 rounded-lg border border-red-500/30 bg-red-500/5 flex items-center justify-between gap-3 text-xs"
            >
              <div className="flex items-center gap-2 text-red-600 dark:text-red-400 min-w-0">
                <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {tr(
                    `当前待办文件格式有误：${parsed.parseError}`,
                    `Corrupted .todo file format: ${parsed.parseError}`
                  )}
                </span>
              </div>
              {!readOnly && (
                <button
                  type="button"
                  onClick={() => {
                    const fresh = createInitialTodoBoard(fallbackTitle);
                    const serialized = serializeTodoBoard(fresh);
                    localBoardRef.current = fresh;
                    lastEmittedContentRef.current = serialized;
                    setLocalBoard(fresh);
                    onChange(serialized);
                  }}
                  className="px-2.5 py-1 rounded-md border border-hairline bg-surface text-ink hover:bg-subtle whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {tr('重置为空白待办', 'Reset to blank todo')}
                </button>
              )}
            </div>
          )}

          {/* Header Row: Title + Progress + In-Page Dual-Mode Switcher + Search + Export */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <input
              type="text"
              value={board.title}
              disabled={readOnly || Boolean(parsed.parseError)}
              aria-label={tr('待办清单标题', 'Todo title')}
              placeholder={tr('无标题待办', 'Untitled Todo')}
              onCompositionStart={() => {
                composingRef.current = true;
              }}
              onCompositionEnd={() => {
                composingRef.current = false;
              }}
              onChange={(e) =>
                commitBoard((prev) => ({ ...prev, title: e.target.value }))
              }
              onKeyDown={(e) => {
                if (
                  e.nativeEvent.isComposing ||
                  composingRef.current ||
                  e.keyCode === 229
                ) {
                  return;
                }
                if (
                  activeViewMode === 'outline' &&
                  (e.key === 'Enter' || e.key === 'ArrowDown') &&
                  primaryPaneVisibleIndices.length > 0
                ) {
                  e.preventDefault();
                  const firstVisible = board.items[primaryPaneVisibleIndices[0]];
                  if (firstVisible) {
                    requestItemFocus(firstVisible.id, 'main', 'end');
                  }
                }
              }}
              className="flex-1 min-w-[180px] text-2xl font-bold tracking-tight text-ink bg-transparent outline-none placeholder:text-ink-muted/45"
            />

            <div className="flex items-center gap-2 shrink-0">
              {/* Mini progress bar + done/total */}
              <div
                className="flex items-center gap-2 mr-1"
                title={tr(
                  `已完成 ${stats.done} / 共 ${stats.total} 项 (${stats.completionPercent}%)`,
                  `Completed ${stats.done} of ${stats.total} (${stats.completionPercent}%)`
                )}
              >
                <svg
                  viewBox="0 0 64 6"
                  className="w-16 h-1.5 rounded-full overflow-hidden shrink-0"
                  aria-hidden="true"
                >
                  <rect
                    x="0"
                    y="0"
                    width="64"
                    height="6"
                    rx="3"
                    className="fill-subtle"
                  />
                  <rect
                    x="0"
                    y="0"
                    width={Math.round((64 * stats.completionPercent) / 100)}
                    height="6"
                    rx="3"
                    className="fill-accent"
                  />
                </svg>
                <span className="tabular-nums text-xs text-ink-muted whitespace-nowrap">
                  {stats.done}/{stats.total}
                </span>
              </div>

              {/* In-page Dual-Mode Switcher: 大纲 (Outline) <-> 看板 (Board) */}
              <div
                role="group"
                aria-label={tr('切换大纲与看板视图', 'Switch between Outline and Board view')}
                className="flex items-center gap-0.5 p-0.5 rounded-lg bg-subtle border border-hairline shrink-0"
              >
                <button
                  type="button"
                  aria-pressed={activeViewMode === 'outline'}
                  onClick={() => handleSwitchViewMode('outline')}
                  className={`h-6 px-2 rounded-md text-[11px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                    activeViewMode === 'outline'
                      ? 'bg-surface text-ink shadow-2xs'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  <ListTree className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>{tr('大纲', 'Outline')}</span>
                </button>
                <button
                  type="button"
                  aria-pressed={activeViewMode === 'board'}
                  onClick={() => handleSwitchViewMode('board')}
                  className={`h-6 px-2 rounded-md text-[11px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                    activeViewMode === 'board'
                      ? 'bg-surface text-ink shadow-2xs'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  <StretchHorizontal className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>{tr('看板', 'Board')}</span>
                </button>
              </div>

              {/* Subtle divider between view switcher and utility icons */}
              <span className="h-4 w-px bg-hairline/80 mx-0.5 shrink-0" aria-hidden="true" />

              {/* Inline expandable search */}
              {searchOpen || searchQuery ? (
                <div className="relative flex items-center">
                  <Search
                    className="w-3.5 h-3.5 text-ink-muted absolute left-2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    aria-label={tr('搜索待办内容', 'Search tasks')}
                    placeholder={tr('搜索待办…', 'Search…')}
                    onCompositionStart={() => {
                      composingRef.current = true;
                    }}
                    onCompositionEnd={() => {
                      composingRef.current = false;
                    }}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onBlur={() => {
                      if (!searchQuery.trim()) setSearchOpen(false);
                    }}
                    onKeyDown={(e) => {
                      if (
                        e.nativeEvent.isComposing ||
                        composingRef.current ||
                        e.keyCode === 229
                      ) {
                        return;
                      }
                      if (e.key === 'Escape') {
                        e.preventDefault();
                        setSearchQuery('');
                        setSearchOpen(false);
                      }
                    }}
                    className="h-7 w-36 sm:w-44 pl-7 pr-6 rounded-md border border-hairline bg-subtle/60 text-xs text-ink placeholder:text-ink-muted/70 focus:outline-none focus:border-accent"
                  />
                  <button
                    type="button"
                    aria-label={tr('关闭搜索', 'Clear search')}
                    onClick={() => {
                      setSearchQuery('');
                      setSearchOpen(false);
                    }}
                    className="absolute right-1.5 text-ink-muted hover:text-ink cursor-pointer"
                  >
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  aria-label={tr('搜索待办', 'Search tasks')}
                  title={tr('搜索待办', 'Search tasks')}
                  onClick={() => {
                    setSearchOpen(true);
                    window.setTimeout(() => searchInputRef.current?.focus(), 0);
                  }}
                  className="w-7 h-7 rounded-md text-ink-muted hover:text-ink hover:bg-subtle flex items-center justify-center transition-colors cursor-pointer shrink-0"
                >
                  <Search className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}

              {/* Expand All / Collapse All (Outline mode only) */}
              {activeViewMode === 'outline' && aggregateCollapsibleInfo.collapsibleCount > 0 && (
                <button
                  type="button"
                  onClick={handleToggleAllCollapse}
                  aria-label={
                    aggregateCollapsibleInfo.anyCollapsed
                      ? tr('全部展开', 'Expand all')
                      : tr('全部折叠', 'Collapse all')
                  }
                  title={
                    aggregateCollapsibleInfo.anyCollapsed
                      ? tr('全部展开', 'Expand all')
                      : tr('全部折叠', 'Collapse all')
                  }
                  className="w-7 h-7 rounded-md text-ink-muted hover:text-ink hover:bg-subtle flex items-center justify-center transition-colors cursor-pointer shrink-0"
                >
                  <ListTree className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}

              {/* File-level Priority selector (setting Low hides filename pending badge) */}
              {!readOnly && !parsed.parseError && (() => {
                const boardPriOpt = getSplitPriorityOption(board.priority);
                const isBoardPriOpen = openPriorityMenuId === 'board';
                return (
                  <div className="relative shrink-0" data-todo-priority-popover="true">
                    <button
                      type="button"
                      data-testid="todo-board-priority-btn"
                      aria-haspopup="menu"
                      aria-expanded={isBoardPriOpen}
                      aria-label={tr('设置待办文件优先级', 'Set file priority')}
                      title={
                        boardPriOpt
                          ? tr(
                              `文件优先级：${boardPriOpt.zh}（点击修改，设为低优时文件名不显示未完成角标）`,
                              `File priority: ${boardPriOpt.en} (click to change; Low hides filename badge)`
                            )
                          : tr(
                              '设置待办文件优先级（设为低优时文件名不显示未完成角标）',
                              'Set file priority (Low hides filename badge)'
                            )
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenPriorityMenuId((cur) => (cur === 'board' ? null : 'board'));
                      }}
                      className={`h-7 px-2 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        boardPriOpt
                          ? boardPriOpt.pillClass
                          : 'border-transparent text-ink-muted hover:text-ink hover:bg-subtle'
                      }`}
                    >
                      <Flag className="w-3 h-3 shrink-0" aria-hidden="true" />
                      {boardPriOpt && <span>{tr(boardPriOpt.zh, boardPriOpt.en)}</span>}
                    </button>

                    {isBoardPriOpen && (
                      <div
                        role="menu"
                        data-testid="todo-board-priority-menu"
                        className="absolute right-0 top-full mt-1 z-30 w-44 rounded-lg border border-hairline bg-surface shadow-lg py-1 text-xs"
                      >
                        <div className="px-2.5 py-1 text-[10px] font-medium text-ink-muted select-none">
                          {tr('文件优先级', 'File Priority')}
                        </div>
                        {SPLIT_PRIORITY_OPTIONS.map((opt) => {
                          const isSelected = board.priority === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              role="menuitemradio"
                              aria-checked={isSelected}
                              data-testid={`todo-board-priority-option-${opt.id}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                commitBoard((prev) =>
                                  updateBoardDocumentMeta(prev, {
                                    priority: isSelected ? null : opt.id,
                                  })
                                );
                                setOpenPriorityMenuId(null);
                                onNotify?.(
                                  isSelected
                                    ? tr('已清除文件优先级', 'Cleared file priority')
                                    : opt.id === 'low'
                                      ? tr(
                                          '已设为低优先级（文件名将隐藏未完成角标）',
                                          'Set to Low priority (filename badge hidden)'
                                        )
                                      : tr(
                                          `文件优先级已设为：${opt.zh}`,
                                          `File priority set to ${opt.en}`
                                        )
                                );
                              }}
                              className={`w-full px-2.5 py-1.5 flex items-center gap-2 text-left hover:bg-subtle transition-colors cursor-pointer ${
                                isSelected ? 'text-ink font-medium bg-subtle/60' : 'text-ink-secondary'
                              }`}
                            >
                              <span
                                className={`w-2 h-2 rounded-full shrink-0 ${opt.dotClass}`}
                                aria-hidden="true"
                              />
                              <span className="flex-1 truncate">
                                {tr(opt.zh, opt.en)}
                                {opt.id === 'low' && (
                                  <span className="ml-1 text-[10px] text-ink-muted font-normal">
                                    {tr('不显示角标', 'no badge')}
                                  </span>
                                )}
                              </span>
                              {isSelected && (
                                <Check className="w-3 h-3 text-accent shrink-0" aria-hidden="true" />
                              )}
                            </button>
                          );
                        })}
                        {board.priority && (
                          <button
                            type="button"
                            role="menuitem"
                            data-testid="todo-board-priority-option-clear"
                            onClick={(e) => {
                              e.stopPropagation();
                              commitBoard((prev) =>
                                updateBoardDocumentMeta(prev, { priority: null })
                              );
                              setOpenPriorityMenuId(null);
                            }}
                            className="w-full mt-0.5 pt-1 border-t border-hairline/70 px-2.5 py-1.5 text-left text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer"
                          >
                            {tr('清除优先级', 'Clear priority')}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Toggle filename unfinished-count dot/badge visibility */}
              {!readOnly && !parsed.parseError && (
                <button
                  type="button"
                  data-testid="todo-toggle-pending-badge"
                  aria-pressed={!board.hidePendingBadge}
                  aria-label={
                    board.hidePendingBadge
                      ? tr('开启文件名未完成角标', 'Show filename pending badge')
                      : tr('关闭文件名未完成角标', 'Hide filename pending badge')
                  }
                  title={
                    board.hidePendingBadge
                      ? tr(
                          '已关闭文件名未完成数量角标（点击重新开启）',
                          'Filename pending badge is hidden (click to show)'
                        )
                      : tr(
                          '在文件名显示未完成数量角标（点击关闭）',
                          'Showing pending count badge on filename (click to hide)'
                        )
                  }
                  onClick={() => {
                    const nextHidden = !board.hidePendingBadge;
                    commitBoard((prev) =>
                      updateBoardDocumentMeta(prev, { hidePendingBadge: nextHidden })
                    );
                    onNotify?.(
                      nextHidden
                        ? tr('已关闭此文件的未完成角标显示', 'Hidden pending badge for this file')
                        : tr('已开启此文件的未完成角标显示', 'Enabled pending badge for this file')
                    );
                  }}
                  className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                    board.hidePendingBadge
                      ? 'text-ink-muted/75 bg-subtle hover:text-ink'
                      : 'text-ink-muted hover:text-ink hover:bg-subtle'
                  }`}
                >
                  {board.hidePendingBadge ? (
                    <BellOff className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <Bell className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </button>
              )}

              {/* Export to Markdown */}
              {onConvertToMarkdown && (
                <button
                  type="button"
                  onClick={() =>
                    onConvertToMarkdown(
                      todoBoardToMarkdown(board, { isEn }),
                      `${board.title || tr('待办清单', 'Todo List')} (Markdown)`
                    )
                  }
                  aria-label={tr('导出 Markdown', 'Export Markdown')}
                  title={tr('导出为 Markdown 任务清单', 'Export as Markdown checklist')}
                  className="w-7 h-7 rounded-md text-ink-muted hover:text-ink hover:bg-subtle flex items-center justify-center transition-colors cursor-pointer shrink-0"
                >
                  <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          {/* Minimal Filter Bar */}
          <div className="mt-3 pb-3 border-b border-hairline/70 flex flex-wrap items-center gap-1.5 text-xs">
            {activeViewMode === 'outline' ? (
              (
                [
                  { id: 'all', zh: '全部', en: 'All' },
                  { id: 'todo', zh: '未完成', en: 'Active' },
                  { id: 'done', zh: '已完成', en: 'Done' },
                ] as const
              ).map((tab) => {
                const isActive = statusFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => setStatusFilter(tab.id)}
                    className={`px-2 py-0.5 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'text-ink font-medium bg-subtle'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {tr(tab.zh, tab.en)}
                  </button>
                );
              })
            ) : (
              <div className="flex items-center gap-2 text-xs text-ink-muted tabular-nums">
                <span>
                  {tr('未完成', 'To Do')} {stats.todo}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {tr('已完成', 'Done')} {stats.done}
                </span>
              </div>
            )}

            {(outlineMeta.hasHighPriority || outlineMeta.tags.length > 0) && (
              <span
                className="text-hairline select-none px-0.5"
                aria-hidden="true"
              >
                |
              </span>
            )}

            {outlineMeta.hasHighPriority && (
              <button
                type="button"
                aria-pressed={highPriorityOnly}
                onClick={() => setHighPriorityOnly((prev) => !prev)}
                className={`px-1.5 py-0.5 rounded text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  highPriorityOnly
                    ? 'bg-amber-500/22 text-amber-700 dark:text-amber-300 ring-1 ring-amber-500/40'
                    : 'bg-amber-500/12 text-amber-600 dark:text-amber-400 hover:bg-amber-500/18'
                }`}
              >
                {tr('!高优', '!High')}
              </button>
            )}

            {outlineMeta.tags.map((tag) => {
              const isSelected =
                activeTag !== null &&
                activeTag.toLowerCase() === tag.toLowerCase();
              return (
                <button
                  key={tag}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() =>
                    setActiveTag((prev) =>
                      prev && prev.toLowerCase() === tag.toLowerCase()
                        ? null
                        : tag
                    )
                  }
                  className={`px-1.5 py-0.5 rounded text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    isSelected
                      ? 'bg-accent text-accent-fg'
                      : 'bg-accent-soft text-accent hover:opacity-85'
                  }`}
                >
                  #{tag}
                </button>
              );
            })}

            <div className="ml-auto flex items-center gap-0.5 shrink-0">
              {hasNarrowingSearchFilter && (
                <button
                  type="button"
                  onClick={clearNarrowingFilters}
                  className="px-2 py-1 rounded-md text-[11px] text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  {tr('清除筛选', 'Clear filters')}
                </button>
              )}

              {activeViewMode === 'outline' && isMultiSplit && !parsed.parseError && (
                <button
                  type="button"
                  onClick={handleToggleAllSplitsCollapsed}
                  title={
                    allSplitPanesCollapsed
                      ? tr('展开全部分栏', 'Expand all splits')
                      : tr('折叠全部分栏', 'Collapse all splits')
                  }
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-ink-muted hover:text-ink hover:bg-subtle text-[11px] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  {allSplitPanesCollapsed ? (
                    <ChevronRight className="w-3 h-3 shrink-0" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="w-3 h-3 shrink-0" aria-hidden="true" />
                  )}
                  <span>
                    {allSplitPanesCollapsed
                      ? tr('展开分栏', 'Expand')
                      : tr('折叠分栏', 'Collapse')}
                  </span>
                </button>
              )}

              {!readOnly && !parsed.parseError && (
                <button
                  type="button"
                  onClick={handleCreateNewSplit}
                  title={tr(
                    '在当前待办中新建一个独立分栏（Split），纵向排布、支持折叠与跨分栏拖拽',
                    'Add a new vertically stacked Split pane with folding and cross-split task drag-and-drop'
                  )}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-ink-secondary hover:text-ink hover:bg-subtle text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <SplitColumnsSvg className="w-3 h-3 shrink-0" />
                  <span>{tr('新建分栏', 'New Split')}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleCopyFilteredMarkdown()}
                title={tr(
                  '将当前筛选结果一键复制为 Markdown',
                  'Copy currently filtered tasks as Markdown'
                )}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  copiedFilteredMd
                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-medium'
                    : 'text-ink-muted hover:text-ink hover:bg-subtle'
                }`}
              >
                {copiedFilteredMd ? (
                  <>
                    <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>{tr('已复制', 'Copied')}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>{tr('复制', 'Copy')}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </>
      );
    };

    const renderKanbanBoardView = () => {
      if (parsed.parseError) return null;

      return (
        <div className="mt-5 space-y-3">
          {isMultiSplit && (
            <div
              role="tablist"
              aria-label={tr('切换看板分栏', 'Select Split for Board View')}
              className="flex flex-wrap items-center gap-1.5 text-xs"
            >
              {splitPaneViews.map((view) => {
                const isSelected = view.pane.id === resolvedActiveSplitId;
                return (
                  <button
                    key={view.pane.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setActiveSplitId(view.pane.id)}
                    className={`px-2.5 py-1 rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      isSelected
                        ? 'border-accent/50 bg-accent-soft/60 text-ink font-medium'
                        : 'border-hairline bg-canvas text-ink-muted hover:text-ink hover:bg-subtle'
                    }`}
                  >
                    <span>{view.pane.title}</span>
                    <span className="ml-1.5 font-mono tabular-nums text-[11px] text-ink-muted">
                      {view.paneStats.remaining}/{view.paneStats.total}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
            {KANBAN_COLUMNS.map((col) => {
            const colCards = kanbanCards.filter((c) => c.status === col.id);
            const isColDragTarget = kanbanDragOverColumn === col.id;

            return (
              <section
                key={col.id}
                data-kanban-col={col.id}
                aria-label={tr(`${col.zh}列`, `${col.en} column`)}
                className={`rounded-xl border p-3 transition-all min-h-[340px] flex flex-col ${
                  isColDragTarget
                    ? 'border-accent bg-accent/8 ring-2 ring-accent/25'
                    : 'border-hairline bg-subtle/35'
                }`}
              >
                {/* Column Header */}
                <div className="flex items-center justify-between px-1 pb-2.5">
                  <h3 className="text-xs font-semibold text-ink tracking-tight">
                    {tr(col.zh, col.en)}
                  </h3>
                  <span className="text-xs text-ink-muted tabular-nums">
                    {colCards.length}
                  </span>
                </div>

                {/* Quick-Add Auto-Wrap Input Right Inside Column */}
                {!readOnly && (
                  <div className="mb-2.5 flex items-start gap-1.5 rounded-lg border border-hairline bg-surface px-2.5 py-1.5 focus-within:border-accent transition-colors">
                    <Plus
                      className="w-3.5 h-3.5 mt-0.5 text-ink-muted shrink-0"
                      aria-hidden="true"
                    />
                    <textarea
                      rows={1}
                      value={columnDrafts[col.id]}
                      aria-label={tr(
                        `在「${col.zh}」新建卡片`,
                        `Add card to ${col.en}`
                      )}
                      placeholder={tr(col.placeholderZh, col.placeholderEn)}
                      onCompositionStart={() => {
                        composingRef.current = true;
                      }}
                      onCompositionEnd={() => {
                        composingRef.current = false;
                      }}
                      onChange={(e) => {
                        const val = e.target.value;
                        autoResizeTextarea(e.currentTarget, 18);
                        setColumnDrafts((prev) => ({ ...prev, [col.id]: val }));
                      }}
                      onKeyDown={(e) => {
                        if (
                          e.nativeEvent.isComposing ||
                          composingRef.current ||
                          e.keyCode === 229
                        ) {
                          return;
                        }
                        if (e.key === 'Enter' && !e.shiftKey && columnDrafts[col.id].trim()) {
                          e.preventDefault();
                          handleCreateKanbanCardInColumn(col.id);
                          e.currentTarget.style.height = 'auto';
                        }
                      }}
                      onPaste={(e) => {
                        const imgFiles = extractClipboardImageFiles(
                          e.clipboardData
                        );
                        if (imgFiles.length > 0) {
                          e.preventDefault();
                          e.stopPropagation();
                          void (async () => {
                            const imgs = await persistTodoImages(imgFiles);
                            if (imgs.length > 0) {
                              handleCreateKanbanCardInColumn(
                                col.id,
                                columnDrafts[col.id].trim() ||
                                  tr('图片待办', 'Image task'),
                                imgs
                              );
                              setColumnDrafts((prev) => ({
                                ...prev,
                                [col.id]: '',
                              }));
                            }
                          })();
                        }
                      }}
                      className="flex-1 min-w-0 bg-transparent text-xs leading-5 text-ink placeholder:text-ink-muted/55 outline-none resize-none overflow-hidden break-words [overflow-wrap:anywhere]"
                    />
                  </div>
                )}

                {/* Cards Stack */}
                <div className="space-y-2.5 flex-1">
                  {colCards.map((card) => {
                    const subDone = card.subtasks.filter((s) => s.item.done).length;
                    const subTotal = card.subtasks.length;
                    const isCardImgDrop = imageDropOverId === card.item.id;
                    const showCardDropBefore =
                      kanbanDropCardTarget?.cardId === card.item.id &&
                      kanbanDropCardTarget.position === 'before';
                    const showCardDropAfter =
                      kanbanDropCardTarget?.cardId === card.item.id &&
                      kanbanDropCardTarget.position === 'after';

                    return (
                      <article
                        key={card.item.id}
                        data-kanban-card-id={card.item.id}
                        onPointerDown={(e) => startKanbanCardPointerDrag(e, card)}
                        onDragOver={(e) => {
                          if (readOnly) return;
                          const hasFiles = Array.from(
                            e.dataTransfer?.types || []
                          ).includes('Files');
                          if (hasFiles) {
                            e.preventDefault();
                            e.stopPropagation();
                            if (imageDropOverId !== card.item.id) {
                              setImageDropOverId(card.item.id);
                            }
                          }
                        }}
                        onDragLeave={(e) => {
                          if (
                            !e.relatedTarget ||
                            !e.currentTarget.contains(e.relatedTarget as Node)
                          ) {
                            if (imageDropOverId === card.item.id) {
                              setImageDropOverId(null);
                            }
                          }
                        }}
                        onDrop={(e) => {
                          if (readOnly) return;
                          setImageDropOverId(null);
                          const droppedImgs = Array.from(
                            e.dataTransfer?.files || []
                          ).filter((f) => f.type.startsWith('image/'));
                          if (droppedImgs.length > 0) {
                            e.preventDefault();
                            e.stopPropagation();
                            void attachImagesToItem(card.item.id, droppedImgs);
                          }
                        }}
                        onClick={() => {
                          if (suppressNextCardClickRef.current) return;
                          setModalTagDraft('');
                          setModalSubtaskDraft('');
                          setEditingCardId(card.item.id);
                        }}
                        className={`relative group rounded-xl border bg-surface p-3 transition-colors select-none ${
                          readOnly ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'
                        } ${
                          isCardImgDrop
                            ? 'border-accent ring-1 ring-accent'
                            : 'border-hairline hover:border-accent/45'
                        } ${
                          kanbanDraggingCardId === card.item.id
                            ? 'opacity-35 ring-1 ring-dashed ring-accent/60'
                            : ''
                        }`}
                      >
                        {showCardDropBefore && (
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute left-1 right-1 -top-1.5 h-0.5 bg-accent rounded-full z-10"
                          />
                        )}
                        {showCardDropAfter && (
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute left-1 right-1 -bottom-1.5 h-0.5 bg-accent rounded-full z-10"
                          />
                        )}
                        {/* Optional Section Group Kicker */}
                        {card.sectionTitle && (
                          <div className="mb-1 text-[11px] text-ink-muted truncate">
                            {card.sectionTitle}
                          </div>
                        )}

                        {/* Card Title + Direct Checkbox + Quick Move / Delete */}
                        <div className="flex items-start gap-2">
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={card.status === 'done'}
                            disabled={readOnly}
                            aria-label={
                              card.status === 'done'
                                ? tr(
                                    `标记「${card.cleanTitle || '待办'}」为未完成`,
                                    `Mark "${card.cleanTitle || 'task'}" incomplete`
                                  )
                                : tr(
                                    `完成「${card.cleanTitle || '待办'}」`,
                                    `Complete "${card.cleanTitle || 'task'}"`
                                  )
                            }
                            onClick={(e) => {
                              e.stopPropagation();
                              const nextSt: TodoTaskStatus =
                                card.status === 'done' ? 'todo' : 'done';
                              commitSplitItems(resolvedActiveSplitId, (prevItems) =>
                                setOutlineItemStatus(
                                  prevItems,
                                  card.itemIndex,
                                  nextSt
                                )
                              );
                            }}
                            className={`mt-0.5 w-4 h-4 rounded-[5px] border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                              card.status === 'done'
                                ? 'bg-accent border-accent text-accent-fg'
                                : 'border-ink-muted/45 hover:border-accent bg-transparent text-transparent'
                            }`}
                          >
                            <Check className="w-3 h-3" aria-hidden="true" />
                          </button>

                          <div
                            className={`flex-1 min-w-0 text-[13px] font-medium leading-5 break-words [overflow-wrap:anywhere] ${
                              card.status === 'done'
                                ? 'line-through text-ink-muted'
                                : 'text-ink'
                            }`}
                          >
                            {card.cleanTitle || tr('未命名待办', 'Untitled task')}
                          </div>

                          {!readOnly && (
                            <div className="opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteKanbanCard(card);
                                }}
                                title={tr('删除卡片', 'Delete card')}
                                aria-label={tr('删除卡片', 'Delete card')}
                                className="w-5 h-5 rounded text-ink-muted hover:text-red-500 hover:bg-subtle flex items-center justify-center cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Note Excerpt */}
                        {card.item.note && card.item.note.trim() && (
                          <p className="mt-1.5 pl-6 text-xs text-ink-secondary line-clamp-2 leading-relaxed">
                            {card.item.note}
                          </p>
                        )}

                        {/* Attached Thumbnails */}
                        {card.item.images.length > 0 && (
                          <div className="mt-2 pl-6 flex flex-wrap gap-1.5">
                            {card.item.images.map((img, iIdx) => (
                              <button
                                key={img.id}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setLightboxImage(img);
                                }}
                                aria-label={tr(
                                  `查看图片 ${img.alt || iIdx + 1}`,
                                  `View image ${img.alt || iIdx + 1}`
                                )}
                                className="h-14 max-w-[112px] rounded-md overflow-hidden border border-hairline bg-subtle block cursor-pointer"
                              >
                                <img
                                  src={resolveTodoImgSrc(img.src)}
                                  alt={img.alt || img.name || tr('附图', 'Attachment')}
                                  referrerPolicy="no-referrer"
                                  className="h-full w-auto max-w-[112px] object-cover"
                                />
                              </button>
                            ))}
                          </div>
                        )}

                        {/* Interactive Subtask Checklist Directly on Card */}
                        {subTotal > 0 && (
                          <div className="mt-2.5 pl-6 space-y-1">
                            {card.subtasks.slice(0, 4).map((sub) => (
                              <div
                                key={sub.item.id}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (readOnly) return;
                                  commitSplitItems(
                                    resolvedActiveSplitId,
                                    (prevItems) =>
                                      setOutlineItemStatus(
                                        prevItems,
                                        sub.itemIndex,
                                        sub.item.done ? 'todo' : 'done'
                                      )
                                  );
                                }}
                                className="flex items-center gap-1.5 text-xs text-ink-secondary hover:text-ink"
                              >
                                <span
                                  className={`w-3.5 h-3.5 rounded-[4px] border flex items-center justify-center shrink-0 ${
                                    sub.item.done
                                      ? 'bg-accent/85 border-accent text-accent-fg'
                                      : 'border-ink-muted/40'
                                  }`}
                                >
                                  {sub.item.done && (
                                    <Check className="w-2.5 h-2.5" aria-hidden="true" />
                                  )}
                                </span>
                                <span
                                  className={`truncate ${
                                    sub.item.done ? 'line-through text-ink-muted' : ''
                                  }`}
                                >
                                  {sub.cleanTitle}
                                </span>
                              </div>
                            ))}
                            {subTotal > 4 && (
                              <div className="text-[11px] text-ink-muted tabular-nums">
                                {tr(
                                  `还有 ${subTotal - 4} 项子任务 (${subDone}/${subTotal})`,
                                  `+${subTotal - 4} more (${subDone}/${subTotal})`
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Metadata Footer (Priority · Due · Interactive Tag Filters · Subtask Count) */}
                        {(card.priority ||
                          card.dueLabel ||
                          card.tags.length > 0 ||
                          subTotal > 0) && (
                          <div className="mt-2.5 pl-6 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-muted">
                            {card.priority && (
                              <span
                                className={
                                  card.priority === 'urgent'
                                    ? 'text-red-600 dark:text-red-400 font-semibold leading-4'
                                    : card.priority === 'low'
                                      ? 'text-ink-muted font-medium leading-4'
                                      : 'text-amber-600 dark:text-amber-400 font-semibold leading-4'
                                }
                              >
                                {card.priority === 'urgent'
                                  ? tr('紧急', 'Urgent')
                                  : card.priority === 'low'
                                    ? tr('低优', 'Low')
                                    : tr('高优', 'High')}
                              </span>
                            )}

                            {card.priority && (card.dueLabel || card.tags.length > 0) && (
                              <span aria-hidden="true" className="text-ink-muted/50">
                                ·
                              </span>
                            )}

                            {card.dueLabel && (
                              <span className="text-ink-secondary tabular-nums leading-4">
                                {card.dueLabel}
                              </span>
                            )}

                            {card.dueLabel && card.tags.length > 0 && (
                              <span aria-hidden="true" className="text-ink-muted/50">
                                ·
                              </span>
                            )}

                            {card.tags.map((tag) => (
                              <button
                                key={`${card.item.id}-t-${tag}`}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveTag((prev) =>
                                    prev && prev.toLowerCase() === tag.toLowerCase()
                                      ? null
                                      : tag
                                  );
                                }}
                                className={`font-medium leading-4 hover:underline cursor-pointer ${
                                  activeTag &&
                                  activeTag.toLowerCase() === tag.toLowerCase()
                                    ? 'text-accent underline'
                                    : 'text-accent/90 hover:text-accent'
                                }`}
                              >
                                #{tag}
                              </button>
                            ))}

                            {subTotal > 0 && (
                              <span className="ml-auto text-ink-muted tabular-nums">
                                {subDone}/{subTotal}
                              </span>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })}

                  {colCards.length === 0 && (
                    <div className="py-8 text-center text-xs text-ink-muted/65 select-none">
                      {tr(
                        `暂无${col.zh}项，可在上方输入回车新建或拖入卡片`,
                        `No ${col.en.toLowerCase()} tasks yet`
                      )}
                    </div>
                  )}
                </div>
              </section>
            );
          })}
          </div>
        </div>
      );
    };

    const renderCardDetailModal = () => {
      if (!editingCardProjection) return null;
      const card = editingCardProjection;
      const subDone = card.subtasks.filter((s) => s.item.done).length;

      return (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={tr('编辑待办卡片详情', 'Edit task card details')}
          onClick={() => setEditingCardId(null)}
          className="fixed inset-0 z-40 bg-black/45 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            onPaste={(e) => {
              if (readOnly) return;
              const imgs = extractClipboardImageFiles(e.clipboardData);
              if (imgs.length > 0) {
                e.preventDefault();
                e.stopPropagation();
                void attachImagesToItem(card.item.id, imgs);
              }
            }}
            className="w-full max-w-lg max-h-[86vh] overflow-y-auto rounded-2xl border border-hairline bg-surface text-ink shadow-xl p-5 space-y-4"
          >
            {/* Modal Top: Auto-Wrap Title + Close */}
            <div className="flex items-start justify-between gap-3">
              <textarea
                rows={1}
                disabled={readOnly}
                value={card.cleanTitle}
                aria-label={tr('卡片标题', 'Card title')}
                placeholder={tr('输入任务标题…', 'Task title…')}
                ref={(el) => autoResizeTextarea(el, 28)}
                onChange={(e) => {
                  const nextTitle = e.target.value.replace(/\r?\n/g, ' ');
                  autoResizeTextarea(e.currentTarget, 28);
                  commitSplitItems(resolvedActiveSplitId, (prevItems) =>
                    prevItems.map((it) =>
                      it.id === card.item.id
                        ? {
                            ...it,
                            text: replaceCleanTaskTitle(it.text, nextTitle),
                            updatedAt: Date.now(),
                          }
                        : it
                    )
                  );
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    e.currentTarget.blur();
                  }
                }}
                className="flex-1 min-w-0 text-lg font-semibold leading-7 text-ink bg-transparent outline-none resize-none overflow-hidden break-words [overflow-wrap:anywhere] placeholder:text-ink-muted/45"
              />
              <button
                type="button"
                onClick={() => setEditingCardId(null)}
                aria-label={tr('关闭详情', 'Close details')}
                className="w-7 h-7 rounded-md text-ink-muted hover:text-ink hover:bg-subtle flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {/* Row 1: Visual Status & Priority Segmented Pickers (Zero Syntax Needed!) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="space-y-1.5">
                <span className="text-ink-muted">{tr('状态', 'Status')}</span>
                <div className="flex items-center gap-1 p-0.5 rounded-lg bg-subtle border border-hairline">
                  {KANBAN_COLUMNS.map((st) => {
                    const active = card.status === st.id;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        disabled={readOnly}
                        onClick={() =>
                          commitSplitItems(resolvedActiveSplitId, (prevItems) =>
                            setOutlineItemStatus(
                              prevItems,
                              card.itemIndex,
                              st.id
                            )
                          )
                        }
                        className={`flex-1 py-1 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-surface text-ink shadow-2xs'
                            : 'text-ink-muted hover:text-ink'
                        }`}
                      >
                        {tr(st.zh, st.en)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-ink-muted">{tr('优先级', 'Priority')}</span>
                <div className="flex items-center gap-1 p-0.5 rounded-lg bg-subtle border border-hairline">
                  {(
                    [
                      { id: null, zh: '普通', en: 'Normal' },
                      { id: 'low', zh: '低', en: 'Low' },
                      { id: 'high', zh: '高优', en: 'High' },
                      { id: 'urgent', zh: '紧急', en: 'Urgent' },
                    ] as ReadonlyArray<{
                      id: TodoInlinePriority | null;
                      zh: string;
                      en: string;
                    }>
                  ).map((pri) => {
                    const active = card.priority === pri.id;
                    return (
                      <button
                        key={pri.id || 'normal'}
                        type="button"
                        disabled={readOnly}
                        onClick={() =>
                          commitSplitItems(resolvedActiveSplitId, (prevItems) =>
                            prevItems.map((it) =>
                              it.id === card.item.id
                                ? {
                                    ...it,
                                    text: setInlinePriorityInText(
                                      it.text,
                                      pri.id,
                                      isEn
                                    ),
                                    updatedAt: Date.now(),
                                  }
                                : it
                            )
                          )
                        }
                        className={`flex-1 py-1 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-surface text-ink shadow-2xs'
                            : 'text-ink-muted hover:text-ink'
                        }`}
                      >
                        {tr(pri.zh, pri.en)}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Row 2: Visual Due Date Quick Pickers + Native Date Input */}
            <div className="space-y-1.5 text-xs">
              <span className="text-ink-muted">{tr('截止时间', 'Due Date')}</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { val: isEn ? 'today' : '今天', zh: '今天', en: 'Today' },
                    { val: isEn ? 'tomorrow' : '明天', zh: '明天', en: 'Tomorrow' },
                    { val: isEn ? 'this-week' : '本周', zh: '本周', en: 'This Week' },
                  ] as const
                ).map((preset) => {
                  const active = card.dueLabel === preset.val;
                  return (
                    <button
                      key={preset.zh}
                      type="button"
                      disabled={readOnly}
                      onClick={() =>
                        commitSplitItems(resolvedActiveSplitId, (prevItems) =>
                          prevItems.map((it) =>
                            it.id === card.item.id
                              ? {
                                  ...it,
                                  text: setInlineDueInText(
                                    it.text,
                                    active ? null : preset.val
                                  ),
                                  updatedAt: Date.now(),
                                }
                              : it
                          )
                        )
                      }
                      className={`px-2.5 py-1 rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'border-accent bg-accent-soft text-accent font-medium'
                          : 'border-hairline bg-subtle/50 text-ink-secondary hover:text-ink'
                      }`}
                    >
                      {tr(preset.zh, preset.en)}
                    </button>
                  );
                })}

                <input
                  type="date"
                  disabled={readOnly}
                  aria-label={tr('选择截止日期', 'Pick due date')}
                  value={
                    card.dueLabel && /^\d{4}-\d{2}-\d{2}$/.test(card.dueLabel)
                      ? card.dueLabel
                      : ''
                  }
                  onChange={(e) => {
                    const nextVal = e.target.value || null;
                    commitSplitItems(resolvedActiveSplitId, (prevItems) =>
                      prevItems.map((it) =>
                        it.id === card.item.id
                          ? {
                              ...it,
                              text: setInlineDueInText(it.text, nextVal),
                              updatedAt: Date.now(),
                            }
                          : it
                      )
                    );
                  }}
                  className="h-7 px-2 rounded-md border border-hairline bg-subtle/50 text-xs text-ink tabular-nums outline-none focus:border-accent"
                />

                {card.dueLabel && !readOnly && (
                  <button
                    type="button"
                    onClick={() =>
                      commitSplitItems(resolvedActiveSplitId, (prevItems) =>
                        prevItems.map((it) =>
                          it.id === card.item.id
                            ? {
                                ...it,
                                text: setInlineDueInText(it.text, null),
                                updatedAt: Date.now(),
                              }
                            : it
                        )
                      )
                    }
                    className="px-2 py-1 rounded-md text-ink-muted hover:text-ink hover:bg-subtle cursor-pointer"
                  >
                    {tr('清除', 'Clear')}
                  </button>
                )}
              </div>
            </div>

            {/* Row 3: Visual Tags Picker */}
            <div className="space-y-1.5 text-xs">
              <span className="text-ink-muted">{tr('标签', 'Tags')}</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {card.tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-accent-soft text-accent font-medium"
                  >
                    <span>#{tag}</span>
                    {!readOnly && (
                      <button
                        type="button"
                        aria-label={tr(`移除标签 ${tag}`, `Remove tag ${tag}`)}
                        onClick={() =>
                          commitSplitItems(resolvedActiveSplitId, (prevItems) =>
                            prevItems.map((it) =>
                              it.id === card.item.id
                                ? {
                                    ...it,
                                    text: removeInlineTagFromText(it.text, tag),
                                    updatedAt: Date.now(),
                                  }
                                : it
                            )
                          )
                        }
                        className="hover:opacity-75 cursor-pointer"
                      >
                        <X className="w-3 h-3" aria-hidden="true" />
                      </button>
                    )}
                  </span>
                ))}

                {!readOnly && (
                  <input
                    type="text"
                    value={modalTagDraft}
                    placeholder={tr('+ 输入标签回车…', '+ Add tag…')}
                    aria-label={tr('添加标签', 'Add tag')}
                    onCompositionStart={() => {
                      composingRef.current = true;
                    }}
                    onCompositionEnd={() => {
                      composingRef.current = false;
                    }}
                    onChange={(e) => setModalTagDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (
                        e.nativeEvent.isComposing ||
                        composingRef.current ||
                        e.keyCode === 229
                      ) {
                        return;
                      }
                      if (e.key === 'Enter' && modalTagDraft.trim()) {
                        e.preventDefault();
                        const toAdd = modalTagDraft.trim();
                        setModalTagDraft('');
                        commitSplitItems(resolvedActiveSplitId, (prevItems) =>
                          prevItems.map((it) =>
                            it.id === card.item.id
                              ? {
                                  ...it,
                                  text: addInlineTagToText(it.text, toAdd),
                                  updatedAt: Date.now(),
                                }
                              : it
                          )
                        );
                      }
                    }}
                    className="h-6 w-28 px-2 rounded-md border border-hairline bg-subtle/40 text-xs text-ink placeholder:text-ink-muted/60 outline-none focus:border-accent"
                  />
                )}
              </div>
            </div>

            {/* Row 4: Note / Description */}
            <div className="space-y-1.5 text-xs">
              <span className="text-ink-muted">{tr('备注说明', 'Notes')}</span>
              <textarea
                rows={3}
                disabled={readOnly}
                value={card.item.note || ''}
                placeholder={tr(
                  '记录详细说明，支持直接 Ctrl+V 粘贴截图…',
                  'Add details or press Ctrl+V to paste screenshots…'
                )}
                onChange={(e) => {
                  const nextNote = e.target.value;
                  commitSplitItems(resolvedActiveSplitId, (prevItems) =>
                    prevItems.map((it) =>
                      it.id === card.item.id
                        ? {
                            ...it,
                            note: nextNote.length > 0 ? nextNote : undefined,
                            updatedAt: Date.now(),
                          }
                        : it
                    )
                  );
                }}
                className="w-full rounded-lg border border-hairline bg-subtle/35 p-2.5 text-xs text-ink leading-relaxed resize-y outline-none focus:border-accent"
              />
            </div>

            {/* Row 5: Subtasks Checklist (Synced 1:1 with Outline depth:1 subtasks!) */}
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-ink-muted">{tr('子任务清单', 'Subtasks')}</span>
                {card.subtasks.length > 0 && (
                  <span className="text-ink-muted tabular-nums">
                    {subDone}/{card.subtasks.length}
                  </span>
                )}
              </div>

              <div className="space-y-1.5">
                {card.subtasks.map((sub) => (
                  <div key={sub.item.id} className="flex items-center gap-2 group/sub">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={sub.item.done}
                      disabled={readOnly}
                      onClick={() =>
                        commitSplitItems(resolvedActiveSplitId, (prevItems) =>
                          setOutlineItemStatus(
                            prevItems,
                            sub.itemIndex,
                            sub.item.done ? 'todo' : 'done'
                          )
                        )
                      }
                      className={`w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 cursor-pointer ${
                        sub.item.done
                          ? 'bg-accent border-accent text-accent-fg'
                          : 'border-ink-muted/45 hover:border-accent'
                      }`}
                    >
                      {sub.item.done && <Check className="w-3 h-3" aria-hidden="true" />}
                    </button>
                    <input
                      type="text"
                      disabled={readOnly}
                      value={sub.item.text}
                      onChange={(e) => {
                        const val = e.target.value;
                        commitSplitItems(resolvedActiveSplitId, (prevItems) =>
                          prevItems.map((it) =>
                            it.id === sub.item.id
                              ? { ...it, text: val, updatedAt: Date.now() }
                              : it
                          )
                        );
                      }}
                      className={`flex-1 min-w-0 bg-transparent outline-none py-0.5 ${
                        sub.item.done ? 'line-through text-ink-muted' : 'text-ink'
                      }`}
                    />
                    {!readOnly && (
                      <button
                        type="button"
                        aria-label={tr('删除子任务', 'Delete subtask')}
                        onClick={() =>
                          commitSplitItems(resolvedActiveSplitId, (prevItems) =>
                            prevItems.filter((it) => it.id !== sub.item.id)
                          )
                        }
                        className="opacity-0 group-hover/sub:opacity-100 text-ink-muted hover:text-red-500 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                ))}

                {!readOnly && (
                  <div className="flex items-center gap-2 pt-1">
                    <Plus className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
                    <input
                      type="text"
                      value={modalSubtaskDraft}
                      placeholder={tr('添加子任务，回车新增…', 'Add subtask, press Enter…')}
                      aria-label={tr('新增子任务', 'Add subtask')}
                      onCompositionStart={() => {
                        composingRef.current = true;
                      }}
                      onCompositionEnd={() => {
                        composingRef.current = false;
                      }}
                      onChange={(e) => setModalSubtaskDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (
                          e.nativeEvent.isComposing ||
                          composingRef.current ||
                          e.keyCode === 229
                        ) {
                          return;
                        }
                        if (e.key === 'Enter' && modalSubtaskDraft.trim()) {
                          e.preventDefault();
                          const subText = modalSubtaskDraft.trim();
                          setModalSubtaskDraft('');
                          const newSub = createTodoOutlineItem({
                            kind: 'task',
                            text: subText,
                            depth: 1,
                          });
                          commitSplitItems(resolvedActiveSplitId, (prevItems) => {
                            const { end } = getSubtreeRange(
                              prevItems,
                              card.itemIndex
                            );
                            const next = [...prevItems];
                            next.splice(end + 1, 0, newSub);
                            return next;
                          });
                        }
                      }}
                      className="flex-1 min-w-0 bg-transparent text-xs text-ink placeholder:text-ink-muted/60 outline-none"
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Row 6: Images */}
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-ink-muted">{tr('图片附件', 'Attachments')}</span>
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => {
                      setImageTargetItemId(card.item.id);
                      fileInputRef.current?.click();
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-subtle hover:opacity-85 text-ink cursor-pointer"
                  >
                    <Image className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{tr('上传图片', 'Attach image')}</span>
                  </button>
                )}
              </div>

              {card.item.images.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {card.item.images.map((img, iIdx) => (
                    <div
                      key={img.id}
                      className="h-16 max-w-[140px] rounded-md overflow-hidden border border-hairline bg-subtle relative group/mimg shrink-0"
                    >
                      <button
                        type="button"
                        onClick={() => setLightboxImage(img)}
                        aria-label={tr(`预览图片 ${iIdx + 1}`, `Preview image ${iIdx + 1}`)}
                        className="h-full block cursor-pointer"
                      >
                        <img
                          src={resolveTodoImgSrc(img.src)}
                          alt={img.alt || img.name || tr('附图', 'Attachment')}
                          referrerPolicy="no-referrer"
                          className="h-full w-auto max-w-[140px] object-cover"
                        />
                      </button>
                      {!readOnly && (
                        <button
                          type="button"
                          aria-label={tr('移除图片', 'Remove image')}
                          onClick={() =>
                            commitSplitItems(resolvedActiveSplitId, (prevItems) =>
                              prevItems.map((it) =>
                                it.id === card.item.id
                                  ? {
                                      ...it,
                                      images: it.images.filter((x) => x.id !== img.id),
                                      updatedAt: Date.now(),
                                    }
                                  : it
                              )
                            )
                          }
                          className="absolute top-1 right-1 w-4 h-4 rounded-full bg-black/65 text-white flex items-center justify-center opacity-0 group-hover/mimg:opacity-100 cursor-pointer"
                        >
                          <X className="w-2.5 h-2.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      );
    };

    return (
      <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-canvas text-ink overflow-hidden">
        {/* Hidden image picker shared across outline rows & Kanban cards */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          aria-label={tr('为待办插入图片', 'Attach image to task')}
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files || []);
            if (files.length > 0 && imageTargetItemId) {
              void attachImagesToItem(imageTargetItemId, files);
            }
            e.target.value = '';
          }}
        />

        {/* Scrollable Workspace Canvas */}
        <div
          data-scroll-pane="todo"
          className="flex-1 overflow-y-auto"
          onClick={(e) => {
            if (
              activeViewMode === 'outline' &&
              !isMultiSplit &&
              e.target === e.currentTarget &&
              !readOnly &&
              !parsed.parseError
            ) {
              handleAppendBottomTask(PRIMARY_TODO_SPLIT_ID);
            }
          }}
        >
          <div
            className={
              activeViewMode === 'board'
                ? 'max-w-5xl w-full mx-auto px-6 pt-7 pb-16'
                : isMultiSplit
                  ? 'max-w-4xl w-full mx-auto px-6 sm:px-10 pt-7 pb-24'
                  : 'max-w-3xl w-full mx-auto px-6 sm:px-10 pt-8 pb-24'
            }
          >
            {renderSharedHeaderAndFilters()}

            {/* Mode 2: Two-Column Kanban Board */}
            {activeViewMode === 'board' && renderKanbanBoardView()}

            {/* Mode 1: Minimalist Paper Outline Stream (Single Pane or Vertical Collapsible Multi-Split) */}
            {activeViewMode === 'outline' && !parsed.parseError && (() => {
              const renderOutlineSplitPane = (view: (typeof splitPaneViews)[number]) => {
                  const {
                    pane,
                    paneStats,
                    paneCollapsed,
                    matchedSet,
                    visibleIndices: paneVisibleIndices,
                  } = view;
                  const splitId = pane.id;
                  const isArchivedSplit = Boolean(pane.archived);
                  const showSplitChrome = isMultiSplit || isArchivedSplit;
                  const isActivePane = resolvedActiveSplitId === splitId;
                  const isThisSplitCopied = copiedSplitId === splitId;
                  const isConfirmingClose = confirmCloseSplitId === splitId;
                  const isSplitBlank = isOutlineEffectivelyEmpty(pane.items);
                  const isSplitCollapsed = showSplitChrome && Boolean(pane.collapsed);
                  const isTaskDropInsideThisSplit =
                    dropIndicator?.splitId === splitId &&
                    dropIndicator.position === 'inside';
                  const showSplitDropBefore =
                    splitDropIndicator?.targetSplitId === splitId &&
                    splitDropIndicator.position === 'before';
                  const showSplitDropAfter =
                    splitDropIndicator?.targetSplitId === splitId &&
                    splitDropIndicator.position === 'after';
                  const isSplitBeingDragged = draggingSplitId === splitId;

                  return (
                    <section
                      key={splitId}
                      data-testid={`todo-split-pane-${splitId}`}
                      data-archived={isArchivedSplit ? 'true' : 'false'}
                      data-todo-split-drop-id={splitId}
                      aria-label={
                        showSplitChrome
                          ? `${tr('分栏', 'Split')}: ${pane.title}`
                          : board.title || fallbackTitle
                      }
                      onFocusCapture={() => {
                        if (resolvedActiveSplitId !== splitId) {
                          setActiveSplitId(splitId);
                        }
                      }}
                      onClick={(e) => {
                        if (resolvedActiveSplitId !== splitId) {
                          setActiveSplitId(splitId);
                        }
                        if (
                          showSplitChrome &&
                          !isSplitCollapsed &&
                          e.target === e.currentTarget &&
                          !readOnly
                        ) {
                          handleAppendBottomTask(splitId);
                        }
                      }}
                      className={
                        showSplitChrome
                          ? `group/split relative rounded-xl border ${
                              isSplitCollapsed ? 'px-3.5 py-2.5' : 'px-4 py-3.5'
                            } flex flex-col transition-all ${
                              isTaskDropInsideThisSplit
                                ? 'border-accent bg-accent/8 ring-2 ring-accent/25'
                                : isArchivedSplit
                                  ? 'border-emerald-500/20 bg-subtle/40'
                                  : isActivePane
                                    ? 'border-hairline bg-surface shadow-2xs'
                                    : 'border-hairline/70 bg-canvas/70 hover:border-hairline'
                            } ${
                              isSplitBeingDragged
                                ? 'opacity-45 ring-1 ring-dashed ring-accent/60'
                                : ''
                            }`
                          : ''
                      }
                    >
                      {showSplitDropBefore && (
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute left-2 right-2 -top-2 h-0.5 bg-accent rounded-full z-20"
                        />
                      )}
                      {showSplitDropAfter && (
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute left-2 right-2 -bottom-2 h-0.5 bg-accent rounded-full z-20"
                        />
                      )}

                      {/* Individual Split Header (shown when 2+ splits exist or split is archived) */}
                      {showSplitChrome && (
                        <div
                          className={`${
                            isSplitCollapsed
                              ? ''
                              : 'pb-2.5 mb-2 border-b border-hairline/70'
                          } flex flex-wrap items-center justify-between gap-2`}
                        >
                          <div className="flex items-center gap-1.5 min-w-0 flex-1">
                            {!readOnly && isMultiSplit && (
                              <span
                                role="button"
                                tabIndex={-1}
                                data-testid={`todo-split-drag-handle-${splitId}`}
                                aria-label={tr(
                                  `拖拽排序分栏 ${pane.title}`,
                                  `Drag to reorder split ${pane.title}`
                                )}
                                title={tr(
                                  '按住上下拖拽调整分栏顺序',
                                  'Drag vertically to reorder split'
                                )}
                                onPointerDown={(e) =>
                                  startSplitHeaderPointerDrag(
                                    e,
                                    splitId,
                                    pane.title
                                  )
                                }
                                className="w-5 h-6 rounded flex items-center justify-center text-ink-muted/45 opacity-60 group-hover/split:opacity-100 hover:text-ink hover:bg-subtle cursor-grab active:cursor-grabbing shrink-0 select-none transition-opacity"
                              >
                                <SixDotGripSvg />
                              </span>
                            )}

                            <button
                              type="button"
                              aria-expanded={!isSplitCollapsed}
                              aria-label={
                                isSplitCollapsed
                                  ? tr(
                                      `展开分栏 ${pane.title}`,
                                      `Expand split ${pane.title}`
                                    )
                                  : tr(
                                      `折叠分栏 ${pane.title}`,
                                      `Collapse split ${pane.title}`
                                    )
                              }
                              title={
                                isSplitCollapsed
                                  ? tr('展开分栏', 'Expand split')
                                  : tr('折叠分栏', 'Collapse split')
                              }
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleSplitCollapsed(splitId);
                              }}
                              className="w-6 h-6 rounded-md flex items-center justify-center text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer shrink-0"
                            >
                              {isSplitCollapsed ? (
                                <ChevronRight
                                  className="w-3.5 h-3.5"
                                  aria-hidden="true"
                                />
                              ) : (
                                <ChevronDown
                                  className="w-3.5 h-3.5"
                                  aria-hidden="true"
                                />
                              )}
                            </button>

                            <input
                              type="text"
                              value={pane.title}
                              disabled={readOnly}
                              aria-label={tr(
                                `分栏标题 ${pane.title}`,
                                `Split title ${pane.title}`
                              )}
                              placeholder={tr('分栏名称…', 'Split title…')}
                              onChange={(e) => {
                                const val = e.target.value;
                                commitBoard((prev) =>
                                  renameBoardSplitPane(prev, splitId, val)
                                );
                              }}
                              onKeyDown={(e) => {
                                if (
                                  e.key === 'Enter' &&
                                  !e.nativeEvent.isComposing
                                ) {
                                  e.preventDefault();
                                  if (isSplitCollapsed) {
                                    handleToggleSplitCollapsed(splitId);
                                    return;
                                  }
                                  if (paneVisibleIndices.length > 0) {
                                    const firstItem =
                                      pane.items[paneVisibleIndices[0]];
                                    if (firstItem) {
                                      requestItemFocus(firstItem.id, 'main', 'end');
                                    }
                                  }
                                }
                              }}
                              className="min-w-0 flex-1 text-sm font-semibold text-ink bg-transparent outline-none truncate focus:underline underline-offset-4 placeholder:text-ink-muted/50"
                            />

                            {(() => {
                              const splitPriOpt = getSplitPriorityOption(pane.priority);
                              const isSplitPriOpen = openPriorityMenuId === splitId;
                              if (readOnly && !splitPriOpt) return null;
                              return (
                                <div
                                  className="relative shrink-0"
                                  data-todo-priority-popover="true"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <button
                                    type="button"
                                    disabled={readOnly}
                                    data-testid={`todo-split-priority-btn-${splitId}`}
                                    aria-haspopup="menu"
                                    aria-expanded={isSplitPriOpen}
                                    aria-label={tr(
                                      `设置分栏「${pane.title}」优先级`,
                                      `Set priority for split "${pane.title}"`
                                    )}
                                    title={
                                      splitPriOpt
                                        ? tr(
                                            `分栏优先级：${splitPriOpt.zh}（复制分栏时自动带入）`,
                                            `Split priority: ${splitPriOpt.en} (included when copying split)`
                                          )
                                        : tr(
                                            '设置分栏优先级（复制时带入；设为低优不计入文件名角标）',
                                            'Set split priority (included on copy; Low excluded from filename badge)'
                                          )
                                    }
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setOpenPriorityMenuId((cur) =>
                                        cur === splitId ? null : splitId
                                      );
                                    }}
                                    className={
                                      splitPriOpt
                                        ? `inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${splitPriOpt.pillClass}`
                                        : `w-6 h-6 rounded-md inline-flex items-center justify-center text-ink-muted hover:text-ink hover:bg-subtle transition-all cursor-pointer shrink-0 ${
                                            isSplitPriOpen
                                              ? 'opacity-100 bg-subtle text-ink'
                                              : 'opacity-0 group-hover/split:opacity-100 focus-visible:opacity-100'
                                          }`
                                    }
                                  >
                                    <Flag className="w-3 h-3 shrink-0" aria-hidden="true" />
                                    {splitPriOpt && (
                                      <span>{tr(splitPriOpt.zh, splitPriOpt.en)}</span>
                                    )}
                                  </button>

                                  {isSplitPriOpen && !readOnly && (
                                    <div
                                      role="menu"
                                      data-testid={`todo-split-priority-menu-${splitId}`}
                                      className="absolute left-0 top-full mt-1 z-30 w-44 rounded-lg border border-hairline bg-surface shadow-lg py-1 text-xs"
                                    >
                                      <div className="px-2.5 py-1 text-[10px] font-medium text-ink-muted select-none">
                                        {tr('分栏优先级', 'Split Priority')}
                                      </div>
                                      {SPLIT_PRIORITY_OPTIONS.map((opt) => {
                                        const isSelected = pane.priority === opt.id;
                                        return (
                                          <button
                                            key={opt.id}
                                            type="button"
                                            role="menuitemradio"
                                            aria-checked={isSelected}
                                            data-testid={`todo-split-priority-option-${splitId}-${opt.id}`}
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              commitBoard((prev) =>
                                                updateBoardSplitMeta(prev, splitId, {
                                                  priority: isSelected ? null : opt.id,
                                                })
                                              );
                                              setOpenPriorityMenuId(null);
                                            }}
                                            className={`w-full px-2.5 py-1.5 flex items-center gap-2 text-left hover:bg-subtle transition-colors cursor-pointer ${
                                              isSelected
                                                ? 'text-ink font-medium bg-subtle/60'
                                                : 'text-ink-secondary'
                                            }`}
                                          >
                                            <span
                                              className={`w-2 h-2 rounded-full shrink-0 ${opt.dotClass}`}
                                              aria-hidden="true"
                                            />
                                            <span className="flex-1 truncate">
                                              {tr(opt.zh, opt.en)}
                                              {opt.id === 'low' && (
                                                <span className="ml-1 text-[10px] text-ink-muted font-normal">
                                                  {tr('不计角标', 'no badge')}
                                                </span>
                                              )}
                                            </span>
                                            {isSelected && (
                                              <Check
                                                className="w-3 h-3 text-accent shrink-0"
                                                aria-hidden="true"
                                              />
                                            )}
                                          </button>
                                        );
                                      })}
                                      {pane.priority && (
                                        <button
                                          type="button"
                                          role="menuitem"
                                          data-testid={`todo-split-priority-option-${splitId}-clear`}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            commitBoard((prev) =>
                                              updateBoardSplitMeta(prev, splitId, {
                                                priority: null,
                                              })
                                            );
                                            setOpenPriorityMenuId(null);
                                          }}
                                          className="w-full mt-0.5 pt-1 border-t border-hairline/70 px-2.5 py-1.5 text-left text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer"
                                        >
                                          {tr('清除优先级', 'Clear priority')}
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })()}

                            {isArchivedSplit && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 text-[10px] font-medium whitespace-nowrap shrink-0 select-none">
                                <Check className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                <span>{tr('已归档', 'Archived')}</span>
                              </span>
                            )}

                            {isTaskDropInsideThisSplit && (
                              <span className="text-[11px] font-medium text-accent whitespace-nowrap shrink-0 select-none">
                                {tr('松开移入此分栏', 'Drop into split')}
                              </span>
                            )}

                            <span className="px-1.5 py-0.5 rounded-md bg-subtle/75 text-[11px] text-ink-muted font-mono tabular-nums whitespace-nowrap shrink-0">
                              {isArchivedSplit
                                ? tr(
                                    `已完成 ${paneStats.done}/${paneStats.total}`,
                                    `Done ${paneStats.done}/${paneStats.total}`
                                  )
                                : tr(
                                    `${paneStats.remaining}/${paneStats.total}`,
                                    `${paneStats.remaining}/${paneStats.total}`
                                  )}
                            </span>
                          </div>

                          <div
                            className={`flex items-center gap-0.5 shrink-0 transition-opacity ${
                              isConfirmingClose || isThisSplitCopied || isArchivedSplit
                                ? 'opacity-100'
                                : 'opacity-0 group-hover/split:opacity-100 focus-within:opacity-100'
                            }`}
                          >
                            {isConfirmingClose ? (
                              <>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleCloseSplit(splitId, 'merge');
                                  }}
                                  className="px-2 py-0.5 rounded-md bg-accent-soft text-accent text-[11px] font-medium hover:opacity-85 transition-opacity cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  {tr('合并关闭', 'Merge & Close')}
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleCloseSplit(splitId, 'discard');
                                  }}
                                  className="px-2 py-0.5 rounded-md bg-red-500/10 text-red-600 dark:text-red-400 text-[11px] font-medium hover:bg-red-500/18 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  {tr('删除分栏', 'Delete Split')}
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setConfirmCloseSplitId(null);
                                  }}
                                  className="px-1.5 py-0.5 rounded-md text-[11px] text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  {tr('取消', 'Cancel')}
                                </button>
                              </>
                            ) : (
                              <>
                                {!readOnly && (
                                  <button
                                    type="button"
                                    data-testid={`todo-split-desc-btn-${splitId}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (isSplitCollapsed) {
                                        handleToggleSplitCollapsed(splitId);
                                      }
                                      setEditingDescSplitIds((prev) => ({
                                        ...prev,
                                        [splitId]: true,
                                      }));
                                      window.setTimeout(() => {
                                        const el = splitDescInputRefs.current.get(splitId);
                                        if (el) {
                                          autoResizeTextarea(el, 20);
                                          el.focus();
                                        }
                                      }, 0);
                                    }}
                                    aria-label={tr(
                                      `编辑分栏「${pane.title}」描述`,
                                      `Edit description for split "${pane.title}"`
                                    )}
                                    title={tr(
                                      '添加或编辑分栏描述（复制分栏时自动带入）',
                                      'Add or edit split description (included when copying)'
                                    )}
                                    className={`w-6 h-6 rounded-md inline-flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                                      pane.description?.trim()
                                        ? 'text-accent bg-accent-soft/50 hover:bg-accent-soft'
                                        : 'text-ink-muted hover:text-ink hover:bg-subtle'
                                    }`}
                                  >
                                    <AlignLeft
                                      className="w-3.5 h-3.5 shrink-0"
                                      aria-hidden="true"
                                    />
                                  </button>
                                )}

                                <button
                                  type="button"
                                  data-testid={`todo-split-copy-btn-${splitId}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleCopySingleSplitMarkdown(
                                      pane,
                                      matchedSet
                                    );
                                  }}
                                  aria-label={tr(
                                    `复制「${pane.title}」内容`,
                                    `Copy "${pane.title}"`
                                  )}
                                  title={tr(
                                    `仅复制「${pane.title}」的优先级、描述与当前筛选待办`,
                                    `Copy priority, description, and filtered tasks from "${pane.title}"`
                                  )}
                                  className={`rounded-md inline-flex items-center justify-center transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                                    isThisSplitCopied
                                      ? 'h-6 px-1.5 gap-1 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 text-[11px] font-medium'
                                      : 'w-6 h-6 text-ink-muted hover:text-ink hover:bg-subtle'
                                  }`}
                                >
                                  {isThisSplitCopied ? (
                                    <>
                                      <Check
                                        className="w-3 h-3 shrink-0"
                                        aria-hidden="true"
                                      />
                                      <span>{tr('已复制', 'Copied')}</span>
                                    </>
                                  ) : (
                                    <Copy
                                      className="w-3.5 h-3.5 shrink-0"
                                      aria-hidden="true"
                                    />
                                  )}
                                </button>

                                {!readOnly && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleToggleSplitArchived(splitId);
                                    }}
                                    aria-label={
                                      isArchivedSplit
                                        ? tr(
                                            `取消归档分栏 ${pane.title}`,
                                            `Restore archived split ${pane.title}`
                                          )
                                        : tr(
                                            `归档分栏 ${pane.title}`,
                                            `Archive split ${pane.title}`
                                          )
                                    }
                                    title={
                                      isArchivedSplit
                                        ? tr(
                                            '取消归档并恢复到活跃分栏',
                                            'Restore split to active list'
                                          )
                                        : tr(
                                            '归档整个分栏（标记为已完成并收起）',
                                            'Archive split as completed'
                                          )
                                    }
                                    className={`rounded-md inline-flex items-center justify-center transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                                      isArchivedSplit
                                        ? 'h-6 px-1.5 gap-1 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/18 text-[11px]'
                                        : 'w-6 h-6 text-ink-muted hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-subtle'
                                    }`}
                                  >
                                    {isArchivedSplit ? (
                                      <>
                                        <ArchiveRestore
                                          className="w-3 h-3 shrink-0"
                                          aria-hidden="true"
                                        />
                                        <span>{tr('取消归档', 'Restore')}</span>
                                      </>
                                    ) : (
                                      <Archive
                                        className="w-3.5 h-3.5 shrink-0"
                                        aria-hidden="true"
                                      />
                                    )}
                                  </button>
                                )}

                                {!readOnly && isMultiSplit && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (isSplitBlank) {
                                        handleCloseSplit(splitId, 'discard');
                                      } else {
                                        setConfirmCloseSplitId(splitId);
                                      }
                                    }}
                                    aria-label={tr(
                                      `关闭分栏 ${pane.title}`,
                                      `Close split ${pane.title}`
                                    )}
                                    title={tr('关闭分栏', 'Close split')}
                                    className="w-6 h-6 rounded-md text-ink-muted hover:text-red-500 hover:bg-red-500/10 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                                  >
                                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Collapsed split 1-line description preview */}
                      {showSplitChrome && isSplitCollapsed && pane.description?.trim() && (
                        <p className="mt-1 pl-7 text-xs text-ink-muted truncate">
                          {pane.description.trim()}
                        </p>
                      )}

                      {/* Expanded split description editor (automatically included when copying split) */}
                      {showSplitChrome &&
                        !isSplitCollapsed &&
                        (Boolean(pane.description) ||
                          Boolean(editingDescSplitIds[splitId])) && (
                          <div className="mb-2.5 flex items-start gap-2 rounded-lg bg-subtle/45 border border-hairline/60 px-2.5 py-1.5">
                            <AlignLeft
                              className="w-3.5 h-3.5 mt-0.5 text-ink-muted/70 shrink-0"
                              aria-hidden="true"
                            />
                            <textarea
                              rows={1}
                              disabled={readOnly}
                              data-testid={`todo-split-desc-input-${splitId}`}
                              value={pane.description || ''}
                              aria-label={tr(
                                `分栏「${pane.title}」描述`,
                                `Description for split "${pane.title}"`
                              )}
                              placeholder={tr(
                                '添加分栏描述…（复制分栏时将自动带入）',
                                'Add split description… (included when copying split)'
                              )}
                              ref={(el) => {
                                if (el) {
                                  splitDescInputRefs.current.set(splitId, el);
                                  autoResizeTextarea(el, 20);
                                } else {
                                  splitDescInputRefs.current.delete(splitId);
                                }
                              }}
                              onChange={(e) => {
                                const val = e.target.value;
                                autoResizeTextarea(e.currentTarget, 20);
                                commitBoard((prev) =>
                                  updateBoardSplitMeta(prev, splitId, {
                                    description: val,
                                  })
                                );
                              }}
                              onBlur={() => {
                                if (!pane.description?.trim()) {
                                  setEditingDescSplitIds((prev) => {
                                    if (!prev[splitId]) return prev;
                                    const next = { ...prev };
                                    delete next[splitId];
                                    return next;
                                  });
                                }
                              }}
                              onClick={(e) => e.stopPropagation()}
                              className="flex-1 min-w-0 text-xs leading-5 text-ink-secondary bg-transparent outline-none resize-none overflow-hidden break-words [overflow-wrap:anywhere] placeholder:text-ink-muted/55"
                            />
                          </div>
                        )}

                      {!isSplitCollapsed && (
                      <div role="list" className="space-y-0.5">
                        {paneVisibleIndices.map((index) => {
                          const item = pane.items[index];
                          if (!item) return null;

                          const isSection = item.kind === 'section';
                          const isEditing =
                            !readOnly &&
                            (focusedId === item.id || item.text.length === 0);
                          const isNoteOpen =
                            Boolean(item.note && item.note.length > 0) ||
                            (!readOnly && noteFocusedId === item.id);

                          const subtreeRange = getSubtreeRange(pane.items, index);
                          const hasChildren = subtreeRange.end > index;
                          const childProgress = hasChildren
                            ? getTaskChildProgress(pane.items, index)
                            : { total: 0, done: 0 };
                          const hiddenCount = !hasNarrowingSearchFilter
                            ? paneCollapsed.hiddenCountByIndex.get(index) || 0
                            : 0;

                          const showDropBefore =
                            dropIndicator?.splitId === splitId &&
                            dropIndicator.targetIndex === index &&
                            dropIndicator.position === 'before';
                          const showDropAfter =
                            dropIndicator?.splitId === splitId &&
                            dropIndicator.targetIndex === index &&
                            dropIndicator.position === 'after';

                          const placeholderText = isSection
                            ? tr('输入分组标题…', 'Section heading…')
                            : item.depth > 0
                              ? tr(
                                  '输入子任务…（Shift+Tab 或行首 Backspace 退回上级）',
                                  'Type subtask… (Shift+Tab or Backspace at start to outdent)'
                                )
                              : index === 0 && pane.items.length === 1 && !isMultiSplit
                                ? tr(
                                    '直接输入待办…（Enter 换行 · Tab 缩进 · Shift+Tab 退回上级 · ## 分组 · #标签 · !高优）',
                                    'Type a task… (Enter new line · Tab indent · Shift+Tab outdent · ## section · #tag)'
                                  )
                                : tr('输入待办内容…', 'Type a task…');

                          return (
                            <div
                              key={item.id}
                              role="listitem"
                              data-outline-split-id={splitId}
                              data-outline-index={index}
                              data-outline-depth={item.depth}
                              onDragOver={(e) => {
                                if (readOnly) return;
                                const hasFiles = Array.from(
                                  e.dataTransfer?.types || []
                                ).includes('Files');
                                if (hasFiles) {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  if (imageDropOverId !== item.id) {
                                    setImageDropOverId(item.id);
                                  }
                                }
                              }}
                              onDragLeave={(e) => {
                                if (
                                  !e.relatedTarget ||
                                  !e.currentTarget.contains(e.relatedTarget as Node)
                                ) {
                                  if (imageDropOverId === item.id) {
                                    setImageDropOverId(null);
                                  }
                                }
                              }}
                              onDrop={(e) => {
                                if (readOnly) return;
                                setImageDropOverId(null);
                                const droppedImages = Array.from(
                                  e.dataTransfer?.files || []
                                ).filter((f) => f.type.startsWith('image/'));
                                if (droppedImages.length > 0) {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  void attachImagesToItem(item.id, droppedImages);
                                }
                              }}
                              className={`group relative rounded-md transition-colors ${
                                DEPTH_PAD_CLASSES[item.depth] || 'pl-0'
                              } ${
                                isSection ? 'mt-4 first:mt-1' : ''
                              } ${
                                imageDropOverId === item.id
                                  ? 'ring-1 ring-accent bg-accent/5'
                                  : 'hover:bg-subtle/40'
                              } ${
                                draggingRow?.splitId === splitId &&
                                draggingRow.index === index
                                  ? 'opacity-45'
                                  : ''
                              }`}
                            >
                              {showDropBefore && (
                                <div
                                  aria-hidden="true"
                                  className="pointer-events-none absolute left-0 right-0 top-0 h-0.5 bg-accent rounded-full z-10"
                                />
                              )}
                              {showDropAfter && (
                                <div
                                  aria-hidden="true"
                                  className="pointer-events-none absolute left-0 right-0 bottom-0 h-0.5 bg-accent rounded-full z-10"
                                />
                              )}

                              {item.depth > 0 &&
                                Array.from({ length: item.depth }).map((_, lvl) => (
                                  <span
                                    key={`${item.id}-guide-${lvl}`}
                                    aria-hidden="true"
                                    className={`pointer-events-none absolute top-0 bottom-0 w-px bg-hairline/60 ${
                                      GUIDE_LEFT_CLASSES[lvl] || 'left-6'
                                    }`}
                                  />
                                ))}

                              {/* Primary Row */}
                              <div className="flex items-start gap-1 min-h-[30px] py-0.5 pr-1">
                                {!readOnly ? (
                                  <span
                                    role="button"
                                    tabIndex={-1}
                                    aria-label={tr('拖拽排序', 'Drag to reorder')}
                                    title={tr('按住上下拖拽排序', 'Drag to reorder')}
                                    onPointerDown={(e) =>
                                      startOutlineRowPointerDrag(e, splitId, index)
                                    }
                                    className="mt-1 w-4 h-5 flex items-center justify-center text-ink-muted opacity-0 group-hover:opacity-60 hover:!opacity-100 cursor-grab active:cursor-grabbing shrink-0 select-none"
                                  >
                                    <SixDotGripSvg />
                                  </span>
                                ) : (
                                  <span className="w-4 shrink-0" aria-hidden="true" />
                                )}

                                {hasChildren && !hasNarrowingSearchFilter ? (
                                  <button
                                    type="button"
                                    aria-label={
                                      item.collapsed
                                        ? tr('展开子项', 'Expand children')
                                        : tr('折叠子项', 'Collapse children')
                                    }
                                    aria-expanded={!item.collapsed}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      commitSplitItems(splitId, (prevItems) =>
                                        prevItems.map((it) =>
                                          it.id === item.id
                                            ? {
                                                ...it,
                                                collapsed: it.collapsed
                                                  ? undefined
                                                  : true,
                                              }
                                            : it
                                        )
                                      );
                                    }}
                                    className="mt-1 w-4 h-5 rounded flex items-center justify-center text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer shrink-0"
                                  >
                                    {item.collapsed ? (
                                      <ChevronRight
                                        className="w-3.5 h-3.5"
                                        aria-hidden="true"
                                      />
                                    ) : (
                                      <ChevronDown
                                        className="w-3.5 h-3.5"
                                        aria-hidden="true"
                                      />
                                    )}
                                  </button>
                                ) : (
                                  <span className="w-4 shrink-0" aria-hidden="true" />
                                )}

                                {!isSection && (
                                  <button
                                    type="button"
                                    role="checkbox"
                                    aria-checked={item.done}
                                    disabled={readOnly}
                                    aria-label={
                                      item.done
                                        ? tr(
                                            `标记「${item.text || '待办'}」为未完成`,
                                            `Mark "${item.text || 'task'}" incomplete`
                                          )
                                        : tr(
                                            `完成「${item.text || '待办'}」`,
                                            `Complete "${item.text || 'task'}"`
                                          )
                                    }
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      const nextSt: TodoTaskStatus = item.done
                                        ? 'todo'
                                        : 'done';
                                      commitSplitItems(splitId, (prevItems) =>
                                        setOutlineItemStatus(prevItems, index, nextSt)
                                      );
                                    }}
                                    className={`mt-1.5 mr-1.5 w-4 h-4 rounded-[5px] border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                                      item.done
                                        ? 'bg-accent border-accent text-accent-fg'
                                        : 'border-ink-muted/45 hover:border-accent bg-transparent text-transparent'
                                    }`}
                                  >
                                    <Check className="w-3 h-3" aria-hidden="true" />
                                  </button>
                                )}

                                {/* Text Area (Auto-wrapping multiline textarea with zero scrollbars) */}
                                <div className="min-w-0 flex-1 flex items-start gap-1.5 pt-0.5">
                                  {isEditing ? (
                                    <textarea
                                      ref={(el) => {
                                        if (el) {
                                          mainInputRefs.current.set(item.id, el);
                                          autoResizeTextarea(el, 24);
                                        } else {
                                          mainInputRefs.current.delete(item.id);
                                        }
                                      }}
                                      rows={1}
                                      value={item.text}
                                      placeholder={placeholderText}
                                      aria-label={
                                        isSection
                                          ? tr('分组标题', 'Section heading')
                                          : tr('待办内容', 'Task text')
                                      }
                                      onFocus={() => {
                                        setActiveSplitId(splitId);
                                        setFocusedId(item.id);
                                      }}
                                      onCompositionStart={() => {
                                        composingRef.current = true;
                                      }}
                                      onCompositionEnd={(e) => {
                                        composingRef.current = false;
                                        const val = e.currentTarget.value;
                                        autoResizeTextarea(e.currentTarget, 24);
                                        if (
                                          item.kind === 'task' &&
                                          /^#{1,2}\s/.test(val)
                                        ) {
                                          handleUpdateItemText(splitId, item, val);
                                        }
                                      }}
                                      onChange={(e) => {
                                        autoResizeTextarea(e.currentTarget, 24);
                                        handleUpdateItemText(
                                          splitId,
                                          item,
                                          e.target.value
                                        );
                                      }}
                                      onKeyDown={(e) =>
                                        handleRowKeyDown(
                                          e,
                                          splitId,
                                          pane.items,
                                          paneVisibleIndices,
                                          item,
                                          index
                                        )
                                      }
                                      onPaste={(e) =>
                                        handleRowPaste(e, splitId, item, index)
                                      }
                                      onBlur={() => {
                                        setFocusedId((cur) =>
                                          cur === item.id ? null : cur
                                        );
                                      }}
                                      className={`w-full bg-transparent outline-none resize-none overflow-hidden break-words [overflow-wrap:anywhere] placeholder:text-ink-muted/45 ${
                                        isSection
                                          ? 'text-sm font-semibold leading-6 tracking-tight text-ink'
                                          : item.done
                                            ? 'text-[14px] leading-6 text-ink-muted line-through'
                                            : 'text-[14px] leading-6 text-ink'
                                      }`}
                                    />
                                  ) : (
                                    <div
                                      onClick={() => {
                                        if (!readOnly) {
                                          setActiveSplitId(splitId);
                                          requestItemFocus(item.id, 'main', 'end');
                                        }
                                      }}
                                      className={`min-w-0 flex-1 break-words [overflow-wrap:anywhere] whitespace-pre-wrap cursor-text ${
                                        isSection
                                          ? 'text-sm font-semibold leading-6 tracking-tight text-ink'
                                          : 'text-[14px] leading-6'
                                      }`}
                                    >
                                      {renderInlineRichSegments(item)}
                                    </div>
                                  )}

                                  {childProgress.total > 0 && (
                                    <span className="text-[11px] text-ink-muted tabular-nums whitespace-nowrap shrink-0 select-none">
                                      {childProgress.done}/{childProgress.total}
                                    </span>
                                  )}

                                  {hiddenCount > 0 && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        commitSplitItems(splitId, (prevItems) =>
                                          prevItems.map((it) =>
                                            it.id === item.id
                                              ? { ...it, collapsed: undefined }
                                              : it
                                          )
                                        );
                                      }}
                                      title={tr(
                                        `点击展开隐藏的 ${hiddenCount} 项`,
                                        `Expand ${hiddenCount} hidden item(s)`
                                      )}
                                      className="px-1.5 py-0.5 rounded bg-subtle text-ink-muted hover:text-ink text-[10px] tabular-nums whitespace-nowrap shrink-0 cursor-pointer"
                                    >
                                      +{hiddenCount}
                                    </button>
                                  )}
                                </div>

                                {/* Right Hover Micro-Actions (Outdent for subtasks, Note, Image, Delete) */}
                                {!readOnly && (
                                  <div className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-within:opacity-100 transition-opacity flex items-center gap-0.5 shrink-0">
                                    {!isSection && item.depth > 0 && (
                                      <button
                                        type="button"
                                        tabIndex={-1}
                                        onMouseDown={(e) => e.preventDefault()}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          commitSplitItems(splitId, (prevItems) =>
                                            outdentItemSubtree(prevItems, index)
                                          );
                                        }}
                                        aria-label={tr(
                                          '退回上级 (Shift+Tab)',
                                          'Outdent subtask (Shift+Tab)'
                                        )}
                                        title={tr(
                                          '退回上级任务 (Shift+Tab 或行首 Backspace)',
                                          'Outdent to parent level (Shift+Tab or Backspace at start)'
                                        )}
                                        className="w-6 h-6 rounded text-ink-muted hover:text-ink hover:bg-subtle flex items-center justify-center cursor-pointer"
                                      >
                                        <OutdentStepSvg />
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      tabIndex={-1}
                                      onMouseDown={(e) => e.preventDefault()}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        requestItemFocus(item.id, 'note', 'end');
                                      }}
                                      aria-label={tr('编辑行内备注', 'Edit inline note')}
                                      title={tr(
                                        '备注 (Shift+Enter)',
                                        'Note (Shift+Enter)'
                                      )}
                                      className="w-6 h-6 rounded text-ink-muted hover:text-ink hover:bg-subtle flex items-center justify-center cursor-pointer"
                                    >
                                      <FileText
                                        className="w-3.5 h-3.5"
                                        aria-hidden="true"
                                      />
                                    </button>
                                    <button
                                      type="button"
                                      tabIndex={-1}
                                      onMouseDown={(e) => e.preventDefault()}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setImageTargetItemId(item.id);
                                        fileInputRef.current?.click();
                                      }}
                                      aria-label={tr('插入图片附件', 'Attach image')}
                                      title={tr(
                                        '贴图 / 插图 (Ctrl+V)',
                                        'Attach image (Ctrl+V)'
                                      )}
                                      className="w-6 h-6 rounded text-ink-muted hover:text-ink hover:bg-subtle flex items-center justify-center cursor-pointer"
                                    >
                                      <Image
                                        className="w-3.5 h-3.5"
                                        aria-hidden="true"
                                      />
                                    </button>
                                    <button
                                      type="button"
                                      tabIndex={-1}
                                      onMouseDown={(e) => e.preventDefault()}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleDeleteItem(
                                          splitId,
                                          pane.items,
                                          paneVisibleIndices,
                                          index,
                                          false
                                        );
                                      }}
                                      aria-label={tr('删除当前行', 'Delete row')}
                                      title={tr('删除该行', 'Delete row')}
                                      className="w-6 h-6 rounded text-ink-muted hover:text-red-500 hover:bg-subtle flex items-center justify-center cursor-pointer"
                                    >
                                      <Trash2
                                        className="w-3.5 h-3.5"
                                        aria-hidden="true"
                                      />
                                    </button>
                                  </div>
                                )}
                              </div>

                              {/* Inline Note Block */}
                              {isNoteOpen && (
                                <div
                                  className={`${
                                    isSection ? 'ml-9' : 'ml-[62px]'
                                  } mr-2 rounded-md bg-subtle/40 px-2.5 py-1 mt-0.5 mb-1`}
                                >
                                  <textarea
                                    ref={(el) => {
                                      if (el) {
                                        noteTextareaRefs.current.set(item.id, el);
                                        autoResizeTextarea(el, 20);
                                      } else {
                                        noteTextareaRefs.current.delete(item.id);
                                      }
                                    }}
                                    rows={1}
                                    disabled={readOnly}
                                    value={item.note || ''}
                                    aria-label={tr('行内补充说明', 'Inline note')}
                                    placeholder={tr(
                                      '添加补充说明…（Esc 返回任务，空内容按 Backspace 收起）',
                                      'Add note… (Esc to return to task, Backspace when empty to hide)'
                                    )}
                                    onCompositionStart={() => {
                                      composingRef.current = true;
                                    }}
                                    onCompositionEnd={() => {
                                      composingRef.current = false;
                                    }}
                                    onChange={(e) => {
                                      const nextNote = e.target.value;
                                      autoResizeTextarea(e.currentTarget, 20);
                                      commitSplitItems(splitId, (prevItems) =>
                                        prevItems.map((it) =>
                                          it.id === item.id
                                            ? {
                                                ...it,
                                                note:
                                                  nextNote.length > 0
                                                    ? nextNote
                                                    : undefined,
                                                updatedAt: Date.now(),
                                              }
                                            : it
                                        )
                                      );
                                    }}
                                    onKeyDown={(e) => {
                                      if (
                                        e.nativeEvent.isComposing ||
                                        composingRef.current ||
                                        e.keyCode === 229
                                      ) {
                                        return;
                                      }
                                      if (e.key === 'Escape') {
                                        e.preventDefault();
                                        requestItemFocus(item.id, 'main', 'end');
                                        return;
                                      }
                                      if (
                                        e.key === 'Backspace' &&
                                        (item.note || '').length === 0
                                      ) {
                                        e.preventDefault();
                                        requestItemFocus(item.id, 'main', 'end');
                                      }
                                    }}
                                    onPaste={(e) => {
                                      if (readOnly) return;
                                      const imageFiles = extractClipboardImageFiles(
                                        e.clipboardData
                                      );
                                      if (imageFiles.length > 0) {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        void attachImagesToItem(item.id, imageFiles);
                                      }
                                    }}
                                    onBlur={() => {
                                      setNoteFocusedId((cur) =>
                                        cur === item.id ? null : cur
                                      );
                                    }}
                                    className="w-full text-xs text-ink-secondary leading-relaxed bg-transparent resize-none overflow-hidden break-words [overflow-wrap:anywhere] outline-none placeholder:text-ink-muted/45"
                                  />
                                </div>
                              )}

                              {/* Inline Attached Image Thumbnails */}
                              {item.images.length > 0 && (
                                <div
                                  className={`${
                                    isSection ? 'ml-9' : 'ml-[62px]'
                                  } mt-1.5 mb-1.5 flex flex-wrap gap-2`}
                                >
                                  {item.images.map((img, imgIdx) => (
                                    <div
                                      key={img.id}
                                      className="h-16 max-w-[140px] rounded-md overflow-hidden border border-hairline bg-subtle relative group/img shrink-0"
                                    >
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setLightboxImage(img);
                                        }}
                                        aria-label={tr(
                                          `查看图片 ${img.alt || img.name || imgIdx + 1}`,
                                          `View image ${img.alt || img.name || imgIdx + 1}`
                                        )}
                                        className="h-full block cursor-pointer"
                                      >
                                        <img
                                          src={resolveTodoImgSrc(img.src)}
                                          alt={
                                            img.alt ||
                                            img.name ||
                                            tr('待办附图', 'Task attachment')
                                          }
                                          referrerPolicy="no-referrer"
                                          className="h-full w-auto max-w-[140px] object-cover transition-transform duration-150 group-hover/img:scale-[1.02]"
                                        />
                                      </button>
                                      {!readOnly && (
                                        <button
                                          type="button"
                                          aria-label={tr('移除图片', 'Remove image')}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            commitSplitItems(
                                              splitId,
                                              (prevItems) =>
                                                prevItems.map((it) =>
                                                  it.id === item.id
                                                    ? {
                                                        ...it,
                                                        images: it.images.filter(
                                                          (x) => x.id !== img.id
                                                        ),
                                                        updatedAt: Date.now(),
                                                      }
                                                    : it
                                                )
                                            );
                                          }}
                                          className="absolute top-1 right-1 w-4 h-4 rounded-full bg-black/65 text-white flex items-center justify-center opacity-0 group-hover/img:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
                                        >
                                          <X
                                            className="w-2.5 h-2.5"
                                            aria-hidden="true"
                                          />
                                        </button>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })}

                        {hasActiveOutlineFilter && paneVisibleIndices.length === 0 && (
                          <div className="py-8 text-center text-xs text-ink-muted space-y-2">
                            {statusFilter === 'todo' &&
                            !hasNarrowingSearchFilter &&
                            paneStats.done > 0 ? (
                              <>
                                <p>
                                  {tr(
                                    `当前没有未完成待办（已完成 ${paneStats.done} 项）`,
                                    `All ${paneStats.done} task(s) are completed`
                                  )}
                                </p>
                                <div className="flex items-center justify-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setStatusFilter('all')}
                                    className="px-2.5 py-1 rounded-md bg-subtle text-ink hover:opacity-85 transition-opacity cursor-pointer"
                                  >
                                    {tr('查看全部', 'Show all')}
                                  </button>
                                  {!readOnly && (
                                    <button
                                      type="button"
                                      onClick={() => handleAppendBottomTask(splitId)}
                                      className="px-2.5 py-1 rounded-md border border-hairline bg-canvas text-ink hover:bg-subtle transition-colors cursor-pointer"
                                    >
                                      {tr('+ 新建待办', '+ New task')}
                                    </button>
                                  )}
                                </div>
                              </>
                            ) : (
                              <>
                                <p>
                                  {tr(
                                    '当前筛选条件下无匹配待办',
                                    'No tasks match current filters'
                                  )}
                                </p>
                                <button
                                  type="button"
                                  onClick={clearAllFilters}
                                  className="px-2.5 py-1 rounded-md bg-subtle text-ink hover:opacity-85 transition-opacity cursor-pointer"
                                >
                                  {tr('显示全部', 'Show all')}
                                </button>
                              </>
                            )}
                          </div>
                        )}

                        {!readOnly && (
                          <div className="pt-2">
                            <button
                              type="button"
                              onClick={() => handleAppendBottomTask(splitId)}
                              className="inline-flex items-center gap-1.5 text-xs text-ink-muted hover:text-ink py-2 px-1 transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{tr('添加待办', 'Add task')}</span>
                            </button>
                          </div>
                        )}
                      </div>
                      )}
                    </section>
                  );
              };

              return (
                <div
                  className={
                    isMultiSplit ? 'mt-4 flex flex-col gap-3.5' : 'mt-3'
                  }
                >
                  {activeSplitPaneViews.map((view) => renderOutlineSplitPane(view))}

                  {activeSplitPaneViews.length === 0 &&
                    archivedSplitPaneViews.length > 0 && (
                      <div className="rounded-xl border border-dashed border-hairline bg-canvas/50 px-4 py-6 text-center text-xs text-ink-muted flex flex-col items-center gap-2">
                        <span>
                          {tr(
                            '当前全部分栏均已归档完成',
                            'All split panes are archived as completed'
                          )}
                        </span>
                        {!readOnly && (
                          <button
                            type="button"
                            onClick={handleCreateNewSplit}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-hairline bg-surface text-ink hover:border-accent/60 transition-colors cursor-pointer"
                          >
                            <Plus className="w-3 h-3" aria-hidden="true" />
                            <span>{tr('新建分栏', 'New Split')}</span>
                          </button>
                        )}
                      </div>
                    )}

                  {archivedSplitPaneViews.length > 0 && (
                    <div className="mt-2 pt-3 border-t border-hairline/70 flex flex-col gap-2.5">
                      <button
                        type="button"
                        aria-expanded={isArchivedDrawerExpanded}
                        onClick={() => setArchivedDrawerOpen((v) => !v)}
                        className="inline-flex items-center gap-1.5 self-start px-2 py-1 rounded-md text-xs text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer select-none"
                      >
                        {isArchivedDrawerExpanded ? (
                          <ChevronDown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        )}
                        <Archive className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                        <span className="font-medium">
                          {tr(
                            `已归档分栏 (${archivedSplitPaneViews.length})`,
                            `Archived Splits (${archivedSplitPaneViews.length})`
                          )}
                        </span>
                      </button>
                      {isArchivedDrawerExpanded && (
                        <div className="flex flex-col gap-2.5">
                          {archivedSplitPaneViews.map((view) =>
                            renderOutlineSplitPane(view)
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        </div>

        {/* Floating Outline Task Drag Ghost */}
        {outlineRowGhost && (
          <div
            aria-hidden="true"
            style={{
              left: outlineRowGhost.x + 12,
              top: outlineRowGhost.y - 14,
            }}
            className="pointer-events-none fixed z-50 max-w-xs rounded-lg border border-accent bg-surface/95 px-3 py-1.5 shadow-xl text-xs font-medium text-ink flex items-center gap-1.5 truncate opacity-95"
          >
            <span className="truncate">{outlineRowGhost.title}</span>
            {outlineRowGhost.extraCount > 0 && (
              <span className="text-[10px] font-mono tabular-nums text-accent shrink-0">
                +{outlineRowGhost.extraCount}
              </span>
            )}
          </div>
        )}

        {/* Floating Outline Split Reorder Ghost */}
        {splitDragGhost && (
          <div
            aria-hidden="true"
            style={{
              left: splitDragGhost.x + 12,
              top: splitDragGhost.y - 14,
            }}
            className="pointer-events-none fixed z-50 max-w-xs rounded-lg border border-accent bg-surface/95 px-3 py-1.5 shadow-xl text-xs font-semibold text-ink flex items-center gap-1.5 truncate opacity-95"
          >
            <SplitColumnsSvg className="w-3 h-3 text-accent shrink-0" />
            <span className="truncate">{splitDragGhost.title}</span>
          </div>
        )}

        {/* Floating Kanban Drag Ghost Card */}
        {kanbanPointerGhost && (
          <div
            aria-hidden="true"
            style={{
              left: kanbanPointerGhost.x + 12,
              top: kanbanPointerGhost.y - 16,
              width: kanbanPointerGhost.width,
            }}
            className="pointer-events-none fixed z-50 rounded-xl border border-accent bg-surface/95 px-3 py-2.5 shadow-2xl text-[13px] font-medium text-ink leading-5 break-words [overflow-wrap:anywhere] opacity-95"
          >
            {kanbanPointerGhost.title}
          </div>
        )}

        {/* Focused Kanban Card Detail Modal */}
        {renderCardDetailModal()}

        {/* Lightbox Image Preview Modal */}
        {lightboxImage && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={lightboxImage.alt || tr('查看待办附图', 'View task attachment')}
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
                aria-label={tr('关闭大图预览', 'Close image preview')}
                className="self-end w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
              <img
                src={resolveTodoImgSrc(lightboxImage.src)}
                alt={lightboxImage.alt || lightboxImage.name || tr('待办附图', 'Task attachment')}
                referrerPolicy="no-referrer"
                className="max-w-full max-h-[78vh] rounded-lg object-contain shadow-2xl"
              />
              {(lightboxImage.name || lightboxImage.alt) && (
                <span className="text-xs text-white/80">
                  {lightboxImage.name || lightboxImage.alt}
                </span>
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

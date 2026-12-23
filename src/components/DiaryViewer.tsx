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
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  FileText,
  Image,
  Pencil,
  Pin,
  Plus,
  Search,
  StretchHorizontal,
  Trash2,
  X,
} from './ThemedIcons';
import { useI18n } from '../i18n';
import { compressImageFile } from '../utils/imageStore';
import { resolveImageSrc } from '../utils/markdown';
import {
  isTauriNativeClient,
  readLocalImageForDocument,
  recordNativeClipboardTextNative,
} from '../utils/localFileBridge';
import {
  DIARY_MOODS,
  DIARY_WEATHERS,
  buildMonthCalendarGrid,
  computeDiaryStats,
  countDiaryTextUnits,
  createDiaryEntry,
  createDiaryId,
  createInitialDiaryDocument,
  diaryDocumentToMarkdown,
  diaryEntryToMarkdown,
  filterDiaryEntries,
  findOrCreateEntryForDate,
  formatLocalDateISO,
  getDiaryMoodLabel,
  getDiaryWeatherLabel,
  getWeekdayLabel,
  parseDiaryJson,
  parseISODateParts,
  serializeDiaryDocument,
  sortDiaryEntries,
  type DiaryDocument,
  type DiaryEntry,
  type DiaryImage,
  type DiaryMoodId,
  type DiaryWeatherId,
} from '../utils/diaryCodec';

export interface DiaryViewerProps {
  docId: string;
  title: string;
  content: string;
  docFilePath?: string;
  imageAssets?: Record<string, string>;
  readOnly?: boolean;
  onChange: (nextJsonContent: string) => void;
  onPersistImages?: (
    files: File[]
  ) => Promise<Array<{ altText: string; markdownSrc: string }>>;
  onSwitchToSource?: () => void;
  onConvertToMarkdown?: (markdown: string, suggestedTitle: string) => void;
  onNotify?: (message: string) => void;
}

type DiaryViewMode = 'write' | 'read';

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

function autoResizeBodyTextarea(el: HTMLTextAreaElement | null, minPx = 280): void {
  if (!el) return;
  el.style.height = '0px';
  el.style.height = `${Math.max(el.scrollHeight, minPx)}px`;
}

async function copyTextSafe(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      if (isTauriNativeClient()) {
        void recordNativeClipboardTextNative(text);
      }
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    if (isTauriNativeClient()) {
      void recordNativeClipboardTextNative(text);
    }
    return true;
  } catch {
    return false;
  }
}

const WeatherGlyphSvg: React.FC<{ weather: DiaryWeatherId; className?: string }> = ({
  weather,
  className = 'w-3.5 h-3.5 shrink-0',
}) => {
  switch (weather) {
    case 'sunny':
      return (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className={className} aria-hidden="true">
          <circle cx="8" cy="8" r="3" />
          <path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M12.4 3.6l-1.1 1.1M4.7 11.3l-1.1 1.1" strokeLinecap="round" />
        </svg>
      );
    case 'cloudy':
      return (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className={className} aria-hidden="true">
          <path d="M4.8 12.2h6.7a2.7 2.7 0 0 0 .3-5.38A3.8 3.8 0 0 0 4.4 5.7a2.9 2.9 0 0 0 .4 6.5Z" strokeLinejoin="round" />
        </svg>
      );
    case 'rainy':
      return (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className={className} aria-hidden="true">
          <path d="M4.6 10.2h6.8a2.5 2.5 0 0 0 .3-4.98A3.6 3.6 0 0 0 4.3 4.2a2.7 2.7 0 0 0 .3 6Z" strokeLinejoin="round" />
          <path d="M5.6 12.2l-.7 1.8M8.3 12.2l-.7 1.8M11 12.2l-.7 1.8" strokeLinecap="round" />
        </svg>
      );
    case 'windy':
      return (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className={className} aria-hidden="true">
          <path d="M2.2 6.2h8.3a1.7 1.7 0 1 0-1.5-2.5M2.2 9.2h10.1a1.6 1.6 0 1 1-1.4 2.4M2.2 12h5.4" strokeLinecap="round" />
        </svg>
      );
    case 'snowy':
      return (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className={className} aria-hidden="true">
          <path d="M8 2.2v11.6M3 5.1l10 5.8M13 5.1L3 10.9" strokeLinecap="round" />
        </svg>
      );
    case 'night':
      return (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className={className} aria-hidden="true">
          <path d="M12.6 10.3A5.2 5.2 0 0 1 5.7 3.4a5.2 5.2 0 1 0 6.9 6.9Z" strokeLinejoin="round" />
        </svg>
      );
  }
};

function renderInlineDiaryFormatted(line: string): React.ReactNode[] {
  const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g);
  return tokens.map((tok, idx) => {
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-ink">
          {tok.slice(2, -2)}
        </strong>
      );
    }
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      return (
        <code
          key={idx}
          className="px-1.5 py-0.5 rounded bg-subtle border border-hairline font-mono text-[0.9em] text-ink"
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    if (tok.startsWith('*') && tok.endsWith('*') && tok.length > 2) {
      return (
        <em key={idx} className="italic text-ink">
          {tok.slice(1, -1)}
        </em>
      );
    }
    return <React.Fragment key={idx}>{tok}</React.Fragment>;
  });
}

const DiaryFormattedProse: React.FC<{ content: string; emptyLabel: string }> = ({
  content,
  emptyLabel,
}) => {
  const trimmed = content.trim();
  if (!trimmed) {
    return (
      <p className="text-sm text-ink-muted italic py-6">{emptyLabel}</p>
    );
  }

  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let paraBuffer: string[] = [];

  const flushParagraph = (keyPrefix: string) => {
    if (paraBuffer.length === 0) return;
    const joined = paraBuffer;
    paraBuffer = [];
    blocks.push(
      <p
        key={`p-${keyPrefix}`}
        className="text-[15px] leading-[1.85] text-ink whitespace-pre-wrap break-words"
      >
        {joined.map((ln, idx) => (
          <React.Fragment key={idx}>
            {idx > 0 ? '\n' : null}
            {renderInlineDiaryFormatted(ln)}
          </React.Fragment>
        ))}
      </p>
    );
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trimEnd();
    if (!line.trim()) {
      flushParagraph(String(idx));
      return;
    }
    if (/^###\s+/.test(line)) {
      flushParagraph(String(idx));
      blocks.push(
        <h4
          key={`h3-${idx}`}
          className="text-base font-semibold text-ink pt-2"
        >
          {renderInlineDiaryFormatted(line.replace(/^###\s+/, ''))}
        </h4>
      );
      return;
    }
    if (/^##\s+/.test(line)) {
      flushParagraph(String(idx));
      blocks.push(
        <h3
          key={`h2-${idx}`}
          className="text-lg font-semibold text-ink pt-3"
        >
          {renderInlineDiaryFormatted(line.replace(/^##\s+/, ''))}
        </h3>
      );
      return;
    }
    if (/^#\s+/.test(line)) {
      flushParagraph(String(idx));
      blocks.push(
        <h2
          key={`h1-${idx}`}
          className="text-xl font-semibold text-ink pt-3"
        >
          {renderInlineDiaryFormatted(line.replace(/^#\s+/, ''))}
        </h2>
      );
      return;
    }
    if (/^>\s?/.test(line)) {
      flushParagraph(String(idx));
      blocks.push(
        <blockquote
          key={`bq-${idx}`}
          className="px-4 py-2.5 rounded-md bg-subtle/70 border border-hairline text-[14px] leading-[1.75] text-ink-secondary"
        >
          {renderInlineDiaryFormatted(line.replace(/^>\s?/, ''))}
        </blockquote>
      );
      return;
    }
    if (/^[-*]\s+/.test(line)) {
      flushParagraph(String(idx));
      blocks.push(
        <div
          key={`li-${idx}`}
          className="flex items-start gap-2.5 text-[15px] leading-[1.8] text-ink pl-1"
        >
          <span className="text-ink-muted select-none">•</span>
          <span className="flex-1 min-w-0 break-words">
            {renderInlineDiaryFormatted(line.replace(/^[-*]\s+/, ''))}
          </span>
        </div>
      );
      return;
    }
    paraBuffer.push(line);
  });

  flushParagraph('end');

  return <div className="flex flex-col gap-3.5">{blocks}</div>;
};

export const DiaryViewer: React.FC<DiaryViewerProps> = React.memo(
  ({
    docId,
    title,
    content,
    docFilePath,
    imageAssets,
    readOnly = false,
    onChange,
    onPersistImages,
    onSwitchToSource,
    onConvertToMarkdown,
    onNotify,
  }) => {
    const { tr, isEn } = useI18n();
    const fallbackTitle = title || tr('日记本', 'Journal');
    const todayStr = useMemo(() => formatLocalDateISO(), []);

    const parsed = useMemo(
      () => parseDiaryJson(content, fallbackTitle),
      [content, fallbackTitle]
    );

    const [localDiary, setLocalDiary] = useState<DiaryDocument>(() => parsed.diary);
    const localDiaryRef = useRef<DiaryDocument>(parsed.diary);
    const lastEmittedContentRef = useRef<string>(content);

    useEffect(() => {
      if (content !== lastEmittedContentRef.current) {
        lastEmittedContentRef.current = content;
        const nextParsed = parseDiaryJson(content, fallbackTitle).diary;
        localDiaryRef.current = nextParsed;
        setLocalDiary(nextParsed);
      }
    }, [content, fallbackTitle]);

    const diary = parsed.parseError ? parsed.diary : localDiary;

    const commitDiary = useCallback(
      (updater: (prev: DiaryDocument) => DiaryDocument) => {
        if (readOnly || parsed.parseError) return;
        const updated = updater(localDiaryRef.current);
        const ensuredEntries =
          updated.entries.length > 0 ? updated.entries : [createDiaryEntry()];
        const nextDoc: DiaryDocument = {
          ...updated,
          format: 'marklite-diary',
          version: 1,
          entries: ensuredEntries,
          updatedAt: Date.now(),
        };
        const serialized = serializeDiaryDocument(nextDoc);
        localDiaryRef.current = nextDoc;
        lastEmittedContentRef.current = serialized;
        setLocalDiary(nextDoc);
        onChange(serialized);
      },
      [onChange, parsed.parseError, readOnly]
    );

    const [selectedEntryId, setSelectedEntryId] = useState<string>(
      () => diary.entries[0]?.id || ''
    );
    const [viewMode, setViewMode] = useState<DiaryViewMode>(
      readOnly ? 'read' : 'write'
    );
    const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
    const [calendarExpanded, setCalendarExpanded] = useState<boolean>(true);

    // Calendar month cursor (year, 1-based month)
    const initialDateParts = useMemo(() => {
      const firstDate = diary.entries[0]?.date || todayStr;
      return (
        parseISODateParts(firstDate) || {
          year: new Date().getFullYear(),
          month: new Date().getMonth() + 1,
          day: new Date().getDate(),
        }
      );
    }, [diary.entries, todayStr]);

    const [calYear, setCalYear] = useState<number>(initialDateParts.year);
    const [calMonth, setCalMonth] = useState<number>(initialDateParts.month);

    // Filter & Search state
    const [searchQuery, setSearchQuery] = useState<string>('');
    const [activeTag, setActiveTag] = useState<string | null>(null);
    const [activeMood, setActiveMood] = useState<DiaryMoodId | null>(null);

    // Tag draft & inline delete confirm
    const [tagDraft, setTagDraft] = useState<string>('');
    const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
    const [copiedEntryState, setCopiedEntryState] = useState<boolean>(false);
    const [lightboxImage, setLightboxImage] = useState<DiaryImage | null>(null);
    const [brokenImgIds, setBrokenImgIds] = useState<Record<string, boolean>>({});
    const [isDragOverPhotos, setIsDragOverPhotos] = useState<boolean>(false);

    // Reset active entry when switching docId
    const prevDocIdRef = useRef<string>(docId);
    useEffect(() => {
      if (prevDocIdRef.current !== docId) {
        prevDocIdRef.current = docId;
        const first = diary.entries[0];
        setSelectedEntryId(first?.id || '');
        setSearchQuery('');
        setActiveTag(null);
        setActiveMood(null);
        setConfirmDeleteId(null);
        const parts = parseISODateParts(first?.date || todayStr);
        if (parts) {
          setCalYear(parts.year);
          setCalMonth(parts.month);
        }
      }
    }, [diary.entries, docId, todayStr]);

    // Ensure selectedEntryId always resolves to an existing entry
    const activeEntry: DiaryEntry | null = useMemo(() => {
      if (diary.entries.length === 0) return null;
      return (
        diary.entries.find((e) => e.id === selectedEntryId) || diary.entries[0]
      );
    }, [diary.entries, selectedEntryId]);

    useEffect(() => {
      if (activeEntry && activeEntry.id !== selectedEntryId) {
        setSelectedEntryId(activeEntry.id);
      }
    }, [activeEntry, selectedEntryId]);

    useEffect(() => {
      setConfirmDeleteId(null);
      setTagDraft('');
    }, [activeEntry?.id]);

    // Image asset resolution (identical to TodoBoardViewer for local relative / Tauri images)
    const [localResolvedImages, setLocalResolvedImages] = useState<
      Record<string, string>
    >({});
    const fetchedLocalImgKeysRef = useRef<Set<string>>(new Set());

    useEffect(() => {
      if (!isTauriNativeClient()) return;
      const allSrcs = new Set<string>();
      for (const entry of diary.entries) {
        for (const img of entry.images) {
          const s = (img.src || '').trim();
          if (!s || /^(?:https?:|data:|blob:|asset:\/\/)/i.test(s)) continue;
          allSrcs.add(s);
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
    }, [diary.entries, docFilePath, imageAssets, localResolvedImages]);

    const resolveDiaryImgSrc = useCallback(
      (rawSrc: string): string => {
        const merged =
          Object.keys(localResolvedImages).length > 0
            ? { ...localResolvedImages, ...(imageAssets || {}) }
            : imageAssets;
        return resolveImageSrc(rawSrc, merged, docFilePath);
      },
      [docFilePath, imageAssets, localResolvedImages]
    );

    // Close lightbox on Escape
    useEffect(() => {
      if (!lightboxImage) return;
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          setLightboxImage(null);
        }
      };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
    }, [lightboxImage]);

    const bodyTextareaRef = useRef<HTMLTextAreaElement | null>(null);
    const fileInputRef = useRef<HTMLInputElement | null>(null);

    useLayoutEffect(() => {
      if (viewMode === 'write' && !readOnly) {
        autoResizeBodyTextarea(bodyTextareaRef.current, 280);
      }
    }, [activeEntry?.content, activeEntry?.id, readOnly, viewMode]);

    const stats = useMemo(
      () => computeDiaryStats(diary, todayStr),
      [diary, todayStr]
    );

    useEffect(() => {
      if (
        activeTag &&
        !stats.tags.some((t) => t.toLowerCase() === activeTag.toLowerCase())
      ) {
        setActiveTag(null);
      }
    }, [activeTag, stats.tags]);

    const calendarCells = useMemo(
      () =>
        buildMonthCalendarGrid(
          calYear,
          calMonth,
          stats.entriesByDate,
          todayStr
        ),
      [calMonth, calYear, stats.entriesByDate, todayStr]
    );

    const filteredEntries = useMemo(
      () =>
        filterDiaryEntries(diary.entries, {
          query: searchQuery,
          tag: activeTag,
          mood: activeMood,
        }),
      [activeMood, activeTag, diary.entries, searchQuery]
    );

    const hasActiveFilter =
      searchQuery.trim().length > 0 || activeTag !== null || activeMood !== null;

    const updateEntryById = useCallback(
      (entryId: string, patcher: (entry: DiaryEntry) => DiaryEntry) => {
        commitDiary((prev) => ({
          ...prev,
          entries: prev.entries.map((entry) =>
            entry.id === entryId
              ? { ...patcher(entry), updatedAt: Date.now() }
              : entry
          ),
        }));
      },
      [commitDiary]
    );

    const syncCalendarToDate = useCallback((dateStr: string) => {
      const parts = parseISODateParts(dateStr);
      if (parts) {
        setCalYear(parts.year);
        setCalMonth(parts.month);
      }
    }, []);

    const handleSelectEntry = useCallback(
      (entry: DiaryEntry) => {
        setSelectedEntryId(entry.id);
        syncCalendarToDate(entry.date);
      },
      [syncCalendarToDate]
    );

    const handleJumpOrWriteToday = useCallback(() => {
      syncCalendarToDate(todayStr);
      if (readOnly) {
        const existingToday = sortDiaryEntries(
          diary.entries.filter((e) => e.date === todayStr)
        )[0];
        if (existingToday) {
          setSelectedEntryId(existingToday.id);
        }
        return;
      }
      const res = findOrCreateEntryForDate(localDiaryRef.current, todayStr);
      if (res.created) {
        commitDiary(() => res.diary);
      }
      setSelectedEntryId(res.entryId);
      setViewMode('write');
    }, [commitDiary, diary.entries, readOnly, syncCalendarToDate, todayStr]);

    const handleCreateNewEntry = useCallback(
      (targetDateStr?: string) => {
        if (readOnly) return;
        const dateToUse = targetDateStr || todayStr;
        const fresh = createDiaryEntry({ date: dateToUse });
        commitDiary((prev) => ({
          ...prev,
          entries: [fresh, ...prev.entries],
        }));
        setSelectedEntryId(fresh.id);
        syncCalendarToDate(dateToUse);
        setViewMode('write');
      },
      [commitDiary, readOnly, syncCalendarToDate, todayStr]
    );

    const handleCalendarCellClick = useCallback(
      (dateStr: string) => {
        const existingOnDate = sortDiaryEntries(
          diary.entries.filter((e) => e.date === dateStr)
        );
        if (existingOnDate.length > 0) {
          setSelectedEntryId(existingOnDate[0].id);
          syncCalendarToDate(dateStr);
          return;
        }
        if (readOnly) return;
        const res = findOrCreateEntryForDate(localDiaryRef.current, dateStr);
        if (res.created) {
          commitDiary(() => res.diary);
        }
        setSelectedEntryId(res.entryId);
        syncCalendarToDate(dateStr);
        setViewMode('write');
      },
      [commitDiary, diary.entries, readOnly, syncCalendarToDate]
    );

    const handleShiftMonth = useCallback((delta: number) => {
      setCalMonth((prevMonth) => {
        const dt = new Date(calYear, prevMonth - 1 + delta, 1);
        setCalYear(dt.getFullYear());
        return dt.getMonth() + 1;
      });
    }, [calYear]);

    const attachImagesToActiveEntry = useCallback(
      async (files: File[]) => {
        if (readOnly || !activeEntry || files.length === 0) return;
        const targetEntryId = activeEntry.id;
        try {
          const newImages: DiaryImage[] = [];
          if (onPersistImages) {
            const persisted = await onPersistImages(files);
            for (const item of persisted) {
              if (!item.markdownSrc) continue;
              newImages.push({
                id: createDiaryId('dimg'),
                src: item.markdownSrc,
                alt: item.altText || tr('日记附图', 'Journal photo'),
                name: item.altText || undefined,
              });
            }
          } else {
            for (const file of files) {
              const compressed = await compressImageFile(file);
              newImages.push({
                id: createDiaryId('dimg'),
                src: compressed.dataUrl,
                alt: file.name || tr('日记附图', 'Journal photo'),
                name: file.name || undefined,
              });
            }
          }
          if (newImages.length > 0) {
            updateEntryById(targetEntryId, (entry) => ({
              ...entry,
              images: [...entry.images, ...newImages],
            }));
            onNotify?.(
              tr(
                `已添加 ${newImages.length} 张日记图片`,
                `Added ${newImages.length} photo(s)`
              )
            );
          }
        } catch {
          onNotify?.(tr('添加图片失败', 'Failed to attach image'));
        }
      },
      [activeEntry, onNotify, onPersistImages, readOnly, tr, updateEntryById]
    );

    const handleAddTag = useCallback(
      (rawTag: string) => {
        if (readOnly || !activeEntry) return;
        const cleaned = rawTag.replace(/^#+/, '').trim();
        if (!cleaned) return;
        updateEntryById(activeEntry.id, (entry) => {
          if (entry.tags.some((t) => t.toLowerCase() === cleaned.toLowerCase())) {
            return entry;
          }
          return {
            ...entry,
            tags: [...entry.tags, cleaned],
          };
        });
        setTagDraft('');
      },
      [activeEntry, readOnly, updateEntryById]
    );

    const handleRemoveTag = useCallback(
      (tagToRemove: string) => {
        if (readOnly || !activeEntry) return;
        updateEntryById(activeEntry.id, (entry) => ({
          ...entry,
          tags: entry.tags.filter((t) => t !== tagToRemove),
        }));
      },
      [activeEntry, readOnly, updateEntryById]
    );

    const handleDeleteActiveEntry = useCallback(() => {
      if (readOnly || !activeEntry) return;
      if (confirmDeleteId !== activeEntry.id) {
        setConfirmDeleteId(activeEntry.id);
        return;
      }
      const deletingId = activeEntry.id;
      const remaining = diary.entries.filter((e) => e.id !== deletingId);
      if (remaining.length === 0) {
        const replacement = createDiaryEntry({ date: todayStr });
        commitDiary((prev) => ({
          ...prev,
          entries: [replacement],
        }));
        setSelectedEntryId(replacement.id);
        syncCalendarToDate(replacement.date);
      } else {
        const nextFocus = sortDiaryEntries(remaining)[0];
        commitDiary((prev) => ({
          ...prev,
          entries: remaining,
        }));
        if (nextFocus) {
          setSelectedEntryId(nextFocus.id);
          syncCalendarToDate(nextFocus.date);
        }
      }
      setConfirmDeleteId(null);
      onNotify?.(tr('已删除该篇日记', 'Entry deleted'));
    }, [
      activeEntry,
      commitDiary,
      confirmDeleteId,
      diary.entries,
      onNotify,
      readOnly,
      syncCalendarToDate,
      todayStr,
      tr,
    ]);

    const handleCopyActiveEntryMd = useCallback(async () => {
      if (!activeEntry) return;
      const md = diaryEntryToMarkdown(activeEntry, isEn);
      const ok = await copyTextSafe(md);
      if (ok) {
        setCopiedEntryState(true);
        window.setTimeout(() => setCopiedEntryState(false), 1600);
        onNotify?.(tr('已复制当前日记为 Markdown', 'Copied entry as Markdown'));
      }
    }, [activeEntry, isEn, onNotify, tr]);

    const handleExportFullDiaryMd = useCallback(async () => {
      const md = diaryDocumentToMarkdown(diary, isEn);
      if (onConvertToMarkdown) {
        const suggested = `${diary.title || tr('日记本', 'Journal')}.md`;
        onConvertToMarkdown(md, suggested);
        return;
      }
      const ok = await copyTextSafe(md);
      if (ok) {
        onNotify?.(
          tr('已复制整本日记 Markdown', 'Copied full journal as Markdown')
        );
      }
    }, [diary, isEn, onConvertToMarkdown, onNotify, tr]);

    if (parsed.parseError) {
      return (
        <div className="flex-1 h-full flex items-center justify-center bg-canvas p-6">
          <div className="max-w-md w-full rounded-lg border border-hairline bg-surface p-6 flex flex-col gap-3">
            <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400 font-medium text-sm">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>
                {tr('日记文件 JSON 格式异常', 'Invalid Diary JSON Format')}
              </span>
            </div>
            <p className="text-xs text-ink-secondary leading-relaxed break-words">
              {parsed.parseError}
            </p>
            {onSwitchToSource && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={onSwitchToSource}
                  className="px-3.5 py-1.5 rounded-md bg-accent text-white text-xs font-medium hover:opacity-90 transition-opacity whitespace-nowrap"
                >
                  {tr('切换到源码修复', 'Edit Raw JSON Source')}
                </button>
              </div>
            )}
          </div>
        </div>
      );
    }

    const activeEntryWordCount = activeEntry
      ? countDiaryTextUnits(activeEntry.title) +
        countDiaryTextUnits(activeEntry.content)
      : 0;

    const weekdayHeaders = isEn
      ? ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']
      : ['一', '二', '三', '四', '五', '六', '日'];

    const monthHeaderLabel = isEn
      ? new Date(calYear, calMonth - 1, 1).toLocaleDateString('en-US', {
          year: 'numeric',
          month: 'short',
        })
      : `${calYear}年${String(calMonth).padStart(2, '0')}月`;

    return (
      <div
        className="flex h-full min-h-0 w-full bg-canvas text-ink select-none"
        data-testid="diary-viewer-root"
      >
        {/* Hidden image picker */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files || []).filter((f) =>
              f.type.startsWith('image/')
            );
            e.target.value = '';
            if (files.length > 0) {
              void attachImagesToActiveEntry(files);
            }
          }}
        />

        {/* Left Sidebar: Title, Calendar, Search & Timeline */}
        {sidebarOpen && (
          <aside
            aria-label={tr('日记日历与目录', 'Journal calendar and entries')}
            className="w-[268px] sm:w-[280px] shrink-0 h-full border-r border-hairline bg-surface/55 flex flex-col min-h-0"
          >
            {/* Notebook Header */}
            <div className="px-4 pt-4 pb-3 border-b border-hairline flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <BookOpen className="w-4 h-4 text-accent shrink-0" />
                  <input
                    type="text"
                    value={diary.title}
                    readOnly={readOnly}
                    aria-label={tr('日记本标题', 'Journal title')}
                    placeholder={tr('日记本标题…', 'Journal title…')}
                    onChange={(e) => {
                      const val = e.target.value;
                      commitDiary((prev) => ({ ...prev, title: val }));
                    }}
                    className="w-full min-w-0 bg-transparent text-sm font-semibold text-ink placeholder:text-ink-muted focus:outline-none truncate select-text"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setSidebarOpen(false)}
                  title={tr('收起侧栏', 'Collapse sidebar')}
                  aria-label={tr('收起日记侧栏', 'Collapse journal sidebar')}
                  className="p-1 rounded text-ink-muted hover:text-ink hover:bg-subtle transition-colors shrink-0"
                >
                  <StretchHorizontal className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Clean unboxed tabular stats */}
              <div className="flex items-center flex-wrap gap-1.5 text-[11px] text-ink-muted tabular-nums">
                <span>
                  {isEn
                    ? `${stats.totalEntries} entries`
                    : `${stats.totalEntries} 篇`}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {isEn
                    ? `${stats.activeDays} days`
                    : `${stats.activeDays} 天`}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {isEn
                    ? `${stats.totalWords} words`
                    : `${stats.totalWords} 字`}
                </span>
                {stats.currentStreak >= 2 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-accent font-medium">
                      {isEn
                        ? `${stats.currentStreak}d streak`
                        : `连续 ${stats.currentStreak} 天`}
                    </span>
                  </>
                )}
              </div>

              {/* Primary Quick Actions */}
              {!readOnly && (
                <div className="flex items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={handleJumpOrWriteToday}
                    className="flex-1 px-3 py-1.5 rounded-md bg-accent text-white text-xs font-medium hover:opacity-90 transition-opacity whitespace-nowrap text-center"
                  >
                    {tr('写今天', 'Write Today')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCreateNewEntry(activeEntry?.date || todayStr)}
                    className="px-3 py-1.5 rounded-md border border-hairline bg-canvas text-ink text-xs font-medium hover:bg-subtle transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{tr('新篇', 'New')}</span>
                  </button>
                </div>
              )}
            </div>

            {/* Interactive Month Calendar */}
            <div className="px-3.5 py-2.5 border-b border-hairline">
              <div className="flex items-center justify-between gap-1 mb-2">
                <button
                  type="button"
                  onClick={() => setCalendarExpanded((v) => !v)}
                  aria-expanded={calendarExpanded}
                  className="text-xs font-semibold text-ink hover:text-accent transition-colors tabular-nums whitespace-nowrap"
                >
                  {monthHeaderLabel}
                </button>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      const parts = parseISODateParts(todayStr);
                      if (parts) {
                        setCalYear(parts.year);
                        setCalMonth(parts.month);
                      }
                    }}
                    className="px-1.5 py-0.5 rounded text-[11px] text-ink-secondary hover:text-ink hover:bg-subtle transition-colors whitespace-nowrap"
                  >
                    {tr('今', 'Today')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleShiftMonth(-1)}
                    aria-label={tr('上个月', 'Previous month')}
                    className="p-1 rounded text-ink-secondary hover:text-ink hover:bg-subtle transition-colors"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleShiftMonth(1)}
                    aria-label={tr('下个月', 'Next month')}
                    className="p-1 rounded text-ink-secondary hover:text-ink hover:bg-subtle transition-colors"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {calendarExpanded && (
                <div>
                  <div className="grid grid-cols-7 gap-0.5 text-center mb-1">
                    {weekdayHeaders.map((wd) => (
                      <span
                        key={wd}
                        className="text-[10px] text-ink-muted font-medium py-0.5"
                      >
                        {wd}
                      </span>
                    ))}
                  </div>
                  <div className="grid grid-cols-7 gap-0.5">
                    {calendarCells.map((cell) => {
                      const isSelectedDate = activeEntry?.date === cell.dateStr;
                      return (
                        <button
                          key={cell.dateStr}
                          type="button"
                          onClick={() => handleCalendarCellClick(cell.dateStr)}
                          aria-label={
                            cell.entryCount > 0
                              ? `${cell.dateStr} (${cell.entryCount})`
                              : cell.dateStr
                          }
                          aria-pressed={isSelectedDate}
                          className={`relative h-7 rounded flex flex-col items-center justify-center text-[11px] tabular-nums transition-colors ${
                            isSelectedDate
                              ? 'bg-accent text-white font-semibold'
                              : cell.inCurrentMonth
                              ? 'text-ink hover:bg-subtle'
                              : 'text-ink-muted/45 hover:bg-subtle/60'
                          } ${
                            cell.isToday && !isSelectedDate
                              ? 'ring-1 ring-inset ring-accent/55 font-semibold text-accent'
                              : ''
                          }`}
                        >
                          <span className="leading-none">{cell.day}</span>
                          {cell.entryCount > 0 && (
                            <span
                              aria-hidden="true"
                              className={`mt-0.5 w-2.5 h-[1.5px] rounded-full ${
                                isSelectedDate ? 'bg-white/90' : 'bg-accent/80'
                              }`}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Search & Tag Filter */}
            <div className="px-3.5 py-2.5 border-b border-hairline flex flex-col gap-2">
              <div className="relative flex items-center">
                <Search className="w-3.5 h-3.5 text-ink-muted absolute left-2.5 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  aria-label={tr('搜索日记', 'Search journal entries')}
                  placeholder={tr('搜索标题、正文、标签…', 'Search entries, tags…')}
                  className="w-full pl-8 pr-7 py-1.5 rounded-md border border-hairline bg-canvas text-xs text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent/60 select-text"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label={tr('清空搜索', 'Clear search')}
                    className="absolute right-2 p-0.5 text-ink-muted hover:text-ink"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              {(stats.tags.length > 0 || activeMood !== null) && (
                <div className="flex items-center gap-1 overflow-x-auto marklite-scroll pb-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTag(null);
                      setActiveMood(null);
                    }}
                    className={`px-2 py-0.5 rounded text-[11px] whitespace-nowrap shrink-0 transition-colors ${
                      activeTag === null && activeMood === null
                        ? 'bg-subtle text-ink font-medium'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {tr('全部', 'All')}
                  </button>
                  {stats.tags.map((tag) => {
                    const isTagActive =
                      activeTag?.toLowerCase() === tag.toLowerCase();
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() =>
                          setActiveTag(isTagActive ? null : tag)
                        }
                        className={`px-2 py-0.5 rounded text-[11px] whitespace-nowrap shrink-0 transition-colors ${
                          isTagActive
                            ? 'bg-accent/15 text-accent font-medium'
                            : 'text-ink-secondary hover:text-ink hover:bg-subtle/60'
                        }`}
                      >
                        #{tag}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Chronological Entry Timeline */}
            <div className="flex-1 min-h-0 overflow-y-auto marklite-scroll divide-y divide-hairline">
              {filteredEntries.length === 0 ? (
                <div className="px-4 py-8 text-center flex flex-col items-center gap-2">
                  <p className="text-xs text-ink-muted">
                    {hasActiveFilter
                      ? tr('没有匹配的日记记录', 'No matching journal entries')
                      : tr('暂无日记，点击上方开始记录', 'No entries yet')}
                  </p>
                  {hasActiveFilter && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setActiveTag(null);
                        setActiveMood(null);
                      }}
                      className="px-2.5 py-1 rounded border border-hairline text-xs text-ink-secondary hover:text-ink hover:bg-subtle transition-colors"
                    >
                      {tr('清除筛选', 'Clear Filters')}
                    </button>
                  )}
                </div>
              ) : (
                filteredEntries.map((entry) => {
                  const isActive = activeEntry?.id === entry.id;
                  const firstBodyLine = entry.content
                    .split('\n')
                    .map((l) => l.trim())
                    .find(Boolean);
                  const displayTitle =
                    entry.title.trim() ||
                    firstBodyLine ||
                    tr('无标题日记', 'Untitled Entry');
                  const entryWords =
                    countDiaryTextUnits(entry.title) +
                    countDiaryTextUnits(entry.content);
                  const weekday = getWeekdayLabel(entry.date, isEn);
                  const weatherTxt = getDiaryWeatherLabel(entry.weather, isEn);
                  const moodTxt = getDiaryMoodLabel(entry.mood, isEn);

                  return (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => handleSelectEntry(entry)}
                      className={`w-full text-left px-4 py-3 flex flex-col gap-1 transition-colors ${
                        isActive
                          ? 'bg-accent/10'
                          : 'hover:bg-subtle/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted tabular-nums">
                        <div className="flex items-center gap-1.5 min-w-0 truncate">
                          <span
                            className={
                              isActive ? 'text-accent font-semibold' : 'text-ink-secondary font-medium'
                            }
                          >
                            {entry.date}
                          </span>
                          <span>{weekday}</span>
                          {weatherTxt && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{weatherTxt}</span>
                            </>
                          )}
                          {moodTxt && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{moodTxt}</span>
                            </>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {entry.pinned && (
                            <Pin className="w-3 h-3 text-accent" />
                          )}
                          <span>
                            {isEn ? `${entryWords}w` : `${entryWords}字`}
                          </span>
                        </div>
                      </div>

                      <div className="text-[13px] font-medium text-ink truncate">
                        {displayTitle}
                      </div>

                      {entry.title.trim() && firstBodyLine && (
                        <div className="text-xs text-ink-muted truncate">
                          {firstBodyLine}
                        </div>
                      )}

                      {entry.tags.length > 0 && (
                        <div className="text-[11px] text-ink-muted truncate">
                          {entry.tags.map((t) => `#${t}`).join(' · ')}
                        </div>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </aside>
        )}

        {/* Right Editorial Writing / Reading Canvas */}
        <main
          className="flex-1 min-w-0 h-full overflow-y-auto marklite-scroll select-text"
          onDragOver={(e) => {
            if (readOnly) return;
            if (Array.from(e.dataTransfer?.types || []).includes('Files')) {
              e.preventDefault();
              setIsDragOverPhotos(true);
            }
          }}
          onDragLeave={() => setIsDragOverPhotos(false)}
          onDrop={(e) => {
            if (readOnly) return;
            setIsDragOverPhotos(false);
            const files = extractClipboardImageFiles(e.dataTransfer);
            if (files.length > 0) {
              e.preventDefault();
              void attachImagesToActiveEntry(files);
            }
          }}
        >
          {activeEntry ? (
            <div className="w-full max-w-3xl mx-auto px-6 sm:px-10 py-6 sm:py-8 flex flex-col gap-5">
              {/* Entry Top Controls Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-hairline">
                <div className="flex items-center flex-wrap gap-2.5">
                  {!sidebarOpen && (
                    <button
                      type="button"
                      onClick={() => setSidebarOpen(true)}
                      title={tr('展开日历与目录', 'Expand calendar sidebar')}
                      aria-label={tr('展开日记侧栏', 'Expand journal sidebar')}
                      className="p-1.5 rounded-md border border-hairline text-ink-secondary hover:text-ink hover:bg-subtle transition-colors"
                    >
                      <StretchHorizontal className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {readOnly || viewMode === 'read' ? (
                    <span className="text-sm font-semibold text-ink tabular-nums whitespace-nowrap">
                      {(() => {
                        const parts = parseISODateParts(activeEntry.date);
                        if (!parts || isEn) return activeEntry.date;
                        return `${parts.year}年${String(parts.month).padStart(2, '0')}月${String(parts.day).padStart(2, '0')}日`;
                      })()}
                    </span>
                  ) : (
                    <label className="relative inline-flex items-center gap-1.5 px-1.5 py-0.5 -ml-1.5 rounded-md hover:bg-subtle transition-colors cursor-pointer">
                      <span className="text-sm font-semibold text-ink tabular-nums whitespace-nowrap">
                        {(() => {
                          const parts = parseISODateParts(activeEntry.date);
                          if (!parts || isEn) return activeEntry.date;
                          return `${parts.year}年${String(parts.month).padStart(2, '0')}月${String(parts.day).padStart(2, '0')}日`;
                        })()}
                      </span>
                      <svg
                        viewBox="0 0 16 16"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.4"
                        aria-hidden="true"
                        className="w-3.5 h-3.5 text-ink-muted shrink-0"
                      >
                        <rect x="2.2" y="3.2" width="11.6" height="10.6" rx="1.8" />
                        <path d="M5.2 1.8v2.4M10.8 1.8v2.4M2.2 6.4h11.6" strokeLinecap="round" />
                      </svg>
                      <input
                        type="date"
                        value={activeEntry.date}
                        aria-label={tr('日记日期', 'Entry date')}
                        onClick={(e) => {
                          const el = e.currentTarget as HTMLInputElement & {
                            showPicker?: () => void;
                          };
                          try {
                            el.showPicker?.();
                          } catch {
                            // Ignore when showPicker is unsupported
                          }
                        }}
                        onChange={(e) => {
                          const nextDate = e.target.value;
                          if (!nextDate) return;
                          updateEntryById(activeEntry.id, (entry) => ({
                            ...entry,
                            date: nextDate,
                          }));
                          syncCalendarToDate(nextDate);
                        }}
                        className="sr-only"
                      />
                    </label>
                  )}

                  <span className="text-xs text-ink-secondary whitespace-nowrap">
                    {getWeekdayLabel(activeEntry.date, isEn)}
                  </span>

                  <span aria-hidden="true" className="text-ink-muted">
                    ·
                  </span>

                  {readOnly || viewMode === 'read' ? (
                    <span className="text-xs text-ink-secondary tabular-nums whitespace-nowrap">
                      {activeEntry.time}
                    </span>
                  ) : (
                    <label className="relative inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md hover:bg-subtle transition-colors cursor-pointer">
                      <span className="text-xs text-ink-secondary tabular-nums whitespace-nowrap">
                        {activeEntry.time}
                      </span>
                      <input
                        type="time"
                        value={activeEntry.time}
                        aria-label={tr('记录时间', 'Entry time')}
                        onClick={(e) => {
                          const el = e.currentTarget as HTMLInputElement & {
                            showPicker?: () => void;
                          };
                          try {
                            el.showPicker?.();
                          } catch {
                            // Ignore when showPicker is unsupported
                          }
                        }}
                        onChange={(e) => {
                          const nextTime = e.target.value;
                          if (!nextTime) return;
                          updateEntryById(activeEntry.id, (entry) => ({
                            ...entry,
                            time: nextTime,
                          }));
                        }}
                        className="sr-only"
                      />
                    </label>
                  )}

                  <span aria-hidden="true" className="text-ink-muted">
                    ·
                  </span>

                  <span className="text-xs text-ink-muted tabular-nums whitespace-nowrap">
                    {isEn
                      ? `${activeEntryWordCount} words`
                      : `${activeEntryWordCount} 字`}
                  </span>
                </div>

                {/* Right Action Buttons */}
                <div className="flex items-center flex-wrap gap-1.5">
                  {!readOnly && (
                    <div
                      role="group"
                      aria-label={tr('书写或阅读模式', 'Write or Read mode')}
                      className="inline-flex items-center p-0.5 rounded-md bg-subtle border border-hairline"
                    >
                      <button
                        type="button"
                        onClick={() => setViewMode('write')}
                        className={`px-2.5 py-1 rounded text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
                          viewMode === 'write'
                            ? 'bg-canvas text-ink shadow-2xs'
                            : 'text-ink-secondary hover:text-ink'
                        }`}
                      >
                        <Pencil className="w-3 h-3" />
                        <span>{tr('书写', 'Write')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode('read')}
                        className={`px-2.5 py-1 rounded text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
                          viewMode === 'read'
                            ? 'bg-canvas text-ink shadow-2xs'
                            : 'text-ink-secondary hover:text-ink'
                        }`}
                      >
                        <Eye className="w-3 h-3" />
                        <span>{tr('阅读', 'Read')}</span>
                      </button>
                    </div>
                  )}

                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      title={tr('插入图片（支持 Ctrl+V 粘贴）', 'Attach photo (or Ctrl+V)')}
                      className="px-2.5 py-1 rounded-md border border-hairline text-xs text-ink-secondary hover:text-ink hover:bg-subtle transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <Image className="w-3.5 h-3.5" />
                      <span>{tr('附图', 'Photo')}</span>
                    </button>
                  )}

                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() =>
                        updateEntryById(activeEntry.id, (entry) => ({
                          ...entry,
                          pinned: !entry.pinned,
                        }))
                      }
                      aria-pressed={Boolean(activeEntry.pinned)}
                      title={tr('置顶这篇日记', 'Pin entry')}
                      className={`px-2 py-1 rounded-md border text-xs transition-colors inline-flex items-center gap-1 whitespace-nowrap ${
                        activeEntry.pinned
                          ? 'border-accent/40 bg-accent/10 text-accent font-medium'
                          : 'border-hairline text-ink-secondary hover:text-ink hover:bg-subtle'
                      }`}
                    >
                      <Pin className="w-3.5 h-3.5" />
                      <span>{tr('置顶', 'Pin')}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleCopyActiveEntryMd()}
                    title={tr('复制本篇为 Markdown', 'Copy entry as Markdown')}
                    className="px-2 py-1 rounded-md border border-hairline text-xs text-ink-secondary hover:text-ink hover:bg-subtle transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    {copiedEntryState ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{tr('复制', 'Copy')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleExportFullDiaryMd()}
                    title={
                      onConvertToMarkdown
                        ? tr('导出整本日记为 Markdown 文稿', 'Export full journal as Markdown document')
                        : tr('复制整本日记 Markdown', 'Copy full journal Markdown')
                    }
                    className="px-2 py-1 rounded-md border border-hairline text-xs text-ink-secondary hover:text-ink hover:bg-subtle transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>{tr('导出文稿', 'Export MD')}</span>
                  </button>

                  {!readOnly && (
                    <button
                      type="button"
                      onClick={handleDeleteActiveEntry}
                      onBlur={() => setConfirmDeleteId(null)}
                      aria-label={
                        confirmDeleteId === activeEntry.id
                          ? tr('确认删除本篇日记', 'Confirm delete entry')
                          : tr('删除本篇日记', 'Delete entry')
                      }
                      className={`px-2 py-1 rounded-md border text-xs transition-colors inline-flex items-center gap-1 whitespace-nowrap ${
                        confirmDeleteId === activeEntry.id
                          ? 'border-red-500/50 bg-red-500/10 text-red-600 dark:text-red-400 font-medium'
                          : 'border-hairline text-ink-muted hover:text-red-600 hover:border-red-500/30'
                      }`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>
                        {confirmDeleteId === activeEntry.id
                          ? tr('确认删除', 'Confirm')
                          : tr('删除', 'Delete')}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {/* Weather, Mood, Location & Tags Strip */}
              {!readOnly && viewMode === 'write' ? (
                <div className="flex flex-col gap-2.5 pb-3.5 border-b border-hairline text-xs">
                  {/* Weather + Mood interactive selectors */}
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                    <div className="flex items-center flex-wrap gap-1">
                      <span className="text-ink-muted mr-1 whitespace-nowrap">
                        {tr('天气', 'Weather')}
                      </span>
                      {DIARY_WEATHERS.map((w) => {
                        const selected = activeEntry.weather === w.id;
                        return (
                          <button
                            key={w.id}
                            type="button"
                            aria-pressed={selected}
                            onClick={() =>
                              updateEntryById(activeEntry.id, (entry) => ({
                                ...entry,
                                weather: selected ? undefined : w.id,
                              }))
                            }
                            className={`px-2 py-1 rounded inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
                              selected
                                ? 'bg-accent/15 text-accent font-medium'
                                : 'text-ink-secondary hover:text-ink hover:bg-subtle'
                            }`}
                          >
                            <WeatherGlyphSvg weather={w.id} />
                            <span>{isEn ? w.en : w.zh}</span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center flex-wrap gap-1">
                      <span className="text-ink-muted mr-1 whitespace-nowrap">
                        {tr('心情', 'Mood')}
                      </span>
                      {DIARY_MOODS.map((m) => {
                        const selected = activeEntry.mood === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            aria-pressed={selected}
                            onClick={() =>
                              updateEntryById(activeEntry.id, (entry) => ({
                                ...entry,
                                mood: selected ? undefined : m.id,
                              }))
                            }
                            className={`px-2 py-1 rounded transition-colors whitespace-nowrap ${
                              selected
                                ? 'bg-accent/15 text-accent font-medium'
                                : 'text-ink-secondary hover:text-ink hover:bg-subtle'
                            }`}
                          >
                            {isEn ? m.en : m.zh}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Location & Tags row */}
                  <div className="flex flex-wrap items-center gap-3 pt-0.5">
                    <div className="flex items-center gap-1.5">
                      <span className="text-ink-muted whitespace-nowrap">
                        {tr('地点', 'Place')}
                      </span>
                      <input
                        type="text"
                        value={activeEntry.location || ''}
                        aria-label={tr('记录地点', 'Location')}
                        placeholder={tr('城市或地点…', 'City or place…')}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateEntryById(activeEntry.id, (entry) => ({
                            ...entry,
                            location: val.trim() ? val : undefined,
                          }));
                        }}
                        className="w-32 sm:w-40 px-2 py-0.5 rounded border border-hairline bg-surface/60 text-xs text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent/60"
                      />
                    </div>

                    <div className="flex items-center flex-wrap gap-1.5 flex-1 min-w-[180px]">
                      <span className="text-ink-muted whitespace-nowrap">
                        {tr('标签', 'Tags')}
                      </span>
                      {activeEntry.tags.map((tag) => (
                        <span
                          key={tag}
                          className="inline-flex items-center gap-1 text-xs text-ink-secondary"
                        >
                          <span>#{tag}</span>
                          <button
                            type="button"
                            onClick={() => handleRemoveTag(tag)}
                            aria-label={tr(`移除标签 ${tag}`, `Remove tag ${tag}`)}
                            className="text-ink-muted hover:text-red-500"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                      <input
                        type="text"
                        value={tagDraft}
                        aria-label={tr('添加日记标签', 'Add entry tag')}
                        placeholder={tr('+ 输入标签回车…', '+ Add tag & Enter…')}
                        onChange={(e) => setTagDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ',') {
                            e.preventDefault();
                            handleAddTag(tagDraft);
                          } else if (
                            e.key === 'Backspace' &&
                            !tagDraft &&
                            activeEntry.tags.length > 0
                          ) {
                            handleRemoveTag(
                              activeEntry.tags[activeEntry.tags.length - 1]
                            );
                          }
                        }}
                        onBlur={() => {
                          if (tagDraft.trim()) {
                            handleAddTag(tagDraft);
                          }
                        }}
                        className="w-32 px-2 py-0.5 rounded border border-transparent hover:border-hairline focus:border-accent/60 bg-transparent text-xs text-ink placeholder:text-ink-muted focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                /* Clean unboxed metadata summary line in Read mode */
                (activeEntry.weather ||
                  activeEntry.mood ||
                  activeEntry.location ||
                  activeEntry.tags.length > 0) && (
                  <div className="flex items-center flex-wrap gap-2 pb-3 border-b border-hairline text-xs text-ink-secondary">
                    {activeEntry.weather && (
                      <span className="inline-flex items-center gap-1">
                        <WeatherGlyphSvg weather={activeEntry.weather} />
                        <span>
                          {getDiaryWeatherLabel(activeEntry.weather, isEn)}
                        </span>
                      </span>
                    )}
                    {activeEntry.weather &&
                      (activeEntry.mood ||
                        activeEntry.location ||
                        activeEntry.tags.length > 0) && (
                        <span aria-hidden="true">·</span>
                      )}
                    {activeEntry.mood && (
                      <span>{getDiaryMoodLabel(activeEntry.mood, isEn)}</span>
                    )}
                    {activeEntry.mood &&
                      (activeEntry.location || activeEntry.tags.length > 0) && (
                        <span aria-hidden="true">·</span>
                      )}
                    {activeEntry.location && <span>{activeEntry.location}</span>}
                    {activeEntry.location && activeEntry.tags.length > 0 && (
                      <span aria-hidden="true">·</span>
                    )}
                    {activeEntry.tags.length > 0 && (
                      <span className="text-ink-muted">
                        {activeEntry.tags.map((t) => `#${t}`).join('  ')}
                      </span>
                    )}
                  </div>
                )
              )}

              {/* Drag-over photo hint */}
              {isDragOverPhotos && !readOnly && (
                <div className="px-4 py-2.5 rounded-md border border-dashed border-accent bg-accent/5 text-xs text-accent text-center">
                  {tr('松开鼠标将图片添加到今日日记', 'Drop images to attach to this entry')}
                </div>
              )}

              {/* Title + Prose Editor or Formatted Reading View */}
              {!readOnly && viewMode === 'write' ? (
                <div className="flex flex-col gap-3">
                  <input
                    type="text"
                    value={activeEntry.title}
                    aria-label={tr('日记标题', 'Entry title')}
                    placeholder={tr('写下今日标题（可选）…', 'Entry title (optional)…')}
                    onChange={(e) => {
                      const val = e.target.value;
                      updateEntryById(activeEntry.id, (entry) => ({
                        ...entry,
                        title: val,
                      }));
                    }}
                    className="w-full bg-transparent text-2xl font-semibold tracking-tight text-ink placeholder:text-ink-muted/60 focus:outline-none"
                  />

                  <textarea
                    ref={bodyTextareaRef}
                    value={activeEntry.content}
                    aria-label={tr('日记正文', 'Journal entry content')}
                    placeholder={tr(
                      '记录今天发生的片段、想法与感受…（支持 Markdown 段落语法与 Ctrl+V 粘贴图片）',
                      'Write down thoughts, moments, and reflections… (Supports Markdown & Ctrl+V image paste)'
                    )}
                    onChange={(e) => {
                      const val = e.target.value;
                      autoResizeBodyTextarea(e.currentTarget, 280);
                      updateEntryById(activeEntry.id, (entry) => ({
                        ...entry,
                        content: val,
                      }));
                    }}
                    onPaste={(e) => {
                      const imgFiles = extractClipboardImageFiles(
                        e.clipboardData
                      );
                      if (imgFiles.length > 0) {
                        e.preventDefault();
                        void attachImagesToActiveEntry(imgFiles);
                      }
                    }}
                    className="w-full min-h-[280px] resize-none overflow-hidden bg-transparent text-[15px] leading-[1.85] text-ink placeholder:text-ink-muted/55 focus:outline-none"
                  />
                </div>
              ) : (
                <article className="flex flex-col gap-4 pt-1">
                  {activeEntry.title.trim() && (
                    <h1 className="text-2xl font-semibold tracking-tight text-ink text-balance">
                      {activeEntry.title}
                    </h1>
                  )}
                  <DiaryFormattedProse
                    content={activeEntry.content}
                    emptyLabel={tr(
                      '这篇日记还没有正文内容。',
                      'This entry has no body text yet.'
                    )}
                  />
                </article>
              )}

              {/* Attached Images Gallery */}
              {activeEntry.images.length > 0 && (
                <div className="pt-3 border-t border-hairline flex flex-col gap-2.5">
                  <div className="text-xs text-ink-muted tabular-nums">
                    {isEn
                      ? `${activeEntry.images.length} photo(s)`
                      : `附图 (${activeEntry.images.length})`}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {activeEntry.images.map((img) => {
                      const resolvedSrc = resolveDiaryImgSrc(img.src);
                      const isBroken = Boolean(brokenImgIds[img.id]);
                      return (
                        <div
                          key={img.id}
                          className="group relative aspect-[4/3] rounded-lg border border-hairline bg-subtle overflow-hidden"
                        >
                          {isBroken || !resolvedSrc ? (
                            <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 p-3 text-ink-muted">
                              <Image className="w-5 h-5 opacity-60" />
                              <span className="text-[11px] truncate max-w-full">
                                {img.alt || img.name || tr('图片未找到', 'Image unavailable')}
                              </span>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setLightboxImage(img)}
                              aria-label={
                                img.alt || tr('查看大图', 'View full photo')
                              }
                              className="w-full h-full block focus:outline-none"
                            >
                              <img
                                src={resolvedSrc}
                                alt={img.alt || img.name || tr('日记附图', 'Journal photo')}
                                referrerPolicy="no-referrer"
                                onError={() =>
                                  setBrokenImgIds((prev) => ({
                                    ...prev,
                                    [img.id]: true,
                                  }))
                                }
                                className="w-full h-full object-cover transition-transform duration-150 group-hover:scale-[1.02]"
                              />
                            </button>
                          )}

                          {!readOnly && viewMode === 'write' && (
                            <button
                              type="button"
                              onClick={() =>
                                updateEntryById(activeEntry.id, (entry) => ({
                                  ...entry,
                                  images: entry.images.filter(
                                    (item) => item.id !== img.id
                                  ),
                                }))
                              }
                              aria-label={tr('移除图片', 'Remove photo')}
                              className="absolute top-1.5 right-1.5 p-1 rounded bg-black/65 text-white opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </main>

        {/* Lightbox Modal */}
        {lightboxImage && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={lightboxImage.alt || tr('日记图片预览', 'Photo preview')}
            onClick={() => setLightboxImage(null)}
            className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-6"
          >
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              aria-label={tr('关闭图片预览', 'Close photo preview')}
              className="absolute top-4 right-4 p-2 rounded-md bg-white/10 text-white hover:bg-white/20 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
            <img
              src={resolveDiaryImgSrc(lightboxImage.src)}
              alt={lightboxImage.alt || lightboxImage.name || tr('日记附图', 'Journal photo')}
              referrerPolicy="no-referrer"
              onClick={(e) => e.stopPropagation()}
              className="max-w-full max-h-[86vh] rounded-lg object-contain shadow-xl"
            />
          </div>
        )}
      </div>
    );
  }
);

DiaryViewer.displayName = 'DiaryViewer';
export default DiaryViewer;

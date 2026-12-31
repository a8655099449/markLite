/**
 * @license
 * SPDX-License-Identifier: MIT
 */

import React, {
  Suspense,
  lazy,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  CommandPaletteModal,
  type PaletteCommandItem,
} from './components/CommandPaletteModal';
import {
  I18nProvider,
  localizeThemeMeta,
  normalizeAppLanguage,
  setCurrentLanguage,
} from './i18n';
import { ErrorBoundary } from './components/ErrorBoundary';
import { CommentsPanel } from './components/CommentsPanel';
import {
  DirectPreview,
  type DirectPreviewHandle,
  type PastedImageMarkdownItem,
} from './components/DirectPreview';
import { EditorContextMenu } from './components/EditorContextMenu';
import { FileTypeIcon } from './components/FileTypeIcon';
import { FindReplaceBar } from './components/FindReplaceBar';
import type { GlobalSearchHit } from './components/GlobalSearchModal';
import {
  OutlinePanel,
  type OutlineNodeItem,
} from './components/OutlinePanel';
import { ShortcutsModal } from './components/ShortcutsModal';
import {
  Sidebar,
  type WorkspaceFolderState,
} from './components/Sidebar';
import type { ProjectSettingsUpdatePayload } from './components/ProjectSettingsModal';
import { SourceEditor, type SourceEditorHandle } from './components/SourceEditor';
import { StructuredFileBar } from './components/StructuredFileBar';
import { TopHeader } from './components/TopHeader';
import { UpdateDialog } from './components/UpdateDialog';
import type { WordEditorHandle } from './components/WordEditor';
import type { PdfViewerHandle } from './components/PdfViewer';
import type { EpubViewerHandle } from './components/EpubViewer';
import type { SpreadsheetViewerHandle } from './components/SpreadsheetViewer';

const WordEditor = lazy(() => import('./components/WordEditor'));
const PdfViewer = lazy(() => import('./components/PdfViewer'));
const ImageViewer = lazy(() => import('./components/ImageViewer'));
const EpubViewer = lazy(() => import('./components/EpubViewer'));
const AppPackageViewer = lazy(() =>
  import('./components/AppPackageViewer').then((m) => ({
    default: m.AppPackageViewer,
  }))
);
const TodoBoardViewer = lazy(() => import('./components/TodoBoardViewer'));
const DiaryViewer = lazy(() => import('./components/DiaryViewer'));
const DailyReportViewer = lazy(() => import('./components/DailyReportViewer'));
const LaunchBoardViewer = lazy(() => import('./components/LaunchBoardViewer'));
const DxfViewer = lazy(() => import('./components/DxfViewer'));
const HarViewer = lazy(() => import('./components/HarViewer'));
const SpreadsheetViewer = lazy(() => import('./components/SpreadsheetViewer'));
const SecondarySplitPane = lazy(() => import('./components/SecondarySplitPane'));
import type { SettingsCategoryId } from './components/SettingsModal';
const SettingsModal = lazy(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal }))
);
const HistoryModal = lazy(() =>
  import('./components/HistoryModal').then((m) => ({ default: m.HistoryModal }))
);
const GlobalSearchModal = lazy(() =>
  import('./components/GlobalSearchModal').then((m) => ({
    default: m.GlobalSearchModal,
  }))
);
import {
  resolveProseFontClass,
  VALID_PROSE_FONT_MODES,
} from './constants/fonts';
import {
  applyThemeToDocument,
  ensureThemeStylesheet,
  INITIAL_DOCUMENTS,
  MINIMALIST_THEMES,
  setActiveThemeId,
} from './constants/themes';
import { syncThemeFavicon } from './utils/styleIcons';
import {
  DEFAULT_GITHUB_REPO,
  detectRuntimeCarrier,
} from './constants/version';
import { useDesktopUpdate } from './hooks/useDesktopUpdate';
import type {
  DocKind,
  EditorMode,
  EditorSettings,
  HeadingItem,
  MarkdownDocument,
  PinnedFileEntry,
  RecentFileEntry,
  ThemeId,
} from './types/editor';
import {
  isFilePathPinned,
  mergeInitialPinnedFiles,
  parsePinnedFiles,
  removePinnedFile,
  renamePinnedFile,
  upsertPinnedFile,
} from './utils/pinnedFiles';
import {
  TabScrollMemoryStore,
  applyScrollSnapshotToViewport,
  captureViewportScrollSnapshot,
  resolveScrollPaneKey,
} from './utils/tabScrollMemory';
import {
  loadDocumentsSnapshotFromIdb,
  loadDocxPreservedContext,
  releaseInactiveBinaryCaches,
  removeBinaryAssetsForDoc,
  saveAppPackageBytesForDoc,
  saveAppPackageFileForDoc,
  saveDocumentsSnapshotToIdb,
  saveDocxPreservedContext,
  saveDxfBytesForDoc,
  saveEpubBytesForDoc,
  saveImageBytesForDoc,
  saveImageFileForDoc,
  savePdfBytesForDoc,
} from './utils/docBinaryStore';
import {
  clearDocumentSearchTextCache,
  type UnifiedDocSearchHit,
} from './utils/multiFormatUtils';
import {
  DEFAULT_DISK_INDEX_STATUS,
  normalizeDiskSearchConfig,
  normalizePathForDedup,
  type DiskIndexStatus,
} from './utils/diskSearch';
import {
  appendCommentThread,
  deleteCommentThread,
  extractMarkdownComments,
  generateNextCommentId,
  replyToCommentThread,
  setCommentThreadStatus,
} from './utils/markdownComments';
import {
  detectDocKindFromName,
  getDocumentKind,
  getMimeTypeFromImageName,
  getStructuredLanguageLabel,
  isStructuredTextFileName,
  isZipBundleFileName,
  stripDocExtension,
} from './utils/docType';
import {
  buildDocxBytes,
  createBlankDocxHtml,
  extractPlainTextFromHtml,
  parseDocxBytes,
  wordHtmlToMarkdown,
} from './utils/docxCodec';
import { encodeTextWithEncoding, formatJsonContent } from './utils/encodingDetect';
import { buildEpubBytes } from './utils/epubCodec';
import {
  buildMarkdownBundleZip,
  computeBacklinksForDocument,
  extractFilesFromZipArchive,
  type BacklinkReference,
  type ScannableNoteSource,
} from './utils/knowledgeBundle';
import {
  buildXlsxBytes,
  createBlankWorkbook,
  deserializeWorkbookState,
  markdownTablesToWorkbook,
  serializeDelimitedRows,
  serializeWorkbookState,
  workbookToMarkdownDocument,
} from './utils/sheetCodec';
import { pullBackupFromWebDav, pushBackupToWebDav } from './utils/syncBridge';
import {
  compressImageFile,
  loadAllImageAssetsFromDb,
  loadBrowserWorkspaceFolders,
  saveBrowserWorkspaceFolders,
} from './utils/imageStore';
import {
  DEFAULT_CLIPBOARD_HOTKEY,
  DEFAULT_QUICK_LAUNCHER_HOTKEY,
  bindBrowserDocWorkspaceRoot,
  bindBrowserFileHandle,
  buildVirtualWorkspaceFromFileList,
  clearCustomImageDirectory,
  clearDefaultDocDirectory,
  closeNativeWindow,
  createWorkspaceMarkdownFile,
  createWorkspaceSubfolder,
  decodeOpenedFileFromBytes,
  exportHtmlDocumentToLocal,
  getDiskIndexStatusNative,
  getLocalFileSizeNative,
  getWorkspaceDirFingerprint,
  hasBoundBrowserWorkspaceRoot,
  hasBoundLocalTarget,
  hasBrowserDirectoryPicker,
  hasBrowserFsAccess,
  hydrateBrowserDefaultDocDirHandle,
  hydrateBrowserImageDirHandle,
  isTauriNativeClient,
  isVirtualWorkspaceRoot,
  listSiblingImagePathsNative,
  listenTauriEvent,
  matchesHotkeyEvent,
  moveLocalWorkspaceFile,
  openDiskFileByPathNative,
  openExternalUrlNative,
  openLocalMarkdownViaPicker,
  openWorkspaceFileHandle,
  persistImageForDocument,
  pickCustomImageDirectory,
  pickDefaultDocDirectory,
  pickDiskSearchDirectoryNative,
  getClipboardHotkeyConfigNative,
  getQuickLauncherHotkeyConfigNative,
  setClipboardHotkeyNative,
  setCloseToTrayNative,
  setQuickLauncherHotkeyNative,
  pickWorkspaceMarkdownFolder,
  readBrowserWorkspaceRelativeImage,
  readLocalBinaryFile,
  readLocalFileContent,
  readLocalImageForDocument,
  refreshWorkspaceFolder,
  releaseBrowserFileHandle,
  renameLocalMarkdownFile,
  revealLocalFileInFolder,
  saveBinaryDocumentToLocal,
  saveDocxDocumentToLocal,
  saveMarkdownDocumentToLocal,
  startDiskIndexNative,
  subscribeNativeDragDropEvent,
  subscribeOpenFilesEvent,
  subscribeOpenFoldersEvent,
  subscribeOpenSettingsEvent,
  takePendingOpenFiles,
  takePendingOpenFolders,
  takePendingOpenSettingsNative,
  trashLocalWorkspaceFile,
  type OpenedLocalFile,
  type WorkspaceTreeEntry,
} from './utils/localFileBridge';
import {
  computeHotkeyRetryDelayMs,
  normalizeQuickLauncherHotkeyConfig,
  reconcileHotkeySettingsWithNativeConfig,
  shouldRetryHotkeyRegistration,
} from './utils/quickLauncherHotkey';
import {
  recordClipboardImage,
  recordClipboardText,
} from './utils/clipboardHistoryStore';
import { extractTodoImageSources } from './utils/todoCodec';
import { uploadImageToHost } from './utils/imageHost';
import { recordDocumentSnapshot } from './utils/localHistory';
import {
  formatMarkdownDocument,
  isFormattableMarkdownDoc,
} from './utils/markdownFormat';
import {
  formatImageMarkdown,
  type EditorContextMenuImageTarget,
} from './utils/editorContextMenuHelpers';
import { parseCrossFormatWikiLink } from './utils/crossFormatLink';
import { convertClipboardHtmlToMarkdown } from './utils/richPasteToMarkdown';
import { isCurlCommandText, wrapCurlAsMarkdownBlock } from './utils/curlParser';
import {
  createInitialDiaryDocument,
  diaryDocumentToMarkdown,
  extractDiaryImageSources,
  parseDiaryJson,
  serializeDiaryDocument,
} from './utils/diaryCodec';
import {
  createEmptyDailyDocument,
  serializeDailyDocument,
} from './utils/dailyCodec';
import {
  createEmptyLaunchConfig,
  parseLaunchConfig,
  serializeLaunchConfig,
  type LaunchQuickIndexDoc,
} from './utils/launchCodec';
import { buildLaunchPaletteCommands } from './utils/launchPaletteCommands';
import {
  createInitialTodoBoard,
  createTodoOutlineItem,
  isBlankPlaceholderBoard,
  parseTodoJson,
  serializeTodoBoard,
  todoBoardToMarkdown,
} from './utils/todoCodec';
import {
  buildInitialContentForFileType,
  getCreatableFileTypeOption,
  getOptionDefaultStem,
  resolveDefaultCreatableTypeForFolder,
  type CreatableFileTypeId,
} from './utils/newFileTemplates';
import {
  collectSiblingNamesInTree,
  extractSidebarDragPayload,
  findWorkspaceEntryInFolders,
  hasSidebarOpenDrag,
  registerSidebarPointerDropHandlers,
  resolveSmartNewFileTarget,
  resolveViewportDropZone,
  setActiveSidebarDragPayload,
  useSidebarPointerDragState,
  type SidebarDragOpenPayload,
  type ViewportDropZone,
} from './utils/workspaceDragDrop';
import { isWebCompatibilityMode, safeLocalStorage } from './utils/safeStorage';
import { exportWeChatHtml } from './utils/wechatExport';
import { extractPdfContent, setPdfRuntimeRepoHint } from './utils/pdfReader';
import {
  calculateStats,
  exportRichTextHtml,
  exportStandaloneHtml,
  extractHeadings,
  extractImageSources,
  findPreviewBlockMatches,
  findTextMatches,
  insertImageMarkdown,
  replaceAllTextMatches,
  replaceTextMatch,
  resolveRelativeMarkdownPath,
  validateSearchRegex,
  type FindTextOptions,
} from './utils/markdown';
import {
  PROJECT_SETTINGS_STORAGE_KEY,
  filterTreeByProjectAllowedTypes,
  getWorkspaceFolderPersistKey,
  normalizeAllowedFileTypes,
  normalizeDefaultFileType,
  normalizeProjectGitHubSync,
  parseProjectSettingsMap,
  serializeProjectSettingsMap,
  type ProjectDefaultFileTypeId,
  type ProjectFileTypeId,
  type ProjectGitHubSyncConfig,
  type ProjectSettingsEntry,
} from './utils/projectFilter';
import {
  buildVirtualFilesFromGitHubPull,
  createGitHubRepository,
  fetchGitHubRepoFiles,
  isSyncableRepoPath,
  parseGitHubRepoInput,
  pushFilesToGitHubRepo,
  redactSecretFromText,
  type GitHubInitCreateRequest,
  type GitHubProjectSyncRequest,
  type GitHubPullRequest,
  type GitHubSyncActionResult,
  type GitHubUploadFile,
} from './utils/githubSync';
import {
  runWorkspaceGitClone,
  runWorkspaceGitInitAndLink,
  runWorkspaceGitPull,
  runWorkspaceGitQuickSync,
} from './utils/syncBridge';

const STORAGE_KEYS = {
  docs: 'marklite_docs_v2',
  activeDocId: 'marklite_active_doc_v2',
  mode: 'marklite_mode_v2',
  theme: 'marklite_theme_v2',
  settings: 'marklite_settings_v2',
  splitPercent: 'marklite_split_ratio_v1',
  sidebarOpen: 'marklite_sidebar_open_v1',
  sidebarWidth: 'marklite_sidebar_width_v1',
  workspaceFolders: 'marklite_workspace_folders_v1',
  recentFiles: 'marklite_recent_files_v1',
  pinnedFiles: 'marklite_pinned_files_v1',
};

function loadInitialRecentFiles(): RecentFileEntry[] {
  try {
    const raw = safeLocalStorage.getItem(STORAGE_KEYS.recentFiles);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (item): item is RecentFileEntry =>
            item && typeof item.filePath === 'string' && typeof item.title === 'string'
        );
      }
    }
  } catch {
    // Fallback empty
  }
  return [];
}

function resolveSavedProjectSettingsForFolder(
  folder: { id: string; folderName: string; rootPath?: string },
  inline?: {
    allowedFileTypes?: readonly string[] | null;
    defaultFileType?: unknown;
    githubSync?: unknown;
  }
): ProjectSettingsEntry {
  const map = parseProjectSettingsMap(
    safeLocalStorage.getItem(PROJECT_SETTINGS_STORAGE_KEY)
  );
  const key = getWorkspaceFolderPersistKey(folder);
  const saved = map[key];
  const allowedFileTypes =
    saved?.allowedFileTypes ?? normalizeAllowedFileTypes(inline?.allowedFileTypes);
  const defaultFileType =
    saved?.defaultFileType ?? normalizeDefaultFileType(inline?.defaultFileType);
  const githubSync =
    saved?.githubSync ?? normalizeProjectGitHubSync(inline?.githubSync);
  const entry: ProjectSettingsEntry = {};
  if (allowedFileTypes) entry.allowedFileTypes = allowedFileTypes;
  if (defaultFileType) entry.defaultFileType = defaultFileType;
  if (githubSync) entry.githubSync = githubSync;
  return entry;
}

function persistProjectSettingsForFolder(
  folder: { id: string; folderName: string; rootPath?: string },
  patch: {
    allowedFileTypes?: ProjectFileTypeId[] | undefined;
    defaultFileType?: ProjectDefaultFileTypeId | undefined;
    githubSync?: ProjectGitHubSyncConfig | undefined;
  }
): void {
  const map = parseProjectSettingsMap(
    safeLocalStorage.getItem(PROJECT_SETTINGS_STORAGE_KEY)
  );
  const key = getWorkspaceFolderPersistKey(folder);
  const nextEntry: ProjectSettingsEntry = {};
  const allowed = normalizeAllowedFileTypes(patch.allowedFileTypes);
  const defaultType = normalizeDefaultFileType(patch.defaultFileType);
  const syncCfg = normalizeProjectGitHubSync(patch.githubSync);
  if (allowed) nextEntry.allowedFileTypes = allowed;
  if (defaultType) nextEntry.defaultFileType = defaultType;
  if (syncCfg) nextEntry.githubSync = syncCfg;
  if (Object.keys(nextEntry).length > 0) {
    map[key] = nextEntry;
  } else {
    delete map[key];
  }
  safeLocalStorage.setItem(
    PROJECT_SETTINGS_STORAGE_KEY,
    serializeProjectSettingsMap(map)
  );
}

async function collectUploadFilesFromWorkspaceFolder(
  folder: WorkspaceFolderState | null,
  openDocuments: readonly MarkdownDocument[]
): Promise<GitHubUploadFile[]> {
  const byPath = new Map<string, Uint8Array>();
  const encoder = new TextEncoder();

  if (folder) {
    if (isVirtualWorkspaceRoot(folder.rootDirHandle)) {
      for (const [relPath, file] of folder.rootDirHandle.filesMap.entries()) {
        const cleanRel = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
        if (!isSyncableRepoPath(cleanRel).allowed) continue;
        try {
          const buf = await file.arrayBuffer();
          byPath.set(cleanRel, new Uint8Array(buf));
        } catch {
          // Skip unreadable virtual entry
        }
      }
      // Prefer fresher in-memory edits from open documents belonging to this virtual folder
      const prefix = `${folder.folderName}/`;
      for (const doc of openDocuments) {
        if (!doc.filePath) continue;
        const norm = doc.filePath.replace(/\\/g, '/');
        let rel = '';
        if (norm.startsWith(prefix)) {
          rel = norm.slice(prefix.length);
        } else if (byPath.has(norm)) {
          rel = norm;
        }
        if (rel && isSyncableRepoPath(rel).allowed) {
          const kind = getDocumentKind(doc);
          if (kind === 'markdown' || kind === 'todo' || kind === 'diary' || kind === 'daily' || kind === 'launch') {
            byPath.set(rel, encoder.encode(doc.content));
          }
        }
      }
    } else if (
      folder.rootDirHandle &&
      typeof (folder.rootDirHandle as { values?: unknown }).values === 'function'
    ) {
      const walkDir = async (dirHandle: unknown, prefixPath: string) => {
        const iterable = dirHandle as {
          values: () => AsyncIterable<{
            kind: 'file' | 'directory';
            name: string;
            getFile?: () => Promise<File>;
          }>;
        };
        for await (const entry of iterable.values()) {
          if (entry.name.startsWith('.') && entry.name !== '.gitignore') continue;
          const rel = prefixPath ? `${prefixPath}/${entry.name}` : entry.name;
          if (entry.kind === 'directory') {
            if (entry.name === 'node_modules' || entry.name === '.git') continue;
            await walkDir(entry, rel);
          } else if (entry.kind === 'file' && entry.getFile && isSyncableRepoPath(rel).allowed) {
            try {
              const f = await entry.getFile();
              byPath.set(rel, new Uint8Array(await f.arrayBuffer()));
            } catch {
              // Skip unreadable file
            }
          }
        }
      };
      await walkDir(folder.rootDirHandle, '');
    } else if (folder.rootPath && isTauriNativeClient()) {
      const walkEntries = async (entries: readonly WorkspaceTreeEntry[]) => {
        for (const entry of entries) {
          if (entry.isDir && entry.children) {
            await walkEntries(entry.children);
          } else if (!entry.isDir && entry.fullPath) {
            const rel = (entry.relativePath || entry.name)
              .replace(/\\/g, '/')
              .replace(/^\/+/, '');
            if (!isSyncableRepoPath(rel).allowed) continue;
            try {
              const bin = await readLocalBinaryFile(entry.fullPath);
              if (bin) {
                byPath.set(rel, bin);
              } else {
                const txt = await readLocalFileContent(entry.fullPath);
                if (txt !== null) {
                  byPath.set(rel, encoder.encode(txt));
                }
              }
            } catch {
              // Skip unreadable disk file
            }
          }
        }
      };
      await walkEntries(folder.entries);
    }
  } else {
    // Initialize from currently open text/markdown/todo/diary documents
    const usedNames = new Set<string>();
    for (const doc of openDocuments) {
      const kind = getDocumentKind(doc);
      if (kind !== 'markdown' && kind !== 'todo' && kind !== 'diary' && kind !== 'daily' && kind !== 'launch') {
        continue;
      }
      const ext =
        kind === 'todo'
          ? '.todo'
          : kind === 'diary'
            ? '.diary'
            : kind === 'daily'
              ? '.daily'
              : kind === 'launch'
                ? '.launch'
                : doc.filePath && /\.[a-z0-9]+$/i.test(doc.filePath)
                  ? doc.filePath.slice(doc.filePath.lastIndexOf('.'))
                  : '.md';
      const rawStem = (doc.title || 'untitled')
        .replace(/[\\/:*?"<>|]+/g, '-')
        .trim() || 'untitled';
      const baseName = rawStem.endsWith(ext) ? rawStem : `${rawStem}${ext}`;
      let finalName = baseName;
      let idx = 2;
      while (usedNames.has(finalName.toLowerCase())) {
        const dotIdx = baseName.lastIndexOf('.');
        finalName = `${baseName.slice(0, dotIdx)}-${idx}${baseName.slice(dotIdx)}`;
        idx += 1;
      }
      usedNames.add(finalName.toLowerCase());
      byPath.set(finalName, encoder.encode(doc.content));
    }
  }

  if (byPath.size === 0) {
    const title = folder?.folderName || 'MarkLite Notes';
    byPath.set(
      'README.md',
      encoder.encode(`# ${title}\n\nInitialized and synced with MarkLite.\n`)
    );
  }

  return Array.from(byPath.entries()).map(([relativePath, bytes]) => ({
    relativePath,
    bytes,
  }));
}

function canPersistVirtualRootToIndexedDb(handle: unknown): boolean {
  if (!isVirtualWorkspaceRoot(handle)) return true;
  let totalBytes = 0;
  for (const file of handle.filesMap.values()) {
    totalBytes += file.size || 0;
    if (totalBytes > 25 * 1024 * 1024) {
      return false;
    }
  }
  return true;
}

function loadInitialWorkspaceFolders(): WorkspaceFolderState[] {
  try {
    const raw = safeLocalStorage.getItem(STORAGE_KEYS.workspaceFolders);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed
          .filter(
            (
              item
            ): item is {
              id: string;
              folderName: string;
              rootPath?: string;
              allowedFileTypes?: string[];
              defaultFileType?: string;
              githubSync?: ProjectGitHubSyncConfig;
            } => item && typeof item.id === 'string' && typeof item.folderName === 'string'
          )
          .map((item) => {
            const saved = resolveSavedProjectSettingsForFolder(item, item);
            return {
              id: item.id,
              folderName: item.folderName,
              rootPath: item.rootPath,
              entries: [],
              allowedFileTypes: saved.allowedFileTypes,
              defaultFileType: saved.defaultFileType,
              githubSync: saved.githubSync,
            };
          });
      }
    }
  } catch {
    // Fallback empty
  }
  return [];
}

function getDefaultSettings(): EditorSettings {
  const carrier = detectRuntimeCarrier();
  return {
    language: 'zh-CN',
    proseFont: 'auto',
    canvasWidth: 'standard',
    showWordCount: true,
    typewriterScroll: false,
    showLineNumbers: false,
    enableRichDiagrams: true,
    focusMode: false,
    outlineOpen: false,
    formatAlignTables: true,
    formatPanguSpacing: true,
    saveMode: 'blur',
    defaultDocDir: '',
    preferredEngine: carrier === 'compat-electron' ? 'compat' : 'lite',
    githubRepo: DEFAULT_GITHUB_REPO,
    autoCheckUpdates: false,
    closeToTray: true,
    quickLauncherHotkey: DEFAULT_QUICK_LAUNCHER_HOTKEY,
    quickLauncherHotkeyEnabled: true,
    clipboardHotkey: DEFAULT_CLIPBOARD_HOTKEY,
    clipboardHotkeyEnabled: true,
    clipboardAutoPaste: true,
    customImageDir: '',
    imagePathStyle: 'absolute',
    imageHostEnabled: false,
    imageHostMode: 'picgo',
    imageHostEndpoint: 'http://127.0.0.1:36677/upload',
    imageHostToken: '',
    imageHostFieldName: 'file',
    imageHostResponsePath: '',
    webdavEndpoint: '',
    webdavUsername: '',
    webdavPassword: '',
    webdavRemoteDir: 'MarkLite',
    diskSearchEnabled: true,
    diskSearchScope: 'all-drives',
    diskSearchCustomDirs: [],
    diskSearchIncludeAllFiles: false,
  };
}

function loadInitialSettings(): EditorSettings {
  const defaults = getDefaultSettings();
  try {
    const raw = safeLocalStorage.getItem(STORAGE_KEYS.settings);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<EditorSettings>;
      return {
        language: normalizeAppLanguage(parsed.language),
        proseFont:
          typeof parsed.proseFont === 'string' &&
          VALID_PROSE_FONT_MODES.has(parsed.proseFont)
            ? (parsed.proseFont as EditorSettings['proseFont'])
            : defaults.proseFont,
        canvasWidth:
          parsed.canvasWidth === 'narrow' ||
          parsed.canvasWidth === 'standard' ||
          parsed.canvasWidth === 'wide'
            ? parsed.canvasWidth
            : defaults.canvasWidth,
        showWordCount:
          typeof parsed.showWordCount === 'boolean'
            ? parsed.showWordCount
            : defaults.showWordCount,
        typewriterScroll:
          typeof parsed.typewriterScroll === 'boolean'
            ? parsed.typewriterScroll
            : defaults.typewriterScroll,
        showLineNumbers:
          typeof parsed.showLineNumbers === 'boolean'
            ? parsed.showLineNumbers
            : defaults.showLineNumbers,
        enableRichDiagrams:
          typeof parsed.enableRichDiagrams === 'boolean'
            ? parsed.enableRichDiagrams
            : defaults.enableRichDiagrams,
        focusMode:
          typeof parsed.focusMode === 'boolean'
            ? parsed.focusMode
            : defaults.focusMode,
        outlineOpen:
          typeof parsed.outlineOpen === 'boolean'
            ? parsed.outlineOpen
            : defaults.outlineOpen,
        formatAlignTables:
          typeof parsed.formatAlignTables === 'boolean'
            ? parsed.formatAlignTables
            : defaults.formatAlignTables,
        formatPanguSpacing:
          typeof parsed.formatPanguSpacing === 'boolean'
            ? parsed.formatPanguSpacing
            : defaults.formatPanguSpacing,
        saveMode:
          parsed.saveMode === 'auto' ||
          parsed.saveMode === 'blur' ||
          parsed.saveMode === 'manual'
            ? parsed.saveMode
            : defaults.saveMode,
        defaultDocDir:
          typeof parsed.defaultDocDir === 'string'
            ? parsed.defaultDocDir
            : defaults.defaultDocDir,
        preferredEngine:
          parsed.preferredEngine === 'compat' ||
          parsed.preferredEngine === 'lite'
            ? parsed.preferredEngine
            : defaults.preferredEngine,
        githubRepo:
          typeof parsed.githubRepo === 'string' && parsed.githubRepo.trim()
            ? parsed.githubRepo
            : defaults.githubRepo,
        autoCheckUpdates:
          typeof parsed.autoCheckUpdates === 'boolean'
            ? parsed.autoCheckUpdates
            : defaults.autoCheckUpdates,
        closeToTray:
          typeof parsed.closeToTray === 'boolean'
            ? parsed.closeToTray
            : defaults.closeToTray,
        quickLauncherHotkey:
          typeof parsed.quickLauncherHotkey === 'string' &&
          parsed.quickLauncherHotkey.trim()
            ? parsed.quickLauncherHotkey.trim()
            : defaults.quickLauncherHotkey,
        quickLauncherHotkeyEnabled:
          typeof parsed.quickLauncherHotkeyEnabled === 'boolean'
            ? parsed.quickLauncherHotkeyEnabled
            : defaults.quickLauncherHotkeyEnabled,
        clipboardHotkey:
          typeof parsed.clipboardHotkey === 'string' &&
          parsed.clipboardHotkey.trim()
            ? parsed.clipboardHotkey.trim()
            : defaults.clipboardHotkey,
        clipboardHotkeyEnabled:
          typeof parsed.clipboardHotkeyEnabled === 'boolean'
            ? parsed.clipboardHotkeyEnabled
            : defaults.clipboardHotkeyEnabled,
        clipboardAutoPaste:
          typeof parsed.clipboardAutoPaste === 'boolean'
            ? parsed.clipboardAutoPaste
            : defaults.clipboardAutoPaste,
        customImageDir:
          typeof parsed.customImageDir === 'string'
            ? parsed.customImageDir
            : defaults.customImageDir,
        imagePathStyle:
          parsed.imagePathStyle === 'relative' ||
          parsed.imagePathStyle === 'absolute'
            ? parsed.imagePathStyle
            : defaults.imagePathStyle,
        imageHostEnabled:
          typeof parsed.imageHostEnabled === 'boolean'
            ? parsed.imageHostEnabled
            : defaults.imageHostEnabled,
        imageHostMode:
          parsed.imageHostMode === 'custom' || parsed.imageHostMode === 'picgo'
            ? parsed.imageHostMode
            : defaults.imageHostMode,
        imageHostEndpoint:
          typeof parsed.imageHostEndpoint === 'string'
            ? parsed.imageHostEndpoint
            : defaults.imageHostEndpoint,
        imageHostToken:
          typeof parsed.imageHostToken === 'string'
            ? parsed.imageHostToken
            : defaults.imageHostToken,
        imageHostFieldName:
          typeof parsed.imageHostFieldName === 'string'
            ? parsed.imageHostFieldName
            : defaults.imageHostFieldName,
        imageHostResponsePath:
          typeof parsed.imageHostResponsePath === 'string'
            ? parsed.imageHostResponsePath
            : defaults.imageHostResponsePath,
        webdavEndpoint:
          typeof parsed.webdavEndpoint === 'string'
            ? parsed.webdavEndpoint
            : defaults.webdavEndpoint,
        webdavUsername:
          typeof parsed.webdavUsername === 'string'
            ? parsed.webdavUsername
            : defaults.webdavUsername,
        webdavPassword:
          typeof parsed.webdavPassword === 'string'
            ? parsed.webdavPassword
            : defaults.webdavPassword,
        webdavRemoteDir:
          typeof parsed.webdavRemoteDir === 'string'
            ? parsed.webdavRemoteDir
            : defaults.webdavRemoteDir,
        ...(() => {
          const normalized = normalizeDiskSearchConfig(parsed);
          return {
            diskSearchEnabled: normalized.enabled,
            diskSearchScope: normalized.scope,
            diskSearchCustomDirs: normalized.customDirs,
            diskSearchIncludeAllFiles: normalized.includeAllFiles,
          };
        })(),
      };
    }
  } catch {
    // Fallback to defaults
  }
  return defaults;
}

function loadInitialDocuments(): MarkdownDocument[] {
  try {
    const raw = safeLocalStorage.getItem(STORAGE_KEYS.docs);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch {
    // Fallback to initial documents
  }
  return INITIAL_DOCUMENTS;
}

function createBlankDocument(
  existingDocs: MarkdownDocument[],
  isEn = false
): MarkdownDocument {
  const baseStem = isEn ? 'New Note' : '新文稿';
  const untitledCount = existingDocs.filter(
    (d) => d.title.startsWith('新文稿') || d.title.startsWith('New Note')
  ).length;
  const title = untitledCount === 0 ? baseStem : `${baseStem} ${untitledCount + 1}`;
  return {
    id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title,
    content: `# ${title}\n\n`,
    updatedAt: Date.now(),
    isDirty: false,
  };
}

export default function App() {
  const [documents, setDocuments] = useState<MarkdownDocument[]>(loadInitialDocuments);
  const [activeDocId, setActiveDocId] = useState<string>(() => {
    const saved = safeLocalStorage.getItem(STORAGE_KEYS.activeDocId);
    return saved || INITIAL_DOCUMENTS[0].id;
  });

  const [mode, setMode] = useState<EditorMode>(() => {
    const saved = safeLocalStorage.getItem(STORAGE_KEYS.mode);
    if (saved === 'preview' || saved === 'source' || saved === 'split') {
      return saved;
    }
    return 'split';
  });

  const [todoViewMode, setTodoViewMode] = useState<'outline' | 'board'>(() => {
    const saved = safeLocalStorage.getItem('marklite:todo-view-mode');
    return saved === 'board' ? 'board' : 'outline';
  });

  const handleTodoViewModeChange = useCallback((nextTodoMode: 'outline' | 'board') => {
    setTodoViewMode(nextTodoMode);
    safeLocalStorage.setItem('marklite:todo-view-mode', nextTodoMode);
  }, []);

  const [theme, setTheme] = useState<ThemeId>(() => {
    ensureThemeStylesheet();
    const saved = safeLocalStorage.getItem(STORAGE_KEYS.theme);
    if (MINIMALIST_THEMES.some((t) => t.id === saved)) {
      return saved as ThemeId;
    }
    return 'pure';
  });

  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => {
    try {
      return safeLocalStorage.getItem(STORAGE_KEYS.sidebarOpen) === 'true';
    } catch {
      return false;
    }
  });
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    try {
      const saved = Number(safeLocalStorage.getItem(STORAGE_KEYS.sidebarWidth));
      if (Number.isFinite(saved) && saved >= 160 && saved <= 460) {
        return saved;
      }
    } catch {
      // Fallback 240
    }
    return 240;
  });
  const [isResizingSidebar, setIsResizingSidebar] = useState<boolean>(false);
  const [pendingRemoveFolderId, setPendingRemoveFolderId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [settingsInitialCategory, setSettingsInitialCategory] =
    useState<SettingsCategoryId>('appearance');
  const [editorContextMenu, setEditorContextMenu] = useState<{
    x: number;
    y: number;
    pane: 'source' | 'preview';
    editable: boolean;
    hasSelection: boolean;
    targetTextarea: HTMLTextAreaElement | null;
    imageTarget?: EditorContextMenuImageTarget | null;
  } | null>(null);
  const lastFormatUndoRef = useRef<{
    docId: string;
    before: string;
    after: string;
  } | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState<boolean>(false);
  const [settings, setSettings] = useState<EditorSettings>(loadInitialSettings);
  const appLang = normalizeAppLanguage(settings.language);
  const isEn = appLang === 'en-US';
  setCurrentLanguage(appLang);
  const tr = useCallback((zh: string, en: string) => (isEn ? en : zh), [isEn]);
  const [recentFiles, setRecentFiles] = useState<RecentFileEntry[]>(loadInitialRecentFiles);
  const [pinnedFiles, setPinnedFiles] = useState<PinnedFileEntry[]>(() =>
    mergeInitialPinnedFiles(
      parsePinnedFiles(safeLocalStorage.getItem(STORAGE_KEYS.pinnedFiles)),
      documents
    )
  );
  const pinnedFilesRef = useRef<PinnedFileEntry[]>(pinnedFiles);
  pinnedFilesRef.current = pinnedFiles;
  const [workspaceFolders, setWorkspaceFolders] = useState<WorkspaceFolderState[]>(
    () => (isTauriNativeClient() ? loadInitialWorkspaceFolders() : [])
  );
  const [pendingWindowClose, setPendingWindowClose] = useState<boolean>(false);
  const [externalChangePrompt, setExternalChangePrompt] = useState<{
    docId: string;
    title: string;
    diskContent: string;
  } | null>(null);
  const [splitPercent, setSplitPercent] = useState<number>(() => {
    try {
      const saved = Number(safeLocalStorage.getItem(STORAGE_KEYS.splitPercent));
      if (Number.isFinite(saved) && saved >= 20 && saved <= 80) {
        return saved;
      }
    } catch {
      // Fallback to 50%
    }
    return 50;
  });
  const [isDraggingSplit, setIsDraggingSplit] = useState<boolean>(false);
  const [imageAssets, setImageAssets] = useState<Record<string, string>>({});
  const [isDraggingOver, setIsDraggingOver] = useState<boolean>(false);
  const [viewportDropZone, setViewportDropZone] = useState<ViewportDropZone | null>(
    null
  );
  const sidebarPointerDragState = useSidebarPointerDragState();
  const effectiveViewportDropZone: ViewportDropZone | null =
    sidebarPointerDragState?.hitTarget?.kind === 'main-viewport'
      ? sidebarPointerDragState.hitTarget.zone
      : viewportDropZone;
  const [revealFolderTarget, setRevealFolderTarget] = useState<{
    nonce: number;
    folderId: string;
    relativeSubDir?: string;
  } | null>(null);
  const isInternalDragRef = useRef<boolean>(false);
  const externalDragDepthRef = useRef<number>(0);
  const [pendingCloseDocId, setPendingCloseDocId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [findOpen, setFindOpen] = useState<boolean>(false);
  const [findFocusTarget, setFindFocusTarget] = useState<'find' | 'replace'>('find');
  const [findQuery, setFindQuery] = useState<string>('');
  const [findReplacement, setFindReplacement] = useState<string>('');
  const [findCaseSensitive, setFindCaseSensitive] = useState<boolean>(false);
  const [findWholeWord, setFindWholeWord] = useState<boolean>(false);
  const [findUseRegex, setFindUseRegex] = useState<boolean>(false);
  const [findMatchIndex, setFindMatchIndex] = useState<number>(0);
  const [findFocusTrigger, setFindFocusTrigger] = useState<number>(0);
  const [globalSearchOpen, setGlobalSearchOpen] = useState<boolean>(false);
  const [globalSearchSeedQuery, setGlobalSearchSeedQuery] = useState<string | undefined>(
    undefined
  );
  const [paletteState, setPaletteState] = useState<{
    open: boolean;
    mode: 'apps' | 'files' | 'commands' | 'toolkit' | 'clipboard';
  }>({ open: false, mode: 'apps' });
  const [diskIndexStatus, setDiskIndexStatus] = useState<DiskIndexStatus>(
    DEFAULT_DISK_INDEX_STATUS
  );
  const [diskIndexRebuildSeq, setDiskIndexRebuildSeq] = useState<number>(0);
  const [historyDocId, setHistoryDocId] = useState<string | null>(null);
  const [zenMode, setZenMode] = useState<boolean>(false);
  const [activeOutlineLine, setActiveOutlineLine] = useState<number>(1);
  const [pdfOutlineItems, setPdfOutlineItems] = useState<OutlineNodeItem[]>([]);
  const [epubOutlineItems, setEpubOutlineItems] = useState<OutlineNodeItem[]>([]);
  const [activeEpubOutlineId, setActiveEpubOutlineId] = useState<string | null>(null);
  const [virtualNotesCache, setVirtualNotesCache] = useState<ScannableNoteSource[]>([]);
  const [statsPopoverOpen, setStatsPopoverOpen] = useState<boolean>(false);
  const [secondaryDocId, setSecondaryDocId] = useState<string | null>(() => {
    try {
      return safeLocalStorage.getItem('marklite:secondaryDocId') || null;
    } catch {
      return null;
    }
  });
  const [secondarySplitWidth, setSecondarySplitWidth] = useState<number>(() => {
    try {
      const n = Number(safeLocalStorage.getItem('marklite:secondarySplitWidth'));
      return Number.isFinite(n) && n >= 25 && n <= 72 ? n : 46;
    } catch {
      return 46;
    }
  });
  const [isResizingSecondary, setIsResizingSecondary] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null);

  useEffect(() => {
    setPdfRuntimeRepoHint(settings.githubRepo);
  }, [settings.githubRepo]);

  const sourceEditorRef = useRef<SourceEditorHandle>(null);
  const directPreviewRef = useRef<DirectPreviewHandle>(null);
  const wordEditorRef = useRef<WordEditorHandle>(null);
  const pdfViewerRef = useRef<PdfViewerHandle>(null);
  const epubViewerRef = useRef<EpubViewerHandle>(null);
  const spreadsheetViewerRef = useRef<SpreadsheetViewerHandle>(null);
  const dirFingerprintRef = useRef<Map<string, string>>(new Map());
  const browserFileInputRef = useRef<HTMLInputElement>(null);
  const browserDirInputRef = useRef<HTMLInputElement | null>(null);
  const splitContainerRef = useRef<HTMLDivElement>(null);
  const mainViewportRef = useRef<HTMLElement>(null);
  const tabScrollMemoryRef = useRef<TabScrollMemoryStore>(new TabScrollMemoryStore());
  const scrollRestoringUntilRef = useRef<number>(0);
  const lastScrollDocIdRef = useRef<string>(activeDocId);
  const statsPopoverRef = useRef<HTMLDivElement>(null);
  const closedDocsRef = useRef<MarkdownDocument[]>([]);
  const attemptedLocalImagesRef = useRef<Set<string>>(new Set());
  const inFlightLocalImagesRef = useRef<Set<string>>(new Set());
  const imageAssetsRef = useRef<Record<string, string>>(imageAssets);
  imageAssetsRef.current = imageAssets;
  const documentsRef = useRef<MarkdownDocument[]>(documents);
  documentsRef.current = documents;
  const activeDocIdRef = useRef<string>(activeDocId);
  activeDocIdRef.current = activeDocId;
  const settingsRef = useRef<EditorSettings>(settings);
  settingsRef.current = settings;
  const statusTimerRef = useRef<number | null>(null);
  const autoSavingIdsRef = useRef<Set<string>>(new Set());
  const lastAutoSavedSigRef = useRef<Map<string, string>>(new Map());
  const diskBaselineRef = useRef<Map<string, string>>(new Map());
  const browserFoldersHydratedRef = useRef<boolean>(isTauriNativeClient());
  const scrollSyncLockRef = useRef<'source' | 'preview' | null>(null);
  const scrollSyncTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setStatusMessage(msg);
    if (statusTimerRef.current !== null) {
      window.clearTimeout(statusTimerRef.current);
    }
    statusTimerRef.current = window.setTimeout(() => {
      setStatusMessage(null);
      statusTimerRef.current = null;
    }, 2600);
  }, []);

  // Hydrate persisted local images from IndexedDB & browser dir handle on boot
  useEffect(() => {
    loadAllImageAssetsFromDb()
      .then((stored) => {
        if (Object.keys(stored).length > 0) {
          setImageAssets((prev) => ({ ...stored, ...prev }));
        }
      })
      .catch(() => {});

    if (!isTauriNativeClient()) {
      hydrateBrowserImageDirHandle()
        .then((dirName) => {
          if (dirName) {
            setSettings((prev) =>
              prev.customImageDir ? prev : { ...prev, customImageDir: dirName }
            );
          }
        })
        .catch(() => {});
      hydrateBrowserDefaultDocDirHandle()
        .then((dirName) => {
          if (dirName) {
            setSettings((prev) =>
              prev.defaultDocDir ? prev : { ...prev, defaultDocDir: dirName }
            );
          }
        })
        .catch(() => {});
      loadBrowserWorkspaceFolders()
        .then(async (records) => {
          if (records.length === 0) return;
          const hydrated: WorkspaceFolderState[] = [];
          for (const rec of records) {
            const refreshed = await refreshWorkspaceFolder({
              rootDirHandle: rec.handle,
            });
            if (refreshed) {
              const folderName = refreshed.folderName || rec.folderName;
              const saved = resolveSavedProjectSettingsForFolder(
                { id: rec.id, folderName },
                rec
              );
              hydrated.push({
                id: rec.id,
                folderName,
                rootDirHandle: rec.handle,
                entries: refreshed.entries,
                allowedFileTypes: saved.allowedFileTypes,
                defaultFileType: saved.defaultFileType,
                githubSync: saved.githubSync,
              });
            }
          }
          if (hydrated.length > 0) {
            setWorkspaceFolders((prev) => (prev.length > 0 ? prev : hydrated));
          }
        })
        .catch(() => {})
        .finally(() => {
          browserFoldersHydratedRef.current = true;
        });
    } else {
      // Refresh persisted workspace project trees on native desktop startup
      const savedFolders = loadInitialWorkspaceFolders();
      if (savedFolders.length > 0) {
        Promise.all(
          savedFolders.map(async (folder) => {
            if (!folder.rootPath) return folder;
            const refreshed = await refreshWorkspaceFolder({ rootPath: folder.rootPath });
            if (!refreshed) return null;
            return {
              ...folder,
              folderName: refreshed.folderName || folder.folderName,
              entries: refreshed.entries,
            };
          })
        ).then((resolved) => {
          const valid = resolved.filter((f): f is WorkspaceFolderState => f !== null);
          setWorkspaceFolders(valid);
        });
      }

      // Refresh disk-backed clean Markdown documents on native desktop startup
      documents.forEach((doc) => {
        if (getDocumentKind(doc) !== 'markdown') return;
        if (doc.filePath) {
          diskBaselineRef.current.set(doc.id, doc.content);
        }
        if (doc.filePath && !doc.isDirty) {
          readLocalFileContent(doc.filePath).then((diskContent) => {
            if (diskContent !== null) {
              diskBaselineRef.current.set(doc.id, diskContent);
            }
            if (diskContent !== null && diskContent !== doc.content) {
              setDocuments((prev) =>
                prev.map((d) =>
                  d.id === doc.id && !d.isDirty
                    ? { ...d, content: diskContent }
                    : d
                )
              );
            }
          });
        }
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const themeMeta =
      MINIMALIST_THEMES.find((t) => t.id === theme) || MINIMALIST_THEMES[0];
    applyThemeToDocument(themeMeta);
    setActiveThemeId(themeMeta.id);
    syncThemeFavicon(themeMeta.id);
    safeLocalStorage.setItem(STORAGE_KEYS.theme, themeMeta.id);
  }, [theme]);

  // Hydrate richer/larger document snapshots from IndexedDB on initial mount
  useEffect(() => {
    let cancelled = false;
    void loadDocumentsSnapshotFromIdb().then((idbDocs) => {
      if (cancelled || !idbDocs || idbDocs.length === 0) return;
      setDocuments((current) => {
        const currentLatest = Math.max(...current.map((d) => d.updatedAt || 0), 0);
        const idbLatest = Math.max(...idbDocs.map((d) => d.updatedAt || 0), 0);
        const hasTruncatedLocal = current.some(
          (d) => (d.content?.length || 0) === 0 && idbDocs.some((x) => x.id === d.id && x.content.length > 0)
        );
        if (idbLatest > currentLatest || hasTruncatedLocal) {
          return idbDocs;
        }
        return current;
      });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const persistCompactDocs = (docsSnapshot: MarkdownDocument[]) => {
      void saveDocumentsSnapshotToIdb(docsSnapshot);
      try {
        const compactDocs = docsSnapshot.map((d) => {
          const kind = getDocumentKind(d);
          if (kind === 'pdf' && d.content.length > 24000) {
            return { ...d, content: d.content.slice(0, 24000) };
          }
          // Keep localStorage under 5MB quota; full content is persisted safely in IndexedDB
          if (
            (kind === 'sheet' || kind === 'docx' || kind === 'todo' || kind === 'diary' || kind === 'daily' || kind === 'launch') &&
            d.content.length > 220000
          ) {
            return { ...d, content: '' };
          }
          return d;
        });
        safeLocalStorage.setItem(STORAGE_KEYS.docs, JSON.stringify(compactDocs));
      } catch {
        // IndexedDB holds the complete snapshot even if localStorage quota is full
      }
    };

    const persistTimer = window.setTimeout(() => {
      persistCompactDocs(documents);
    }, 450);

    return () => window.clearTimeout(persistTimer);
  }, [documents]);

  useEffect(() => {
    const flushDocsOnUnload = () => {
      const latestDocs = documentsRef.current;
      void saveDocumentsSnapshotToIdb(latestDocs);
      try {
        const compactDocs = latestDocs.map((d) => {
          const kind = getDocumentKind(d);
          if (kind === 'pdf' && d.content.length > 24000) {
            return { ...d, content: d.content.slice(0, 24000) };
          }
          if (
            (kind === 'sheet' || kind === 'docx' || kind === 'todo' || kind === 'diary' || kind === 'daily' || kind === 'launch') &&
            d.content.length > 220000
          ) {
            return { ...d, content: '' };
          }
          return d;
        });
        safeLocalStorage.setItem(STORAGE_KEYS.docs, JSON.stringify(compactDocs));
      } catch {
        // Best-effort flush on tab close
      }
    };
    window.addEventListener('pagehide', flushDocsOnUnload);
    window.addEventListener('beforeunload', flushDocsOnUnload);
    return () => {
      window.removeEventListener('pagehide', flushDocsOnUnload);
      window.removeEventListener('beforeunload', flushDocsOnUnload);
    };
  }, []);

  useEffect(() => {
    safeLocalStorage.setItem(STORAGE_KEYS.activeDocId, activeDocId);
  }, [activeDocId]);

  useEffect(() => {
    safeLocalStorage.setItem(STORAGE_KEYS.mode, mode);
  }, [mode]);

  useEffect(() => {
    safeLocalStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(settings));
  }, [settings]);

  useEffect(() => {
    safeLocalStorage.setItem(STORAGE_KEYS.splitPercent, String(splitPercent));
  }, [splitPercent]);

  useEffect(() => {
    const clearExternalDragState = () => {
      isInternalDragRef.current = false;
      externalDragDepthRef.current = 0;
      setIsDraggingOver(false);
    };
    const onWindowDragStart = () => {
      isInternalDragRef.current = true;
      externalDragDepthRef.current = 0;
      setIsDraggingOver(false);
    };
    const onWindowKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        clearExternalDragState();
      }
    };
    window.addEventListener('dragstart', onWindowDragStart, true);
    window.addEventListener('dragend', clearExternalDragState, true);
    window.addEventListener('drop', clearExternalDragState);
    window.addEventListener('blur', clearExternalDragState);
    window.addEventListener('keydown', onWindowKeyDown);
    return () => {
      window.removeEventListener('dragstart', onWindowDragStart, true);
      window.removeEventListener('dragend', clearExternalDragState, true);
      window.removeEventListener('drop', clearExternalDragState);
      window.removeEventListener('blur', clearExternalDragState);
      window.removeEventListener('keydown', onWindowKeyDown);
    };
  }, []);

  useEffect(() => {
    if (!isDraggingSplit) return;
    const onMouseMove = (e: MouseEvent) => {
      const container = splitContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      const rawPct = ((e.clientX - rect.left) / rect.width) * 100;
      const clamped = Math.min(80, Math.max(20, Math.round(rawPct * 10) / 10));
      setSplitPercent(clamped);
    };
    const onMouseUp = () => {
      setIsDraggingSplit(false);
    };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [isDraggingSplit]);

  useEffect(() => {
    try {
      safeLocalStorage.setItem(STORAGE_KEYS.sidebarOpen, String(sidebarOpen));
    } catch {
      // Ignore storage quota errors
    }
  }, [sidebarOpen]);

  useEffect(() => {
    try {
      safeLocalStorage.setItem(STORAGE_KEYS.recentFiles, JSON.stringify(recentFiles));
    } catch {
      // Ignore storage quota errors
    }
  }, [recentFiles]);

  useEffect(() => {
    try {
      safeLocalStorage.setItem(STORAGE_KEYS.pinnedFiles, JSON.stringify(pinnedFiles));
    } catch {
      // Ignore storage quota errors
    }
  }, [pinnedFiles]);

  useEffect(() => {
    if (!isTauriNativeClient() && !browserFoldersHydratedRef.current && workspaceFolders.length === 0) {
      return;
    }
    try {
      const meta = workspaceFolders.map((f) => ({
        id: f.id,
        folderName: f.folderName,
        rootPath: f.rootPath,
        allowedFileTypes: f.allowedFileTypes,
        defaultFileType: f.defaultFileType,
        githubSync: f.githubSync,
      }));
      safeLocalStorage.setItem(STORAGE_KEYS.workspaceFolders, JSON.stringify(meta));
    } catch {
      // Ignore storage quota errors
    }
    if (!isTauriNativeClient()) {
      void saveBrowserWorkspaceFolders(
        workspaceFolders
          .filter(
            (f) =>
              Boolean(f.rootDirHandle) &&
              canPersistVirtualRootToIndexedDb(f.rootDirHandle)
          )
          .map((f) => ({
            id: f.id,
            folderName: f.folderName,
            handle: f.rootDirHandle,
            allowedFileTypes: f.allowedFileTypes,
            defaultFileType: f.defaultFileType,
            githubSync: f.githubSync,
          }))
      );
    }
  }, [workspaceFolders]);

  const recordRecentFile = useCallback((title: string, filePath?: string) => {
    if (!filePath) return;
    setRecentFiles((prev) => {
      const normNew = filePath.replace(/\\/g, '/').toLowerCase();
      const filtered = prev.filter(
        (item) => item.filePath.replace(/\\/g, '/').toLowerCase() !== normNew
      );
      return [{ title: title || '无标题', filePath, openedAt: Date.now() }, ...filtered].slice(
        0,
        15
      );
    });
  }, []);

  useEffect(() => {
    try {
      safeLocalStorage.setItem(STORAGE_KEYS.sidebarWidth, String(sidebarWidth));
    } catch {
      // Ignore storage quota errors
    }
  }, [sidebarWidth]);

  useEffect(() => {
    if (!isResizingSidebar) return;
    document.body.style.cursor = 'col-resize';
    const onMouseMove = (e: MouseEvent) => {
      const clamped = Math.min(460, Math.max(160, Math.round(e.clientX)));
      setSidebarWidth(clamped);
    };
    const onMouseUp = () => {
      setIsResizingSidebar(false);
    };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      document.body.style.cursor = '';
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [isResizingSidebar]);

  const handleUpdateSettings = useCallback((patch: Partial<EditorSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handlePickCustomImageDir = useCallback(async () => {
    try {
      const selected = await pickCustomImageDirectory(settings.customImageDir);
      if (selected) {
        setSettings((prev) => ({ ...prev, customImageDir: selected }));
        showToast(`图片保存目录已设为：${selected}`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '选择图片目录失败');
    }
  }, [settings.customImageDir, showToast]);

  const handleResetCustomImageDir = useCallback(async () => {
    await clearCustomImageDirectory();
    setSettings((prev) => ({ ...prev, customImageDir: '' }));
    showToast('已恢复默认：保存在文稿同级 /images 目录');
  }, [showToast]);

  const handlePickDefaultDocDir = useCallback(async () => {
    try {
      const selected = await pickDefaultDocDirectory(settings.defaultDocDir);
      if (selected) {
        setSettings((prev) => ({ ...prev, defaultDocDir: selected }));
        showToast(`默认新文稿目录已设为：${selected}`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '选择默认文稿目录失败');
    }
  }, [settings.defaultDocDir, showToast]);

  const handleResetDefaultDocDir = useCallback(async () => {
    await clearDefaultDocDirectory();
    setSettings((prev) => ({ ...prev, defaultDocDir: '' }));
    showToast('已取消默认新文稿目录，新建文稿将先暂存草稿');
  }, [showToast]);

  // Everything-style low-memory background disk index (desktop only, starts after gentle 600ms idle)
  const diskCustomDirsKey = (settings.diskSearchCustomDirs || []).join('\n');
  useEffect(() => {
    if (!isTauriNativeClient()) return;
    const enabled = settings.diskSearchEnabled ?? true;
    if (!enabled) {
      setDiskIndexStatus(DEFAULT_DISK_INDEX_STATUS);
      return;
    }
    let cancelled = false;
    let pollTimer: number | null = null;
    const scope = settings.diskSearchScope || 'all-drives';
    const customDirs = settings.diskSearchCustomDirs || [];
    const includeAllFiles = Boolean(settings.diskSearchIncludeAllFiles);

    const startTimer = window.setTimeout(() => {
      void startDiskIndexNative({
        scope,
        customDirs,
        includeAllFiles,
      }).then((initialStatus) => {
        if (cancelled) return;
        if (initialStatus) {
          setDiskIndexStatus(initialStatus);
        }
        const poll = () => {
          if (cancelled) return;
          void getDiskIndexStatusNative().then((next) => {
            if (cancelled || !next) return;
            setDiskIndexStatus(next);
            if (next.state === 'scanning') {
              pollTimer = window.setTimeout(poll, 450);
            }
          });
        };
        pollTimer = window.setTimeout(poll, 350);
      });
    }, diskIndexRebuildSeq === 0 ? 600 : 40);

    return () => {
      cancelled = true;
      window.clearTimeout(startTimer);
      if (pollTimer !== null) window.clearTimeout(pollTimer);
    };
  }, [
    diskCustomDirsKey,
    diskIndexRebuildSeq,
    settings.diskSearchEnabled,
    settings.diskSearchIncludeAllFiles,
    settings.diskSearchScope,
  ]);

  const handleRebuildDiskIndex = useCallback(() => {
    setDiskIndexRebuildSeq((n) => n + 1);
  }, []);

  const handleAddDiskSearchCustomDir = useCallback(async () => {
    const selected = await pickDiskSearchDirectoryNative();
    if (!selected) return;
    setSettings((prev) => {
      const existing = prev.diskSearchCustomDirs || [];
      const norm = normalizePathForDedup(selected);
      if (existing.some((d) => normalizePathForDedup(d) === norm)) {
        return prev;
      }
      return {
        ...prev,
        diskSearchCustomDirs: [...existing, selected],
      };
    });
    showToast(`已添加索引目录：${selected}`);
  }, [showToast]);

  const handleRemoveDiskSearchCustomDir = useCallback((dir: string) => {
    const norm = normalizePathForDedup(dir);
    setSettings((prev) => ({
      ...prev,
      diskSearchCustomDirs: (prev.diskSearchCustomDirs || []).filter(
        (d) => normalizePathForDedup(d) !== norm
      ),
    }));
  }, []);

  const handleOpenDiskSearchSettings = useCallback(() => {
    setSettingsInitialCategory('storage');
    setSettingsOpen(true);
  }, []);

  const updateController = useDesktopUpdate({
    githubRepo: settings.githubRepo,
    preferredEngine: settings.preferredEngine,
    autoCheckUpdates: settings.autoCheckUpdates,
  });

  const activeDoc = useMemo(() => {
    return documents.find((d) => d.id === activeDocId) || documents[0];
  }, [documents, activeDocId]);
  activeDocIdRef.current = activeDoc.id;
  const activeDocKind = getDocumentKind(activeDoc);

  const cancelScrollRestoreRef = useRef<(() => void) | null>(null);

  // Capture live scroll positions for the active document across all viewer types
  useEffect(() => {
    const viewport = mainViewportRef.current;
    if (!viewport) return;

    const handleScrollCapture = (event: Event) => {
      if (performance.now() < scrollRestoringUntilRef.current) return;
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      const paneKey = resolveScrollPaneKey(target);
      if (!paneKey) return;
      const docId = activeDocIdRef.current;
      if (!docId) return;
      tabScrollMemoryRef.current.setPaneOffset(docId, paneKey, {
        scrollTop: target.scrollTop,
        scrollLeft: target.scrollLeft,
      });
    };

    const handleUserInteract = () => {
      if (cancelScrollRestoreRef.current) {
        cancelScrollRestoreRef.current();
        cancelScrollRestoreRef.current = null;
      }
      scrollRestoringUntilRef.current = 0;
    };

    viewport.addEventListener('scroll', handleScrollCapture, true);
    viewport.addEventListener('wheel', handleUserInteract, { capture: true, passive: true });
    viewport.addEventListener('pointerdown', handleUserInteract, { capture: true, passive: true });
    viewport.addEventListener('touchstart', handleUserInteract, { capture: true, passive: true });

    return () => {
      viewport.removeEventListener('scroll', handleScrollCapture, true);
      viewport.removeEventListener('wheel', handleUserInteract, true);
      viewport.removeEventListener('pointerdown', handleUserInteract, true);
      viewport.removeEventListener('touchstart', handleUserInteract, true);
    };
  }, []);

  // Restore saved scroll position when switching tabs or view modes
  useLayoutEffect(() => {
    const viewport = mainViewportRef.current;
    const docId = activeDoc.id;
    const docChanged = lastScrollDocIdRef.current !== docId;
    lastScrollDocIdRef.current = docId;

    if (cancelScrollRestoreRef.current) {
      cancelScrollRestoreRef.current();
      cancelScrollRestoreRef.current = null;
    }

    if (!viewport || !docChanged) {
      return () => {
        if (viewport && performance.now() >= scrollRestoringUntilRef.current) {
          const snap = captureViewportScrollSnapshot(viewport);
          tabScrollMemoryRef.current.mergeSnapshot(docId, snap);
        }
      };
    }

    const snapshot = tabScrollMemoryRef.current.get(docId);
    const hasNonZeroTarget = Boolean(
      snapshot &&
        Object.values(snapshot).some((off) => off.scrollTop > 0 || off.scrollLeft > 0)
    );

    const onAfterApplyPane = (paneKey: string) => {
      if (paneKey === 'source') {
        sourceEditorRef.current?.syncScroll();
      }
    };

    let disposed = false;
    let raf1 = 0;
    let raf2 = 0;
    let timer = 0;
    let mutationObserver: MutationObserver | null = null;
    let resizeObserver: ResizeObserver | null = null;

    const cleanupObservers = () => {
      disposed = true;
      if (raf1) window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
      if (timer) window.clearTimeout(timer);
      mutationObserver?.disconnect();
      resizeObserver?.disconnect();
      mutationObserver = null;
      resizeObserver = null;
    };

    cancelScrollRestoreRef.current = cleanupObservers;
    scrollRestoringUntilRef.current = performance.now() + (hasNonZeroTarget ? 500 : 120);

    const runRestore = (resetMissingToTop: boolean) => {
      if (disposed) return;
      applyScrollSnapshotToViewport(viewport, snapshot, {
        resetMissingToTop,
        onAfterApplyPane,
      });
    };

    // Immediate restore on layout commit
    runRestore(true);

    if (hasNonZeroTarget) {
      raf1 = window.requestAnimationFrame(() => {
        runRestore(false);
        raf2 = window.requestAnimationFrame(() => {
          runRestore(false);
        });
      });

      if (typeof MutationObserver !== 'undefined') {
        mutationObserver = new MutationObserver(() => {
          runRestore(false);
        });
        mutationObserver.observe(viewport, { childList: true, subtree: true });
      }

      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(() => {
          runRestore(false);
        });
        resizeObserver.observe(viewport);
        viewport
          .querySelectorAll<HTMLElement>('[data-scroll-pane]')
          .forEach((pane) => resizeObserver?.observe(pane));
      }

      timer = window.setTimeout(() => {
        cleanupObservers();
        if (cancelScrollRestoreRef.current === cleanupObservers) {
          cancelScrollRestoreRef.current = null;
        }
        scrollRestoringUntilRef.current = 0;
      }, 500);
    } else {
      raf1 = window.requestAnimationFrame(() => {
        runRestore(true);
        scrollRestoringUntilRef.current = 0;
      });
    }

    return () => {
      if (performance.now() >= scrollRestoringUntilRef.current) {
        const snap = captureViewportScrollSnapshot(viewport);
        tabScrollMemoryRef.current.mergeSnapshot(docId, snap);
      }
      cleanupObservers();
      if (cancelScrollRestoreRef.current === cleanupObservers) {
        cancelScrollRestoreRef.current = null;
      }
    };
  }, [activeDoc.id, activeDocKind, mode]);
  const activeDocComments = useMemo(
    () =>
      activeDocKind === 'markdown'
        ? extractMarkdownComments(activeDoc.content).threads
        : [],
    [activeDoc.content, activeDocKind]
  );
  const activeCommentStatusMap = useMemo(() => {
    const map: Record<string, 'open' | 'resolved'> = {};
    for (const t of activeDocComments) {
      map[t.id] = t.status;
    }
    return map;
  }, [activeDocComments]);
  const openCommentsCount = useMemo(
    () => activeDocComments.filter((t) => t.status === 'open').length,
    [activeDocComments]
  );
  const nextCommentId = useMemo(
    () => generateNextCommentId(activeDocComments),
    [activeDocComments]
  );

  const [splitPreviewMarkdown, setSplitPreviewMarkdown] = useState<string>(activeDoc.content);
  const splitPreviewDocIdRef = useRef<string>(activeDoc.id);

  useEffect(() => {
    if (mode !== 'split' || splitPreviewDocIdRef.current !== activeDoc.id) {
      splitPreviewDocIdRef.current = activeDoc.id;
      setSplitPreviewMarkdown(activeDoc.content);
      return;
    }
    const timer = window.setTimeout(() => {
      setSplitPreviewMarkdown(activeDoc.content);
    }, 120);
    return () => window.clearTimeout(timer);
  }, [activeDoc.content, activeDoc.id, mode]);

  useEffect(() => {
    if (!statsPopoverOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        statsPopoverRef.current &&
        !statsPopoverRef.current.contains(e.target as Node)
      ) {
        setStatsPopoverOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setStatsPopoverOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [statsPopoverOpen]);

  const deferredActiveContent = useDeferredValue(activeDoc.content);

  const stats = useMemo(() => {
    const textForStats =
      activeDocKind === 'docx'
        ? extractPlainTextFromHtml(deferredActiveContent)
        : activeDocKind === 'sheet'
          ? workbookToMarkdownDocument(
              deserializeWorkbookState(deferredActiveContent, activeDoc.title)
            )
          : activeDocKind === 'todo'
            ? todoBoardToMarkdown(parseTodoJson(deferredActiveContent, activeDoc.title).board)
            : activeDocKind === 'diary'
              ? diaryDocumentToMarkdown(parseDiaryJson(deferredActiveContent, activeDoc.title).diary)
              : deferredActiveContent;
    return calculateStats(textForStats);
  }, [deferredActiveContent, activeDoc.title, activeDocKind]);
  const headings = useMemo(
    () => (activeDocKind === 'markdown' ? extractHeadings(deferredActiveContent) : []),
    [deferredActiveContent, activeDocKind]
  );

  const outlineItems = useMemo<OutlineNodeItem[]>(() => {
    if (activeDocKind === 'markdown') {
      return headings.map((h) => ({
        id: h.id,
        level: h.level,
        text: h.text,
        line: h.line,
      }));
    }
    if (activeDocKind === 'docx') {
      const results: OutlineNodeItem[] = [];
      const regex = /<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi;
      let m: RegExpExecArray | null;
      let idx = 0;
      while ((m = regex.exec(activeDoc.content)) !== null) {
        const text = m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
        if (text) {
          results.push({
            id: `word-h-${idx}`,
            level: Number(m[1]),
            text,
            headingIndex: idx,
          });
        }
        idx += 1;
      }
      return results;
    }
    if (activeDocKind === 'pdf') {
      return pdfOutlineItems;
    }
    if (activeDocKind === 'epub') {
      return epubOutlineItems;
    }
    return [];
  }, [activeDoc.content, activeDocKind, epubOutlineItems, headings, pdfOutlineItems]);

  const activeOutlineId = useMemo<string | null>(() => {
    if (activeDocKind === 'epub') {
      return activeEpubOutlineId || outlineItems[0]?.id || null;
    }
    if (activeDocKind !== 'markdown' || outlineItems.length === 0) return null;
    let current = outlineItems[0]?.id || null;
    for (const item of outlineItems) {
      if (typeof item.line === 'number' && item.line <= activeOutlineLine + 1) {
        current = item.id;
      }
    }
    return current;
  }, [activeDocKind, activeEpubOutlineId, activeOutlineLine, outlineItems]);

  // Cache virtual workspace Markdown files in background so backlinks work across imported folders / .zip vaults
  useEffect(() => {
    let cancelled = false;
    const loadVirtualNotes = async () => {
      const collected: ScannableNoteSource[] = [];
      for (const folder of workspaceFolders) {
        if (!isVirtualWorkspaceRoot(folder.rootDirHandle)) continue;
        for (const [relPath, file] of folder.rootDirHandle.filesMap.entries()) {
          if (collected.length >= 60) break;
          if (!/\.(md|markdown|txt)$/i.test(file.name) || file.size > 512_000) continue;
          try {
            const bytes = new Uint8Array(await file.arrayBuffer());
            const decoded = decodeOpenedFileFromBytes(relPath, bytes);
            collected.push({
              filePath: relPath,
              title: decoded.name,
              content: decoded.content,
            });
          } catch {
            // Skip unreadable virtual file
          }
        }
      }
      if (!cancelled) {
        setVirtualNotesCache(collected);
      }
    };
    void loadVirtualNotes();
    return () => {
      cancelled = true;
    };
  }, [workspaceFolders]);

  const activeBacklinks = useMemo<BacklinkReference[]>(() => {
    if (activeDocKind !== 'markdown') return [];
    const openSources: ScannableNoteSource[] = documents
      .filter((d) => getDocumentKind(d) === 'markdown' && d.id !== activeDoc.id)
      .map((d) => ({
        docId: d.id,
        filePath: d.filePath,
        title: d.title,
        content: d.content,
      }));
    const openPaths = new Set(
      documents
        .map((d) => d.filePath?.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase())
        .filter((p): p is string => Boolean(p))
    );
    const extraVirtual = virtualNotesCache.filter((v) => {
      if (!v.filePath) return true;
      return !openPaths.has(v.filePath.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase());
    });
    return computeBacklinksForDocument(activeDoc, [...openSources, ...extraVirtual]);
  }, [activeDoc, activeDocKind, documents, virtualNotesCache]);

  const findRegexError = useMemo(
    () => validateSearchRegex(findQuery, findUseRegex),
    [findQuery, findUseRegex]
  );

  const sourceSearchMatches = useMemo(() => {
    if (!findOpen || !findQuery || mode === 'preview' || findRegexError) return [];
    return findTextMatches(activeDoc.content, findQuery, {
      caseSensitive: findCaseSensitive,
      wholeWord: findWholeWord,
      useRegex: findUseRegex,
    });
  }, [
    activeDoc.content,
    findCaseSensitive,
    findOpen,
    findQuery,
    findRegexError,
    findUseRegex,
    findWholeWord,
    mode,
  ]);

  const previewSearchMatches = useMemo(() => {
    if (!findOpen || !findQuery || mode !== 'preview') return [];
    return findPreviewBlockMatches(activeDoc.content, findQuery, findCaseSensitive);
  }, [findOpen, activeDoc.content, findQuery, findCaseSensitive, mode]);

  const activeMatchCount =
    mode === 'preview' ? previewSearchMatches.length : sourceSearchMatches.length;

  const safeMatchIndex =
    activeMatchCount === 0 ? 0 : Math.min(findMatchIndex, activeMatchCount - 1);

  const activeSearchBlockId = useMemo(() => {
    if (!findOpen || mode !== 'preview' || previewSearchMatches.length === 0) {
      return null;
    }
    return previewSearchMatches[safeMatchIndex]?.blockId || null;
  }, [findOpen, mode, previewSearchMatches, safeMatchIndex]);

  const [imageRetryTick, setImageRetryTick] = useState<number>(0);

  // Intercept external http(s)/mailto links in Tauri desktop WebView so target="_blank" links
  // (GitHub repo, Release page, Markdown external links, etc.) reliably open in the OS browser.
  useEffect(() => {
    if (!isTauriNativeClient()) return;
    const onGlobalAnchorClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!anchor) return;
      const rawHref = (anchor.getAttribute('href') || '').trim();
      if (!rawHref) return;
      if (/^(?:https?:|mailto:)/i.test(rawHref)) {
        e.preventDefault();
        e.stopPropagation();
        void openExternalUrlNative(rawHref);
      }
    };
    document.addEventListener('click', onGlobalAnchorClick, true);
    return () => {
      document.removeEventListener('click', onGlobalAnchorClick, true);
    };
  }, []);

  // Resolve local relative / custom-path images referenced in active doc (Tauri desktop or Browser workspace folder)
  useEffect(() => {
    if (
      activeDocKind !== 'markdown' &&
      activeDocKind !== 'todo' &&
      activeDocKind !== 'diary'
    ) {
      return;
    }
    const isDesktop = isTauriNativeClient();
    const hasBrowserWorkspace = !isDesktop && hasBoundBrowserWorkspaceRoot(activeDoc.id);
    if (!isDesktop && !hasBrowserWorkspace) return;
    const sources =
      activeDocKind === 'todo'
        ? extractTodoImageSources(activeDoc.content)
        : activeDocKind === 'diary'
          ? extractDiaryImageSources(activeDoc.content)
          : extractImageSources(activeDoc.content);
    if (sources.length === 0) return;

    const currentDocPath = activeDoc.filePath;
    for (const rawSrc of sources) {
      const trimmed = rawSrc.trim();
      const lower = trimmed.toLowerCase();
      if (
        !trimmed ||
        lower.startsWith('http://') ||
        lower.startsWith('https://') ||
        lower.startsWith('data:') ||
        lower.startsWith('blob:') ||
        lower.startsWith('asset://')
      ) {
        continue;
      }

      const cacheKey = currentDocPath ? `${currentDocPath}::${trimmed}` : trimmed;
      if (
        imageAssetsRef.current[cacheKey] ||
        attemptedLocalImagesRef.current.has(cacheKey) ||
        inFlightLocalImagesRef.current.has(cacheKey)
      ) {
        continue;
      }

      inFlightLocalImagesRef.current.add(cacheKey);
      const fallbackDocHint =
        !currentDocPath && settings.defaultDocDir?.trim()
          ? `${settings.defaultDocDir.trim().replace(/[\\/]+$/, '')}/_draft.md`
          : undefined;
      const loader = isDesktop
        ? readLocalImageForDocument(currentDocPath || fallbackDocHint, trimmed)
        : readBrowserWorkspaceRelativeImage(activeDoc.id, trimmed);
      void loader
        .then((dataUrl) => {
          if (dataUrl) {
            setImageAssets((prev) =>
              prev[cacheKey] === dataUrl ? prev : { ...prev, [cacheKey]: dataUrl }
            );
          } else {
            attemptedLocalImagesRef.current.add(cacheKey);
          }
        })
        .catch(() => {
          attemptedLocalImagesRef.current.add(cacheKey);
        })
        .finally(() => {
          inFlightLocalImagesRef.current.delete(cacheKey);
        });
    }
  }, [activeDoc.content, activeDoc.filePath, activeDoc.id, activeDocKind, imageRetryTick, settings.defaultDocDir]);

  const effectiveProseFontClass = useMemo(() => {
    const currentTheme = MINIMALIST_THEMES.find((t) => t.id === theme);
    return resolveProseFontClass(settings.proseFont, currentTheme?.defaultFont);
  }, [theme, settings.proseFont]);

  // Sync close-to-tray preference with native Tauri Rust backend
  useEffect(() => {
    if (!isTauriNativeClient()) return;
    void setCloseToTrayNative(settings.closeToTray !== false);
  }, [settings.closeToTray]);

  useEffect(() => {
    if (!isTauriNativeClient()) return;
    let cancelled = false;
    let hasExplicitLocalSetting = false;
    try {
      const raw = safeLocalStorage.getItem(STORAGE_KEYS.settings);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<EditorSettings>;
        hasExplicitLocalSetting =
          typeof parsed.quickLauncherHotkey === 'string' ||
          typeof parsed.quickLauncherHotkeyEnabled === 'boolean';
      }
    } catch {
      hasExplicitLocalSetting = false;
    }
    if (hasExplicitLocalSetting) return;
    void getQuickLauncherHotkeyConfigNative().then((nativeCfg) => {
      if (cancelled || !nativeCfg) return;
      const merged = reconcileHotkeySettingsWithNativeConfig(
        {
          enabled: settings.quickLauncherHotkeyEnabled !== false,
          shortcut: settings.quickLauncherHotkey || DEFAULT_QUICK_LAUNCHER_HOTKEY,
          hasExplicitLocalSetting: false,
        },
        nativeCfg
      );
      if (merged.adoptedFromNative) {
        setSettings((prev) => ({
          ...prev,
          quickLauncherHotkey: merged.shortcut,
          quickLauncherHotkeyEnabled: merged.enabled,
        }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!isTauriNativeClient()) return;
    let cancelled = false;
    let retryTimer: number | null = null;
    const normalized = normalizeQuickLauncherHotkeyConfig(
      {
        enabled: settings.quickLauncherHotkeyEnabled,
        shortcut: settings.quickLauncherHotkey,
      },
      DEFAULT_QUICK_LAUNCHER_HOTKEY
    );
    const shortcut = normalized.effectiveShortcut;

    const syncWithRetry = async (attempt: number) => {
      const status = await setQuickLauncherHotkeyNative(shortcut, {
        persist: true,
      });
      if (cancelled) return;
      if (shouldRetryHotkeyRegistration(status, shortcut)) {
        const delayMs = computeHotkeyRetryDelayMs(attempt);
        if (delayMs !== null) {
          retryTimer = window.setTimeout(() => {
            void syncWithRetry(attempt + 1);
          }, delayMs);
        }
      }
    };

    void syncWithRetry(0);
    return () => {
      cancelled = true;
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
      }
    };
  }, [settings.quickLauncherHotkey, settings.quickLauncherHotkeyEnabled]);

  useEffect(() => {
    if (!isTauriNativeClient()) return;
    let cancelled = false;
    let hasExplicitLocalSetting = false;
    try {
      const raw = safeLocalStorage.getItem(STORAGE_KEYS.settings);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<EditorSettings>;
        hasExplicitLocalSetting =
          typeof parsed.clipboardHotkey === 'string' ||
          typeof parsed.clipboardHotkeyEnabled === 'boolean';
      }
    } catch {
      hasExplicitLocalSetting = false;
    }
    if (hasExplicitLocalSetting) return;
    void getClipboardHotkeyConfigNative().then((nativeCfg) => {
      if (cancelled || !nativeCfg) return;
      const merged = reconcileHotkeySettingsWithNativeConfig(
        {
          enabled: settings.clipboardHotkeyEnabled !== false,
          shortcut: settings.clipboardHotkey || DEFAULT_CLIPBOARD_HOTKEY,
          hasExplicitLocalSetting: false,
        },
        nativeCfg
      );
      if (merged.adoptedFromNative) {
        setSettings((prev) => ({
          ...prev,
          clipboardHotkey: merged.shortcut,
          clipboardHotkeyEnabled: merged.enabled,
        }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!isTauriNativeClient()) return;
    let cancelled = false;
    let retryTimer: number | null = null;
    const normalized = normalizeQuickLauncherHotkeyConfig(
      {
        enabled: settings.clipboardHotkeyEnabled,
        shortcut: settings.clipboardHotkey,
      },
      DEFAULT_CLIPBOARD_HOTKEY
    );
    const shortcut = normalized.effectiveShortcut;

    const syncWithRetry = async (attempt: number) => {
      const status = await setClipboardHotkeyNative(shortcut, {
        persist: true,
      });
      if (cancelled) return;
      if (shouldRetryHotkeyRegistration(status, shortcut)) {
        const delayMs = computeHotkeyRetryDelayMs(attempt);
        if (delayMs !== null) {
          retryTimer = window.setTimeout(() => {
            void syncWithRetry(attempt + 1);
          }, delayMs);
        }
      }
    };

    void syncWithRetry(0);
    return () => {
      cancelled = true;
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
      }
    };
  }, [settings.clipboardHotkey, settings.clipboardHotkeyEnabled]);

  const updateDocumentContent = useCallback(
    (targetId: string, nextContent: string) => {
      const now = Date.now();
      const nextDocs = documentsRef.current.map((doc) =>
        doc.id === targetId
          ? { ...doc, content: nextContent, isDirty: true, updatedAt: now }
          : doc
      );
      documentsRef.current = nextDocs;
      setDocuments(nextDocs);
    },
    []
  );

  const updateActiveContent = useCallback(
    (nextContent: string) => {
      updateDocumentContent(activeDocIdRef.current, nextContent);
    },
    [updateDocumentContent]
  );

  const syncRenamedPathInSidebar = useCallback(
    (oldPath: string, newPath: string, newName: string) => {
      const normOld = oldPath.replace(/\\/g, '/').toLowerCase();
      setRecentFiles((prev) =>
        prev.map((item) =>
          item.filePath.replace(/\\/g, '/').toLowerCase() === normOld
            ? { ...item, title: newName, filePath: newPath }
            : item
        )
      );
      setPinnedFiles((prev) => renamePinnedFile(prev, oldPath, newPath, newName));
      workspaceFolders.forEach((folder) => {
        if (!folder.rootPath) return;
        const normRoot = folder.rootPath.replace(/\\/g, '/').toLowerCase().replace(/\/+$/, '');
        if (normOld.startsWith(`${normRoot}/`)) {
          void refreshWorkspaceFolder({ rootPath: folder.rootPath }).then((refreshed) => {
            if (!refreshed) return;
            setWorkspaceFolders((prev) =>
              prev.map((f) =>
                f.id === folder.id ? { ...f, entries: refreshed.entries } : f
              )
            );
          });
        }
      });
    },
    [workspaceFolders]
  );

  const performDiskRename = useCallback(
    async (oldPath: string, newName: string, docId?: string) => {
      try {
        const renamed = await renameLocalMarkdownFile(oldPath, newName);
        if (renamed.path !== oldPath) {
          setImageAssets((prev) => {
            const next = { ...prev };
            const oldPrefix = `${oldPath}::`;
            const newPrefix = `${renamed.path}::`;
            for (const key of Object.keys(prev)) {
              if (key.startsWith(oldPrefix)) {
                next[newPrefix + key.slice(oldPrefix.length)] = prev[key];
              }
            }
            return next;
          });
        }
        const normOld = oldPath.replace(/\\/g, '/').toLowerCase();
        setDocuments((prev) =>
          prev.map((doc) =>
            doc.id === docId ||
            (doc.filePath && doc.filePath.replace(/\\/g, '/').toLowerCase() === normOld)
              ? {
                  ...doc,
                  title: renamed.name,
                  filePath: renamed.path,
                  updatedAt: Date.now(),
                }
              : doc
          )
        );
        syncRenamedPathInSidebar(oldPath, renamed.path, renamed.name);
        showToast(`已重命名为：${renamed.name}`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : '重命名文件失败');
      }
    },
    [showToast, syncRenamedPathInSidebar]
  );

  const handleRenameDoc = useCallback(
    async (docId: string, nextTitle: string) => {
      const target = documents.find((d) => d.id === docId);
      if (!target) return;
      const trimmed = nextTitle.trim();
      if (!trimmed) return;

      if (target.filePath && isTauriNativeClient()) {
        await performDiskRename(target.filePath, trimmed, docId);
        return;
      }

      const cleanTitle = stripDocExtension(trimmed);
      const inferredVirtualPath =
        !target.filePath && isStructuredTextFileName(trimmed)
          ? trimmed
          : undefined;
      setDocuments((prev) =>
        prev.map((doc) =>
          doc.id === docId
            ? {
                ...doc,
                title: cleanTitle,
                filePath: doc.filePath || inferredVirtualPath,
                isDirty: doc.filePath ? doc.isDirty : true,
                updatedAt: Date.now(),
              }
            : doc
        )
      );
      if (target.filePath) {
        syncRenamedPathInSidebar(target.filePath, target.filePath, cleanTitle);
      }
      showToast(`已重命名为：${cleanTitle}`);
    },
    [documents, performDiskRename, showToast, syncRenamedPathInSidebar]
  );

  const handleRenameFileByPath = useCallback(
    async (filePath: string, nextTitle: string) => {
      const trimmed = nextTitle.trim();
      if (!trimmed || !filePath || !isTauriNativeClient()) return;
      await performDiskRename(filePath, trimmed);
    },
    [performDiskRename]
  );

  const handleCopyDocPath = useCallback(
    async (doc: MarkdownDocument) => {
      if (!doc.filePath) {
        showToast('该文稿尚未保存到本地磁盘');
        return;
      }
      try {
        await navigator.clipboard.writeText(doc.filePath);
        showToast(`已复制路径：${doc.filePath}`);
      } catch {
        const ta = document.createElement('textarea');
        ta.value = doc.filePath;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        showToast(`已复制路径：${doc.filePath}`);
      }
    },
    [showToast]
  );

  const handleRevealDoc = useCallback(
    (filePath: string) => {
      void revealLocalFileInFolder(filePath).catch((err) => {
        showToast(err instanceof Error ? err.message : '打开文件夹失败');
      });
    },
    [showToast]
  );

  const persistImagesForDoc = useCallback(
    async (
      targetDoc: MarkdownDocument,
      files: File[]
    ): Promise<PastedImageMarkdownItem[]> => {
      const imageFiles = files.filter((f) => f.type.startsWith('image/'));
      if (imageFiles.length === 0) return [];

      const results: PastedImageMarkdownItem[] = [];
      let uploadedToHostCount = 0;
      let savedLocalCount = 0;

      for (const file of imageFiles) {
        if (settings.imageHostEnabled) {
          const uploadRes = await uploadImageToHost(file, {
            enabled: true,
            mode: settings.imageHostMode || 'picgo',
            endpoint: settings.imageHostEndpoint || '',
            token: settings.imageHostToken,
            fieldName: settings.imageHostFieldName,
            responsePath: settings.imageHostResponsePath,
          });
          if (uploadRes.uploaded && uploadRes.url) {
            uploadedToHostCount += 1;
            const altText =
              file.name.replace(/\.[^.]+$/, '').trim() || 'image';
            results.push({ altText, markdownSrc: uploadRes.url });
            continue;
          }
          if (uploadRes.error) {
            showToast(`${uploadRes.error}，已自动回退至本地保存`);
          }
        }

        const compressed = await compressImageFile(file, { persistToDb: false });
        const persisted = await persistImageForDocument({
          doc: targetDoc,
          customImageDir: settings.customImageDir,
          defaultDocDir: settings.defaultDocDir,
          imagePathStyle: settings.imagePathStyle || 'absolute',
          compressed,
        });
        setImageAssets((prev) => ({
          ...prev,
          [persisted.cacheKey]: persisted.previewDataUrl,
          ...(persisted.markdownSrc !== persisted.cacheKey
            ? { [persisted.markdownSrc]: persisted.previewDataUrl }
            : {}),
        }));
        if (persisted.savedToDisk) savedLocalCount += 1;
        results.push({
          altText: compressed.altText,
          markdownSrc: persisted.markdownSrc,
        });
      }

      if (uploadedToHostCount > 0 && savedLocalCount === 0) {
        showToast(`已上传 ${uploadedToHostCount} 张图片至图床`);
      } else if (savedLocalCount > 0) {
        const trimmedImageDir = settings.customImageDir?.trim() || '';
        showToast(
          trimmedImageDir
            ? /\$\{\s*(?:filename|fileName|notename|noteName)\s*\}/i.test(trimmedImageDir)
              ? '图片已保存至文档同名图片目录'
              : '图片已保存至指定本地目录'
            : targetDoc.filePath
              ? '图片已保存至本地同级 /images 目录'
              : settings.defaultDocDir?.trim()
                ? '图片已保存至默认文稿 /images 目录'
                : '图片已保存至本地 MarkLite/images 目录'
        );
      }

      return results;
    },
    [
      settings.customImageDir,
      settings.defaultDocDir,
      settings.imageHostEnabled,
      settings.imageHostEndpoint,
      settings.imageHostFieldName,
      settings.imageHostMode,
      settings.imageHostResponsePath,
      settings.imageHostToken,
      settings.imagePathStyle,
      showToast,
    ]
  );

  const persistImagesForActiveDoc = useCallback(
    (files: File[]) => persistImagesForDoc(activeDoc, files),
    [activeDoc, persistImagesForDoc]
  );

  const handleUploadImages = useCallback(
    async (files: File[]) => {
      const uploaded = await persistImagesForActiveDoc(files);
      if (uploaded.length === 0) return;

      // If single image and SourceEditor is mounted, insert right at cursor
      if (
        uploaded.length === 1 &&
        (mode === 'source' || mode === 'split') &&
        sourceEditorRef.current
      ) {
        const { altText, markdownSrc } = uploaded[0];
        sourceEditorRef.current.insertImage(altText, markdownSrc);
        return;
      }

      // Otherwise append cleanly to active document
      setDocuments((prev) =>
        prev.map((doc) => {
          if (doc.id !== activeDoc.id) return doc;
          let current = doc.content;
          for (const item of uploaded) {
            const res = insertImageMarkdown(
              current,
              current.length,
              current.length,
              item.altText,
              item.markdownSrc
            );
            current = res.value;
          }
          return { ...doc, content: current, isDirty: true, updatedAt: Date.now() };
        })
      );
    },
    [activeDoc.id, mode, persistImagesForActiveDoc]
  );

  const createDraftDocumentByType = useCallback(
    (typeId: CreatableFileTypeId) => {
      let createdTitle = isEn ? 'New Note' : '新文稿';
      if (typeId === 'md') {
        setDocuments((prev) => {
          const newDoc = createBlankDocument(prev, isEn);
          createdTitle = newDoc.title;
          setActiveDocId(newDoc.id);
          return [...prev, newDoc];
        });
      } else if (typeId === 'docx') {
        setDocuments((prev) => {
          const wordCount = prev.filter((d) => getDocumentKind(d) === 'docx').length;
          const base = isEn ? 'New Document' : '新 Word 文档';
          const title = wordCount === 0 ? base : `${base} ${wordCount + 1}`;
          createdTitle = title;
          const newDoc: MarkdownDocument = {
            id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            title,
            docKind: 'docx',
            content: createBlankDocxHtml(title),
            updatedAt: Date.now(),
            isDirty: false,
          };
          setActiveDocId(newDoc.id);
          return [...prev, newDoc];
        });
      } else if (typeId === 'xlsx') {
        setDocuments((prev) => {
          const sheetCount = prev.filter((d) => getDocumentKind(d) === 'sheet').length;
          const base = isEn ? 'New Spreadsheet' : '新数据表格';
          const title = sheetCount === 0 ? base : `${base} ${sheetCount + 1}`;
          createdTitle = title;
          const newDoc: MarkdownDocument = {
            id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            title,
            docKind: 'sheet',
            content: serializeWorkbookState(createBlankWorkbook('Sheet1')),
            updatedAt: Date.now(),
            isDirty: false,
          };
          setActiveDocId(newDoc.id);
          return [...prev, newDoc];
        });
      } else if (typeId === 'todo') {
        setDocuments((prev) => {
          const todoCount = prev.filter((d) => getDocumentKind(d) === 'todo').length;
          const base = isEn ? 'Todo List' : '待办清单';
          const title = todoCount === 0 ? base : `${base} ${todoCount + 1}`;
          createdTitle = title;
          const newDoc: MarkdownDocument = {
            id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            title,
            docKind: 'todo',
            content: serializeTodoBoard(createInitialTodoBoard(title)),
            updatedAt: Date.now(),
            isDirty: false,
          };
          setActiveDocId(newDoc.id);
          return [...prev, newDoc];
        });
        setMode('preview');
      } else if (typeId === 'diary') {
        setDocuments((prev) => {
          const diaryCount = prev.filter((d) => getDocumentKind(d) === 'diary').length;
          const base = isEn ? 'Journal' : '日记本';
          const title = diaryCount === 0 ? base : `${base} ${diaryCount + 1}`;
          createdTitle = title;
          const newDoc: MarkdownDocument = {
            id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            title,
            docKind: 'diary',
            content: serializeDiaryDocument(createInitialDiaryDocument(title)),
            updatedAt: Date.now(),
            isDirty: false,
          };
          setActiveDocId(newDoc.id);
          return [...prev, newDoc];
        });
        setMode('preview');
      } else if (typeId === 'daily') {
        setDocuments((prev) => {
          const dailyCount = prev.filter((d) => getDocumentKind(d) === 'daily').length;
          const year = new Date().getFullYear();
          const base = isEn ? `${year} Worklog` : `${year}工作日报`;
          const title = dailyCount === 0 ? base : `${base} ${dailyCount + 1}`;
          createdTitle = title;
          const newDoc: MarkdownDocument = {
            id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            title,
            docKind: 'daily',
            content: serializeDailyDocument(createEmptyDailyDocument(title)),
            updatedAt: Date.now(),
            isDirty: false,
          };
          setActiveDocId(newDoc.id);
          return [...prev, newDoc];
        });
        setMode('preview');
      } else if (typeId === 'launch') {
        setDocuments((prev) => {
          const launchCount = prev.filter((d) => getDocumentKind(d) === 'launch').length;
          const base = isEn ? 'Project Launcher' : '项目启动台';
          const title = launchCount === 0 ? base : `${base} ${launchCount + 1}`;
          createdTitle = title;
          const newDoc: MarkdownDocument = {
            id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            title,
            docKind: 'launch',
            content: serializeLaunchConfig(createEmptyLaunchConfig(title)),
            updatedAt: Date.now(),
            isDirty: false,
          };
          setActiveDocId(newDoc.id);
          return [...prev, newDoc];
        });
        setMode('preview');
      } else {
        const opt = getCreatableFileTypeOption(typeId);
        const baseStem = getOptionDefaultStem(opt, appLang);
        setDocuments((prev) => {
          const sameExtCount = prev.filter((d) =>
            (d.filePath || d.title).toLowerCase().endsWith(opt.ext)
          ).length;
          const stem =
            sameExtCount === 0 ? baseStem : `${baseStem}-${sameExtCount + 1}`;
          const titleWithExt = `${stem}${opt.ext}`;
          createdTitle = titleWithExt;
          const newDoc: MarkdownDocument = {
            id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            title: titleWithExt,
            docKind: opt.docKind,
            content: buildInitialContentForFileType(typeId, stem, appLang),
            updatedAt: Date.now(),
            isDirty: false,
          };
          setActiveDocId(newDoc.id);
          return [...prev, newDoc];
        });
        if (typeId === 'json' || typeId === 'yaml') {
          setMode('source');
        }
      }
      showToast(
        tr(
          `已新建临时文稿「${createdTitle}」（位于侧栏「临时文稿」，按 Ctrl+S 可保存到本地）`,
          `Created draft "${createdTitle}" (in Sidebar Drafts, press Ctrl+S to save to disk)`
        )
      );
    },
    [appLang, isEn, showToast, tr]
  );

  const openSettingsAt = useCallback(
    (category: SettingsCategoryId = 'appearance') => {
      setSettingsInitialCategory(category);
      setSettingsOpen(true);
    },
    []
  );

  const handleCheckUpdatesFromMenu = useCallback(() => {
    openSettingsAt('about');
    void updateController.check(true, true);
  }, [openSettingsAt, updateController]);

  const handleFormatActiveJson = useCallback(
    (minify: boolean) => {
      if (activeDocKind !== 'markdown') return;
      try {
        const formatted = formatJsonContent(activeDoc.content, minify);
        updateActiveContent(formatted);
        showToast(
          minify
            ? tr('已压缩 JSON 内容', 'Minified JSON content')
            : tr('已格式化 JSON 缩进', 'Formatted JSON indentation')
        );
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : tr('JSON 格式化失败', 'Failed to format JSON')
        );
      }
    },
    [activeDoc.content, activeDocKind, showToast, tr, updateActiveContent]
  );

  const handleFormatMarkdown = useCallback(
    (targetDoc?: MarkdownDocument) => {
      const doc = targetDoc ?? activeDoc;
      if (!isFormattableMarkdownDoc(doc)) {
        showToast(
          tr(
            '仅支持对 Markdown 文稿执行格式整理',
            'Format Document is only available for Markdown files'
          )
        );
        return;
      }
      if (doc.readOnly) {
        showToast(
          tr(
            '当前文稿为只读状态，无法整理格式',
            'Current document is read-only and cannot be formatted'
          )
        );
        return;
      }

      const result = formatMarkdownDocument(doc.content, {
        alignTables: settings.formatAlignTables !== false,
        panguSpacing: settings.formatPanguSpacing !== false,
      });

      if (!result.changed) {
        showToast(result.summary);
        return;
      }

      recordDocumentSnapshot({
        docId: doc.id,
        title: doc.title || '无标题',
        filePath: doc.filePath,
        content: doc.content,
        reason: 'auto',
      });

      lastFormatUndoRef.current = {
        docId: doc.id,
        before: doc.content,
        after: result.formatted,
      };

      const isActiveDoc = doc.id === activeDoc.id;
      if (isActiveDoc && (mode === 'source' || mode === 'split') && sourceEditorRef.current) {
        sourceEditorRef.current.replaceAllText(result.formatted);
      } else {
        setDocuments((prev) =>
          prev.map((d) =>
            d.id === doc.id
              ? {
                  ...d,
                  content: result.formatted,
                  updatedAt: Date.now(),
                  isDirty: true,
                }
              : d
          )
        );
      }
      showToast(result.summary);
    },
    [
      activeDoc,
      mode,
      settings.formatAlignTables,
      settings.formatPanguSpacing,
      showToast,
      tr,
    ]
  );

  const handleOpenMarkdownBodyContextMenu = useCallback(
    (
      e: React.MouseEvent<HTMLElement>,
      pane: 'source' | 'preview'
    ) => {
      if (!isFormattableMarkdownDoc(activeDoc)) return;
      e.preventDefault();
      e.stopPropagation();

      const targetEl = e.target as HTMLElement | null;
      const focusedEl = document.activeElement as HTMLElement | null;
      const targetTextarea =
        targetEl instanceof HTMLTextAreaElement
          ? targetEl
          : focusedEl instanceof HTMLTextAreaElement
            ? focusedEl
            : null;

      let editable = pane === 'source' && !activeDoc.readOnly;
      let hasSelection = false;

      if (pane === 'source') {
        hasSelection = Boolean(sourceEditorRef.current?.getSelectedText());
      } else if (targetTextarea) {
        editable = !activeDoc.readOnly && !targetTextarea.readOnly;
        hasSelection = targetTextarea.selectionEnd > targetTextarea.selectionStart;
      } else {
        const isEditableCanvas = Boolean(
          targetEl?.isContentEditable || focusedEl?.isContentEditable
        );
        editable = isEditableCanvas && !activeDoc.readOnly;
        const sel = window.getSelection();
        hasSelection = Boolean(sel && sel.toString().length > 0);
      }

      const imgContainer =
        pane === 'preview'
          ? targetEl?.closest<HTMLElement>('[data-md-image-src]')
          : null;
      const rawImgSrc = imgContainer?.getAttribute('data-md-image-src') || '';
      const rawImgAlt = imgContainer?.getAttribute('data-md-image-alt') || '';
      const imageTarget: EditorContextMenuImageTarget | null = rawImgSrc
        ? { src: rawImgSrc, alt: rawImgAlt }
        : null;

      setEditorContextMenu({
        x: e.clientX,
        y: e.clientY,
        pane,
        editable,
        hasSelection,
        targetTextarea,
        imageTarget,
      });
    },
    [activeDoc]
  );

  const handleConvertActiveEncodingToUtf8 = useCallback(() => {
    setDocuments((prev) =>
      prev.map((d) =>
        d.id === activeDoc.id
          ? { ...d, encoding: 'UTF-8', isDirty: true, updatedAt: Date.now() }
          : d
      )
    );
    showToast('已将文稿编码转为 UTF-8（按 Ctrl+S 保存落盘）');
  }, [activeDoc.id, showToast]);

  const triggerDownload = useCallback((filename: string, mimeType: string, content: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, []);

  const triggerBinaryDownload = useCallback(
    (filename: string, mimeType: string, bytes: Uint8Array) => {
      const blob = new Blob([bytes.slice().buffer], { type: mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    },
    []
  );

  const handleExportHtml = useCallback(
    async (doc: MarkdownDocument = activeDoc) => {
      try {
        const html = exportStandaloneHtml(
          doc.title || '无标题',
          doc.content,
          imageAssets,
          doc.filePath
        );
        const res = await exportHtmlDocumentToLocal({
          title: doc.title || '无标题',
          htmlContent: html,
          onDownloadFallback: (filename, content) =>
            triggerDownload(filename, 'text/html;charset=utf-8', content),
        });
        if (res.saved) {
          showToast(`已导出 HTML：${res.fileName || `${doc.title || '新文稿'}.html`}`);
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : '导出 HTML 失败');
      }
    },
    [activeDoc, imageAssets, showToast, triggerDownload]
  );

  const handlePrintPdf = useCallback(
    (docId: string = activeDoc.id) => {
      const invokePrint = () => {
        try {
          window.print();
          if (isWebCompatibilityMode()) {
            showToast('已唤起打印（若预览沙箱拦截打印弹窗，可使用主菜单「导出独立 HTML」后打印）');
          }
        } catch {
          showToast('当前预览沙箱限制了直接打印，请使用主菜单「导出独立 HTML」后打印');
        }
      };
      if (docId !== activeDoc.id) {
        setActiveDocId(docId);
        window.setTimeout(invokePrint, 80);
      } else {
        invokePrint();
      }
    },
    [activeDoc.id, showToast]
  );

  const handleCopyRichText = useCallback(
    async (doc: MarkdownDocument = activeDoc) => {
      const html = exportRichTextHtml(doc.content, imageAssets, doc.filePath);
      try {
        if (
          typeof ClipboardItem !== 'undefined' &&
          navigator.clipboard &&
          typeof navigator.clipboard.write === 'function'
        ) {
          await navigator.clipboard.write([
            new ClipboardItem({
              'text/html': new Blob([html], { type: 'text/html' }),
              'text/plain': new Blob([doc.content], { type: 'text/plain' }),
            }),
          ]);
          showToast('已复制富文本排版（可直接粘贴到飞书 / Word / 公众号）');
          return;
        }
      } catch {
        // Fallback below
      }
      try {
        await navigator.clipboard.writeText(doc.content);
        showToast('当前环境不支持富文本剪贴板，已复制 Markdown 原文');
      } catch {
        showToast('复制失败，请检查剪贴板权限');
      }
    },
    [activeDoc, imageAssets, showToast]
  );

  const focusSourceOnMatch = useCallback(
    (match: { start: number; end: number } | undefined, focusEditor: boolean = false) => {
      if (!match) return;
      if (mode === 'source' || mode === 'split') {
        requestAnimationFrame(() => {
          sourceEditorRef.current?.selectRange(match.start, match.end, focusEditor);
        });
      }
    },
    [mode]
  );

  const handleFindNext = useCallback(() => {
    if (activeMatchCount === 0) return;
    const nextIdx = (safeMatchIndex + 1) % activeMatchCount;
    setFindMatchIndex(nextIdx);
    if (mode !== 'preview') {
      focusSourceOnMatch(sourceSearchMatches[nextIdx]);
    }
  }, [activeMatchCount, focusSourceOnMatch, mode, safeMatchIndex, sourceSearchMatches]);

  const handleFindPrev = useCallback(() => {
    if (activeMatchCount === 0) return;
    const prevIdx = (safeMatchIndex - 1 + activeMatchCount) % activeMatchCount;
    setFindMatchIndex(prevIdx);
    if (mode !== 'preview') {
      focusSourceOnMatch(sourceSearchMatches[prevIdx]);
    }
  }, [activeMatchCount, focusSourceOnMatch, mode, safeMatchIndex, sourceSearchMatches]);

  const handleCopyWeChatHtml = useCallback(
    async (doc: MarkdownDocument = activeDoc) => {
      const kind = getDocumentKind(doc);
      if (kind === 'pdf') {
        showToast('请先将 PDF 转为 Markdown 或 Word 后再复制排版');
        return;
      }
      const mdSource =
        kind === 'docx' ? wordHtmlToMarkdown(doc.content) : doc.content;
      const html = exportWeChatHtml(mdSource, imageAssets, doc.filePath);
      try {
        if (
          typeof ClipboardItem !== 'undefined' &&
          navigator.clipboard &&
          typeof navigator.clipboard.write === 'function'
        ) {
          await navigator.clipboard.write([
            new ClipboardItem({
              'text/html': new Blob([html], { type: 'text/html' }),
              'text/plain': new Blob([mdSource], { type: 'text/plain' }),
            }),
          ]);
          showToast('已复制公众号友好排版（可直接粘贴到微信公众号 / 飞书 / 知乎）');
          return;
        }
      } catch {
        // Fallback below
      }
      try {
        await navigator.clipboard.writeText(html);
        showToast('已复制内联 HTML 排版代码');
      } catch {
        showToast('复制失败，请检查剪贴板权限');
      }
    },
    [activeDoc, imageAssets, showToast]
  );

  const handleBatchReplaceOpenDocs = useCallback(
    (query: string, replacement: string, options: FindTextOptions) => {
      if (!query.trim()) return;
      let totalReplaced = 0;
      let affectedDocs = 0;
      setDocuments((prev) =>
        prev.map((doc) => {
          if (getDocumentKind(doc) !== 'markdown') return doc;
          const res = replaceAllTextMatches(doc.content, query, replacement, options);
          if (res.count === 0) return doc;
          totalReplaced += res.count;
          affectedDocs += 1;
          recordDocumentSnapshot({
            docId: doc.id,
            filePath: doc.filePath,
            title: doc.title,
            docKind: 'markdown',
            content: doc.content,
            reason: 'before-restore',
          });
          return {
            ...doc,
            content: res.value,
            isDirty: true,
            updatedAt: Date.now(),
          };
        })
      );
      if (totalReplaced === 0) {
        showToast('未在已打开的 Markdown 文稿中找到匹配项');
      } else {
        showToast(`已跨 ${affectedDocs} 篇文稿批量替换 ${totalReplaced} 处（已自动留存快照）`);
      }
    },
    [showToast]
  );

  const handleReplaceOne = useCallback(() => {
    if (mode === 'preview' || sourceSearchMatches.length === 0) return;
    const currentMatch = sourceSearchMatches[safeMatchIndex];
    if (!currentMatch) return;
    const res = replaceTextMatch(activeDoc.content, currentMatch, findReplacement);
    updateActiveContent(res.value);
    const nextMatches = findTextMatches(res.value, findQuery, {
      caseSensitive: findCaseSensitive,
      wholeWord: findWholeWord,
      useRegex: findUseRegex,
    });
    if (nextMatches.length > 0) {
      const nextIdx = safeMatchIndex % nextMatches.length;
      setFindMatchIndex(nextIdx);
      focusSourceOnMatch(nextMatches[nextIdx]);
    } else {
      setFindMatchIndex(0);
    }
  }, [
    activeDoc.content,
    findCaseSensitive,
    findQuery,
    findReplacement,
    findUseRegex,
    findWholeWord,
    focusSourceOnMatch,
    mode,
    safeMatchIndex,
    sourceSearchMatches,
    updateActiveContent,
  ]);

  const handleReplaceAll = useCallback(() => {
    if (mode === 'preview' || !findQuery || findRegexError) return;
    const res = replaceAllTextMatches(
      activeDoc.content,
      findQuery,
      findReplacement,
      {
        caseSensitive: findCaseSensitive,
        wholeWord: findWholeWord,
        useRegex: findUseRegex,
      }
    );
    if (res.count === 0) {
      showToast('未找到匹配内容');
      return;
    }
    updateActiveContent(res.value);
    setFindMatchIndex(0);
    showToast(`已替换 ${res.count} 处`);
  }, [
    activeDoc.content,
    findCaseSensitive,
    findQuery,
    findRegexError,
    findReplacement,
    findUseRegex,
    findWholeWord,
    mode,
    showToast,
    updateActiveContent,
  ]);

  const handleAutoSaveDoc = useCallback(
    async (docId?: string, options?: { quiet?: boolean }) => {
      const effectiveSettings = settingsRef.current;
      const effectiveSaveMode = effectiveSettings.saveMode || 'blur';
      if (effectiveSaveMode === 'manual') return;

      const resolvedDocId = docId ?? activeDocIdRef.current;
      const currentDocs = documentsRef.current;
      const targetDoc = currentDocs.find((d) => d.id === resolvedDocId);
      if (!targetDoc || !targetDoc.isDirty) return;

      const sig = `${targetDoc.id}:${targetDoc.updatedAt}`;
      if (lastAutoSavedSigRef.current.get(targetDoc.id) === sig) {
        return;
      }

      const canPersistToLocal =
        getDocumentKind(targetDoc) !== 'pdf' &&
        (hasBoundLocalTarget(targetDoc) || Boolean(effectiveSettings.defaultDocDir?.trim()));

      if (!canPersistToLocal) {
        try {
          safeLocalStorage.setItem(STORAGE_KEYS.docs, JSON.stringify(currentDocs));
          void saveDocumentsSnapshotToIdb(currentDocs);
          lastAutoSavedSigRef.current.set(targetDoc.id, sig);
          if (!options?.quiet) {
            showToast('草稿已自动保存');
          }
        } catch {
          // Ignore storage quota errors
        }
        return;
      }

      if (autoSavingIdsRef.current.has(targetDoc.id)) return;
      autoSavingIdsRef.current.add(targetDoc.id);
      try {
        if (getDocumentKind(targetDoc) === 'docx') {
          if (!hasBoundLocalTarget(targetDoc)) return;
          const preserved = await loadDocxPreservedContext(targetDoc.id);
          const docxBytes = buildDocxBytes(targetDoc.content, targetDoc.title, preserved);
          const res = await saveDocxDocumentToLocal(targetDoc, docxBytes, {
            forceSaveAs: false,
            defaultDocDir: effectiveSettings.defaultDocDir,
            onDownloadFallback: (filename, bytes) =>
              triggerBinaryDownload(
                filename,
                'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                bytes
              ),
          });
          if (res.saved) {
            lastAutoSavedSigRef.current.set(targetDoc.id, sig);
            const nextDocs = documentsRef.current.map((d) =>
              d.id === targetDoc.id && d.updatedAt === targetDoc.updatedAt
                ? {
                    ...d,
                    filePath: res.path ?? d.filePath,
                    title: res.name || d.title,
                    isDirty: false,
                  }
                : d
            );
            documentsRef.current = nextDocs;
            setDocuments(nextDocs);
            if (!options?.quiet) {
              showToast(`已自动保存：${res.name || targetDoc.title}.docx`);
            }
          }
          return;
        }
        const { result, migratedPreviewMap } = await saveMarkdownDocumentToLocal(targetDoc, {
          forceSaveAs: false,
          defaultDocDir: effectiveSettings.defaultDocDir,
          customImageDir: effectiveSettings.customImageDir,
          imagePathStyle: effectiveSettings.imagePathStyle || 'absolute',
          imageAssets: imageAssetsRef.current,
          onDownloadFallback: (filename, content) =>
            triggerDownload(filename, 'text/markdown;charset=utf-8', content),
        });
        if (result.saved) {
          lastAutoSavedSigRef.current.set(targetDoc.id, sig);
          if (Object.keys(migratedPreviewMap).length > 0) {
            setImageAssets((prev) => ({ ...prev, ...migratedPreviewMap }));
          }
          const savedContent = result.content ?? targetDoc.content;
          const savedTitle = result.name || targetDoc.title;
          const savedPath = result.path ?? targetDoc.filePath;
          if (savedPath) {
            diskBaselineRef.current.set(targetDoc.id, savedContent);
            recordRecentFile(savedTitle, savedPath);
          }
          const nextDocs = documentsRef.current.map((d) =>
            d.id === targetDoc.id && d.updatedAt === targetDoc.updatedAt
              ? {
                  ...d,
                  filePath: savedPath,
                  title: savedTitle,
                  content: savedContent,
                  isDirty: false,
                }
              : d
          );
          documentsRef.current = nextDocs;
          setDocuments(nextDocs);
          if (!options?.quiet) {
            showToast(`已自动保存：${savedTitle || '新文稿'}`);
          }
        }
      } catch (err) {
        if (isTauriNativeClient() && !options?.quiet) {
          showToast(
            err instanceof Error ? `自动保存失败：${err.message}` : '自动保存失败'
          );
        }
      } finally {
        autoSavingIdsRef.current.delete(targetDoc.id);
      }
    },
    [
      recordRecentFile,
      showToast,
      triggerBinaryDownload,
      triggerDownload,
    ]
  );

  // Defer blur-triggered auto-save by one macrotask so `mousedown` on Sidebar file rows
  // or TopHeader tabs completes `mouseup` -> `click` before auto-save mutates state / recentFiles.
  const scheduleEditorBlurAutoSave = useCallback(
    (docId: string) => {
      window.setTimeout(() => {
        void handleAutoSaveDoc(docId);
      }, 0);
    },
    [handleAutoSaveDoc]
  );

  // Debounced auto-save when saveMode === 'auto'
  useEffect(() => {
    if ((settings.saveMode || 'blur') !== 'auto') return;
    if (!activeDoc.isDirty) return;
    if (!hasBoundLocalTarget(activeDoc) && !settings.defaultDocDir?.trim()) return;
    const timer = window.setTimeout(() => {
      void handleAutoSaveDoc(activeDoc.id, { quiet: true });
    }, 900);
    return () => window.clearTimeout(timer);
  }, [
    activeDoc,
    activeDoc.content,
    activeDoc.id,
    activeDoc.isDirty,
    handleAutoSaveDoc,
    settings.defaultDocDir,
    settings.saveMode,
  ]);

  useEffect(() => {
    const onWindowBlur = () => {
      void handleAutoSaveDoc(activeDoc.id);
    };
    const onWindowFocus = () => {
      if (attemptedLocalImagesRef.current.size > 0) {
        attemptedLocalImagesRef.current.clear();
        setImageRetryTick((n) => n + 1);
      }
      if (!isTauriNativeClient() || !activeDoc.filePath || activeDocKind !== 'markdown') return;
      const docId = activeDoc.id;
      const docPath = activeDoc.filePath;
      void readLocalFileContent(docPath).then((diskContent) => {
        if (diskContent === null) return;
        const lastKnown = diskBaselineRef.current.get(docId);
        if (lastKnown === undefined) {
          diskBaselineRef.current.set(docId, diskContent);
          return;
        }
        if (diskContent !== lastKnown && diskContent !== activeDoc.content) {
          if (!activeDoc.isDirty) {
            diskBaselineRef.current.set(docId, diskContent);
            setDocuments((prev) =>
              prev.map((d) =>
                d.id === docId && !d.isDirty ? { ...d, content: diskContent } : d
              )
            );
            showToast('检测到外部更新，已同步最新文件内容');
          } else {
            setExternalChangePrompt({
              docId,
              title: activeDoc.title || '无标题',
              diskContent,
            });
          }
        }
      });
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void handleAutoSaveDoc(activeDoc.id);
      }
    };
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('focus', onWindowFocus);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('focus', onWindowFocus);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [
    activeDoc.content,
    activeDoc.filePath,
    activeDoc.id,
    activeDoc.isDirty,
    activeDoc.title,
    handleAutoSaveDoc,
    showToast,
  ]);

  const handleExportDocx = useCallback(
    async (doc: MarkdownDocument = activeDoc) => {
      const kind = getDocumentKind(doc);
      if (kind === 'pdf') {
        showToast('PDF 为只读格式，请点击「转为 Word 编辑」后再导出');
        return;
      }
      try {
        const htmlContent =
          kind === 'docx'
            ? doc.id === activeDoc.id && wordEditorRef.current
              ? wordEditorRef.current.getHtml()
              : doc.content
            : exportRichTextHtml(doc.content, imageAssets, doc.filePath);
        const preserved =
          kind === 'docx' ? await loadDocxPreservedContext(doc.id) : null;
        const docxBytes = buildDocxBytes(htmlContent, doc.title, preserved);
        const res = await saveDocxDocumentToLocal(
          { ...doc, filePath: kind === 'docx' ? doc.filePath : undefined },
          docxBytes,
          {
            forceSaveAs: kind !== 'docx',
            defaultDocDir: settings.defaultDocDir,
            onDownloadFallback: (filename, bytes) =>
              triggerBinaryDownload(
                filename,
                'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                bytes
              ),
          }
        );
        if (res.saved) {
          if (kind === 'docx') {
            setDocuments((prev) =>
              prev.map((d) =>
                d.id === doc.id
                  ? {
                      ...d,
                      filePath: res.path ?? d.filePath,
                      title: res.name || d.title,
                      content: htmlContent,
                      isDirty: false,
                      updatedAt: Date.now(),
                    }
                  : d
              )
            );
          }
          showToast(
            res.path
              ? `已导出 Word：${res.path}`
              : `已导出 Word：${res.name || doc.title || '新文档'}.docx`
          );
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : '导出 Word 文档失败');
      }
    },
    [activeDoc, imageAssets, settings.defaultDocDir, showToast, triggerBinaryDownload]
  );

  const handleSaveDoc = useCallback(
    async (docId: string = activeDoc.id, forceSaveAs: boolean = false): Promise<boolean> => {
      const targetDoc = documents.find((d) => d.id === docId);
      if (!targetDoc) return false;

      const kind = getDocumentKind(targetDoc);
      if (kind === 'pdf') {
        showToast('PDF 为只读预览格式，可点击「转为 Word 编辑」或「提取 Markdown」');
        return false;
      }
      if (kind === 'epub') {
        showToast('EPUB 电子书为阅读模式，可点击右上角提取为 Markdown 编辑');
        return false;
      }
      if (kind === 'image') {
        showToast('图片文件当前为预览模式');
        return false;
      }
      if (kind === 'app') {
        showToast('安装包为只读解析模式，可导出 Markdown 报告或进入源码模式查看');
        return false;
      }
      if (kind === 'dxf') {
        showToast('DXF 图纸为只读看图模式，可导出 PNG 快照或提取 Markdown 摘要');
        return false;
      }

      if (kind === 'todo') {
        try {
          const bytes = encodeTextWithEncoding(targetDoc.content, 'UTF-8');
          const mimeType = 'application/json';
          const res = await saveBinaryDocumentToLocal({
            docId: targetDoc.id,
            existingPath: targetDoc.filePath,
            defaultName: targetDoc.title || '待办清单',
            ext: 'todo',
            mimeType,
            description: '待办卡片 (.todo)',
            bytes,
            forceSaveAs,
            defaultDocDir: settings.defaultDocDir,
            onDownloadFallback: (filename, raw) =>
              triggerBinaryDownload(filename, mimeType, raw),
          });
          if (!res.saved) return false;
          if (res.path) {
            recordRecentFile(res.name || targetDoc.title, res.path);
          }
          recordDocumentSnapshot({
            docId: targetDoc.id,
            filePath: res.path ?? targetDoc.filePath,
            title: res.name || targetDoc.title,
            docKind: 'todo',
            content: targetDoc.content,
            reason: 'manual',
          });
          setDocuments((prev) =>
            prev.map((d) =>
              d.id === targetDoc.id
                ? {
                    ...d,
                    filePath: res.path ?? d.filePath,
                    title: res.name || d.title,
                    isDirty: false,
                    updatedAt: Date.now(),
                  }
                : d
            )
          );
          showToast(
            res.path
              ? `已保存待办卡片：${res.path}`
              : `已保存待办卡片：${res.name || targetDoc.title}.todo`
          );
          return true;
        } catch (err) {
          showToast(err instanceof Error ? err.message : '保存待办卡片失败');
          return false;
        }
      }

      if (kind === 'diary') {
        try {
          const bytes = encodeTextWithEncoding(targetDoc.content, 'UTF-8');
          const mimeType = 'application/json';
          const res = await saveBinaryDocumentToLocal({
            docId: targetDoc.id,
            existingPath: targetDoc.filePath,
            defaultName: targetDoc.title || '日记本',
            ext: 'diary',
            mimeType,
            description: '日记本 (.diary)',
            bytes,
            forceSaveAs,
            defaultDocDir: settings.defaultDocDir,
            onDownloadFallback: (filename, raw) =>
              triggerBinaryDownload(filename, mimeType, raw),
          });
          if (!res.saved) return false;
          if (res.path) {
            recordRecentFile(res.name || targetDoc.title, res.path);
          }
          recordDocumentSnapshot({
            docId: targetDoc.id,
            filePath: res.path ?? targetDoc.filePath,
            title: res.name || targetDoc.title,
            docKind: 'diary',
            content: targetDoc.content,
            reason: 'manual',
          });
          setDocuments((prev) =>
            prev.map((d) =>
              d.id === targetDoc.id
                ? {
                    ...d,
                    filePath: res.path ?? d.filePath,
                    title: res.name || d.title,
                    isDirty: false,
                    updatedAt: Date.now(),
                  }
                : d
            )
          );
          showToast(
            res.path
              ? `已保存日记本：${res.path}`
              : `已保存日记本：${res.name || targetDoc.title}.diary`
          );
          return true;
        } catch (err) {
          showToast(err instanceof Error ? err.message : '保存日记本失败');
          return false;
        }
      }

      if (kind === 'daily') {
        try {
          const bytes = encodeTextWithEncoding(targetDoc.content, 'UTF-8');
          const mimeType = 'application/json';
          const res = await saveBinaryDocumentToLocal({
            docId: targetDoc.id,
            existingPath: targetDoc.filePath,
            defaultName: targetDoc.title || `${new Date().getFullYear()}工作日报`,
            ext: 'daily',
            mimeType,
            description: '工作日报 (.daily)',
            bytes,
            forceSaveAs,
            defaultDocDir: settings.defaultDocDir,
            onDownloadFallback: (filename, raw) =>
              triggerBinaryDownload(filename, mimeType, raw),
          });
          if (!res.saved) return false;
          if (res.path) {
            recordRecentFile(res.name || targetDoc.title, res.path);
          }
          recordDocumentSnapshot({
            docId: targetDoc.id,
            filePath: res.path ?? targetDoc.filePath,
            title: res.name || targetDoc.title,
            docKind: 'daily',
            content: targetDoc.content,
            reason: 'manual',
          });
          setDocuments((prev) =>
            prev.map((d) =>
              d.id === targetDoc.id
                ? {
                    ...d,
                    filePath: res.path ?? d.filePath,
                    title: res.name || d.title,
                    isDirty: false,
                    updatedAt: Date.now(),
                  }
                : d
            )
          );
          showToast(
            res.path
              ? `已保存工作日报：${res.path}`
              : `已保存工作日报：${res.name || targetDoc.title}.daily`
          );
          return true;
        } catch (err) {
          showToast(err instanceof Error ? err.message : '保存工作日报失败');
          return false;
        }
      }

      if (kind === 'launch') {
        try {
          const bytes = encodeTextWithEncoding(targetDoc.content, 'UTF-8');
          const mimeType = 'application/json';
          const res = await saveBinaryDocumentToLocal({
            docId: targetDoc.id,
            existingPath: targetDoc.filePath,
            defaultName: targetDoc.title || '项目启动台',
            ext: 'launch',
            mimeType,
            description: '项目启动台 (.launch)',
            bytes,
            forceSaveAs,
            defaultDocDir: settings.defaultDocDir,
            onDownloadFallback: (filename, raw) =>
              triggerBinaryDownload(filename, mimeType, raw),
          });
          if (!res.saved) return false;
          if (res.path) {
            recordRecentFile(res.name || targetDoc.title, res.path);
          }
          recordDocumentSnapshot({
            docId: targetDoc.id,
            filePath: res.path ?? targetDoc.filePath,
            title: res.name || targetDoc.title,
            docKind: 'launch',
            content: targetDoc.content,
            reason: 'manual',
          });
          setDocuments((prev) =>
            prev.map((d) =>
              d.id === targetDoc.id
                ? {
                    ...d,
                    filePath: res.path ?? d.filePath,
                    title: res.name || d.title,
                    isDirty: false,
                    updatedAt: Date.now(),
                  }
                : d
            )
          );
          showToast(
            res.path
              ? `已保存启动台：${res.path}`
              : `已保存启动台：${res.name || targetDoc.title}.launch`
          );
          return true;
        } catch (err) {
          showToast(err instanceof Error ? err.message : '保存启动台配置失败');
          return false;
        }
      }

      if (kind === 'sheet') {
        try {
          const wb = deserializeWorkbookState(targetDoc.content, targetDoc.title);
          const existingExtMatch = targetDoc.filePath?.match(/\.(xlsx|csv|tsv)$/i);
          const saveExt =
            !forceSaveAs && existingExtMatch
              ? existingExtMatch[1].toLowerCase()
              : 'xlsx';
          let bytes: Uint8Array;
          let mimeType: string;
          let description: string;

          if (saveExt === 'csv' || saveExt === 'tsv') {
            const activeSheet =
              wb.sheets[Math.min(wb.activeSheetIndex, wb.sheets.length - 1)] ||
              wb.sheets[0];
            const text = serializeDelimitedRows(
              activeSheet?.rows || [['']],
              saveExt === 'tsv' ? '\t' : ','
            );
            bytes = encodeTextWithEncoding(
              text,
              targetDoc.encoding === 'UTF-8 BOM' ? 'UTF-8 BOM' : 'UTF-8'
            );
            mimeType = saveExt === 'tsv' ? 'text/tab-separated-values' : 'text/csv';
            description =
              saveExt === 'tsv' ? 'TSV 制表符分隔表格 (.tsv)' : 'CSV 逗号分隔表格 (.csv)';
          } else {
            bytes = buildXlsxBytes(wb);
            mimeType =
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
            description = 'Excel 电子表格 (.xlsx)';
          }

          const res = await saveBinaryDocumentToLocal({
            docId: targetDoc.id,
            existingPath: targetDoc.filePath,
            defaultName: targetDoc.title || '新数据表格',
            ext: saveExt,
            mimeType,
            description,
            bytes,
            forceSaveAs,
            defaultDocDir: settings.defaultDocDir,
            onDownloadFallback: (filename, raw) =>
              triggerBinaryDownload(filename, mimeType, raw),
          });
          if (!res.saved) return false;
          if (res.path) {
            recordRecentFile(res.name || targetDoc.title, res.path);
          }
          setDocuments((prev) =>
            prev.map((d) =>
              d.id === targetDoc.id
                ? {
                    ...d,
                    filePath: res.path ?? d.filePath,
                    title: res.name || d.title,
                    isDirty: false,
                    updatedAt: Date.now(),
                  }
                : d
            )
          );
          showToast(
            res.path
              ? `已保存表格：${res.path}`
              : `已保存表格：${res.name || targetDoc.title}.${saveExt}`
          );
          return true;
        } catch (err) {
          showToast(err instanceof Error ? err.message : '保存表格失败');
          return false;
        }
      }

      if (kind === 'docx') {
        try {
          const latestHtml =
            targetDoc.id === activeDoc.id && wordEditorRef.current
              ? wordEditorRef.current.getHtml()
              : targetDoc.content;
          const preserved = await loadDocxPreservedContext(targetDoc.id);
          const docxBytes = buildDocxBytes(latestHtml, targetDoc.title, preserved);
          const res = await saveDocxDocumentToLocal(targetDoc, docxBytes, {
            forceSaveAs,
            defaultDocDir: settings.defaultDocDir,
            onDownloadFallback: (filename, bytes) =>
              triggerBinaryDownload(
                filename,
                'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                bytes
              ),
          });
          if (!res.saved) return false;
          if (res.path) {
            recordRecentFile(res.name || targetDoc.title, res.path);
          }
          recordDocumentSnapshot({
            docId: targetDoc.id,
            filePath: res.path ?? targetDoc.filePath,
            title: res.name || targetDoc.title,
            docKind: 'docx',
            content: latestHtml,
            reason: 'manual',
          });
          setDocuments((prev) =>
            prev.map((d) =>
              d.id === targetDoc.id
                ? {
                    ...d,
                    filePath: res.path ?? d.filePath,
                    title: res.name || d.title,
                    content: latestHtml,
                    isDirty: false,
                    updatedAt: Date.now(),
                  }
                : d
            )
          );
          showToast(
            res.path
              ? `已保存：${res.path}`
              : `已保存：${res.name || targetDoc.title}.docx`
          );
          return true;
        } catch (err) {
          showToast(err instanceof Error ? err.message : '保存 Word 文档失败');
          return false;
        }
      }

      try {
        const { result, migratedPreviewMap } = await saveMarkdownDocumentToLocal(targetDoc, {
          forceSaveAs,
          defaultDocDir: settings.defaultDocDir,
          customImageDir: settings.customImageDir,
          imagePathStyle: settings.imagePathStyle || 'absolute',
          imageAssets,
          onDownloadFallback: (filename, content) =>
            triggerDownload(filename, 'text/markdown;charset=utf-8', content),
        });

        if (!result.saved) return false;

        if (Object.keys(migratedPreviewMap).length > 0) {
          setImageAssets((prev) => ({ ...prev, ...migratedPreviewMap }));
        }

        const savedPath = result.path ?? targetDoc.filePath;
        const savedTitle = result.name || targetDoc.title;
        const savedContent = result.content ?? targetDoc.content;
        if (savedPath) {
          diskBaselineRef.current.set(targetDoc.id, savedContent);
          recordRecentFile(savedTitle, savedPath);
          if (targetDoc.isPinned) {
            setPinnedFiles((prev) =>
              upsertPinnedFile(prev, {
                filePath: savedPath,
                title: savedTitle || '无标题',
                docKind: targetDoc.docKind,
              })
            );
          }
        }
        recordDocumentSnapshot({
          docId: targetDoc.id,
          filePath: savedPath,
          title: savedTitle,
          docKind: 'markdown',
          content: savedContent,
          reason: 'manual',
        });

        setDocuments((prev) =>
          prev.map((d) =>
            d.id === targetDoc.id
              ? {
                  ...d,
                  filePath: savedPath,
                  title: savedTitle,
                  content: savedContent,
                  isDirty: false,
                  updatedAt: Date.now(),
                }
              : d
          )
        );

        showToast(
          result.path ? `已保存：${result.path}` : `已保存：${result.name || targetDoc.title}.md`
        );
        return true;
      } catch (err) {
        showToast(err instanceof Error ? err.message : '保存文件失败');
        return false;
      }
    },
    [
      activeDoc.id,
      documents,
      imageAssets,
      recordRecentFile,
      settings.customImageDir,
      settings.defaultDocDir,
      settings.imagePathStyle,
      showToast,
      triggerDownload,
    ]
  );

  const handleCopyPathString = useCallback(
    async (filePath: string | undefined) => {
      if (!filePath) {
        showToast('该文稿尚未保存到本地磁盘');
        return;
      }
      try {
        await navigator.clipboard.writeText(filePath);
        showToast(`已复制路径：${filePath}`);
      } catch {
        const ta = document.createElement('textarea');
        ta.value = filePath;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        showToast(`已复制路径：${filePath}`);
      }
    },
    [showToast]
  );

  const openDocumentPayloads = useCallback(
    (
      files: Array<OpenedLocalFile & { pin?: boolean }>,
      options?: { activatePrimary?: boolean }
    ): MarkdownDocument | null => {
      if (files.length === 0) return null;
      for (const payload of files) {
        if (payload.path) {
          recordRecentFile(payload.name || '无标题', payload.path);
        }
      }
      const nextDocs = [...documentsRef.current];
      let targetActiveId: string | null = null;
      let lastOpenedDoc: MarkdownDocument | null = null;

      for (const rawPayload of files) {
        const docKind =
          rawPayload.docKind || detectDocKindFromName(rawPayload.path || rawPayload.name);
        let payload: OpenedLocalFile & { pin?: boolean } = { ...rawPayload, docKind };
        let preserved: { preservedEntries: Record<string, Uint8Array> } | undefined;
        let pdfBytes: Uint8Array | undefined;
        let imageBytes: Uint8Array | undefined;
        let imageFile: File | undefined;
        let epubBytes: Uint8Array | undefined;
        let appBytes: Uint8Array | undefined;
        let appFile: File | undefined;
        let dxfBytes: Uint8Array | undefined;

        if (docKind === 'docx' && rawPayload.binaryBytes) {
          const parsed = parseDocxBytes(rawPayload.binaryBytes);
          payload = { ...payload, content: parsed.html };
          preserved = parsed.preserved;
        } else if (docKind === 'pdf' && rawPayload.binaryBytes) {
          payload = { ...payload, content: rawPayload.content || '' };
          pdfBytes = rawPayload.binaryBytes;
        } else if (docKind === 'image') {
          payload = { ...payload, content: '' };
          imageBytes = rawPayload.binaryBytes;
          imageFile = rawPayload.browserFile;
        } else if (docKind === 'epub' && rawPayload.binaryBytes) {
          payload = { ...payload, content: '' };
          epubBytes = rawPayload.binaryBytes;
        } else if (docKind === 'app') {
          payload = { ...payload, content: '' };
          appBytes = rawPayload.binaryBytes;
          appFile = rawPayload.browserFile;
        } else if (docKind === 'dxf' && rawPayload.binaryBytes) {
          payload = { ...payload, content: '' };
          dxfBytes = rawPayload.binaryBytes;
        }

        const isReadOnlyFormat =
          docKind === 'pdf' ||
          docKind === 'image' ||
          docKind === 'epub' ||
          docKind === 'app' ||
          docKind === 'dxf' ||
          docKind === 'har';

        let targetDocId: string | null = null;
        if (payload.path) {
          const normTarget = payload.path.replace(/\\/g, '/').toLowerCase();
          const existingIdx = nextDocs.findIndex(
            (d) =>
              d.filePath &&
              d.filePath.replace(/\\/g, '/').toLowerCase() === normTarget
          );
          if (existingIdx !== -1) {
            const existing = nextDocs[existingIdx];
            targetDocId = existing.id;
            targetActiveId = existing.id;
            if (docKind === 'markdown') {
              diskBaselineRef.current.set(existing.id, payload.content);
            }
            const updatedDoc: MarkdownDocument = {
              ...existing,
              docKind,
              encoding: payload.encoding ?? existing.encoding,
              truncatedBytes: payload.truncatedBytes,
              readOnly: isReadOnlyFormat,
              content:
                !existing.isDirty && existing.content !== payload.content
                  ? payload.content
                  : existing.content,
              isPinned:
                payload.pin ||
                existing.isPinned ||
                isFilePathPinned(pinnedFilesRef.current, payload.path),
            };
            nextDocs[existingIdx] = updatedDoc;
            lastOpenedDoc = updatedDoc;
          }
        }

        if (!targetDocId) {
          targetDocId = `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const newDoc: MarkdownDocument = {
            id: targetDocId,
            title: payload.name || '无标题',
            docKind,
            encoding: payload.encoding,
            truncatedBytes: payload.truncatedBytes,
            readOnly: isReadOnlyFormat,
            content: payload.content,
            filePath: payload.path,
            isDirty: false,
            isPinned:
              Boolean(payload.pin) ||
              isFilePathPinned(pinnedFilesRef.current, payload.path),
            updatedAt: Date.now(),
          };
          if (payload.path && docKind === 'markdown') {
            diskBaselineRef.current.set(newDoc.id, payload.content);
          }
          nextDocs.push(newDoc);
          targetActiveId = newDoc.id;
          lastOpenedDoc = newDoc;
        }
        if (payload.pin && payload.path) {
          setPinnedFiles((prev) =>
            upsertPinnedFile(prev, {
              filePath: payload.path!,
              title: payload.name || '无标题',
              docKind,
            })
          );
        }

        if (payload.browserHandle) {
          bindBrowserFileHandle(targetDocId, payload.browserHandle);
        }
        if (payload.browserRootHandle) {
          bindBrowserDocWorkspaceRoot(
            targetDocId,
            payload.browserRootHandle,
            payload.docRelDir || ''
          );
        }
        if (preserved) {
          void saveDocxPreservedContext(targetDocId, preserved);
        }
        if (imageFile) {
          saveImageFileForDoc(targetDocId, imageFile);
        }
        if (imageBytes) {
          const mime = getMimeTypeFromImageName(payload.path || payload.name);
          void saveImageBytesForDoc(targetDocId, imageBytes, mime);
        }
        if (epubBytes) {
          void saveEpubBytesForDoc(targetDocId, epubBytes);
        }
        if (appFile) {
          saveAppPackageFileForDoc(targetDocId, appFile);
        }
        if (appBytes) {
          void saveAppPackageBytesForDoc(targetDocId, appBytes);
        }
        if (dxfBytes) {
          void saveDxfBytesForDoc(targetDocId, dxfBytes);
        }
        if (pdfBytes) {
          const capturedId = targetDocId;
          const capturedBytes = pdfBytes;
          const capturedTitle = lastOpenedDoc?.title || 'PDF 文档';
          void savePdfBytesForDoc(capturedId, capturedBytes).then(() =>
            extractPdfContent(capturedBytes, capturedTitle)
              .then((extracted) => {
                if (!extracted.plainText) return;
                setDocuments((cur) =>
                  cur.map((d) =>
                    d.id === capturedId && !d.content
                      ? { ...d, content: extracted.plainText }
                      : d
                  )
                );
              })
              .catch(() => {})
          );
        }
      }

      documentsRef.current = nextDocs;
      setDocuments(nextDocs);
      if (targetActiveId && options?.activatePrimary !== false) {
        setActiveDocId(targetActiveId);
      }
      return lastOpenedDoc;
    },
    [recordRecentFile]
  );

  const openDocumentPayload = useCallback(
    (
      payload: OpenedLocalFile & { pin?: boolean },
      options?: { activatePrimary?: boolean }
    ) => {
      return openDocumentPayloads([payload], options);
    },
    [openDocumentPayloads]
  );

  // Open files passed via OS command-line ("打开方式" / "使用 MarkLite 打开") on cold start & hot launch
  useEffect(() => {
    if (!isTauriNativeClient()) return;
    void takePendingOpenFiles().then((files) => {
      if (files.length > 0) {
        openDocumentPayloads(files);
      }
    });
    return subscribeOpenFilesEvent((files) => {
      openDocumentPayloads(files);
    });
  }, [openDocumentPayloads]);

  // Listen for Tray right-click -> "设置" command to jump directly to Settings
  useEffect(() => {
    if (!isTauriNativeClient()) return;
    void takePendingOpenSettingsNative().then((shouldOpen) => {
      if (shouldOpen) {
        setSettingsInitialCategory('about');
        setSettingsOpen(true);
      }
    });
    return subscribeOpenSettingsEvent(() => {
      setSettingsInitialCategory('about');
      setSettingsOpen(true);
    });
  }, []);

  // Native Tauri v2 OS drag-and-drop handler (Tauri intercepts OS file drops before HTML5 onDrop)
  const nativeDropOpenRef = useRef<
    (payload: { paths: string[]; dirs: string[]; x: number; y: number }) => Promise<void>
  >(async () => {});

  useEffect(() => {
    if (!isTauriNativeClient()) return;
    return subscribeNativeDragDropEvent((payload) => {
      if (payload.phase === 'over') {
        setIsDraggingOver(true);
        return;
      }
      if (payload.phase === 'leave') {
        setIsDraggingOver(false);
        return;
      }
      if (payload.phase === 'drop') {
        setIsDraggingOver(false);
        void nativeDropOpenRef.current(payload);
      }
    });
  }, []);

  const mountWorkspaceFolderResult = useCallback(
    (
      res: {
        folderName: string;
        rootPath?: string;
        rootDirHandle?: unknown;
        entries: WorkspaceTreeEntry[];
      },
      viaCompatInput: boolean = false,
      options?: {
        githubSync?: ProjectGitHubSyncConfig;
        targetFolderId?: string;
        silent?: boolean;
      }
    ): string => {
      const nextId = `ws-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const saved = resolveSavedProjectSettingsForFolder({
        id: options?.targetFolderId || nextId,
        folderName: res.folderName,
        rootPath: res.rootPath,
      });
      const resolvedGitHubSync = options?.githubSync ?? saved.githubSync;
      let finalFolderId = options?.targetFolderId || nextId;
      setWorkspaceFolders((prev) => {
        const existingIdx = prev.findIndex(
          (f) =>
            (options?.targetFolderId && f.id === options.targetFolderId) ||
            (res.rootPath && f.rootPath === res.rootPath) ||
            f.folderName === res.folderName
        );
        const existing = existingIdx !== -1 ? prev[existingIdx] : undefined;
        finalFolderId = existing?.id || nextId;
        const nextFolder: WorkspaceFolderState = {
          id: finalFolderId,
          folderName: res.folderName,
          rootPath: res.rootPath,
          rootDirHandle: res.rootDirHandle,
          entries: res.entries,
          allowedFileTypes: existing?.allowedFileTypes ?? saved.allowedFileTypes,
          defaultFileType: existing?.defaultFileType ?? saved.defaultFileType,
          githubSync: resolvedGitHubSync ?? existing?.githubSync,
        };
        if (options?.githubSync) {
          persistProjectSettingsForFolder(nextFolder, {
            allowedFileTypes: nextFolder.allowedFileTypes,
            defaultFileType: nextFolder.defaultFileType,
            githubSync: nextFolder.githubSync,
          });
        }
        if (existingIdx !== -1) {
          const copy = [...prev];
          copy[existingIdx] = nextFolder;
          return copy;
        }
        return [...prev, nextFolder];
      });
      setSidebarOpen(true);
      if (!options?.silent) {
        showToast(
          viaCompatInput
            ? `已载入文件夹：${res.folderName}`
            : `已打开文件夹：${res.folderName}`
        );
      }
      return finalFolderId;
    },
    [showToast]
  );

  const importZipArchiveBytes = useCallback(
    async (zipBytes: Uint8Array, archiveFileName: string) => {
      const extracted = extractFilesFromZipArchive(zipBytes, archiveFileName);
      if (extracted.files.length === 0) {
        showToast('归档压缩包内未找到可识别的文档');
        return;
      }
      const built = buildVirtualWorkspaceFromFileList(
        extracted.files,
        extracted.folderName
      );
      if (!built) {
        showToast('归档压缩包内未找到支持的文档格式');
        return;
      }
      mountWorkspaceFolderResult(built, true);
      const findFirstFile = (items: WorkspaceTreeEntry[]): WorkspaceTreeEntry | null => {
        for (const it of items) {
          if (!it.isDir) return it;
          if (it.children) {
            const sub = findFirstFile(it.children);
            if (sub) return sub;
          }
        }
        return null;
      };
      const firstEntry = findFirstFile(built.entries);
      if (firstEntry) {
        const opened = await openWorkspaceFileHandle(firstEntry);
        if (opened) {
          openDocumentPayload(opened);
        }
      }
    },
    [mountWorkspaceFolderResult, openDocumentPayload, showToast]
  );

  useEffect(() => {
    if (!isTauriNativeClient()) return;
    const mountFolders = async (dirs: string[]) => {
      for (const dir of dirs) {
        try {
          const refreshed = await refreshWorkspaceFolder({ rootPath: dir });
          if (refreshed) {
            mountWorkspaceFolderResult(refreshed, false);
          }
        } catch {
          // ignore unreadable folder
        }
      }
    };
    void takePendingOpenFolders().then((dirs) => {
      if (dirs.length > 0) {
        void mountFolders(dirs);
      }
    });
    return subscribeOpenFoldersEvent((dirs) => {
      void mountFolders(dirs);
    });
  }, [mountWorkspaceFolderResult]);

  useEffect(() => {
    nativeDropOpenRef.current = async ({ paths, dirs, x }) => {
      if (dirs.length > 0) {
        for (const dir of dirs) {
          try {
            const refreshed = await refreshWorkspaceFolder({ rootPath: dir });
            if (refreshed) {
              mountWorkspaceFolderResult(refreshed, false);
            }
          } catch {
            // ignore unreadable folder
          }
        }
      }
      if (paths.length === 0) return;

      const supportedExtRe =
        /\.(md|markdown|txt|docx|xlsx|csv|tsv|epub|ipa|apk|todo|diary|daily|launch|dxf|har|json|ya?ml|toml|ini|log|zip|pdf|png|jpe?g|webp|gif|bmp|svg|ico|avif)$/i;
      const supportedPaths = paths.filter((p) => supportedExtRe.test(p));
      if (supportedPaths.length === 0) {
        showToast(
          tr(
            '暂不支持直接打开该类型的文件',
            'This file type is not supported for direct opening'
          )
        );
        return;
      }

      const hasActiveSplit = Boolean(
        !zenMode &&
          secondaryDocId &&
          documents.some((d) => d.id === secondaryDocId)
      );
      const dropIntoSecondary =
        hasActiveSplit &&
        supportedPaths.length === 1 &&
        typeof window !== 'undefined' &&
        x > window.innerWidth * 0.55;

      let openedCount = 0;
      for (const filePath of supportedPaths) {
        if (isZipBundleFileName(filePath)) {
          const zipBytes = await readLocalBinaryFile(filePath);
          if (zipBytes) {
            const fileName = filePath.split(/[\\/]/).pop() || 'archive.zip';
            await importZipArchiveBytes(zipBytes, fileName);
            openedCount += 1;
          }
          continue;
        }
        const opened = await openDiskFileByPathNative(filePath);
        if (!opened) continue;
        openedCount += 1;
        if (dropIntoSecondary) {
          const doc = openDocumentPayload(opened, { activatePrimary: false });
          if (doc) {
            setSecondaryDocId(doc.id);
            showToast(
              tr(
                `已在右侧对照分栏打开：${doc.title || '无标题'}`,
                `Opened in right split pane: ${doc.title || 'Untitled'}`
              )
            );
          }
        } else {
          openDocumentPayload(opened);
        }
      }

      if (openedCount === 0) {
        showToast(tr('未能读取拖入的文件', 'Failed to read dropped file(s)'));
      }
    };
  }, [
    documents,
    importZipArchiveBytes,
    mountWorkspaceFolderResult,
    openDocumentPayload,
    secondaryDocId,
    showToast,
    tr,
    zenMode,
  ]);

  const handleOpenLocalFile = useCallback(async () => {
    if (!isTauriNativeClient() && !hasBrowserFsAccess()) {
      browserFileInputRef.current?.click();
      return;
    }
    try {
      const res = await openLocalMarkdownViaPicker();
      if (res === 'unsupported-browser') {
        browserFileInputRef.current?.click();
        return;
      }
      if (res) {
        if (
          res.binaryBytes &&
          isZipBundleFileName(res.path || res.name)
        ) {
          await importZipArchiveBytes(res.binaryBytes, res.path || `${res.name}.zip`);
          return;
        }
        openDocumentPayload(res);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '打开文件失败');
    }
  }, [importZipArchiveBytes, openDocumentPayload, showToast]);

  const handlePickWorkspaceFolder = useCallback(async () => {
    if (!isTauriNativeClient() && !hasBrowserDirectoryPicker()) {
      browserDirInputRef.current?.click();
      return;
    }
    try {
      const res = await pickWorkspaceMarkdownFolder();
      if (res) {
        mountWorkspaceFolderResult(res, isVirtualWorkspaceRoot(res.rootDirHandle));
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '打开文件夹失败');
    }
  }, [mountWorkspaceFolderResult, showToast]);

  const handleRefreshWorkspaceFolder = useCallback(
    async (folderId: string, silent: boolean = false) => {
      const folder = workspaceFolders.find((f) => f.id === folderId);
      if (!folder) return;
      const refreshed = await refreshWorkspaceFolder({
        rootPath: folder.rootPath,
        rootDirHandle: folder.rootDirHandle,
      });
      if (!refreshed) return;
      setWorkspaceFolders((prev) =>
        prev.map((f) =>
          f.id === folderId
            ? { ...f, folderName: refreshed.folderName, entries: refreshed.entries }
            : f
        )
      );
      if (!silent) {
        showToast(`已刷新目录：${refreshed.folderName}`);
      }
    },
    [showToast, workspaceFolders]
  );

  // Auto-refresh mounted workspace folders when window regains focus + lightweight 4s Rust dir fingerprint watch
  useEffect(() => {
    if (workspaceFolders.length === 0) return;
    const onFocus = () => {
      for (const f of workspaceFolders) {
        if (f.rootPath || f.rootDirHandle) {
          void handleRefreshWorkspaceFolder(f.id, true);
        }
      }
    };
    window.addEventListener('focus', onFocus);

    let timer: number | null = null;
    if (isTauriNativeClient()) {
      timer = window.setInterval(() => {
        for (const f of workspaceFolders) {
          if (!f.rootPath) continue;
          const folderId = f.id;
          const rootPath = f.rootPath;
          void getWorkspaceDirFingerprint(rootPath).then((fp) => {
            if (!fp) return;
            const prevFp = dirFingerprintRef.current.get(rootPath);
            dirFingerprintRef.current.set(rootPath, fp);
            if (prevFp !== undefined && prevFp !== fp) {
              void handleRefreshWorkspaceFolder(folderId, true);
            }
          });
        }
      }, 4000);
    }

    return () => {
      window.removeEventListener('focus', onFocus);
      if (timer !== null) {
        window.clearInterval(timer);
      }
    };
  }, [handleRefreshWorkspaceFolder, workspaceFolders]);

  const handleCreateFileInFolder = useCallback(
    async (
      folderId: string,
      fileName: string,
      targetDir?: string,
      fileType: CreatableFileTypeId = 'md',
      options?: {
        locationLabel?: string;
        relativeSubDir?: string;
      }
    ) => {
      const folder = workspaceFolders.find((f) => f.id === folderId);
      if (!folder) return;
      const inferredRelSubDir =
        options?.relativeSubDir ??
        (targetDir && folder.rootPath
          ? targetDir
              .replace(/\\/g, '/')
              .replace(
                new RegExp(
                  `^${folder.rootPath
                    .replace(/\\/g, '/')
                    .replace(/\/+$/, '')
                    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/?`,
                  'i'
                ),
                ''
              )
          : targetDir);
      const existingSiblingNames = collectSiblingNamesInTree(
        folder.entries,
        inferredRelSubDir
      );
      try {
        const { opened, entries } = await createWorkspaceMarkdownFile({
          rootPath: folder.rootPath,
          targetDir,
          rootDirHandle: folder.rootDirHandle,
          fileName,
          fileType,
          existingSiblingNames,
        });
        setWorkspaceFolders((prev) =>
          prev.map((f) => (f.id === folderId ? { ...f, entries } : f))
        );
        setRevealFolderTarget({
          nonce: Date.now(),
          folderId,
          relativeSubDir: inferredRelSubDir || undefined,
        });
        openDocumentPayload(opened);
        if (opened.docKind === 'todo' || opened.docKind === 'diary' || opened.docKind === 'daily' || opened.docKind === 'launch') {
          setMode('preview');
        } else if (/\.(json|ya?ml|toml|ini)$/i.test(opened.path || '')) {
          setMode('source');
        }
        const createdBaseName =
          opened.path?.split(/[\\/]/).pop() ||
          `${opened.name}${getCreatableFileTypeOption(fileType).ext}`;
        const label =
          options?.locationLabel ||
          (inferredRelSubDir
            ? `${folder.folderName}/${inferredRelSubDir}`
            : folder.folderName);
        showToast(`已在「${label}」新建：${createdBaseName}`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : '新建文件失败');
      }
    },
    [openDocumentPayload, showToast, workspaceFolders]
  );

  const smartNewFileTarget = useMemo(
    () =>
      resolveSmartNewFileTarget({
        activeDocFilePath: activeDoc.filePath,
        workspaceFolders,
        defaultDocDir: settings.defaultDocDir,
        canWriteDefaultDocDir: isTauriNativeClient(),
      }),
    [activeDoc.filePath, settings.defaultDocDir, workspaceFolders]
  );

  const newFileTargetLabel = useMemo(() => {
    if (smartNewFileTarget.kind === 'workspace-folder') {
      return tr(
        `项目「${smartNewFileTarget.locationLabel}」`,
        `Project "${smartNewFileTarget.locationLabel}"`
      );
    }
    if (smartNewFileTarget.kind === 'default-doc-dir') {
      return tr(
        `默认目录「${smartNewFileTarget.locationLabel}」`,
        `Default Folder "${smartNewFileTarget.locationLabel}"`
      );
    }
    return tr(
      '临时文稿（按 Ctrl+S 保存到本地）',
      'Drafts (Press Ctrl+S to save to disk)'
    );
  }, [smartNewFileTarget, tr]);

  const handleSmartCreateFile = useCallback(
    async (requestedType?: CreatableFileTypeId) => {
      if (smartNewFileTarget.kind === 'workspace-folder') {
        const effectiveType =
          requestedType ??
          resolveDefaultCreatableTypeForFolder(
            smartNewFileTarget.allowedFileTypes,
            smartNewFileTarget.defaultFileType
          );
        await handleCreateFileInFolder(
          smartNewFileTarget.folderId,
          '',
          smartNewFileTarget.targetDir,
          effectiveType,
          {
            locationLabel: smartNewFileTarget.locationLabel,
            relativeSubDir: smartNewFileTarget.relativeSubDir,
          }
        );
        return;
      }

      const effectiveType = requestedType ?? 'md';
      if (smartNewFileTarget.kind === 'default-doc-dir') {
        try {
          const { opened } = await createWorkspaceMarkdownFile({
            rootPath: smartNewFileTarget.dirPath,
            fileName: '',
            fileType: effectiveType,
          });
          openDocumentPayload(opened);
          if (opened.docKind === 'todo' || opened.docKind === 'diary' || opened.docKind === 'daily' || opened.docKind === 'launch') {
            setMode('preview');
          } else if (/\.(json|ya?ml|toml|ini)$/i.test(opened.path || '')) {
            setMode('source');
          }
          const createdBaseName =
            opened.path?.split(/[\\/]/).pop() ||
            `${opened.name}${getCreatableFileTypeOption(effectiveType).ext}`;
          showToast(
            `已在默认目录「${smartNewFileTarget.locationLabel}」新建：${createdBaseName}`
          );
          return;
        } catch {
          // Fall back to in-memory draft if default directory is unreachable
        }
      }

      createDraftDocumentByType(effectiveType);
    },
    [
      createDraftDocumentByType,
      handleCreateFileInFolder,
      openDocumentPayload,
      showToast,
      smartNewFileTarget,
    ]
  );

  const handleCreateDoc = useCallback(() => {
    void handleSmartCreateFile();
  }, [handleSmartCreateFile]);

  const handleCreateWordDoc = useCallback(() => {
    void handleSmartCreateFile('docx');
  }, [handleSmartCreateFile]);

  const handleCreateSheetDoc = useCallback(() => {
    void handleSmartCreateFile('xlsx');
  }, [handleSmartCreateFile]);

  const handleCreateTodoDoc = useCallback(() => {
    void handleSmartCreateFile('todo');
  }, [handleSmartCreateFile]);

  const handleCreateDiaryDoc = useCallback(() => {
    void handleSmartCreateFile('diary');
  }, [handleSmartCreateFile]);

  const handleCreateDailyDoc = useCallback(() => {
    void handleSmartCreateFile('daily');
  }, [handleSmartCreateFile]);

  const handleCreateLaunchDoc = useCallback(() => {
    void handleSmartCreateFile('launch');
  }, [handleSmartCreateFile]);

  const handleCreateDocByType = useCallback(
    (typeId: CreatableFileTypeId) => {
      void handleSmartCreateFile(typeId);
    },
    [handleSmartCreateFile]
  );

  const handleCreateSubfolderInFolder = useCallback(
    async (folderId: string, folderName: string, targetDir?: string) => {
      const folder = workspaceFolders.find((f) => f.id === folderId);
      if (!folder) return;
      try {
        const { entries } = await createWorkspaceSubfolder(
          { rootPath: folder.rootPath, dirHandle: folder.rootDirHandle },
          targetDir,
          folderName
        );
        setWorkspaceFolders((prev) =>
          prev.map((f) => (f.id === folderId ? { ...f, entries } : f))
        );
        showToast(`已新建文件夹：${folderName}`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : '新建文件夹失败');
      }
    },
    [showToast, workspaceFolders]
  );

  const handleTrashWorkspaceFile = useCallback(
    async (folderId: string | undefined, filePath: string, displayName: string) => {
      if (!window.confirm(`确定将「${displayName}」移至系统回收站吗？`)) {
        return;
      }
      try {
        const ok = await trashLocalWorkspaceFile(filePath);
        if (!ok) {
          showToast('当前环境不支持移至回收站');
          return;
        }
        const normDeleted = filePath.replace(/\\/g, '/').toLowerCase();
        setDocuments((prev) => {
          const remaining = prev.filter(
            (d) =>
              !d.filePath ||
              d.filePath.replace(/\\/g, '/').toLowerCase() !== normDeleted
          );
          if (remaining.length === 0) {
            return INITIAL_DOCUMENTS;
          }
          if (!remaining.some((d) => d.id === activeDoc.id)) {
            setActiveDocId(remaining[0].id);
          }
          return remaining;
        });
        setRecentFiles((prev) =>
          prev.filter(
            (r) => r.filePath.replace(/\\/g, '/').toLowerCase() !== normDeleted
          )
        );
        setPinnedFiles((prev) => removePinnedFile(prev, filePath));
        if (folderId) {
          await handleRefreshWorkspaceFolder(folderId, true);
        }
        showToast(`已将「${displayName}」移至回收站`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : '移至回收站失败');
      }
    },
    [activeDoc.id, handleRefreshWorkspaceFolder, showToast]
  );

  const handleMoveWorkspaceFile = useCallback(
    async (folderId: string, sourcePath: string, targetDir: string) => {
      try {
        const nextPath = await moveLocalWorkspaceFile(sourcePath, targetDir);
        const normOld = sourcePath.replace(/\\/g, '/').toLowerCase();
        setDocuments((prev) =>
          prev.map((d) =>
            d.filePath && d.filePath.replace(/\\/g, '/').toLowerCase() === normOld
              ? { ...d, filePath: nextPath }
              : d
          )
        );
        setRecentFiles((prev) =>
          prev.map((r) =>
            r.filePath.replace(/\\/g, '/').toLowerCase() === normOld
              ? { ...r, filePath: nextPath }
              : r
          )
        );
        setPinnedFiles((prev) => renamePinnedFile(prev, sourcePath, nextPath));
        await handleRefreshWorkspaceFolder(folderId, true);
        showToast('文件已移动');
      } catch (err) {
        showToast(err instanceof Error ? err.message : '移动文件失败');
      }
    },
    [handleRefreshWorkspaceFolder, showToast]
  );

  const handleCloseWorkspaceFolder = useCallback((folderId: string) => {
    setWorkspaceFolders((prev) => prev.filter((f) => f.id !== folderId));
  }, []);

  // Session-only GitHub PAT (never persisted to localStorage, IndexedDB, or .git/config)
  const [githubSyncToken, setGithubSyncToken] = useState<string>('');

  const handleUpdateProjectSettings = useCallback(
    (folderId: string, payload: ProjectSettingsUpdatePayload) => {
      const normalizedAllowed = normalizeAllowedFileTypes(payload.allowedFileTypes);
      const normalizedDefault = normalizeDefaultFileType(payload.defaultFileType);
      const normalizedSync = normalizeProjectGitHubSync(payload.githubSync);
      setWorkspaceFolders((prev) =>
        prev.map((folder) => {
          if (folder.id !== folderId) return folder;
          persistProjectSettingsForFolder(folder, {
            allowedFileTypes: normalizedAllowed,
            defaultFileType: normalizedDefault,
            githubSync: normalizedSync,
          });
          return {
            ...folder,
            allowedFileTypes: normalizedAllowed,
            defaultFileType: normalizedDefault,
            githubSync: normalizedSync,
          };
        })
      );
      const hints: string[] = [];
      if (normalizedDefault) {
        hints.push(`默认格式 .${normalizedDefault}`);
      }
      if (normalizedAllowed) {
        hints.push(`展示 ${normalizedAllowed.length} 类文件`);
      }
      showToast(
        hints.length > 0
          ? `已保存项目设置（${hints.join(' · ')}）`
          : '已恢复项目默认设置'
      );
    },
    [showToast]
  );

  const handlePullGitHubRepo = useCallback(
    async (req: GitHubPullRequest): Promise<GitHubSyncActionResult> => {
      const parsed = parseGitHubRepoInput(req.repoInput);
      if (!parsed) {
        throw new Error(
          '请输入有效的 GitHub 仓库地址（例如 owner/repo 或 https://github.com/owner/repo）'
        );
      }
      const cleanToken = (req.token ?? githubSyncToken).trim() || undefined;
      if (req.mode === 'git-clone' && isTauriNativeClient()) {
        if (!req.parentDir?.trim()) {
          throw new Error('请先选择克隆到本地的保存目录');
        }
        const cloned = await runWorkspaceGitClone({
          remoteUrl: parsed.cloneUrl,
          parentDir: req.parentDir.trim(),
          folderName: req.folderName?.trim() || parsed.repo,
          branch: req.branch?.trim() || undefined,
          token: cleanToken,
        });
        const refreshed = await refreshWorkspaceFolder({ rootPath: cloned.localPath });
        if (!refreshed) {
          throw new Error('仓库克隆完成，但读取本地目录失败');
        }
        const syncCfg: ProjectGitHubSyncConfig = {
          repo: parsed.fullName,
          branch: cloned.branch || req.branch?.trim() || 'main',
          mode: 'local-git',
          lastSyncedAt: Date.now(),
        };
        const mountedId = mountWorkspaceFolderResult(refreshed, false, {
          githubSync: syncCfg,
          targetFolderId: req.targetFolderId,
          silent: true,
        });
        const msg = `已克隆 ${parsed.fullName}（${syncCfg.branch}）并挂载到工作区`;
        showToast(msg);
        return {
          ok: true,
          message: msg,
          repo: parsed.fullName,
          branch: syncCfg.branch,
          htmlUrl: parsed.htmlUrl,
          folderId: mountedId,
        };
      }

      const pulled = await fetchGitHubRepoFiles({
        owner: parsed.owner,
        repo: parsed.repo,
        branch: req.branch?.trim() || undefined,
        token: cleanToken,
      });
      const folderName = req.folderName?.trim() || parsed.repo;
      const virtualFiles = buildVirtualFilesFromGitHubPull(folderName, pulled.files);
      const built = buildVirtualWorkspaceFromFileList(virtualFiles, folderName);
      if (!built) {
        throw new Error('未能构建同步工作区');
      }
      const syncCfg: ProjectGitHubSyncConfig = {
        repo: parsed.fullName,
        branch: pulled.branch,
        mode: 'github-api',
        lastSyncedAt: Date.now(),
      };
      const mountedId = mountWorkspaceFolderResult(built, true, {
        githubSync: syncCfg,
        targetFolderId: req.targetFolderId,
        silent: true,
      });

      // Auto-open README or first readable pulled document for immediate feedback
      const findFirstOpenable = (
        entries: readonly WorkspaceTreeEntry[]
      ): WorkspaceTreeEntry | null => {
        for (const entry of entries) {
          if (!entry.isDir && /^readme\.md$/i.test(entry.name)) {
            return entry;
          }
        }
        for (const entry of entries) {
          if (!entry.isDir) return entry;
          if (entry.isDir && entry.children) {
            const nested = findFirstOpenable(entry.children);
            if (nested) return nested;
          }
        }
        return null;
      };
      const firstEntry = findFirstOpenable(built.entries);
      if (firstEntry) {
        try {
          const opened = await openWorkspaceFileHandle(firstEntry);
          if (opened) {
            openDocumentPayload(opened);
          }
        } catch {
          // Non-fatal if auto-open fails
        }
      }

      const msg = `已从 ${parsed.fullName}（${pulled.branch}）拉取 ${pulled.files.length} 个文件并挂载到侧边栏`;
      showToast(msg);
      return {
        ok: true,
        message: msg,
        repo: parsed.fullName,
        branch: pulled.branch,
        htmlUrl: parsed.htmlUrl,
        folderId: mountedId,
      };
    },
    [githubSyncToken, mountWorkspaceFolderResult, openDocumentPayload, showToast]
  );

  const handleInitAndCreateGitHubRepo = useCallback(
    async (req: GitHubInitCreateRequest): Promise<GitHubSyncActionResult> => {
      const cleanToken = (req.token || githubSyncToken).trim();
      if (!cleanToken) {
        throw new Error('创建 GitHub 仓库需要填写具备 repo 权限的 GitHub Token');
      }
      const targetFolder =
        req.folderId === '__open_docs__'
          ? null
          : workspaceFolders.find((f) => f.id === req.folderId) || null;

      const created = await createGitHubRepository({
        token: cleanToken,
        name: req.repoName,
        description: req.description,
        isPrivate: req.isPrivate,
        autoInit: false,
      });
      const branch = req.branch.trim() || created.defaultBranch || 'main';

      if (req.useLocalGit && isTauriNativeClient() && targetFolder?.rootPath) {
        const initRes = await runWorkspaceGitInitAndLink({
          repoDir: targetFolder.rootPath,
          remoteUrl: created.cloneUrl,
          branch,
          commitMessage: 'chore(marklite): initial sync',
          token: cleanToken,
          pushNow: true,
        });
        const syncCfg: ProjectGitHubSyncConfig = {
          repo: created.fullName,
          branch: initRes.branch || branch,
          mode: 'local-git',
          lastSyncedAt: Date.now(),
        };
        setWorkspaceFolders((prev) =>
          prev.map((f) => {
            if (f.id !== targetFolder.id) return f;
            persistProjectSettingsForFolder(f, {
              allowedFileTypes: f.allowedFileTypes,
              defaultFileType: f.defaultFileType,
              githubSync: syncCfg,
            });
            return { ...f, githubSync: syncCfg };
          })
        );
        await handleRefreshWorkspaceFolder(targetFolder.id, true);
        const msg = `已创建 GitHub 仓库 ${created.fullName} 并通过本地 Git 推送至 ${syncCfg.branch}`;
        showToast(msg);
        return {
          ok: true,
          message: msg,
          repo: created.fullName,
          branch: syncCfg.branch,
          htmlUrl: created.htmlUrl,
          folderId: targetFolder.id,
        };
      }

      const uploadFiles = await collectUploadFilesFromWorkspaceFolder(
        targetFolder,
        documents
      );
      const pushed = await pushFilesToGitHubRepo({
        owner: created.owner,
        repo: created.repo,
        branch,
        token: cleanToken,
        files: uploadFiles,
        commitMessage: 'chore(marklite): initial sync',
      });
      const syncCfg: ProjectGitHubSyncConfig = {
        repo: created.fullName,
        branch: pushed.branch,
        mode: 'github-api',
        lastSyncedAt: Date.now(),
      };
      let linkedFolderId = targetFolder?.id;
      if (targetFolder) {
        setWorkspaceFolders((prev) =>
          prev.map((f) => {
            if (f.id !== targetFolder.id) return f;
            persistProjectSettingsForFolder(f, {
              allowedFileTypes: f.allowedFileTypes,
              defaultFileType: f.defaultFileType,
              githubSync: syncCfg,
            });
            return { ...f, githubSync: syncCfg };
          })
        );
      } else {
        const virtualFiles = buildVirtualFilesFromGitHubPull(
          created.repo,
          uploadFiles.map((f) => ({
            relativePath: f.relativePath,
            name: f.relativePath.split('/').pop() || f.relativePath,
            bytes: f.bytes,
            isBinary: isSyncableRepoPath(f.relativePath).isBinary,
            sha: '',
          }))
        );
        const built = buildVirtualWorkspaceFromFileList(virtualFiles, created.repo);
        if (built) {
          linkedFolderId = mountWorkspaceFolderResult(built, true, {
            githubSync: syncCfg,
            silent: true,
          });
        }
      }

      const msg = `已创建 GitHub 仓库 ${created.fullName} 并推送 ${pushed.uploadedCount} 个文件`;
      showToast(msg);
      return {
        ok: true,
        message: msg,
        repo: created.fullName,
        branch: pushed.branch,
        htmlUrl: created.htmlUrl,
        folderId: linkedFolderId,
      };
    },
    [
      documents,
      githubSyncToken,
      handleRefreshWorkspaceFolder,
      mountWorkspaceFolderResult,
      showToast,
      workspaceFolders,
    ]
  );

  const handleSyncProjectWithGitHub = useCallback(
    async (req: GitHubProjectSyncRequest): Promise<GitHubSyncActionResult> => {
      const folder = workspaceFolders.find((f) => f.id === req.folderId);
      if (!folder) {
        throw new Error('未找到对应的工作区项目');
      }
      const cleanToken = (req.token ?? githubSyncToken).trim() || undefined;
      const rawRepo = (req.repoInput || folder.githubSync?.repo || '').trim();
      const parsed = rawRepo ? parseGitHubRepoInput(rawRepo) : null;
      const branch = (req.branch || folder.githubSync?.branch || 'main').trim() || 'main';

      if (req.useLocalGit && isTauriNativeClient() && folder.rootPath) {
        const resolvedRemoteUrl = parsed ? parsed.cloneUrl : rawRepo || undefined;
        const persistLocalGitSync = (nextBranch: string, nextRepoDisplay?: string) => {
          const repoLabel = parsed?.fullName || nextRepoDisplay || folder.githubSync?.repo;
          if (!repoLabel) return;
          const syncCfg: ProjectGitHubSyncConfig = {
            repo: repoLabel,
            branch: nextBranch || branch,
            mode: 'local-git',
            lastSyncedAt: Date.now(),
          };
          setWorkspaceFolders((prev) =>
            prev.map((f) => {
              if (f.id !== folder.id) return f;
              persistProjectSettingsForFolder(f, {
                allowedFileTypes: f.allowedFileTypes,
                defaultFileType: f.defaultFileType,
                githubSync: syncCfg,
              });
              return { ...f, githubSync: syncCfg };
            })
          );
        };

        if (req.action === 'init-local-git') {
          const initRes = await runWorkspaceGitInitAndLink({
            repoDir: folder.rootPath,
            remoteUrl: resolvedRemoteUrl,
            branch,
            commitMessage: req.commitMessage || 'chore(marklite): initial sync',
            token: cleanToken,
            pushNow: Boolean(resolvedRemoteUrl),
          });
          persistLocalGitSync(initRes.branch || branch, initRes.remoteUrl);
          await handleRefreshWorkspaceFolder(folder.id, true);
          showToast(initRes.message);
          return {
            ok: true,
            message: initRes.message,
            repo: parsed?.fullName || initRes.remoteUrl,
            branch: initRes.branch,
            folderId: folder.id,
            backupPath: initRes.backupPath,
            conflictFiles: initRes.conflictFiles,
          };
        }

        if (req.action === 'pull') {
          const pullRes = await runWorkspaceGitPull({
            repoDir: folder.rootPath,
            branch: req.branch?.trim() || undefined,
            token: cleanToken,
            remoteUrl: resolvedRemoteUrl,
          });
          persistLocalGitSync(branch);
          await handleRefreshWorkspaceFolder(folder.id, true);
          showToast(pullRes.message);
          return {
            ok: true,
            message: pullRes.message,
            repo: parsed?.fullName || folder.githubSync?.repo,
            branch,
            folderId: folder.id,
            backupPath: pullRes.backupPath,
            conflictFiles: pullRes.conflictFiles,
          };
        }

        const syncRes = await runWorkspaceGitQuickSync({
          repoDir: folder.rootPath,
          commitMessage: req.commitMessage,
          token: cleanToken,
          remoteUrl: resolvedRemoteUrl,
          branch,
        });
        persistLocalGitSync(branch);
        await handleRefreshWorkspaceFolder(folder.id, true);
        showToast(syncRes.message);
        return {
          ok: true,
          message: syncRes.message,
          repo: parsed?.fullName || folder.githubSync?.repo,
          branch,
          folderId: folder.id,
          backupPath: syncRes.backupPath,
          conflictFiles: syncRes.conflictFiles,
        };
      }

      // GitHub REST API mode (Browser or Desktop API mode)
      if (!parsed) {
        throw new Error('请先填写关联的 GitHub 仓库（owner/repo 或完整链接）');
      }

      if (req.action === 'pull') {
        return await handlePullGitHubRepo({
          repoInput: parsed.fullName,
          branch,
          token: cleanToken,
          mode: 'api',
          folderName: folder.folderName,
          targetFolderId: folder.id,
        });
      }

      if (!cleanToken) {
        throw new Error('通过 GitHub API 推送需要填写具备 repo 权限的 GitHub Token');
      }
      const uploadFiles = await collectUploadFilesFromWorkspaceFolder(folder, documents);
      const pushed = await pushFilesToGitHubRepo({
        owner: parsed.owner,
        repo: parsed.repo,
        branch,
        token: cleanToken,
        files: uploadFiles,
        commitMessage: req.commitMessage?.trim() || 'chore(marklite): sync notes',
      });
      const syncCfg: ProjectGitHubSyncConfig = {
        repo: parsed.fullName,
        branch: pushed.branch,
        mode: 'github-api',
        lastSyncedAt: Date.now(),
      };
      setWorkspaceFolders((prev) =>
        prev.map((f) => {
          if (f.id !== folder.id) return f;
          persistProjectSettingsForFolder(f, {
            allowedFileTypes: f.allowedFileTypes,
            defaultFileType: f.defaultFileType,
            githubSync: syncCfg,
          });
          return { ...f, githubSync: syncCfg };
        })
      );
      const msg = `已推送 ${pushed.uploadedCount} 个文件到 ${parsed.fullName}（${pushed.branch}）`;
      showToast(msg);
      return {
        ok: true,
        message: redactSecretFromText(msg, cleanToken),
        repo: parsed.fullName,
        branch: pushed.branch,
        htmlUrl: parsed.htmlUrl,
        folderId: folder.id,
      };
    },
    [
      documents,
      githubSyncToken,
      handlePullGitHubRepo,
      handleRefreshWorkspaceFolder,
      showToast,
      workspaceFolders,
    ]
  );

  const searchVisibleWorkspaceFolders = useMemo<WorkspaceFolderState[]>(
    () =>
      workspaceFolders.map((folder) => ({
        ...folder,
        entries: filterTreeByProjectAllowedTypes(
          folder.entries,
          folder.allowedFileTypes
        ),
      })),
    [workspaceFolders]
  );

  const handleTogglePinDoc = useCallback((docId: string) => {
    const target = documentsRef.current.find((d) => d.id === docId);
    if (!target) return;
    const nextPinned = !target.isPinned;
    setDocuments((prev) =>
      prev.map((d) => (d.id === docId ? { ...d, isPinned: nextPinned } : d))
    );
    if (target.filePath?.trim()) {
      setPinnedFiles((prev) =>
        nextPinned
          ? upsertPinnedFile(prev, {
              filePath: target.filePath!,
              title: target.title || '无标题',
              docKind: target.docKind,
            })
          : removePinnedFile(prev, target.filePath!)
      );
    }
  }, []);

  const handleTogglePinFilePath = useCallback(
    (filePath: string, title?: string, docKind?: DocKind) => {
      const trimmed = filePath.trim();
      if (!trimmed) return;
      const norm = trimmed.replace(/\\/g, '/').toLowerCase();
      const currentlyPinned = isFilePathPinned(pinnedFilesRef.current, trimmed);
      const nextPinned = !currentlyPinned;
      setPinnedFiles((prev) =>
        nextPinned
          ? upsertPinnedFile(prev, {
              filePath: trimmed,
              title: title || trimmed.split(/[\\/]/).pop() || '无标题',
              docKind,
            })
          : removePinnedFile(prev, trimmed)
      );
      setDocuments((prev) =>
        prev.map((d) =>
          d.filePath && d.filePath.replace(/\\/g, '/').toLowerCase() === norm
            ? { ...d, isPinned: nextPinned }
            : d
        )
      );
    },
    []
  );

  const handleOpenWorkspaceEntry = useCallback(
    async (
      entry: WorkspaceTreeEntry,
      options?: {
        pin?: boolean;
        action?: 'export-html' | 'print-pdf' | 'copy-rich';
      }
    ) => {
      if (entry.isDir || (!entry.handle && !entry.fullPath)) return;

      // Fast-path: if this workspace file is already open in `documents`, switch to it
      // synchronously in 0ms on the first click without waiting for async disk/handle I/O!
      const candidatePath = entry.fullPath || entry.relativePath;
      if (candidatePath) {
        const normTarget = candidatePath.replace(/\\/g, '/').toLowerCase();
        const existing = documentsRef.current.find(
          (d) => d.filePath && d.filePath.replace(/\\/g, '/').toLowerCase() === normTarget
        );
        if (existing) {
          const prevActiveId = activeDocIdRef.current;
          if (existing.id !== prevActiveId) {
            void handleAutoSaveDoc(prevActiveId, { quiet: true });
          }
          setActiveDocId(existing.id);
          if (existing.filePath) {
            recordRecentFile(existing.title || entry.name, existing.filePath);
          }
          if (options?.pin && !existing.isPinned) {
            handleTogglePinDoc(existing.id);
          }
          if (options?.action === 'export-html') {
            await handleExportHtml(existing);
          } else if (options?.action === 'copy-rich') {
            await handleCopyRichText(existing);
          } else if (options?.action === 'print-pdf') {
            window.setTimeout(() => window.print(), 100);
          }
          return;
        }
      }

      try {
        const prevActiveId = activeDocIdRef.current;
        void handleAutoSaveDoc(prevActiveId, { quiet: true });
        const opened = await openWorkspaceFileHandle(entry);
        if (!opened) return;
        const targetDoc = openDocumentPayload({
          ...opened,
          pin: options?.pin,
        });
        if (options?.action === 'export-html') {
          await handleExportHtml({
            id: targetDoc?.id || 'temp',
            title: opened.name,
            content: opened.content,
            filePath: opened.path,
            updatedAt: Date.now(),
          });
        } else if (options?.action === 'copy-rich') {
          await handleCopyRichText({
            id: targetDoc?.id || 'temp',
            title: opened.name,
            content: opened.content,
            filePath: opened.path,
            updatedAt: Date.now(),
          });
        } else if (options?.action === 'print-pdf') {
          window.setTimeout(() => window.print(), 100);
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : '打开文稿失败');
      }
    },
    [
      handleAutoSaveDoc,
      handleCopyRichText,
      handleExportHtml,
      handleTogglePinDoc,
      openDocumentPayload,
      recordRecentFile,
      showToast,
    ]
  );

  const handleOpenRecentFile = useCallback(
    async (
      entry: RecentFileEntry,
      options?: {
        pin?: boolean;
        action?: 'export-html' | 'print-pdf' | 'copy-rich';
      }
    ) => {
      const normEntry = entry.filePath.replace(/\\/g, '/').toLowerCase();
      const existing = documents.find(
        (d) => d.filePath && d.filePath.replace(/\\/g, '/').toLowerCase() === normEntry
      );
      if (existing) {
        setActiveDocId(existing.id);
        if (options?.pin && !existing.isPinned) {
          handleTogglePinDoc(existing.id);
        }
        if (options?.action === 'export-html') {
          await handleExportHtml(existing);
        } else if (options?.action === 'copy-rich') {
          await handleCopyRichText(existing);
        } else if (options?.action === 'print-pdf') {
          window.setTimeout(() => window.print(), 100);
        }
        return;
      }

      if (!isTauriNativeClient()) {
        // Also try locating matching file entry inside currently authorized workspaceFolders
        const findEntry = (items: WorkspaceTreeEntry[]): WorkspaceTreeEntry | null => {
          for (const it of items) {
            if (it.isDir && it.children) {
              const found = findEntry(it.children);
              if (found) return found;
            } else if (!it.isDir) {
              const p = (it.fullPath || it.relativePath).replace(/\\/g, '/').toLowerCase();
              if (p === normEntry) return it;
            }
          }
          return null;
        };
        for (const folder of workspaceFolders) {
          const hit = findEntry(folder.entries);
          if (hit) {
            await handleOpenWorkspaceEntry(hit, options);
            return;
          }
        }
        showToast('网页模式下请从菜单「打开文件」或所属项目文件夹重新授权访问');
        return;
      }

      const kind = detectDocKindFromName(entry.filePath);
      if (kind === 'app') {
        const size = await getLocalFileSizeNative(entry.filePath);
        if (size === null) {
          showToast(`未找到文件：${entry.filePath}`);
          return;
        }
        openDocumentPayload({
          path: entry.filePath,
          name: entry.title || stripDocExtension(entry.filePath),
          content: '',
          docKind: 'app',
          pin: options?.pin,
        });
        return;
      }
      if (
        kind === 'docx' ||
        kind === 'pdf' ||
        kind === 'image' ||
        kind === 'epub' ||
        kind === 'dxf' ||
        kind === 'har' ||
        kind === 'sheet'
      ) {
        const binaryBytes = await readLocalBinaryFile(entry.filePath);
        if (!binaryBytes) {
          showToast(`未找到文件：${entry.filePath}`);
          return;
        }
        openDocumentPayload(
          {
            ...decodeOpenedFileFromBytes(entry.filePath, binaryBytes, entry.title),
            pin: options?.pin,
          }
        );
        return;
      }

      const content = await readLocalFileContent(entry.filePath);
      if (content === null) {
        showToast(`未找到文件：${entry.filePath}`);
        return;
      }
      const doc = openDocumentPayload({
        path: entry.filePath,
        name: entry.title,
        content,
        pin: options?.pin,
      });
      if (options?.action === 'export-html') {
        await handleExportHtml({
          id: doc?.id || 'temp',
          title: entry.title,
          content,
          filePath: entry.filePath,
          updatedAt: Date.now(),
        });
      } else if (options?.action === 'copy-rich') {
        await handleCopyRichText({
          id: doc?.id || 'temp',
          title: entry.title,
          content,
          filePath: entry.filePath,
          updatedAt: Date.now(),
        });
      } else if (options?.action === 'print-pdf') {
        window.setTimeout(() => window.print(), 100);
      }
    },
    [
      documents,
      handleCopyRichText,
      handleExportHtml,
      handleOpenWorkspaceEntry,
      handleTogglePinDoc,
      openDocumentPayload,
      showToast,
      workspaceFolders,
    ]
  );

  const handleDropSidebarPayload = useCallback(
    async (payload: SidebarDragOpenPayload, zone: ViewportDropZone) => {
      const activateInZone = (targetDoc: MarkdownDocument | null) => {
        if (!targetDoc) return;
        if (zone === 'secondary') {
          setSecondaryDocId(targetDoc.id);
          showToast(
            tr(
              `已在右侧对照分栏打开：${targetDoc.title || '无标题'}`,
              `Opened in side-by-side split pane: ${targetDoc.title || 'Untitled'}`
            )
          );
        } else {
          if (targetDoc.id !== activeDoc.id) {
            void handleAutoSaveDoc(activeDoc.id);
          }
          setActiveDocId(targetDoc.id);
        }
      };

      if (payload.kind === 'open-doc') {
        const existing =
          documentsRef.current.find((d) => d.id === payload.docId) || null;
        activateInZone(existing);
        return;
      }

      if (payload.kind === 'workspace-entry') {
        const liveEntry = findWorkspaceEntryInFolders(workspaceFolders, payload);
        if (
          !liveEntry ||
          liveEntry.isDir ||
          (!liveEntry.handle && !liveEntry.fullPath)
        ) {
          return;
        }
        try {
          const opened = await openWorkspaceFileHandle(liveEntry);
          if (!opened) return;
          const openedDoc = openDocumentPayload(opened, {
            activatePrimary: zone === 'primary',
          });
          activateInZone(openedDoc);
        } catch (err) {
          showToast(
            err instanceof Error ? err.message : tr('打开文稿失败', 'Failed to open document')
          );
        }
        return;
      }

      if (payload.kind === 'recent-file') {
        const normEntry = payload.filePath.replace(/\\/g, '/').toLowerCase();
        const existing = documentsRef.current.find(
          (d) =>
            d.filePath &&
            d.filePath.replace(/\\/g, '/').toLowerCase() === normEntry
        );
        if (existing) {
          activateInZone(existing);
          return;
        }
        if (zone === 'primary') {
          await handleOpenRecentFile({
            filePath: payload.filePath,
            title: payload.title,
            openedAt: Date.now(),
          });
          return;
        }
        const findEntry = (
          items: WorkspaceTreeEntry[]
        ): WorkspaceTreeEntry | null => {
          for (const it of items) {
            if (it.isDir && it.children) {
              const found = findEntry(it.children);
              if (found) return found;
            } else if (!it.isDir) {
              const p = (it.fullPath || it.relativePath)
                .replace(/\\/g, '/')
                .toLowerCase();
              if (p === normEntry) return it;
            }
          }
          return null;
        };
        for (const folder of workspaceFolders) {
          const hit = findEntry(folder.entries);
          if (hit) {
            const opened = await openWorkspaceFileHandle(hit);
            if (opened) {
              const openedDoc = openDocumentPayload(opened, {
                activatePrimary: false,
              });
              activateInZone(openedDoc);
            }
            return;
          }
        }
        if (!isTauriNativeClient()) {
          showToast(
            tr(
              '网页模式下请从所属项目文件夹或「打开文件」重新授权访问',
              'In web mode, reopen the file from its project folder or Open File'
            )
          );
          return;
        }
        const kind = detectDocKindFromName(payload.filePath);
        if (kind === 'app') {
          const size = await getLocalFileSizeNative(payload.filePath);
          if (size === null) {
            showToast(tr(`未找到文件：${payload.filePath}`, `File not found: ${payload.filePath}`));
            return;
          }
          const openedDoc = openDocumentPayload(
            {
              path: payload.filePath,
              name: payload.title || stripDocExtension(payload.filePath),
              content: '',
              docKind: 'app',
            },
            { activatePrimary: false }
          );
          activateInZone(openedDoc);
          return;
        }
        if (
          kind === 'docx' ||
          kind === 'pdf' ||
          kind === 'image' ||
          kind === 'epub' ||
          kind === 'dxf' ||
          kind === 'sheet'
        ) {
          const binaryBytes = await readLocalBinaryFile(payload.filePath);
          if (!binaryBytes) {
            showToast(tr(`未找到文件：${payload.filePath}`, `File not found: ${payload.filePath}`));
            return;
          }
          const openedDoc = openDocumentPayload(
            decodeOpenedFileFromBytes(
              payload.filePath,
              binaryBytes,
              payload.title
            ),
            { activatePrimary: false }
          );
          activateInZone(openedDoc);
          return;
        }
        const content = await readLocalFileContent(payload.filePath);
        if (content === null) {
          showToast(tr(`未找到文件：${payload.filePath}`, `File not found: ${payload.filePath}`));
          return;
        }
        const openedDoc = openDocumentPayload(
          {
            path: payload.filePath,
            name: payload.title || stripDocExtension(payload.filePath),
            content,
          },
          { activatePrimary: false }
        );
        activateInZone(openedDoc);
      }
    },
    [
      activeDoc.id,
      handleAutoSaveDoc,
      handleOpenRecentFile,
      openDocumentPayload,
      showToast,
      tr,
      workspaceFolders,
    ]
  );

  const pointerDropContextRef = useRef({
    hasActiveSplit: false,
    onDrop: handleDropSidebarPayload,
    onMoveFile: handleMoveWorkspaceFile,
  });
  pointerDropContextRef.current = {
    hasActiveSplit: Boolean(
      !zenMode &&
        secondaryDocId &&
        documents.some((d) => d.id === secondaryDocId)
    ),
    onDrop: handleDropSidebarPayload,
    onMoveFile: handleMoveWorkspaceFile,
  };

  useEffect(() => {
    const unregister = registerSidebarPointerDropHandlers({
      getHasSecondarySplit: () => pointerDropContextRef.current.hasActiveSplit,
      onDropPayload: (payload, zone) => {
        void pointerDropContextRef.current.onDrop(payload, zone);
      },
      onMoveFileToDir: (folderId, sourcePath, targetDir) => {
        void pointerDropContextRef.current.onMoveFile(
          folderId,
          sourcePath,
          targetDir
        );
      },
    });
    const clearStaleHtmlDragZone = () => {
      setViewportDropZone(null);
      setActiveSidebarDragPayload(null);
    };
    window.addEventListener('dragend', clearStaleHtmlDragZone, true);
    return () => {
      unregister();
      window.removeEventListener('dragend', clearStaleHtmlDragZone, true);
    };
  }, []);

  const handleOpenRelativeDoc = useCallback(
    async (href: string) => {
      // Wiki-style internal link [[Target]] or cross-format [[file.pdf#p5]] / [[sheet.xlsx#Sheet1!B4]]
      if (href.startsWith('#wikilink:')) {
        const rawTarget = decodeURIComponent(href.slice('#wikilink:'.length)).trim();
        if (!rawTarget) return;
        const parsedLink = parseCrossFormatWikiLink(rawTarget);
        const target = parsedLink?.targetName || rawTarget;
        const targetLower = target.toLowerCase();
        const targetStemLower = stripDocExtension(target).toLowerCase();
        const openMatch = documents.find((d) => {
          const tLower = (d.title || '').trim().toLowerCase();
          const baseNameLower = d.filePath
            ? (d.filePath.split(/[\\/]/).pop() || '').toLowerCase()
            : '';
          const stemLower = baseNameLower ? stripDocExtension(baseNameLower).toLowerCase() : '';
          return (
            tLower === targetLower ||
            tLower === targetStemLower ||
            baseNameLower === targetLower ||
            stemLower === targetLower ||
            stemLower === targetStemLower
          );
        });
        if (openMatch) {
          const isCrossFormatTarget =
            parsedLink &&
            parsedLink.docKind !== 'markdown' &&
            openMatch.id !== activeDoc.id;
          if (isCrossFormatTarget) {
            setSecondaryDocId(openMatch.id);
            const anchorHint =
              parsedLink.anchorType === 'pdf-page' && parsedLink.pdfPage
                ? `（第 ${parsedLink.pdfPage} 页）`
                : parsedLink.anchorType === 'sheet-cell' && parsedLink.cellRef
                  ? `（${parsedLink.sheetName ? `${parsedLink.sheetName}!` : ''}${parsedLink.cellRef}）`
                  : parsedLink.anchorType === 'epub-chapter' && parsedLink.epubChapter
                    ? `（第 ${parsedLink.epubChapter} 章）`
                    : '';
            showToast(`已在对照分栏打开「${openMatch.title || target}」${anchorHint}`);
          } else {
            setActiveDocId(openMatch.id);
          }
          return;
        }

        // Search across mounted workspace folders for matching file name or stem
        const findEntry = (list: WorkspaceTreeEntry[]): WorkspaceTreeEntry | null => {
          for (const item of list) {
            if (item.isDir && item.children) {
              const found = findEntry(item.children);
              if (found) return found;
            } else if (!item.isDir) {
              const nLower = item.name.toLowerCase();
              const sLower = stripDocExtension(item.name).toLowerCase();
              if (nLower === targetLower || sLower === targetLower || sLower === targetStemLower) {
                return item;
              }
            }
          }
          return null;
        };
        for (const folder of workspaceFolders) {
          const entry = findEntry(folder.entries);
          if (entry) {
            await handleOpenWorkspaceEntry(entry);
            return;
          }
        }

        // Create a fresh linked draft with the wiki target title (Markdown only)
        if (!parsedLink || parsedLink.docKind === 'markdown') {
          const newDoc: MarkdownDocument = {
            id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            title: target,
            docKind: 'markdown',
            content: `# ${target}\n\n`,
            updatedAt: Date.now(),
            isDirty: true,
          };
          setDocuments((prev) => [newDoc, ...prev]);
          setActiveDocId(newDoc.id);
          showToast(`已新建双链文档「${target}」`);
        } else {
          showToast(`未找到引用文件「${target}」，请先在侧栏打开对应文件`);
        }
        return;
      }

      if (!isTauriNativeClient()) {
        if (activeDoc.filePath && workspaceFolders.length > 0) {
          const resolvedRel = resolveRelativeMarkdownPath(activeDoc.filePath, href);
          if (resolvedRel) {
            const normTarget = resolvedRel.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
            const alreadyOpen = documents.find(
              (d) =>
                d.filePath &&
                d.filePath.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase() === normTarget
            );
            if (alreadyOpen) {
              setActiveDocId(alreadyOpen.id);
              return;
            }
            const findRelEntry = (items: WorkspaceTreeEntry[]): WorkspaceTreeEntry | null => {
              for (const it of items) {
                if (it.isDir && it.children) {
                  const hit = findRelEntry(it.children);
                  if (hit) return hit;
                } else if (!it.isDir) {
                  const p = (it.fullPath || it.relativePath)
                    .replace(/\\/g, '/')
                    .replace(/^\/+/, '')
                    .toLowerCase();
                  if (p === normTarget) return it;
                }
              }
              return null;
            };
            for (const folder of workspaceFolders) {
              const matchedEntry = findRelEntry(folder.entries);
              if (matchedEntry) {
                await handleOpenWorkspaceEntry(matchedEntry);
                return;
              }
            }
          }
        }
        showToast('相对链接跳转请先通过「打开文件夹」载入所在目录，或在桌面端打开本地文档');
        return;
      }

      if (!activeDoc.filePath) {
        showToast('相对链接跳转仅在已保存的本地文档中可用');
        return;
      }
      const resolved = resolveRelativeMarkdownPath(activeDoc.filePath, href);
      if (!resolved) return;

      const normTarget = resolved.replace(/\\/g, '/').toLowerCase();
      const alreadyOpen = documents.find(
        (d) => d.filePath && d.filePath.replace(/\\/g, '/').toLowerCase() === normTarget
      );
      if (alreadyOpen) {
        setActiveDocId(alreadyOpen.id);
        return;
      }

      const content = await readLocalFileContent(resolved);
      if (content === null) {
        showToast(`未找到关联文档：${resolved}`);
        return;
      }
      const fileName =
        resolved.split(/[\\/]/).pop()?.replace(/\.(md|markdown|txt)$/i, '') || '关联文档';
      openDocumentPayload({
        path: resolved,
        name: fileName,
        content,
      });
    },
    [
      activeDoc.filePath,
      documents,
      handleOpenWorkspaceEntry,
      openDocumentPayload,
      showToast,
      workspaceFolders,
    ]
  );

  const handleReorderDocs = useCallback((fromId: string, toId: string) => {
    setDocuments((prev) => {
      const fromIdx = prev.findIndex((d) => d.id === fromId);
      const toIdx = prev.findIndex((d) => d.id === toId);
      if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
  }, []);

  const handleSwitchMode = useCallback(
    (nextMode: EditorMode) => {
      if (nextMode === mode) return;
      let anchorLine = 1;
      if (mode === 'source' || mode === 'split') {
        anchorLine = sourceEditorRef.current?.getTopVisibleLine() ?? 1;
      } else if (mode === 'preview') {
        anchorLine = directPreviewRef.current?.getTopVisibleLine() ?? 1;
      }
      setMode(nextMode);
      requestAnimationFrame(() => {
        if (nextMode === 'source' || nextMode === 'split') {
          sourceEditorRef.current?.scrollToLineSilent(anchorLine);
        }
        if (nextMode === 'preview' || nextMode === 'split') {
          directPreviewRef.current?.scrollToLineSilent(anchorLine);
        }
      });
    },
    [mode]
  );

  const releaseSyncLockSoon = useCallback(() => {
    if (scrollSyncTimerRef.current !== null) {
      window.clearTimeout(scrollSyncTimerRef.current);
    }
    scrollSyncTimerRef.current = window.setTimeout(() => {
      scrollSyncLockRef.current = null;
      scrollSyncTimerRef.current = null;
    }, 220);
  }, []);

  const handleSourceScrollLine = useCallback(
    (lineOneBased: number) => {
      if (mode !== 'split') return;
      if (scrollSyncLockRef.current === 'preview') return;
      scrollSyncLockRef.current = 'source';
      directPreviewRef.current?.scrollToLineSilent(lineOneBased);
      releaseSyncLockSoon();
    },
    [mode, releaseSyncLockSoon]
  );

  const handlePreviewScrollLine = useCallback(
    (lineOneBased: number) => {
      if (mode !== 'split') return;
      if (scrollSyncLockRef.current === 'source') return;
      scrollSyncLockRef.current = 'preview';
      sourceEditorRef.current?.scrollToLineSilent(lineOneBased);
      releaseSyncLockSoon();
    },
    [mode, releaseSyncLockSoon]
  );

  const handleRequestCloseWindow = useCallback(async () => {
    const effectiveSaveMode = settings.saveMode || 'blur';
    const hasDefaultDir = Boolean(settings.defaultDocDir?.trim());
    if (effectiveSaveMode !== 'manual') {
      for (const doc of documents) {
        if (doc.isDirty && (hasBoundLocalTarget(doc) || hasDefaultDir)) {
          await handleAutoSaveDoc(doc.id, { quiet: true });
        }
      }
    }
    const stillDirty = documents.some((d) =>
      effectiveSaveMode === 'manual'
        ? d.isDirty
        : d.isDirty && !hasBoundLocalTarget(d) && !hasDefaultDir
    );
    if (stillDirty) {
      setPendingWindowClose(true);
      return;
    }
    void closeNativeWindow();
  }, [documents, handleAutoSaveDoc, settings.defaultDocDir, settings.saveMode]);

  const handleImportFile = useCallback(
    async (file: File) => {
      try {
        if (detectDocKindFromName(file.name) === 'app') {
          openDocumentPayload({
            path: file.name,
            name: stripDocExtension(file.name),
            content: '',
            docKind: 'app',
            browserFile: file,
          });
          return;
        }
        const rawBytes = new Uint8Array(await file.arrayBuffer());
        if (isZipBundleFileName(file.name)) {
          await importZipArchiveBytes(rawBytes, file.name);
          return;
        }
        const decoded = decodeOpenedFileFromBytes(file.name, rawBytes);
        openDocumentPayload(decoded);
      } catch (err) {
        showToast(err instanceof Error ? err.message : `读取文件 ${file.name} 失败`);
      }
    },
    [importZipArchiveBytes, openDocumentPayload, showToast]
  );

  const handleOpenConvertedMarkdown = useCallback(
    (markdown: string, title: string) => {
      const newDoc: MarkdownDocument = {
        id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: title || '转换文稿',
        docKind: 'markdown',
        content: markdown,
        updatedAt: Date.now(),
        isDirty: true,
      };
      setDocuments((prev) => [...prev, newDoc]);
      setActiveDocId(newDoc.id);
      showToast(`已生成 Markdown 副本：${newDoc.title}`);
    },
    [showToast]
  );

  const handleConvertWordToMarkdown = useCallback(
    (doc: MarkdownDocument = activeDoc) => {
      const htmlSource =
        doc.id === activeDoc.id && wordEditorRef.current
          ? wordEditorRef.current.getHtml()
          : doc.content;
      const md = wordHtmlToMarkdown(htmlSource);
      handleOpenConvertedMarkdown(md, `${doc.title || 'Word 文档'} (Markdown)`);
    },
    [activeDoc, handleOpenConvertedMarkdown]
  );

  const handleConvertSheetToMarkdown = useCallback(
    (doc: MarkdownDocument = activeDoc) => {
      const wb = deserializeWorkbookState(doc.content, doc.title);
      const md = workbookToMarkdownDocument(wb);
      handleOpenConvertedMarkdown(md, `${doc.title || '表格'} (Markdown)`);
    },
    [activeDoc, handleOpenConvertedMarkdown]
  );

  const handleExportMarkdownTablesToXlsx = useCallback(
    async (doc: MarkdownDocument = activeDoc) => {
      const wb = markdownTablesToWorkbook(doc.content, doc.title);
      if (!wb) {
        showToast('当前 Markdown 文稿中未检测到可提取的表格');
        return;
      }
      try {
        const xlsxBytes = buildXlsxBytes(wb);
        const res = await saveBinaryDocumentToLocal({
          defaultName: `${doc.title || '提取表格'}.xlsx`,
          ext: 'xlsx',
          mimeType:
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          description: 'Excel 电子表格 (.xlsx)',
          bytes: xlsxBytes,
          forceSaveAs: true,
          defaultDocDir: settings.defaultDocDir,
          onDownloadFallback: (filename, raw) =>
            triggerBinaryDownload(
              filename,
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              raw
            ),
        });
        if (res.saved) {
          showToast(
            `已提取 ${wb.sheets.length} 张表格为：${res.path || `${res.name || doc.title}.xlsx`}`
          );
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : '提取表格导出 .xlsx 失败');
      }
    },
    [activeDoc, settings.defaultDocDir, showToast, triggerBinaryDownload]
  );

  const handleExportEpub = useCallback(
    async (doc: MarkdownDocument = activeDoc) => {
      const kind = getDocumentKind(doc);
      if (kind !== 'markdown' && kind !== 'docx') {
        showToast('请先切换到 Markdown 或 Word 文稿后再导出 EPUB');
        return;
      }
      try {
        const htmlContent =
          kind === 'docx'
            ? doc.id === activeDoc.id && wordEditorRef.current
              ? wordEditorRef.current.getHtml()
              : doc.content
            : exportRichTextHtml(doc.content, imageAssets, doc.filePath);
        const epubBytes = buildEpubBytes({
          title: doc.title || '未命名电子书',
          author: 'MarkLite',
          chapters: [
            {
              title: doc.title || '正文',
              htmlContent,
            },
          ],
        });
        const res = await saveBinaryDocumentToLocal({
          defaultName: `${doc.title || '电子书'}.epub`,
          ext: 'epub',
          mimeType: 'application/epub+zip',
          description: 'EPUB 电子书 (.epub)',
          bytes: epubBytes,
          forceSaveAs: true,
          defaultDocDir: settings.defaultDocDir,
          onDownloadFallback: (filename, raw) =>
            triggerBinaryDownload(filename, 'application/epub+zip', raw),
        });
        if (res.saved) {
          showToast(
            `已导出 EPUB 电子书：${res.path || `${res.name || doc.title}.epub`}`
          );
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : '导出 EPUB 电子书失败');
      }
    },
    [activeDoc, imageAssets, settings.defaultDocDir, showToast, triggerBinaryDownload]
  );

  const handleExportZipBundle = useCallback(
    async (doc?: MarkdownDocument) => {
      const targetDocs = doc
        ? [doc]
        : documents.filter((d) => getDocumentKind(d) === 'markdown');
      if (targetDocs.length === 0) {
        showToast('当前没有可打包的 Markdown 笔记');
        return;
      }
      try {
        const zipBytes = buildMarkdownBundleZip({
          docs: targetDocs,
          imageAssets,
        });
        const archiveStem = doc
          ? `${doc.title || '笔记'}_Bundle`
          : 'MarkLite_Notes_Bundle';
        const res = await saveBinaryDocumentToLocal({
          defaultName: `${archiveStem}.zip`,
          ext: 'zip',
          mimeType: 'application/zip',
          description: '知识库便携包 (.zip)',
          bytes: zipBytes,
          forceSaveAs: true,
          defaultDocDir: settings.defaultDocDir,
          onDownloadFallback: (filename, raw) =>
            triggerBinaryDownload(filename, 'application/zip', raw),
        });
        if (res.saved) {
          showToast(
            `已打包导出 ${targetDocs.length} 篇笔记（含图片）：${res.path || `${archiveStem}.zip`}`
          );
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : '打包导出 .zip 失败');
      }
    },
    [documents, imageAssets, settings.defaultDocDir, showToast, triggerBinaryDownload]
  );

  const handleWebDavPush = useCallback(async (): Promise<string> => {
    const res = await pushBackupToWebDav({
      config: {
        endpoint: settings.webdavEndpoint || '',
        username: settings.webdavUsername,
        password: settings.webdavPassword,
        remoteDir: settings.webdavRemoteDir,
      },
      docs: documents,
      imageAssets,
    });
    const kb = (res.byteLength / 1024).toFixed(1);
    const msg = `已推送 ${res.docCount} 篇笔记备份至 WebDAV (${kb} KB)`;
    showToast(msg);
    return msg;
  }, [
    documents,
    imageAssets,
    settings.webdavEndpoint,
    settings.webdavPassword,
    settings.webdavRemoteDir,
    settings.webdavUsername,
    showToast,
  ]);

  const handleWebDavPull = useCallback(async (): Promise<string> => {
    const pulled = await pullBackupFromWebDav({
      config: {
        endpoint: settings.webdavEndpoint || '',
        username: settings.webdavUsername,
        password: settings.webdavPassword,
        remoteDir: settings.webdavRemoteDir,
      },
    });
    await importZipArchiveBytes(pulled.bytes, pulled.fileName);
    const msg = `已从 WebDAV 拉取并载入云端备份归档`;
    showToast(msg);
    return msg;
  }, [
    importZipArchiveBytes,
    settings.webdavEndpoint,
    settings.webdavPassword,
    settings.webdavRemoteDir,
    settings.webdavUsername,
    showToast,
  ]);

  const handleOpenConvertedWord = useCallback(
    (wordHtml: string, title: string) => {
      const newDoc: MarkdownDocument = {
        id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: title || '转换 Word 文档',
        docKind: 'docx',
        content: wordHtml,
        updatedAt: Date.now(),
        isDirty: true,
      };
      setDocuments((prev) => [...prev, newDoc]);
      setActiveDocId(newDoc.id);
      showToast(`已生成可编辑 Word 副本：${newDoc.title}`);
    },
    [showToast]
  );

  const pushClosedDoc = useCallback((doc: MarkdownDocument) => {
    const snapshot: MarkdownDocument = {
      ...doc,
      isDirty: doc.filePath ? false : doc.isDirty,
    };
    const filtered = closedDocsRef.current.filter((d) => d.id !== doc.id);
    closedDocsRef.current = [snapshot, ...filtered].slice(0, 10);
  }, []);

  const performCloseDoc = useCallback(
    (id: string) => {
      releaseBrowserFileHandle(id);
      void removeBinaryAssetsForDoc(id);
      clearDocumentSearchTextCache(id);
      tabScrollMemoryRef.current.delete(id);
      setSecondaryDocId((cur) => (cur === id ? null : cur));
      setDocuments((prev) => {
        const idx = prev.findIndex((d) => d.id === id);
        if (idx === -1) return prev;
        pushClosedDoc(prev[idx]);
        const remaining = prev.filter((d) => d.id !== id);
        if (remaining.length === 0) {
          const fresh = createBlankDocument([]);
          setActiveDocId(fresh.id);
          return [fresh];
        }
        if (activeDocId === id) {
          const nextIdx = Math.min(idx, remaining.length - 1);
          setActiveDocId(remaining[nextIdx].id);
        }
        return remaining;
      });
    },
    [activeDocId, pushClosedDoc]
  );

  const handleReopenClosedDoc = useCallback(async () => {
    const last = closedDocsRef.current.shift();
    if (!last) {
      showToast('没有可恢复的已关闭标签');
      return;
    }

    if (last.filePath && isTauriNativeClient()) {
      const already = documents.find((d) => d.filePath === last.filePath);
      if (already) {
        setActiveDocId(already.id);
        return;
      }
      const diskContent = await readLocalFileContent(last.filePath);
      if (diskContent !== null) {
        diskBaselineRef.current.set(last.id, diskContent);
        const restored: MarkdownDocument = {
          ...last,
          content: diskContent,
          isDirty: false,
          updatedAt: Date.now(),
        };
        setDocuments((prev) => [...prev, restored]);
        setActiveDocId(restored.id);
        showToast(`已恢复标签：${restored.title || '无标题'}`);
        return;
      }
    }

    const existsById = documents.some((d) => d.id === last.id);
    const restored: MarkdownDocument = existsById
      ? { ...last, id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` }
      : last;
    setDocuments((prev) => [...prev, restored]);
    setActiveDocId(restored.id);
    showToast(`已恢复标签：${restored.title || '无标题'}`);
  }, [documents, showToast]);

  const requestCloseDoc = useCallback(
    (id: string) => {
      const target = documents.find((d) => d.id === id);
      if (!target) return;
      if (target.isDirty) {
        setPendingCloseDocId(id);
        return;
      }
      performCloseDoc(id);
    },
    [documents, performCloseDoc]
  );

  const handleCloseOtherDocs = useCallback(
    (keepId: string) => {
      const others = documents.filter((d) => d.id !== keepId);
      const cleanIds = new Set(others.filter((d) => !d.isDirty).map((d) => d.id));
      for (const d of others) {
        if (cleanIds.has(d.id)) {
          pushClosedDoc(d);
        }
      }
      for (const cid of cleanIds) {
        releaseBrowserFileHandle(cid);
        tabScrollMemoryRef.current.delete(cid);
      }
      if (cleanIds.size > 0) {
        setDocuments((prev) => prev.filter((d) => !cleanIds.has(d.id)));
      }
      setActiveDocId(keepId);
      const firstDirty = others.find((d) => d.isDirty);
      if (firstDirty) {
        setPendingCloseDocId(firstDirty.id);
      }
    },
    [documents]
  );

  const handleCloseRightDocs = useCallback(
    (fromId: string) => {
      const idx = documents.findIndex((d) => d.id === fromId);
      if (idx === -1 || idx >= documents.length - 1) return;
      const rightDocs = documents.slice(idx + 1);
      const cleanIds = new Set(rightDocs.filter((d) => !d.isDirty).map((d) => d.id));
      for (const d of rightDocs) {
        if (cleanIds.has(d.id)) {
          pushClosedDoc(d);
          releaseBrowserFileHandle(d.id);
          tabScrollMemoryRef.current.delete(d.id);
        }
      }
      if (cleanIds.size > 0) {
        setDocuments((prev) => prev.filter((d) => !cleanIds.has(d.id)));
      }
      if (cleanIds.has(activeDocId)) {
        setActiveDocId(fromId);
      }
      const firstDirty = rightDocs.find((d) => d.isDirty);
      if (firstDirty) {
        setPendingCloseDocId(firstDirty.id);
      }
    },
    [activeDocId, documents]
  );

  // Persist secondary split pairing & width
  useEffect(() => {
    if (secondaryDocId) {
      safeLocalStorage.setItem('marklite:secondaryDocId', secondaryDocId);
    } else {
      safeLocalStorage.removeItem('marklite:secondaryDocId');
    }
  }, [secondaryDocId]);

  useEffect(() => {
    safeLocalStorage.setItem('marklite:secondarySplitWidth', String(Math.round(secondarySplitWidth)));
  }, [secondarySplitWidth]);

  // Warn before accidentally closing/refreshing tab with unsaved changes
  useEffect(() => {
    const hasDirty = documents.some((d) => Boolean(d.isDirty));
    if (!hasDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [documents]);

  // Global keyboard shortcuts & global clipboard image paste
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        settings.clipboardHotkeyEnabled !== false &&
        matchesHotkeyEvent(
          e,
          settings.clipboardHotkey || DEFAULT_CLIPBOARD_HOTKEY
        )
      ) {
        e.preventDefault();
        setPaletteState((prev) =>
          prev.open && prev.mode === 'clipboard'
            ? { open: false, mode: 'clipboard' }
            : { open: true, mode: 'clipboard' }
        );
        return;
      }
      if (
        settings.quickLauncherHotkeyEnabled !== false &&
        matchesHotkeyEvent(
          e,
          settings.quickLauncherHotkey || DEFAULT_QUICK_LAUNCHER_HOTKEY
        )
      ) {
        e.preventDefault();
        setPaletteState((prev) =>
          prev.open && prev.mode === 'apps'
            ? { open: false, mode: 'apps' }
            : { open: true, mode: 'apps' }
        );
        return;
      }
      const isMod = e.metaKey || e.ctrlKey;
      if (isMod && !e.altKey) {
        const keyLower = e.key.toLowerCase();
        if (!e.shiftKey && keyLower === 'n') {
          e.preventDefault();
          handleCreateDoc();
        } else if (!e.shiftKey && keyLower === 'o') {
          e.preventDefault();
          handleOpenLocalFile();
        } else if (!e.shiftKey && keyLower === 's') {
          e.preventDefault();
          handleSaveDoc(activeDoc.id, false);
        } else if (e.shiftKey && keyLower === 's') {
          e.preventDefault();
          handleSaveDoc(activeDoc.id, true);
        } else if (!e.shiftKey && keyLower === 'w') {
          e.preventDefault();
          requestCloseDoc(activeDoc.id);
        } else if (!e.shiftKey && e.key === '1') {
          e.preventDefault();
          if (activeDocKind === 'todo') {
            handleTodoViewModeChange('outline');
          } else {
            handleSwitchMode('preview');
          }
        } else if (!e.shiftKey && e.key === '2') {
          e.preventDefault();
          if (activeDocKind === 'todo') {
            handleTodoViewModeChange('board');
          } else {
            handleSwitchMode('source');
          }
        } else if (!e.shiftKey && e.key === '3') {
          if (activeDocKind !== 'todo' && activeDocKind !== 'diary') {
            e.preventDefault();
            handleSwitchMode('split');
          }
        } else if (!e.shiftKey && e.key === '\\') {
          e.preventDefault();
          setSidebarOpen((prev) => !prev);
        } else if (e.shiftKey && keyLower === 'o') {
          e.preventDefault();
          handleUpdateSettings({ outlineOpen: !settings.outlineOpen });
        } else if (!e.shiftKey && e.key === '/') {
          e.preventDefault();
          setShortcutsOpen((prev) => !prev);
        } else if (!e.shiftKey && keyLower === 'f') {
          e.preventDefault();
          if (activeDocKind === 'pdf') {
            pdfViewerRef.current?.openSearch();
          } else if (activeDocKind === 'epub') {
            epubViewerRef.current?.openSearch();
          } else {
            setFindOpen(true);
            setFindFocusTarget('find');
            setFindFocusTrigger((n) => n + 1);
          }
        } else if (e.shiftKey && keyLower === 'f') {
          e.preventDefault();
          setGlobalSearchSeedQuery(undefined);
          setGlobalSearchOpen(true);
        } else if (e.shiftKey && keyLower === 't') {
          e.preventDefault();
          void handleReopenClosedDoc();
        } else if (!e.shiftKey && keyLower === 'h') {
          e.preventDefault();
          setFindOpen(true);
          setFindFocusTarget('replace');
          setFindFocusTrigger((n) => n + 1);
        } else if (!e.shiftKey && keyLower === 'p') {
          e.preventDefault();
          setPaletteState({ open: true, mode: 'files' });
        } else if (e.shiftKey && keyLower === 'p') {
          e.preventDefault();
          setPaletteState({ open: true, mode: 'commands' });
        } else if (!e.shiftKey && !e.altKey && e.code === 'Space') {
          e.preventDefault();
          setPaletteState((prev) => ({ open: !prev.open, mode: 'apps' }));
        } else if (!e.shiftKey && e.key === ',') {
          e.preventDefault();
          if (settingsOpen) {
            setSettingsOpen(false);
          } else {
            openSettingsAt('appearance');
          }
        } else if (!e.shiftKey && keyLower === 'z' && mode === 'preview') {
          const target = e.target as HTMLElement | null;
          const isEditingField =
            target &&
            (target.tagName === 'TEXTAREA' ||
              target.tagName === 'INPUT' ||
              target.isContentEditable);
          const undoRec = lastFormatUndoRef.current;
          if (
            !isEditingField &&
            undoRec &&
            undoRec.docId === activeDoc.id &&
            activeDoc.content === undoRec.after
          ) {
            e.preventDefault();
            lastFormatUndoRef.current = null;
            updateActiveContent(undoRec.before);
            showToast(tr('已撤销格式整理', 'Undid Format Document'));
          }
        }
      } else if (
        e.altKey &&
        e.shiftKey &&
        !isMod &&
        e.key.toLowerCase() === 'f'
      ) {
        if (isFormattableMarkdownDoc(activeDoc)) {
          e.preventDefault();
          handleFormatMarkdown(activeDoc);
        }
      } else if (e.altKey && !isMod && !e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        setZenMode((prev) => !prev);
      } else if (e.key === 'Escape' && zenMode) {
        setZenMode(false);
      } else if (e.altKey && !isMod && !e.shiftKey && /^[1-9]$/.test(e.key)) {
        const targetIdx = Number(e.key) - 1;
        if (targetIdx < documents.length) {
          e.preventDefault();
          const targetDoc = documents[targetIdx];
          if (targetDoc.id !== activeDoc.id) {
            void handleAutoSaveDoc(activeDoc.id);
            setActiveDocId(targetDoc.id);
          }
        }
      }
    };

    const onWindowPaste = (e: ClipboardEvent) => {
      if (activeDocKind !== 'markdown') return;
      const target = e.target as HTMLElement | null;
      if (target && target.isContentEditable) return;
      if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT')) {
        if (target.dataset.mdImagePaste === 'true') {
          return;
        }
        return;
      }
      const imgs = Array.from(e.clipboardData?.files || []).filter((f) =>
        f.type.startsWith('image/')
      );
      if (imgs.length > 0) {
        e.preventDefault();
        void handleUploadImages(imgs);
        return;
      }
      const htmlData = e.clipboardData?.getData('text/html') || '';
      const plainData = e.clipboardData?.getData('text/plain') || '';
      if (isCurlCommandText(plainData)) {
        e.preventDefault();
        const wrapped = wrapCurlAsMarkdownBlock(plainData);
        const trimmedBase = activeDoc.content.replace(/\s+$/, '');
        const nextContent = trimmedBase ? `${trimmedBase}\n\n${wrapped}\n` : `${wrapped}\n`;
        updateActiveContent(nextContent);
        showToast(tr('已自动生成 cURL 请求卡片', 'Inserted cURL Request Card'));
        return;
      }
      if (htmlData) {
        const converted = convertClipboardHtmlToMarkdown(htmlData, plainData);
        if (converted) {
          e.preventDefault();
          const trimmedBase = activeDoc.content.replace(/\s+$/, '');
          const nextContent = trimmedBase ? `${trimmedBase}\n\n${converted}\n` : `${converted}\n`;
          updateActiveContent(nextContent);
          showToast('已将复制的富文本文档转换为 Markdown');
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('paste', onWindowPaste);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('paste', onWindowPaste);
    };
  }, [
    activeDoc,
    activeDocKind,
    documents,
    handleAutoSaveDoc,
    handleCreateDoc,
    handleFormatMarkdown,
    handleOpenLocalFile,
    handlePrintPdf,
    handleReopenClosedDoc,
    handleSaveDoc,
    handleSwitchMode,
    handleUpdateSettings,
    handleUploadImages,
    mode,
    openSettingsAt,
    requestCloseDoc,
    settings.outlineOpen,
    settings.clipboardHotkey,
    settings.clipboardHotkeyEnabled,
    settings.quickLauncherHotkey,
    settings.quickLauncherHotkeyEnabled,
    settingsOpen,
    showToast,
    tr,
    updateActiveContent,
    zenMode,
  ]);

  const handleSelectCommentThread = useCallback(
    (threadId: string) => {
      setActiveCommentId(threadId);
      setCommentsOpen(true);
      if (settings.outlineOpen) {
        handleUpdateSettings({ outlineOpen: false });
      }
      requestAnimationFrame(() => {
        const escapedId = threadId.replace(/["\\]/g, '\\$&');
        const target = document.querySelector<HTMLElement>(
          `[data-md-comment-id="${escapedId}"]`
        );
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      });
    },
    [handleUpdateSettings, settings.outlineOpen]
  );

  const handleCreateInlineComment = useCallback(
    (payload: {
      quote: string;
      content: string;
      commentId: string;
      patchedMarkdown?: string;
    }) => {
      if (activeDoc.readOnly) return;
      const baseMd = payload.patchedMarkdown ?? activeDoc.content;
      const { markdown: nextMd, thread } = appendCommentThread(baseMd, {
        id: payload.commentId,
        quote: payload.quote,
        content: payload.content,
        wrapInBody: !payload.patchedMarkdown,
      });
      updateDocumentContent(activeDoc.id, nextMd);
      if (mode === 'split') {
        setSplitPreviewMarkdown(nextMd);
      }
      setActiveCommentId(thread.id);
      setCommentsOpen(true);
      if (settings.outlineOpen) {
        handleUpdateSettings({ outlineOpen: false });
      }
      showToast(tr('已添加内嵌批注', 'Comment added'));
    },
    [
      activeDoc.content,
      activeDoc.id,
      activeDoc.readOnly,
      handleUpdateSettings,
      mode,
      settings.outlineOpen,
      showToast,
      tr,
      updateDocumentContent,
    ]
  );

  const handleReplyCommentThread = useCallback(
    (threadId: string, content: string) => {
      if (activeDoc.readOnly) return;
      const nextMd = replyToCommentThread(activeDoc.content, threadId, content);
      if (nextMd !== activeDoc.content) {
        updateDocumentContent(activeDoc.id, nextMd);
        if (mode === 'split') {
          setSplitPreviewMarkdown(nextMd);
        }
      }
    },
    [activeDoc.content, activeDoc.id, activeDoc.readOnly, mode, updateDocumentContent]
  );

  const handleToggleCommentThreadStatus = useCallback(
    (threadId: string, nextStatus: 'open' | 'resolved') => {
      if (activeDoc.readOnly) return;
      const nextMd = setCommentThreadStatus(activeDoc.content, threadId, nextStatus);
      if (nextMd !== activeDoc.content) {
        updateDocumentContent(activeDoc.id, nextMd);
        if (mode === 'split') {
          setSplitPreviewMarkdown(nextMd);
        }
      }
    },
    [activeDoc.content, activeDoc.id, activeDoc.readOnly, mode, updateDocumentContent]
  );

  const handleDeleteCommentThread = useCallback(
    (threadId: string) => {
      if (activeDoc.readOnly) return;
      const nextMd = deleteCommentThread(activeDoc.content, threadId);
      if (nextMd !== activeDoc.content) {
        updateDocumentContent(activeDoc.id, nextMd);
        if (mode === 'split') {
          setSplitPreviewMarkdown(nextMd);
        }
        setActiveCommentId((cur) => (cur === threadId ? null : cur));
        showToast(tr('已删除批注并清理标记', 'Comment deleted'));
      }
    },
    [activeDoc.content, activeDoc.id, activeDoc.readOnly, mode, showToast, tr, updateDocumentContent]
  );

  const handleSelectOutlineItem = useCallback(
    (item: OutlineNodeItem) => {
      if (activeDocKind === 'epub' && typeof item.chapterIndex === 'number') {
        epubViewerRef.current?.jumpToChapter(item.chapterIndex);
        return;
      }
      if (activeDocKind === 'pdf' && typeof item.pageNumber === 'number') {
        pdfViewerRef.current?.jumpToPage(item.pageNumber);
        return;
      }
      if (activeDocKind === 'docx' && typeof item.headingIndex === 'number') {
        wordEditorRef.current?.scrollToHeadingIndex(item.headingIndex);
        return;
      }
      if (typeof item.line === 'number') {
        setActiveOutlineLine(item.line);
        if (mode === 'source') {
          sourceEditorRef.current?.jumpToLine(item.line);
        } else if (mode === 'split') {
          sourceEditorRef.current?.jumpToLine(item.line);
          directPreviewRef.current?.scrollToLineSilent(item.line);
        } else {
          directPreviewRef.current?.scrollToLineSilent(item.line);
        }
      }
    },
    [activeDocKind, mode]
  );

  const handleSelectBacklink = useCallback(
    async (ref: BacklinkReference) => {
      const jumpToTargetLine = (line: number) => {
        window.setTimeout(() => {
          if (mode === 'preview') {
            directPreviewRef.current?.scrollToLineSilent(line);
          } else {
            sourceEditorRef.current?.jumpToLine(line);
          }
        }, 50);
      };

      if (ref.sourceDocId) {
        if (ref.sourceDocId !== activeDoc.id) {
          void handleAutoSaveDoc(activeDoc.id);
          setActiveDocId(ref.sourceDocId);
        }
        jumpToTargetLine(ref.line);
        return;
      }

      if (ref.sourceFilePath) {
        const norm = ref.sourceFilePath.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
        const findEntry = (items: WorkspaceTreeEntry[]): WorkspaceTreeEntry | null => {
          for (const it of items) {
            if (it.isDir && it.children) {
              const hit = findEntry(it.children);
              if (hit) return hit;
            } else if (!it.isDir) {
              const p = (it.fullPath || it.relativePath)
                .replace(/\\/g, '/')
                .replace(/^\/+/, '')
                .toLowerCase();
              if (p === norm) return it;
            }
          }
          return null;
        };
        for (const folder of workspaceFolders) {
          const hit = findEntry(folder.entries);
          if (hit) {
            await handleOpenWorkspaceEntry(hit);
            jumpToTargetLine(ref.line);
            return;
          }
        }
      }
    },
    [activeDoc.id, handleAutoSaveDoc, handleOpenWorkspaceEntry, mode, workspaceFolders]
  );

  const workspaceRootPaths = useMemo(
    () =>
      workspaceFolders
        .map((f) => f.rootPath)
        .filter((p): p is string => Boolean(p && p.trim())),
    [workspaceFolders]
  );

  // Sibling images in the same folder for Left/Right quick switching inside ImageViewer
  const [nativeSiblingImages, setNativeSiblingImages] = useState<string[]>([]);

  const workspaceSiblingImages = useMemo<WorkspaceTreeEntry[]>(() => {
    if (activeDocKind !== 'image' || !activeDoc.filePath) return [];
    const targetNorm = activeDoc.filePath.replace(/\\/g, '/').toLowerCase();

    const findSameDirSiblings = (
      entries: WorkspaceTreeEntry[]
    ): WorkspaceTreeEntry[] | null => {
      const hitHere = entries.some(
        (e) =>
          !e.isDir &&
          (e.fullPath || e.relativePath).replace(/\\/g, '/').toLowerCase() ===
            targetNorm
      );
      if (hitHere) {
        return entries
          .filter((e) => !e.isDir && detectDocKindFromName(e.name) === 'image')
          .sort((a, b) =>
            a.name.localeCompare(b.name, undefined, {
              numeric: true,
              sensitivity: 'base',
            })
          );
      }
      for (const e of entries) {
        if (e.isDir && e.children) {
          const found = findSameDirSiblings(e.children);
          if (found) return found;
        }
      }
      return null;
    };

    for (const folder of workspaceFolders) {
      const siblings = findSameDirSiblings(folder.entries);
      if (siblings && siblings.length > 0) return siblings;
    }
    return [];
  }, [activeDoc.filePath, activeDocKind, workspaceFolders]);

  useEffect(() => {
    if (
      activeDocKind !== 'image' ||
      !activeDoc.filePath ||
      !isTauriNativeClient() ||
      workspaceSiblingImages.length > 0
    ) {
      setNativeSiblingImages([]);
      return;
    }
    let cancelled = false;
    void listSiblingImagePathsNative(activeDoc.filePath).then((paths) => {
      if (cancelled) return;
      const sorted = [...paths].sort((a, b) =>
        a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
      );
      setNativeSiblingImages(sorted);
    });
    return () => {
      cancelled = true;
    };
  }, [activeDoc.filePath, activeDocKind, workspaceSiblingImages.length]);

  const siblingNavState = useMemo(() => {
    if (activeDocKind !== 'image' || !activeDoc.filePath) {
      return { index: -1, count: 0 };
    }
    const targetNorm = activeDoc.filePath.replace(/\\/g, '/').toLowerCase();
    if (workspaceSiblingImages.length > 1) {
      const idx = workspaceSiblingImages.findIndex(
        (e) =>
          (e.fullPath || e.relativePath).replace(/\\/g, '/').toLowerCase() ===
          targetNorm
      );
      return { index: idx, count: workspaceSiblingImages.length };
    }
    if (nativeSiblingImages.length > 1) {
      const idx = nativeSiblingImages.findIndex(
        (p) => p.replace(/\\/g, '/').toLowerCase() === targetNorm
      );
      return { index: idx, count: nativeSiblingImages.length };
    }
    return { index: -1, count: 0 };
  }, [activeDoc.filePath, activeDocKind, nativeSiblingImages, workspaceSiblingImages]);

  const handleNavigateSiblingImage = useCallback(
    async (delta: -1 | 1) => {
      if (activeDocKind !== 'image' || siblingNavState.count <= 1 || siblingNavState.index < 0) {
        return;
      }
      const nextIdx =
        (siblingNavState.index + delta + siblingNavState.count) % siblingNavState.count;
      const currentTabId = activeDoc.id;

      try {
        if (workspaceSiblingImages.length > 1) {
          const entry = workspaceSiblingImages[nextIdx];
          if (!entry) return;
          const opened = await openWorkspaceFileHandle(entry);
          if (!opened || !opened.binaryBytes) {
            showToast(`无法读取图片：${entry.name}`);
            return;
          }
          const nextPath = opened.path || entry.fullPath || entry.relativePath;
          const mime = getMimeTypeFromImageName(nextPath || entry.name);
          await saveImageBytesForDoc(currentTabId, opened.binaryBytes, mime);
          if (nextPath) {
            recordRecentFile(opened.name, nextPath);
          }
          setDocuments((prev) =>
            prev.map((d) =>
              d.id === currentTabId
                ? {
                    ...d,
                    title: opened.name,
                    filePath: nextPath,
                    docKind: 'image',
                    readOnly: true,
                    updatedAt: Date.now(),
                  }
                : d
            )
          );
          return;
        }

        if (nativeSiblingImages.length > 1) {
          const nextPath = nativeSiblingImages[nextIdx];
          if (!nextPath) return;
          const bytes = await readLocalBinaryFile(nextPath);
          if (!bytes) {
            showToast(`无法读取图片：${nextPath}`);
            return;
          }
          const rawFile = nextPath.split(/[\\/]/).pop() || '图片';
          const stem = stripDocExtension(rawFile);
          const mime = getMimeTypeFromImageName(nextPath);
          await saveImageBytesForDoc(currentTabId, bytes, mime);
          recordRecentFile(stem, nextPath);
          setDocuments((prev) =>
            prev.map((d) =>
              d.id === currentTabId
                ? {
                    ...d,
                    title: stem,
                    filePath: nextPath,
                    docKind: 'image',
                    readOnly: true,
                    updatedAt: Date.now(),
                  }
                : d
            )
          );
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : '切换图片失败');
      }
    },
    [
      activeDoc.id,
      activeDocKind,
      nativeSiblingImages,
      recordRecentFile,
      showToast,
      siblingNavState.count,
      siblingNavState.index,
      workspaceSiblingImages,
    ]
  );

  // Passive global clipboard listener so copied/cut/pasted content automatically populates Super Panel Clipboard History
  useEffect(() => {
    const captureSelectionOrEventText = (e: ClipboardEvent) => {
      const fromData = e.clipboardData?.getData('text/plain') || '';
      if (fromData.trim()) {
        recordClipboardText(fromData);
        return;
      }
      const target = e.target as HTMLInputElement | HTMLTextAreaElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') &&
        typeof target.selectionStart === 'number' &&
        typeof target.selectionEnd === 'number' &&
        target.selectionEnd > target.selectionStart
      ) {
        const sub = target.value.slice(target.selectionStart, target.selectionEnd);
        if (sub.trim()) {
          recordClipboardText(sub);
          return;
        }
      }
      const domSel = window.getSelection()?.toString() || '';
      if (domSel.trim()) {
        recordClipboardText(domSel);
        return;
      }
      const cmSel = sourceEditorRef.current?.getSelectedText() || '';
      if (cmSel.trim()) {
        recordClipboardText(cmSel);
      }
    };

    const onCaptureCopyOrCut = (e: ClipboardEvent) => {
      captureSelectionOrEventText(e);
    };

    const onCapturePaste = (e: ClipboardEvent) => {
      const plain = e.clipboardData?.getData('text/plain') || '';
      if (plain.trim()) {
        recordClipboardText(plain);
      }
      const imgFile = Array.from(e.clipboardData?.files || []).find((f) =>
        f.type.startsWith('image/')
      );
      if (imgFile && imgFile.size <= 900 * 1024) {
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string' && reader.result.startsWith('data:image/')) {
            recordClipboardImage(reader.result, imgFile.name || 'clipboard-image');
          }
        };
        reader.readAsDataURL(imgFile);
      }
    };

    window.addEventListener('copy', onCaptureCopyOrCut, true);
    window.addEventListener('cut', onCaptureCopyOrCut, true);
    window.addEventListener('paste', onCapturePaste, true);
    return () => {
      window.removeEventListener('copy', onCaptureCopyOrCut, true);
      window.removeEventListener('cut', onCaptureCopyOrCut, true);
      window.removeEventListener('paste', onCapturePaste, true);
    };
  }, []);

  const handleQuickAppendTodo = useCallback(
    (rawTaskText: string) => {
      const trimmed = rawTaskText.trim();
      if (!trimmed) return;

      const existingTodoDoc =
        getDocumentKind(activeDoc) === 'todo'
          ? activeDoc
          : [...documents]
              .filter((d) => getDocumentKind(d) === 'todo')
              .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0];

      if (existingTodoDoc) {
        const parsed = parseTodoJson(existingTodoDoc.content, existingTodoDoc.title);
        const baseBoard = parsed.board;
        const newItem = createTodoOutlineItem({
          kind: 'task',
          text: trimmed,
          depth: 0,
        });
        const nextItems = isBlankPlaceholderBoard(baseBoard.items)
          ? [newItem]
          : [...baseBoard.items, newItem];
        const nextContent = serializeTodoBoard({
          ...baseBoard,
          items: nextItems,
          updatedAt: Date.now(),
        });
        setDocuments((prev) =>
          prev.map((d) =>
            d.id === existingTodoDoc.id
              ? { ...d, content: nextContent, isDirty: true, updatedAt: Date.now() }
              : d
          )
        );
        showToast(
          tr(
            `已记入待办「${existingTodoDoc.title}」：${trimmed}`,
            `Added to "${existingTodoDoc.title}": ${trimmed}`
          )
        );
        return;
      }

      const newTitle = isEn ? 'Quick Todo' : '随手待办';
      const initialBoard = createInitialTodoBoard(newTitle);
      const populatedContent = serializeTodoBoard({
        ...initialBoard,
        items: [
          createTodoOutlineItem({
            kind: 'task',
            text: trimmed,
            depth: 0,
          }),
        ],
        updatedAt: Date.now(),
      });
      const newDocId = `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const newTodoDoc: MarkdownDocument = {
        id: newDocId,
        title: newTitle,
        docKind: 'todo',
        content: populatedContent,
        updatedAt: Date.now(),
        isDirty: true,
      };
      setDocuments((prev) => [...prev, newTodoDoc]);
      setActiveDocId(newDocId);
      setMode('preview');
      showToast(
        tr(
          `已创建「${newTitle}」并记入：${trimmed}`,
          `Created "${newTitle}" with: ${trimmed}`
        )
      );
    },
    [activeDoc, documents, isEn, showToast, tr]
  );

  useEffect(() => {
    let dispose: (() => void) | null = null;
    void listenTauriEvent<string>('marklite-quick-append-todo', (taskText) => {
      if (typeof taskText === 'string' && taskText.trim()) {
        handleQuickAppendTodo(taskText);
      }
    }).then((unlisten) => {
      dispose = unlisten;
    });
    return () => {
      dispose?.();
    };
  }, [handleQuickAppendTodo]);

  const handleInsertFromSuperPanel = useCallback(
    (text: string) => {
      if (!text) return;
      recordClipboardText(text);

      if (activeDocKind === 'todo') {
        const lines = text
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        if (lines.length > 0) {
          handleQuickAppendTodo(lines.join(' / '));
        }
        return;
      }

      if (activeDocKind === 'markdown' && !activeDoc.readOnly) {
        if ((mode === 'source' || mode === 'split') && sourceEditorRef.current) {
          sourceEditorRef.current.pasteTextAtSelection(text);
          showToast(tr('已插入当前光标处', 'Inserted at cursor'));
          return;
        }
        const trimmedBase = activeDoc.content.replace(/\s+$/, '');
        const nextContent = trimmedBase ? `${trimmedBase}\n\n${text}\n` : `${text}\n`;
        updateActiveContent(nextContent);
        showToast(tr('已追加到当前文稿末尾', 'Appended to current document'));
        return;
      }

      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(text).catch(() => {});
      }
      showToast(
        tr(
          '当前文档不支持直接插入，已复制到剪贴板',
          'Current view is read-only; copied to clipboard'
        )
      );
    },
    [
      activeDoc.content,
      activeDoc.readOnly,
      activeDocKind,
      handleQuickAppendTodo,
      mode,
      showToast,
      tr,
      updateActiveContent,
    ]
  );

  const handleOpenVirtualDocFromSuperPanel = useCallback(
    (title: string, content: string) => {
      const cleanTitle = title.trim() || (isEn ? 'Snippet.md' : '工具输出.md');
      const newDocId = `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const newDoc: MarkdownDocument = {
        id: newDocId,
        title: cleanTitle,
        docKind: 'markdown',
        content,
        updatedAt: Date.now(),
        isDirty: true,
      };
      setDocuments((prev) => [...prev, newDoc]);
      setActiveDocId(newDocId);
      if (/\.(ts|js|json|ya?ml|toml|sql)$/i.test(cleanTitle)) {
        setMode('source');
      }
      showToast(
        tr(`已在新标签打开：${cleanTitle}`, `Opened in new tab: ${cleanTitle}`)
      );
    },
    [isEn, showToast, tr]
  );

  const launchQuickDocs = useMemo<LaunchQuickIndexDoc[]>(() => {
    const openLaunchDocs: LaunchQuickIndexDoc[] = [];
    for (const d of documents) {
      if (getDocumentKind(d) !== 'launch') continue;
      const parsed = parseLaunchConfig(d.content, d.title);
      if (!parsed.parseError && parsed.config.projects.length > 0) {
        openLaunchDocs.push({
          docKey: (d.filePath || d.id).replace(/\\/g, '/').toLowerCase(),
          docFilePath: d.filePath,
          title: parsed.config.title,
          updatedAt: d.updatedAt,
          config: parsed.config,
        });
      }
    }
    return openLaunchDocs;
  }, [documents]);

  const paletteCommands = useMemo<PaletteCommandItem[]>(
    () => [
      ...buildLaunchPaletteCommands({
        docs: launchQuickDocs.length > 0 ? launchQuickDocs : undefined,
        onNotify: showToast,
      }),
      {
        id: 'open-super-toolkit',
        label: tr('打开超级百宝箱（时间戳 / JSON / 编码 / 端口 / IP）', 'Open Super Toolkit (Timestamp / JSON / Hash / Port / IP)'),
        description: tr(
          '零依赖离线研发与效率工具箱，粘贴即自动识别转换',
          'Zero-dependency offline developer & productivity utilities'
        ),
        shortcut:
          settings.quickLauncherHotkeyEnabled !== false
            ? settings.quickLauncherHotkey || DEFAULT_QUICK_LAUNCHER_HOTKEY
            : 'Ctrl+P',
        keywords: ['utools', 'toolkit', 'json', 'jwt', 'timestamp', 'base64', 'md5', 'sha256', 'port', 'ip', 'cron', 'uuid', '百宝箱', '超级面板', '工具'],
        run: () => setPaletteState({ open: true, mode: 'toolkit' }),
      },
      {
        id: 'open-clipboard-history',
        label: tr('打开剪贴板历史管理器', 'Open Clipboard History Manager'),
        description: tr(
          '检索、置顶固定或一键插入近期复制的文本、代码、JSON 与截图',
          'Search, pin, copy, or insert recent clipboard text, code, JSON & images'
        ),
        keywords: ['clipboard', 'clip', 'history', 'paste', 'copy', '剪贴板', '历史', '粘贴'],
        run: () => setPaletteState({ open: true, mode: 'clipboard' }),
      },
      {
        id: 'new-md',
        label: tr('新建 Markdown 文稿', 'New Markdown Note'),
        shortcut: 'Ctrl+N',
        keywords: ['new', 'create', 'md', 'markdown', '新建'],
        run: handleCreateDoc,
      },
      {
        id: 'new-word',
        label: tr('新建 Word (.docx) 文档', 'New Word (.docx) Document'),
        keywords: ['word', 'docx', 'new', '新建'],
        run: handleCreateWordDoc,
      },
      {
        id: 'new-sheet',
        label: tr('新建数据表格 (.xlsx)', 'New Spreadsheet (.xlsx)'),
        keywords: ['excel', 'xlsx', 'csv', 'sheet', 'table', '表格'],
        run: handleCreateSheetDoc,
      },
      {
        id: 'new-todo',
        label: tr('新建待办清单 (.todo)', 'New Todo (.todo)'),
        description: tr(
          '支持大纲速记与双栏看板双视图无缝切换，支持纵向可折叠分栏与跨栏拖拽',
          'Seamless Outline & 2-column Kanban todo with collapsible splits & cross-split drag'
        ),
        keywords: ['todo', 'task', 'outline', 'kanban', 'board', '待办', '任务', '大纲', '看板', '清单'],
        run: handleCreateTodoDoc,
      },
      {
        id: 'new-diary',
        label: tr('新建日记本 (.diary)', 'New Diary (.diary)'),
        description: tr(
          '按月历与时间轴归档的个人日记本，支持天气、心情、地点、#标签与附图',
          'Personal journal with interactive month calendar, mood, weather, tags & photos'
        ),
        keywords: ['diary', 'journal', 'daily', 'calendar', 'note', '日记', '日记本', '手记', '日历', '随笔'],
        run: handleCreateDiaryDoc,
      },
      {
        id: 'new-daily',
        label: tr('新建工作日报 (.daily)', 'New Daily Worklog (.daily)'),
        description: tr(
          '单文件总面板，支持 1~12 月切换、周/月/列表三视图、工时统计与一键周报',
          'Unified worklog with month switcher, Week/Month/List views & report export'
        ),
        keywords: ['daily', 'worklog', 'report', 'weekly', 'hours', '日报', '工作日报', '周报', '工时'],
        run: handleCreateDailyDoc,
      },
      {
        id: 'new-launch',
        label: tr('新建项目启动台 (.launch)', 'New Project Launcher (.launch)'),
        description: tr(
          '可视化管理本地前后端服务，支持一键启停、端口占用检测与实时日志',
          'Visual launcher for local dev services with one-click start/stop, port check & live logs'
        ),
        keywords: ['launch', 'launcher', 'project', 'service', 'dev', 'start', 'port', '启动', '启动台', '服务', '前后端', '端口'],
        run: handleCreateLaunchDoc,
      },
      {
        id: 'export-epub',
        label: tr(
          '导出当前文稿为 EPUB 电子书 (.epub)',
          'Export Current Document as EPUB (.epub)'
        ),
        keywords: ['epub', 'ebook', '电子书'],
        run: () => void handleExportEpub(activeDoc),
      },
      {
        id: 'export-zip',
        label: tr(
          '打包导出已打开笔记与本地图片 (.zip)',
          'Export Open Notes & Local Images as Bundle (.zip)'
        ),
        keywords: ['zip', 'bundle', 'backup', '知识库', '打包'],
        run: () => void handleExportZipBundle(),
      },
      {
        id: 'format-markdown',
        label: tr('格式整理', 'Format Document'),
        description: tr(
          '表格列宽对齐、中英文间距优化、标题与列表规范化（仅作用于 Markdown）',
          'Align Markdown table columns, normalize CJK/Latin spacing, headings, and lists'
        ),
        shortcut: 'Shift+Alt+F',
        keywords: ['format', 'markdown', 'prettier', 'pangu', 'table', '排版', '整理', '格式整理'],
        run: () => handleFormatMarkdown(activeDoc),
      },
      {
        id: 'format-json',
        label: tr('格式化当前 JSON 配置文件', 'Format Current JSON File'),
        keywords: ['json', 'format', 'prettify'],
        run: () => handleFormatActiveJson(false),
      },
      {
        id: 'open-file',
        label: tr('打开本地文件...', 'Open Local File...'),
        shortcut: 'Ctrl+O',
        keywords: ['open', 'file', '打开'],
        run: handleOpenLocalFile,
      },
      {
        id: 'open-folder',
        label: tr('打开文件夹工作区...', 'Open Project Folder...'),
        keywords: ['folder', 'workspace', 'project', '文件夹'],
        run: () => void handlePickWorkspaceFolder(),
      },
      {
        id: 'save-doc',
        label: tr('保存当前文稿', 'Save Current Document'),
        shortcut: 'Ctrl+S',
        keywords: ['save', '保存'],
        run: () => void handleSaveDoc(activeDoc.id, false),
      },
      {
        id: 'global-search',
        label: tr('跨文稿与工作区全局搜索', 'Global Search Across Workspace'),
        shortcut: 'Ctrl+Shift+F',
        keywords: ['search', 'grep', 'find', '搜索'],
        run: () => {
          setGlobalSearchSeedQuery(undefined);
          setGlobalSearchOpen(true);
        },
      },
      {
        id: 'toggle-outline',
        label: settings.outlineOpen
          ? tr('收起右侧大纲面板', 'Hide Outline Panel')
          : tr('展开右侧大纲面板', 'Show Outline Panel'),
        shortcut: 'Ctrl+Shift+O',
        keywords: ['outline', 'toc', '大纲'],
        run: () => handleUpdateSettings({ outlineOpen: !settings.outlineOpen }),
      },
      {
        id: 'toggle-focus',
        label: settings.focusMode
          ? tr('关闭专注写作模式', 'Disable Focus Writing Mode')
          : tr('开启专注写作模式（柔化非当前段）', 'Enable Focus Writing Mode'),
        keywords: ['focus', '专注'],
        run: () => handleUpdateSettings({ focusMode: !settings.focusMode }),
      },
      {
        id: 'toggle-zen',
        label: zenMode
          ? tr('退出全屏禅模式', 'Exit Fullscreen Zen Mode')
          : tr('进入全屏禅模式', 'Enter Fullscreen Zen Mode'),
        shortcut: 'Alt+Z',
        keywords: ['zen', 'fullscreen', '禅'],
        run: () => setZenMode((p) => !p),
      },
      {
        id: 'toggle-language',
        label: tr(
          '切换界面语言：English / 简体中文',
          'Switch Interface Language: 简体中文 / English'
        ),
        description: isEn
          ? 'Current language: English — click to switch to 简体中文'
          : '当前语言：简体中文 — 点击切换为 English',
        keywords: ['language', 'english', 'chinese', 'i18n', 'locale', '语言', '英文', '中文'],
        run: () => {
          const nextLang = isEn ? 'zh-CN' : 'en-US';
          handleUpdateSettings({ language: nextLang });
          showToast(
            nextLang === 'en-US'
              ? 'Switched interface language to English'
              : '界面语言已切换为简体中文'
          );
        },
      },
      {
        id: 'history',
        label: tr('查看当前文稿本地历史快照', 'View Local History Snapshots'),
        keywords: ['history', 'snapshot', 'restore', '历史', '快照'],
        run: () => {
          if (activeDocKind === 'pdf') {
            showToast(
              tr(
                'PDF 只读文件不记录历史快照',
                'Read-only PDF files do not record history snapshots'
              )
            );
            return;
          }
          setHistoryDocId(activeDoc.id);
        },
      },
      {
        id: 'copy-wechat',
        label: tr(
          '复制为公众号排版（微信 / 飞书 / 知乎）',
          'Copy as WeChat / Rich Article Layout'
        ),
        keywords: ['wechat', 'mp', '公众号', '排版'],
        run: () => void handleCopyWeChatHtml(activeDoc),
      },
      {
        id: 'copy-rich',
        label: tr('复制为富文本格式', 'Copy as Rich Text'),
        keywords: ['rich', 'copy', '富文本'],
        run: () => void handleCopyRichText(activeDoc),
      },
      {
        id: 'export-html',
        label: tr('导出独立 HTML 文件', 'Export Standalone HTML'),
        keywords: ['html', 'export'],
        run: () => void handleExportHtml(activeDoc),
      },
      {
        id: 'export-docx',
        label: tr('导出 Word (.docx) 文件', 'Export Word (.docx)'),
        keywords: ['docx', 'word', 'export'],
        run: () => void handleExportDocx(activeDoc),
      },
      {
        id: 'print-pdf',
        label: tr('打印 / 导出 PDF', 'Print / Export PDF'),
        keywords: ['print', 'pdf'],
        run: () => handlePrintPdf(activeDoc.id),
      },
      {
        id: 'mode-preview',
        label: tr('切换到「直接预览」模式', 'Switch to Preview Mode'),
        shortcut: 'Ctrl+1',
        keywords: ['preview', '预览'],
        run: () => handleSwitchMode('preview'),
      },
      {
        id: 'mode-source',
        label: tr('切换到「源代码」模式', 'Switch to Source Mode'),
        shortcut: 'Ctrl+2',
        keywords: ['source', '源码'],
        run: () => handleSwitchMode('source'),
      },
      {
        id: 'mode-split',
        label: tr('切换到「双屏」模式', 'Switch to Split Mode'),
        shortcut: 'Ctrl+3',
        keywords: ['split', '双屏'],
        run: () => handleSwitchMode('split'),
      },
      {
        id: 'open-settings',
        label: tr('打开偏好设置', 'Open Preferences'),
        shortcut: 'Ctrl+,',
        keywords: ['settings', 'config', 'preferences', '设置'],
        run: () => openSettingsAt('appearance'),
      },
      {
        id: 'check-updates',
        label: tr('检查更新（打开系统与关于）', 'Check for Updates'),
        keywords: ['update', 'release', 'version', '检查更新', '升级'],
        run: handleCheckUpdatesFromMenu,
      },
      {
        id: 'open-shortcuts',
        label: tr('打开快捷键速查', 'Open Keyboard Shortcuts'),
        shortcut: 'Ctrl+/',
        keywords: ['shortcuts', 'keys', '快捷键'],
        run: () => setShortcutsOpen(true),
      },
      ...MINIMALIST_THEMES.map((t) => {
        const meta = localizeThemeMeta(t, isEn);
        return {
          id: `theme-${t.id}`,
          label: tr(`切换风格：${t.name}`, `Switch Style: ${meta.name}`),
          description: `${meta.badge} · ${meta.subtitle}${
            theme === t.id ? tr(' · 当前使用', ' · Active') : ''
          }`,
          keywords: [
            'theme',
            'style',
            '主题',
            '风格',
            t.id,
            t.name,
            meta.name,
            t.style.styleBadge,
            meta.badge,
            t.isDark ? 'dark 暗色' : 'light 亮色',
          ],
          run: () => {
            setTheme(t.id);
            showToast(
              tr(
                `已切换风格：${t.name}（${t.style.styleBadge}）`,
                `Switched style: ${meta.name} (${meta.badge})`
              )
            );
          },
        };
      }),
    ],
    [
      activeDoc,
      activeDocKind,
      handleCheckUpdatesFromMenu,
      handleCopyRichText,
      handleCopyWeChatHtml,
      handleCreateDoc,
      handleCreateSheetDoc,
      handleCreateTodoDoc,
      handleCreateWordDoc,
      handleExportDocx,
      handleExportEpub,
      handleExportHtml,
      handleExportZipBundle,
      launchQuickDocs,
      handleFormatActiveJson,
      handleFormatMarkdown,
      handleOpenLocalFile,
      handlePickWorkspaceFolder,
      handlePrintPdf,
      handleSaveDoc,
      handleSwitchMode,
      handleUpdateSettings,
      isEn,
      openSettingsAt,
      settings.focusMode,
      settings.outlineOpen,
      showToast,
      theme,
      tr,
      zenMode,
    ]
  );

  const handleJumpToHeading = (heading: HeadingItem) => {
    if (mode === 'source') {
      sourceEditorRef.current?.jumpToLine(heading.line);
      return;
    }
    const targetEl = document.getElementById(heading.id);
    if (targetEl) {
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    if (mode === 'split') {
      sourceEditorRef.current?.jumpToLine(heading.line);
    }
  };

  const isExternalFileDrag = (dt: DataTransfer | null | undefined): boolean => {
    if (isInternalDragRef.current || !dt) return false;
    return Array.from(dt.types || []).includes('Files');
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    const externalFilesDrag = isExternalFileDrag(e.dataTransfer);
    isInternalDragRef.current = false;
    externalDragDepthRef.current = 0;
    setIsDraggingOver(false);
    if (!externalFilesDrag) return;
    e.preventDefault();
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length === 0) return;

    const imageFiles = files.filter(
      (f) => f.type.startsWith('image/') || detectDocKindFromName(f.name) === 'image'
    );
    if (imageFiles.length > 0) {
      if (
        e.shiftKey ||
        activeDocKind === 'pdf' ||
        activeDocKind === 'image' ||
        activeDocKind === 'app' ||
        activeDocKind === 'dxf' ||
        activeDocKind === 'har' ||
        activeDocKind === 'todo' ||
        activeDocKind === 'diary' ||
        activeDocKind === 'daily' ||
        activeDocKind === 'launch'
      ) {
        for (const imgFile of imageFiles) {
          void handleImportFile(imgFile);
        }
      } else if (activeDocKind === 'docx') {
        void wordEditorRef.current?.insertImages(imageFiles);
      } else {
        void handleUploadImages(imageFiles);
      }
      return;
    }

    const docFile = files.find((f) =>
      /\.(md|markdown|txt|docx|xlsx|csv|tsv|epub|ipa|apk|todo|diary|daily|launch|dxf|har|json|ya?ml|toml|ini|log|zip|pdf|png|jpe?g|webp|gif|bmp|svg|ico|avif)$/i.test(
        f.name
      )
    );
    if (docFile) {
      void handleImportFile(docFile);
    }
  };

  const pendingCloseDoc = pendingCloseDocId
    ? documents.find((d) => d.id === pendingCloseDocId) || null
    : null;

  return (
    <I18nProvider
      language={appLang}
      onChangeLanguage={(nextLang) => handleUpdateSettings({ language: nextLang })}
    >
    <div
      onDragEnter={(e) => {
        if (!isExternalFileDrag(e.dataTransfer)) return;
        e.preventDefault();
        externalDragDepthRef.current += 1;
        setIsDraggingOver(true);
      }}
      onDragOver={(e) => {
        if (!isExternalFileDrag(e.dataTransfer)) return;
        e.preventDefault();
        if (!isDraggingOver) setIsDraggingOver(true);
      }}
      onDragLeave={(e) => {
        if (!isExternalFileDrag(e.dataTransfer)) {
          externalDragDepthRef.current = 0;
          setIsDraggingOver(false);
          return;
        }
        externalDragDepthRef.current = Math.max(0, externalDragDepthRef.current - 1);
        const leavingRoot =
          !e.relatedTarget || !e.currentTarget.contains(e.relatedTarget as Node);
        if (externalDragDepthRef.current === 0 || leavingRoot) {
          externalDragDepthRef.current = 0;
          setIsDraggingOver(false);
        }
      }}
      onDrop={handleDrop}
      className="print-canvas h-full w-full flex overflow-hidden font-ui bg-canvas text-ink relative"
    >
      {/* Hidden input fallback for browsers & cross-origin iframes without File System Access API */}
      <input
        ref={browserFileInputRef}
        type="file"
        accept=".md,.markdown,.txt,.docx,.xlsx,.csv,.tsv,.epub,.ipa,.apk,.todo,.diary,.daily,.launch,.dxf,.har,.json,.yaml,.yml,.toml,.ini,.log,.zip,.pdf,.png,.jpg,.jpeg,.webp,.gif,.bmp,.svg,.svgz,.ico,.avif"
        aria-label={tr(
          '打开本地文档（Markdown / 工作日报 / 项目启动台 / 待办卡片 / 日记本 / CAD 图纸 / Word / 表格 / EPUB / IPA / APK / PDF / 配置 / ZIP）',
          'Open local file (Markdown / Worklog / Launcher / Todo / Diary / CAD / Word / Spreadsheet / EPUB / IPA / APK / PDF / Config / ZIP)'
        )}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            void handleImportFile(file);
            e.target.value = '';
          }
        }}
      />
      <input
        ref={(el) => {
          browserDirInputRef.current = el;
          if (el) {
            el.setAttribute('webkitdirectory', '');
            el.setAttribute('directory', '');
          }
        }}
        type="file"
        multiple
        aria-label={tr('导入本地项目文件夹', 'Import local project folder')}
        className="hidden"
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          if (files.length > 0) {
            const built = buildVirtualWorkspaceFromFileList(files);
            if (built) {
              mountWorkspaceFolderResult(built, true);
            }
          }
          e.target.value = '';
        }}
      />

      {/* Subtle Minimalist Drag-and-Drop Overlay */}
      {isDraggingOver && (
        <div className="pointer-events-none fixed inset-3 z-50 rounded-2xl border-2 border-dashed border-accent bg-canvas/80 flex items-center justify-center">
          <span className="text-sm font-medium text-ink">
            {tr(
              '松开以打开文件或挂载文件夹（支持 Markdown / APK / IPA / Word / PDF / 表格 / 图纸 / 图片）',
              'Drop to open files or mount folders (Markdown / APK / IPA / Word / PDF / Sheet / CAD / Images)'
            )}
          </span>
        </div>
      )}

      {/* Workspace Column: AGY-Style Top Nav + Drawer & Editor Canvas */}
      <div className="print-canvas flex-1 flex flex-col min-w-0 min-h-0">
        {!zenMode && (
          <TopHeader
            documents={documents}
            activeDocId={activeDoc.id}
            sidebarOpen={sidebarOpen}
            onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
            onOpenSettings={() => openSettingsAt('appearance')}
            onOpenShortcuts={() => setShortcutsOpen(true)}
            onOpenLocalFile={handleOpenLocalFile}
            onPickWorkspaceFolder={() => {
              void handlePickWorkspaceFolder();
            }}
            onOpenGlobalSearch={() => {
              setGlobalSearchSeedQuery(undefined);
              setGlobalSearchOpen(true);
            }}
            onOpenCommandPalette={(paletteMode) =>
              setPaletteState({ open: true, mode: paletteMode })
            }
            onCheckUpdates={handleCheckUpdatesFromMenu}
            hasUpdateAvailable={
              updateController.updateResult?.status === 'update-available'
            }
            onSelectDoc={(id) => {
              if (id !== activeDoc.id) {
                void handleAutoSaveDoc(activeDoc.id);
              }
              setActiveDocId(id);
            }}
            onCreateDoc={handleCreateDoc}
            onCreateWordDoc={handleCreateWordDoc}
            onCreateSheetDoc={handleCreateSheetDoc}
            onCreateTodoDoc={handleCreateTodoDoc}
            onCreateDiaryDoc={handleCreateDiaryDoc}
            onCreateDailyDoc={handleCreateDailyDoc}
            onCreateLaunchDoc={handleCreateLaunchDoc}
            onCreateFileByType={handleCreateDocByType}
            onCloseDoc={requestCloseDoc}
            onCloseOtherDocs={handleCloseOtherDocs}
            onCloseRightDocs={handleCloseRightDocs}
            onTogglePinDoc={handleTogglePinDoc}
            onRenameDoc={(id, nextTitle) => {
              void handleRenameDoc(id, nextTitle);
            }}
            onSaveDoc={(id) => {
              void handleSaveDoc(id, false);
            }}
            onCopyDocPath={(doc) => {
              void handleCopyDocPath(doc);
            }}
            onRevealDoc={handleRevealDoc}
            onExportHtml={(doc) => {
              void handleExportHtml(doc);
            }}
            onExportDocx={(doc) => {
              void handleExportDocx(doc);
            }}
            onExportEpub={(doc) => {
              void handleExportEpub(doc);
            }}
            onExportZipBundle={(doc) => {
              void handleExportZipBundle(doc);
            }}
            onExportMarkdownTablesToXlsx={(doc) => {
              void handleExportMarkdownTablesToXlsx(doc);
            }}
            onConvertWordToMarkdown={handleConvertWordToMarkdown}
            onConvertSheetToMarkdown={handleConvertSheetToMarkdown}
            onPrintPdf={handlePrintPdf}
            onFormatMarkdown={handleFormatMarkdown}
            onCopyRichText={(doc) => {
              void handleCopyRichText(doc);
            }}
            onCopyWeChatHtml={(doc) => {
              void handleCopyWeChatHtml(doc);
            }}
            onOpenHistory={(doc) => setHistoryDocId(doc.id)}
            outlineOpen={Boolean(settings.outlineOpen)}
            onToggleOutline={() => {
              const nextOpen = !settings.outlineOpen;
              handleUpdateSettings({ outlineOpen: nextOpen });
              if (nextOpen) {
                setCommentsOpen(false);
              }
            }}
            commentsOpen={activeDocKind === 'markdown' && commentsOpen}
            openCommentsCount={activeDocKind === 'markdown' ? openCommentsCount : 0}
            onToggleComments={
              activeDocKind === 'markdown'
                ? () => {
                    setCommentsOpen((prev) => {
                      const next = !prev;
                      if (next && settings.outlineOpen) {
                        handleUpdateSettings({ outlineOpen: false });
                      }
                      return next;
                    });
                  }
                : undefined
            }
            secondarySplitOpen={Boolean(
              secondaryDocId && documents.some((d) => d.id === secondaryDocId)
            )}
            onToggleSecondarySplit={() => {
              setSecondaryDocId((cur) => {
                if (cur && documents.some((d) => d.id === cur)) return null;
                const preferredNote = documents.find(
                  (d) => d.id !== activeDoc.id && getDocumentKind(d) === 'markdown'
                );
                const fallbackOther = documents.find((d) => d.id !== activeDoc.id);
                return preferredNote?.id || fallbackOther?.id || null;
              });
            }}
            zenMode={zenMode}
            onToggleZenMode={() => setZenMode((p) => !p)}
            onReorderDocs={handleReorderDocs}
            onDropSidebarPayload={(payload) => {
              void handleDropSidebarPayload(payload, 'primary');
            }}
            newFileTargetLabel={newFileTargetLabel}
            onRequestCloseWindow={() => {
              void handleRequestCloseWindow();
            }}
            mode={mode}
            onModeChange={handleSwitchMode}
            todoViewMode={todoViewMode}
            onTodoViewModeChange={handleTodoViewModeChange}
          />
        )}

        {zenMode && (
          <button
            type="button"
            onClick={() => setZenMode(false)}
            className="no-print fixed top-3 right-4 z-40 px-2.5 py-1 rounded-lg border border-hairline bg-surface/85 backdrop-blur-sm text-[11px] text-ink-secondary hover:text-ink hover:bg-surface shadow-sm opacity-35 hover:opacity-100 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
          >
            {tr('退出禅模式 (Esc / Alt+Z)', 'Exit Zen Mode (Esc / Alt+Z)')}
          </button>
        )}

        <div
          className={`print-canvas flex-1 flex min-h-0 relative ${
            isResizingSidebar ? 'select-none' : ''
          }`}
        >
          {!zenMode && sidebarOpen && (
            <div
              className="no-print fixed inset-0 z-10 bg-black/25 sm:hidden"
              onClick={() => setSidebarOpen(false)}
              aria-hidden="true"
            />
          )}

          <Sidebar
            open={!zenMode && sidebarOpen}
            width={sidebarWidth}
            documents={documents}
            activeDocId={activeDoc.id}
            activeDocFilePath={activeDoc.filePath}
            onSelectDoc={(id) => {
              if (id !== activeDoc.id) {
                void handleAutoSaveDoc(activeDoc.id);
              }
              setActiveDocId(id);
              if (window.innerWidth < 640) {
                setSidebarOpen(false);
              }
            }}
            onCloseDoc={requestCloseDoc}
            onCloseOtherDocs={handleCloseOtherDocs}
            onTogglePinDoc={handleTogglePinDoc}
            pinnedFiles={pinnedFiles}
            onTogglePinFilePath={handleTogglePinFilePath}
            onOpenPinnedFile={(entry) => {
              void handleOpenRecentFile(
                {
                  title: entry.title,
                  filePath: entry.filePath,
                  openedAt: entry.pinnedAt,
                },
                { pin: true }
              );
            }}
            onRenameDoc={(id, nextTitle) => {
              void handleRenameDoc(id, nextTitle);
            }}
            onRenameFileByPath={(filePath, nextTitle) => {
              void handleRenameFileByPath(filePath, nextTitle);
            }}
            onSaveDoc={(id) => {
              void handleSaveDoc(id, false);
            }}
            onCopyDocPath={(filePath) => {
              void handleCopyPathString(filePath);
            }}
            onRevealDoc={handleRevealDoc}
            onExportHtml={(doc) => {
              void handleExportHtml(doc);
            }}
            onConvertWordToMarkdown={handleConvertWordToMarkdown}
            onPrintPdf={handlePrintPdf}
            onFormatMarkdown={handleFormatMarkdown}
            onCopyRichText={(doc) => {
              void handleCopyRichText(doc);
            }}
            onCopyWeChatHtml={(doc) => {
              void handleCopyWeChatHtml(doc);
            }}
            onOpenHistory={(doc) => setHistoryDocId(doc.id)}
            onSearchTag={(tag) => {
              setGlobalSearchSeedQuery(tag);
              setGlobalSearchOpen(true);
            }}
            recentFiles={recentFiles}
            onOpenRecentFile={(entry, options) => {
              void handleOpenRecentFile(entry, options);
            }}
            onClearRecentFiles={() => setRecentFiles([])}
            workspaceFolders={workspaceFolders}
            onPickWorkspaceFolder={() => {
              void handlePickWorkspaceFolder();
            }}
            onRequestRemoveWorkspaceFolder={(folderId) =>
              setPendingRemoveFolderId(folderId)
            }
            onRefreshWorkspaceFolder={(folderId) =>
              handleRefreshWorkspaceFolder(folderId, false)
            }
            onCreateFileInFolder={handleCreateFileInFolder}
            onCreateSubfolderInFolder={handleCreateSubfolderInFolder}
            onTrashWorkspaceFile={handleTrashWorkspaceFile}
            onMoveWorkspaceFile={handleMoveWorkspaceFile}
            onOpenWorkspaceEntry={(entry, options) => {
              void handleOpenWorkspaceEntry(entry, options);
            }}
            onUpdateProjectSettings={handleUpdateProjectSettings}
            githubToken={githubSyncToken}
            onGithubTokenChange={setGithubSyncToken}
            onSyncProjectWithGitHub={handleSyncProjectWithGitHub}
            onInitAndCreateGitHubRepo={handleInitAndCreateGitHubRepo}
            revealFolderTarget={revealFolderTarget}
          />

          {!zenMode && sidebarOpen && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label={tr('拖动调整侧边栏宽度', 'Drag to resize sidebar')}
              title={tr(
                '左右拖动调整侧栏宽度（双击恢复默认宽度）',
                'Drag to resize sidebar (double-click to reset)'
              )}
              onMouseDown={(e) => {
                e.preventDefault();
                setIsResizingSidebar(true);
              }}
              onDoubleClick={() => setSidebarWidth(240)}
              className="no-print hidden sm:flex w-2 -mx-1 z-30 cursor-col-resize items-center justify-center shrink-0 group hover:bg-accent/15 transition-colors"
            >
              <div
                className={`w-px h-full transition-colors ${
                  isResizingSidebar
                    ? 'bg-accent'
                    : 'bg-transparent group-hover:bg-accent'
                }`}
              />
            </div>
          )}

          {(() => {
            const pointerDragState = sidebarPointerDragState;
            if (!pointerDragState) return null;
            const hit = pointerDragState.hitTarget;
            const actionBadge =
              hit?.kind === 'folder-move'
                ? tr('移动到此目录', 'Move to folder')
                : hit?.kind === 'secondary-pane' ||
                    (hit?.kind === 'main-viewport' && hit.zone === 'secondary')
                  ? tr('右侧分屏打开', 'Split Open')
                  : hit?.kind === 'main-viewport' || hit?.kind === 'header-tabs'
                    ? tr('松开打开', 'Open')
                    : null;
            return (
              <div
                aria-hidden="true"
                data-testid="sidebar-pointer-drag-ghost"
                style={{
                  left: `${Math.min(window.innerWidth - 220, Math.max(8, pointerDragState.clientX + 14))}px`,
                  top: `${Math.min(window.innerHeight - 44, Math.max(8, pointerDragState.clientY + 12))}px`,
                }}
                className="no-print pointer-events-none fixed z-[90] max-w-[260px] px-2.5 py-1.5 rounded-lg border border-accent/50 bg-surface/95 text-ink shadow-lg backdrop-blur-xs flex items-center gap-1.5 text-xs font-medium"
              >
                <FileTypeIcon
                  fileName={pointerDragState.fileNameHint}
                  className="w-3.5 h-3.5 shrink-0"
                />
                <span className="truncate">{pointerDragState.label}</span>
                {actionBadge && (
                  <span className="ml-1 px-1.5 py-0.5 rounded bg-accent/15 text-accent text-[10px] shrink-0">
                    {actionBadge}
                  </span>
                )}
              </div>
            );
          })()}

          <main
            ref={mainViewportRef}
            data-sidebar-drop-target="main-viewport"
            onDragOver={(e) => {
              if (!hasSidebarOpenDrag(e.dataTransfer)) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'copy';
              const hasActiveSplit = Boolean(
                !zenMode &&
                  secondaryDocId &&
                  documents.some((d) => d.id === secondaryDocId)
              );
              const nextZone = resolveViewportDropZone(
                e.currentTarget.getBoundingClientRect(),
                e.clientX,
                hasActiveSplit
              );
              if (viewportDropZone !== nextZone) {
                setViewportDropZone(nextZone);
              }
            }}
            onDragLeave={(e) => {
              if (
                !e.relatedTarget ||
                !e.currentTarget.contains(e.relatedTarget as Node)
              ) {
                setViewportDropZone(null);
              }
            }}
            onDragEnd={() => {
              setViewportDropZone(null);
            }}
            onDrop={(e) => {
              if (!hasSidebarOpenDrag(e.dataTransfer)) return;
              const payload = extractSidebarDragPayload(e.dataTransfer);
              const hasActiveSplit = Boolean(
                !zenMode &&
                  secondaryDocId &&
                  documents.some((d) => d.id === secondaryDocId)
              );
              const dropZone = resolveViewportDropZone(
                e.currentTarget.getBoundingClientRect(),
                e.clientX,
                hasActiveSplit
              );
              setViewportDropZone(null);
              setActiveSidebarDragPayload(null);
              if (payload) {
                e.preventDefault();
                e.stopPropagation();
                void handleDropSidebarPayload(payload, dropZone);
              }
            }}
            className="print-canvas flex-1 flex min-w-0 min-h-0 relative"
          >
            {/* Sidebar-to-Viewport Drag & Drop Zone Overlay */}
            {effectiveViewportDropZone && (
              <div
                aria-hidden="true"
                data-testid="viewport-drop-overlay"
                className={`no-print pointer-events-none absolute z-40 rounded-xl border-2 border-dashed border-accent flex flex-col items-center justify-center gap-1 transition-all duration-100 ${
                  effectiveViewportDropZone === 'secondary'
                    ? 'top-2.5 bottom-2.5 right-2.5 w-[38%] min-w-[220px] bg-accent/10'
                    : 'inset-2.5 bg-canvas/75'
                }`}
              >
                <span className="px-3 py-1.5 rounded-lg border border-hairline bg-surface text-xs font-medium text-ink shadow-sm">
                  {effectiveViewportDropZone === 'secondary'
                    ? tr('松开在右侧对照分栏打开', 'Drop to open in side-by-side split pane')
                    : tr('松开在当前视图打开', 'Drop to open in active pane')}
                </span>
                {effectiveViewportDropZone === 'primary' &&
                  !(
                    !zenMode &&
                    secondaryDocId &&
                    documents.some((d) => d.id === secondaryDocId)
                  ) && (
                    <span className="text-[11px] text-ink-secondary bg-surface/90 px-2 py-0.5 rounded">
                      {tr(
                        '拖向右侧边缘可分屏对照打开',
                        'Drag near the right edge to open side-by-side'
                      )}
                    </span>
                  )}
              </div>
            )}
            {/* External Disk Change Banner */}
            {externalChangePrompt && externalChangePrompt.docId === activeDoc.id && (
              <div className="no-print absolute top-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2.5 px-3.5 py-2 rounded-xl border border-hairline bg-surface shadow-lg text-xs text-ink">
                <span>
                  {tr(
                    `磁盘上的「${externalChangePrompt.title}」已被外部修改`,
                    `"${externalChangePrompt.title}" was modified externally on disk`
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const { docId, diskContent } = externalChangePrompt;
                    diskBaselineRef.current.set(docId, diskContent);
                    setDocuments((prev) =>
                      prev.map((d) =>
                        d.id === docId
                          ? { ...d, content: diskContent, isDirty: false }
                          : d
                      )
                    );
                    setExternalChangePrompt(null);
                    showToast(tr('已重新加载磁盘最新版本', 'Reloaded latest version from disk'));
                  }}
                  className="px-2 py-1 rounded-md bg-accent text-accent-fg font-medium hover:opacity-90 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {tr('重新加载', 'Reload')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    diskBaselineRef.current.set(
                      externalChangePrompt.docId,
                      externalChangePrompt.diskContent
                    );
                    setExternalChangePrompt(null);
                  }}
                  className="px-2 py-1 rounded-md border border-hairline text-ink-secondary hover:text-ink hover:bg-subtle whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {tr('保留当前', 'Keep Current')}
                </button>
              </div>
            )}
            <FindReplaceBar
              open={findOpen}
              mode={mode}
              query={findQuery}
              replacement={findReplacement}
              caseSensitive={findCaseSensitive}
              wholeWord={findWholeWord}
              useRegex={findUseRegex}
              regexError={findRegexError}
              matchCount={activeMatchCount}
              activeMatchIndex={safeMatchIndex}
              focusTarget={findFocusTarget}
              focusTrigger={findFocusTrigger}
              onQueryChange={(next) => {
                setFindQuery(next);
                setFindMatchIndex(0);
                if (next && mode !== 'preview' && !validateSearchRegex(next, findUseRegex)) {
                  const nextMatches = findTextMatches(activeDoc.content, next, {
                    caseSensitive: findCaseSensitive,
                    wholeWord: findWholeWord,
                    useRegex: findUseRegex,
                  });
                  if (nextMatches.length > 0) {
                    focusSourceOnMatch(nextMatches[0]);
                  }
                }
              }}
              onReplacementChange={setFindReplacement}
              onToggleCaseSensitive={() => {
                setFindCaseSensitive((prev) => !prev);
                setFindMatchIndex(0);
              }}
              onToggleWholeWord={() => {
                setFindWholeWord((prev) => !prev);
                setFindMatchIndex(0);
              }}
              onToggleRegex={() => {
                setFindUseRegex((prev) => !prev);
                setFindMatchIndex(0);
              }}
              onFindPrev={handleFindPrev}
              onFindNext={handleFindNext}
              onReplaceOne={handleReplaceOne}
              onReplaceAll={handleReplaceAll}
              onClose={() => {
                setFindOpen(false);
                if (mode !== 'preview') {
                  const currentMatch = sourceSearchMatches[safeMatchIndex];
                  if (currentMatch) {
                    focusSourceOnMatch(currentMatch, true);
                  } else {
                    sourceEditorRef.current?.focus();
                  }
                }
              }}
            />

            <ErrorBoundary
              scopeLabel={activeDoc.title || tr('当前文档', 'Current Document')}
              resetKey={activeDoc.id}
              fallbackActionLabel={
                activeDocKind === 'markdown'
                  ? tr('切换到源码模式', 'Switch to Source Mode')
                  : undefined
              }
              onFallbackAction={
                activeDocKind === 'markdown' ? () => handleSwitchMode('source') : undefined
              }
            >
            {activeDocKind === 'docx' && (
              <div className="print-canvas flex-1 min-w-0 min-h-0 flex">
                <Suspense
                  fallback={
                    <div className="flex-1 flex items-center justify-center bg-canvas text-xs text-ink-muted">
                      {tr('正在加载 Word 编辑器...', 'Loading Word Editor...')}
                    </div>
                  }
                >
                  <WordEditor
                    ref={wordEditorRef}
                    docId={activeDoc.id}
                    html={activeDoc.content}
                    onChange={(next) => updateDocumentContent(activeDoc.id, next)}
                    onEditorBlur={() => {
                      scheduleEditorBlurAutoSave(activeDoc.id);
                    }}
                    onNotify={showToast}
                  />
                </Suspense>
              </div>
            )}

            {activeDocKind === 'pdf' && (
              <div className="print-canvas flex-1 min-w-0 min-h-0 flex">
                <Suspense
                  fallback={
                    <div className="flex-1 flex items-center justify-center bg-canvas text-xs text-ink-muted">
                      {tr('正在加载 PDF 阅读器...', 'Loading PDF Viewer...')}
                    </div>
                  }
                >
                  <PdfViewer
                    ref={pdfViewerRef}
                    docId={activeDoc.id}
                    title={activeDoc.title}
                    filePath={activeDoc.filePath}
                    onConvertToMarkdown={handleOpenConvertedMarkdown}
                    onConvertToWord={handleOpenConvertedWord}
                    onInsertExcerptToNote={(snippet) => {
                      const targetNote =
                        (secondaryDocId
                          ? documents.find(
                              (d) =>
                                d.id === secondaryDocId &&
                                getDocumentKind(d) === 'markdown'
                            )
                          : null) ||
                        documents.find((d) => getDocumentKind(d) === 'markdown');
                      if (targetNote) {
                        const sep = targetNote.content.endsWith('\n') ? '\n' : '\n\n';
                        setDocuments((prev) =>
                          prev.map((d) =>
                            d.id === targetNote.id
                              ? {
                                  ...d,
                                  content: `${d.content}${sep}${snippet}`,
                                  updatedAt: Date.now(),
                                  isDirty: true,
                                }
                              : d
                          )
                        );
                        setSecondaryDocId(targetNote.id);
                        showToast(
                          tr(
                            `已摘录到笔记「${targetNote.title || '无标题'}」`,
                            `Inserted excerpt into "${targetNote.title || 'Untitled'}"`
                          )
                        );
                      } else {
                        handleOpenConvertedMarkdown(
                          `# ${activeDoc.title || 'PDF'} ${tr('摘录笔记', 'Excerpts')}\n\n${snippet}`,
                          `${activeDoc.title || 'PDF'} ${tr('摘录', 'Excerpts')}`
                        );
                      }
                    }}
                    onOutlineChange={setPdfOutlineItems}
                    onNotify={showToast}
                  />
                </Suspense>
              </div>
            )}

            {activeDocKind === 'image' && (
              <div className="print-canvas flex-1 min-w-0 min-h-0 flex flex-col">
                <Suspense
                  fallback={
                    <div className="flex-1 flex items-center justify-center bg-canvas text-xs text-ink-muted">
                      {tr('正在加载图片工作台...', 'Loading Image Studio...')}
                    </div>
                  }
                >
                  <ImageViewer
                    docId={activeDoc.id}
                    title={activeDoc.title}
                    filePath={activeDoc.filePath}
                    siblingIndex={siblingNavState.index}
                    siblingCount={siblingNavState.count}
                    onNavigateSibling={(delta) => {
                      void handleNavigateSiblingImage(delta);
                    }}
                    onRevealDoc={handleRevealDoc}
                    onInsertIntoDocument={(file) => {
                      const targetNote =
                        (secondaryDocId
                          ? documents.find(
                              (d) =>
                                d.id === secondaryDocId &&
                                getDocumentKind(d) === 'markdown'
                            )
                          : null) ||
                        documents.find((d) => getDocumentKind(d) === 'markdown');
                      if (!targetNote) {
                        showToast(
                          tr(
                            '请先新建或打开一篇 Markdown 文稿后再插入图片',
                            'Create or open a Markdown document before inserting an image'
                          )
                        );
                        return;
                      }
                      const appendInsertedImage = (altText: string, markdownSrc: string) => {
                        setDocuments((prev) =>
                          prev.map((d) => {
                            if (d.id !== targetNote.id) return d;
                            const res = insertImageMarkdown(
                              d.content,
                              d.content.length,
                              d.content.length,
                              altText,
                              markdownSrc
                            );
                            return {
                              ...d,
                              content: res.value,
                              updatedAt: Date.now(),
                              isDirty: true,
                            };
                          })
                        );
                        setSecondaryDocId(targetNote.id);
                        showToast(
                          tr(
                            `已将图片插入「${targetNote.title || '无标题'}」`,
                            `Inserted image into "${targetNote.title || 'Untitled'}"`
                          )
                        );
                      };

                      if (
                        isTauriNativeClient() &&
                        activeDoc.filePath &&
                        !settings.imageHostEnabled
                      ) {
                        const localSrc = activeDoc.filePath.replace(/\\/g, '/');
                        const altText =
                          (activeDoc.title || file.name)
                            .replace(/\.[^.]+$/, '')
                            .replace(/[[\]\n\r]/g, '')
                            .trim() || tr('图片', 'image');
                        appendInsertedImage(altText, localSrc);
                        return;
                      }

                      void persistImagesForDoc(targetNote, [file]).then((items) => {
                        if (!items || items.length === 0) return;
                        appendInsertedImage(items[0].altText, items[0].markdownSrc);
                      });
                    }}
                    onNotify={showToast}
                  />
                </Suspense>
              </div>
            )}

            {activeDocKind === 'sheet' && (
              <div className="print-canvas flex-1 min-w-0 min-h-0 flex overflow-hidden">
                <Suspense
                  fallback={
                    <div className="flex-1 flex items-center justify-center bg-canvas text-xs text-ink-muted">
                      {tr('正在加载表格编辑器...', 'Loading Spreadsheet Editor...')}
                    </div>
                  }
                >
                  <SpreadsheetViewer
                    ref={spreadsheetViewerRef}
                    docId={activeDoc.id}
                    title={activeDoc.title}
                    serializedContent={activeDoc.content}
                    onChange={updateActiveContent}
                    onSaveSheet={() => {
                      void handleSaveDoc(activeDoc.id, false);
                    }}
                    onExportCsv={(csvText, sheetName) => {
                      const safeSheet =
                        sheetName.replace(/[\\/:*?"<>|]/g, '_') || 'Sheet1';
                      const bomBytes = encodeTextWithEncoding(csvText, 'UTF-8 BOM');
                      const sheetBase = activeDoc.title || tr('表格', 'Workbook');
                      triggerBinaryDownload(
                        `${sheetBase}_${safeSheet}.csv`,
                        'text/csv;charset=utf-8',
                        bomBytes
                      );
                      showToast(
                        tr(
                          `已导出 CSV：${sheetBase}_${safeSheet}.csv`,
                          `Exported CSV: ${sheetBase}_${safeSheet}.csv`
                        )
                      );
                    }}
                    onConvertToMarkdown={handleOpenConvertedMarkdown}
                    onNotify={showToast}
                  />
                </Suspense>
              </div>
            )}

            {activeDocKind === 'epub' && (
              <div className="print-canvas flex-1 min-w-0 min-h-0 flex">
                <Suspense
                  fallback={
                    <div className="flex-1 flex items-center justify-center bg-canvas text-xs text-ink-muted">
                      {tr('正在加载 EPUB 阅读器...', 'Loading EPUB Reader...')}
                    </div>
                  }
                >
                  <EpubViewer
                    ref={epubViewerRef}
                    docId={activeDoc.id}
                    title={activeDoc.title}
                    filePath={activeDoc.filePath}
                    proseFontClass={effectiveProseFontClass}
                    onConvertToMarkdown={handleOpenConvertedMarkdown}
                    onInsertExcerptToNote={(snippet) => {
                      const targetNote =
                        (secondaryDocId
                          ? documents.find(
                              (d) =>
                                d.id === secondaryDocId &&
                                getDocumentKind(d) === 'markdown'
                            )
                          : null) ||
                        documents.find((d) => getDocumentKind(d) === 'markdown');
                      if (targetNote) {
                        const sep = targetNote.content.endsWith('\n') ? '\n' : '\n\n';
                        setDocuments((prev) =>
                          prev.map((d) =>
                            d.id === targetNote.id
                              ? {
                                  ...d,
                                  content: `${d.content}${sep}${snippet}`,
                                  updatedAt: Date.now(),
                                  isDirty: true,
                                }
                              : d
                          )
                        );
                        setSecondaryDocId(targetNote.id);
                        showToast(
                          tr(
                            `已摘录到笔记「${targetNote.title || '无标题'}」`,
                            `Inserted excerpt into "${targetNote.title || 'Untitled'}"`
                          )
                        );
                      } else {
                        handleOpenConvertedMarkdown(
                          `# ${activeDoc.title || tr('电子书', 'Book')} ${tr('读书摘录', 'Excerpts')}\n\n${snippet}`,
                          `${activeDoc.title || tr('电子书', 'Book')} ${tr('摘录', 'Excerpts')}`
                        );
                      }
                    }}
                    onOutlineChange={setEpubOutlineItems}
                    onActiveChapterChange={setActiveEpubOutlineId}
                    onNotify={showToast}
                  />
                </Suspense>
              </div>
            )}

            {activeDocKind === 'app' && (
              <div className="print-canvas flex-1 min-w-0 min-h-0 flex">
                <Suspense
                  fallback={
                    <div className="flex-1 flex items-center justify-center bg-canvas text-xs text-ink-muted">
                      {tr('正在解析安装包...', 'Parsing App Package...')}
                    </div>
                  }
                >
                  <AppPackageViewer
                    docId={activeDoc.id}
                    title={activeDoc.title}
                    filePath={activeDoc.filePath}
                    viewMode={mode === 'source' ? 'source' : 'preview'}
                    onViewModeChange={(nextMode) => setMode(nextMode)}
                    onConvertToMarkdown={handleOpenConvertedMarkdown}
                    onNotify={showToast}
                  />
                </Suspense>
              </div>
            )}

            {activeDocKind === 'dxf' && (
              <div className="print-canvas flex-1 min-w-0 min-h-0 flex">
                <Suspense
                  fallback={
                    <div className="flex-1 flex items-center justify-center bg-canvas text-xs text-ink-muted">
                      {tr('正在加载 2D DXF 看图器...', 'Loading 2D DXF Viewer...')}
                    </div>
                  }
                >
                  <DxfViewer
                    docId={activeDoc.id}
                    title={activeDoc.title}
                    filePath={activeDoc.filePath}
                    fallbackText={activeDoc.content}
                    viewMode={mode === 'source' ? 'source' : 'preview'}
                    onViewModeChange={(nextMode) => setMode(nextMode)}
                    onConvertToMarkdown={handleOpenConvertedMarkdown}
                    onNotify={showToast}
                  />
                </Suspense>
              </div>
            )}

            {activeDocKind === 'har' && (
              <div className="print-canvas flex-1 min-w-0 min-h-0 flex">
                {mode === 'source' ? (
                  <div className="flex-1 min-w-0 min-h-0 flex flex-col">
                    <SourceEditor
                      ref={sourceEditorRef}
                      docId={activeDoc.id}
                      language="json"
                      value={activeDoc.content}
                      onChange={() => {}}
                      showLineNumbers={true}
                      canvasWidth={settings.canvasWidth}
                      searchMatches={sourceSearchMatches}
                      activeSearchMatchIndex={safeMatchIndex}
                    />
                  </div>
                ) : (
                  <Suspense
                    fallback={
                      <div className="flex-1 flex items-center justify-center bg-canvas text-xs text-ink-muted">
                        {tr('正在加载 HAR 抓包分析器...', 'Loading HAR Viewer...')}
                      </div>
                    }
                  >
                    <HarViewer
                      docId={activeDoc.id}
                      title={activeDoc.title}
                      content={activeDoc.content}
                      onSwitchToSource={() => setMode('source')}
                      onConvertToMarkdown={handleOpenConvertedMarkdown}
                      onNotify={showToast}
                    />
                  </Suspense>
                )}
              </div>
            )}

            {activeDocKind === 'todo' && (
              <div className="print-canvas flex-1 min-w-0 min-h-0 flex">
                <Suspense
                  fallback={
                    <div className="flex-1 flex items-center justify-center bg-canvas text-xs text-ink-muted">
                      {tr('正在加载待办视图...', 'Loading todo view...')}
                    </div>
                  }
                >
                  <TodoBoardViewer
                    docId={activeDoc.id}
                    title={activeDoc.title}
                    content={activeDoc.content}
                    docFilePath={activeDoc.filePath}
                    imageAssets={imageAssets}
                    readOnly={activeDoc.readOnly}
                    viewMode={todoViewMode}
                    onViewModeChange={handleTodoViewModeChange}
                    onChange={(next) => updateDocumentContent(activeDoc.id, next)}
                    onPersistImages={persistImagesForActiveDoc}
                    onConvertToMarkdown={handleOpenConvertedMarkdown}
                    onNotify={showToast}
                  />
                </Suspense>
              </div>
            )}

            {activeDocKind === 'diary' && (
              <div className="print-canvas flex-1 min-w-0 min-h-0 flex">
                {mode === 'source' ? (
                  <div className="flex-1 min-w-0 min-h-0 flex flex-col">
                    <SourceEditor
                      ref={sourceEditorRef}
                      docId={activeDoc.id}
                      language="json"
                      value={activeDoc.content}
                      onChange={(next) => {
                        if (!activeDoc.readOnly) {
                          updateDocumentContent(activeDoc.id, next);
                        }
                      }}
                      showLineNumbers={true}
                      canvasWidth={settings.canvasWidth}
                      searchMatches={sourceSearchMatches}
                      activeSearchMatchIndex={safeMatchIndex}
                    />
                  </div>
                ) : (
                  <Suspense
                    fallback={
                      <div className="flex-1 flex items-center justify-center bg-canvas text-xs text-ink-muted">
                        {tr('正在加载日记视图...', 'Loading journal view...')}
                      </div>
                    }
                  >
                    <DiaryViewer
                      docId={activeDoc.id}
                      title={activeDoc.title}
                      content={activeDoc.content}
                      docFilePath={activeDoc.filePath}
                      imageAssets={imageAssets}
                      readOnly={activeDoc.readOnly}
                      onChange={(next) => updateDocumentContent(activeDoc.id, next)}
                      onPersistImages={persistImagesForActiveDoc}
                      onSwitchToSource={() => setMode('source')}
                      onConvertToMarkdown={handleOpenConvertedMarkdown}
                      onNotify={showToast}
                    />
                  </Suspense>
                )}
              </div>
            )}

            {activeDocKind === 'daily' && (
              <div className="print-canvas flex-1 min-w-0 min-h-0 flex">
                {mode === 'source' ? (
                  <div className="flex-1 min-w-0 min-h-0 flex flex-col">
                    <SourceEditor
                      ref={sourceEditorRef}
                      docId={activeDoc.id}
                      language="json"
                      value={activeDoc.content}
                      onChange={(next) => {
                        if (!activeDoc.readOnly) {
                          updateDocumentContent(activeDoc.id, next);
                        }
                      }}
                      showLineNumbers={true}
                      canvasWidth={settings.canvasWidth}
                      searchMatches={sourceSearchMatches}
                      activeSearchMatchIndex={safeMatchIndex}
                    />
                  </div>
                ) : (
                  <Suspense
                    fallback={
                      <div className="flex-1 flex items-center justify-center bg-canvas text-xs text-ink-muted">
                        {tr('正在加载工作日报...', 'Loading daily worklog...')}
                      </div>
                    }
                  >
                    <DailyReportViewer
                      docId={activeDoc.id}
                      title={activeDoc.title}
                      content={activeDoc.content}
                      readOnly={activeDoc.readOnly}
                      onChange={(next) => updateDocumentContent(activeDoc.id, next)}
                      onSwitchToSource={() => setMode('source')}
                      onConvertToMarkdown={handleOpenConvertedMarkdown}
                      onNotify={showToast}
                    />
                  </Suspense>
                )}
              </div>
            )}

            {activeDocKind === 'launch' && (
              <div className="print-canvas flex-1 min-w-0 min-h-0 flex">
                {mode === 'source' ? (
                  <div className="flex-1 min-w-0 min-h-0 flex flex-col">
                    <SourceEditor
                      ref={sourceEditorRef}
                      docId={activeDoc.id}
                      language="json"
                      value={activeDoc.content}
                      onChange={(next) => {
                        if (!activeDoc.readOnly) {
                          updateDocumentContent(activeDoc.id, next);
                        }
                      }}
                      showLineNumbers={true}
                      canvasWidth={settings.canvasWidth}
                      searchMatches={sourceSearchMatches}
                      activeSearchMatchIndex={safeMatchIndex}
                    />
                  </div>
                ) : (
                  <Suspense
                    fallback={
                      <div className="flex-1 flex items-center justify-center bg-canvas text-xs text-ink-muted">
                        {tr('正在加载项目启动台...', 'Loading project launcher...')}
                      </div>
                    }
                  >
                    <LaunchBoardViewer
                      docId={activeDoc.id}
                      title={activeDoc.title}
                      content={activeDoc.content}
                      docFilePath={activeDoc.filePath}
                      readOnly={activeDoc.readOnly}
                      onChange={(next) => updateDocumentContent(activeDoc.id, next)}
                      onSwitchToSource={() => setMode('source')}
                      onNotify={showToast}
                    />
                  </Suspense>
                )}
              </div>
            )}

            {activeDocKind === 'markdown' && (
              <div className="print-canvas flex-1 min-w-0 min-h-0 flex flex-col">
                {(isStructuredTextFileName(activeDoc.filePath || activeDoc.title) ||
                  Boolean(activeDoc.truncatedBytes)) && (
                  <StructuredFileBar
                    fileNameOrPath={activeDoc.filePath || activeDoc.title}
                    content={activeDoc.content}
                    truncatedBytes={activeDoc.truncatedBytes}
                    onFormatJson={handleFormatActiveJson}
                    onOpenConvertedYaml={(yamlText, suggestedTitle) => {
                      const newDoc: MarkdownDocument = {
                        id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                        title: suggestedTitle,
                        content: yamlText,
                        docKind: 'markdown',
                        updatedAt: Date.now(),
                        isDirty: true,
                      };
                      setDocuments((prev) => [...prev, newDoc]);
                      setActiveDocId(newDoc.id);
                      showToast(`已转换为 YAML：${suggestedTitle}`);
                    }}
                    onJumpToLine={(lineNum) => {
                      sourceEditorRef.current?.jumpToLine(lineNum);
                    }}
                    onNotify={showToast}
                  />
                )}

                <div className="print-canvas flex-1 min-w-0 min-h-0 flex">
                  {(() => {
                    const structuredLabel = getStructuredLanguageLabel(
                      activeDoc.filePath || activeDoc.title
                    );
                    const structuredLang = structuredLabel
                      ? structuredLabel.toLowerCase()
                      : undefined;
                    const effectiveShowLineNumbers = Boolean(
                      settings.showLineNumbers || structuredLang
                    );

                    const canShowMarkdownBodyMenu = isFormattableMarkdownDoc(activeDoc);

                    if (
                      mode === 'preview' &&
                      !structuredLang
                    ) {
                      return (
                        <div className="print-canvas flex-1 min-w-0 min-h-0">
                          <DirectPreview
                            key={activeDoc.id}
                            ref={directPreviewRef}
                            markdown={activeDoc.content}
                            initialScrollTop={
                              tabScrollMemoryRef.current.getPaneOffset(activeDoc.id, 'preview')
                                ?.scrollTop
                            }
                            onChange={(next) => updateDocumentContent(activeDoc.id, next)}
                            onPasteImages={persistImagesForActiveDoc}
                            onEditorBlur={() => {
                              scheduleEditorBlurAutoSave(activeDoc.id);
                            }}
                            onContextMenu={
                              canShowMarkdownBodyMenu
                                ? (e) => handleOpenMarkdownBodyContextMenu(e, 'preview')
                                : undefined
                            }
                            onOpenRelativeDoc={(href) => {
                              void handleOpenRelativeDoc(href);
                            }}
                            onScrollLine={setActiveOutlineLine}
                            imageAssets={imageAssets}
                            docFilePath={activeDoc.filePath}
                            interactive={!activeDoc.readOnly}
                            proseFontClass={effectiveProseFontClass}
                            canvasWidth={settings.canvasWidth}
                            enableRichDiagrams={settings.enableRichDiagrams !== false}
                            focusMode={Boolean(settings.focusMode)}
                            searchQuery={findOpen ? findQuery : undefined}
                            searchCaseSensitive={findCaseSensitive}
                            activeSearchBlockId={activeSearchBlockId}
                            commentStatusMap={activeCommentStatusMap}
                            activeCommentId={activeCommentId}
                            nextCommentId={nextCommentId}
                            onCreateComment={
                              !activeDoc.readOnly && activeDocKind === 'markdown'
                                ? handleCreateInlineComment
                                : undefined
                            }
                            onSelectComment={handleSelectCommentThread}
                          />
                        </div>
                      );
                    }

                    if (mode === 'source' || (mode === 'preview' && structuredLang)) {
                      const printableContent = structuredLang
                        ? `\`\`\`${structuredLang}\n${activeDoc.content}\n\`\`\``
                        : activeDoc.content;
                      return (
                        <>
                          <div className="no-print flex-1 min-w-0 min-h-0">
                            <SourceEditor
                              ref={sourceEditorRef}
                              docId={activeDoc.id}
                              language={structuredLang}
                              value={activeDoc.content}
                              onChange={(next) => updateDocumentContent(activeDoc.id, next)}
                              onPasteImages={handleUploadImages}
                              onEditorBlur={() => {
                                scheduleEditorBlurAutoSave(activeDoc.id);
                              }}
                              onContextMenu={
                                canShowMarkdownBodyMenu
                                  ? (e) => handleOpenMarkdownBodyContextMenu(e, 'source')
                                  : undefined
                              }
                              enableMultiCursorSelectWord={true}
                              typewriterScroll={Boolean(settings.typewriterScroll)}
                              showLineNumbers={effectiveShowLineNumbers}
                              focusMode={Boolean(settings.focusMode)}
                              canvasWidth={settings.canvasWidth}
                              onScrollLine={setActiveOutlineLine}
                              searchMatches={sourceSearchMatches}
                              activeSearchMatchIndex={safeMatchIndex}
                            />
                          </div>
                          <div className="hidden print:block w-full">
                            <DirectPreview
                              key={`print-${activeDoc.id}`}
                              markdown={printableContent}
                              onChange={(next) => updateDocumentContent(activeDoc.id, next)}
                              imageAssets={imageAssets}
                              docFilePath={activeDoc.filePath}
                              interactive={false}
                              proseFontClass={effectiveProseFontClass}
                              canvasWidth={settings.canvasWidth}
                              enableRichDiagrams={settings.enableRichDiagrams !== false}
                            />
                          </div>
                        </>
                      );
                    }

                    const splitPreviewDoc = structuredLang
                      ? `\`\`\`${structuredLang}\n${splitPreviewMarkdown}\n\`\`\``
                      : splitPreviewMarkdown;

                    return (
                      <div
                        ref={splitContainerRef}
                        style={{ '--split-left': `${splitPercent}%` } as React.CSSProperties}
                        className={`print-canvas flex-1 min-w-0 min-h-0 flex flex-col md:flex-row ${
                          isDraggingSplit ? 'select-none' : ''
                        }`}
                      >
                        <div className="no-print w-full h-1/2 md:h-full md:w-[var(--split-left)] shrink-0 min-w-0 min-h-0 border-b md:border-b-0 border-hairline overflow-hidden">
                          <SourceEditor
                            ref={sourceEditorRef}
                            docId={activeDoc.id}
                            language={structuredLang}
                            value={activeDoc.content}
                            onChange={(next) => updateDocumentContent(activeDoc.id, next)}
                            onPasteImages={handleUploadImages}
                            onEditorBlur={() => {
                              scheduleEditorBlurAutoSave(activeDoc.id);
                            }}
                            onContextMenu={
                              canShowMarkdownBodyMenu
                                ? (e) => handleOpenMarkdownBodyContextMenu(e, 'source')
                                : undefined
                            }
                            enableMultiCursorSelectWord={false}
                            typewriterScroll={Boolean(settings.typewriterScroll)}
                            showLineNumbers={effectiveShowLineNumbers}
                            focusMode={Boolean(settings.focusMode)}
                            isSplitPane={true}
                            onScrollLine={(line) => {
                              if (settings.outlineOpen) {
                                setActiveOutlineLine((prev) => (prev === line ? prev : line));
                              }
                              handleSourceScrollLine(line);
                            }}
                            searchMatches={sourceSearchMatches}
                            activeSearchMatchIndex={safeMatchIndex}
                          />
                        </div>

                        {/* Draggable Split Divider */}
                        <div
                          role="separator"
                          aria-orientation="vertical"
                          aria-label={tr('拖动调整左右分栏宽度', 'Drag to resize split panes')}
                          title={tr(
                            '左右拖动调整栏宽（双击恢复 50:50）',
                            'Drag to resize split panes (double-click to reset 50:50)'
                          )}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setIsDraggingSplit(true);
                          }}
                          onDoubleClick={() => setSplitPercent(50)}
                          className="no-print hidden md:flex w-1.5 -mx-[2px] z-10 cursor-col-resize items-center justify-center shrink-0 group hover:bg-accent/15 transition-colors"
                        >
                          <div
                            className={`w-px h-full transition-colors ${
                              isDraggingSplit
                                ? 'bg-accent'
                                : 'bg-hairline group-hover:bg-accent'
                            }`}
                          />
                        </div>

                        <div className="print-canvas flex-1 min-w-0 min-h-0 h-1/2 md:h-full overflow-hidden">
                          <DirectPreview
                            ref={directPreviewRef}
                            markdown={splitPreviewDoc}
                            initialScrollTop={
                              tabScrollMemoryRef.current.getPaneOffset(activeDoc.id, 'preview')
                                ?.scrollTop
                            }
                            onChange={(next) => {
                              setSplitPreviewMarkdown(next);
                              updateActiveContent(next);
                            }}
                            onEditorBlur={() => {
                              scheduleEditorBlurAutoSave(activeDoc.id);
                            }}
                            onContextMenu={
                              canShowMarkdownBodyMenu
                                ? (e) => handleOpenMarkdownBodyContextMenu(e, 'preview')
                                : undefined
                            }
                            onOpenRelativeDoc={(href) => {
                              void handleOpenRelativeDoc(href);
                            }}
                            imageAssets={imageAssets}
                            docFilePath={activeDoc.filePath}
                            interactive={false}
                            tableInteractive={!structuredLang && !activeDoc.readOnly}
                            proseFontClass={effectiveProseFontClass}
                            enableRichDiagrams={settings.enableRichDiagrams !== false}
                            isSplitPane={true}
                            onScrollLine={handlePreviewScrollLine}
                            commentStatusMap={activeCommentStatusMap}
                            activeCommentId={activeCommentId}
                            nextCommentId={nextCommentId}
                            onCreateComment={
                              !structuredLang &&
                              !activeDoc.readOnly &&
                              activeDocKind === 'markdown'
                                ? handleCreateInlineComment
                                : undefined
                            }
                            onSelectComment={handleSelectCommentThread}
                          />
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>
            )}
            </ErrorBoundary>

            {/* Quiet Status Toast */}
            {statusMessage && (
              <div
                role="status"
                aria-live="polite"
                className="no-print absolute bottom-3 left-4 z-30 px-3 py-1.5 rounded-lg bg-surface border border-hairline text-xs text-ink-secondary shadow-sm pointer-events-none"
              >
                {statusMessage}
              </div>
            )}

            {/* Whisper-Quiet Clickable Corner Word Count & Detailed Stats Popover */}
            {settings.showWordCount &&
              (activeDocKind === 'markdown' || activeDocKind === 'docx') && (
              <div
                ref={statsPopoverRef}
                aria-live="polite"
                className="no-print fixed bottom-3 right-5 z-20"
              >
                {statsPopoverOpen && (
                  <div
                    role="dialog"
                    aria-label={tr('文稿字数与结构统计', 'Document Word & Structure Statistics')}
                    className="mb-2 w-56 rounded-xl border border-hairline bg-surface p-3 shadow-lg text-xs text-ink space-y-1.5"
                  >
                    <div className="text-[11px] font-semibold text-ink-secondary pb-1 border-b border-hairline/70">
                      {tr('文稿统计详情', 'Document Statistics')}
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-ink-muted">{tr('中文 / 字符块', 'CJK Characters')}</span>
                      <span className="tabular-nums font-medium">
                        {isEn ? `${stats.cjkChars}` : `${stats.cjkChars} 字`}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-ink-muted">{tr('英文 / 单词', 'Latin Words')}</span>
                      <span className="tabular-nums font-medium">
                        {isEn ? `${stats.latinWords}` : `${stats.latinWords} 词`}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-ink-muted">{tr('预计阅读时间', 'Reading Time')}</span>
                      <span className="tabular-nums font-medium">
                        {isEn
                          ? `~${stats.readingMinutes} min`
                          : `约 ${stats.readingMinutes} 分钟`}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-ink-muted">{tr('总行数', 'Total Lines')}</span>
                      <span className="tabular-nums font-medium">
                        {isEn ? `${stats.lineCount}` : `${stats.lineCount} 行`}
                      </span>
                    </div>
                    {stats.taskTotal > 0 && (
                      <div className="flex items-center justify-between">
                        <span className="text-ink-muted">{tr('待办完成进度', 'Tasks Completed')}</span>
                        <span className="tabular-nums font-medium">
                          {stats.taskDone} / {stats.taskTotal}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between">
                      <span className="text-ink-muted">{tr('体积占用', 'Size')}</span>
                      <span className="tabular-nums font-medium">
                        {stats.byteSize >= 1024
                          ? `${(stats.byteSize / 1024).toFixed(1)} KB`
                          : `${stats.byteSize} B`}
                      </span>
                    </div>
                    <div className="flex items-center justify-between pt-1 border-t border-hairline/70">
                      <span className="text-ink-muted">{tr('文件编码', 'Encoding')}</span>
                      <span className="flex items-center gap-1.5">
                        <span className="font-code font-medium text-[11px]">
                          {activeDoc.encoding || 'UTF-8'}
                        </span>
                        {activeDocKind === 'markdown' &&
                          activeDoc.encoding &&
                          activeDoc.encoding !== 'UTF-8' && (
                            <button
                              type="button"
                              onClick={handleConvertActiveEncodingToUtf8}
                              className="px-1.5 py-0.5 rounded border border-hairline bg-canvas hover:bg-subtle text-[10px] text-accent whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              {tr('转为 UTF-8', 'Convert to UTF-8')}
                            </button>
                          )}
                      </span>
                    </div>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setStatsPopoverOpen((prev) => !prev)}
                  title={tr(
                    '点击查看字数、行数、编码格式与阅读耗时详情',
                    'Click to view word count, lines, encoding, and reading time'
                  )}
                  className={`px-2 py-0.5 rounded-md text-[11px] tabular-nums transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    statsPopoverOpen
                      ? 'bg-subtle text-ink border border-hairline'
                      : 'text-ink-muted/70 hover:text-ink hover:bg-subtle/80'
                  }`}
                >
                  {isEn ? `${stats.totalUnits} words` : `${stats.totalUnits} 字`}
                  {activeDoc.encoding && activeDoc.encoding !== 'UTF-8'
                    ? ` · ${activeDoc.encoding}`
                    : ''}
                </button>
              </div>
            )}
          </main>

          {(() => {
            const secondaryDoc =
              !zenMode && secondaryDocId
                ? documents.find((d) => d.id === secondaryDocId) || null
                : null;
            if (!secondaryDoc) return null;
            return (
              <>
                <div
                  role="separator"
                  aria-orientation="vertical"
                  aria-label={tr('拖动调整对照分栏宽度', 'Drag to resize reference pane')}
                  title={tr(
                    '拖动调整宽度，双击还原 50/50',
                    'Drag to resize, double-click to reset 50/50'
                  )}
                  onDoubleClick={() => setSecondarySplitWidth(50)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setIsResizingSecondary(true);
                    const startX = e.clientX;
                    const startPct = secondarySplitWidth;
                    const container = e.currentTarget.parentElement;
                    const totalWidth = container?.getBoundingClientRect().width || window.innerWidth;
                    const onMove = (mv: MouseEvent) => {
                      const deltaPct = ((startX - mv.clientX) / Math.max(320, totalWidth)) * 100;
                      const clamped = Math.max(25, Math.min(72, startPct + deltaPct));
                      setSecondarySplitWidth(clamped);
                    };
                    const onUp = () => {
                      setIsResizingSecondary(false);
                      window.removeEventListener('mousemove', onMove);
                      window.removeEventListener('mouseup', onUp);
                    };
                    window.addEventListener('mousemove', onMove);
                    window.addEventListener('mouseup', onUp);
                  }}
                  className={`no-print w-1 shrink-0 cursor-col-resize transition-colors ${
                    isResizingSecondary
                      ? 'bg-accent/60'
                      : 'bg-transparent hover:bg-accent/35'
                  }`}
                />
                <ErrorBoundary
                  scopeLabel={tr('对照分栏', 'Split Reference Pane')}
                  resetKey={secondaryDoc.id}
                  fallbackActionLabel={tr('关闭分栏', 'Close Split Pane')}
                  onFallbackAction={() => setSecondaryDocId(null)}
                >
                  <Suspense
                    fallback={
                      <div
                        style={{ width: `${secondarySplitWidth}%`, flex: '0 0 auto' }}
                        className="no-print min-w-[260px] border-l border-hairline bg-canvas flex items-center justify-center text-xs text-ink-muted"
                      >
                        {tr('正在加载对照分栏...', 'Loading split pane...')}
                      </div>
                    }
                  >
                    <SecondarySplitPane
                      documents={documents}
                      primaryDocId={activeDoc.id}
                      secondaryDoc={secondaryDoc}
                      proseFontClass={effectiveProseFontClass}
                      widthPercent={secondarySplitWidth}
                      imageAssets={imageAssets}
                      onPersistImagesForDoc={persistImagesForDoc}
                      onOpenRelativeDoc={(href) => {
                        void handleOpenRelativeDoc(href);
                      }}
                      onDropSidebarPayload={(payload) => {
                        void handleDropSidebarPayload(payload, 'secondary');
                      }}
                      onSelectSecondaryDoc={(nextId) => setSecondaryDocId(nextId)}
                      onSwapWithPrimary={() => {
                        const prevPrimary = activeDoc.id;
                        setActiveDocId(secondaryDoc.id);
                        setSecondaryDocId(prevPrimary);
                      }}
                      onClose={() => setSecondaryDocId(null)}
                      onUpdateSecondaryContent={(docId, nextContent) => {
                        setDocuments((prev) =>
                          prev.map((d) =>
                            d.id === docId
                              ? { ...d, content: nextContent, updatedAt: Date.now(), isDirty: true }
                              : d
                          )
                        );
                      }}
                      onSaveDoc={(docId) => {
                        void handleSaveDoc(docId, false);
                      }}
                      onExportCsv={(doc, csvText, sheetName) => {
                        const safeSheet =
                          sheetName.replace(/[\\/:*?"<>|]/g, '_') || 'Sheet1';
                        const bomBytes = encodeTextWithEncoding(csvText, 'UTF-8 BOM');
                        triggerBinaryDownload(
                          `${doc.title || '表格'}_${safeSheet}.csv`,
                          'text/csv;charset=utf-8',
                          bomBytes
                        );
                        showToast(`已导出 CSV：${doc.title || '表格'}_${safeSheet}.csv`);
                      }}
                      onConvertToMarkdown={handleOpenConvertedMarkdown}
                      onConvertToWord={handleOpenConvertedWord}
                      onInsertExcerptToNote={(snippet) => {
                        const targetNote =
                          getDocumentKind(activeDoc) === 'markdown'
                            ? activeDoc
                            : documents.find((d) => getDocumentKind(d) === 'markdown');
                        if (targetNote) {
                          const sep = targetNote.content.endsWith('\n') ? '\n' : '\n\n';
                          setDocuments((prev) =>
                            prev.map((d) =>
                              d.id === targetNote.id
                                ? {
                                    ...d,
                                    content: `${d.content}${sep}${snippet}`,
                                    updatedAt: Date.now(),
                                    isDirty: true,
                                  }
                                : d
                            )
                          );
                          showToast(`已摘录到笔记「${targetNote.title || '无标题'}」`);
                        }
                      }}
                      onNotify={showToast}
                    />
                  </Suspense>
                </ErrorBoundary>
              </>
            );
          })()}

          <OutlinePanel
            open={!zenMode && Boolean(settings.outlineOpen)}
            items={outlineItems}
            activeId={activeOutlineId}
            emptyHint={
              activeDocKind === 'pdf'
                ? tr('当前 PDF 未内嵌书签目录', 'This PDF has no embedded bookmarks')
                : activeDocKind === 'epub'
                  ? tr('当前 EPUB 未包含章节目录', 'This EPUB has no chapter table of contents')
                  : activeDocKind === 'app'
                    ? tr(
                        '安装包无文档大纲，可切换源码模式浏览清单与包内文件',
                        'App packages have no outline; switch to Source mode to inspect manifest & files'
                      )
                    : activeDocKind === 'dxf'
                      ? tr(
                          'CAD 图纸支持在右侧「图层」面板按图层开关显隐或切换 DXF 源码模式',
                          'Toggle CAD layers in the Layers panel or switch to DXF Source mode'
                        )
                      : activeDocKind === 'todo'
                        ? tr(
                            '待办支持在「大纲」与「看板」两种视图间无缝切换，并按 #标签 快速筛选',
                            'Switch seamlessly between Outline and Board views or filter tasks by #tag'
                          )
                        : activeDocKind === 'diary'
                          ? tr(
                              '日记本内置左侧月历与时间轴目录，可按日期、#标签快速跳转',
                              'Use the left month calendar and timeline inside the Journal view to browse entries'
                            )
                          : activeDocKind === 'daily'
                            ? tr(
                                '工作日报提供顶部 1~12 月总面板切换，以及周视图、月视图、列表视图',
                                'Daily Worklog offers a month switcher with Week, Month, and List views'
                              )
                            : activeDocKind === 'launch'
                            ? tr(
                                '项目启动台支持一键启停前后端服务、端口状态检测与实时日志查看',
                                'Launch Board manages local dev services with live logs & port detection'
                              )
                            : tr('当前文档暂无标题大纲', 'No headings in current document')
            }
            showBacklinksTab={activeDocKind === 'markdown'}
            backlinks={activeBacklinks}
            onSelect={handleSelectOutlineItem}
            onSelectBacklink={(ref) => {
              void handleSelectBacklink(ref);
            }}
            onClose={() => handleUpdateSettings({ outlineOpen: false })}
          />

          <CommentsPanel
            open={!zenMode && activeDocKind === 'markdown' && commentsOpen}
            threads={activeDocComments}
            activeCommentId={activeCommentId}
            docTitle={activeDoc.title}
            readOnly={Boolean(activeDoc.readOnly)}
            onSelectThread={handleSelectCommentThread}
            onReplyThread={handleReplyCommentThread}
            onToggleThreadStatus={handleToggleCommentThreadStatus}
            onDeleteThread={handleDeleteCommentThread}
            onCopyChecklist={(md) => {
              void navigator.clipboard.writeText(md).then(() => {
                showToast(tr('已复制批注审阅清单', 'Copied comments review checklist'));
              });
            }}
            onClose={() => setCommentsOpen(false)}
          />
        </div>
      </div>

      {/* Markdown Body Right-Click Context Menu */}
      {editorContextMenu && isFormattableMarkdownDoc(activeDoc) && (
        <EditorContextMenu
          position={{ x: editorContextMenu.x, y: editorContextMenu.y }}
          readOnly={Boolean(activeDoc.readOnly)}
          editable={editorContextMenu.editable}
          hasSelection={editorContextMenu.hasSelection}
          canFormatMarkdown={isFormattableMarkdownDoc(activeDoc)}
          imageTarget={editorContextMenu.imageTarget}
          onClose={() => setEditorContextMenu(null)}
          onFormatMarkdown={() => handleFormatMarkdown(activeDoc)}
          onCopyImageMarkdown={(imgTarget) => {
            const md = formatImageMarkdown(imgTarget.alt, imgTarget.src);
            if (!md) return;
            const fallbackCopy = () => {
              const ta = document.createElement('textarea');
              ta.value = md;
              ta.style.position = 'fixed';
              ta.style.opacity = '0';
              document.body.appendChild(ta);
              ta.select();
              document.execCommand('copy');
              document.body.removeChild(ta);
              showToast('已复制图片 Markdown');
            };
            if (navigator.clipboard?.writeText) {
              void navigator.clipboard
                .writeText(md)
                .then(() => showToast('已复制图片 Markdown'))
                .catch(fallbackCopy);
            } else {
              fallbackCopy();
            }
          }}
          onCopyImageSrc={(imgTarget) => {
            const src = imgTarget.src.trim();
            if (!src) return;
            const fallbackCopy = () => {
              const ta = document.createElement('textarea');
              ta.value = src;
              ta.style.position = 'fixed';
              ta.style.opacity = '0';
              document.body.appendChild(ta);
              ta.select();
              document.execCommand('copy');
              document.body.removeChild(ta);
              showToast('已复制图片链接');
            };
            if (navigator.clipboard?.writeText) {
              void navigator.clipboard
                .writeText(src)
                .then(() => showToast('已复制图片链接'))
                .catch(fallbackCopy);
            } else {
              fallbackCopy();
            }
          }}
          onCut={() => {
            if (editorContextMenu.pane === 'source') {
              const cut = sourceEditorRef.current?.cutSelection() || '';
              if (cut && navigator.clipboard?.writeText) {
                void navigator.clipboard.writeText(cut).catch(() => {});
              }
            } else if (editorContextMenu.targetTextarea) {
              const ta = editorContextMenu.targetTextarea;
              const s = ta.selectionStart;
              const e = ta.selectionEnd;
              if (e > s) {
                const selected = ta.value.slice(s, e);
                if (navigator.clipboard?.writeText) {
                  void navigator.clipboard.writeText(selected).catch(() => {});
                }
                ta.focus();
                document.execCommand('delete');
              }
            }
          }}
          onCopy={() => {
            let text = '';
            if (editorContextMenu.pane === 'source') {
              text = sourceEditorRef.current?.getSelectedText() || '';
            } else if (editorContextMenu.targetTextarea) {
              const ta = editorContextMenu.targetTextarea;
              text = ta.value.slice(ta.selectionStart, ta.selectionEnd);
            } else {
              text = window.getSelection()?.toString() || '';
            }
            if (text && navigator.clipboard?.writeText) {
              void navigator.clipboard
                .writeText(text)
                .then(() => showToast('已复制选中文本'))
                .catch(() => showToast('复制失败，请使用 Ctrl+C'));
            }
          }}
          onPaste={() => {
            if (!navigator.clipboard?.readText) {
              showToast('当前环境请使用 Ctrl+V 粘贴');
              return;
            }
            void navigator.clipboard
              .readText()
              .then((clip) => {
                if (!clip) return;
                if (editorContextMenu.pane === 'source') {
                  sourceEditorRef.current?.pasteTextAtSelection(clip);
                } else if (editorContextMenu.targetTextarea) {
                  const ta = editorContextMenu.targetTextarea;
                  ta.focus();
                  document.execCommand('insertText', false, clip);
                }
              })
              .catch(() => showToast('读取剪贴板失败，请使用 Ctrl+V 粘贴'));
          }}
          onSelectAll={() => {
            if (editorContextMenu.pane === 'source') {
              sourceEditorRef.current?.selectAll();
            } else {
              directPreviewRef.current?.selectAll();
            }
          }}
          onCopyRichText={() => {
            void handleCopyRichText(activeDoc);
          }}
          onCopyWeChatHtml={() => {
            void handleCopyWeChatHtml(activeDoc);
          }}
        />
      )}

      {/* Minimalist Preferences & GitHub Release Update Modal (Lazy-loaded) */}
      {settingsOpen && (
        <Suspense fallback={null}>
          <SettingsModal
            open={settingsOpen}
            initialCategory={settingsInitialCategory}
            onClose={() => setSettingsOpen(false)}
            theme={theme}
            onThemeChange={setTheme}
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
            onPickCustomImageDir={handlePickCustomImageDir}
            onResetCustomImageDir={handleResetCustomImageDir}
            onPickDefaultDocDir={handlePickDefaultDocDir}
            onResetDefaultDocDir={handleResetDefaultDocDir}
            workspaceRootPaths={workspaceRootPaths}
            workspaceFolders={workspaceFolders}
            githubToken={githubSyncToken}
            onGithubTokenChange={setGithubSyncToken}
            onPullGitHubRepo={handlePullGitHubRepo}
            onInitAndCreateGitHubRepo={handleInitAndCreateGitHubRepo}
            onSyncProjectWithGitHub={handleSyncProjectWithGitHub}
            onExportWorkspaceZip={() => {
              void handleExportZipBundle();
            }}
            onWebDavPush={handleWebDavPush}
            onWebDavPull={handleWebDavPull}
            diskIndexStatus={diskIndexStatus}
            onRebuildDiskIndex={handleRebuildDiskIndex}
            onAddDiskSearchCustomDir={() => {
              void handleAddDiskSearchCustomDir();
            }}
            onRemoveDiskSearchCustomDir={handleRemoveDiskSearchCustomDir}
            updateController={updateController}
            documents={documents}
            imageAssets={imageAssets}
            onReleaseIdleCaches={() => {
              const keepIds = [
                activeDoc.id,
                ...(secondaryDocId ? [secondaryDocId] : []),
              ];
              const releasedBinary = releaseInactiveBinaryCaches(keepIds);
              clearDocumentSearchTextCache();
              return { releasedBinaryEntries: releasedBinary.releasedEntries };
            }}
          />
        </Suspense>
      )}

      {/* Keyboard Shortcuts Cheat-Sheet Modal */}
      <ShortcutsModal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
      />

      {/* Cross-Document & Full-Disk Global Search Palette (Lazy-loaded) */}
      {globalSearchOpen && (
        <Suspense fallback={null}>
          <GlobalSearchModal
            open={globalSearchOpen}
            initialQuery={globalSearchSeedQuery}
            documents={documents}
            activeDocId={activeDoc.id}
            workspaceFolders={searchVisibleWorkspaceFolders}
            workspaceRootPaths={workspaceRootPaths}
            diskSearchEnabled={settings.diskSearchEnabled ?? true}
            diskIndexStatus={diskIndexStatus}
            onOpenDiskSearchSettings={handleOpenDiskSearchSettings}
            onClose={() => {
              setGlobalSearchOpen(false);
              setGlobalSearchSeedQuery(undefined);
            }}
            onBatchReplaceOpenDocs={handleBatchReplaceOpenDocs}
            onSelectHit={(hit: GlobalSearchHit) => {
              setGlobalSearchOpen(false);
              setGlobalSearchSeedQuery(undefined);
              if (hit.source === 'disk' && hit.filePath) {
                const targetPath = hit.filePath;
                const existing = documents.find(
                  (d) =>
                    d.filePath &&
                    normalizePathForDedup(d.filePath) ===
                      normalizePathForDedup(targetPath)
                );
                if (existing) {
                  if (existing.id !== activeDoc.id) {
                    void handleAutoSaveDoc(activeDoc.id);
                    setActiveDocId(existing.id);
                  }
                  if (!hit.isFilenameMatch && hit.line > 0) {
                    window.setTimeout(() => {
                      if (mode === 'preview') {
                        directPreviewRef.current?.scrollToLineSilent(hit.line);
                      } else {
                        sourceEditorRef.current?.jumpToLine(hit.line);
                      }
                    }, 60);
                  }
                  return;
                }
                void openDiskFileByPathNative(targetPath).then((opened) => {
                  if (!opened) {
                    showToast(`无法读取文件：${targetPath}`);
                    return;
                  }
                  openDocumentPayload(opened);
                  if (!hit.isFilenameMatch && hit.line > 0) {
                    window.setTimeout(() => {
                      if (mode === 'preview') {
                        directPreviewRef.current?.scrollToLineSilent(hit.line);
                      } else {
                        sourceEditorRef.current?.jumpToLine(hit.line);
                      }
                    }, 80);
                  }
                });
                return;
              }
              const targetDocId = hit.docId || activeDoc.id;
              const switchedDoc = targetDocId !== activeDoc.id;
              if (switchedDoc) {
                void handleAutoSaveDoc(activeDoc.id);
                setActiveDocId(targetDocId);
              }
              if (hit.isFilenameMatch) {
                return;
              }
              window.setTimeout(
                () => {
                  if (
                    hit.docKind === 'sheet' &&
                    typeof hit.sheetIndex === 'number' &&
                    typeof hit.sheetRow === 'number' &&
                    typeof hit.sheetCol === 'number'
                  ) {
                    spreadsheetViewerRef.current?.jumpToCell(
                      hit.sheetIndex,
                      hit.sheetRow,
                      hit.sheetCol
                    );
                  } else if (
                    hit.docKind === 'pdf' &&
                    typeof hit.pageNumber === 'number'
                  ) {
                    pdfViewerRef.current?.jumpToPage(hit.pageNumber);
                  } else if (
                    hit.docKind === 'epub' &&
                    typeof hit.chapterIndex === 'number'
                  ) {
                    epubViewerRef.current?.jumpToChapter(hit.chapterIndex);
                  } else if (hit.docKind === 'docx') {
                    wordEditorRef.current?.focus();
                  } else if (hit.docKind === 'todo' || hit.docKind === 'diary' || hit.docKind === 'daily' || hit.docKind === 'launch') {
                    // Structured viewers display items directly
                  } else if (mode === 'preview') {
                    directPreviewRef.current?.scrollToLineSilent(hit.line);
                  } else {
                    sourceEditorRef.current?.selectRange(hit.start, hit.end, true);
                  }
                },
                switchedDoc ? 90 : 0
              );
            }}
          />
        </Suspense>
      )}

      {/* Super Panel: Quick Open, Smart Clipboard Recognition, Toolkit, Clipboard History & Commands */}
      <CommandPaletteModal
        open={paletteState.open}
        initialMode={paletteState.mode}
        clipboardAutoPaste={settings.clipboardAutoPaste !== false}
        documents={documents}
        activeDocId={activeDoc.id}
        workspaceFolders={searchVisibleWorkspaceFolders}
        workspaceRootPaths={workspaceRootPaths}
        diskSearchEnabled={settings.diskSearchEnabled ?? true}
        diskIndexStatus={diskIndexStatus}
        commands={paletteCommands}
        onClose={() => setPaletteState((p) => ({ ...p, open: false }))}
        onNotify={showToast}
        onInsertIntoActiveDoc={handleInsertFromSuperPanel}
        onOpenVirtualDoc={handleOpenVirtualDocFromSuperPanel}
        onQuickAppendTodo={handleQuickAppendTodo}
        onOpenDiskSearchSettings={handleOpenDiskSearchSettings}
        onSelectDoc={(id) => {
          if (id !== activeDoc.id) {
            void handleAutoSaveDoc(activeDoc.id);
            setActiveDocId(id);
          }
        }}
        onSelectDocAtMatch={(hit: UnifiedDocSearchHit) => {
          const targetDocId = hit.docId || activeDoc.id;
          const switchedDoc = targetDocId !== activeDoc.id;
          if (switchedDoc) {
            void handleAutoSaveDoc(activeDoc.id);
            setActiveDocId(targetDocId);
          }
          window.setTimeout(
            () => {
              if (
                hit.docKind === 'sheet' &&
                typeof hit.sheetIndex === 'number' &&
                typeof hit.sheetRow === 'number' &&
                typeof hit.sheetCol === 'number'
              ) {
                spreadsheetViewerRef.current?.jumpToCell(
                  hit.sheetIndex,
                  hit.sheetRow,
                  hit.sheetCol
                );
              } else if (
                hit.docKind === 'pdf' &&
                typeof hit.pageNumber === 'number'
              ) {
                pdfViewerRef.current?.jumpToPage(hit.pageNumber);
              } else if (
                hit.docKind === 'epub' &&
                typeof hit.chapterIndex === 'number'
              ) {
                epubViewerRef.current?.jumpToChapter(hit.chapterIndex);
              } else if (hit.docKind === 'docx') {
                wordEditorRef.current?.focus();
              } else if (hit.docKind === 'todo' || hit.docKind === 'diary' || hit.docKind === 'daily' || hit.docKind === 'launch') {
                // Structured viewers display items directly
              } else if (mode === 'preview') {
                directPreviewRef.current?.scrollToLineSilent(hit.line);
              } else {
                sourceEditorRef.current?.selectRange(hit.start, hit.end, true);
              }
            },
            switchedDoc ? 90 : 0
          );
        }}
        onOpenWorkspaceEntry={(entry) => {
          void handleOpenWorkspaceEntry(entry);
        }}
        onOpenDiskFile={(filePath: string, jumpToLine?: number) => {
          const existing = documents.find(
            (d) =>
              d.filePath &&
              normalizePathForDedup(d.filePath) ===
                normalizePathForDedup(filePath)
          );
          if (existing) {
            if (existing.id !== activeDoc.id) {
              void handleAutoSaveDoc(activeDoc.id);
              setActiveDocId(existing.id);
            }
            if (jumpToLine && jumpToLine > 0) {
              window.setTimeout(() => {
                if (mode === 'preview') {
                  directPreviewRef.current?.scrollToLineSilent(jumpToLine);
                } else {
                  sourceEditorRef.current?.jumpToLine(jumpToLine);
                }
              }, 60);
            }
            return;
          }
          void openDiskFileByPathNative(filePath).then((opened) => {
            if (!opened) {
              showToast(`无法读取文件：${filePath}`);
              return;
            }
            openDocumentPayload(opened);
            if (jumpToLine && jumpToLine > 0) {
              window.setTimeout(() => {
                if (mode === 'preview') {
                  directPreviewRef.current?.scrollToLineSilent(jumpToLine);
                } else {
                  sourceEditorRef.current?.jumpToLine(jumpToLine);
                }
              }, 80);
            }
          });
        }}
      />

      {/* Local History Snapshot Timeline Modal (Lazy-loaded) */}
      {Boolean(historyDocId) && (
        <Suspense fallback={null}>
          <HistoryModal
            open={Boolean(historyDocId)}
            doc={documents.find((d) => d.id === historyDocId) || null}
            onClose={() => setHistoryDocId(null)}
            onRestoreContent={(docId, content) => {
              setDocuments((prev) =>
                prev.map((d) =>
                  d.id === docId
                    ? { ...d, content, isDirty: true, updatedAt: Date.now() }
                    : d
                )
              );
              showToast(
                tr(
                  '已恢复历史快照内容（原版本已自动备份）',
                  'Restored snapshot (previous version backed up automatically)'
                )
              );
            }}
          />
        </Suspense>
      )}

      {/* Automatic Update Available Dialog */}
      <UpdateDialog controller={updateController} />

      {/* Unsaved Drafts Confirmation Dialog when closing Native Window */}
      {pendingWindowClose && (
        <div
          className="fixed inset-0 z-50 bg-black/35 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPendingWindowClose(false);
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="window-close-confirm-title"
            className="w-full max-w-sm rounded-2xl bg-surface border border-hairline p-5 space-y-4 text-ink"
          >
            <div className="space-y-1.5">
              <h2 id="window-close-confirm-title" className="text-sm font-semibold">
                {tr('仍有未保存到本地文件的文稿', 'Unsaved Drafts Remaining')}
              </h2>
              <p className="text-xs text-ink-muted leading-relaxed">
                {tr(
                  '存在尚未保存到磁盘路径的新建或修改文稿，确定直接退出吗？（草稿仍会保留在本地缓存中）',
                  'Some new or modified documents have not been saved to disk yet. Exit anyway? (Drafts remain cached locally.)'
                )}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => setPendingWindowClose(false)}
                className="px-3 py-1.5 rounded-lg border border-hairline text-ink-secondary hover:text-ink hover:bg-subtle transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {tr('取消', 'Cancel')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPendingWindowClose(false);
                  void closeNativeWindow();
                }}
                className="px-3 py-1.5 rounded-lg bg-accent text-accent-fg font-medium hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
              >
                {tr('退出窗口', 'Exit Window')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Dialog when removing an opened folder from Sidebar */}
      {(() => {
        const targetFolder = pendingRemoveFolderId
          ? workspaceFolders.find((f) => f.id === pendingRemoveFolderId) || null
          : null;
        if (!targetFolder) return null;
        return (
          <div
            className="fixed inset-0 z-50 bg-black/35 flex items-center justify-center p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setPendingRemoveFolderId(null);
              }
            }}
          >
            <div
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="remove-folder-confirm-title"
              className="w-full max-w-sm rounded-2xl bg-surface border border-hairline p-5 space-y-4 text-ink"
            >
              <div className="space-y-1.5">
                <h2 id="remove-folder-confirm-title" className="text-sm font-semibold">
                  {tr(
                    `移除文件夹“${targetFolder.folderName}”？`,
                    `Remove folder "${targetFolder.folderName}"?`
                  )}
                </h2>
                <p className="text-xs text-ink-muted leading-relaxed">
                  {tr(
                    '仅会从左侧项目列表移除，不会删除本地磁盘上的任何文件。',
                    'This only removes the folder from the Projects sidebar and does not delete any files on disk.'
                  )}
                </p>
              </div>
              <div className="flex items-center justify-end gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setPendingRemoveFolderId(null)}
                  className="px-3 py-1.5 rounded-lg border border-hairline text-ink-secondary hover:text-ink hover:bg-subtle transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {tr('取消', 'Cancel')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleCloseWorkspaceFolder(targetFolder.id);
                    setPendingRemoveFolderId(null);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-accent text-accent-fg font-medium hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {tr('确认移除', 'Remove')}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Unsaved Changes Confirmation Dialog when closing a dirty tab */}
      {pendingCloseDoc && (
        <div
          className="fixed inset-0 z-50 bg-black/35 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setPendingCloseDocId(null);
            }
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="close-confirm-title"
            className="w-full max-w-sm rounded-2xl bg-surface border border-hairline p-5 space-y-4 text-ink"
          >
            <div className="space-y-1.5">
              <h2 id="close-confirm-title" className="text-sm font-semibold">
                {tr(
                  `保存对“${pendingCloseDoc.title || '无标题'}”的更改？`,
                  `Save changes to "${pendingCloseDoc.title || 'Untitled'}"?`
                )}
              </h2>
              <p className="text-xs text-ink-muted leading-relaxed">
                {tr(
                  '关闭后未保存到本地文件的修改将会丢失。',
                  'Unsaved modifications will be lost if you close without saving.'
                )}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => setPendingCloseDocId(null)}
                className="px-3 py-1.5 rounded-lg border border-hairline text-ink-secondary hover:text-ink hover:bg-subtle transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {tr('取消', 'Cancel')}
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = pendingCloseDoc.id;
                  setPendingCloseDocId(null);
                  performCloseDoc(id);
                }}
                className="px-3 py-1.5 rounded-lg border border-hairline text-ink-secondary hover:text-ink hover:bg-subtle transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {tr('不保存', "Don't Save")}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const id = pendingCloseDoc.id;
                  const saved = await handleSaveDoc(id, false);
                  if (saved) {
                    setPendingCloseDocId(null);
                    performCloseDoc(id);
                  }
                }}
                className="px-3 py-1.5 rounded-lg bg-accent text-accent-fg font-medium hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
              >
                {tr('保存并关闭', 'Save & Close')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
    </I18nProvider>
  );
}

import { useSyncExternalStore } from 'react';
import type { WorkspaceTreeEntry } from './localFileBridge';
import type { CreatableFileTypeId } from './newFileTemplates';
import type { ProjectFileTypeId } from './projectFilter';

export const WORKSPACE_OPEN_MIME = 'application/x-marklite-open-target';
export const SIDEBAR_POINTER_DRAG_THRESHOLD_PX = 8;

export type ViewportDropZone = 'primary' | 'secondary';

export type SidebarDragOpenPayload =
  | {
      kind: 'workspace-entry';
      folderId: string;
      relativePath: string;
      fullPath?: string;
      name: string;
    }
  | {
      kind: 'open-doc';
      docId: string;
      title: string;
    }
  | {
      kind: 'recent-file';
      filePath: string;
      title: string;
    };

export type PointerDropHitTarget =
  | {
      kind: 'folder-move';
      folderKey: string;
      folderId: string;
      sourcePath: string;
      targetDir: string;
    }
  | {
      kind: 'secondary-pane';
    }
  | {
      kind: 'header-tabs';
    }
  | {
      kind: 'main-viewport';
      zone: ViewportDropZone;
    };

export interface PointerDropCandidateDescriptor {
  dropTarget?: 'main-viewport' | 'secondary-pane' | 'header-tabs';
  rect?: { left: number; width: number };
  folderDropKey?: string;
  folderId?: string;
  folderTargetDir?: string;
}

export interface ActiveSidebarPointerDragState {
  payload: SidebarDragOpenPayload;
  label: string;
  fileNameHint: string;
  clientX: number;
  clientY: number;
  hitTarget: PointerDropHitTarget | null;
}

export interface SidebarPointerDropHandlers {
  getHasSecondarySplit: () => boolean;
  onDropPayload: (payload: SidebarDragOpenPayload, zone: ViewportDropZone) => void;
  onMoveFileToDir?: (
    folderId: string,
    sourcePath: string,
    targetDir: string
  ) => void;
}

export interface WorkspaceFolderTargetSource {
  id: string;
  folderName: string;
  rootPath?: string;
  rootDirHandle?: unknown;
  entries: WorkspaceTreeEntry[];
  allowedFileTypes?: ProjectFileTypeId[];
  defaultFileType?: CreatableFileTypeId;
}

export type SmartNewFileTarget =
  | {
      kind: 'workspace-folder';
      folderId: string;
      folderName: string;
      targetDir?: string;
      relativeSubDir?: string;
      allowedFileTypes?: ProjectFileTypeId[];
      defaultFileType?: CreatableFileTypeId;
      siblingNames: string[];
      locationLabel: string;
    }
  | {
      kind: 'default-doc-dir';
      dirPath: string;
      locationLabel: string;
    }
  | {
      kind: 'draft';
    };

let activeSidebarDragPayload: SidebarDragOpenPayload | null = null;

export function setActiveSidebarDragPayload(
  payload: SidebarDragOpenPayload | null
): void {
  activeSidebarDragPayload = payload;
}

export function getActiveSidebarDragPayload(): SidebarDragOpenPayload | null {
  return activeSidebarDragPayload;
}

export function getSidebarDragDisplayLabel(payload: SidebarDragOpenPayload): string {
  if (payload.kind === 'workspace-entry') return payload.name;
  return payload.title;
}

export function getSidebarDragFileNameHint(payload: SidebarDragOpenPayload): string {
  if (payload.kind === 'workspace-entry') {
    return payload.fullPath || payload.relativePath || payload.name;
  }
  if (payload.kind === 'recent-file') {
    return payload.filePath || payload.title;
  }
  return payload.title;
}

export function hasExceededPointerDragThreshold(
  startX: number,
  startY: number,
  clientX: number,
  clientY: number,
  thresholdPx = SIDEBAR_POINTER_DRAG_THRESHOLD_PX
): boolean {
  return Math.hypot(clientX - startX, clientY - startY) >= thresholdPx;
}

export function isSameParentDirectory(
  sourceFilePath: string,
  targetDirPath: string
): boolean {
  const normSrc = sourceFilePath.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const normTarget = targetDirPath.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  if (!normSrc || !normTarget) return false;
  if (normSrc === normTarget) return true;
  const lastSlash = normSrc.lastIndexOf('/');
  const parentDir = lastSlash > 0 ? normSrc.slice(0, lastSlash) : '';
  return parentDir === normTarget;
}

export function serializeSidebarDragPayload(
  payload: SidebarDragOpenPayload
): string {
  return JSON.stringify(payload);
}

export function parseSidebarDragPayload(
  raw: string | null | undefined
): SidebarDragOpenPayload | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SidebarDragOpenPayload>;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.kind !== 'string') {
      return null;
    }
    if (
      parsed.kind === 'workspace-entry' &&
      typeof parsed.folderId === 'string' &&
      typeof parsed.relativePath === 'string' &&
      typeof parsed.name === 'string'
    ) {
      return {
        kind: 'workspace-entry',
        folderId: parsed.folderId,
        relativePath: parsed.relativePath,
        fullPath: typeof parsed.fullPath === 'string' ? parsed.fullPath : undefined,
        name: parsed.name,
      };
    }
    if (
      parsed.kind === 'open-doc' &&
      typeof parsed.docId === 'string' &&
      typeof parsed.title === 'string'
    ) {
      return {
        kind: 'open-doc',
        docId: parsed.docId,
        title: parsed.title,
      };
    }
    if (
      parsed.kind === 'recent-file' &&
      typeof parsed.filePath === 'string' &&
      typeof parsed.title === 'string'
    ) {
      return {
        kind: 'recent-file',
        filePath: parsed.filePath,
        title: parsed.title,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function hasSidebarOpenDrag(
  dt: Pick<DataTransfer, 'types'> | null | undefined
): boolean {
  if (activeSidebarDragPayload !== null) return true;
  if (!dt || !dt.types) return false;
  return Array.from(dt.types).includes(WORKSPACE_OPEN_MIME);
}

export function extractSidebarDragPayload(
  dt: Pick<DataTransfer, 'getData'> | null | undefined
): SidebarDragOpenPayload | null {
  if (dt && typeof dt.getData === 'function') {
    const raw = dt.getData(WORKSPACE_OPEN_MIME);
    const parsed = parseSidebarDragPayload(raw);
    if (parsed) return parsed;
  }
  return activeSidebarDragPayload;
}

/**
 * Pure predicate deciding whether an HTML5 `dragstart` -> `dragend` sequence on a
 * `draggable` file row or tab was actually an intended click with tiny hand jitter
 * (< thresholdPx movement and no drop target accepted it), which Chromium/WebView2
 * otherwise swallows without firing `click`.
 */
export function shouldRecoverSwallowedDragClick(params: {
  dropped: boolean;
  maxDisplacementPx: number;
  elapsedMs: number;
  thresholdPx?: number;
  maxElapsedMs?: number;
}): boolean {
  const threshold = params.thresholdPx ?? 10;
  const maxElapsed = params.maxElapsedMs ?? 450;
  if (params.dropped) return false;
  if (params.elapsedMs > maxElapsed) return false;
  return params.maxDisplacementPx < threshold;
}

/**
 * Tracks a single HTML5 drag session starting at `(startX, startY)`.
 * Returns a cleanup/finish callback to invoke inside `onDragEnd`: if the drag ended
 * quickly without a drop and the pointer never moved beyond `thresholdPx`, invokes
 * `onRecoverClick()` so micro-drag clicks on `draggable` file rows/tabs always switch files on the first click.
 */
export function startClickSafeDragSession(
  startX: number,
  startY: number,
  onRecoverClick: () => void,
  thresholdPx = 10
): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  const startedAt = Date.now();
  let maxDisplacementPx = 0;
  let dropped = false;
  let cleaned = false;

  const updatePoint = (clientX: number, clientY: number) => {
    if (clientX === 0 && clientY === 0) return;
    const dist = Math.hypot(clientX - startX, clientY - startY);
    if (dist > maxDisplacementPx) {
      maxDisplacementPx = dist;
    }
  };

  const onWindowDragOver = (ev: DragEvent) => {
    updatePoint(ev.clientX, ev.clientY);
  };
  const onWindowDrop = () => {
    dropped = true;
  };

  window.addEventListener('dragover', onWindowDragOver, true);
  window.addEventListener('drop', onWindowDrop, true);

  return () => {
    if (cleaned) return;
    cleaned = true;
    window.removeEventListener('dragover', onWindowDragOver, true);
    window.removeEventListener('drop', onWindowDrop, true);
    const elapsedMs = Date.now() - startedAt;
    if (
      shouldRecoverSwallowedDragClick({
        dropped,
        maxDisplacementPx,
        elapsedMs,
        thresholdPx,
      })
    ) {
      onRecoverClick();
    }
  };
}

/**
 * Determines whether dropping onto `<main>` should open in the primary editor
 * or open/replace the right-side split comparison pane (`SecondarySplitPane`).
 *
 * When single-pane (`hasSecondarySplit === false`), dragging into the rightmost 28%
 * of `<main>` activates the `'secondary'` split-view drop zone.
 */
export function resolveViewportDropZone(
  rect: { left: number; width: number },
  clientX: number,
  hasSecondarySplit: boolean
): ViewportDropZone {
  if (hasSecondarySplit) return 'primary';
  if (!rect || rect.width <= 0) return 'primary';
  const ratio = (clientX - rect.left) / rect.width;
  return ratio >= 0.72 ? 'secondary' : 'primary';
}

/**
 * Pure topmost-first hit-test resolver for pointer-driven Sidebar drag-and-drop.
 * Bypasses Win32 WebView2 / Tauri OLE `IDropTarget` interception completely so dragging
 * files from the Sidebar into the main viewport, right split zone, secondary pane,
 * tab strip, or target folder works identically in desktop Tauri and web browsers.
 */
export function resolvePointerDropTargetFromDescriptors(
  descriptors: readonly PointerDropCandidateDescriptor[],
  clientX: number,
  options: {
    hasSecondarySplit: boolean;
    nativeMoveFilePath?: string;
  }
): PointerDropHitTarget | null {
  for (const item of descriptors) {
    if (
      item.folderDropKey &&
      item.folderId &&
      item.folderTargetDir &&
      options.nativeMoveFilePath &&
      !isSameParentDirectory(options.nativeMoveFilePath, item.folderTargetDir)
    ) {
      return {
        kind: 'folder-move',
        folderKey: item.folderDropKey,
        folderId: item.folderId,
        sourcePath: options.nativeMoveFilePath,
        targetDir: item.folderTargetDir,
      };
    }
    if (item.dropTarget === 'secondary-pane') {
      return { kind: 'secondary-pane' };
    }
    if (item.dropTarget === 'header-tabs') {
      return { kind: 'header-tabs' };
    }
    if (item.dropTarget === 'main-viewport') {
      const zone = resolveViewportDropZone(
        item.rect ?? { left: 0, width: 0 },
        clientX,
        options.hasSecondarySplit
      );
      return { kind: 'main-viewport', zone };
    }
  }
  return null;
}

// --- Subscribable Pointer-Event Sidebar Drag Session Store ---

let activePointerDragState: ActiveSidebarPointerDragState | null = null;
let activePointerCleanup: (() => void) | null = null;
let registeredDropHandlers: SidebarPointerDropHandlers | null = null;
const pointerDragListeners = new Set<() => void>();

function notifyPointerDragListeners(): void {
  for (const listener of pointerDragListeners) {
    listener();
  }
}

function setPointerDragState(next: ActiveSidebarPointerDragState | null): void {
  if (activePointerDragState === next) return;
  activePointerDragState = next;
  notifyPointerDragListeners();
}

export function getSidebarPointerDragState(): ActiveSidebarPointerDragState | null {
  return activePointerDragState;
}

export function subscribeSidebarPointerDrag(listener: () => void): () => void {
  pointerDragListeners.add(listener);
  return () => {
    pointerDragListeners.delete(listener);
  };
}

export function useSidebarPointerDragState(): ActiveSidebarPointerDragState | null {
  return useSyncExternalStore(
    subscribeSidebarPointerDrag,
    getSidebarPointerDragState,
    () => null
  );
}

export function registerSidebarPointerDropHandlers(
  handlers: SidebarPointerDropHandlers | null
): () => void {
  registeredDropHandlers = handlers;
  return () => {
    if (registeredDropHandlers === handlers) {
      registeredDropHandlers = null;
    }
  };
}

function collectDropDescriptorsAtPoint(
  clientX: number,
  clientY: number
): PointerDropCandidateDescriptor[] {
  if (typeof document === 'undefined') return [];
  const rawElements =
    typeof document.elementsFromPoint === 'function'
      ? document.elementsFromPoint(clientX, clientY)
      : (() => {
          const single = document.elementFromPoint(clientX, clientY);
          return single ? [single] : [];
        })();

  const seen = new Set<HTMLElement>();
  const descriptors: PointerDropCandidateDescriptor[] = [];

  for (const el of rawElements) {
    let cur: Element | null = el;
    while (cur) {
      if (cur instanceof HTMLElement && !seen.has(cur)) {
        seen.add(cur);
        const folderDropKey = cur.dataset.sidebarFolderKey;
        const folderId = cur.dataset.sidebarFolderId;
        const folderTargetDir = cur.dataset.sidebarFolderDir;
        const dropTargetRaw = cur.dataset.sidebarDropTarget;
        const dropTarget =
          dropTargetRaw === 'main-viewport' ||
          dropTargetRaw === 'secondary-pane' ||
          dropTargetRaw === 'header-tabs'
            ? dropTargetRaw
            : undefined;

        if (folderDropKey || dropTarget) {
          const domRect =
            dropTarget === 'main-viewport' ? cur.getBoundingClientRect() : undefined;
          descriptors.push({
            dropTarget,
            rect: domRect ? { left: domRect.left, width: domRect.width } : undefined,
            folderDropKey,
            folderId,
            folderTargetDir,
          });
        }
      }
      cur = cur.parentElement;
    }
  }
  return descriptors;
}

export function suppressNextWindowClickOnce(): void {
  if (typeof window === 'undefined') return;
  let removed = false;
  const onCaptureClick = (ev: MouseEvent) => {
    if (removed) return;
    removed = true;
    window.removeEventListener('click', onCaptureClick, true);
    ev.preventDefault();
    ev.stopPropagation();
  };
  window.addEventListener('click', onCaptureClick, true);
  window.setTimeout(() => {
    if (!removed) {
      removed = true;
      window.removeEventListener('click', onCaptureClick, true);
    }
  }, 100);
}

/**
 * Initiates a pointer-driven Sidebar file drag session on `onPointerDown`.
 * - Moves < 8px: zero interference; normal single `<button onClick>` fires immediately.
 * - Moves >= 8px: activates floating drag ghost & drop-zone hit-testing across
 *   main viewport, right-edge split zone, SecondarySplitPane, TopHeader tabs, and Sidebar folders.
 */
export function beginSidebarPointerDrag(
  e: { button: number; clientX: number; clientY: number },
  payload: SidebarDragOpenPayload,
  options?: { nativeMoveFilePath?: string }
): void {
  if (typeof window === 'undefined' || e.button !== 0) return;

  activePointerCleanup?.();

  const startX = e.clientX;
  const startY = e.clientY;
  const label = getSidebarDragDisplayLabel(payload);
  const fileNameHint = getSidebarDragFileNameHint(payload);
  const prevUserSelect =
    typeof document !== 'undefined' ? document.body.style.userSelect : '';
  let isDragging = false;
  let finished = false;

  const computeHit = (clientX: number, clientY: number): PointerDropHitTarget | null => {
    const descriptors = collectDropDescriptorsAtPoint(clientX, clientY);
    const hasSecondarySplit = Boolean(
      registeredDropHandlers?.getHasSecondarySplit()
    );
    return resolvePointerDropTargetFromDescriptors(descriptors, clientX, {
      hasSecondarySplit,
      nativeMoveFilePath: options?.nativeMoveFilePath,
    });
  };

  const preventNativeDrag = (de: DragEvent) => {
    de.preventDefault();
  };

  const cleanup = () => {
    if (finished) return;
    finished = true;
    window.removeEventListener('pointermove', onPointerMove, true);
    window.removeEventListener('pointerup', onPointerUp, true);
    window.removeEventListener('pointercancel', onPointerCancel, true);
    window.removeEventListener('dragstart', preventNativeDrag, true);
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('blur', onPointerCancel);
    if (isDragging && typeof document !== 'undefined') {
      document.body.style.userSelect = prevUserSelect;
    }
    if (activePointerCleanup === cleanup) {
      activePointerCleanup = null;
    }
    setActiveSidebarDragPayload(null);
    setPointerDragState(null);
  };

  const onPointerMove = (mv: PointerEvent) => {
    if (finished) return;
    if (!isDragging) {
      if (!hasExceededPointerDragThreshold(startX, startY, mv.clientX, mv.clientY)) {
        return;
      }
      isDragging = true;
      setActiveSidebarDragPayload(payload);
      if (typeof document !== 'undefined') {
        document.body.style.userSelect = 'none';
      }
      window.getSelection?.()?.removeAllRanges();
    }
    mv.preventDefault();
    const hitTarget = computeHit(mv.clientX, mv.clientY);
    setPointerDragState({
      payload,
      label,
      fileNameHint,
      clientX: mv.clientX,
      clientY: mv.clientY,
      hitTarget,
    });
  };

  const onPointerUp = (up: PointerEvent) => {
    if (finished) return;
    const wasDragging = isDragging;
    const finalHit = wasDragging ? computeHit(up.clientX, up.clientY) : null;
    const handlers = registeredDropHandlers;
    cleanup();

    if (!wasDragging) return;

    suppressNextWindowClickOnce();

    if (!finalHit || !handlers) return;
    if (finalHit.kind === 'folder-move') {
      handlers.onMoveFileToDir?.(
        finalHit.folderId,
        finalHit.sourcePath,
        finalHit.targetDir
      );
    } else if (finalHit.kind === 'secondary-pane') {
      handlers.onDropPayload(payload, 'secondary');
    } else if (finalHit.kind === 'header-tabs') {
      handlers.onDropPayload(payload, 'primary');
    } else if (finalHit.kind === 'main-viewport') {
      handlers.onDropPayload(payload, finalHit.zone);
    }
  };

  const onPointerCancel = () => {
    cleanup();
  };

  const onKeyDown = (ke: KeyboardEvent) => {
    if (ke.key === 'Escape' && isDragging) {
      ke.preventDefault();
      ke.stopPropagation();
      cleanup();
    }
  };

  activePointerCleanup = cleanup;
  window.addEventListener('pointermove', onPointerMove, true);
  window.addEventListener('pointerup', onPointerUp, true);
  window.addEventListener('pointercancel', onPointerCancel, true);
  window.addEventListener('dragstart', preventNativeDrag, true);
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('blur', onPointerCancel);
}

export function collectSiblingNamesInTree(
  rootEntries: readonly WorkspaceTreeEntry[],
  relativeSubDir?: string
): string[] {
  const cleanSub = (relativeSubDir || '')
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '');
  if (!cleanSub) {
    return rootEntries.map((e) => e.name);
  }
  const normTarget = cleanSub.toLowerCase();
  const findDir = (
    items: readonly WorkspaceTreeEntry[]
  ): WorkspaceTreeEntry | null => {
    for (const item of items) {
      if (!item.isDir) continue;
      if (item.relativePath.replace(/\\/g, '/').toLowerCase() === normTarget) {
        return item;
      }
      if (item.children && item.children.length > 0) {
        const found = findDir(item.children);
        if (found) return found;
      }
    }
    return null;
  };
  const matchedDir = findDir(rootEntries);
  return matchedDir?.children ? matchedDir.children.map((e) => e.name) : [];
}

export function findWorkspaceEntryInFolders(
  workspaceFolders: readonly WorkspaceFolderTargetSource[],
  payload: Extract<SidebarDragOpenPayload, { kind: 'workspace-entry' }>
): WorkspaceTreeEntry | null {
  const targetRel = payload.relativePath.replace(/\\/g, '/').toLowerCase();
  const targetFull = payload.fullPath?.replace(/\\/g, '/').toLowerCase();

  const searchTree = (
    items: readonly WorkspaceTreeEntry[]
  ): WorkspaceTreeEntry | null => {
    for (const entry of items) {
      if (entry.isDir) {
        if (entry.children && entry.children.length > 0) {
          const found = searchTree(entry.children);
          if (found) return found;
        }
      } else {
        const rel = entry.relativePath.replace(/\\/g, '/').toLowerCase();
        const full = entry.fullPath?.replace(/\\/g, '/').toLowerCase();
        if (rel === targetRel || (targetFull && full === targetFull)) {
          return entry;
        }
      }
    }
    return null;
  };

  const preferredFolder = workspaceFolders.find((f) => f.id === payload.folderId);
  if (preferredFolder) {
    const hit = searchTree(preferredFolder.entries);
    if (hit) return hit;
  }
  for (const folder of workspaceFolders) {
    if (folder.id === payload.folderId) continue;
    const hit = searchTree(folder.entries);
    if (hit) return hit;
  }
  return null;
}

function normalizePath(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

function joinNativeSubDir(rootPath: string, relativeSubDir: string): string {
  const sep = rootPath.includes('\\') || /^[a-zA-Z]:/.test(rootPath) ? '\\' : '/';
  const cleanRoot = rootPath.replace(/[\\/]+$/, '');
  const cleanRel = relativeSubDir
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\//g, sep);
  return cleanRel ? `${cleanRoot}${sep}${cleanRel}` : cleanRoot;
}

function matchEntryInTreeByPath(
  entries: readonly WorkspaceTreeEntry[],
  normTargetPath: string
): WorkspaceTreeEntry | null {
  for (const entry of entries) {
    if (entry.isDir) {
      if (entry.children && entry.children.length > 0) {
        const found = matchEntryInTreeByPath(entry.children, normTargetPath);
        if (found) return found;
      }
    } else {
      const fullNorm = entry.fullPath ? normalizePath(entry.fullPath) : '';
      const relNorm = normalizePath(entry.relativePath);
      if (fullNorm === normTargetPath || relNorm === normTargetPath) {
        return entry;
      }
    }
  }
  return null;
}

function extractRelativeParentDir(relativePath: string): string {
  const norm = relativePath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  const slashIdx = norm.lastIndexOf('/');
  return slashIdx > 0 ? norm.slice(0, slashIdx) : '';
}

function buildFolderTarget(
  folder: WorkspaceFolderTargetSource,
  relativeSubDir = ''
): Extract<SmartNewFileTarget, { kind: 'workspace-folder' }> {
  const cleanRelSub = relativeSubDir
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '');
  const targetDir = cleanRelSub
    ? folder.rootPath
      ? joinNativeSubDir(folder.rootPath, cleanRelSub)
      : cleanRelSub
    : undefined;
  const locationLabel = cleanRelSub
    ? `${folder.folderName}/${cleanRelSub}`
    : folder.folderName;
  return {
    kind: 'workspace-folder',
    folderId: folder.id,
    folderName: folder.folderName,
    targetDir,
    relativeSubDir: cleanRelSub || undefined,
    allowedFileTypes: folder.allowedFileTypes,
    defaultFileType: folder.defaultFileType,
    siblingNames: collectSiblingNamesInTree(folder.entries, cleanRelSub),
    locationLabel,
  };
}

/**
 * Intelligently resolves where `Ctrl+N` and TopHeader `+` should create a new file:
 * 1. If the active document lives inside one of the mounted project folders, create in that
 *    exact project folder (and same subfolder if nested).
 * 2. Else if `defaultDocDir` matches one of the mounted project folders, create in that project folder.
 * 3. Else if at least one project folder is mounted in the Sidebar, create in the first mounted project folder.
 * 4. Else if `defaultDocDir` is configured on native desktop (`canWriteDefaultDocDir`), create directly on disk there.
 * 5. Otherwise fallback to a temporary draft tab (visible under Sidebar "临时文稿").
 */
export function resolveSmartNewFileTarget(params: {
  activeDocFilePath?: string;
  workspaceFolders: readonly WorkspaceFolderTargetSource[];
  defaultDocDir?: string;
  canWriteDefaultDocDir?: boolean;
}): SmartNewFileTarget {
  const {
    activeDocFilePath,
    workspaceFolders,
    defaultDocDir,
    canWriteDefaultDocDir = false,
  } = params;

  if (activeDocFilePath && workspaceFolders.length > 0) {
    const normActive = normalizePath(activeDocFilePath);

    // 1a. Exact tree entry match (works for Tauri native, Browser FS API, and Virtual folders)
    for (const folder of workspaceFolders) {
      const matchedEntry = matchEntryInTreeByPath(folder.entries, normActive);
      if (matchedEntry) {
        const relParent = extractRelativeParentDir(matchedEntry.relativePath);
        return buildFolderTarget(folder, relParent);
      }
    }

    // 1b. Native rootPath prefix match (e.g. newly saved file whose folder hasn't been rescanned yet)
    for (const folder of workspaceFolders) {
      if (!folder.rootPath) continue;
      const normRoot = normalizePath(folder.rootPath);
      if (normActive.startsWith(`${normRoot}/`)) {
        const relFile = activeDocFilePath
          .replace(/\\/g, '/')
          .slice(folder.rootPath.replace(/\\/g, '/').replace(/\/+$/, '').length + 1);
        const relParent = extractRelativeParentDir(relFile);
        return buildFolderTarget(folder, relParent);
      }
    }
  }

  const trimmedDefaultDir = defaultDocDir?.trim() || '';
  if (trimmedDefaultDir && workspaceFolders.length > 0) {
    const normDefault = normalizePath(trimmedDefaultDir);
    const matchingFolder = workspaceFolders.find(
      (f) => f.rootPath && normalizePath(f.rootPath) === normDefault
    );
    if (matchingFolder) {
      return buildFolderTarget(matchingFolder, '');
    }
  }

  if (workspaceFolders.length > 0) {
    return buildFolderTarget(workspaceFolders[0], '');
  }

  if (trimmedDefaultDir && canWriteDefaultDocDir) {
    const folderLabel =
      trimmedDefaultDir.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ||
      trimmedDefaultDir;
    return {
      kind: 'default-doc-dir',
      dirPath: trimmedDefaultDir,
      locationLabel: folderLabel,
    };
  }

  return { kind: 'draft' };
}

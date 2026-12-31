import type {
  DiskSearchScope,
  DocKind,
  MarkdownDocument,
  TextFileEncoding,
} from '../types/editor';
import type {
  DiskContentSearchHit,
  DiskFileSearchHit,
  DiskIndexStatus,
} from './diskSearch';
import {
  DEFAULT_WINDOWS_PREVIEW_STATUS,
  normalizeWindowsPreviewStatus,
  type WindowsPreviewGroupId,
  type WindowsPreviewHandlerStatus,
} from './windowsPreviewHandler';
import {
  detectDocKindFromName,
  isSupportedDocFileName,
  isZipBundleFileName,
  stripDocExtension,
} from './docType';
import { isSvgzFileName, normalizeImageDataUrlForDisplay } from './svgz';
import { decodeTextBufferWithEncoding } from './encodingDetect';
import {
  buildXlsxBytes,
  createBlankWorkbook,
  parseDelimitedRows,
  parseXlsxBytes,
  serializeWorkbookState,
} from './sheetCodec';
import { buildDocxBytes } from './docxCodec';
import {
  buildInitialContentForFileType,
  getCreatableFileTypeOption,
  resolveNewWorkspaceFileTarget,
  splitSafeRelativeCreationPath,
  type CreatableFileTypeId,
} from './newFileTemplates';
import {
  clearBrowserDefaultDocDirHandle,
  clearBrowserImageDirHandle,
  loadAllImageAssetsFromDb,
  loadBrowserDefaultDocDirHandle,
  loadBrowserImageDirHandle,
  saveBrowserDefaultDocDirHandle,
  saveBrowserImageDirHandle,
  saveImageAssetToDb,
  type CompressedImageResult,
} from './imageStore';
import { deriveDocumentFileStem } from './markdown';
import {
  isWebCompatibilityMode,
  shouldFallbackFromBrowserPickerError,
} from './safeStorage';

interface TauriInvokeGlobal {
  core?: {
    invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
    convertFileSrc?: (filePath: string, protocol?: string) => string;
  };
  event?: {
    listen: <T = unknown>(
      event: string,
      handler: (event: { payload: T }) => void
    ) => Promise<() => void>;
  };
  window?: {
    getCurrentWindow?: () => {
      minimize: () => Promise<void>;
      toggleMaximize: () => Promise<void>;
      close: () => Promise<void>;
      isMaximized?: () => Promise<boolean>;
      setTitle?: (title: string) => Promise<void>;
      onResized?: (cb: () => void) => Promise<() => void>;
    };
  };
  invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

interface TauriInternalsGlobal {
  invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

export interface OpenedLocalFile {
  path?: string;
  name: string;
  content: string;
  docKind?: DocKind;
  encoding?: TextFileEncoding;
  truncatedBytes?: number;
  binaryBytes?: Uint8Array;
  browserFile?: File;
  browserHandle?: FileSystemFileHandle;
  browserRootHandle?: unknown;
  docRelDir?: string;
}

export interface SavedLocalFileResult {
  saved: boolean;
  path?: string;
  name?: string;
  content?: string;
}

export interface PersistedImageOutcome {
  markdownSrc: string;
  cacheKey: string;
  previewDataUrl: string;
  savedToDisk: boolean;
}

interface TauriLocalFilePayload {
  path: string;
  name: string;
  content: string;
  docKind?: string;
  encoding?: string;
  base64Data?: string;
}

function base64ToUint8Array(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function normalizeEncodingLabel(raw?: string): TextFileEncoding | undefined {
  if (
    raw === 'UTF-8' ||
    raw === 'UTF-8 BOM' ||
    raw === 'GB18030' ||
    raw === 'UTF-16LE' ||
    raw === 'UTF-16BE'
  ) {
    return raw;
  }
  return undefined;
}

export function decodeOpenedFileFromBytes(
  fileNameOrPath: string,
  bytes: Uint8Array,
  explicitStemName?: string
): OpenedLocalFile {
  const docKind = detectDocKindFromName(fileNameOrPath);
  const baseFileName = fileNameOrPath.split(/[\\/]/).pop() || fileNameOrPath;
  const stemName = explicitStemName || stripDocExtension(baseFileName);

  if (
    docKind === 'docx' ||
    docKind === 'pdf' ||
    docKind === 'image' ||
    docKind === 'epub' ||
    docKind === 'app' ||
    docKind === 'dxf'
  ) {
    return {
      path: fileNameOrPath,
      name: stemName,
      content: '',
      docKind,
      binaryBytes: bytes,
    };
  }

  if (docKind === 'sheet') {
    if (/\.xlsx$/i.test(fileNameOrPath)) {
      const wb = parseXlsxBytes(bytes);
      return {
        path: fileNameOrPath,
        name: stemName,
        content: serializeWorkbookState(wb),
        docKind: 'sheet',
      };
    }
    const decoded = decodeTextBufferWithEncoding(bytes);
    const delimiter = /\.tsv$/i.test(fileNameOrPath) ? '\t' : ',';
    const rows = parseDelimitedRows(decoded.text, delimiter);
    return {
      path: fileNameOrPath,
      name: stemName,
      content: serializeWorkbookState({
        format: delimiter === '\t' ? 'tsv' : 'csv',
        activeSheetIndex: 0,
        sheets: [{ id: 'sheet-1', name: stemName || 'Sheet1', rows }],
      }),
      docKind: 'sheet',
      encoding: decoded.encoding,
    };
  }

  if (docKind === 'har') {
    const harText = new TextDecoder('utf-8', { fatal: false })
      .decode(bytes)
      .replace(/^\uFEFF/, '');
    return {
      path: fileNameOrPath,
      name: stemName,
      content: harText,
      docKind: 'har',
      encoding: 'UTF-8',
    };
  }

  const decoded = decodeTextBufferWithEncoding(bytes);
  return {
    path: fileNameOrPath,
    name: stemName,
    content: decoded.text,
    docKind:
      docKind === 'todo'
        ? 'todo'
        : docKind === 'diary'
        ? 'diary'
        : docKind === 'daily'
        ? 'daily'
        : docKind === 'launch'
        ? 'launch'
        : 'markdown',
    encoding: decoded.encoding,
    truncatedBytes: decoded.truncatedBytes,
  };
}

function normalizeTauriOpenedPayload(res: TauriLocalFilePayload): OpenedLocalFile {
  if (res.base64Data && isZipBundleFileName(res.path)) {
    return {
      path: res.path,
      name: res.name,
      content: '',
      binaryBytes: base64ToUint8Array(res.base64Data),
    };
  }

  const kind: DocKind =
    res.docKind === 'docx' ||
    res.docKind === 'pdf' ||
    res.docKind === 'image' ||
    res.docKind === 'sheet' ||
    res.docKind === 'epub' ||
    res.docKind === 'app' ||
    res.docKind === 'todo' ||
    res.docKind === 'diary' ||
    res.docKind === 'daily' ||
    res.docKind === 'launch' ||
    res.docKind === 'dxf' ||
    res.docKind === 'har'
      ? res.docKind
      : detectDocKindFromName(res.path);

  if (res.base64Data && (kind === 'sheet' || kind === 'har' || res.encoding === 'RAW_BYTES')) {
    return decodeOpenedFileFromBytes(
      res.path,
      base64ToUint8Array(res.base64Data),
      res.name
    );
  }

  if (kind === 'sheet') {
    const delimiter = /\.tsv$/i.test(res.path) ? '\t' : ',';
    const rows = parseDelimitedRows(res.content || '', delimiter);
    return {
      path: res.path,
      name: res.name,
      content: serializeWorkbookState({
        format: delimiter === '\t' ? 'tsv' : 'csv',
        activeSheetIndex: 0,
        sheets: [{ id: 'sheet-1', name: res.name || 'Sheet1', rows }],
      }),
      docKind: 'sheet',
      encoding: normalizeEncodingLabel(res.encoding) || 'UTF-8',
    };
  }

  return {
    path: res.path,
    name: res.name,
    content: res.content,
    docKind: kind,
    encoding: normalizeEncodingLabel(res.encoding),
    binaryBytes: res.base64Data ? base64ToUint8Array(res.base64Data) : undefined,
  };
}

interface TauriSavedImageResult {
  filePath: string;
  markdownSrc: string;
}

interface BrowserFileSystemWritableFileStream {
  write(data: Blob | BufferSource | string): Promise<void>;
  close(): Promise<void>;
}

interface BrowserFileHandleLike {
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<BrowserFileSystemWritableFileStream>;
  isSameEntry?(other: BrowserFileHandleLike): Promise<boolean>;
}

interface BrowserDirectoryHandleLike {
  name: string;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<BrowserFileHandleLike>;
  getDirectoryHandle?(name: string, options?: { create?: boolean }): Promise<BrowserDirectoryHandleLike>;
  queryPermission?(desc?: { mode?: 'read' | 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?(desc?: { mode?: 'read' | 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>;
}

type BrowserPickerWindow = Window & {
  showOpenFilePicker?: (options?: Record<string, unknown>) => Promise<BrowserFileHandleLike[]>;
  showSaveFilePicker?: (options?: Record<string, unknown>) => Promise<BrowserFileHandleLike>;
  showDirectoryPicker?: (options?: Record<string, unknown>) => Promise<BrowserDirectoryHandleLike>;
};

const browserDocFileHandles = new Map<string, BrowserFileHandleLike>();
const browserDocWorkspaceRoots = new Map<
  string,
  { rootHandle: BrowserDirectoryHandleLike; docRelDir: string }
>();
let cachedBrowserImageDirHandle: BrowserDirectoryHandleLike | null = null;
let cachedBrowserDefaultDocDirHandle: BrowserDirectoryHandleLike | null = null;

function getTauriInvoke(): (<T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>) | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    __TAURI__?: TauriInvokeGlobal;
    __TAURI_INTERNALS__?: TauriInternalsGlobal;
  };
  if (win.__TAURI__?.core?.invoke) {
    return win.__TAURI__.core.invoke.bind(win.__TAURI__.core);
  }
  if (win.__TAURI__?.invoke) {
    return win.__TAURI__.invoke.bind(win.__TAURI__);
  }
  if (win.__TAURI_INTERNALS__?.invoke) {
    return win.__TAURI_INTERNALS__.invoke.bind(win.__TAURI_INTERNALS__);
  }
  return null;
}

export interface VirtualWorkspaceRoot {
  kind: 'virtual-files';
  folderName: string;
  filesMap: Map<string, File>;
  virtualDirs: Set<string>;
}

export function isVirtualWorkspaceRoot(val: unknown): val is VirtualWorkspaceRoot {
  return (
    Boolean(val) &&
    typeof val === 'object' &&
    (val as { kind?: unknown }).kind === 'virtual-files' &&
    (val as { filesMap?: unknown }).filesMap instanceof Map
  );
}

const browserDocVirtualRoots = new Map<
  string,
  { root: VirtualWorkspaceRoot; docRelDir: string }
>();

export function isTauriNativeClient(): boolean {
  return getTauriInvoke() !== null;
}

/**
 * Native File System Access API pickers (`showOpenFilePicker` / `showSaveFilePicker`)
 * throw `SecurityError` inside cross-origin subframes (e.g. AI Studio preview iframe).
 * Returning false when embedded inside an iframe routes directly to `<input type="file">`
 * and Blob download fallbacks while preserving synchronous user gesture activation.
 */
export function hasBrowserFsAccess(): boolean {
  if (typeof window === 'undefined') return false;
  if (isWebCompatibilityMode()) return false;
  const win = window as BrowserPickerWindow;
  return typeof win.showOpenFilePicker === 'function' && typeof win.showSaveFilePicker === 'function';
}

export function hasBrowserDirectoryPicker(): boolean {
  if (typeof window === 'undefined') return false;
  if (isWebCompatibilityMode()) return false;
  const win = window as BrowserPickerWindow;
  return typeof win.showDirectoryPicker === 'function';
}

/**
 * Returns true if the current environment can open/import a local folder workspace
 * (via Tauri native dialog, `showDirectoryPicker`, or `<input webkitdirectory>` fallback).
 */
export function supportsWorkspaceFolderPicker(): boolean {
  return isTauriNativeClient() || typeof document !== 'undefined';
}

export function bindBrowserFileHandle(docId: string, handle: unknown): void {
  if (handle && typeof (handle as BrowserFileHandleLike).createWritable === 'function') {
    browserDocFileHandles.set(docId, handle as BrowserFileHandleLike);
  }
}

export function releaseBrowserFileHandle(docId: string): void {
  browserDocFileHandles.delete(docId);
  browserDocWorkspaceRoots.delete(docId);
  browserDocVirtualRoots.delete(docId);
}

export function bindBrowserDocWorkspaceRoot(
  docId: string,
  rootHandle: unknown,
  docRelDir: string
): void {
  if (isVirtualWorkspaceRoot(rootHandle)) {
    browserDocVirtualRoots.set(docId, {
      root: rootHandle,
      docRelDir,
    });
    return;
  }
  if (
    rootHandle &&
    typeof (rootHandle as BrowserDirectoryHandleLike).getDirectoryHandle === 'function'
  ) {
    browserDocWorkspaceRoots.set(docId, {
      rootHandle: rootHandle as BrowserDirectoryHandleLike,
      docRelDir,
    });
  }
}

export function hasBoundBrowserWorkspaceRoot(docId: string): boolean {
  return browserDocWorkspaceRoots.has(docId) || browserDocVirtualRoots.has(docId);
}

export function hasBoundLocalTarget(doc: MarkdownDocument): boolean {
  if (isTauriNativeClient()) {
    return Boolean(doc.filePath);
  }
  return browserDocFileHandles.has(doc.id);
}

export async function hydrateBrowserImageDirHandle(): Promise<string | null> {
  if (isTauriNativeClient()) return null;
  const stored = (await loadBrowserImageDirHandle()) as BrowserDirectoryHandleLike | null;
  if (stored && typeof stored.getFileHandle === 'function') {
    cachedBrowserImageDirHandle = stored;
    return stored.name || '已选择本地目录';
  }
  return null;
}

export async function clearCustomImageDirectory(): Promise<void> {
  cachedBrowserImageDirHandle = null;
  if (!isTauriNativeClient()) {
    await clearBrowserImageDirHandle();
  }
}

export async function hydrateBrowserDefaultDocDirHandle(): Promise<string | null> {
  if (isTauriNativeClient()) return null;
  const stored = (await loadBrowserDefaultDocDirHandle()) as BrowserDirectoryHandleLike | null;
  if (stored && typeof stored.getFileHandle === 'function') {
    cachedBrowserDefaultDocDirHandle = stored;
    return stored.name || '已选择默认文稿目录';
  }
  return null;
}

export async function clearDefaultDocDirectory(): Promise<void> {
  cachedBrowserDefaultDocDirHandle = null;
  if (!isTauriNativeClient()) {
    await clearBrowserDefaultDocDirHandle();
  }
}

export async function pickDefaultDocDirectory(
  currentDir?: string
): Promise<string | null> {
  const invoke = getTauriInvoke();
  if (invoke) {
    const selected = await invoke<string | null>('pick_image_directory', {
      defaultDir: currentDir || null,
    });
    return selected || null;
  }

  const win = window as BrowserPickerWindow;
  if (!isWebCompatibilityMode() && typeof win.showDirectoryPicker === 'function') {
    try {
      const dirHandle = await win.showDirectoryPicker({ mode: 'readwrite' });
      cachedBrowserDefaultDocDirHandle = dirHandle;
      await saveBrowserDefaultDocDirHandle(dirHandle);
      return dirHandle.name || '默认文稿目录';
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        return null;
      }
      if (shouldFallbackFromBrowserPickerError(err)) {
        throw new Error('浏览器兼容沙箱不支持直接挂载写入目录，按 Ctrl+S 将自动导出下载');
      }
      throw err;
    }
  }
  return null;
}

export async function pickCustomImageDirectory(
  currentDir?: string
): Promise<string | null> {
  const invoke = getTauriInvoke();
  if (invoke) {
    const safeDefaultDir =
      currentDir && !isRelativeOrTemplateImageDir(currentDir) ? currentDir.trim() : null;
    const selected = await invoke<string | null>('pick_image_directory', {
      defaultDir: safeDefaultDir,
    });
    return selected || null;
  }

  const win = window as BrowserPickerWindow;
  if (!isWebCompatibilityMode() && typeof win.showDirectoryPicker === 'function') {
    try {
      const dirHandle = await win.showDirectoryPicker({ mode: 'readwrite' });
      cachedBrowserImageDirHandle = dirHandle;
      await saveBrowserImageDirHandle(dirHandle);
      return dirHandle.name || '本地图片目录';
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        return null;
      }
      if (shouldFallbackFromBrowserPickerError(err)) {
        throw new Error('浏览器兼容沙箱下粘贴的图片会自动保存在会话缓存中');
      }
      throw err;
    }
  }
  return null;
}

export async function openLocalMarkdownViaPicker(): Promise<OpenedLocalFile | 'unsupported-browser' | null> {
  const invoke = getTauriInvoke();
  if (invoke) {
    const res = await invoke<TauriLocalFilePayload | null>('pick_open_markdown_file');
    if (!res) return null;
    return normalizeTauriOpenedPayload(res);
  }

  if (isWebCompatibilityMode()) {
    return 'unsupported-browser';
  }

  const win = window as BrowserPickerWindow;
  if (typeof win.showOpenFilePicker === 'function') {
    try {
      const [handle] = await win.showOpenFilePicker({
        multiple: false,
        types: [
          {
            description:
              '全部支持文件（Markdown / 工作日报 / 项目启动台 / 待办卡片 / 日记本 / CAD 图纸 / Word / 表格 / EPUB / PDF / IPA / APK / 配置与日志 / 图片）',
            accept: {
              'text/markdown': ['.md', '.markdown'],
              'text/plain': ['.txt', '.json', '.har', '.todo', '.diary', '.daily', '.launch', '.dxf', '.yaml', '.yml', '.toml', '.ini', '.log', '.csv', '.tsv'],
              'application/json': ['.json', '.har', '.todo', '.diary', '.daily', '.launch'],
              'application/dxf': ['.dxf'],
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
              'application/epub+zip': ['.epub'],
              'application/pdf': ['.pdf'],
              'application/zip': ['.zip'],
              'application/vnd.android.package-archive': ['.apk'],
              'application/octet-stream': ['.ipa', '.apk', '.dxf'],
              'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.svg', '.svgz', '.ico', '.avif'],
            },
          },
          {
            description: 'CAD 工程图纸 (.dxf)',
            accept: {
              'application/dxf': ['.dxf'],
              'text/plain': ['.dxf'],
            },
          },
          {
            description: '待办卡片 (.todo)',
            accept: {
              'application/json': ['.todo'],
              'text/plain': ['.todo'],
            },
          },
          {
            description: '日记本 (.diary)',
            accept: {
              'application/json': ['.diary'],
              'text/plain': ['.diary'],
            },
          },
          {
            description: '工作日报 (.daily)',
            accept: {
              'application/json': ['.daily'],
              'text/plain': ['.daily'],
            },
          },
          {
            description: '项目启动台 (.launch)',
            accept: {
              'application/json': ['.launch'],
              'text/plain': ['.launch'],
            },
          },
          {
            description: '移动安装包 (.ipa / .apk)',
            accept: {
              'application/vnd.android.package-archive': ['.apk'],
              'application/octet-stream': ['.ipa', '.apk'],
            },
          },
          {
            description: '表格数据 (.xlsx / .csv / .tsv)',
            accept: {
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
              'text/csv': ['.csv', '.tsv'],
            },
          },
          {
            description: 'EPUB 电子书 (.epub)',
            accept: {
              'application/epub+zip': ['.epub'],
            },
          },
          {
            description: 'Word 文档 (.docx)',
            accept: {
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
            },
          },
          {
            description: 'PDF 文档 (只读)',
            accept: {
              'application/pdf': ['.pdf'],
            },
          },
          {
            description: '图片文件',
            accept: {
              'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.svg', '.svgz', '.ico', '.avif'],
            },
          },
        ],
      });
      if (!handle) return null;
      const file = await handle.getFile();
      if (detectDocKindFromName(file.name) === 'app') {
        return {
          path: file.name,
          name: stripDocExtension(file.name),
          content: '',
          docKind: 'app',
          browserFile: file,
        };
      }
      if (
        detectDocKindFromName(file.name) === 'image' &&
        (isSvgzFileName(file.name) || file.size > 8 * 1024 * 1024)
      ) {
        return {
          path: file.name,
          name: stripDocExtension(file.name),
          content: '',
          docKind: 'image',
          browserFile: file,
        };
      }
      const rawBytes = new Uint8Array(await file.arrayBuffer());
      if (isZipBundleFileName(file.name)) {
        return {
          path: file.name,
          name: stripDocExtension(file.name),
          content: '',
          binaryBytes: rawBytes,
        };
      }
      const decoded = decodeOpenedFileFromBytes(file.name, rawBytes);
      const isWritableFormat =
        decoded.docKind === 'markdown' ||
        decoded.docKind === 'docx' ||
        decoded.docKind === 'sheet' ||
        decoded.docKind === 'todo' ||
        decoded.docKind === 'diary' ||
        decoded.docKind === 'daily' ||
        decoded.docKind === 'launch';
      return {
        ...decoded,
        browserHandle: isWritableFormat
          ? (handle as unknown as FileSystemFileHandle)
          : undefined,
      };
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        return null;
      }
      if (shouldFallbackFromBrowserPickerError(err)) {
        return 'unsupported-browser';
      }
      throw err;
    }
  }

  return 'unsupported-browser';
}

export async function getLocalFileSizeNative(path: string): Promise<number | null> {
  const invoke = getTauriInvoke();
  if (!invoke || !path) return null;
  try {
    const size = await invoke<number>('get_local_file_size', { path });
    return typeof size === 'number' && Number.isFinite(size) && size >= 0 ? size : null;
  } catch {
    return null;
  }
}

export async function readLocalFileRangeNative(
  path: string,
  offset: number,
  length: number
): Promise<Uint8Array | null> {
  const invoke = getTauriInvoke();
  if (!invoke || !path || length <= 0) return new Uint8Array(0);
  try {
    const raw = await invoke<ArrayBuffer | Uint8Array | number[]>('read_local_file_range', {
      path,
      offset: Math.max(0, Math.floor(offset)),
      length: Math.max(0, Math.floor(length)),
    });
    if (raw instanceof Uint8Array) return raw;
    if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
    if (Array.isArray(raw)) return new Uint8Array(raw);
    return null;
  } catch {
    return null;
  }
}

export async function readLocalBinaryFile(path: string): Promise<Uint8Array | null> {
  const invoke = getTauriInvoke();
  if (!invoke || !path) return null;
  try {
    const raw = await invoke<ArrayBuffer | Uint8Array | number[]>('read_local_binary_raw', {
      path,
    });
    if (raw instanceof Uint8Array) return raw;
    if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
    if (Array.isArray(raw)) return new Uint8Array(raw);
  } catch {
    // Fallback to Base64 command on older desktop builds only for modest file sizes
  }
  const fileSize = await getLocalFileSizeNative(path);
  if (fileSize !== null && fileSize > 24 * 1024 * 1024) {
    return null;
  }
  try {
    const b64 = await invoke<string>('read_local_binary_file', { path });
    return b64 ? base64ToUint8Array(b64) : null;
  } catch {
    return null;
  }
}

export async function readLocalFileContent(path: string): Promise<string | null> {
  const invoke = getTauriInvoke();
  if (!invoke || !path) return null;
  try {
    return await invoke<string>('read_local_text_file', { path });
  } catch {
    const rawBytes = await readLocalBinaryFile(path);
    if (!rawBytes) return null;
    return decodeTextBufferWithEncoding(rawBytes).text;
  }
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, b64] = dataUrl.split(',');
  const mimeMatch = header.match(/data:([^;]+);base64/i);
  const mime = mimeMatch ? mimeMatch[1] : 'image/png';
  const binary = atob(b64 || '');
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

function extractAssetIdsFromMarkdown(markdown: string): string[] {
  const ids = new Set<string>();
  const regex = /asset:\/\/([a-zA-Z0-9_-]+)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(markdown)) !== null) {
    ids.add(match[1]);
  }
  return Array.from(ids);
}

function inferExtFromDataUrl(dataUrl: string): string {
  const lower = dataUrl.slice(0, 40).toLowerCase();
  if (lower.startsWith('data:image/webp')) return 'webp';
  if (lower.startsWith('data:image/jpeg') || lower.startsWith('data:image/jpg')) return 'jpg';
  if (lower.startsWith('data:image/gif')) return 'gif';
  return 'png';
}

/**
 * When an unsaved desktop document containing temporary `asset://` images is saved
 * to a real disk path for the first time, materialize those images into the sibling
 * `/images` directory (or custom image dir) and rewrite the markdown links cleanly.
 */
async function materializePendingAssetImagesForDesktop(
  docFilePath: string,
  content: string,
  customImageDir: string,
  imageAssets: Record<string, string>,
  imagePathStyle: 'absolute' | 'relative' = 'absolute'
): Promise<{
  nextContent: string;
  migratedPreviewMap: Record<string, string>;
}> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    return { nextContent: content, migratedPreviewMap: {} };
  }

  const assetIds = extractAssetIdsFromMarkdown(content);
  if (assetIds.length === 0) {
    return { nextContent: content, migratedPreviewMap: {} };
  }

  let nextContent = content;
  const migratedPreviewMap: Record<string, string> = {};
  let dbFallbackMap: Record<string, string> | null = null;
  const target = resolveDesktopImageSaveTarget({
    docFilePath,
    customImageDir,
    imagePathStyle,
  });

  for (const assetId of assetIds) {
    let dataUrl = imageAssets[assetId];
    if (!dataUrl || !dataUrl.startsWith('data:image/')) {
      if (dbFallbackMap === null) {
        dbFallbackMap = await loadAllImageAssetsFromDb().catch(() => ({}));
      }
      dataUrl = dbFallbackMap[assetId];
    }
    if (!dataUrl || !dataUrl.startsWith('data:image/')) continue;

    const ext = inferExtFromDataUrl(dataUrl);
    const saved = await invoke<TauriSavedImageResult>('save_local_image', {
      docFilePath: target.docFilePath,
      customImageDir: target.customImageDir,
      fileName: `${assetId}.${ext}`,
      base64Data: dataUrl,
      preferRelativePath: target.preferRelativePath,
    });
    const finalSrc = resolveDesktopMarkdownImageSrc(
      saved,
      target.preferRelativePath,
      docFilePath
    );
    const oldUri = `asset://${assetId}`;
    nextContent = nextContent.split(oldUri).join(finalSrc);
    migratedPreviewMap[`${docFilePath}::${finalSrc}`] = dataUrl;
    migratedPreviewMap[finalSrc] = dataUrl;
  }

  return { nextContent, migratedPreviewMap };
}

function joinDirPath(dir: string, fileName: string): string {
  const trimmed = dir.trim().replace(/[\\/]+$/, '');
  const sep = trimmed.includes('\\') || /^[a-zA-Z]:/.test(trimmed) ? '\\' : '/';
  return `${trimmed}${sep}${fileName}`;
}

export async function saveMarkdownDocumentToLocal(
  doc: MarkdownDocument,
  options: {
    forceSaveAs?: boolean;
    defaultDocDir?: string;
    customImageDir: string;
    imagePathStyle?: 'absolute' | 'relative';
    imageAssets: Record<string, string>;
    onDownloadFallback: (filename: string, content: string) => void;
  }
): Promise<{
  result: SavedLocalFileResult;
  migratedPreviewMap: Record<string, string>;
}> {
  const invoke = getTauriInvoke();

  if (invoke) {
    let targetPath = !options.forceSaveAs ? doc.filePath : undefined;
    let targetName = doc.title;
    let finalContent = doc.content;
    let migratedPreviewMap: Record<string, string> = {};

    if (!targetPath && !options.forceSaveAs && options.defaultDocDir?.trim()) {
      const dir = options.defaultDocDir.trim();
      const baseStem = deriveDocumentFileStem(doc.title, doc.content);
      let candidateStem = baseStem;
      let candidatePath = joinDirPath(dir, `${candidateStem}.md`);

      for (let idx = 1; idx <= 99; idx++) {
        try {
          await invoke<string>('read_local_text_file', { path: candidatePath });
          candidateStem = `${baseStem}-${idx}`;
          candidatePath = joinDirPath(dir, `${candidateStem}.md`);
        } catch {
          break;
        }
      }

      targetPath = candidatePath;
      targetName = candidateStem;
    }

    if (targetPath) {
      const migrated = await materializePendingAssetImagesForDesktop(
        targetPath,
        finalContent,
        options.customImageDir,
        options.imageAssets,
        options.imagePathStyle || 'absolute'
      );
      finalContent = migrated.nextContent;
      migratedPreviewMap = migrated.migratedPreviewMap;

      await invoke('write_local_text_file', {
        path: targetPath,
        content: finalContent,
      });

      return {
        result: {
          saved: true,
          path: targetPath,
          name: targetName,
          content: finalContent,
        },
        migratedPreviewMap,
      };
    }

    const picked = await invoke<TauriLocalFilePayload | null>('pick_save_markdown_file', {
      defaultName: doc.title || '新文稿',
      defaultDir: doc.filePath || options.defaultDocDir || null,
      content: finalContent,
    });

    if (!picked) {
      return { result: { saved: false }, migratedPreviewMap: {} };
    }

    targetPath = picked.path;
    targetName = picked.name;

    const migrated = await materializePendingAssetImagesForDesktop(
      targetPath,
      finalContent,
      options.customImageDir,
      options.imageAssets,
      options.imagePathStyle || 'absolute'
    );
    if (migrated.nextContent !== finalContent) {
      finalContent = migrated.nextContent;
      migratedPreviewMap = migrated.migratedPreviewMap;
      await invoke('write_local_text_file', {
        path: targetPath,
        content: finalContent,
      });
    }

    return {
      result: {
        saved: true,
        path: targetPath,
        name: targetName,
        content: finalContent,
      },
      migratedPreviewMap,
    };
  }

  // Browser Mode: File System Access API -> fallback to direct download
  const win = window as BrowserPickerWindow;
  const existingHandle = !options.forceSaveAs ? browserDocFileHandles.get(doc.id) : undefined;

  if (existingHandle) {
    const writable = await existingHandle.createWritable();
    await writable.write(doc.content);
    await writable.close();
    return {
      result: {
        saved: true,
        path: existingHandle.name,
        name: existingHandle.name.replace(/\.(md|markdown|txt)$/i, ''),
        content: doc.content,
      },
      migratedPreviewMap: {},
    };
  }

  if (
    !options.forceSaveAs &&
    options.defaultDocDir?.trim() &&
    cachedBrowserDefaultDocDirHandle
  ) {
    const granted = await ensureDirectoryWritePermission(cachedBrowserDefaultDocDirHandle);
    if (granted) {
      const baseStem = deriveDocumentFileStem(doc.title, doc.content);
      let candidateStem = baseStem;
      let candidateFile = `${candidateStem}.md`;

      for (let idx = 1; idx <= 99; idx++) {
        try {
          await cachedBrowserDefaultDocDirHandle.getFileHandle(candidateFile, {
            create: false,
          });
          candidateStem = `${baseStem}-${idx}`;
          candidateFile = `${candidateStem}.md`;
        } catch {
          break;
        }
      }

      const handle = await cachedBrowserDefaultDocDirHandle.getFileHandle(candidateFile, {
        create: true,
      });
      const writable = await handle.createWritable();
      await writable.write(doc.content);
      await writable.close();
      browserDocFileHandles.set(doc.id, handle);

      return {
        result: {
          saved: true,
          path: `${cachedBrowserDefaultDocDirHandle.name}/${candidateFile}`,
          name: candidateStem,
          content: doc.content,
        },
        migratedPreviewMap: {},
      };
    }
  }

  if (!isWebCompatibilityMode() && typeof win.showSaveFilePicker === 'function') {
    try {
      const safeName = (doc.title || '新文稿').replace(/[\\/:*?"<>|]/g, '_');
      const suggested = /\.(md|markdown|txt)$/i.test(safeName)
        ? safeName
        : `${safeName}.md`;
      const handle = await win.showSaveFilePicker({
        suggestedName: suggested,
        types: [
          {
            description: 'Markdown 文档',
            accept: {
              'text/markdown': ['.md', '.markdown'],
              'text/plain': ['.txt'],
            },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(doc.content);
      await writable.close();
      browserDocFileHandles.set(doc.id, handle);
      return {
        result: {
          saved: true,
          path: handle.name,
          name: handle.name.replace(/\.(md|markdown|txt)$/i, ''),
          content: doc.content,
        },
        migratedPreviewMap: {},
      };
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        return { result: { saved: false }, migratedPreviewMap: {} };
      }
      if (!shouldFallbackFromBrowserPickerError(err)) {
        throw err;
      }
      // Fall through to direct download in cross-origin iframes / restricted contexts
    }
  }

  const safeName = (doc.title || '无标题').replace(/[\\/:*?"<>|]/g, '_');
  options.onDownloadFallback(`${safeName}.md`, doc.content);
  return {
    result: {
      saved: true,
      name: doc.title,
      content: doc.content,
    },
    migratedPreviewMap: {},
  };
}

export async function saveDocxDocumentToLocal(
  doc: MarkdownDocument,
  docxBytes: Uint8Array,
  options: {
    forceSaveAs?: boolean;
    defaultDocDir?: string;
    onDownloadFallback: (filename: string, bytes: Uint8Array) => void;
  }
): Promise<SavedLocalFileResult> {
  const invoke = getTauriInvoke();
  const base64Data = uint8ArrayToBase64(docxBytes);

  if (invoke) {
    const targetPath = !options.forceSaveAs ? doc.filePath : undefined;
    if (targetPath && /\.docx$/i.test(targetPath)) {
      await invoke('write_local_binary_file', { path: targetPath, base64Data });
      return {
        saved: true,
        path: targetPath,
        name: doc.title,
      };
    }
    const picked = await invoke<TauriLocalFilePayload | null>('pick_save_docx_file', {
      defaultName: doc.title || '新文档',
      defaultDir: doc.filePath || options.defaultDocDir || null,
      base64Data,
    });
    if (!picked) return { saved: false };
    return {
      saved: true,
      path: picked.path,
      name: picked.name,
    };
  }

  const win = window as BrowserPickerWindow;
  const existingHandle = !options.forceSaveAs ? browserDocFileHandles.get(doc.id) : undefined;
  if (existingHandle && /\.docx$/i.test(existingHandle.name)) {
    const writable = await existingHandle.createWritable();
    await writable.write(new Blob([docxBytes.slice().buffer], {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    }));
    await writable.close();
    return {
      saved: true,
      path: existingHandle.name,
      name: stripDocExtension(existingHandle.name),
    };
  }

  const safeName = (doc.title || '新文档').replace(/[\\/:*?"<>|]/g, '_');
  const suggested = /\.docx$/i.test(safeName) ? safeName : `${safeName}.docx`;

  if (!isWebCompatibilityMode() && typeof win.showSaveFilePicker === 'function') {
    try {
      const handle = await win.showSaveFilePicker({
        suggestedName: suggested,
        types: [
          {
            description: 'Word 文档 (.docx)',
            accept: {
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
            },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(new Blob([docxBytes.slice().buffer], {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }));
      await writable.close();
      browserDocFileHandles.set(doc.id, handle);
      return {
        saved: true,
        path: handle.name,
        name: stripDocExtension(handle.name),
      };
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        return { saved: false };
      }
      if (!shouldFallbackFromBrowserPickerError(err)) {
        throw err;
      }
      // Fall through to direct download in cross-origin iframes / restricted contexts
    }
  }

  options.onDownloadFallback(suggested, docxBytes);
  return {
    saved: true,
    name: stripDocExtension(suggested),
  };
}

export async function saveBinaryDocumentToLocal(params: {
  docId?: string;
  existingPath?: string;
  defaultName: string;
  ext: string;
  mimeType: string;
  description: string;
  bytes: Uint8Array;
  forceSaveAs?: boolean;
  defaultDocDir?: string;
  onDownloadFallback: (filename: string, bytes: Uint8Array) => void;
}): Promise<SavedLocalFileResult> {
  const cleanExt = params.ext.replace(/^\./, '').toLowerCase();
  const extRegex = new RegExp(`\\.${cleanExt}$`, 'i');
  const safeName = (params.defaultName || '新文件').replace(/[\\/:*?"<>|]/g, '_');
  const suggested = extRegex.test(safeName) ? safeName : `${safeName}.${cleanExt}`;

  const invoke = getTauriInvoke();
  const base64Data = uint8ArrayToBase64(params.bytes);

  if (invoke) {
    const targetPath = !params.forceSaveAs ? params.existingPath : undefined;
    if (targetPath && extRegex.test(targetPath)) {
      await invoke('write_local_binary_file', { path: targetPath, base64Data });
      return {
        saved: true,
        path: targetPath,
        name: stripDocExtension(targetPath.split(/[\\/]/).pop() || suggested),
      };
    }
    const picked = await invoke<TauriLocalFilePayload | null>('pick_save_binary_file', {
      defaultName: suggested,
      defaultDir: params.existingPath || params.defaultDocDir || null,
      ext: cleanExt,
      description: params.description,
      base64Data,
    });
    if (!picked) return { saved: false };
    return {
      saved: true,
      path: picked.path,
      name: picked.name,
    };
  }

  const win = window as BrowserPickerWindow;
  const existingHandle =
    !params.forceSaveAs && params.docId
      ? browserDocFileHandles.get(params.docId)
      : undefined;
  if (existingHandle && extRegex.test(existingHandle.name)) {
    const writable = await existingHandle.createWritable();
    await writable.write(
      new Blob([params.bytes.slice().buffer], { type: params.mimeType })
    );
    await writable.close();
    return {
      saved: true,
      path: existingHandle.name,
      name: stripDocExtension(existingHandle.name),
    };
  }

  if (!isWebCompatibilityMode() && typeof win.showSaveFilePicker === 'function') {
    try {
      const handle = await win.showSaveFilePicker({
        suggestedName: suggested,
        types: [
          {
            description: params.description,
            accept: {
              [params.mimeType]: [`.${cleanExt}`],
            },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(
        new Blob([params.bytes.slice().buffer], { type: params.mimeType })
      );
      await writable.close();
      if (params.docId) {
        browserDocFileHandles.set(params.docId, handle);
      }
      return {
        saved: true,
        path: handle.name,
        name: stripDocExtension(handle.name),
      };
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        return { saved: false };
      }
      if (!shouldFallbackFromBrowserPickerError(err)) {
        throw err;
      }
    }
  }

  params.onDownloadFallback(suggested, params.bytes);
  return {
    saved: true,
    name: stripDocExtension(suggested),
  };
}

export async function exportHtmlDocumentToLocal(options: {
  title: string;
  htmlContent: string;
  onDownloadFallback: (filename: string, content: string) => void;
}): Promise<{ saved: boolean; fileName?: string }> {
  const safeName = (options.title || '新文稿').replace(/[\\/:*?"<>|]/g, '_');
  const suggested = /\.html?$/i.test(safeName) ? safeName : `${safeName}.html`;
  const invoke = getTauriInvoke();
  if (invoke) {
    const savedPath = await invoke<string | null>('pick_save_html_file', {
      defaultName: suggested,
      content: options.htmlContent,
    });
    if (!savedPath) {
      return { saved: false };
    }
    const baseName = savedPath.split(/[\\/]/).pop() || suggested;
    return { saved: true, fileName: baseName };
  }

  const win = window as BrowserPickerWindow;

  if (!isWebCompatibilityMode() && typeof win.showSaveFilePicker === 'function') {
    try {
      const handle = await win.showSaveFilePicker({
        suggestedName: suggested,
        types: [
          {
            description: 'HTML 网页文档',
            accept: {
              'text/html': ['.html', '.htm'],
            },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(options.htmlContent);
      await writable.close();
      return { saved: true, fileName: handle.name || suggested };
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        return { saved: false };
      }
      // Fallback to browser download if picker fails in restricted WebView contexts
    }
  }

  options.onDownloadFallback(suggested, options.htmlContent);
  return { saved: true, fileName: suggested };
}

async function ensureDirectoryWritePermission(
  handle: BrowserDirectoryHandleLike
): Promise<boolean> {
  if (!handle.queryPermission || !handle.requestPermission) return true;
  const status = await handle.queryPermission({ mode: 'readwrite' });
  if (status === 'granted') return true;
  const next = await handle.requestPermission({ mode: 'readwrite' });
  return next === 'granted';
}

export type DesktopImageStorageKind =
  | 'custom'
  | 'doc-template'
  | 'doc-sibling'
  | 'default-doc-sibling'
  | 'app-default';

export interface DesktopImageSaveTarget {
  docFilePath: string | null;
  customImageDir: string | null;
  storageKind: DesktopImageStorageKind;
  preferRelativePath: boolean;
}

const IMAGE_DIR_FILENAME_VAR_RE = /\$\{\s*(?:filename|fileName|notename|noteName)\s*\}/gi;
const IMAGE_DIR_DIRNAME_VAR_RE = /\$\{\s*(?:dirname|dirName)\s*\}/gi;

function isAbsoluteDiskPath(raw: string): boolean {
  const trimmed = raw.trim();
  return (
    /^[a-zA-Z]:[\\/]/.test(trimmed) ||
    trimmed.startsWith('\\\\') ||
    trimmed.startsWith('/')
  );
}

export function hasImageDirTemplateVar(raw: string): boolean {
  const trimmed = (raw || '').trim();
  if (!trimmed) return false;
  return (
    /\$\{\s*(?:filename|fileName|notename|noteName|dirname|dirName)\s*\}/i.test(
      trimmed
    )
  );
}

export function isRelativeOrTemplateImageDir(raw: string): boolean {
  const trimmed = (raw || '').trim();
  if (!trimmed) return false;
  return hasImageDirTemplateVar(trimmed) || !isAbsoluteDiskPath(trimmed);
}

function sanitizeImageDirSegment(raw: string, fallback = 'images'): string {
  const cleaned = (raw || '')
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '_')
    .replace(/[. ]+$/g, '')
    .trim();
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return fallback;
  }
  return cleaned;
}

function splitDiskPathInfo(filePath: string): {
  dir: string;
  dirName: string;
  fileStem: string;
  sep: '\\' | '/';
} {
  const trimmed = filePath.trim();
  const sep: '\\' | '/' =
    trimmed.includes('\\') || /^[a-zA-Z]:/.test(trimmed) ? '\\' : '/';
  const normalized = trimmed.replace(/[\\/]+/g, '/');
  const lastSlash = normalized.lastIndexOf('/');
  const rawDir = lastSlash > 0 ? normalized.slice(0, lastSlash) : lastSlash === 0 ? '/' : '';
  const baseName = lastSlash >= 0 ? normalized.slice(lastSlash + 1) : normalized;
  const dotIdx = baseName.lastIndexOf('.');
  const fileStem = dotIdx > 0 ? baseName.slice(0, dotIdx) : baseName;
  const dirParts = rawDir.split('/').filter(Boolean);
  const dirName = dirParts.length > 0 ? dirParts[dirParts.length - 1] : '';
  const dir =
    sep === '\\'
      ? /^[a-zA-Z]:$/.test(rawDir)
        ? `${rawDir}\\`
        : rawDir.replace(/\//g, '\\')
      : rawDir;
  return { dir, dirName, fileStem, sep };
}

function resolveLexicalDiskPath(baseDir: string, relPath: string): string {
  const sep: '\\' | '/' =
    baseDir.includes('\\') || /^[a-zA-Z]:/.test(baseDir) ? '\\' : '/';
  const normBase = baseDir.trim().replace(/[\\/]+/g, '/');
  const driveMatch = normBase.match(/^([a-zA-Z]:)(?:\/(.*))?$/);
  const uncMatch = normBase.match(/^\/\/([^/]+)\/([^/]+)(?:\/(.*))?$/);

  let rootPrefix = '';
  let stack: string[] = [];

  if (driveMatch) {
    rootPrefix = `${driveMatch[1]}/`;
    stack = (driveMatch[2] || '').split('/').filter(Boolean);
  } else if (uncMatch) {
    rootPrefix = `//${uncMatch[1]}/${uncMatch[2]}/`;
    stack = (uncMatch[3] || '').split('/').filter(Boolean);
  } else if (normBase.startsWith('/')) {
    rootPrefix = '/';
    stack = normBase.slice(1).split('/').filter(Boolean);
  } else {
    stack = normBase.split('/').filter(Boolean);
  }

  for (const part of relPath.replace(/[\\/]+/g, '/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (stack.length > 0) stack.pop();
    } else {
      stack.push(part);
    }
  }

  const joined = `${rootPrefix}${stack.join('/')}`.replace(/\/+$/, '') || rootPrefix;
  return sep === '\\' ? joined.replace(/\//g, '\\') : joined;
}

export function resolveImageDirTemplatePath(
  template: string,
  baseDir: string,
  docFileStem: string,
  docDirName?: string
): string {
  const safeStem = sanitizeImageDirSegment(docFileStem, 'images');
  const safeDirName = sanitizeImageDirSegment(docDirName || '', 'notes');
  const expanded = template
    .trim()
    .replace(IMAGE_DIR_FILENAME_VAR_RE, safeStem)
    .replace(IMAGE_DIR_DIRNAME_VAR_RE, safeDirName);

  if (isAbsoluteDiskPath(expanded)) {
    const sep: '\\' | '/' =
      expanded.includes('\\') || /^[a-zA-Z]:/.test(expanded) ? '\\' : '/';
    const cleaned = expanded.replace(/[\\/]+/g, sep).replace(/[\\/]+$/, '');
    return /^[a-zA-Z]:$/.test(cleaned) ? `${cleaned}\\` : cleaned || expanded;
  }

  return resolveLexicalDiskPath(baseDir, expanded);
}

export function previewImageDirExample(
  customImageDir: string,
  sampleFileName = 'aaa.md'
): string {
  const stem = sampleFileName.replace(/\.[^.]+$/, '') || 'aaa';
  const trimmed = (customImageDir || '').trim();
  if (!trimmed) {
    return `${sampleFileName} → ./images/image.png`;
  }
  const expanded = trimmed
    .replace(IMAGE_DIR_FILENAME_VAR_RE, stem)
    .replace(IMAGE_DIR_DIRNAME_VAR_RE, 'notes')
    .replace(/\\/g, '/')
    .replace(/\/+$/, '');
  if (isAbsoluteDiskPath(trimmed)) {
    return `${sampleFileName} → ${expanded}/image.png`;
  }
  const rel = expanded.startsWith('./') || expanded.startsWith('../')
    ? expanded
    : `./${expanded}`;
  return `${sampleFileName} → ${rel}/image.png`;
}

export function computeRelativeImagePathFromDoc(
  docFilePath: string,
  savedImagePath: string
): string | null {
  const normDoc = docFilePath.trim().replace(/[\\/]+/g, '/');
  const normImg = savedImagePath.trim().replace(/[\\/]+/g, '/');
  const lastSlash = normDoc.lastIndexOf('/');
  if (lastSlash < 0) return null;
  const docDir = normDoc.slice(0, lastSlash);

  const docDrive = docDir.match(/^([a-zA-Z]:)/)?.[1]?.toLowerCase() || '';
  const imgDrive = normImg.match(/^([a-zA-Z]:)/)?.[1]?.toLowerCase() || '';
  if (docDrive !== imgDrive) return null;

  const docIsRooted = docDir.startsWith('/') || Boolean(docDrive);
  const imgIsRooted = normImg.startsWith('/') || Boolean(imgDrive);
  if (docIsRooted !== imgIsRooted) return null;

  const docParts = docDir.slice(docDrive.length).split('/').filter(Boolean);
  const imgParts = normImg.slice(imgDrive.length).split('/').filter(Boolean);
  if (imgParts.length === 0) return null;

  const isWin = Boolean(docDrive);
  let common = 0;
  while (
    common < docParts.length &&
    common < imgParts.length - 1 &&
    (isWin
      ? docParts[common].toLowerCase() === imgParts[common].toLowerCase()
      : docParts[common] === imgParts[common])
  ) {
    common++;
  }

  const upCount = docParts.length - common;
  const rest = imgParts.slice(common);
  if (upCount === 0) {
    return `./${rest.join('/')}`;
  }
  return `${'../'.repeat(upCount)}${rest.join('/')}`;
}

export function resolveDesktopImageSaveTarget(params: {
  docFilePath?: string;
  docTitle?: string;
  customImageDir?: string;
  defaultDocDir?: string;
  imagePathStyle?: 'absolute' | 'relative';
}): DesktopImageSaveTarget {
  const custom = (params.customImageDir || '').trim();
  const docPath = (params.docFilePath || '').trim();
  const defaultDir = (params.defaultDocDir || '').trim();
  const preferRelativePath = Boolean(docPath) && params.imagePathStyle === 'relative';

  if (custom) {
    if (isRelativeOrTemplateImageDir(custom)) {
      if (docPath) {
        const info = splitDiskPathInfo(docPath);
        const resolved = resolveImageDirTemplatePath(
          custom,
          info.dir,
          info.fileStem,
          info.dirName
        );
        return {
          docFilePath: docPath,
          customImageDir: resolved,
          storageKind: 'doc-template',
          preferRelativePath,
        };
      }

      const rawTitle = (params.docTitle || '').trim();
      const isGenericDraft =
        !rawTitle || /^(?:未命名文稿|新建文稿|untitled(?:\s+\d+)?)$/i.test(rawTitle);
      const fallbackStem = isGenericDraft ? 'images' : rawTitle;

      if (defaultDir) {
        const defaultInfo = splitDiskPathInfo(joinDirPath(defaultDir, '_draft.md'));
        const resolved = resolveImageDirTemplatePath(
          custom,
          defaultDir,
          fallbackStem,
          defaultInfo.dirName
        );
        return {
          docFilePath: joinDirPath(defaultDir, '_draft.md'),
          customImageDir: resolved,
          storageKind: 'default-doc-sibling',
          preferRelativePath: false,
        };
      }

      if (isAbsoluteDiskPath(custom)) {
        const resolved = resolveImageDirTemplatePath(custom, '', fallbackStem, '');
        return {
          docFilePath: null,
          customImageDir: resolved,
          storageKind: 'custom',
          preferRelativePath: false,
        };
      }

      return {
        docFilePath: null,
        customImageDir: null,
        storageKind: 'app-default',
        preferRelativePath: false,
      };
    }

    return {
      docFilePath: docPath || null,
      customImageDir: custom,
      storageKind: 'custom',
      preferRelativePath,
    };
  }
  if (docPath) {
    return {
      docFilePath: docPath,
      customImageDir: null,
      storageKind: 'doc-sibling',
      preferRelativePath,
    };
  }
  if (defaultDir) {
    return {
      docFilePath: joinDirPath(defaultDir, '_draft.md'),
      customImageDir: null,
      storageKind: 'default-doc-sibling',
      preferRelativePath: false,
    };
  }
  return {
    docFilePath: null,
    customImageDir: null,
    storageKind: 'app-default',
    preferRelativePath: false,
  };
}

export function resolveDesktopMarkdownImageSrc(
  saved: { filePath?: string; markdownSrc?: string },
  preferRelativePath: boolean,
  docFilePath?: string
): string {
  const normalizedDiskPath = (saved.filePath || '').trim().replace(/\\/g, '/');
  const rawMarkdownSrc = (saved.markdownSrc || '').trim().replace(/\\/g, '/');
  if (!preferRelativePath) {
    return normalizedDiskPath || rawMarkdownSrc;
  }
  if (rawMarkdownSrc && !isAbsoluteDiskPath(rawMarkdownSrc)) {
    return rawMarkdownSrc;
  }
  if (docFilePath && normalizedDiskPath) {
    const computed = computeRelativeImagePathFromDoc(docFilePath, normalizedDiskPath);
    if (computed) return computed;
  }
  return rawMarkdownSrc || normalizedDiskPath;
}

export async function persistImageForDocument(params: {
  doc: MarkdownDocument;
  customImageDir: string;
  defaultDocDir?: string;
  imagePathStyle?: 'absolute' | 'relative';
  compressed: CompressedImageResult;
}): Promise<PersistedImageOutcome & { storageKind?: DesktopImageStorageKind }> {
  const { doc, customImageDir, defaultDocDir, imagePathStyle, compressed } = params;
  const invoke = getTauriInvoke();
  const fileName = `${compressed.assetId}.${compressed.extension}`;

  if (invoke) {
    const target = resolveDesktopImageSaveTarget({
      docFilePath: doc.filePath,
      docTitle: doc.title,
      customImageDir,
      defaultDocDir,
      imagePathStyle,
    });
    const saved = await invoke<TauriSavedImageResult>('save_local_image', {
      docFilePath: target.docFilePath,
      customImageDir: target.customImageDir,
      fileName,
      base64Data: compressed.dataUrl,
      preferRelativePath: target.preferRelativePath,
    });
    const finalMarkdownSrc = resolveDesktopMarkdownImageSrc(
      saved,
      target.preferRelativePath,
      doc.filePath
    );

    return {
      markdownSrc: finalMarkdownSrc,
      cacheKey: doc.filePath
        ? `${doc.filePath}::${finalMarkdownSrc}`
        : finalMarkdownSrc,
      previewDataUrl: compressed.dataUrl,
      savedToDisk: true,
      storageKind: target.storageKind,
    };
  }

  // Browser mode: write into user-selected directory handle if available, and also cache in IndexedDB
  await saveImageAssetToDb(compressed.assetId, compressed.dataUrl);
  if (cachedBrowserImageDirHandle && customImageDir.trim()) {
    try {
      const granted = await ensureDirectoryWritePermission(cachedBrowserImageDirHandle);
      if (granted) {
        const fileHandle = await cachedBrowserImageDirHandle.getFileHandle(fileName, {
          create: true,
        });
        const writable = await fileHandle.createWritable();
        await writable.write(dataUrlToBlob(compressed.dataUrl));
        await writable.close();
      }
    } catch {
      // Keep IndexedDB preview functional even if folder permission was revoked
    }
  }

  return {
    markdownSrc: compressed.assetUri,
    cacheKey: compressed.assetId,
    previewDataUrl: compressed.dataUrl,
    savedToDisk: false,
  };
}

export async function readLocalImageForDocument(
  docFilePath: string | undefined,
  imageSrc: string
): Promise<string | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  try {
    const raw = await invoke<string | null>('read_local_image', {
      docFilePath: docFilePath || null,
      imageSrc,
    });
    return raw ? normalizeImageDataUrlForDisplay(raw, imageSrc) : null;
  } catch {
    return null;
  }
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve(normalizeImageDataUrlForDisplay(String(reader.result || ''), file.name));
    reader.onerror = () => reject(reader.error || new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
}

export async function readBrowserWorkspaceRelativeImage(
  docId: string,
  imageSrc: string
): Promise<string | null> {
  const trimmed = imageSrc.trim();
  if (
    !trimmed ||
    trimmed.startsWith('asset://') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    /^[a-zA-Z][a-zA-Z\d+.-]*:/.test(trimmed)
  ) {
    return null;
  }
  const cleanRel = decodeURIComponent(trimmed.split(/[?#]/)[0]).replace(/\\/g, '/');

  const virtualBinding = browserDocVirtualRoots.get(docId);
  if (virtualBinding) {
    const combined = cleanRel.startsWith('/')
      ? cleanRel.slice(1)
      : virtualBinding.docRelDir
        ? `${virtualBinding.docRelDir}/${cleanRel}`
        : cleanRel;
    const segments: string[] = [];
    for (const part of combined.split('/')) {
      if (!part || part === '.') continue;
      if (part === '..') {
        if (segments.length > 0) segments.pop();
        continue;
      }
      segments.push(part);
    }
    const targetRel = segments.join('/');
    if (!targetRel) return null;
    const direct = virtualBinding.root.filesMap.get(targetRel);
    if (direct) {
      return await fileToDataUrl(direct);
    }
    const targetLower = targetRel.toLowerCase();
    for (const [k, f] of virtualBinding.root.filesMap.entries()) {
      if (k.toLowerCase() === targetLower) {
        return await fileToDataUrl(f);
      }
    }
    return null;
  }

  const binding = browserDocWorkspaceRoots.get(docId);
  if (!binding) return null;
  const combined = cleanRel.startsWith('/')
    ? cleanRel.slice(1)
    : binding.docRelDir
      ? `${binding.docRelDir}/${cleanRel}`
      : cleanRel;
  const segments: string[] = [];
  for (const part of combined.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (segments.length > 0) segments.pop();
      continue;
    }
    segments.push(part);
  }
  if (segments.length === 0) return null;

  try {
    let curDir = binding.rootHandle;
    for (let i = 0; i < segments.length - 1; i++) {
      if (!curDir.getDirectoryHandle) return null;
      curDir = await curDir.getDirectoryHandle(segments[i], { create: false });
    }
    const fileHandle = await curDir.getFileHandle(segments[segments.length - 1], {
      create: false,
    });
    const file = await fileHandle.getFile();
    return await fileToDataUrl(file);
  } catch {
    return null;
  }
}

export async function getNativeUpdateState<T>(): Promise<T | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  try {
    return await invoke<T>('get_desktop_update_state');
  } catch {
    return null;
  }
}

export async function getNativeSkippedUpdateVersions(): Promise<string[] | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  try {
    return await invoke<string[]>('get_skipped_update_versions');
  } catch {
    return null;
  }
}

export async function skipNativeUpdateVersion(version: string): Promise<boolean> {
  const invoke = getTauriInvoke();
  if (!invoke) return false;
  await invoke('skip_update_version', { version });
  return true;
}

export async function startNativeUpdateDownload(params: {
  version: string;
  downloadUrl: string;
  fileName: string;
  expectedSha256?: string;
  expectedSize?: number;
}): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) throw new Error('仅原生桌面端支持应用内自动更新');
  await invoke('start_update_download', {
    version: params.version,
    downloadUrl: params.downloadUrl,
    fileName: params.fileName,
    expectedSha256: params.expectedSha256 || null,
    expectedSize: params.expectedSize ?? null,
  });
}

export async function cancelNativeUpdateDownload(): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  await invoke('cancel_update_download');
}

export async function installNativeDownloadedUpdate(version: string): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) throw new Error('仅原生桌面端支持应用内安装更新');
  await invoke('install_downloaded_update', { version });
}

export function subscribeNativeUpdateState<T>(
  onState: (payload: T) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const win = window as unknown as { __TAURI__?: TauriInvokeGlobal };
  const listen = win.__TAURI__?.event?.listen;
  if (!listen) return () => {};

  let disposed = false;
  let unlistenFn: (() => void) | null = null;

  listen<T>('marklite-update:state', (event) => {
    if (!disposed) {
      onState(event.payload);
    }
  })
    .then((unlisten) => {
      if (disposed) {
        unlisten();
      } else {
        unlistenFn = unlisten;
      }
    })
    .catch(() => {});

  return () => {
    disposed = true;
    if (unlistenFn) {
      unlistenFn();
    }
  };
}

export async function minimizeNativeWindow(): Promise<void> {
  const win = (window as unknown as { __TAURI__?: TauriInvokeGlobal })?.__TAURI__?.window?.getCurrentWindow?.();
  await win?.minimize?.();
}

export async function toggleMaximizeNativeWindow(): Promise<boolean> {
  const win = (window as unknown as { __TAURI__?: TauriInvokeGlobal })?.__TAURI__?.window?.getCurrentWindow?.();
  if (!win) return false;
  await win.toggleMaximize?.();
  if (typeof win.isMaximized === 'function') {
    try {
      return await win.isMaximized();
    } catch {
      return false;
    }
  }
  return false;
}

export async function closeNativeWindow(): Promise<void> {
  const win = (window as unknown as { __TAURI__?: TauriInvokeGlobal })?.__TAURI__?.window?.getCurrentWindow?.();
  await win?.close?.();
}

export function subscribeNativeWindowMaximized(
  onChanged: (maximized: boolean) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const win = (window as unknown as { __TAURI__?: TauriInvokeGlobal })?.__TAURI__?.window?.getCurrentWindow?.();
  if (!win) return () => {};

  let disposed = false;
  let unlisten: (() => void) | null = null;

  const sync = () => {
    if (typeof win.isMaximized !== 'function') return;
    win.isMaximized()
      .then((val) => {
        if (!disposed) onChanged(Boolean(val));
      })
      .catch(() => {});
  };

  sync();
  if (typeof win.onResized === 'function') {
    win.onResized(sync)
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => {});
  }

  return () => {
    disposed = true;
    if (unlisten) unlisten();
  };
}

export async function takePendingOpenFiles(): Promise<OpenedLocalFile[]> {
  const invoke = getTauriInvoke();
  if (!invoke) return [];
  try {
    const items = await invoke<TauriLocalFilePayload[]>('take_pending_open_files');
    return Array.isArray(items) ? items.map(normalizeTauriOpenedPayload) : [];
  } catch {
    return [];
  }
}

export async function takePendingOpenFolders(): Promise<string[]> {
  const invoke = getTauriInvoke();
  if (!invoke) return [];
  try {
    const items = await invoke<string[]>('take_pending_open_folders');
    return Array.isArray(items)
      ? items.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
      : [];
  } catch {
    return [];
  }
}

export function subscribeOpenFilesEvent(
  onFiles: (files: OpenedLocalFile[]) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const win = window as unknown as { __TAURI__?: TauriInvokeGlobal };
  const listen = win.__TAURI__?.event?.listen;
  if (!listen) return () => {};

  let disposed = false;
  let unlistenFn: (() => void) | null = null;

  listen<TauriLocalFilePayload[]>('marklite-open-files', (event) => {
    if (!disposed && Array.isArray(event.payload) && event.payload.length > 0) {
      onFiles(event.payload.map(normalizeTauriOpenedPayload));
    }
  })
    .then((fn) => {
      if (disposed) fn();
      else unlistenFn = fn;
    })
    .catch(() => {});

  return () => {
    disposed = true;
    if (unlistenFn) unlistenFn();
  };
}

export function subscribeOpenFoldersEvent(
  onFolders: (folders: string[]) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const win = window as unknown as { __TAURI__?: TauriInvokeGlobal };
  const listen = win.__TAURI__?.event?.listen;
  if (!listen) return () => {};

  let disposed = false;
  let unlistenFn: (() => void) | null = null;

  listen<string[]>('marklite-open-folders', (event) => {
    if (!disposed && Array.isArray(event.payload) && event.payload.length > 0) {
      const valid = event.payload.filter(
        (p): p is string => typeof p === 'string' && p.trim().length > 0
      );
      if (valid.length > 0) onFolders(valid);
    }
  })
    .then((fn) => {
      if (disposed) fn();
      else unlistenFn = fn;
    })
    .catch(() => {});

  return () => {
    disposed = true;
    if (unlistenFn) unlistenFn();
  };
}

export async function renameLocalMarkdownFile(
  oldPath: string,
  newName: string
): Promise<{ path: string; name: string }> {
  const invoke = getTauriInvoke();
  if (!invoke) throw new Error('仅客户端支持重命名本地磁盘文件');
  const res = await invoke<TauriLocalFilePayload>('rename_local_file', {
    oldPath,
    newName,
  });
  return { path: res.path, name: res.name };
}

export async function revealLocalFileInFolder(path: string): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    try {
      await navigator.clipboard.writeText(path);
      throw new Error(`浏览器模式无法直接唤起系统文件管理器，已复制路径：${path}`);
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('浏览器模式')) {
        throw err;
      }
      throw new Error(`仅桌面客户端支持打开系统文件位置（${path}）`);
    }
  }
  await invoke('reveal_in_explorer', { path });
}

export async function getAutoLaunchEnabledNative(): Promise<boolean> {
  const invoke = getTauriInvoke();
  if (!invoke) return false;
  try {
    return await invoke<boolean>('get_auto_launch_enabled');
  } catch {
    return false;
  }
}

export async function setAutoLaunchEnabledNative(
  enabled: boolean
): Promise<{ ok: boolean; enabled: boolean; error?: string }> {
  const invoke = getTauriInvoke();
  if (!invoke) return { ok: false, enabled: false, error: '仅桌面客户端支持开机启动' };
  try {
    const actual = await invoke<boolean>('set_auto_launch_enabled', { enabled });
    return { ok: true, enabled: Boolean(actual) };
  } catch (err) {
    return {
      ok: false,
      enabled: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function isMarkdownContextMenuRegistered(): Promise<boolean> {
  const invoke = getTauriInvoke();
  if (!invoke) return false;
  try {
    return await invoke<boolean>('is_markdown_context_menu_registered');
  } catch {
    return false;
  }
}

export async function setMarkdownContextMenu(enabled: boolean): Promise<boolean> {
  const invoke = getTauriInvoke();
  if (!invoke) return false;
  return await invoke<boolean>('set_markdown_context_menu', { enabled });
}

export async function openWindowsDefaultApps(): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  await invoke('open_windows_default_apps');
}

export async function refreshWindowsFileTypeIconsNative(): Promise<number> {
  const invoke = getTauriInvoke();
  if (!invoke) return 0;
  return await invoke<number>('refresh_windows_file_type_icons');
}

export interface WorkspaceTreeEntry {
  name: string;
  relativePath: string;
  isDir: boolean;
  fullPath?: string;
  children?: WorkspaceTreeEntry[];
  handle?: unknown;
  rootDirHandle?: unknown;
  relativeDir?: string;
}

const IGNORED_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'target']);

interface DirEntryHandleLike {
  kind: 'file' | 'directory';
  name: string;
  getFile?: () => Promise<File>;
  values?: () => AsyncIterable<DirEntryHandleLike>;
}

async function scanBrowserDir(
  dirHandle: DirEntryHandleLike,
  rootHandle: DirEntryHandleLike,
  prefix: string,
  depth: number
): Promise<WorkspaceTreeEntry[]> {
  if (depth > 4 || typeof dirHandle.values !== 'function') return [];
  const dirs: WorkspaceTreeEntry[] = [];
  const files: WorkspaceTreeEntry[] = [];

  for await (const entry of dirHandle.values()) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.kind === 'directory') {
      if (IGNORED_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;
      const children = await scanBrowserDir(entry, rootHandle, rel, depth + 1);
      if (children.length > 0) {
        dirs.push({ name: entry.name, relativePath: rel, isDir: true, children });
      }
    } else if (isSupportedDocFileName(entry.name)) {
      files.push({
        name: entry.name,
        relativePath: rel,
        isDir: false,
        handle: entry,
        rootDirHandle: rootHandle,
        relativeDir: prefix,
      });
    }
  }

  dirs.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  files.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  return [...dirs, ...files];
}

export function buildVirtualWorkspaceTree(root: VirtualWorkspaceRoot): WorkspaceTreeEntry[] {
  interface DirBucket {
    name: string;
    relativePath: string;
    dirs: Map<string, DirBucket>;
    files: WorkspaceTreeEntry[];
  }

  const rootBucket: DirBucket = {
    name: root.folderName,
    relativePath: '',
    dirs: new Map(),
    files: [],
  };

  const ensureDirBucket = (segments: string[]): DirBucket | null => {
    if (segments.length > 5) return null;
    let cur = rootBucket;
    let prefix = '';
    for (const seg of segments) {
      if (!seg || IGNORED_DIRS.has(seg) || seg.startsWith('.')) {
        return null;
      }
      prefix = prefix ? `${prefix}/${seg}` : seg;
      let child = cur.dirs.get(seg);
      if (!child) {
        child = {
          name: seg,
          relativePath: prefix,
          dirs: new Map(),
          files: [],
        };
        cur.dirs.set(seg, child);
      }
      cur = child;
    }
    return cur;
  };

  for (const dirRel of root.virtualDirs) {
    const parts = dirRel.split('/').filter(Boolean);
    if (parts.length > 0) {
      ensureDirBucket(parts);
    }
  }

  for (const [relPath, file] of root.filesMap.entries()) {
    const parts = relPath.split('/').filter(Boolean);
    if (parts.length === 0) continue;
    const fileName = parts[parts.length - 1];
    if (!isSupportedDocFileName(fileName)) continue;
    const dirSegments = parts.slice(0, -1);
    const parentBucket = ensureDirBucket(dirSegments);
    if (!parentBucket) continue;
    const relativeDir = dirSegments.join('/');
    parentBucket.files.push({
      name: fileName,
      relativePath: relPath,
      isDir: false,
      handle: {
        kind: 'file',
        name: fileName,
        getFile: async () => root.filesMap.get(relPath) || file,
      },
      rootDirHandle: root,
      relativeDir,
    });
  }

  const finalizeBucket = (bucket: DirBucket, keepEmptyDirs: boolean): WorkspaceTreeEntry[] => {
    const dirEntries: WorkspaceTreeEntry[] = [];
    for (const sub of bucket.dirs.values()) {
      const children = finalizeBucket(sub, keepEmptyDirs);
      if (children.length > 0 || (keepEmptyDirs && root.virtualDirs.has(sub.relativePath))) {
        dirEntries.push({
          name: sub.name,
          relativePath: sub.relativePath,
          isDir: true,
          children,
        });
      }
    }
    dirEntries.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
    const sortedFiles = [...bucket.files].sort((a, b) =>
      a.name.localeCompare(b.name, 'zh-CN')
    );
    return [...dirEntries, ...sortedFiles];
  };

  return finalizeBucket(rootBucket, true);
}

export function buildVirtualWorkspaceFromFileList(
  rawFiles: Iterable<File>,
  fallbackFolderName: string = '导入文件夹'
): {
  folderName: string;
  rootDirHandle: VirtualWorkspaceRoot;
  entries: WorkspaceTreeEntry[];
} | null {
  const fileArray = Array.from(rawFiles);
  if (fileArray.length === 0) return null;

  let detectedFolderName = '';
  const filesMap = new Map<string, File>();

  for (const file of fileArray) {
    const webkitRel = (
      (file as File & { webkitRelativePath?: string }).webkitRelativePath || ''
    )
      .replace(/\\/g, '/')
      .replace(/^\/+/, '');

    if (webkitRel && webkitRel.includes('/')) {
      const firstSlash = webkitRel.indexOf('/');
      const topName = webkitRel.slice(0, firstSlash).trim();
      const innerRel = webkitRel.slice(firstSlash + 1).trim();
      if (!detectedFolderName && topName) {
        detectedFolderName = topName;
      }
      if (innerRel) {
        filesMap.set(innerRel, file);
      }
    } else if (file.name) {
      filesMap.set(file.name, file);
    }
  }

  const root: VirtualWorkspaceRoot = {
    kind: 'virtual-files',
    folderName: detectedFolderName || fallbackFolderName,
    filesMap,
    virtualDirs: new Set<string>(),
  };

  return {
    folderName: root.folderName,
    rootDirHandle: root,
    entries: buildVirtualWorkspaceTree(root),
  };
}

function pickWorkspaceFolderViaDirectoryInput(): Promise<{
  folderName: string;
  rootDirHandle: VirtualWorkspaceRoot;
  entries: WorkspaceTreeEntry[];
} | null> {
  if (typeof document === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.setAttribute('webkitdirectory', '');
    input.setAttribute('directory', '');
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    input.style.opacity = '0';
    document.body.appendChild(input);

    let settled = false;
    const finish = (
      val: {
        folderName: string;
        rootDirHandle: VirtualWorkspaceRoot;
        entries: WorkspaceTreeEntry[];
      } | null
    ) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(val);
    };

    input.addEventListener('change', () => {
      const files = input.files ? Array.from(input.files) : [];
      finish(files.length > 0 ? buildVirtualWorkspaceFromFileList(files) : null);
    });
    input.addEventListener('cancel', () => finish(null));
    input.click();
  });
}

export async function pickWorkspaceMarkdownFolder(): Promise<{
  folderName: string;
  rootPath?: string;
  rootDirHandle?: unknown;
  entries: WorkspaceTreeEntry[];
} | null> {
  const invoke = getTauriInvoke();
  if (invoke) {
    const res = await invoke<{
      folderName: string;
      rootPath?: string;
      entries: WorkspaceTreeEntry[];
    } | null>('pick_workspace_markdown_dir');
    return res || null;
  }

  if (typeof window === 'undefined') return null;
  const win = window as BrowserPickerWindow;
  if (!isWebCompatibilityMode() && typeof win.showDirectoryPicker === 'function') {
    try {
      const dirHandle = (await win.showDirectoryPicker({
        mode: 'readwrite',
      })) as unknown as DirEntryHandleLike;
      const entries = await scanBrowserDir(dirHandle, dirHandle, '', 0);
      return {
        folderName: dirHandle.name || '工作区',
        rootDirHandle: dirHandle,
        entries,
      };
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        return null;
      }
      if (!shouldFallbackFromBrowserPickerError(err)) {
        throw err;
      }
      // Fall back to `<input webkitdirectory>` when cross-origin iframe blocks showDirectoryPicker
    }
  }

  return await pickWorkspaceFolderViaDirectoryInput();
}

export async function refreshWorkspaceFolder(params: {
  rootPath?: string;
  rootDirHandle?: unknown;
}): Promise<{ folderName: string; entries: WorkspaceTreeEntry[] } | null> {
  const invoke = getTauriInvoke();
  if (invoke && params.rootPath) {
    try {
      const res = await invoke<{
        folderName: string;
        rootPath: string;
        entries: WorkspaceTreeEntry[];
      }>('refresh_workspace_markdown_dir', { dirPath: params.rootPath });
      return { folderName: res.folderName, entries: res.entries };
    } catch {
      return null;
    }
  }

  if (isVirtualWorkspaceRoot(params.rootDirHandle)) {
    return {
      folderName: params.rootDirHandle.folderName,
      entries: buildVirtualWorkspaceTree(params.rootDirHandle),
    };
  }

  const dirHandle = params.rootDirHandle as
    | (BrowserDirectoryHandleLike & DirEntryHandleLike)
    | undefined;
  if (dirHandle && typeof dirHandle.values === 'function') {
    try {
      if (dirHandle.queryPermission) {
        const perm = await dirHandle.queryPermission({ mode: 'readwrite' });
        if (perm !== 'granted') return null;
      }
      const entries = await scanBrowserDir(dirHandle, dirHandle, '', 0);
      return { folderName: dirHandle.name || '工作区', entries };
    } catch {
      return null;
    }
  }

  return null;
}

async function resolveBrowserSubDirHandle(
  rootDir: BrowserDirectoryHandleLike & DirEntryHandleLike,
  relDir: string,
  createIfMissing: boolean
): Promise<BrowserDirectoryHandleLike & DirEntryHandleLike> {
  const segments = relDir
    .replace(/\\/g, '/')
    .split('/')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== '.' && s !== '..');
  let cur = rootDir;
  for (const seg of segments) {
    if (typeof cur.getDirectoryHandle !== 'function') {
      throw new Error('当前浏览器目录句柄不支持访问子目录');
    }
    cur = (await cur.getDirectoryHandle(seg, {
      create: createIfMissing,
    })) as BrowserDirectoryHandleLike & DirEntryHandleLike;
  }
  return cur;
}

export async function createWorkspaceMarkdownFile(params: {
  rootPath?: string;
  targetDir?: string;
  rootDirHandle?: unknown;
  fileName: string;
  fileType?: CreatableFileTypeId;
  existingSiblingNames?: Iterable<string>;
}): Promise<{ opened: OpenedLocalFile; entries: WorkspaceTreeEntry[] }> {
  const resolved = resolveNewWorkspaceFileTarget(
    params.fileName,
    params.fileType || 'md',
    params.existingSiblingNames
  );
  const option = getCreatableFileTypeOption(resolved.typeId);
  const finalFile = resolved.fileName;
  const stem = resolved.stem;
  const initialContent = buildInitialContentForFileType(resolved.typeId, stem);

  let binaryBytes: Uint8Array | undefined;
  if (resolved.ext === '.docx') {
    binaryBytes = buildDocxBytes(initialContent, stem);
  } else if (resolved.ext === '.xlsx') {
    binaryBytes = buildXlsxBytes(createBlankWorkbook('Sheet1'));
  }

  const invoke = getTauriInvoke();
  if (invoke && (params.targetDir || params.rootPath)) {
    let targetNativeDir = (params.targetDir || params.rootPath || '').trim();
    if (resolved.subDir) {
      const subSegs = resolved.subDir.split('/').filter(Boolean);
      const sep = targetNativeDir.includes('\\') ? '\\' : '/';
      for (const seg of subSegs) {
        try {
          targetNativeDir = await invoke<string>('create_local_directory', {
            dirPath: targetNativeDir,
            folderName: seg,
          });
        } catch {
          targetNativeDir = `${targetNativeDir.replace(/[\\/]+$/, '')}${sep}${seg}`;
        }
      }
    }
    const created = await invoke<TauriLocalFilePayload>('create_local_markdown_file', {
      dirPath: targetNativeDir,
      fileName: finalFile,
      content: binaryBytes ? '' : initialContent,
      base64Data: binaryBytes ? uint8ArrayToBase64(binaryBytes) : null,
    });
    const refreshed = params.rootPath
      ? await invoke<{ entries: WorkspaceTreeEntry[] }>(
          'refresh_workspace_markdown_dir',
          { dirPath: params.rootPath }
        )
      : { entries: [] };
    return {
      opened: binaryBytes
        ? {
            path: created.path,
            name: created.name,
            content: initialContent,
            docKind: resolved.docKind,
            binaryBytes,
          }
        : {
            path: created.path,
            name: created.name,
            content: created.content,
            docKind: resolved.docKind,
            encoding: 'UTF-8',
          },
      entries: refreshed.entries,
    };
  }

  if (isVirtualWorkspaceRoot(params.rootDirHandle)) {
    const baseSubDir = (params.targetDir || '')
      .replace(/\\/g, '/')
      .replace(/^\/+|\/+$/g, '');
    const combinedDir = [baseSubDir, resolved.subDir].filter(Boolean).join('/');
    if (combinedDir) {
      const parts = combinedDir.split('/');
      let acc = '';
      for (const p of parts) {
        acc = acc ? `${acc}/${p}` : p;
        params.rootDirHandle.virtualDirs.add(acc);
      }
    }
    const relPath = combinedDir ? `${combinedDir}/${finalFile}` : finalFile;
    if (params.rootDirHandle.filesMap.has(relPath)) {
      throw new Error(`文件「${finalFile}」已存在`);
    }
    const virtualPayload: BlobPart = binaryBytes
      ? binaryBytes.slice().buffer
      : initialContent;
    const virtualFile = new File([virtualPayload], finalFile, {
      type: option.mimeType,
    });
    params.rootDirHandle.filesMap.set(relPath, virtualFile);
    const entries = buildVirtualWorkspaceTree(params.rootDirHandle);
    return {
      opened: {
        path: relPath,
        name: stem,
        content: initialContent,
        docKind: resolved.docKind,
        binaryBytes,
        browserRootHandle: params.rootDirHandle,
        docRelDir: combinedDir,
      },
      entries,
    };
  }

  const rootDir = params.rootDirHandle as
    | (BrowserDirectoryHandleLike & DirEntryHandleLike)
    | undefined;
  if (rootDir && typeof rootDir.getFileHandle === 'function') {
    const granted = await ensureDirectoryWritePermission(rootDir);
    if (!granted) {
      throw new Error('未获得文件夹写入权限');
    }
    const baseSubDir = (params.targetDir || '')
      .replace(/\\/g, '/')
      .replace(/^\/+|\/+$/g, '');
    const combinedDir = [baseSubDir, resolved.subDir].filter(Boolean).join('/');
    const targetDirHandle = combinedDir
      ? await resolveBrowserSubDirHandle(rootDir, combinedDir, true)
      : rootDir;

    let alreadyExists = false;
    try {
      await targetDirHandle.getFileHandle(finalFile, { create: false });
      alreadyExists = true;
    } catch {
      alreadyExists = false;
    }
    if (alreadyExists) {
      throw new Error(`文件「${finalFile}」已存在`);
    }
    const handle = await targetDirHandle.getFileHandle(finalFile, { create: true });
    const writable = await handle.createWritable();
    if (binaryBytes) {
      await writable.write(
        new Blob([binaryBytes.slice().buffer], { type: option.mimeType })
      );
    } else {
      await writable.write(initialContent);
    }
    await writable.close();
    const entries = await scanBrowserDir(rootDir, rootDir, '', 0);
    const relPath = combinedDir ? `${combinedDir}/${finalFile}` : finalFile;
    return {
      opened: {
        path: relPath,
        name: stem,
        content: initialContent,
        docKind: resolved.docKind,
        binaryBytes,
        browserHandle: handle as unknown as FileSystemFileHandle,
        browserRootHandle: rootDir,
        docRelDir: combinedDir,
      },
      entries,
    };
  }

  throw new Error('当前工作区暂不支持直接在磁盘新建文件');
}

export async function openWorkspaceFileHandle(
  handleOrEntry: unknown
): Promise<OpenedLocalFile | null> {
  const maybeEntry = handleOrEntry as WorkspaceTreeEntry | undefined;
  if (maybeEntry && typeof maybeEntry === 'object' && 'relativePath' in maybeEntry) {
    const stemName = stripDocExtension(maybeEntry.name);

    if (maybeEntry.fullPath) {
      const detectedKind = detectDocKindFromName(maybeEntry.fullPath);
      if (detectedKind === 'app') {
        const size = await getLocalFileSizeNative(maybeEntry.fullPath);
        if (size === null) return null;
        return {
          path: maybeEntry.fullPath,
          name: stemName,
          content: '',
          docKind: 'app',
        };
      }
      if (detectedKind === 'image') {
        const size = await getLocalFileSizeNative(maybeEntry.fullPath);
        if (size === null) return null;
        if (isSvgzFileName(maybeEntry.fullPath) || size > 4 * 1024 * 1024) {
          return {
            path: maybeEntry.fullPath,
            name: stemName,
            content: '',
            docKind: 'image',
          };
        }
      }
      const rawBytes = await readLocalBinaryFile(maybeEntry.fullPath);
      if (!rawBytes) return null;
      return decodeOpenedFileFromBytes(maybeEntry.fullPath, rawBytes, stemName);
    }

    const fileHandle = maybeEntry.handle as FileSystemFileHandle | undefined;
    if (!fileHandle || typeof fileHandle.getFile !== 'function') return null;
    const file = await fileHandle.getFile();
    if (detectDocKindFromName(file.name) === 'app') {
      return {
        path: maybeEntry.relativePath || fileHandle.name || file.name,
        name: stripDocExtension(file.name),
        content: '',
        docKind: 'app',
        browserFile: file,
        browserRootHandle: maybeEntry.rootDirHandle,
        docRelDir: maybeEntry.relativeDir || '',
      };
    }
    if (
      detectDocKindFromName(file.name) === 'image' &&
      (isSvgzFileName(file.name) || file.size > 8 * 1024 * 1024)
    ) {
      return {
        path: maybeEntry.relativePath || fileHandle.name || file.name,
        name: stripDocExtension(file.name),
        content: '',
        docKind: 'image',
        browserFile: file,
        browserRootHandle: maybeEntry.rootDirHandle,
        docRelDir: maybeEntry.relativeDir || '',
      };
    }
    const rawBytes = new Uint8Array(await file.arrayBuffer());
    const decoded = decodeOpenedFileFromBytes(
      maybeEntry.relativePath || fileHandle.name || file.name,
      rawBytes,
      stripDocExtension(file.name)
    );
    const isWritable =
      decoded.docKind === 'markdown' ||
      decoded.docKind === 'docx' ||
      decoded.docKind === 'sheet';
    return {
      ...decoded,
      browserHandle: isWritable ? fileHandle : undefined,
      browserRootHandle: maybeEntry.rootDirHandle,
      docRelDir: maybeEntry.relativeDir || '',
    };
  }

  const fileHandle = handleOrEntry as FileSystemFileHandle | undefined;
  if (!fileHandle || typeof fileHandle.getFile !== 'function') return null;
  const file = await fileHandle.getFile();
  if (detectDocKindFromName(file.name) === 'app') {
    return {
      path: fileHandle.name || file.name,
      name: stripDocExtension(file.name),
      content: '',
      docKind: 'app',
      browserFile: file,
    };
  }
  const rawBytes = new Uint8Array(await file.arrayBuffer());
  const decoded = decodeOpenedFileFromBytes(
    fileHandle.name || file.name,
    rawBytes,
    stripDocExtension(file.name)
  );
  const isWritable =
    decoded.docKind === 'markdown' ||
    decoded.docKind === 'docx' ||
    decoded.docKind === 'sheet';
  return {
    ...decoded,
    browserHandle: isWritable ? fileHandle : undefined,
  };
}

export async function getWorkspaceDirFingerprint(
  dirPath: string
): Promise<string | null> {
  const invoke = getTauriInvoke();
  if (!invoke || !dirPath) return null;
  try {
    return await invoke<string>('get_workspace_dir_fingerprint', { dirPath });
  } catch {
    return null;
  }
}

export interface DiskWorkspaceSearchHit {
  filePath: string;
  fileName: string;
  relativePath: string;
  line: number;
  colStart: number;
  colEnd: number;
  lineText: string;
}

export async function searchWorkspaceDiskFiles(
  rootDirs: string[],
  query: string,
  caseSensitive: boolean = false
): Promise<DiskWorkspaceSearchHit[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const invoke = getTauriInvoke();
  if (!invoke || rootDirs.length === 0) return [];
  try {
    const res = await invoke<DiskWorkspaceSearchHit[]>('search_workspace_files', {
      rootDirs,
      query: trimmed,
      caseSensitive,
    });
    return Array.isArray(res) ? res : [];
  } catch {
    return [];
  }
}

export async function createWorkspaceSubfolder(
  folder: { rootPath?: string; dirHandle?: unknown },
  targetParentDir: string | undefined,
  folderName: string
): Promise<{ path: string; entries: WorkspaceTreeEntry[] }> {
  const split = splitSafeRelativeCreationPath(folderName);
  const allSegs = [...split.dirSegments, split.leafRaw].filter(Boolean);
  if (allSegs.length === 0) {
    throw new Error('请输入有效的文件夹名称');
  }
  const invoke = getTauriInvoke();
  const baseDir = targetParentDir || folder.rootPath;
  if (invoke && baseDir) {
    let currentDir = baseDir.trim();
    const sep = currentDir.includes('\\') ? '\\' : '/';
    for (let idx = 0; idx < allSegs.length; idx++) {
      const seg = allSegs[idx];
      const isLast = idx === allSegs.length - 1;
      try {
        currentDir = await invoke<string>('create_local_directory', {
          dirPath: currentDir,
          folderName: seg,
        });
      } catch (err) {
        if (isLast) throw err;
        currentDir = `${currentDir.replace(/[\\/]+$/, '')}${sep}${seg}`;
      }
    }
    const refreshed = folder.rootPath
      ? await refreshWorkspaceFolder({ rootPath: folder.rootPath })
      : null;
    return { path: currentDir, entries: refreshed?.entries || [] };
  }

  if (isVirtualWorkspaceRoot(folder.dirHandle)) {
    const parentRel = (targetParentDir || '')
      .replace(/\\/g, '/')
      .replace(/^\/+|\/+$/g, '');
    let acc = parentRel;
    for (const seg of allSegs) {
      acc = acc ? `${acc}/${seg}` : seg;
    }
    if (folder.dirHandle.virtualDirs.has(acc)) {
      throw new Error(`目录「${allSegs[allSegs.length - 1]}」已存在`);
    }
    let prefix = parentRel;
    for (const seg of allSegs) {
      prefix = prefix ? `${prefix}/${seg}` : seg;
      folder.dirHandle.virtualDirs.add(prefix);
    }
    return {
      path: acc,
      entries: buildVirtualWorkspaceTree(folder.dirHandle),
    };
  }

  const rootDir = folder.dirHandle as
    | (BrowserDirectoryHandleLike & DirEntryHandleLike)
    | undefined;
  if (rootDir && typeof rootDir.getDirectoryHandle === 'function') {
    const granted = await ensureDirectoryWritePermission(rootDir);
    if (!granted) throw new Error('未获得文件夹写入权限');
    const parentRel = (targetParentDir || '')
      .replace(/\\/g, '/')
      .replace(/^\/+|\/+$/g, '');
    const combinedRel = [parentRel, ...allSegs].filter(Boolean).join('/');
    await resolveBrowserSubDirHandle(rootDir, combinedRel, true);
    const entries = await scanBrowserDir(rootDir, rootDir, '', 0);
    return { path: combinedRel, entries };
  }

  throw new Error('当前环境暂不支持新建子文件夹');
}

export async function trashLocalWorkspaceFile(filePath: string): Promise<boolean> {
  const invoke = getTauriInvoke();
  if (!invoke || !filePath) return false;
  await invoke('trash_local_file', { path: filePath });
  return true;
}

export async function moveLocalWorkspaceFile(
  sourcePath: string,
  targetDir: string
): Promise<string> {
  const invoke = getTauriInvoke();
  if (!invoke || !sourcePath || !targetDir) {
    throw new Error('仅桌面客户端支持在本地磁盘移动文件');
  }
  return await invoke<string>('move_local_file', {
    sourcePath,
    targetDir,
  });
}

export async function isImageContextMenuRegistered(): Promise<boolean> {
  const invoke = getTauriInvoke();
  if (!invoke) return false;
  try {
    return Boolean(await invoke<boolean>('is_image_context_menu_registered'));
  } catch {
    return false;
  }
}

export async function listSiblingImagePathsNative(filePath: string): Promise<string[]> {
  const invoke = getTauriInvoke();
  if (!invoke || !filePath) return [];
  try {
    const res = await invoke<string[]>('list_sibling_images', { filePath });
    return Array.isArray(res) ? res : [];
  } catch {
    return [];
  }
}

export async function setNativeWindowTitle(title: string): Promise<void> {
  const win = (window as unknown as { __TAURI__?: TauriInvokeGlobal })?.__TAURI__?.window?.getCurrentWindow?.();
  try {
    await win?.setTitle?.(title);
  } catch {
    // Ignore if unsupported
  }
}

export async function getStandaloneImagePathNative(): Promise<string | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  try {
    const res = await invoke<string | null>('get_standalone_image_path');
    return typeof res === 'string' && res.trim() ? res.trim() : null;
  } catch {
    return null;
  }
}

export async function setStandaloneImagePathNative(filePath: string): Promise<boolean> {
  const invoke = getTauriInvoke();
  if (!invoke || !filePath) return false;
  try {
    return Boolean(await invoke<boolean>('set_standalone_image_path', { filePath }));
  } catch {
    return false;
  }
}

export async function openInMainEditorNative(filePath: string): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    throw new Error('仅桌面客户端支持从独立图片窗口切换至主编辑器');
  }
  await invoke('open_in_main_editor', { filePath });
}

export async function setCloseToTrayNative(enabled: boolean): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  try {
    await invoke('set_close_to_tray', { enabled });
  } catch {
    // Ignore on unsupported older clients
  }
}

export function convertFileSrcNative(filePath: string): string | null {
  if (typeof window === 'undefined' || !filePath) return null;
  const convert = (window as unknown as { __TAURI__?: TauriInvokeGlobal })?.__TAURI__?.core?.convertFileSrc;
  if (typeof convert !== 'function') return null;
  try {
    return convert(filePath);
  } catch {
    return null;
  }
}

export function subscribeImageViewerOpenEvent(
  onOpen: (filePath: string) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const listen = (window as unknown as { __TAURI__?: TauriInvokeGlobal })?.__TAURI__?.event?.listen;
  if (!listen) return () => {};
  let disposed = false;
  let unlistenFn: (() => void) | null = null;
  listen<string>('marklite-image-viewer-open', (event) => {
    if (typeof event.payload === 'string' && event.payload.trim()) {
      onOpen(event.payload.trim());
    }
  })
    .then((fn) => {
      if (disposed) fn();
      else unlistenFn = fn;
    })
    .catch(() => {});
  return () => {
    disposed = true;
    if (unlistenFn) unlistenFn();
  };
}

export function subscribeImageViewerResetEvent(onReset: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const listen = (window as unknown as { __TAURI__?: TauriInvokeGlobal })?.__TAURI__?.event?.listen;
  if (!listen) return () => {};
  let disposed = false;
  let unlistenFn: (() => void) | null = null;
  listen<unknown>('marklite-image-viewer-reset', () => {
    onReset();
  })
    .then((fn) => {
      if (disposed) fn();
      else unlistenFn = fn;
    })
    .catch(() => {});
  return () => {
    disposed = true;
    if (unlistenFn) unlistenFn();
  };
}

export async function setImageContextMenu(enabled: boolean): Promise<boolean> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    throw new Error('仅桌面客户端支持配置图片右键菜单');
  }
  return Boolean(await invoke<boolean>('set_image_context_menu', { enabled }));
}

export async function getWindowsPreviewHandlerStatus(): Promise<WindowsPreviewHandlerStatus> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    return {
      ...DEFAULT_WINDOWS_PREVIEW_STATUS,
      enabledGroups: { ...DEFAULT_WINDOWS_PREVIEW_STATUS.enabledGroups },
    };
  }
  try {
    const raw = await invoke<Partial<WindowsPreviewHandlerStatus>>(
      'get_windows_preview_handler_status'
    );
    return normalizeWindowsPreviewStatus(raw);
  } catch {
    return {
      ...DEFAULT_WINDOWS_PREVIEW_STATUS,
      enabledGroups: { ...DEFAULT_WINDOWS_PREVIEW_STATUS.enabledGroups },
    };
  }
}

export async function setWindowsPreviewHandlerGroup(
  group: WindowsPreviewGroupId,
  enabled: boolean
): Promise<WindowsPreviewHandlerStatus> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    throw new Error('仅 Windows 桌面客户端支持配置文件资源管理器预览窗格');
  }
  const raw = await invoke<Partial<WindowsPreviewHandlerStatus>>(
    'set_windows_preview_handler_group',
    { group, enabled }
  );
  return normalizeWindowsPreviewStatus(raw);
}

export async function restoreWindowsDefaultPreviews(): Promise<WindowsPreviewHandlerStatus> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    throw new Error('仅 Windows 桌面客户端支持还原系统默认预览');
  }
  const raw = await invoke<Partial<WindowsPreviewHandlerStatus>>(
    'restore_windows_default_previews'
  );
  return normalizeWindowsPreviewStatus(raw);
}

export interface NativeLosslessCompressOutcome {
  bytes: Uint8Array;
  originalBytes: number;
  compressedBytes: number;
  engine: string;
}

export async function compressImageLosslessNative(
  bytes: Uint8Array,
  mimeType: string
): Promise<NativeLosslessCompressOutcome | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  try {
    const res = await invoke<{
      base64Data: string;
      originalBytes: number;
      compressedBytes: number;
      engine: string;
    }>('compress_image_lossless', {
      base64Data: uint8ArrayToBase64(bytes),
      mimeType,
    });
    return {
      bytes: base64ToUint8Array(res.base64Data),
      originalBytes: res.originalBytes,
      compressedBytes: res.compressedBytes,
      engine: res.engine,
    };
  } catch {
    return null;
  }
}

export async function saveImageBytesToLocal(params: {
  bytes: Uint8Array;
  filePath?: string;
  defaultName: string;
  ext: string;
  forceSaveAs?: boolean;
}): Promise<{ saved: boolean; path?: string }> {
  const invoke = getTauriInvoke();
  const base64Data = uint8ArrayToBase64(params.bytes);

  if (invoke) {
    if (!params.forceSaveAs && params.filePath) {
      await invoke('write_local_binary_file', {
        path: params.filePath,
        base64Data,
      });
      return { saved: true, path: params.filePath };
    }
    const defaultDir = params.filePath
      ? params.filePath.replace(/[\\/][^\\/]+$/, '')
      : undefined;
    const savedPath = await invoke<string | null>('pick_save_image_file', {
      defaultName: params.defaultName,
      defaultDir,
      base64Data,
      ext: params.ext,
    });
    if (!savedPath) return { saved: false };
    return { saved: true, path: savedPath };
  }

  // Browser download fallback
  const mime =
    params.ext === 'jpg' || params.ext === 'jpeg'
      ? 'image/jpeg'
      : params.ext === 'webp'
        ? 'image/webp'
        : 'image/png';
  const blob = new Blob([params.bytes.slice().buffer], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = params.defaultName.toLowerCase().endsWith(`.${params.ext}`)
    ? params.defaultName
    : `${params.defaultName || 'image'}.${params.ext}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  return { saved: true };
}

export interface PdfRuntimeStatus {
  installed: boolean;
  version: string;
  dirPath: string;
  totalBytes: number;
}

export async function getPdfRuntimeStatus(): Promise<PdfRuntimeStatus | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  try {
    return await invoke<PdfRuntimeStatus>('get_pdf_runtime_status');
  } catch {
    return null;
  }
}

export async function installPdfRuntime(
  githubRepo?: string,
  downloadUrl?: string
): Promise<PdfRuntimeStatus> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    throw new Error('仅桌面客户端支持本地安装 PDF 离线扩展。');
  }
  return await invoke<PdfRuntimeStatus>('install_pdf_runtime', {
    githubRepo: githubRepo || undefined,
    downloadUrl: downloadUrl || undefined,
  });
}

export async function readPdfRuntimeAssetBytes(
  relPath: string
): Promise<Uint8Array> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    throw new Error('仅桌面客户端支持读取本地 PDF 扩展资源。');
  }
  const b64 = await invoke<string>('read_pdf_runtime_asset', { relPath });
  return base64ToUint8Array(b64);
}

export async function removePdfRuntime(): Promise<PdfRuntimeStatus | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return await invoke<PdfRuntimeStatus>('remove_pdf_runtime');
}

export async function startDiskIndexNative(params: {
  scope: DiskSearchScope;
  customDirs: string[];
  includeAllFiles: boolean;
}): Promise<DiskIndexStatus | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  try {
    return await invoke<DiskIndexStatus>('start_disk_index', {
      scope: params.scope,
      customDirs: params.customDirs,
      includeAllFiles: params.includeAllFiles,
    });
  } catch {
    return null;
  }
}

export async function getDiskIndexStatusNative(): Promise<DiskIndexStatus | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  try {
    return await invoke<DiskIndexStatus>('get_disk_index_status');
  } catch {
    return null;
  }
}

export async function searchDiskIndexFilesNative(
  query: string,
  limit: number = 40
): Promise<DiskFileSearchHit[]> {
  const invoke = getTauriInvoke();
  if (!invoke || !query.trim()) return [];
  try {
    const res = await invoke<DiskFileSearchHit[]>('search_disk_index_files', {
      query,
      limit,
    });
    return Array.isArray(res) ? res : [];
  } catch {
    return [];
  }
}

export async function searchDiskIndexContentNative(params: {
  query: string;
  caseSensitive?: boolean;
  limit?: number;
  extraRoots?: string[];
}): Promise<DiskContentSearchHit[]> {
  const invoke = getTauriInvoke();
  if (!invoke || !params.query.trim()) return [];
  try {
    const res = await invoke<DiskContentSearchHit[]>('search_disk_index_content', {
      query: params.query,
      caseSensitive: Boolean(params.caseSensitive),
      limit: params.limit ?? 80,
      extraRoots: params.extraRoots ?? [],
    });
    return Array.isArray(res) ? res : [];
  } catch {
    return [];
  }
}

export async function pickDiskSearchDirectoryNative(
  defaultDir?: string
): Promise<string | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  try {
    const selected = await invoke<string | null>('pick_image_directory', {
      defaultDir: defaultDir || null,
    });
    return selected || null;
  } catch {
    return null;
  }
}

/**
 * Opens any local disk file by absolute path (supports Markdown, .todo, Word, Excel/CSV,
 * PDF, EPUB, APK/IPA, images, and structured text/config files).
 */
export async function openDiskFileByPathNative(
  filePath: string
): Promise<OpenedLocalFile | null> {
  if (!filePath.trim()) return null;
  const kind = detectDocKindFromName(filePath);
  const baseName = filePath.split(/[\\/]/).pop() || filePath;
  const stem = stripDocExtension(baseName);

  if (kind === 'app') {
    const size = await getLocalFileSizeNative(filePath);
    if (size === null) return null;
    return {
      path: filePath,
      name: stem,
      content: '',
      docKind: 'app',
    };
  }

  if (kind === 'image') {
    const size = await getLocalFileSizeNative(filePath);
    if (size === null) return null;
    if (isSvgzFileName(filePath) || size > 4 * 1024 * 1024) {
      return {
        path: filePath,
        name: stem,
        content: '',
        docKind: 'image',
      };
    }
  }

  if (
    kind === 'docx' ||
    kind === 'pdf' ||
    kind === 'image' ||
    kind === 'epub' ||
    kind === 'dxf' ||
    kind === 'har' ||
    (kind === 'sheet' && /\.xlsx$/i.test(filePath))
  ) {
    const rawBytes = await readLocalBinaryFile(filePath);
    if (!rawBytes) return null;
    return decodeOpenedFileFromBytes(filePath, rawBytes, stem);
  }

  const text = await readLocalFileContent(filePath);
  if (text === null) return null;
  if (kind === 'sheet') {
    const delimiter = /\.tsv$/i.test(filePath) ? '\t' : ',';
    const rows = parseDelimitedRows(text, delimiter);
    return {
      path: filePath,
      name: stem,
      content: serializeWorkbookState({
        format: delimiter === '\t' ? 'tsv' : 'csv',
        activeSheetIndex: 0,
        sheets: [{ id: 'sheet-1', name: stem || 'Sheet1', rows }],
      }),
      docKind: 'sheet',
      encoding: 'UTF-8',
    };
  }
  return {
    path: filePath,
    name: stem,
    content: text,
    docKind:
      kind === 'todo'
        ? 'todo'
        : kind === 'diary'
        ? 'diary'
        : kind === 'daily'
        ? 'daily'
        : kind === 'launch'
        ? 'launch'
        : 'markdown',
    encoding: 'UTF-8',
  };
}

// ============================================================================
// Super Launcher Native Desktop Capabilities (Apps / Ports / IP / Warm Window)
// ============================================================================

export interface InstalledAppEntry {
  name: string;
  path: string;
  source: string;
}

export interface ListeningPortEntry {
  port: number;
  protocol: string;
  localAddress: string;
  pid: number;
  processName: string;
}

export interface SystemNetworkInfo {
  hostname: string;
  primaryIpv4: string | null;
  addresses: string[];
  os: string;
  arch: string;
}

let cachedInstalledApps: InstalledAppEntry[] | null = null;
const cachedAppIcons = new Map<string, string>();

export function getCachedAppIcon(path: string): string | undefined {
  return cachedAppIcons.get(path);
}

export async function getAppIconsBatchNative(
  paths: string[]
): Promise<Record<string, string>> {
  const missing = paths.filter((p) => p && !cachedAppIcons.has(p));
  const out: Record<string, string> = {};
  for (const p of paths) {
    const hit = cachedAppIcons.get(p);
    if (hit) out[p] = hit;
  }
  if (missing.length === 0) return out;
  const invoke = getTauriInvoke();
  if (!invoke) return out;
  try {
    const fetched = await invoke<Record<string, string>>('get_app_icons_batch', {
      paths: missing.slice(0, 64),
    });
    if (fetched && typeof fetched === 'object') {
      for (const [k, v] of Object.entries(fetched)) {
        if (typeof v === 'string' && v.startsWith('data:image/')) {
          cachedAppIcons.set(k, v);
          out[k] = v;
        }
      }
    }
  } catch {
    // ignore icon extraction failures
  }
  return out;
}

export async function listInstalledAppsNative(forceRefresh = false): Promise<InstalledAppEntry[]> {
  if (!forceRefresh && cachedInstalledApps !== null) {
    return cachedInstalledApps;
  }
  const invoke = getTauriInvoke();
  if (!invoke) return [];
  try {
    const apps = await invoke<InstalledAppEntry[]>('list_installed_apps', {
      forceRefresh,
    });
    cachedInstalledApps = Array.isArray(apps) ? apps : [];
    return cachedInstalledApps;
  } catch {
    return [];
  }
}

export async function launchInstalledAppNative(appPath: string): Promise<boolean> {
  const invoke = getTauriInvoke();
  if (!invoke || !appPath.trim()) return false;
  try {
    return Boolean(await invoke<boolean>('launch_installed_app', { appPath }));
  } catch {
    return false;
  }
}

export async function queryListeningPortsNative(
  portFilter?: number | null
): Promise<ListeningPortEntry[]> {
  const invoke = getTauriInvoke();
  if (!invoke) return [];
  try {
    const rows = await invoke<ListeningPortEntry[]>('query_listening_ports', {
      portFilter: typeof portFilter === 'number' ? portFilter : null,
    });
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

export async function killProcessByPidNative(
  pid: number
): Promise<{ ok: boolean; error?: string }> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    return { ok: false, error: '当前处于网页预览模式，原生进程控制需在桌面客户端运行' };
  }
  try {
    await invoke<boolean>('kill_process_by_pid', { pid });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function getSystemNetworkInfoNative(): Promise<SystemNetworkInfo | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  try {
    return await invoke<SystemNetworkInfo>('get_system_network_info');
  } catch {
    return null;
  }
}

export async function toggleQuickLauncherWindowNative(): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  try {
    await invoke('toggle_quick_launcher');
  } catch {
    // ignore
  }
}

export async function focusQuickLauncherWindowNative(): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  try {
    await invoke('focus_quick_launcher_window');
  } catch {
    // ignore
  }
}

export async function hideQuickLauncherWindowNative(): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  try {
    await invoke('hide_quick_launcher');
  } catch {
    // ignore
  }
}

export async function quickLauncherOpenFileNative(filePath: string): Promise<boolean> {
  const invoke = getTauriInvoke();
  if (!invoke) return false;
  try {
    await invoke('quick_launcher_open_file', { filePath });
    return true;
  } catch {
    return false;
  }
}

export async function quickLauncherAppendTodoNative(taskText: string): Promise<boolean> {
  const invoke = getTauriInvoke();
  if (!invoke) return false;
  try {
    await invoke('quick_launcher_append_todo', { taskText });
    return true;
  } catch {
    return false;
  }
}

export interface GlobalHotkeyStatus {
  shortcut: string;
  registered: boolean;
  supported: boolean;
  error?: string;
}

export interface NativeDragDropPayload {
  phase: 'over' | 'leave' | 'drop';
  paths: string[];
  dirs: string[];
  x: number;
  y: number;
}

export const DEFAULT_QUICK_LAUNCHER_HOTKEY = 'Alt+Space';
export const DEFAULT_CLIPBOARD_HOTKEY = 'Alt+Shift+V';

export const QUICK_LAUNCHER_HOTKEY_PRESETS: readonly string[] = [
  'Alt+Space',
  'Ctrl+Space',
  'Ctrl+Shift+Space',
  'Alt+Q',
  'Ctrl+`',
];

export const CLIPBOARD_HOTKEY_PRESETS: readonly string[] = [
  'Alt+Shift+V',
  'Ctrl+Alt+V',
  'Alt+C',
  'Ctrl+Shift+H',
];

function normalizeKeyCodeForHotkey(e: KeyboardEvent): string | null {
  const code = e.code || '';
  const key = e.key || '';
  if (code === 'Space' || key === ' ' || key === 'Spacebar') return 'Space';
  if (code === 'Tab' || key === 'Tab') return 'Tab';
  if (code === 'Enter' || key === 'Enter') return 'Enter';
  if (code === 'Backquote' || key === '`' || key === '~') return '`';
  if (code === 'Slash' || key === '/') return '/';
  if (code === 'Backslash' || key === '\\') return '\\';
  if (code === 'Minus' || key === '-') return '-';
  if (code === 'Equal' || key === '=') return '=';
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^F([1-9]|1[0-2])$/.test(code)) return code;
  if (/^[a-zA-Z]$/.test(key)) return key.toUpperCase();
  if (/^[0-9]$/.test(key)) return key;
  if (/^F([1-9]|1[0-2])$/.test(key)) return key;
  return null;
}

export function formatHeldModifiers(e: KeyboardEvent): string {
  const mods: string[] = [];
  if (e.ctrlKey) mods.push('Ctrl');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (e.metaKey) mods.push('Win');
  return mods.join('+');
}

export async function takePendingOpenSettingsNative(): Promise<boolean> {
  const invoke = getTauriInvoke();
  if (!invoke) return false;
  try {
    return Boolean(await invoke<boolean>('take_pending_open_settings'));
  } catch {
    return false;
  }
}

export function subscribeOpenSettingsEvent(onOpen: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const win = window as unknown as { __TAURI__?: TauriInvokeGlobal };
  const listen = win.__TAURI__?.event?.listen;
  if (!listen) return () => {};

  let disposed = false;
  let unlistenFn: (() => void) | null = null;
  listen('marklite-open-settings', () => {
    if (!disposed) onOpen();
  })
    .then((fn) => {
      if (disposed) fn();
      else unlistenFn = fn;
    })
    .catch(() => {});

  return () => {
    disposed = true;
    if (unlistenFn) unlistenFn();
  };
}

/**
 * Formats a DOM KeyboardEvent into a canonical global-hotkey string
 * (e.g. "Alt+Space", "Ctrl+Shift+K") compatible with Rust RegisterHotKey.
 * Returns null if only modifier keys were pressed or the key is unsupported.
 */
export function formatKeyboardEventToHotkey(e: KeyboardEvent): string | null {
  const mainKey = normalizeKeyCodeForHotkey(e);
  if (!mainKey) return null;
  const mods: string[] = [];
  if (e.ctrlKey) mods.push('Ctrl');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (e.metaKey) mods.push('Win');
  if (mods.length === 0) return null;
  return `${mods.join('+')}+${mainKey}`;
}

export function matchesHotkeyEvent(e: KeyboardEvent, shortcut?: string): boolean {
  const target = (shortcut || '').trim();
  if (!target) return false;
  const formatted = formatKeyboardEventToHotkey(e);
  if (!formatted) return false;
  return formatted.toLowerCase() === target.toLowerCase();
}

export interface PersistedGlobalHotkeyConfig {
  enabled: boolean;
  shortcut: string;
}

export async function setQuickLauncherHotkeyNative(
  shortcut: string,
  options?: { persist?: boolean }
): Promise<GlobalHotkeyStatus | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  try {
    return await invoke<GlobalHotkeyStatus>('set_quick_launcher_hotkey', {
      shortcut,
      persist: options?.persist ?? true,
    });
  } catch (err) {
    return {
      shortcut,
      registered: false,
      supported: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function getQuickLauncherHotkeyStatusNative(): Promise<GlobalHotkeyStatus | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  try {
    return await invoke<GlobalHotkeyStatus>('get_quick_launcher_hotkey_status');
  } catch {
    return null;
  }
}

export async function getQuickLauncherHotkeyConfigNative(): Promise<PersistedGlobalHotkeyConfig | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  try {
    return await invoke<PersistedGlobalHotkeyConfig>('get_quick_launcher_hotkey_config');
  } catch {
    return null;
  }
}

export async function setClipboardHotkeyNative(
  shortcut: string,
  options?: { persist?: boolean }
): Promise<GlobalHotkeyStatus | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  try {
    return await invoke<GlobalHotkeyStatus>('set_clipboard_hotkey', {
      shortcut,
      persist: options?.persist ?? true,
    });
  } catch (err) {
    return {
      shortcut,
      registered: false,
      supported: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function getClipboardHotkeyStatusNative(): Promise<GlobalHotkeyStatus | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  try {
    return await invoke<GlobalHotkeyStatus>('get_clipboard_hotkey_status');
  } catch {
    return null;
  }
}

export async function getClipboardHotkeyConfigNative(): Promise<PersistedGlobalHotkeyConfig | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  try {
    return await invoke<PersistedGlobalHotkeyConfig>('get_clipboard_hotkey_config');
  } catch {
    return null;
  }
}

export function subscribeNativeDragDropEvent(
  onEvent: (payload: NativeDragDropPayload) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const win = window as unknown as { __TAURI__?: TauriInvokeGlobal };
  const listen = win.__TAURI__?.event?.listen;
  if (!listen) return () => {};

  let disposed = false;
  let unlistenFn: (() => void) | null = null;
  listen<NativeDragDropPayload>('marklite-native-drag-drop', (ev) => {
    if (!disposed && ev.payload) {
      onEvent(ev.payload);
    }
  })
    .then((fn) => {
      if (disposed) fn();
      else unlistenFn = fn;
    })
    .catch(() => {});

  return () => {
    disposed = true;
    if (unlistenFn) unlistenFn();
  };
}

export async function openExternalUrlNative(url: string): Promise<boolean> {
  const trimmed = url.trim();
  if (!trimmed) return false;
  const invoke = getTauriInvoke();
  if (invoke) {
    try {
      await invoke<void>('open_external_url', { url: trimmed });
      return true;
    } catch {
      return false;
    }
  }
  if (typeof window !== 'undefined') {
    window.open(trimmed, '_blank', 'noopener,noreferrer');
    return true;
  }
  return false;
}

export async function listenTauriEvent<T = unknown>(
  eventName: string,
  handler: (payload: T) => void
): Promise<() => void> {
  if (typeof window === 'undefined') return () => {};
  const win = window as unknown as { __TAURI__?: TauriInvokeGlobal };
  const listen = win.__TAURI__?.event?.listen;
  if (!listen) return () => {};
  try {
    return await listen<T>(eventName, (ev) => handler(ev.payload));
  } catch {
    return () => {};
  }
}

export interface NativeClipboardEntry {
  id: string;
  kind: 'text' | 'image';
  text: string;
  preview: string;
  imagePath?: string;
  thumbnailDataUrl?: string;
  width?: number;
  height?: number;
  byteSize?: number;
  charCount: number;
  category: 'json' | 'url' | 'color' | 'timestamp' | 'code' | 'image' | 'text';
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
}

export async function listNativeClipboardHistoryNative(): Promise<NativeClipboardEntry[]> {
  const invoke = getTauriInvoke();
  if (!invoke) return [];
  try {
    const res = await invoke<NativeClipboardEntry[]>('list_native_clipboard_history');
    return Array.isArray(res) ? res : [];
  } catch {
    return [];
  }
}

export async function recordNativeClipboardTextNative(text: string): Promise<NativeClipboardEntry[]> {
  const invoke = getTauriInvoke();
  if (!invoke || !text.trim()) return [];
  try {
    const res = await invoke<NativeClipboardEntry[]>('record_native_clipboard_text', { text });
    return Array.isArray(res) ? res : [];
  } catch {
    return [];
  }
}

export async function writeNativeClipboardItemNative(
  id: string
): Promise<{ ok: boolean; error?: string }> {
  const invoke = getTauriInvoke();
  if (!invoke) return { ok: false, error: 'Not running in desktop app' };
  try {
    const written = await invoke<boolean>('write_native_clipboard_item', { id });
    return { ok: Boolean(written) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function pasteNativeClipboardItemNative(
  id: string,
  autoPaste = true
): Promise<{ ok: boolean; error?: string }> {
  const invoke = getTauriInvoke();
  if (!invoke) return { ok: false, error: 'Not running in desktop app' };
  try {
    const pasted = await invoke<boolean>('paste_native_clipboard_item', {
      id,
      autoPaste,
    });
    return { ok: Boolean(pasted) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function togglePinNativeClipboardItemNative(
  id: string
): Promise<NativeClipboardEntry[]> {
  const invoke = getTauriInvoke();
  if (!invoke) return [];
  try {
    const res = await invoke<NativeClipboardEntry[]>('toggle_pin_native_clipboard_item', { id });
    return Array.isArray(res) ? res : [];
  } catch {
    return [];
  }
}

export async function deleteNativeClipboardItemNative(
  id: string
): Promise<NativeClipboardEntry[]> {
  const invoke = getTauriInvoke();
  if (!invoke) return [];
  try {
    const res = await invoke<NativeClipboardEntry[]>('delete_native_clipboard_item', { id });
    return Array.isArray(res) ? res : [];
  } catch {
    return [];
  }
}

export async function clearUnpinnedNativeClipboardItemsNative(): Promise<NativeClipboardEntry[]> {
  const invoke = getTauriInvoke();
  if (!invoke) return [];
  try {
    const res = await invoke<NativeClipboardEntry[]>('clear_unpinned_native_clipboard_items');
    return Array.isArray(res) ? res : [];
  } catch {
    return [];
  }
}

export async function readNativeClipboardImageDataUrlNative(id: string): Promise<string | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  try {
    const res = await invoke<string>('read_native_clipboard_image_data_url', { id });
    return typeof res === 'string' && res.startsWith('data:image/') ? res : null;
  } catch {
    return null;
  }
}

export function subscribeNativeClipboardChanged(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const win = window as unknown as { __TAURI__?: TauriInvokeGlobal };
  const listen = win.__TAURI__?.event?.listen;
  if (!listen) return () => {};

  let disposed = false;
  let unlistenFn: (() => void) | null = null;
  listen<unknown>('marklite-clipboard-changed', () => {
    if (!disposed) onChange();
  })
    .then((fn) => {
      if (disposed) fn();
      else unlistenFn = fn;
    })
    .catch(() => {});

  return () => {
    disposed = true;
    if (unlistenFn) unlistenFn();
  };
}

export interface NativeAppMemoryStatsPayload {
  mainProcessBytes: number;
  webviewProcessBytes: number;
  totalWorkingSetBytes: number;
  privateWorkingSetBytes?: number;
  privateBytes: number;
  webviewProcessCount?: number;
  systemTotalBytes: number;
  systemAvailableBytes: number;
}

function normalizeNativeMemoryPayload(
  res: Partial<NativeAppMemoryStatsPayload> | null | undefined
): NativeAppMemoryStatsPayload | null {
  if (!res || typeof res !== 'object') return null;
  return {
    mainProcessBytes: Math.max(0, Number(res.mainProcessBytes) || 0),
    webviewProcessBytes: Math.max(0, Number(res.webviewProcessBytes) || 0),
    totalWorkingSetBytes: Math.max(0, Number(res.totalWorkingSetBytes) || 0),
    privateWorkingSetBytes: Math.max(0, Number(res.privateWorkingSetBytes) || 0),
    privateBytes: Math.max(0, Number(res.privateBytes) || 0),
    webviewProcessCount: Math.max(0, Math.round(Number(res.webviewProcessCount) || 0)),
    systemTotalBytes: Math.max(0, Number(res.systemTotalBytes) || 0),
    systemAvailableBytes: Math.max(0, Number(res.systemAvailableBytes) || 0),
  };
}

export async function getAppMemoryStatsNative(): Promise<NativeAppMemoryStatsPayload | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  try {
    const res = await invoke<NativeAppMemoryStatsPayload>('get_app_memory_stats');
    return normalizeNativeMemoryPayload(res);
  } catch {
    return null;
  }
}

export async function trimAppWorkingSetNative(): Promise<NativeAppMemoryStatsPayload | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  try {
    const res = await invoke<NativeAppMemoryStatsPayload>('trim_app_working_set');
    return normalizeNativeMemoryPayload(res);
  } catch {
    return null;
  }
}

// ============================================================================
// Project Launcher (.launch) Native Process Management & Event Streams
// ============================================================================

import type { LaunchLogLine, LaunchServiceRuntimeState } from './launchCodec';

export interface LaunchStartSpecNative {
  serviceKey: string;
  cwd: string;
  command: string;
  port?: number | null;
  env?: Record<string, string>;
}

export interface LaunchSnapshotQueryNative {
  serviceKey: string;
  port?: number | null;
}

export interface LaunchLogBatchEventPayload {
  serviceKey: string;
  lines: LaunchLogLine[];
}

export async function pickLaunchDirectoryNative(
  title?: string,
  defaultDir?: string
): Promise<string | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  try {
    const res = await invoke<string | null>('pick_launch_directory', {
      title: title || null,
      defaultDir: defaultDir || null,
    });
    return typeof res === 'string' && res.trim() ? res : null;
  } catch {
    return null;
  }
}

export async function launchStartServiceNative(
  spec: LaunchStartSpecNative
): Promise<{ ok: boolean; state?: LaunchServiceRuntimeState; error?: string }> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    return { ok: false, error: '当前处于网页预览模式，启动本地服务需在桌面客户端运行' };
  }
  try {
    const state = await invoke<LaunchServiceRuntimeState>('launch_start_service', {
      spec: {
        serviceKey: spec.serviceKey,
        cwd: spec.cwd,
        command: spec.command,
        port: typeof spec.port === 'number' && spec.port > 0 ? spec.port : null,
        env: spec.env && Object.keys(spec.env).length > 0 ? spec.env : null,
      },
    });
    return { ok: true, state };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function launchStopServiceNative(
  serviceKey: string,
  port?: number | null
): Promise<{ ok: boolean; state?: LaunchServiceRuntimeState; error?: string }> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    return { ok: false, error: '当前处于网页预览模式，停止本地服务需在桌面客户端运行' };
  }
  try {
    const state = await invoke<LaunchServiceRuntimeState>('launch_stop_service', {
      serviceKey,
      port: typeof port === 'number' && port > 0 ? port : null,
    });
    return { ok: true, state };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function launchRestartServiceNative(
  spec: LaunchStartSpecNative
): Promise<{ ok: boolean; state?: LaunchServiceRuntimeState; error?: string }> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    return { ok: false, error: '当前处于网页预览模式，重启本地服务需在桌面客户端运行' };
  }
  try {
    const state = await invoke<LaunchServiceRuntimeState>('launch_restart_service', {
      spec: {
        serviceKey: spec.serviceKey,
        cwd: spec.cwd,
        command: spec.command,
        port: typeof spec.port === 'number' && spec.port > 0 ? spec.port : null,
        env: spec.env && Object.keys(spec.env).length > 0 ? spec.env : null,
      },
    });
    return { ok: true, state };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function launchGetSnapshotNative(
  queries: LaunchSnapshotQueryNative[]
): Promise<LaunchServiceRuntimeState[]> {
  const invoke = getTauriInvoke();
  if (!invoke || queries.length === 0) return [];
  try {
    const list = await invoke<LaunchServiceRuntimeState[]>('launch_get_snapshot', {
      queries: queries.map((q) => ({
        serviceKey: q.serviceKey,
        port: typeof q.port === 'number' && q.port > 0 ? q.port : null,
      })),
    });
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export async function launchGetLogsNative(
  serviceKey: string,
  sinceSeq = 0
): Promise<LaunchLogLine[]> {
  const invoke = getTauriInvoke();
  if (!invoke) return [];
  try {
    const list = await invoke<LaunchLogLine[]>('launch_get_logs', {
      serviceKey,
      sinceSeq,
    });
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export async function launchClearLogsNative(serviceKey: string): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  try {
    await invoke<void>('launch_clear_logs', { serviceKey });
  } catch {
    // ignore
  }
}

export interface LaunchActionSpecNative {
  serviceKey: string;
  actionLabel: string;
  cwd: string;
  command: string;
  env?: Record<string, string>;
}

export interface LaunchActionResultNative {
  ok: boolean;
  exitCode: number | null;
  output: string;
  timedOut: boolean;
}

export async function launchRunActionNative(
  spec: LaunchActionSpecNative
): Promise<{ ok: boolean; result?: LaunchActionResultNative; error?: string }> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    return { ok: false, error: '当前处于网页预览模式，执行快捷动作需在桌面客户端运行' };
  }
  try {
    const result = await invoke<LaunchActionResultNative>('launch_run_action', {
      spec: {
        serviceKey: spec.serviceKey,
        actionLabel: spec.actionLabel,
        cwd: spec.cwd,
        command: spec.command,
        env: spec.env && Object.keys(spec.env).length > 0 ? spec.env : null,
      },
    });
    return { ok: result.ok, result, error: result.ok ? undefined : result.output || undefined };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export interface LaunchScannedProfileNative {
  id: string;
  label: string;
  command: string;
  port?: number | null;
}

export interface LaunchScannedServiceNative {
  name: string;
  cwd: string;
  absCwd: string;
  command: string;
  port?: number | null;
  url?: string | null;
  autoOpen: boolean;
  kind: 'frontend' | 'backend' | 'miniapp' | string;
  profiles: LaunchScannedProfileNative[];
}

export interface LaunchScannedProjectNative {
  name: string;
  rootDir: string;
  services: LaunchScannedServiceNative[];
}

export async function launchScanProjectDirNative(
  rootDir: string
): Promise<{ ok: boolean; project?: LaunchScannedProjectNative; error?: string }> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    return { ok: false, error: '当前处于网页预览模式，目录自动扫描需在桌面客户端运行' };
  }
  try {
    const project = await invoke<LaunchScannedProjectNative>('launch_scan_project_dir', {
      rootDir,
    });
    return { ok: true, project };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function launchOpenInTerminalNative(
  cwd: string
): Promise<{ ok: boolean; error?: string }> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    return { ok: false, error: '当前处于网页预览模式，请在桌面客户端中打开终端' };
  }
  try {
    await invoke<boolean>('launch_open_in_terminal', { cwd });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function launchOpenInEditorNative(
  cwd: string
): Promise<{ ok: boolean; error?: string }> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    return { ok: false, error: '当前处于网页预览模式，请在桌面客户端中打开编辑器' };
  }
  try {
    await invoke<boolean>('launch_open_in_editor', { cwd });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function launchListRunningNative(): Promise<LaunchServiceRuntimeState[]> {
  const invoke = getTauriInvoke();
  if (!invoke) return [];
  try {
    const list = await invoke<LaunchServiceRuntimeState[]>('launch_list_running');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export async function launchStopAllNative(): Promise<{ ok: boolean; stopped: number }> {
  const invoke = getTauriInvoke();
  if (!invoke) return { ok: false, stopped: 0 };
  try {
    const stopped = await invoke<number>('launch_stop_all');
    return { ok: true, stopped: Number(stopped) || 0 };
  } catch {
    return { ok: false, stopped: 0 };
  }
}

export interface LaunchGitBranchInfoNative {
  dir: string;
  branch: string | null;
  repoRoot: string | null;
  detached: boolean;
}

export interface LaunchGitBranchListNative {
  repoRoot: string;
  currentBranch: string | null;
  detached: boolean;
  dirtyCount: number;
  branches: string[];
  remoteBranches: string[];
}

export interface LaunchGitPullResultNative {
  info: LaunchGitBranchInfoNative;
  message: string;
  updated: boolean;
}

export async function launchGetGitBranchesNative(
  dirs: string[]
): Promise<Record<string, LaunchGitBranchInfoNative>> {
  const invoke = getTauriInvoke();
  const unique = Array.from(new Set(dirs.map((d) => d.trim()).filter(Boolean)));
  if (!invoke || unique.length === 0) return {};
  try {
    const list = await invoke<LaunchGitBranchInfoNative[]>('launch_get_git_branches', {
      dirs: unique,
    });
    const out: Record<string, LaunchGitBranchInfoNative> = {};
    if (Array.isArray(list)) {
      for (const item of list) {
        if (item && typeof item.dir === 'string') {
          out[item.dir] = item;
        }
      }
    }
    return out;
  } catch {
    return {};
  }
}

export async function launchListGitBranchesNative(
  dir: string
): Promise<{ ok: boolean; data?: LaunchGitBranchListNative; error?: string }> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    return { ok: false, error: '当前处于网页预览模式，切换分支需在桌面客户端运行' };
  }
  try {
    const data = await invoke<LaunchGitBranchListNative>('launch_list_git_branches', {
      dir,
    });
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function launchFetchGitRemotesNative(
  dir: string
): Promise<{ ok: boolean; data?: LaunchGitBranchListNative; error?: string }> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    return { ok: false, error: '当前处于网页预览模式，拉取远程分支需在桌面客户端运行' };
  }
  try {
    const data = await invoke<LaunchGitBranchListNative>('launch_fetch_git_remotes', {
      dir,
    });
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function launchCheckoutGitBranchNative(
  dir: string,
  branch: string,
  isRemote = false
): Promise<{ ok: boolean; info?: LaunchGitBranchInfoNative; error?: string }> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    return { ok: false, error: '当前处于网页预览模式，切换分支需在桌面客户端运行' };
  }
  try {
    const info = await invoke<LaunchGitBranchInfoNative>('launch_checkout_git_branch', {
      dir,
      branch,
      isRemote,
    });
    return { ok: true, info };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function launchPullGitBranchNative(
  dir: string
): Promise<{ ok: boolean; data?: LaunchGitPullResultNative; error?: string }> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    return { ok: false, error: '当前处于网页预览模式，拉取代码需在桌面客户端运行' };
  }
  try {
    const data = await invoke<LaunchGitPullResultNative>('launch_pull_git_branch', {
      dir,
    });
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function subscribeLaunchLogEvents(
  onBatch: (payload: LaunchLogBatchEventPayload) => void
): () => void {
  let disposed = false;
  let unlistenFn: (() => void) | null = null;
  listenTauriEvent<LaunchLogBatchEventPayload>('marklite-launch-log', (payload) => {
    if (!disposed && payload && typeof payload.serviceKey === 'string' && Array.isArray(payload.lines)) {
      onBatch(payload);
    }
  })
    .then((fn) => {
      if (disposed) fn();
      else unlistenFn = fn;
    })
    .catch(() => {});
  return () => {
    disposed = true;
    if (unlistenFn) unlistenFn();
  };
}

export function subscribeLaunchStateEvents(
  onState: (state: LaunchServiceRuntimeState) => void
): () => void {
  let disposed = false;
  let unlistenFn: (() => void) | null = null;
  listenTauriEvent<LaunchServiceRuntimeState>('marklite-launch-state', (payload) => {
    if (!disposed && payload && typeof payload.serviceKey === 'string') {
      onState(payload);
    }
  })
    .then((fn) => {
      if (disposed) fn();
      else unlistenFn = fn;
    })
    .catch(() => {});
  return () => {
    disposed = true;
    if (unlistenFn) unlistenFn();
  };
}

import type * as PdfJsTypes from 'pdfjs-dist';
import { DEFAULT_GITHUB_REPO } from '../constants/version';
import {
  getPdfRuntimeStatus,
  installPdfRuntime,
  isTauriNativeClient,
  readPdfRuntimeAssetBytes,
} from './localFileBridge';
import { parseGitHubRepo } from './updater';

export type PdfJsModule = typeof PdfJsTypes;
export type PdfDocumentProxy = PdfJsTypes.PDFDocumentProxy;

export const PDF_RUNTIME_VERSION = '6.5.438';

const LOCAL_PDFJS_VIRTUAL_ORIGIN = 'https://marklite-pdfjs.local/';
const PDFJS_CDN_BASES = [
  `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDF_RUNTIME_VERSION}`,
  `https://unpkg.com/pdfjs-dist@${PDF_RUNTIME_VERSION}`,
  'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38',
  'https://unpkg.com/pdfjs-dist@4.10.38',
];

let cachedPdfJs: PdfJsModule | null = null;
let loadingPdfJsPromise: Promise<PdfJsModule> | null = null;
let activeAssetBaseUrl = '/pdfjs/';
let githubRepoHint = DEFAULT_GITHUB_REPO;
let fetchShimInstalled = false;
let currentStatusMessage: string | null = null;
const statusListeners = new Set<(message: string | null) => void>();

function emitStatusMessage(msg: string | null): void {
  currentStatusMessage = msg;
  for (const listener of statusListeners) {
    listener(msg);
  }
}

export function getPdfRuntimeLoadMessage(): string | null {
  return currentStatusMessage;
}

export function subscribePdfRuntimeState(
  listener: (message: string | null) => void
): () => void {
  statusListeners.add(listener);
  listener(currentStatusMessage);
  return () => {
    statusListeners.delete(listener);
  };
}

export function setPdfRuntimeRepoHint(rawRepo: string): void {
  const parsed = parseGitHubRepo(rawRepo);
  githubRepoHint = parsed?.slug || DEFAULT_GITHUB_REPO;
}

function guessAssetMimeType(relPath: string): string {
  const lower = relPath.toLowerCase();
  if (lower.endsWith('.wasm')) return 'application/wasm';
  if (lower.endsWith('.mjs') || lower.endsWith('.js')) {
    return 'application/javascript; charset=utf-8';
  }
  if (lower.endsWith('.bcmap')) return 'application/octet-stream';
  if (lower.endsWith('.ttf')) return 'font/ttf';
  if (lower.endsWith('.otf')) return 'font/otf';
  if (lower.endsWith('.pfb') || lower.endsWith('.cff')) return 'application/octet-stream';
  return 'application/octet-stream';
}

function ensureLocalPdfJsFetchShim(): void {
  if (fetchShimInstalled || typeof window === 'undefined') return;
  fetchShimInstalled = true;
  const nativeFetch = window.fetch.bind(window);
  window.fetch = async (
    input: RequestInfo | URL,
    init?: RequestInit
  ): Promise<Response> => {
    const rawUrl =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    if (rawUrl.startsWith(LOCAL_PDFJS_VIRTUAL_ORIGIN)) {
      const relPath = rawUrl
        .slice(LOCAL_PDFJS_VIRTUAL_ORIGIN.length)
        .split('?')[0]
        .replace(/^\/+/, '');
      try {
        const bytes = await readPdfRuntimeAssetBytes(relPath);
        return new Response(bytes.slice().buffer, {
          status: 200,
          headers: {
            'Content-Type': guessAssetMimeType(relPath),
          },
        });
      } catch {
        return new Response(null, { status: 404, statusText: 'Not Found' });
      }
    }
    return nativeFetch(input, init);
  };
}

async function importPdfJsFromBytes(
  mainBytes: Uint8Array,
  workerBytes: Uint8Array,
  assetBaseUrl: string
): Promise<PdfJsModule> {
  const mainBlob = new Blob([mainBytes.slice().buffer], {
    type: 'text/javascript; charset=utf-8',
  });
  const workerBlob = new Blob([workerBytes.slice().buffer], {
    type: 'text/javascript; charset=utf-8',
  });
  const mainUrl = URL.createObjectURL(mainBlob);
  const workerUrl = URL.createObjectURL(workerBlob);
  try {
    const mod = (await import(/* @vite-ignore */ mainUrl)) as PdfJsModule;
    if (mod.GlobalWorkerOptions) {
      mod.GlobalWorkerOptions.workerSrc = workerUrl;
    }
    activeAssetBaseUrl = assetBaseUrl.endsWith('/')
      ? assetBaseUrl
      : `${assetBaseUrl}/`;
    return mod;
  } finally {
    URL.revokeObjectURL(mainUrl);
  }
}

async function loadFromSameOriginWebServer(): Promise<PdfJsModule> {
  const baseUrl =
    (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || '/';
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const pdfJsBase = `${normalizedBase}pdfjs/`;
  const mainUrl = `${pdfJsBase}build/pdf.min.mjs`;
  const workerUrl = `${pdfJsBase}build/pdf.worker.min.mjs`;

  // Probe main script first so missing /pdfjs/ cleanly falls back to CDN without unhandled module error
  const probe = await fetch(mainUrl, { method: 'HEAD' });
  if (!probe.ok || (probe.headers.get('content-type') || '').includes('text/html')) {
    throw new Error(`Local /pdfjs/ unavailable (${probe.status})`);
  }

  const mod = (await import(/* @vite-ignore */ mainUrl)) as PdfJsModule;
  if (mod.GlobalWorkerOptions) {
    mod.GlobalWorkerOptions.workerSrc = workerUrl;
  }
  activeAssetBaseUrl = pdfJsBase;
  return mod;
}

async function loadFromDesktopRuntime(): Promise<PdfJsModule> {
  const status = await getPdfRuntimeStatus();
  if (!status?.installed) {
    emitStatusMessage(
      '首次打开 PDF，正在按需下载阅读扩展（约 2 MB，后续可离线秒开）...'
    );
    await installPdfRuntime(githubRepoHint);
  }
  emitStatusMessage('正在加载本地 PDF 阅读引擎...');
  ensureLocalPdfJsFetchShim();
  const [mainBytes, workerBytes] = await Promise.all([
    readPdfRuntimeAssetBytes('build/pdf.min.mjs'),
    readPdfRuntimeAssetBytes('build/pdf.worker.min.mjs'),
  ]);
  return await importPdfJsFromBytes(
    mainBytes,
    workerBytes,
    LOCAL_PDFJS_VIRTUAL_ORIGIN
  );
}

async function loadFromBrowserCdn(): Promise<PdfJsModule> {
  emitStatusMessage('正在按需加载 PDF 在线阅读引擎...');
  let lastError: unknown = null;
  for (const base of PDFJS_CDN_BASES) {
    try {
      const [mainRes, workerRes] = await Promise.all([
        fetch(`${base}/build/pdf.min.mjs`),
        fetch(`${base}/build/pdf.worker.min.mjs`),
      ]);
      if (!mainRes.ok || !workerRes.ok) {
        throw new Error(`HTTP ${mainRes.status}/${workerRes.status}`);
      }
      const [mainBuf, workerBuf] = await Promise.all([
        mainRes.arrayBuffer(),
        workerRes.arrayBuffer(),
      ]);
      return await importPdfJsFromBytes(
        new Uint8Array(mainBuf),
        new Uint8Array(workerBuf),
        `${base}/`
      );
    } catch (err) {
      lastError = err;
    }
  }
  throw new Error(
    `无法在线加载 PDF 引擎，请检查网络连接${
      lastError instanceof Error ? `（${lastError.message}）` : ''
    }`
  );
}

/**
 * Lazily downloads (when needed) and initializes the PDF.js runtime without bundling
 * any pdfjs assets into the < 2MB core application installer.
 */
export async function getPdfJs(): Promise<PdfJsModule> {
  if (cachedPdfJs) return cachedPdfJs;
  if (loadingPdfJsPromise) return loadingPdfJsPromise;

  loadingPdfJsPromise = (async () => {
    try {
      let mod: PdfJsModule;
      if (isTauriNativeClient() && !(typeof import.meta !== 'undefined' && import.meta.env?.DEV)) {
        mod = await loadFromDesktopRuntime();
      } else {
        try {
          mod = await loadFromSameOriginWebServer();
        } catch {
          mod = await loadFromBrowserCdn();
        }
      }
      cachedPdfJs = mod;
      return mod;
    } finally {
      emitStatusMessage(null);
      loadingPdfJsPromise = null;
    }
  })();

  return loadingPdfJsPromise;
}

function resolvePdfAssetBaseUrl(subPath: string): string {
  const cleanSub = subPath.replace(/^\/+|\/+$/g, '');
  if (activeAssetBaseUrl.startsWith('http://') || activeAssetBaseUrl.startsWith('https://')) {
    return `${activeAssetBaseUrl}${cleanSub}/`;
  }
  if (typeof window !== 'undefined' && window.location?.href) {
    try {
      const cleanBase = activeAssetBaseUrl.replace(/^\/+/, '');
      const url = new URL(`${cleanBase}${cleanSub}/`, window.location.href).href;
      return url.endsWith('/') ? url : `${url}/`;
    } catch {
      // Fallback below
    }
  }
  return `${activeAssetBaseUrl}${cleanSub}/`;
}

/**
 * Opens a PDF document from a Uint8Array copy so caller-owned buffers are never detached.
 * Configures local/on-demand WASM decoders, CJK CMaps, and standard fonts.
 */
export async function openPdfDocument(bytes: Uint8Array): Promise<PdfDocumentProxy> {
  const pdfjs = await getPdfJs();
  const task = pdfjs.getDocument({
    data: bytes.slice(),
    wasmUrl: resolvePdfAssetBaseUrl('wasm'),
    cMapUrl: resolvePdfAssetBaseUrl('cmaps'),
    cMapPacked: true,
    standardFontDataUrl: resolvePdfAssetBaseUrl('standard_fonts'),
    useWorkerFetch: false,
  });
  return await task.promise;
}

export interface ExtractedPdfContent {
  pageCount: number;
  plainText: string;
  markdown: string;
  wordHtml: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Extracts readable paragraph text from a PDF for search indexing and Markdown/Word conversion.
 */
export async function extractPdfContent(
  bytes: Uint8Array,
  title: string = 'PDF 文档'
): Promise<ExtractedPdfContent> {
  const pdf = await openPdfDocument(bytes);
  const pageCount = pdf.numPages;
  const pageTexts: string[] = [];
  const mdSections: string[] = [`# ${title}\n`];
  const htmlSections: string[] = [`<h1>${escapeHtml(title)}</h1>`];

  try {
    for (let pageNum = 1; pageNum <= pageCount; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();
      const lines: string[] = [];
      let currentLine = '';
      let lastY: number | null = null;

      for (const rawItem of textContent.items) {
        if (!('str' in rawItem)) continue;
        const item = rawItem as { str: string; transform?: number[]; hasEOL?: boolean };
        const y = Array.isArray(item.transform) ? item.transform[5] : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
          if (currentLine.trim()) lines.push(currentLine.trim());
          currentLine = item.str;
        } else {
          if (currentLine && item.str && !currentLine.endsWith(' ') && !item.str.startsWith(' ')) {
            const prevChar = currentLine[currentLine.length - 1];
            const nextChar = item.str[0];
            if (/[A-Za-z0-9]/.test(prevChar) && /[A-Za-z0-9]/.test(nextChar)) {
              currentLine += ' ';
            }
          }
          currentLine += item.str;
        }
        lastY = y;
        if (item.hasEOL) {
          if (currentLine.trim()) lines.push(currentLine.trim());
          currentLine = '';
          lastY = null;
        }
      }
      if (currentLine.trim()) lines.push(currentLine.trim());

      const pageBody = lines.join('\n');
      pageTexts.push(pageBody);

      if (pageCount > 1) {
        mdSections.push(`## 第 ${pageNum} 页\n`);
        htmlSections.push(`<h2>第 ${pageNum} 页</h2>`);
      }
      if (lines.length > 0) {
        mdSections.push(lines.join('\n\n') + '\n');
        for (const line of lines) {
          htmlSections.push(`<p>${escapeHtml(line)}</p>`);
        }
      }
    }
  } finally {
    await pdf.loadingTask.destroy();
  }

  return {
    pageCount,
    plainText: pageTexts.filter(Boolean).join('\n\n'),
    markdown: mdSections.join('\n').trim() + '\n',
    wordHtml: htmlSections.join('\n'),
  };
}

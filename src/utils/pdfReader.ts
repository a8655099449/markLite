import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

export type PdfJsModule = typeof import('pdfjs-dist');
export type PdfDocumentProxy = import('pdfjs-dist').PDFDocumentProxy;

let cachedPdfJs: PdfJsModule | null = null;

/**
 * Lazily loads pdfjs-dist and configures its Web Worker once.
 */
export async function getPdfJs(): Promise<PdfJsModule> {
  if (cachedPdfJs) return cachedPdfJs;
  const mod = await import('pdfjs-dist');
  if (mod.GlobalWorkerOptions && !mod.GlobalWorkerOptions.workerSrc) {
    mod.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  }
  cachedPdfJs = mod;
  return mod;
}

function resolvePdfAssetBaseUrl(subPath: string): string {
  if (typeof window !== 'undefined' && window.location?.href) {
    try {
      const url = new URL(`pdfjs/${subPath}/`, window.location.href).href;
      return url.endsWith('/') ? url : `${url}/`;
    } catch {
      // Fallback below
    }
  }
  return `/pdfjs/${subPath}/`;
}

/**
 * Opens a PDF document from a Uint8Array copy so caller-owned buffers are never detached.
 * Configures local WASM decoders (JBIG2 / JPX / QCMS), CJK CMaps, and standard fonts
 * so scanned Chinese contracts and archival PDFs render faithfully offline.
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
            // Add subtle space between Latin tokens on the same line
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

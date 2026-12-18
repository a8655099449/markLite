import type { DocKind, MarkdownDocument } from '../types/editor';

export const IMAGE_FILE_EXTENSIONS = [
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif',
  'bmp',
  'svg',
  'ico',
  'avif',
] as const;

const IMAGE_EXT_REGEX = /\.(png|jpe?g|webp|gif|bmp|svg|ico|avif)$/i;
const DOC_EXT_REGEX = /\.(md|markdown|txt|docx|pdf|png|jpe?g|webp|gif|bmp|svg|ico|avif)$/i;

export function isImageFileName(nameOrPath?: string): boolean {
  if (!nameOrPath) return false;
  return IMAGE_EXT_REGEX.test(nameOrPath.trim());
}

export function getMimeTypeFromImageName(nameOrPath?: string): string {
  const lower = (nameOrPath || '').trim().toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.ico')) return 'image/x-icon';
  if (lower.endsWith('.avif')) return 'image/avif';
  return 'image/png';
}

/**
 * Infers document kind from a file name or path extension.
 */
export function detectDocKindFromName(nameOrPath?: string): DocKind {
  if (!nameOrPath) return 'markdown';
  const lower = nameOrPath.trim().toLowerCase();
  if (lower.endsWith('.docx')) return 'docx';
  if (lower.endsWith('.pdf')) return 'pdf';
  if (IMAGE_EXT_REGEX.test(lower)) return 'image';
  return 'markdown';
}

/**
 * Resolves the effective DocKind for an opened document tab.
 */
export function getDocumentKind(
  doc?: Pick<MarkdownDocument, 'docKind' | 'filePath' | 'title'> | null
): DocKind {
  if (!doc) return 'markdown';
  if (
    doc.docKind === 'docx' ||
    doc.docKind === 'pdf' ||
    doc.docKind === 'image' ||
    doc.docKind === 'markdown'
  ) {
    return doc.docKind;
  }
  return detectDocKindFromName(doc.filePath || doc.title);
}

/**
 * Strips known document extensions to produce a clean tab title.
 */
export function stripDocExtension(fileName: string): string {
  return fileName.replace(DOC_EXT_REGEX, '') || '无标题';
}

/**
 * Returns true if the file name has a supported document or image extension.
 */
export function isSupportedDocFileName(fileName: string): boolean {
  return DOC_EXT_REGEX.test(fileName);
}

import type { DocKind, MarkdownDocument } from '../types/editor';

export const IMAGE_FILE_EXTENSIONS = [
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif',
  'bmp',
  'svg',
  'svgz',
  'ico',
  'avif',
] as const;

const IMAGE_EXT_REGEX = /\.(png|jpe?g|webp|gif|bmp|svgz?|ico|avif)$/i;
const SHEET_EXT_REGEX = /\.(xlsx|csv|tsv)$/i;
const STRUCTURED_TEXT_EXT_REGEX = /\.(json|ya?ml|toml|ini|log)$/i;
const APP_PACKAGE_EXT_REGEX = /\.(ipa|apk)$/i;
const TODO_EXT_REGEX = /\.todo$/i;
const DIARY_EXT_REGEX = /\.diary$/i;
const DAILY_EXT_REGEX = /\.daily$/i;
const LAUNCH_EXT_REGEX = /\.launch$/i;
const DXF_EXT_REGEX = /\.dxf$/i;
const HAR_EXT_REGEX = /\.har$/i;
const DOC_EXT_REGEX =
  /\.(md|markdown|txt|json|ya?ml|toml|ini|log|todo|diary|daily|launch|dxf|har|docx|xlsx|csv|tsv|epub|pdf|ipa|apk|png|jpe?g|webp|gif|bmp|svgz?|ico|avif)$/i;

export function isImageFileName(nameOrPath?: string): boolean {
  if (!nameOrPath) return false;
  return IMAGE_EXT_REGEX.test(nameOrPath.trim());
}

export function isSheetFileName(nameOrPath?: string): boolean {
  if (!nameOrPath) return false;
  return SHEET_EXT_REGEX.test(nameOrPath.trim());
}

export function isStructuredTextFileName(nameOrPath?: string): boolean {
  if (!nameOrPath) return false;
  return STRUCTURED_TEXT_EXT_REGEX.test(nameOrPath.trim());
}

export function isJsonFileName(nameOrPath?: string): boolean {
  if (!nameOrPath) return false;
  return /\.json$/i.test(nameOrPath.trim());
}

export function isLogFileName(nameOrPath?: string): boolean {
  if (!nameOrPath) return false;
  return /\.log$/i.test(nameOrPath.trim());
}

export function isZipBundleFileName(nameOrPath?: string): boolean {
  if (!nameOrPath) return false;
  return /\.zip$/i.test(nameOrPath.trim());
}

export function isAppPackageFileName(nameOrPath?: string): boolean {
  if (!nameOrPath) return false;
  return APP_PACKAGE_EXT_REGEX.test(nameOrPath.trim());
}

export function isTodoFileName(nameOrPath?: string): boolean {
  if (!nameOrPath) return false;
  return TODO_EXT_REGEX.test(nameOrPath.trim());
}

export function isDiaryFileName(nameOrPath?: string): boolean {
  if (!nameOrPath) return false;
  return DIARY_EXT_REGEX.test(nameOrPath.trim());
}

export function isDailyFileName(nameOrPath?: string): boolean {
  if (!nameOrPath) return false;
  return DAILY_EXT_REGEX.test(nameOrPath.trim());
}

export function isLaunchFileName(nameOrPath?: string): boolean {
  if (!nameOrPath) return false;
  return LAUNCH_EXT_REGEX.test(nameOrPath.trim());
}

export function isDxfFileName(nameOrPath?: string): boolean {
  if (!nameOrPath) return false;
  return DXF_EXT_REGEX.test(nameOrPath.trim());
}

export function isHarFileName(nameOrPath?: string): boolean {
  if (!nameOrPath) return false;
  return HAR_EXT_REGEX.test(nameOrPath.trim());
}

export function getStructuredLanguageLabel(nameOrPath?: string): string | null {
  const lower = (nameOrPath || '').trim().toLowerCase();
  if (lower.endsWith('.json')) return 'JSON';
  if (lower.endsWith('.yaml') || lower.endsWith('.yml')) return 'YAML';
  if (lower.endsWith('.toml')) return 'TOML';
  if (lower.endsWith('.ini')) return 'INI';
  if (lower.endsWith('.log')) return 'LOG';
  return null;
}

export function getMimeTypeFromImageName(nameOrPath?: string): string {
  const lower = (nameOrPath || '').trim().toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  if (lower.endsWith('.svg') || lower.endsWith('.svgz')) return 'image/svg+xml';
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
  if (lower.endsWith('.epub')) return 'epub';
  if (lower.endsWith('.todo')) return 'todo';
  if (lower.endsWith('.diary')) return 'diary';
  if (lower.endsWith('.daily')) return 'daily';
  if (lower.endsWith('.launch')) return 'launch';
  if (lower.endsWith('.dxf')) return 'dxf';
  if (lower.endsWith('.har')) return 'har';
  if (APP_PACKAGE_EXT_REGEX.test(lower)) return 'app';
  if (SHEET_EXT_REGEX.test(lower)) return 'sheet';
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
    doc.docKind === 'sheet' ||
    doc.docKind === 'epub' ||
    doc.docKind === 'app' ||
    doc.docKind === 'todo' ||
    doc.docKind === 'diary' ||
    doc.docKind === 'daily' ||
    doc.docKind === 'launch' ||
    doc.docKind === 'dxf' ||
    doc.docKind === 'har' ||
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
  // Keep extension on structured config/log files only when stripping would be ambiguous?
  // Follow existing MarkLite convention: strip known extensions cleanly.
  return fileName.replace(DOC_EXT_REGEX, '') || '无标题';
}

/**
 * Returns true if the file name has a supported document, spreadsheet, book, config, or image extension.
 */
export function isSupportedDocFileName(fileName: string): boolean {
  return DOC_EXT_REGEX.test(fileName);
}

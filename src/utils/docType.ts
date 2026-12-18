import type { DocKind, MarkdownDocument } from '../types/editor';

/**
 * Infers document kind from a file name or path extension.
 */
export function detectDocKindFromName(nameOrPath?: string): DocKind {
  if (!nameOrPath) return 'markdown';
  const lower = nameOrPath.trim().toLowerCase();
  if (lower.endsWith('.docx')) return 'docx';
  if (lower.endsWith('.pdf')) return 'pdf';
  return 'markdown';
}

/**
 * Resolves the effective DocKind for an opened document tab.
 */
export function getDocumentKind(
  doc?: Pick<MarkdownDocument, 'docKind' | 'filePath' | 'title'> | null
): DocKind {
  if (!doc) return 'markdown';
  if (doc.docKind === 'docx' || doc.docKind === 'pdf' || doc.docKind === 'markdown') {
    return doc.docKind;
  }
  return detectDocKindFromName(doc.filePath || doc.title);
}

/**
 * Strips known document extensions to produce a clean tab title.
 */
export function stripDocExtension(fileName: string): string {
  return fileName.replace(/\.(md|markdown|txt|docx|pdf)$/i, '') || '无标题';
}

/**
 * Returns true if the file name has a supported document extension.
 */
export function isSupportedDocFileName(fileName: string): boolean {
  return /\.(md|markdown|txt|docx|pdf)$/i.test(fileName);
}

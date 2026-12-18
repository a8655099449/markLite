import { strToU8, unzipSync, zipSync } from 'fflate';
import type { MarkdownDocument } from '../types/editor';
import { getDocumentKind, getMimeTypeFromImageName, stripDocExtension } from './docType';
import { extractImageSources, resolveRelativeMarkdownPath } from './markdown';

export interface BacklinkReference {
  sourceDocId?: string;
  sourceFilePath?: string;
  sourceTitle: string;
  line: number;
  snippet: string;
  kind: 'wikilink' | 'markdown-link' | 'mention';
}

export interface ScannableNoteSource {
  docId?: string;
  filePath?: string;
  title: string;
  content: string;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Scans open tabs and workspace Markdown notes to discover Obsidian-style `[[WikiLink]]` backlinks,
 * relative Markdown links `[text](./target.md)`, and unlinked plain-text title mentions.
 */
export function computeBacklinksForDocument(
  targetDoc: Pick<MarkdownDocument, 'id' | 'title' | 'filePath'>,
  sources: ScannableNoteSource[]
): BacklinkReference[] {
  const targetTitle = (targetDoc.title || '').trim();
  const targetStem = targetDoc.filePath
    ? stripDocExtension(targetDoc.filePath.split(/[\\/]/).pop() || '').trim()
    : targetTitle;

  const aliases = Array.from(
    new Set([targetTitle, targetStem].map((s) => s.trim()).filter((s) => s.length >= 2))
  );
  if (aliases.length === 0 && !targetDoc.filePath) return [];

  const normTargetPath = targetDoc.filePath
    ? targetDoc.filePath.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase()
    : '';

  const wikiRegexes = aliases.map(
    (alias) =>
      new RegExp(
        `\\[\\[\\s*(?:[^\\]|#]*\\/)?${escapeRegExp(alias)}(?:\\.md)?(?:#[^\\]|]*)?(?:\\|[^\\]]*)?\\s*\\]\\]`,
        'i'
      )
  );
  const mdLinkRegex = /\[[^\]]*\]\(([^)\s]+)\)/g;
  const mentionRegexes = aliases
    .filter((a) => a.length >= 2)
    .map((alias) => new RegExp(escapeRegExp(alias), 'i'));

  const results: BacklinkReference[] = [];
  const seenKeys = new Set<string>();

  for (const src of sources) {
    if (src.docId && src.docId === targetDoc.id) continue;
    if (
      normTargetPath &&
      src.filePath &&
      src.filePath.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase() === normTargetPath
    ) {
      continue;
    }

    const lines = src.content.replace(/\r\n/g, '\n').split('\n');
    let perDocHits = 0;

    for (let idx = 0; idx < lines.length; idx++) {
      if (perDocHits >= 8 || results.length >= 80) break;
      const rawLine = lines[idx];
      const trimmedLine = rawLine.trim();
      if (!trimmedLine) continue;

      let matchedKind: BacklinkReference['kind'] | null = null;

      // 1. Check [[WikiLink]]
      for (const re of wikiRegexes) {
        if (re.test(rawLine)) {
          matchedKind = 'wikilink';
          break;
        }
      }

      // 2. Check relative Markdown link [label](./path.md)
      if (!matchedKind && rawLine.includes('](')) {
        mdLinkRegex.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = mdLinkRegex.exec(rawLine)) !== null) {
          const href = m[1].split('#')[0].split('?')[0].trim();
          if (!href || /^[a-zA-Z]+:/.test(href)) continue;
          const decodedHref = decodeURIComponent(href);
          if (normTargetPath && src.filePath) {
            const resolved = resolveRelativeMarkdownPath(src.filePath, decodedHref);
            if (
              resolved &&
              resolved.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase() === normTargetPath
            ) {
              matchedKind = 'markdown-link';
              break;
            }
          }
          const hrefStem = stripDocExtension(decodedHref.split('/').pop() || '');
          if (
            aliases.some((a) => a.toLowerCase() === hrefStem.toLowerCase())
          ) {
            matchedKind = 'markdown-link';
            break;
          }
        }
      }

      // 3. Check unlinked mention
      if (!matchedKind) {
        for (const re of mentionRegexes) {
          if (re.test(rawLine)) {
            matchedKind = 'mention';
            break;
          }
        }
      }

      if (matchedKind) {
        const dedupeKey = `${src.docId || src.filePath || src.title}:${idx + 1}`;
        if (seenKeys.has(dedupeKey)) continue;
        seenKeys.add(dedupeKey);
        perDocHits += 1;
        results.push({
          sourceDocId: src.docId,
          sourceFilePath: src.filePath,
          sourceTitle: src.title || '无标题',
          line: idx + 1,
          snippet: trimmedLine.length > 110 ? `${trimmedLine.slice(0, 110)}…` : trimmedLine,
          kind: matchedKind,
        });
      }
    }
  }

  // Sort direct links (`wikilink`, `markdown-link`) ahead of unlinked `mention`s
  const rank: Record<BacklinkReference['kind'], number> = {
    wikilink: 0,
    'markdown-link': 1,
    mention: 2,
  };
  results.sort((a, b) => rank[a.kind] - rank[b.kind]);
  return results;
}

function dataUrlToBytes(dataUrl: string): { bytes: Uint8Array; ext: string } | null {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return null;
  const header = dataUrl.slice(0, commaIdx).toLowerCase();
  const b64 = dataUrl.slice(commaIdx + 1);
  const ext = header.includes('image/jpeg')
    ? 'jpg'
    : header.includes('image/webp')
      ? 'webp'
      : header.includes('image/gif')
        ? 'gif'
        : header.includes('image/svg')
          ? 'svg'
          : 'png';
  try {
    if (typeof atob === 'function') {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return { bytes, ext };
    }
    return { bytes: new Uint8Array(Buffer.from(b64, 'base64')), ext };
  } catch {
    return null;
  }
}

function sanitizeFileSegment(raw: string, fallback: string): string {
  const clean = raw.trim().replace(/[\\/:*?"<>|]/g, '_');
  return clean || fallback;
}

/**
 * Bundles one or more Markdown documents together with all referenced `asset://` and
 * cached local relative images into a portable `.zip` knowledge archive!
 */
export function buildMarkdownBundleZip(params: {
  docs: MarkdownDocument[];
  imageAssets: Record<string, string>;
}): Uint8Array {
  const entries: Record<string, Uint8Array> = {};
  const usedDocNames = new Set<string>();

  for (const doc of params.docs) {
    if (getDocumentKind(doc) !== 'markdown') continue;

    let baseStem = sanitizeFileSegment(doc.title || '无标题', '无标题');
    let fileName = /\.(md|markdown|txt|json|ya?ml|toml|ini|log)$/i.test(baseStem)
      ? baseStem
      : `${baseStem}.md`;
    let dup = 2;
    while (usedDocNames.has(fileName.toLowerCase())) {
      fileName = `${baseStem}-${dup}.md`;
      dup += 1;
    }
    usedDocNames.add(fileName.toLowerCase());

    let markdown = doc.content;
    const sources = extractImageSources(markdown);

    for (const rawSrc of sources) {
      const trimmed = rawSrc.trim();
      if (!trimmed || /^https?:\/\//i.test(trimmed)) continue;

      if (trimmed.startsWith('asset://')) {
        const assetId = trimmed.slice('asset://'.length);
        const dataUrl = params.imageAssets[assetId];
        const parsed = dataUrl ? dataUrlToBytes(dataUrl) : null;
        if (parsed) {
          const relImgPath = `images/${sanitizeFileSegment(assetId, 'img')}.${parsed.ext}`;
          entries[relImgPath] = parsed.bytes;
          markdown = markdown.split(trimmed).join(relImgPath);
        }
        continue;
      }

      if (trimmed.startsWith('data:image/')) {
        const parsed = dataUrlToBytes(trimmed);
        if (parsed) {
          const relImgPath = `images/inline-${Object.keys(entries).length + 1}.${parsed.ext}`;
          entries[relImgPath] = parsed.bytes;
          markdown = markdown.split(trimmed).join(relImgPath);
        }
        continue;
      }

      const cacheKey = doc.filePath ? `${doc.filePath}::${trimmed}` : trimmed;
      const dataUrl = params.imageAssets[cacheKey] || params.imageAssets[trimmed];
      const parsed = dataUrl ? dataUrlToBytes(dataUrl) : null;
      if (parsed) {
        const cleanBase = sanitizeFileSegment(
          trimmed.split(/[\\/]/).pop() || `image.${parsed.ext}`,
          `image.${parsed.ext}`
        );
        const relImgPath = `images/${cleanBase}`;
        entries[relImgPath] = parsed.bytes;
        if (trimmed !== relImgPath) {
          markdown = markdown.split(trimmed).join(relImgPath);
        }
      }
    }

    entries[fileName] = strToU8(markdown);
  }

  return zipSync(entries, { level: 6 });
}

/**
 * Extracts a `.zip` archive into an array of in-memory `File` objects preserving relative paths
 * (`webkitRelativePath`), allowing `.zip` Obsidian vaults / knowledge bundles to mount directly as
 * a virtual workspace folder in both Desktop and Web / AI Studio Compatibility Mode!
 */
export function extractFilesFromZipArchive(
  zipBytes: Uint8Array,
  archiveFileName: string = '知识库归档.zip'
): { folderName: string; files: File[] } {
  const folderName = archiveFileName.replace(/\.zip$/i, '').trim() || '知识库归档';
  const rawEntries = unzipSync(zipBytes);
  const paths = Object.keys(rawEntries).filter(
    (p) =>
      !p.endsWith('/') &&
      !p.startsWith('__MACOSX/') &&
      !p.split('/').some((seg) => seg === '.DS_Store')
  );

  // Detect if all entries share a single top-level root folder inside the zip
  let commonRoot = '';
  if (paths.length > 0 && paths.every((p) => p.includes('/'))) {
    const firstRoot = paths[0].slice(0, paths[0].indexOf('/'));
    if (firstRoot && paths.every((p) => p.startsWith(`${firstRoot}/`))) {
      commonRoot = firstRoot;
    }
  }

  const effectiveFolderName = commonRoot || folderName;
  const files: File[] = [];

  for (const rawPath of paths) {
    const bytes = rawEntries[rawPath];
    if (!bytes) continue;
    const cleanPath = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
    const innerRel = commonRoot ? cleanPath.slice(commonRoot.length + 1) : cleanPath;
    if (!innerRel) continue;
    const baseName = innerRel.split('/').pop() || innerRel;
    const mime = /\.(png|jpe?g|webp|gif|bmp|svg|ico|avif)$/i.test(baseName)
      ? getMimeTypeFromImageName(baseName)
      : 'application/octet-stream';
    const file = new File([bytes.slice().buffer], baseName, { type: mime });
    Object.defineProperty(file, 'webkitRelativePath', {
      value: `${effectiveFolderName}/${innerRel}`,
      configurable: true,
    });
    files.push(file);
  }

  return { folderName: effectiveFolderName, files };
}

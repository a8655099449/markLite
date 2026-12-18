import { strFromU8, strToU8, unzipSync, zipSync, type AsyncZippable } from 'fflate';
import { wordHtmlToMarkdown } from './docxCodec';
import { getMimeTypeFromImageName } from './docType';
import {
  escapeXml,
  findChild,
  findDescendants,
  getAttr,
  getTextContent,
  isXmlNode,
  parseXml,
  type MiniXmlNode,
} from './xmlMini';

export interface EpubChapter {
  id: string;
  title: string;
  href: string;
  html: string;
  plainText: string;
}

export interface ParsedEpubBook {
  title: string;
  author: string;
  language: string;
  description?: string;
  chapters: EpubChapter[];
}

export interface EpubExportChapterInput {
  title: string;
  htmlContent: string;
}

function normalizeZipPath(baseDir: string, relHref: string): string {
  const cleanHref = decodeURIComponent(relHref.split('#')[0].split('?')[0]).replace(/\\/g, '/');
  const combined = cleanHref.startsWith('/')
    ? cleanHref.slice(1)
    : baseDir
      ? `${baseDir}/${cleanHref}`
      : cleanHref;
  const segments: string[] = [];
  for (const part of combined.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (segments.length > 0) segments.pop();
      continue;
    }
    segments.push(part);
  }
  return segments.join('/');
}

function getDirName(filePath: string): string {
  const idx = filePath.lastIndexOf('/');
  return idx === -1 ? '' : filePath.slice(0, idx);
}

function findZipEntry(
  entries: Record<string, Uint8Array>,
  targetPath: string
): Uint8Array | undefined {
  const clean = targetPath.replace(/^\/+/, '');
  if (entries[clean]) return entries[clean];
  const lower = clean.toLowerCase();
  for (const [k, v] of Object.entries(entries)) {
    if (k.toLowerCase() === lower) return v;
  }
  return undefined;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  if (typeof btoa === 'function') {
    return btoa(binary);
  }
  return Buffer.from(bytes).toString('base64');
}

function base64ToUint8(b64: string): Uint8Array {
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

const ALLOWED_CHAPTER_TAGS = new Set([
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'div',
  'section',
  'article',
  'blockquote',
  'pre',
  'code',
  'ul',
  'ol',
  'li',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'del',
  'mark',
  'sup',
  'sub',
  'br',
  'hr',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'img',
  'figure',
  'figcaption',
  'a',
  'span',
]);

const SKIPPED_CHAPTER_TAGS = new Set(['script', 'style', 'head', 'title', 'meta', 'link', 'svg']);
const VOID_HTML_TAGS = new Set(['br', 'hr', 'img']);

function sanitizeChapterNode(
  node: MiniXmlNode,
  chapterDir: string,
  entries: Record<string, Uint8Array>,
  mediaTypesByPath: Map<string, string>
): string {
  let out = '';
  for (const child of node.children) {
    if (!isXmlNode(child)) {
      out += escapeXml(child);
      continue;
    }
    const rawTag = child.tag.includes(':')
      ? child.tag.slice(child.tag.indexOf(':') + 1)
      : child.tag;
    const tag = rawTag.toLowerCase();

    if (SKIPPED_CHAPTER_TAGS.has(tag)) {
      continue;
    }

    if (tag === 'image') {
      // SVG <image xlink:href="..."> fallback inside EPUB cover pages
      const href = getAttr(child, 'href');
      if (href) {
        const resolvedPath = normalizeZipPath(chapterDir, href);
        const imgBytes = findZipEntry(entries, resolvedPath);
        if (imgBytes) {
          const mime =
            mediaTypesByPath.get(resolvedPath.toLowerCase()) ||
            getMimeTypeFromImageName(resolvedPath);
          const dataUrl = `data:${mime};base64,${uint8ToBase64(imgBytes)}`;
          out += `<img src="${dataUrl}" alt="" referrerpolicy="no-referrer" />`;
        }
      }
      continue;
    }

    if (!ALLOWED_CHAPTER_TAGS.has(tag)) {
      out += sanitizeChapterNode(child, chapterDir, entries, mediaTypesByPath);
      continue;
    }

    if (tag === 'img') {
      const rawSrc = getAttr(child, 'src') || '';
      const alt = escapeXml(getAttr(child, 'alt') || '');
      let finalSrc = '';
      if (rawSrc.startsWith('data:image/')) {
        finalSrc = rawSrc;
      } else if (rawSrc && !/^[a-zA-Z]+:/.test(rawSrc)) {
        const resolvedPath = normalizeZipPath(chapterDir, rawSrc);
        const imgBytes = findZipEntry(entries, resolvedPath);
        if (imgBytes) {
          const mime =
            mediaTypesByPath.get(resolvedPath.toLowerCase()) ||
            getMimeTypeFromImageName(resolvedPath);
          finalSrc = `data:${mime};base64,${uint8ToBase64(imgBytes)}`;
        }
      }
      if (finalSrc) {
        out += `<img src="${escapeXml(finalSrc)}" alt="${alt}" referrerpolicy="no-referrer" />`;
      }
      continue;
    }

    if (tag === 'a') {
      const rawHref = (getAttr(child, 'href') || '').trim();
      const inner = sanitizeChapterNode(child, chapterDir, entries, mediaTypesByPath);
      if (/^https?:\/\//i.test(rawHref)) {
        out += `<a href="${escapeXml(rawHref)}" target="_blank" rel="noopener noreferrer">${inner}</a>`;
      } else {
        out += inner;
      }
      continue;
    }

    if (VOID_HTML_TAGS.has(tag)) {
      out += `<${tag} />`;
      continue;
    }

    const inner = sanitizeChapterNode(child, chapterDir, entries, mediaTypesByPath);
    out += `<${tag}>${inner}</${tag}>`;
  }
  return out;
}

/**
 * Parses a standards-compliant `.epub` archive (EPUB 2 & EPUB 3) into sanitized chapters,
 * metadata, reading order, and embedded base64 images.
 */
export function parseEpubBytes(bytes: Uint8Array, fallbackTitle: string = '电子书'): ParsedEpubBook {
  const entries = unzipSync(bytes);

  // 1. Locate OPF package path from META-INF/container.xml
  let opfPath = '';
  const containerBytes = findZipEntry(entries, 'META-INF/container.xml');
  if (containerBytes) {
    const containerXml = parseXml(strFromU8(containerBytes));
    const rootfile = findDescendants(containerXml, 'rootfile')[0];
    opfPath = getAttr(rootfile, 'full-path') || '';
  }
  if (!opfPath) {
    opfPath = Object.keys(entries).find((k) => /\.opf$/i.test(k)) || '';
  }
  if (!opfPath) {
    throw new Error('无效的 EPUB 文件：未找到 OPF 书籍清单');
  }

  const opfBytes = findZipEntry(entries, opfPath);
  if (!opfBytes) {
    throw new Error(`无效的 EPUB 文件：无法读取 ${opfPath}`);
  }

  const opfDir = getDirName(opfPath);
  const opfTree = parseXml(strFromU8(opfBytes));

  // 2. Metadata
  const titleNode = findDescendants(opfTree, 'title')[0];
  const creatorNode = findDescendants(opfTree, 'creator')[0];
  const langNode = findDescendants(opfTree, 'language')[0];
  const descNode = findDescendants(opfTree, 'description')[0];

  const bookTitle = (titleNode && getTextContent(titleNode).trim()) || fallbackTitle;
  const bookAuthor = (creatorNode && getTextContent(creatorNode).trim()) || '佚名';
  const bookLang = (langNode && getTextContent(langNode).trim()) || 'zh-CN';
  const bookDesc = descNode ? getTextContent(descNode).trim() : undefined;

  // 3. Manifest items
  interface ManifestEntry {
    id: string;
    href: string;
    fullPath: string;
    mediaType: string;
    properties: string;
  }
  const manifestById = new Map<string, ManifestEntry>();
  const mediaTypesByPath = new Map<string, string>();
  let ncxFullPath = '';
  let navFullPath = '';

  for (const item of findDescendants(opfTree, 'item')) {
    const id = getAttr(item, 'id') || '';
    const href = getAttr(item, 'href') || '';
    const mediaType = getAttr(item, 'media-type') || '';
    const properties = getAttr(item, 'properties') || '';
    if (!id || !href) continue;
    const fullPath = normalizeZipPath(opfDir, href);
    const entry: ManifestEntry = { id, href, fullPath, mediaType, properties };
    manifestById.set(id, entry);
    if (mediaType) {
      mediaTypesByPath.set(fullPath.toLowerCase(), mediaType);
    }
    if (mediaType === 'application/x-dtbncx+xml' || /\.ncx$/i.test(href)) {
      ncxFullPath = fullPath;
    }
    if (properties.split(/\s+/).includes('nav')) {
      navFullPath = fullPath;
    }
  }

  // 4. Parse TOC labels mapped by normalized chapter fullPath
  const tocTitleByPath = new Map<string, string>();
  if (navFullPath) {
    const navBytes = findZipEntry(entries, navFullPath);
    if (navBytes) {
      const navDir = getDirName(navFullPath);
      const navTree = parseXml(strFromU8(navBytes), { htmlMode: true });
      for (const aNode of findDescendants(navTree, 'a')) {
        const href = getAttr(aNode, 'href');
        const label = getTextContent(aNode).replace(/\s+/g, ' ').trim();
        if (href && label) {
          const targetPath = normalizeZipPath(navDir, href).toLowerCase();
          if (!tocTitleByPath.has(targetPath)) {
            tocTitleByPath.set(targetPath, label);
          }
        }
      }
    }
  }
  if (ncxFullPath) {
    const ncxBytes = findZipEntry(entries, ncxFullPath);
    if (ncxBytes) {
      const ncxDir = getDirName(ncxFullPath);
      const ncxTree = parseXml(strFromU8(ncxBytes));
      for (const navPoint of findDescendants(ncxTree, 'navPoint')) {
        const labelNode = findChild(navPoint, 'navLabel');
        const contentNode = findChild(navPoint, 'content');
        const label = labelNode ? getTextContent(labelNode).replace(/\s+/g, ' ').trim() : '';
        const src = getAttr(contentNode, 'src') || '';
        if (label && src) {
          const targetPath = normalizeZipPath(ncxDir, src).toLowerCase();
          if (!tocTitleByPath.has(targetPath)) {
            tocTitleByPath.set(targetPath, label);
          }
        }
      }
    }
  }

  // 5. Spine reading order
  const spineRefs = findDescendants(opfTree, 'itemref');
  const orderedManifest: ManifestEntry[] = [];
  for (const ref of spineRefs) {
    const idref = getAttr(ref, 'idref');
    const linear = getAttr(ref, 'linear');
    if (linear && linear.toLowerCase() === 'no') continue;
    if (idref && manifestById.has(idref)) {
      orderedManifest.push(manifestById.get(idref)!);
    }
  }

  if (orderedManifest.length === 0) {
    for (const item of manifestById.values()) {
      if (
        item.mediaType.includes('html') ||
        /\.(xhtml|html|htm)$/i.test(item.fullPath)
      ) {
        orderedManifest.push(item);
      }
    }
  }

  const chapters: EpubChapter[] = [];
  orderedManifest.forEach((item, idx) => {
    // Skip pure EPUB3 navigation documents if there are other content chapters
    if (
      item.properties.split(/\s+/).includes('nav') &&
      orderedManifest.length > 1
    ) {
      return;
    }
    const rawChapterBytes = findZipEntry(entries, item.fullPath);
    if (!rawChapterBytes) return;
    const rawStr = strFromU8(rawChapterBytes);
    const chapterTree = parseXml(rawStr, { htmlMode: true });
    const bodyNode = findDescendants(chapterTree, 'body')[0] || chapterTree;
    const chapterDir = getDirName(item.fullPath);
    const sanitizedHtml = sanitizeChapterNode(
      bodyNode,
      chapterDir,
      entries,
      mediaTypesByPath
    ).trim();
    const plainText = getTextContent(bodyNode).replace(/\s+/g, ' ').trim();
    if (!sanitizedHtml && !plainText) return;

    const firstHeadingNode =
      findDescendants(bodyNode, 'h1')[0] ||
      findDescendants(bodyNode, 'h2')[0] ||
      findDescendants(bodyNode, 'h3')[0];
    const headingText = firstHeadingNode
      ? getTextContent(firstHeadingNode).replace(/\s+/g, ' ').trim()
      : '';
    const titleNodeInHead = findDescendants(chapterTree, 'title')[0];
    const headTitle = titleNodeInHead
      ? getTextContent(titleNodeInHead).replace(/\s+/g, ' ').trim()
      : '';

    const resolvedTitle =
      tocTitleByPath.get(item.fullPath.toLowerCase()) ||
      headingText ||
      headTitle ||
      `第 ${chapters.length + 1} 章`;

    chapters.push({
      id: `epub-ch-${idx + 1}`,
      title: resolvedTitle,
      href: item.fullPath,
      html: sanitizedHtml,
      plainText,
    });
  });

  if (chapters.length === 0) {
    chapters.push({
      id: 'epub-ch-1',
      title: bookTitle,
      href: 'chapter-1.xhtml',
      html: `<p>未能从该 EPUB 电子书中解析出正文段落。</p>`,
      plainText: '',
    });
  }

  return {
    title: bookTitle,
    author: bookAuthor,
    language: bookLang,
    description: bookDesc,
    chapters,
  };
}

/**
 * Converts a parsed EPUB chapter (or entire book) cleanly into Markdown.
 */
export function epubBookToMarkdown(book: ParsedEpubBook, chapterIndex?: number): string {
  if (typeof chapterIndex === 'number' && book.chapters[chapterIndex]) {
    const ch = book.chapters[chapterIndex];
    const bodyMd = wordHtmlToMarkdown(ch.html).trim();
    return bodyMd.startsWith('#') ? `${bodyMd}\n` : `# ${ch.title}\n\n${bodyMd}\n`;
  }
  const parts: string[] = [`# ${book.title}`, `> 作者：${book.author}`];
  for (const ch of book.chapters) {
    const bodyMd = wordHtmlToMarkdown(ch.html).trim();
    if (!bodyMd) continue;
    if (bodyMd.startsWith('#')) {
      parts.push(bodyMd);
    } else {
      parts.push(`## ${ch.title}\n\n${bodyMd}`);
    }
  }
  return `${parts.join('\n\n---\n\n')}\n`;
}

function normalizeXhtmlFragment(html: string): string {
  // Ensure HTML void tags are XML-self-closed for strict XHTML EPUB readers (Apple Books / Kindle / Kobo)
  return html
    .replace(/<(br|hr)(\s[^/>]*?)?\s*>/gi, '<$1$2 />')
    .replace(/<img(\s[^>]*?)(?<!\/)>/gi, '<img$1 />')
    .replace(/&nbsp;/g, '&#160;');
}

/**
 * Builds a standards-compliant EPUB 3.0 (+ EPUB 2 NCX compatible) `.epub` binary archive.
 * First entry in the ZIP is uncompressed `mimetype` (`level: 0`) per OCF specification.
 */
export function buildEpubBytes(options: {
  title: string;
  author?: string;
  language?: string;
  chapters: EpubExportChapterInput[];
}): Uint8Array {
  const bookTitle = options.title.trim() || '未命名电子书';
  const author = (options.author || 'MarkLite').trim();
  const language = (options.language || 'zh-CN').trim();
  const rawChapters =
    options.chapters.length > 0
      ? options.chapters
      : [{ title: bookTitle, htmlContent: `<p>${escapeXml(bookTitle)}</p>` }];

  const bookUuid = `urn:uuid:marklite-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 10)}`;
  const modifiedIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

  // Keep `mimetype` as the very first key with `level: 0` (stored uncompressed)
  const zipEntries: AsyncZippable = {
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
  };

  zipEntries['META-INF/container.xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8"?>` +
      `<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">` +
      `<rootfiles>` +
      `<rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>` +
      `</rootfiles>` +
      `</container>`
  );

  zipEntries['OEBPS/style.css'] = strToU8(
    `body { font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Serif SC", serif; line-height: 1.75; color: #1c1917; margin: 0; padding: 0 4%; }\n` +
      `h1, h2, h3, h4 { line-height: 1.35; margin-top: 1.4em; margin-bottom: 0.6em; }\n` +
      `p { margin: 0.75em 0; text-align: justify; }\n` +
      `pre, code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; background: #f5f5f4; border-radius: 4px; }\n` +
      `pre { padding: 0.8em 1em; overflow-x: auto; white-space: pre-wrap; }\n` +
      `code { padding: 0.15em 0.35em; }\n` +
      `blockquote { margin: 1em 0; padding: 0.2em 1em; border-left: 3px solid #d6d3d1; color: #57534e; }\n` +
      `table { border-collapse: collapse; width: 100%; margin: 1em 0; }\n` +
      `th, td { border: 1px solid #d6d3d1; padding: 0.45em 0.65em; text-align: left; }\n` +
      `img { max-width: 100%; height: auto; }\n`
  );

  const imageManifestItems: Array<{ id: string; href: string; mediaType: string }> = [];
  let imageSeq = 0;

  const processedChapters = rawChapters.map((ch, idx) => {
    const chNum = idx + 1;
    const fileName = `chapter-${chNum}.xhtml`;
    const chTitle = ch.title.trim() || `第 ${chNum} 章`;

    // Extract embedded data:image/... URIs into OEBPS/images/
    const htmlWithExtractedImages = ch.htmlContent.replace(
      /src="data:(image\/[a-zA-Z0-9.+-]+);base64,([^"]+)"/g,
      (_full, mime: string, b64: string) => {
        try {
          imageSeq += 1;
          const ext = mime.includes('jpeg')
            ? 'jpg'
            : mime.includes('webp')
              ? 'webp'
              : mime.includes('gif')
                ? 'gif'
                : mime.includes('svg')
                  ? 'svg'
                  : 'png';
          const imgRel = `images/img-${imageSeq}.${ext}`;
          zipEntries[`OEBPS/${imgRel}`] = base64ToUint8(b64);
          imageManifestItems.push({
            id: `img-${imageSeq}`,
            href: imgRel,
            mediaType: mime,
          });
          return `src="${imgRel}"`;
        } catch {
          return _full;
        }
      }
    );

    const xhtmlBody = normalizeXhtmlFragment(htmlWithExtractedImages);
    const hasTopH1 = /^\s*<h1[\s>]/i.test(xhtmlBody);
    const headingPrefix = hasTopH1 ? '' : `<h1>${escapeXml(chTitle)}</h1>\n`;

    const xhtmlDoc =
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<!DOCTYPE html>\n` +
      `<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${escapeXml(language)}">\n` +
      `<head>\n` +
      `  <meta charset="UTF-8" />\n` +
      `  <title>${escapeXml(chTitle)}</title>\n` +
      `  <link rel="stylesheet" type="text/css" href="style.css" />\n` +
      `</head>\n` +
      `<body>\n` +
      `${headingPrefix}${xhtmlBody}\n` +
      `</body>\n` +
      `</html>`;

    zipEntries[`OEBPS/${fileName}`] = strToU8(xhtmlDoc);

    return {
      id: `ch-${chNum}`,
      title: chTitle,
      href: fileName,
    };
  });

  // EPUB 3 nav.xhtml
  const navLiXml = processedChapters
    .map((c) => `<li><a href="${escapeXml(c.href)}">${escapeXml(c.title)}</a></li>`)
    .join('\n      ');
  zipEntries['OEBPS/nav.xhtml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<!DOCTYPE html>\n` +
      `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${escapeXml(language)}">\n` +
      `<head><meta charset="UTF-8" /><title>目录</title><link rel="stylesheet" type="text/css" href="style.css" /></head>\n` +
      `<body>\n` +
      `  <nav epub:type="toc" id="toc">\n` +
      `    <h1>目录</h1>\n` +
      `    <ol>\n      ${navLiXml}\n    </ol>\n` +
      `  </nav>\n` +
      `</body>\n` +
      `</html>`
  );

  // EPUB 2 toc.ncx for legacy readers
  const navPointsXml = processedChapters
    .map(
      (c, idx) =>
        `<navPoint id="navPoint-${idx + 1}" playOrder="${idx + 1}">` +
        `<navLabel><text>${escapeXml(c.title)}</text></navLabel>` +
        `<content src="${escapeXml(c.href)}"/>` +
        `</navPoint>`
    )
    .join('');
  zipEntries['OEBPS/toc.ncx'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8"?>` +
      `<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">` +
      `<head><meta name="dtb:uid" content="${escapeXml(bookUuid)}"/></head>` +
      `<docTitle><text>${escapeXml(bookTitle)}</text></docTitle>` +
      `<navMap>${navPointsXml}</navMap>` +
      `</ncx>`
  );

  // OPF Package Document
  const manifestChaptersXml = processedChapters
    .map(
      (c) =>
        `<item id="${c.id}" href="${escapeXml(c.href)}" media-type="application/xhtml+xml"/>`
    )
    .join('');
  const manifestImagesXml = imageManifestItems
    .map(
      (img) =>
        `<item id="${img.id}" href="${escapeXml(img.href)}" media-type="${escapeXml(img.mediaType)}"/>`
    )
    .join('');
  const spineXml = processedChapters
    .map((c) => `<itemref idref="${c.id}"/>`)
    .join('');

  zipEntries['OEBPS/content.opf'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8"?>` +
      `<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="BookId">` +
      `<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">` +
      `<dc:identifier id="BookId">${escapeXml(bookUuid)}</dc:identifier>` +
      `<dc:title>${escapeXml(bookTitle)}</dc:title>` +
      `<dc:creator>${escapeXml(author)}</dc:creator>` +
      `<dc:language>${escapeXml(language)}</dc:language>` +
      `<meta property="dcterms:modified">${modifiedIso}</meta>` +
      `</metadata>` +
      `<manifest>` +
      `<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>` +
      `<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>` +
      `<item id="css" href="style.css" media-type="text/css"/>` +
      manifestChaptersXml +
      manifestImagesXml +
      `</manifest>` +
      `<spine toc="ncx">${spineXml}</spine>` +
      `</package>`
  );

  return zipSync(zipEntries, { level: 6 });
}

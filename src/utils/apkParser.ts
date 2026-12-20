const utf8Decoder = new TextDecoder('utf-8', { fatal: false });

const RES_STRING_POOL_TYPE = 0x0001;
const RES_TABLE_TYPE = 0x0002;
const RES_XML_TYPE = 0x0003;

const RES_XML_START_NAMESPACE_TYPE = 0x0100;
const RES_XML_END_NAMESPACE_TYPE = 0x0101;
const RES_XML_START_ELEMENT_TYPE = 0x0102;
const RES_XML_END_ELEMENT_TYPE = 0x0103;
const RES_XML_CDATA_TYPE = 0x0104;
const RES_XML_RESOURCE_MAP_TYPE = 0x0180;

const RES_TABLE_PACKAGE_TYPE = 0x0200;
const RES_TABLE_TYPE_TYPE = 0x0201;

// Android Res_value data types
const TYPE_NULL = 0x00;
const TYPE_REFERENCE = 0x01;
const TYPE_ATTRIBUTE = 0x02;
const TYPE_STRING = 0x03;
const TYPE_FLOAT = 0x04;
const TYPE_DIMENSION = 0x05;
const TYPE_FRACTION = 0x06;
const TYPE_INT_DEC = 0x10;
const TYPE_INT_HEX = 0x11;
const TYPE_INT_BOOLEAN = 0x12;
const TYPE_FIRST_COLOR_INT = 0x1c;
const TYPE_LAST_COLOR_INT = 0x1f;

const UTF8_FLAG = 1 << 8;

const DIMENSION_UNITS = ['px', 'dip', 'sp', 'pt', 'in', 'mm'];
const FRACTION_UNITS = ['%', '%p'];

function decodeUtf16Le(bytes: Uint8Array, start: number, charCount: number): string {
  const end = Math.min(bytes.length, start + charCount * 2);
  const chars: string[] = [];
  for (let i = start; i + 1 < end; i += 2) {
    chars.push(String.fromCharCode(bytes[i] | (bytes[i + 1] << 8)));
  }
  return chars.join('');
}

/**
 * Parses an Android ResStringPool chunk (both UTF-8 and UTF-16LE encodings).
 */
export function parseAndroidStringPool(
  bytes: Uint8Array,
  chunkOffset: number
): string[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (chunkOffset + 28 > bytes.length) return [];

  const chunkSize = view.getUint32(chunkOffset + 4, true);
  const stringCount = view.getUint32(chunkOffset + 8, true);
  const flags = view.getUint32(chunkOffset + 16, true);
  const stringsStart = view.getUint32(chunkOffset + 20, true);
  const isUtf8 = (flags & UTF8_FLAG) !== 0;

  const chunkEnd = Math.min(bytes.length, chunkOffset + chunkSize);
  const offsetsBase = chunkOffset + 28;
  const dataBase = chunkOffset + stringsStart;
  const result = new Array<string>(Math.min(stringCount, 500000));

  for (let i = 0; i < result.length; i += 1) {
    const offPos = offsetsBase + i * 4;
    if (offPos + 4 > chunkEnd) {
      result[i] = '';
      continue;
    }
    const relOff = view.getUint32(offPos, true);
    let p = dataBase + relOff;
    if (p < dataBase || p >= chunkEnd) {
      result[i] = '';
      continue;
    }

    if (isUtf8) {
      // UTF-16 char length (1 or 2 bytes)
      const u16Len = bytes[p];
      p += (u16Len & 0x80) !== 0 ? 2 : 1;
      if (p >= chunkEnd) {
        result[i] = '';
        continue;
      }
      // UTF-8 byte length (1 or 2 bytes)
      let byteLen = bytes[p];
      p += 1;
      if ((byteLen & 0x80) !== 0 && p < chunkEnd) {
        byteLen = ((byteLen & 0x7f) << 8) | bytes[p];
        p += 1;
      }
      const end = Math.min(chunkEnd, p + byteLen);
      result[i] = utf8Decoder.decode(bytes.subarray(p, end));
    } else {
      if (p + 2 > chunkEnd) {
        result[i] = '';
        continue;
      }
      let charLen = view.getUint16(p, true);
      p += 2;
      if ((charLen & 0x8000) !== 0 && p + 2 <= chunkEnd) {
        charLen = ((charLen & 0x7fff) << 16) | view.getUint16(p, true);
        p += 2;
      }
      result[i] = decodeUtf16Le(bytes, p, charLen);
    }
  }

  return result;
}

export interface ArscCandidate {
  value: string;
  referenceId?: number;
  density: number;
  language: string;
  country: string;
  isDefaultConfig: boolean;
}

export interface ArscTable {
  entries: Map<number, ArscCandidate[]>;
}

function decodeConfigLangPair(b0: number, b1: number): string {
  if (b0 === 0 && b1 === 0) return '';
  if ((b0 & 0x80) !== 0) return '';
  if (b0 >= 0x20 && b0 < 0x7f && b1 >= 0x20 && b1 < 0x7f) {
    return String.fromCharCode(b0, b1).toLowerCase();
  }
  return '';
}

/**
 * Lightweight Android `resources.arsc` parser.
 * Indexes string & file-path entries (supporting both dense, sparse, and compact AAPT2 tables)
 * so `@0x7f......` references from AndroidManifest.xml resolve to real localized app names & icons.
 */
export function parseAndroidResourcesArsc(bytes: Uint8Array): ArscTable {
  const entries = new Map<number, ArscCandidate[]>();
  if (bytes.length < 12) return { entries };

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const rootType = view.getUint16(0, true);
  if (rootType !== RES_TABLE_TYPE) return { entries };

  const rootHeaderSize = view.getUint16(2, true);
  const rootSize = Math.min(bytes.length, view.getUint32(4, true));
  let globalStrings: string[] = [];

  const pushCandidate = (resId: number, cand: ArscCandidate) => {
    let list = entries.get(resId);
    if (!list) {
      list = [];
      entries.set(resId, list);
    }
    list.push(cand);
  };

  let pos = rootHeaderSize;
  while (pos + 8 <= rootSize) {
    const chunkType = view.getUint16(pos, true);
    const chunkHeaderSize = view.getUint16(pos + 2, true);
    const chunkSize = view.getUint32(pos + 4, true);
    if (chunkSize < 8 || pos + chunkSize > rootSize) break;

    if (chunkType === RES_STRING_POOL_TYPE) {
      globalStrings = parseAndroidStringPool(bytes, pos);
    } else if (chunkType === RES_TABLE_PACKAGE_TYPE) {
      const packageId = view.getUint32(pos + 8, true) & 0xff;
      const pkgEnd = pos + chunkSize;
      let inner = pos + chunkHeaderSize;

      while (inner + 8 <= pkgEnd) {
        const subType = view.getUint16(inner, true);
        const subHeaderSize = view.getUint16(inner + 2, true);
        const subSize = view.getUint32(inner + 4, true);
        if (subSize < 8 || inner + subSize > pkgEnd) break;

        if (subType === RES_TABLE_TYPE_TYPE && inner + 24 <= pkgEnd) {
          const typeId = bytes[inner + 8];
          const typeFlags = bytes[inner + 9];
          const isSparse = (typeFlags & 0x01) !== 0;
          const isOffset16 = (typeFlags & 0x02) !== 0;
          const entryCount = view.getUint32(inner + 12, true);
          const entriesStart = view.getUint32(inner + 16, true);

          // Read config metadata (language, country, density)
          const configOffset = inner + 20;
          const configSize = view.getUint32(configOffset, true);
          let language = '';
          let country = '';
          let density = 0;
          if (configSize >= 12 && configOffset + 12 <= inner + subHeaderSize) {
            language = decodeConfigLangPair(bytes[configOffset + 8], bytes[configOffset + 9]);
            country = decodeConfigLangPair(bytes[configOffset + 10], bytes[configOffset + 11]);
          }
          if (configSize >= 20 && configOffset + 20 <= inner + subHeaderSize) {
            density = view.getUint16(configOffset + 18, true);
          }
          const isDefaultConfig = !language && !country;

          const offsetsBase = inner + subHeaderSize;
          const entriesBase = inner + entriesStart;
          const subEnd = inner + subSize;
          const safeCount = Math.min(entryCount, 200000);

          for (let i = 0; i < safeCount; i += 1) {
            let entryIndex = i;
            let relOffset = 0xffffffff;

            if (isSparse) {
              const pairOff = offsetsBase + i * 4;
              if (pairOff + 4 > subEnd) break;
              entryIndex = view.getUint16(pairOff, true);
              relOffset = view.getUint16(pairOff + 2, true) * 4;
            } else if (isOffset16) {
              const offPos = offsetsBase + i * 2;
              if (offPos + 2 > subEnd) break;
              const raw16 = view.getUint16(offPos, true);
              relOffset = raw16 === 0xffff ? 0xffffffff : raw16 * 4;
            } else {
              const offPos = offsetsBase + i * 4;
              if (offPos + 4 > subEnd) break;
              relOffset = view.getUint32(offPos, true);
            }

            if (relOffset === 0xffffffff) continue;
            const entryPos = entriesBase + relOffset;
            if (entryPos + 8 > subEnd) continue;

            const eSizeOrKey = view.getUint16(entryPos, true);
            const eFlags = view.getUint16(entryPos + 2, true);
            const isComplex = (eFlags & 0x0001) !== 0;
            const isCompact = (eFlags & 0x0008) !== 0;
            if (isComplex && !isCompact) continue;

            let dataType = 0;
            let data = 0;

            if (isCompact) {
              dataType = (eFlags >> 8) & 0xff;
              data = view.getUint32(entryPos + 4, true);
            } else {
              const valPos = entryPos + eSizeOrKey;
              if (valPos + 8 > subEnd) continue;
              dataType = bytes[valPos + 3];
              data = view.getUint32(valPos + 4, true);
            }

            const resId =
              (((packageId & 0xff) << 24) |
                ((typeId & 0xff) << 16) |
                (entryIndex & 0xffff)) >>>
              0;

            if (dataType === TYPE_STRING && data < globalStrings.length) {
              const strVal = globalStrings[data];
              if (strVal) {
                pushCandidate(resId, {
                  value: strVal,
                  density,
                  language,
                  country,
                  isDefaultConfig,
                });
              }
            } else if (dataType === TYPE_REFERENCE && data !== 0 && data !== resId) {
              pushCandidate(resId, {
                value: '',
                referenceId: data >>> 0,
                density,
                language,
                country,
                isDefaultConfig,
              });
            }
          }
        }

        inner += subSize;
      }
    }

    pos += chunkSize;
  }

  return { entries };
}

/**
 * Resolves a string resource ID (e.g. app label) from `resources.arsc`,
 * preferring Simplified Chinese (`zh`), then default locale, then any non-empty label.
 */
export function resolveArscString(
  table: ArscTable | null | undefined,
  resId: number,
  depth = 0
): string | null {
  if (!table || depth > 5) return null;
  const cands = table.entries.get(resId >>> 0);
  if (!cands || cands.length === 0) return null;

  const scoreCandidate = (c: ArscCandidate): number => {
    let score = 0;
    if (c.language === 'zh') score += c.country === 'cn' ? 120 : 100;
    else if (c.isDefaultConfig) score += 80;
    else if (c.language === 'en') score += 60;
    else score += 20;
    if (c.value) score += 10;
    return score;
  };

  const sorted = [...cands].sort((a, b) => scoreCandidate(b) - scoreCandidate(a));
  for (const c of sorted) {
    if (c.value) return c.value;
    if (c.referenceId) {
      const resolved = resolveArscString(table, c.referenceId, depth + 1);
      if (resolved) return resolved;
    }
  }
  return null;
}

/**
 * Resolves all candidate file paths for an icon/drawable resource ID from `resources.arsc`,
 * ordered with highest-DPI raster images (.png/.webp/.jpg) first and XML icons as fallback.
 */
export function resolveArscIconPaths(
  table: ArscTable | null | undefined,
  resId: number,
  depth = 0
): string[] {
  if (!table || depth > 5) return [];
  const cands = table.entries.get(resId >>> 0);
  if (!cands || cands.length === 0) return [];

  const collected: Array<{ path: string; score: number }> = [];
  for (const c of cands) {
    if (c.value) {
      const lower = c.value.toLowerCase();
      let score = 0;
      if (/\.(png|webp|jpe?g)$/.test(lower)) score += 1000;
      else if (lower.endsWith('.xml')) score += 200;
      // Prefer crisp high-density mipmap/drawable assets (xxxhdpi=640 > xxhdpi=480 > xhdpi=320)
      if (c.density >= 120 && c.density <= 640) score += c.density;
      else if (lower.includes('xxxhdpi')) score += 640;
      else if (lower.includes('xxhdpi')) score += 480;
      else if (lower.includes('xhdpi')) score += 320;
      else if (lower.includes('hdpi')) score += 240;
      else if (c.density === 0 || c.density === 0xfffe) score += 180;
      collected.push({ path: c.value, score });
    } else if (c.referenceId) {
      for (const p of resolveArscIconPaths(table, c.referenceId, depth + 1)) {
        collected.push({ path: p, score: 500 });
      }
    }
  }

  collected.sort((a, b) => b.score - a.score);
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const item of collected) {
    if (!seen.has(item.path)) {
      seen.add(item.path);
      unique.push(item.path);
    }
  }
  return unique;
}

// ---------- Android Binary XML (AXML) Parser & Decompiler ----------

export interface AxmlAttribute {
  namespace: string;
  prefix: string;
  name: string;
  resourceId?: number;
  rawValue: string;
  valueType: number;
  intValue: number;
  displayValue: string;
}

export interface AxmlElement {
  name: string;
  attributes: AxmlAttribute[];
  children: AxmlElement[];
}

export interface ParsedAxmlResult {
  root: AxmlElement | null;
  xmlSource: string;
}

function escapeXmlAttr(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatComplex(data: number): number {
  const mantissa = (data & 0xffffff00) >> 8;
  const radix = (data >> 4) & 0x3;
  const shifts = [1, 1 / (1 << 7), 1 / (1 << 15), 1 / (1 << 23)];
  return mantissa * (shifts[radix] ?? 1);
}

function formatAttrValue(
  type: number,
  data: number,
  rawStr: string | null,
  strings: string[],
  arsc?: ArscTable | null
): string {
  if (type === TYPE_STRING) {
    if (rawStr !== null) return rawStr;
    return data < strings.length ? strings[data] : '';
  }
  if (type === TYPE_REFERENCE) {
    const resId = data >>> 0;
    const resolved = resolveArscString(arsc, resId);
    if (resolved) return resolved;
    return `@0x${resId.toString(16).padStart(8, '0')}`;
  }
  if (type === TYPE_ATTRIBUTE) {
    return `?0x${(data >>> 0).toString(16).padStart(8, '0')}`;
  }
  if (type === TYPE_INT_BOOLEAN) {
    return data !== 0 ? 'true' : 'false';
  }
  if (type === TYPE_INT_DEC) {
    return String(data | 0);
  }
  if (type === TYPE_INT_HEX) {
    return `0x${(data >>> 0).toString(16)}`;
  }
  if (type === TYPE_FLOAT) {
    const buf = new ArrayBuffer(4);
    const dv = new DataView(buf);
    dv.setUint32(0, data >>> 0, true);
    return String(Number(dv.getFloat32(0, true).toPrecision(6)));
  }
  if (type === TYPE_DIMENSION) {
    const unit = DIMENSION_UNITS[data & 0xf] || 'px';
    return `${Number(formatComplex(data).toFixed(2))}${unit}`;
  }
  if (type === TYPE_FRACTION) {
    const unit = FRACTION_UNITS[data & 0xf] || '%';
    return `${Number((formatComplex(data) * 100).toFixed(2))}${unit}`;
  }
  if (type >= TYPE_FIRST_COLOR_INT && type <= TYPE_LAST_COLOR_INT) {
    return `#${(data >>> 0).toString(16).padStart(8, '0')}`;
  }
  if (type === TYPE_NULL) {
    return rawStr ?? '';
  }
  return rawStr ?? `0x${(data >>> 0).toString(16)}`;
}

/**
 * Parses an Android Binary XML (`AXML`) buffer (such as `AndroidManifest.xml` or compiled
 * `res/mipmap-anydpi-v26/ic_launcher.xml`) into both a structured element tree and clean XML source.
 */
export function parseAndroidBinaryXml(
  bytes: Uint8Array,
  arsc?: ArscTable | null
): ParsedAxmlResult {
  if (bytes.length < 8) {
    throw new Error('Android Binary XML 数据过短');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const rootType = view.getUint16(0, true);
  if (rootType !== RES_XML_TYPE) {
    // Fallback: if plain-text XML was supplied directly, return it as source
    const maybeText = utf8Decoder.decode(bytes);
    if (maybeText.trim().startsWith('<')) {
      return { root: null, xmlSource: maybeText };
    }
    throw new Error('不是有效的 Android Binary XML (AXML) 格式');
  }

  const rootHeaderSize = view.getUint16(2, true);
  const rootSize = Math.min(bytes.length, view.getUint32(4, true));

  let strings: string[] = [];
  let resourceMap: number[] = [];
  const nsPrefixByUri = new Map<string, string>();
  const declaredNamespaces: Array<{ prefix: string; uri: string }> = [];

  let root: AxmlElement | null = null;
  const stack: AxmlElement[] = [];

  let pos = rootHeaderSize;
  while (pos + 8 <= rootSize) {
    const chunkType = view.getUint16(pos, true);
    const chunkHeaderSize = view.getUint16(pos + 2, true);
    const chunkSize = view.getUint32(pos + 4, true);
    if (chunkSize < 8 || pos + chunkSize > rootSize) break;

    if (chunkType === RES_STRING_POOL_TYPE) {
      strings = parseAndroidStringPool(bytes, pos);
    } else if (chunkType === RES_XML_RESOURCE_MAP_TYPE) {
      const count = Math.floor((chunkSize - chunkHeaderSize) / 4);
      resourceMap = new Array<number>(count);
      for (let i = 0; i < count; i += 1) {
        resourceMap[i] = view.getUint32(pos + chunkHeaderSize + i * 4, true);
      }
    } else if (chunkType === RES_XML_START_NAMESPACE_TYPE && pos + 24 <= rootSize) {
      const prefixIdx = view.getUint32(pos + 16, true);
      const uriIdx = view.getUint32(pos + 20, true);
      const prefix = prefixIdx < strings.length ? strings[prefixIdx] : '';
      const uri = uriIdx < strings.length ? strings[uriIdx] : '';
      if (prefix && uri) {
        nsPrefixByUri.set(uri, prefix);
        if (!declaredNamespaces.some((d) => d.prefix === prefix && d.uri === uri)) {
          declaredNamespaces.push({ prefix, uri });
        }
      }
    } else if (chunkType === RES_XML_END_NAMESPACE_TYPE) {
      // Keep namespace prefixes available for clean XML serialization
    } else if (chunkType === RES_XML_START_ELEMENT_TYPE && pos + 36 <= rootSize) {
      const nameIdx = view.getUint32(pos + 20, true);
      const attrStart = view.getUint16(pos + 24, true);
      const attrSize = view.getUint16(pos + 26, true) || 20;
      const attrCount = view.getUint16(pos + 28, true);

      const tagName = nameIdx < strings.length ? strings[nameIdx] : 'unknown';
      const attrs: AxmlAttribute[] = [];
      const attrBase = pos + chunkHeaderSize + attrStart;

      for (let i = 0; i < attrCount; i += 1) {
        const aOff = attrBase + i * attrSize;
        if (aOff + 20 > pos + chunkSize) break;

        const aNsIdx = view.getUint32(aOff, true);
        const aNameIdx = view.getUint32(aOff + 4, true);
        const aRawValIdx = view.getUint32(aOff + 8, true);
        const aValType = bytes[aOff + 15];
        const aValData = view.getUint32(aOff + 16, true);

        const nsUri = aNsIdx !== 0xffffffff && aNsIdx < strings.length ? strings[aNsIdx] : '';
        const prefix = nsUri
          ? nsPrefixByUri.get(nsUri) ||
            (nsUri.includes('schemas.android.com/apk/res/android') ? 'android' : '')
          : '';
        const name = aNameIdx < strings.length ? strings[aNameIdx] : `attr_${i}`;
        const rawStr =
          aRawValIdx !== 0xffffffff && aRawValIdx < strings.length
            ? strings[aRawValIdx]
            : null;
        const resourceId = aNameIdx < resourceMap.length ? resourceMap[aNameIdx] : undefined;
        const displayValue = formatAttrValue(aValType, aValData, rawStr, strings, arsc);

        attrs.push({
          namespace: nsUri,
          prefix,
          name,
          resourceId,
          rawValue: rawStr ?? displayValue,
          valueType: aValType,
          intValue: aValData,
          displayValue,
        });
      }

      const elem: AxmlElement = {
        name: tagName,
        attributes: attrs,
        children: [],
      };
      if (stack.length === 0) {
        root = elem;
      } else {
        stack[stack.length - 1].children.push(elem);
      }
      stack.push(elem);
    } else if (chunkType === RES_XML_END_ELEMENT_TYPE) {
      stack.pop();
    } else if (chunkType === RES_XML_CDATA_TYPE) {
      // Manifest rarely uses CDATA; ignore safely
    }

    pos += chunkSize;
  }

  const lines: string[] = ['<?xml version="1.0" encoding="utf-8"?>'];
  const emitElement = (el: AxmlElement, depth: number, isRoot: boolean) => {
    const pad = '  '.repeat(depth);
    const attrParts: string[] = [];
    if (isRoot) {
      const hasAndroidNs = declaredNamespaces.some((d) => d.prefix === 'android');
      if (!hasAndroidNs) {
        attrParts.push('xmlns:android="http://schemas.android.com/apk/res/android"');
      }
      for (const ns of declaredNamespaces) {
        attrParts.push(`xmlns:${ns.prefix}="${escapeXmlAttr(ns.uri)}"`);
      }
    }
    for (const a of el.attributes) {
      const fullName = a.prefix ? `${a.prefix}:${a.name}` : a.name;
      attrParts.push(`${fullName}="${escapeXmlAttr(a.displayValue)}"`);
    }

    const selfClose = el.children.length === 0;
    if (attrParts.length <= 2) {
      const joined = attrParts.length ? ` ${attrParts.join(' ')}` : '';
      lines.push(`${pad}<${el.name}${joined}${selfClose ? ' />' : '>'}`);
    } else {
      lines.push(`${pad}<${el.name}`);
      for (let i = 0; i < attrParts.length; i += 1) {
        const suffix = i === attrParts.length - 1 ? (selfClose ? ' />' : '>') : '';
        lines.push(`${pad}  ${attrParts[i]}${suffix}`);
      }
    }

    if (!selfClose) {
      for (const child of el.children) {
        emitElement(child, depth + 1, false);
      }
      lines.push(`${pad}</${el.name}>`);
    }
  };

  if (root) {
    emitElement(root, 0, true);
  }

  return {
    root,
    xmlSource: lines.join('\n'),
  };
}

export function findAxmlAttr(
  el: AxmlElement | null | undefined,
  name: string,
  resourceId?: number
): AxmlAttribute | undefined {
  if (!el) return undefined;
  return el.attributes.find(
    (a) =>
      (resourceId !== undefined && a.resourceId === resourceId) ||
      a.name === name
  );
}

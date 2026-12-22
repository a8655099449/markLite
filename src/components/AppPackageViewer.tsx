import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Code2,
  Copy,
  Download,
  Eye,
  FileCode,
  FileText,
  Image,
  Lock,
  Search,
} from './ThemedIcons';
import {
  loadAppPackageBytesForDoc,
  loadAppPackageFileForDoc,
} from '../utils/docBinaryStore';
import {
  buildAppPackageMarkdownReport,
  formatPackageBytes,
  parseAppPackageBytes,
  parseAppPackageSource,
  readAppPackageEntryPreviewAsync,
  type AppEntryPreview,
  type AppPackageParsedResult,
} from '../utils/appPackageParser';
import {
  createBlobZipSource,
  type ZipByteSource,
  type ZipEntryMeta,
} from '../utils/appPackageZip';
import {
  getLocalFileSizeNative,
  isTauriNativeClient,
  readLocalFileRangeNative,
} from '../utils/localFileBridge';

export interface AppPackageViewerProps {
  docId: string;
  title: string;
  filePath?: string;
  viewMode: 'preview' | 'source';
  onViewModeChange?: (mode: 'preview' | 'source') => void;
  onConvertToMarkdown?: (markdown: string, suggestedTitle: string) => void;
  onNotify?: (message: string) => void;
}

const MAX_RENDERED_SOURCE_LINES = 2500;
const MAX_VISIBLE_TREE_ENTRIES = 350;

function renderHighlightedXmlLine(line: string): React.ReactNode {
  // Lightweight safe React-element tokenizer for XML / Plist source lines
  const parts: React.ReactNode[] = [];
  const tokenRe = /(<!--[\s\S]*?-->|<\/?[a-zA-Z0-9_.:-]+|\/>|>|[a-zA-Z0-9_.:-]+(?==)|"[^"]*")/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let k = 0;

  while ((match = tokenRe.exec(line)) !== null) {
    if (match.index > lastIndex) {
      parts.push(line.slice(lastIndex, match.index));
    }
    const tok = match[0];
    if (tok.startsWith('<!--')) {
      parts.push(
        <span key={k++} className="text-ink-muted italic">
          {tok}
        </span>
      );
    } else if (tok.startsWith('<') || tok === '>' || tok === '/>') {
      parts.push(
        <span key={k++} className="text-accent font-medium">
          {tok}
        </span>
      );
    } else if (tok.startsWith('"')) {
      parts.push(
        <span key={k++} className="text-emerald-600 dark:text-emerald-400">
          {tok}
        </span>
      );
    } else {
      parts.push(
        <span key={k++} className="text-amber-700 dark:text-amber-400">
          {tok}
        </span>
      );
    }
    lastIndex = tokenRe.lastIndex;
  }

  if (lastIndex < line.length) {
    parts.push(line.slice(lastIndex));
  }
  return parts.length > 0 ? parts : line;
}

function triggerDataUrlDownload(dataUrl: string, fileName: string): void {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

async function copyPlainText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export const AppPackageViewer: React.FC<AppPackageViewerProps> = ({
  docId,
  title,
  filePath,
  viewMode,
  onViewModeChange,
  onConvertToMarkdown,
  onNotify,
}) => {
  const [parsed, setParsed] = useState<AppPackageParsedResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Source Mode state
  const [selectedEntryPath, setSelectedEntryPath] = useState<string>('');
  const [entryFilter, setEntryFilter] = useState('');
  const [sourceQuery, setSourceQuery] = useState('');
  const [entryPreview, setEntryPreview] = useState<AppEntryPreview | null>(null);
  const [entryLoading, setEntryLoading] = useState(false);
  const [entryError, setEntryError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setParsed(null);

    void (async () => {
      try {
        const rawName = (filePath || title || 'app.apk').split(/[\\/]/).pop() || title;
        let res: AppPackageParsedResult | null = null;

        // Fast streaming path on Tauri desktop: read only ZIP directory + manifest/resources on demand
        if (filePath && isTauriNativeClient()) {
          const nativeSize = await getLocalFileSizeNative(filePath);
          if (cancelled) return;
          if (nativeSize !== null) {
            const nativeSource: ZipByteSource = {
              byteLength: nativeSize,
              async readSlice(offset: number, length: number): Promise<Uint8Array> {
                const chunk = await readLocalFileRangeNative(filePath, offset, length);
                if (!chunk) {
                  throw new Error('按需读取本地安装包区间失败');
                }
                return chunk;
              },
            };
            res = await parseAppPackageSource(nativeSource, rawName);
          }
        }

        // Fast streaming path in browser: Blob.slice() avoids loading 300MB+ File into RAM
        if (!res) {
          const browserFile = loadAppPackageFileForDoc(docId);
          if (browserFile) {
            res = await parseAppPackageSource(createBlobZipSource(browserFile), rawName);
          }
        }

        // Fallback in-memory / IndexedDB bytes path
        if (!res) {
          const bytes = await loadAppPackageBytesForDoc(docId);
          if (cancelled) return;
          if (!bytes) {
            setError(
              '当前会话未找到该安装包二进制缓存，请重新从菜单「打开文件」或拖拽载入 .ipa / .apk 文件'
            );
            setLoading(false);
            return;
          }
          res = parseAppPackageBytes(bytes, rawName);
        }

        if (cancelled) return;
        setParsed(res);
        setSelectedEntryPath(res.manifestPath);
        setLoading(false);
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : '解析安装包失败');
        setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [docId, filePath, title]);

  // Load selected entry preview on demand when in source mode
  useEffect(() => {
    if (!parsed || viewMode !== 'source') return;
    let cancelled = false;
    const targetPath = selectedEntryPath || parsed.manifestPath;
    const entry = parsed.entries.find((e) => e.name === targetPath);
    if (!entry) {
      setEntryPreview({
        kind: 'text',
        language: 'xml',
        text: parsed.manifestSource,
        truncated: false,
      });
      setEntryError(null);
      setEntryLoading(false);
      return;
    }

    setEntryLoading(true);
    setEntryError(null);
    void readAppPackageEntryPreviewAsync(parsed, entry)
      .then((preview) => {
        if (cancelled) return;
        setEntryPreview(preview);
        setEntryError(null);
        setEntryLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setEntryPreview(null);
        setEntryError(err instanceof Error ? err.message : '读取该条目失败');
        setEntryLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [parsed, viewMode, selectedEntryPath]);

  const fileEntries = useMemo(() => {
    if (!parsed) return [];
    return parsed.entries.filter((e) => !e.isDirectory);
  }, [parsed]);

  const filteredEntries = useMemo(() => {
    const q = entryFilter.trim().toLowerCase();
    const list = q
      ? fileEntries.filter((e) => e.name.toLowerCase().includes(q))
      : fileEntries;
    return list;
  }, [fileEntries, entryFilter]);

  const topLargestEntries = useMemo(() => {
    return [...fileEntries]
      .sort((a, b) => b.uncompressedSize - a.uncompressedSize)
      .slice(0, 6);
  }, [fileEntries]);

  const handleCopySummary = useCallback(async () => {
    if (!parsed) return;
    const summary = [
      `应用名称：${parsed.appName}`,
      `平台：${parsed.platform === 'ios' ? 'iOS (.ipa)' : 'Android (.apk)'}`,
      `版本：${parsed.versionName} (${parsed.versionCode})`,
      `包名 / Bundle ID：${parsed.bundleId}`,
      `系统要求：${parsed.minOsVersion}`,
      `体积：${formatPackageBytes(parsed.fileSize)}`,
    ].join('\n');
    const ok = await copyPlainText(summary);
    onNotify?.(ok ? '已复制应用基本信息' : '复制失败');
  }, [parsed, onNotify]);

  const handleCopyText = useCallback(
    async (val: string, label: string) => {
      const ok = await copyPlainText(val);
      onNotify?.(ok ? `已复制${label}` : '复制失败');
    },
    [onNotify]
  );

  const handleOpenEntryInSource = useCallback(
    (entry: ZipEntryMeta) => {
      setSelectedEntryPath(entry.name);
      onViewModeChange?.('source');
    },
    [onViewModeChange]
  );

  if (loading) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-2 bg-canvas text-ink-muted text-xs">
        <div className="w-5 h-5 rounded-full border-2 border-accent/30 border-t-accent animate-spin" />
        <span>正在解析安装包索引与清单信息…</span>
      </div>
    );
  }

  if (error || !parsed) {
    return (
      <div className="flex-1 flex items-center justify-center bg-canvas p-6">
        <div className="max-w-md w-full rounded-xl border border-hairline bg-surface p-6 text-center space-y-3">
          <div className="mx-auto w-10 h-10 rounded-full bg-rose-500/10 flex items-center justify-center">
            <AlertCircle className="w-5 h-5" />
          </div>
          <h3 className="text-sm font-semibold text-ink">无法解析该安装包</h3>
          <p className="text-xs text-ink-muted leading-relaxed">
            {error || '未知解析错误'}
          </p>
        </div>
      </div>
    );
  }

  // ---------- SOURCE MODE ----------
  if (viewMode === 'source') {
    const sourceLines =
      entryPreview?.kind === 'text' ? entryPreview.text.split(/\r?\n/) : [];
    const trimmedQuery = sourceQuery.trim().toLowerCase();
    const visibleLines = trimmedQuery
      ? sourceLines
          .map((text, idx) => ({ lineNo: idx + 1, text }))
          .filter((item) => item.text.toLowerCase().includes(trimmedQuery))
      : sourceLines
          .slice(0, MAX_RENDERED_SOURCE_LINES)
          .map((text, idx) => ({ lineNo: idx + 1, text }));

    return (
      <div className="flex-1 flex min-w-0 min-h-0 bg-canvas overflow-hidden">
        {/* Left Package Entry Explorer */}
        <aside
          aria-label="安装包文件树"
          className="w-72 shrink-0 border-r border-hairline bg-surface/60 flex flex-col min-h-0"
        >
          <div className="p-2.5 border-b border-hairline space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-ink truncate">
                包内源码与文件
              </span>
              <span className="text-[11px] text-ink-muted shrink-0">
                {fileEntries.length} 项
              </span>
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={entryFilter}
                onChange={(e) => setEntryFilter(e.target.value)}
                placeholder="过滤路径（如 .xml / .plist / .png）"
                aria-label="过滤安装包内文件"
                className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-lg bg-canvas border border-hairline text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
            {/* Pinned Main Manifest Shortcut */}
            <button
              type="button"
              onClick={() => setSelectedEntryPath(parsed.manifestPath)}
              className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-left text-xs transition-colors cursor-pointer ${
                selectedEntryPath === parsed.manifestPath
                  ? 'bg-accent/12 text-ink font-medium'
                  : 'text-ink hover:bg-subtle'
              }`}
            >
              <FileCode className="w-3.5 h-3.5 shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="truncate">
                  {parsed.platform === 'ios' ? 'Info.plist (主清单)' : 'AndroidManifest.xml (主清单)'}
                </div>
                <div className="text-[10px] text-ink-muted truncate">
                  {parsed.manifestPath}
                </div>
              </div>
            </button>

            <div className="my-1.5 border-t border-hairline" />

            {filteredEntries.slice(0, MAX_VISIBLE_TREE_ENTRIES).map((entry) => {
              const isSelected = entry.name === selectedEntryPath;
              const lower = entry.name.toLowerCase();
              const isImg = /\.(png|jpe?g|webp|gif|svg|bmp)$/i.test(lower);
              const isCode = /\.(xml|plist|json|strings|properties|yml|yaml|js|css|html)$/i.test(
                lower
              );
              return (
                <button
                  key={entry.name}
                  type="button"
                  onClick={() => setSelectedEntryPath(entry.name)}
                  title={entry.name}
                  className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-left text-[11px] transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-accent/12 text-ink font-medium'
                      : 'text-ink-muted hover:text-ink hover:bg-subtle'
                  }`}
                >
                  {isImg ? (
                    <Image className="w-3.5 h-3.5 shrink-0" />
                  ) : isCode ? (
                    <FileCode className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <FileText className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span className="truncate flex-1 font-mono">{entry.name}</span>
                  <span className="text-[10px] text-ink-muted shrink-0">
                    {formatPackageBytes(entry.uncompressedSize)}
                  </span>
                </button>
              );
            })}

            {filteredEntries.length > MAX_VISIBLE_TREE_ENTRIES && (
              <div className="px-2.5 py-2 text-[11px] text-ink-muted text-center">
                已显示前 {MAX_VISIBLE_TREE_ENTRIES} 项（共 {filteredEntries.length} 项），输入关键词可精确筛选
              </div>
            )}
          </div>
        </aside>

        {/* Right Source / Entry Inspector */}
        <section className="flex-1 min-w-0 min-h-0 flex flex-col bg-canvas">
          <div className="px-4 py-2 border-b border-hairline bg-surface/40 flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2 min-w-0">
              <Code2 className="w-4 h-4 shrink-0" />
              <span className="text-xs font-mono text-ink truncate">
                {selectedEntryPath || parsed.manifestPath}
              </span>
              {entryPreview?.kind === 'text' && entryPreview.note && (
                <span className="px-2 py-0.5 rounded-md bg-accent/10 text-accent text-[10px] font-medium shrink-0">
                  {entryPreview.note}
                </span>
              )}
              {entryPreview?.kind === 'image' && entryPreview.note && (
                <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 text-[10px] font-medium shrink-0">
                  {entryPreview.note}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {entryPreview?.kind === 'text' && (
                <>
                  <input
                    type="text"
                    value={sourceQuery}
                    onChange={(e) => setSourceQuery(e.target.value)}
                    placeholder="源码内搜索…"
                    aria-label="源码内搜索"
                    className="w-36 px-2.5 py-1 text-xs rounded-md bg-canvas border border-hairline text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopyText(entryPreview.text, '源码内容')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-hairline bg-surface text-xs text-ink hover:bg-subtle transition-colors cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>复制源码</span>
                  </button>
                </>
              )}
              {onViewModeChange && (
                <button
                  type="button"
                  onClick={() => onViewModeChange('preview')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-hairline bg-surface text-xs text-ink hover:bg-subtle transition-colors cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>返回概览</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-auto">
            {entryLoading && (
              <div className="p-6 flex items-center gap-2 text-xs text-ink-muted">
                <div className="w-3.5 h-3.5 rounded-full border-2 border-accent/30 border-t-accent animate-spin" />
                <span>正在按需读取条目内容…</span>
              </div>
            )}

            {!entryLoading && entryError && (
              <div className="p-6 text-xs text-rose-600 dark:text-rose-400">
                {entryError}
              </div>
            )}

            {!entryLoading && !entryError && entryPreview?.kind === 'text' && (
              <div className="font-mono text-xs leading-6 py-3">
                {visibleLines.length === 0 ? (
                  <div className="px-6 py-8 text-ink-muted text-center">
                    未匹配到包含「{sourceQuery}」的行
                  </div>
                ) : (
                  visibleLines.map((item) => (
                    <div
                      key={item.lineNo}
                      className="flex hover:bg-subtle/60 px-3"
                    >
                      <span className="w-12 shrink-0 select-none text-right pr-4 text-ink-muted/65">
                        {item.lineNo}
                      </span>
                      <span className="whitespace-pre text-ink flex-1">
                        {entryPreview.language === 'xml'
                          ? renderHighlightedXmlLine(item.text)
                          : item.text}
                      </span>
                    </div>
                  ))
                )}
                {!trimmedQuery && sourceLines.length > MAX_RENDERED_SOURCE_LINES && (
                  <div className="px-6 py-3 text-[11px] text-ink-muted border-t border-hairline mt-2">
                    仅渲染前 {MAX_RENDERED_SOURCE_LINES} 行（共 {sourceLines.length} 行），可通过右上角搜索框过滤定位或点击「复制源码」获取全文。
                  </div>
                )}
              </div>
            )}

            {!entryLoading && !entryError && entryPreview?.kind === 'image' && (
              <div className="h-full flex flex-col items-center justify-center p-8 gap-4">
                <div className="p-6 rounded-2xl border border-hairline bg-surface shadow-xs flex items-center justify-center max-w-full">
                  <img
                    src={entryPreview.dataUrl}
                    alt={selectedEntryPath}
                    className="max-w-[360px] max-h-[360px] object-contain rounded-lg"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const base = selectedEntryPath.split('/').pop() || 'asset.png';
                    triggerDataUrlDownload(entryPreview.dataUrl, base);
                    onNotify?.(`已导出资源：${base}`);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-hairline bg-surface text-xs text-ink hover:bg-subtle transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>导出此图片</span>
                </button>
              </div>
            )}

            {!entryLoading && !entryError && entryPreview?.kind === 'binary' && (
              <div className="p-6 max-w-3xl space-y-4">
                <div className="rounded-xl border border-hairline bg-surface p-4 space-y-1.5">
                  <div className="text-xs font-semibold text-ink">
                    {entryPreview.magicLabel}
                  </div>
                  <div className="text-[11px] text-ink-muted">
                    原始大小：{formatPackageBytes(entryPreview.size)} · 仅展示前 256 字节十六进制文件头
                  </div>
                </div>
                <pre className="p-4 rounded-xl border border-hairline bg-subtle/50 font-mono text-[11px] leading-5 text-ink overflow-x-auto">
                  {entryPreview.hexDump}
                </pre>
              </div>
            )}
          </div>
        </section>
      </div>
    );
  }

  // ---------- OVERVIEW / PREVIEW MODE ----------
  const maxEntrySize = Math.max(1, topLargestEntries[0]?.uncompressedSize || 1);

  return (
    <div className="flex-1 min-w-0 min-h-0 overflow-y-auto bg-canvas">
      <div className="max-w-4xl mx-auto px-6 py-8 space-y-6">
        {/* Hero Card: App Icon + Name + Version + Bundle ID + Actions */}
        <section className="rounded-2xl border border-hairline bg-surface p-6 shadow-xs">
          <div className="flex flex-col sm:flex-row items-start gap-5">
            {/* App Icon */}
            <div className="shrink-0">
              {parsed.iconDataUrl ? (
                <div className="w-22 h-22 rounded-[20px] border border-hairline bg-canvas overflow-hidden shadow-xs flex items-center justify-center">
                  <img
                    src={parsed.iconDataUrl}
                    alt={`${parsed.appName} 应用图标`}
                    className="w-full h-full object-cover"
                  />
                </div>
              ) : (
                <div
                  aria-label="默认应用图标占位"
                  className="w-22 h-22 rounded-[20px] border border-dashed border-hairline bg-subtle/70 flex flex-col items-center justify-center gap-1 text-ink-muted"
                >
                  <FileCode className="w-7 h-7" />
                  <span className="text-[10px]">
                    {parsed.platform === 'ios' ? 'IPA' : 'APK'}
                  </span>
                </div>
              )}
            </div>

            {/* Primary Info */}
            <div className="flex-1 min-w-0 space-y-2.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium ${
                    parsed.platform === 'ios'
                      ? 'bg-sky-500/12 text-sky-700 dark:text-sky-300'
                      : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  {parsed.platform === 'ios' ? 'iOS 安装包 (.ipa)' : 'Android 安装包 (.apk)'}
                </span>
                <span className="text-xs text-ink-muted">
                  {formatPackageBytes(parsed.fileSize)} · {fileEntries.length} 个文件
                </span>
              </div>

              <h1 className="text-2xl font-semibold text-ink tracking-tight break-words">
                {parsed.appName}
              </h1>

              <div className="flex items-center gap-3 flex-wrap text-xs">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-subtle text-ink font-mono">
                  v{parsed.versionName}
                  {parsed.versionCode !== '—' && (
                    <span className="text-ink-muted">({parsed.versionCode})</span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyText(parsed.bundleId, '包名 / Bundle ID')}
                  title="点击复制包名 / Bundle ID"
                  className="inline-flex items-center gap-1 font-mono text-ink-muted hover:text-ink transition-colors cursor-pointer"
                >
                  <span>{parsed.bundleId}</span>
                  <Copy className="w-3 h-3" />
                </button>
              </div>

              {parsed.iconNote && (
                <p className="text-[11px] text-ink-muted">{parsed.iconNote}</p>
              )}

              {/* Action Bar */}
              <div className="pt-1.5 flex items-center gap-2 flex-wrap">
                {onViewModeChange && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedEntryPath(parsed.manifestPath);
                      onViewModeChange('source');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent text-accent-fg text-xs font-medium hover:opacity-90 transition-opacity cursor-pointer"
                  >
                    <Code2 className="w-3.5 h-3.5" />
                    <span>进入源码模式</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void handleCopySummary()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-hairline bg-canvas text-xs text-ink hover:bg-subtle transition-colors cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>复制摘要</span>
                </button>

                {parsed.iconDataUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      const safeName =
                        parsed.appName.replace(/[\\/:*?"<>|]/g, '_') || 'app_icon';
                      triggerDataUrlDownload(parsed.iconDataUrl!, `${safeName}_icon.png`);
                      onNotify?.(`已导出应用图标：${safeName}_icon.png`);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-hairline bg-canvas text-xs text-ink hover:bg-subtle transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>导出图标 PNG</span>
                  </button>
                )}

                {onConvertToMarkdown && (
                  <button
                    type="button"
                    onClick={() => {
                      const md = buildAppPackageMarkdownReport(parsed);
                      onConvertToMarkdown(md, `${parsed.appName} 安装包报告`);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-hairline bg-canvas text-xs text-ink hover:bg-subtle transition-colors cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>生成 Markdown 报告</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Detailed Metadata Grid */}
        <section className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {[
            { label: '应用版本号 (Version)', value: parsed.versionName },
            {
              label: parsed.platform === 'ios' ? '构建号 (CFBundleVersion)' : '版本代码 (versionCode)',
              value: parsed.versionCode,
            },
            {
              label: parsed.platform === 'ios' ? 'Bundle ID' : 'Package Name',
              value: parsed.bundleId,
              mono: true,
            },
            { label: '最低系统要求', value: parsed.minOsVersion },
            {
              label: parsed.platform === 'ios' ? '构建 SDK' : '目标 SDK (targetSdk)',
              value: parsed.targetOsVersion,
            },
            {
              label: '支持架构 (ABI)',
              value: parsed.abis.length > 0 ? parsed.abis.join(', ') : '通用 / 纯字节码',
              mono: true,
            },
            ...parsed.extraMeta.map((m) => ({ label: m.label, value: m.value, mono: false })),
          ].map((item) => (
            <div
              key={item.label}
              className="rounded-xl border border-hairline bg-surface px-4 py-3 space-y-1"
            >
              <div className="text-[11px] text-ink-muted">{item.label}</div>
              <div
                className={`text-xs font-medium text-ink break-all ${
                  item.mono ? 'font-mono' : ''
                }`}
              >
                {item.value || '—'}
              </div>
            </div>
          ))}
        </section>

        {/* Permissions List */}
        <section className="rounded-2xl border border-hairline bg-surface p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Lock className="w-4 h-4" />
              <h2 className="text-sm font-semibold text-ink">
                应用声明权限
              </h2>
            </div>
            <span className="text-xs text-ink-muted">
              共 {parsed.permissions.length} 项
            </span>
          </div>

          {parsed.permissions.length === 0 ? (
            <p className="text-xs text-ink-muted">
              主清单中未声明敏感系统权限。
            </p>
          ) : (
            <div className="divide-y divide-hairline max-h-64 overflow-y-auto pr-1">
              {parsed.permissions.map((perm) => (
                <div
                  key={perm.key}
                  className="py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-xs"
                >
                  <span className="font-mono text-ink break-all">{perm.key}</span>
                  <span className="text-ink-muted shrink-0">{perm.description}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Largest Entries Breakdown */}
        {topLargestEntries.length > 0 && (
          <section className="rounded-2xl border border-hairline bg-surface p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-ink">包内体积占比 Top {topLargestEntries.length}</h2>
              {onViewModeChange && (
                <button
                  type="button"
                  onClick={() => onViewModeChange('source')}
                  className="text-xs text-accent hover:underline cursor-pointer"
                >
                  在源码模式浏览全部文件 →
                </button>
              )}
            </div>
            <div className="space-y-2">
              {topLargestEntries.map((entry) => {
                const pct = Math.max(4, Math.round((entry.uncompressedSize / maxEntrySize) * 100));
                return (
                  <button
                    key={entry.name}
                    type="button"
                    onClick={() => handleOpenEntryInSource(entry)}
                    className="w-full text-left group space-y-1 py-1 rounded-lg hover:bg-subtle/60 px-2 -mx-2 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <span className="font-mono text-ink truncate group-hover:text-accent">
                        {entry.name}
                      </span>
                      <span className="text-[11px] text-ink-muted shrink-0">
                        {formatPackageBytes(entry.uncompressedSize)}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-subtle overflow-hidden">
                      <div
                        className="h-full rounded-full bg-accent/60"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};

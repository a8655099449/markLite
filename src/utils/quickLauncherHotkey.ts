export interface QuickLauncherHotkeyStatusLike {
  shortcut: string;
  registered: boolean;
  supported: boolean;
  error?: string;
}

export interface PersistedQuickLauncherHotkeyConfig {
  enabled: boolean;
  shortcut: string;
}

export interface NormalizedHotkeyConfig {
  enabled: boolean;
  shortcut: string;
  /** Shortcut string to send to native backend (empty string when disabled). */
  effectiveShortcut: string;
}

export const FALLBACK_QUICK_LAUNCHER_HOTKEY = 'Alt+Space';

const RETRY_DELAYS_MS = [400, 800, 1500, 2500] as const;

export function normalizeQuickLauncherHotkeyConfig(
  input: { enabled?: boolean; shortcut?: string } | null | undefined,
  fallback: string = FALLBACK_QUICK_LAUNCHER_HOTKEY
): NormalizedHotkeyConfig {
  const safeFallback = fallback.trim() || FALLBACK_QUICK_LAUNCHER_HOTKEY;
  const enabled = input?.enabled !== false;
  const trimmed = typeof input?.shortcut === 'string' ? input.shortcut.trim() : '';
  const shortcut = trimmed || safeFallback;
  return {
    enabled,
    shortcut,
    effectiveShortcut: enabled ? shortcut : '',
  };
}

export function shouldRetryHotkeyRegistration(
  status: QuickLauncherHotkeyStatusLike | null | undefined,
  requestedShortcut: string
): boolean {
  const target = requestedShortcut.trim();
  if (!target) return false;
  if (!status) return false;
  if (!status.supported) return false;
  if (status.registered) return false;
  return true;
}

export function computeHotkeyRetryDelayMs(attempt: number): number | null {
  if (!Number.isInteger(attempt) || attempt < 0 || attempt >= RETRY_DELAYS_MS.length) {
    return null;
  }
  return RETRY_DELAYS_MS[attempt];
}

export function reconcileHotkeySettingsWithNativeConfig(
  local: {
    enabled: boolean;
    shortcut: string;
    hasExplicitLocalSetting: boolean;
  },
  nativeCfg: PersistedQuickLauncherHotkeyConfig | null | undefined
): {
  enabled: boolean;
  shortcut: string;
  adoptedFromNative: boolean;
} {
  const normalizedLocal = normalizeQuickLauncherHotkeyConfig({
    enabled: local.enabled,
    shortcut: local.shortcut,
  });

  if (!nativeCfg || local.hasExplicitLocalSetting) {
    return {
      enabled: normalizedLocal.enabled,
      shortcut: normalizedLocal.shortcut,
      adoptedFromNative: false,
    };
  }

  const normalizedNative = normalizeQuickLauncherHotkeyConfig({
    enabled: nativeCfg.enabled,
    shortcut: nativeCfg.shortcut || normalizedLocal.shortcut,
  });

  return {
    enabled: normalizedNative.enabled,
    shortcut: normalizedNative.shortcut,
    adoptedFromNative:
      normalizedNative.enabled !== normalizedLocal.enabled ||
      normalizedNative.shortcut.toLowerCase() !== normalizedLocal.shortcut.toLowerCase(),
  };
}

export interface FileTypeIconShowcaseItem {
  id: string;
  sampleName: string;
  labelZh: string;
  labelEn: string;
  extSummary: string;
}

export const FILE_TYPE_ICON_SHOWCASE: readonly FileTypeIconShowcaseItem[] = [
  { id: 'markdown', sampleName: 'note.md', labelZh: 'MD', labelEn: 'MD', extSummary: 'Markdown (.md / .markdown)' },
  { id: 'docx', sampleName: 'doc.docx', labelZh: 'Word', labelEn: 'Word', extSummary: '.docx' },
  { id: 'sheet', sampleName: 'data.xlsx', labelZh: '表格', labelEn: 'Sheet', extSummary: '.xlsx / .csv / .tsv' },
  { id: 'pdf', sampleName: 'book.pdf', labelZh: 'PDF', labelEn: 'PDF', extSummary: '.pdf' },
  { id: 'epub', sampleName: 'novel.epub', labelZh: 'EPUB', labelEn: 'EPUB', extSummary: '.epub' },
  { id: 'text', sampleName: 'readme.txt', labelZh: '文本', labelEn: 'Text', extSummary: '.txt / .log' },
  { id: 'config', sampleName: 'config.json', labelZh: '配置', labelEn: 'Config', extSummary: '.json / .yaml / .toml' },
  { id: 'image', sampleName: 'photo.png', labelZh: '图片', labelEn: 'Image', extSummary: '.png / .jpg / .webp' },
  { id: 'todo', sampleName: 'tasks.todo', labelZh: '待办', labelEn: 'Todo', extSummary: '.todo' },
  { id: 'diary', sampleName: 'journal.diary', labelZh: '日记', labelEn: 'Diary', extSummary: '.diary' },
  { id: 'dxf', sampleName: 'plan.dxf', labelZh: '图纸', labelEn: 'DXF', extSummary: '.dxf' },
  { id: 'har', sampleName: 'trace.har', labelZh: '抓包', labelEn: 'HAR', extSummary: '.har' },
  { id: 'apk', sampleName: 'app.apk', labelZh: 'APK', labelEn: 'APK', extSummary: '.apk' },
  { id: 'ipa', sampleName: 'app.ipa', labelZh: 'IPA', labelEn: 'IPA', extSummary: '.ipa' },
] as const;

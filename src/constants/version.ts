import { trText } from '../i18n';
import type { EngineChannel } from '../types/editor';
import { isWebCompatibilityMode } from '../utils/safeStorage';

export const APP_NAME = 'MarkLite';
export const APP_VERSION = '0.7.3';
export const OPEN_SOURCE_LICENSE = 'MIT';

/**
 * Default public GitHub repository ("owner/repo") for release update checks.
 * Can be customized by the user inside Settings or at build time via VITE_GITHUB_REPO.
 */
export const DEFAULT_GITHUB_REPO: string =
  (import.meta.env?.VITE_GITHUB_REPO as string | undefined)?.trim() ||
  'a8655099449/markLite';

export type RuntimeCarrier = 'lite-tauri' | 'compat-electron' | 'web-compat' | 'web';

export function detectRuntimeCarrier(): RuntimeCarrier {
  if (typeof window === 'undefined') return 'web';
  const win = window as unknown as Record<string, unknown>;
  if ('__TAURI_INTERNALS__' in win || '__TAURI__' in win) {
    return 'lite-tauri';
  }
  if (
    '__MARKLITE_ENGINE__' in win ||
    (typeof navigator !== 'undefined' && /Electron\//i.test(navigator.userAgent))
  ) {
    return 'compat-electron';
  }
  if (isWebCompatibilityMode()) {
    return 'web-compat';
  }
  return 'web';
}

export function getRuntimeCarrierLabel(carrier: RuntimeCarrier): string {
  switch (carrier) {
    case 'lite-tauri':
      return trText(
        'Lite 轻量引擎 (Tauri Native WebView)',
        'Lite Engine (Tauri Native WebView)'
      );
    case 'compat-electron':
      return trText(
        'Compat 兼容引擎 (Chromium 内核)',
        'Compat Engine (Bundled Chromium)'
      );
    case 'web-compat':
      return trText(
        'Web 兼容模式 (AI Studio / 沙箱环境)',
        'Web Sandbox Mode'
      );
    case 'web':
      return trText('Web 浏览器模式', 'Web Browser Mode');
  }
}

export const ENGINE_CHANNEL_OPTIONS: ReadonlyArray<{
  id: EngineChannel;
  name: string;
  nameEn: string;
  desc: string;
  descEn: string;
}> = [
  {
    id: 'lite',
    name: 'Lite 轻量引擎',
    nameEn: 'Lite Engine',
    desc: '调用系统原生 WebView，安装包 < 2MB（推荐 Windows 10/11 · macOS · Linux）',
    descEn: 'Uses OS native WebView, installer < 2MB (recommended for Win 10/11 · macOS · Linux)',
  },
  {
    id: 'compat',
    name: 'Compat 兼容引擎',
    nameEn: 'Compat Engine',
    desc: '内置独立 Chromium 运行时，适合精简版/老旧系统环境',
    descEn: 'Bundles standalone Chromium runtime for legacy OS environments',
  },
];

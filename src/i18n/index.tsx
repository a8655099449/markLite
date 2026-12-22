import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from 'react';
import type {
  AppLanguage,
  CoreThemeId,
  ThemeCategory,
  ThemeConfig,
} from '../types/editor';
import { safeLocalStorage } from '../utils/safeStorage';

export type { AppLanguage };

const SETTINGS_STORAGE_KEY = 'marklite_settings_v2';

export function normalizeAppLanguage(raw: unknown): AppLanguage {
  if (typeof raw === 'string') {
    const trimmed = raw.trim().toLowerCase();
    if (trimmed === 'en' || trimmed.startsWith('en-')) {
      return 'en-US';
    }
  }
  return 'zh-CN';
}

function readInitialStoredLanguage(): AppLanguage {
  try {
    const raw = safeLocalStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return 'zh-CN';
    const parsed = JSON.parse(raw) as { language?: unknown };
    return normalizeAppLanguage(parsed?.language);
  } catch {
    return 'zh-CN';
  }
}

let currentLanguage: AppLanguage = readInitialStoredLanguage();
const listeners = new Set<() => void>();

export function getCurrentLanguage(): AppLanguage {
  return currentLanguage;
}

export function isEnglishLanguage(lang?: AppLanguage): boolean {
  return (lang ?? currentLanguage) === 'en-US';
}

export function setCurrentLanguage(next: AppLanguage): void {
  const normalized = normalizeAppLanguage(next);
  if (currentLanguage === normalized) return;
  currentLanguage = normalized;
  if (typeof document !== 'undefined') {
    document.documentElement.lang = normalized === 'en-US' ? 'en' : 'zh-CN';
  }
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeLanguage(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Pure bilingual selector usable in both React components and pure helper modules.
 */
export function trText(zh: string, en: string, lang?: AppLanguage): string {
  return (lang ?? currentLanguage) === 'en-US' ? en : zh;
}

export interface I18nContextValue {
  language: AppLanguage;
  isEn: boolean;
  setLanguage: (next: AppLanguage) => void;
  toggleLanguage: () => void;
  tr: (zh: string, en: string) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export interface I18nProviderProps {
  language: AppLanguage;
  onChangeLanguage: (next: AppLanguage) => void;
  children: React.ReactNode;
}

export const I18nProvider: React.FC<I18nProviderProps> = ({
  language,
  onChangeLanguage,
  children,
}) => {
  const normalized = normalizeAppLanguage(language);

  // Sync module store synchronously during render so child render helpers read fresh language
  if (currentLanguage !== normalized) {
    currentLanguage = normalized;
  }

  useEffect(() => {
    setCurrentLanguage(normalized);
    if (typeof document !== 'undefined') {
      document.documentElement.lang = normalized === 'en-US' ? 'en' : 'zh-CN';
    }
  }, [normalized]);

  const toggleLanguage = useCallback(() => {
    const next: AppLanguage = normalized === 'en-US' ? 'zh-CN' : 'en-US';
    setCurrentLanguage(next);
    onChangeLanguage(next);
  }, [normalized, onChangeLanguage]);

  const setLanguage = useCallback(
    (next: AppLanguage) => {
      const clean = normalizeAppLanguage(next);
      setCurrentLanguage(clean);
      onChangeLanguage(clean);
    },
    [onChangeLanguage]
  );

  const tr = useCallback(
    (zh: string, en: string) => (normalized === 'en-US' ? en : zh),
    [normalized]
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      language: normalized,
      isEn: normalized === 'en-US',
      setLanguage,
      toggleLanguage,
      tr,
    }),
    [normalized, setLanguage, toggleLanguage, tr]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  const storeLang = useSyncExternalStore(
    subscribeLanguage,
    getCurrentLanguage,
    () => 'zh-CN' as AppLanguage
  );

  const fallback = useMemo<I18nContextValue>(() => {
    const isEn = storeLang === 'en-US';
    return {
      language: storeLang,
      isEn,
      setLanguage: setCurrentLanguage,
      toggleLanguage: () =>
        setCurrentLanguage(storeLang === 'en-US' ? 'zh-CN' : 'en-US'),
      tr: (zh: string, en: string) => (isEn ? en : zh),
    };
  }, [storeLang]);

  return ctx ?? fallback;
}

const THEME_CATEGORY_EN_MAP: Record<ThemeCategory | 'all', string> = {
  all: 'All Styles',
  core: 'Minimal Reading',
  pixel: 'Pixel & Arcade',
  playful: 'Cartoon & Toy',
  scifi: 'Cyber & Sci-Fi',
  retro: 'Retro OS & Desktop',
  paperart: 'Paper & Craft',
  oriental: 'Oriental Aesthetics',
  nature: 'Nature & Seasons',
  avant: 'Editorial & Avant-Garde',
};

export function localizeThemeFilterLabel(
  id: ThemeCategory | 'all',
  zhLabel: string,
  isEn: boolean
): string {
  if (!isEn) return zhLabel;
  return THEME_CATEGORY_EN_MAP[id] || zhLabel;
}

const CORE_THEME_EN_MAP: Record<
  CoreThemeId,
  { name: string; subtitle: string }
> = {
  pure: { name: 'Pure White', subtitle: 'Crisp Daylight' },
  paper: { name: 'Warm Paper', subtitle: 'Soft Ivory' },
  mist: { name: 'Morning Mist', subtitle: 'Eye-Care Sage' },
  obsidian: { name: 'Obsidian Night', subtitle: 'Deep Focus' },
};

export function localizeThemeMeta(
  themeItem: Pick<ThemeConfig, 'id' | 'name' | 'subtitle' | 'style'>,
  isEn: boolean
): { name: string; subtitle: string; badge: string } {
  if (!isEn) {
    return {
      name: themeItem.name,
      subtitle: themeItem.subtitle,
      badge: themeItem.style.styleBadge,
    };
  }
  if (themeItem.id in CORE_THEME_EN_MAP) {
    const core = CORE_THEME_EN_MAP[themeItem.id as CoreThemeId];
    return {
      name: core.name,
      subtitle: core.subtitle,
      badge: 'Minimal',
    };
  }
  // Extended themes typically format subtitle as "English Name · 中文描述"
  const parts = themeItem.subtitle.split('·').map((s) => s.trim());
  const englishTitle =
    parts.length > 0 && /[A-Za-z]/.test(parts[0]) ? parts[0] : themeItem.name;
  const archetypeLabel =
    themeItem.style.archetype.charAt(0).toUpperCase() +
    themeItem.style.archetype.slice(1);
  return {
    name: englishTitle,
    subtitle: `${archetypeLabel} Style`,
    badge: archetypeLabel,
  };
}

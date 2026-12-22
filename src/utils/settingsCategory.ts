export type SettingsCategoryId =
  | 'appearance'
  | 'editor'
  | 'storage'
  | 'sync'
  | 'monitor'
  | 'about';

export const DEFAULT_SETTINGS_CATEGORY: SettingsCategoryId = 'appearance';

const VALID_SETTINGS_CATEGORIES: ReadonlySet<SettingsCategoryId> = new Set([
  'appearance',
  'editor',
  'storage',
  'sync',
  'monitor',
  'about',
]);

export function resolveInitialSettingsCategory(
  initialCategory?: SettingsCategoryId
): SettingsCategoryId {
  if (initialCategory && VALID_SETTINGS_CATEGORIES.has(initialCategory)) {
    return initialCategory;
  }
  return DEFAULT_SETTINGS_CATEGORY;
}

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  FALLBACK_CLIPBOARD_HOTKEY,
  FALLBACK_QUICK_LAUNCHER_HOTKEY,
  FILE_TYPE_ICON_SHOWCASE,
  computeHotkeyRetryDelayMs,
  hotkeysConflict,
  normalizeQuickLauncherHotkeyConfig,
  reconcileHotkeySettingsWithNativeConfig,
  shouldRetryHotkeyRegistration,
} from './quickLauncherHotkey';

test('normalizeQuickLauncherHotkeyConfig applies default fallback and handles disabled state', () => {
  const def = normalizeQuickLauncherHotkeyConfig(undefined);
  assert.equal(def.enabled, true);
  assert.equal(def.shortcut, FALLBACK_QUICK_LAUNCHER_HOTKEY);
  assert.equal(def.effectiveShortcut, FALLBACK_QUICK_LAUNCHER_HOTKEY);

  const custom = normalizeQuickLauncherHotkeyConfig({
    enabled: true,
    shortcut: '  Ctrl+Shift+K  ',
  });
  assert.equal(custom.enabled, true);
  assert.equal(custom.shortcut, 'Ctrl+Shift+K');
  assert.equal(custom.effectiveShortcut, 'Ctrl+Shift+K');

  const disabled = normalizeQuickLauncherHotkeyConfig({
    enabled: false,
    shortcut: 'Ctrl+Space',
  });
  assert.equal(disabled.enabled, false);
  assert.equal(disabled.shortcut, 'Ctrl+Space');
  assert.equal(disabled.effectiveShortcut, '');
});

test('shouldRetryHotkeyRegistration only retries supported unregistered non-empty shortcuts', () => {
  assert.equal(
    shouldRetryHotkeyRegistration(
      { shortcut: 'Alt+Space', registered: false, supported: true, error: 'occupied' },
      'Alt+Space'
    ),
    true
  );
  assert.equal(
    shouldRetryHotkeyRegistration(
      { shortcut: 'Alt+Space', registered: true, supported: true },
      'Alt+Space'
    ),
    false
  );
  assert.equal(
    shouldRetryHotkeyRegistration(
      { shortcut: 'Alt+Space', registered: false, supported: false },
      'Alt+Space'
    ),
    false
  );
  assert.equal(
    shouldRetryHotkeyRegistration(
      { shortcut: '', registered: false, supported: true },
      ''
    ),
    false
  );
  assert.equal(shouldRetryHotkeyRegistration(null, 'Alt+Space'), false);
});

test('computeHotkeyRetryDelayMs returns bounded ascending delays and stops after max attempts', () => {
  assert.equal(computeHotkeyRetryDelayMs(0), 400);
  assert.equal(computeHotkeyRetryDelayMs(1), 800);
  assert.equal(computeHotkeyRetryDelayMs(2), 1500);
  assert.equal(computeHotkeyRetryDelayMs(3), 2500);
  assert.equal(computeHotkeyRetryDelayMs(4), null);
  assert.equal(computeHotkeyRetryDelayMs(-1), null);
});

test('reconcileHotkeySettingsWithNativeConfig adopts native persisted config only when local setting is absent', () => {
  const adopted = reconcileHotkeySettingsWithNativeConfig(
    {
      enabled: true,
      shortcut: 'Alt+Space',
      hasExplicitLocalSetting: false,
    },
    { enabled: true, shortcut: 'Ctrl+Space' }
  );
  assert.equal(adopted.adoptedFromNative, true);
  assert.equal(adopted.enabled, true);
  assert.equal(adopted.shortcut, 'Ctrl+Space');

  const adoptedDisabled = reconcileHotkeySettingsWithNativeConfig(
    {
      enabled: true,
      shortcut: 'Alt+Space',
      hasExplicitLocalSetting: false,
    },
    { enabled: false, shortcut: '' }
  );
  assert.equal(adoptedDisabled.adoptedFromNative, true);
  assert.equal(adoptedDisabled.enabled, false);
  assert.equal(adoptedDisabled.shortcut, 'Alt+Space');

  const preservedLocal = reconcileHotkeySettingsWithNativeConfig(
    {
      enabled: true,
      shortcut: 'Alt+Q',
      hasExplicitLocalSetting: true,
    },
    { enabled: true, shortcut: 'Ctrl+Space' }
  );
  assert.equal(preservedLocal.adoptedFromNative, false);
  assert.equal(preservedLocal.shortcut, 'Alt+Q');
});

test('FILE_TYPE_ICON_SHOWCASE lists all 14 unique OS document icon types', () => {
  assert.equal(FILE_TYPE_ICON_SHOWCASE.length, 14);
  const ids = new Set(FILE_TYPE_ICON_SHOWCASE.map((item) => item.id));
  assert.equal(ids.size, 14);
  for (const item of FILE_TYPE_ICON_SHOWCASE) {
    assert.ok(item.sampleName.includes('.'));
    assert.ok(item.labelZh.length > 0);
    assert.ok(item.labelEn.length > 0);
  }
});

test('FALLBACK_CLIPBOARD_HOTKEY and hotkeysConflict detect equivalent shortcut collisions case-insensitively', () => {
  assert.equal(FALLBACK_CLIPBOARD_HOTKEY, 'Alt+Shift+V');
  assert.equal(hotkeysConflict('Alt+Space', 'alt + space'), true);
  assert.equal(hotkeysConflict('Alt+Shift+V', 'Shift+Alt+v'), true);
  assert.equal(hotkeysConflict('Ctrl+Alt+V', 'Control+Alt+V'), true);
  assert.equal(hotkeysConflict('Alt+Space', 'Alt+Shift+V'), false);
  assert.equal(hotkeysConflict('', 'Alt+Space'), false);
  assert.equal(hotkeysConflict(undefined, 'Alt+Space'), false);
});


import React, { useEffect, useMemo, useState } from 'react';
import { CommandPaletteModal, type PaletteCommandItem } from './CommandPaletteModal';
import {
  focusQuickLauncherWindowNative,
  getDiskIndexStatusNative,
  hideQuickLauncherWindowNative,
  isTauriNativeClient,
  listenTauriEvent,
  quickLauncherAppendTodoNative,
  quickLauncherOpenFileNative,
} from '../utils/localFileBridge';
import type { DiskIndexStatus } from '../utils/diskSearch';
import { applyThemeToDocument, getThemeById } from '../constants/themes';
import type { MarkdownDocument, ThemeId } from '../types/editor';
import type { WorkspaceFolderState } from './Sidebar';
import { useI18n } from '../i18n';

const EMPTY_DOCS: MarkdownDocument[] = [];
const EMPTY_FOLDERS: WorkspaceFolderState[] = [];
const NOOP_SELECT_DOC = () => {};

type StandaloneInitialMode = 'apps' | 'files' | 'commands' | 'toolkit' | 'clipboard';

function resolveSavedPreferences(): { themeId: ThemeId; clipboardAutoPaste: boolean } {
  let themeId: ThemeId = 'pure';
  let clipboardAutoPaste = true;
  try {
    const rawSettings = window.localStorage.getItem('marklite-settings-v2');
    if (rawSettings && rawSettings.startsWith('{')) {
      const parsed = JSON.parse(rawSettings) as {
        theme?: ThemeId;
        clipboardAutoPaste?: boolean;
      };
      if (parsed.theme) themeId = parsed.theme;
      if (typeof parsed.clipboardAutoPaste === 'boolean') {
        clipboardAutoPaste = parsed.clipboardAutoPaste;
      }
    }
    const rawTheme = window.localStorage.getItem('marklite:theme');
    if (rawTheme && !rawTheme.startsWith('{')) {
      themeId = rawTheme as ThemeId;
    }
  } catch {
    // ignore
  }
  return { themeId, clipboardAutoPaste };
}

function normalizePanelMode(raw: unknown): StandaloneInitialMode {
  if (
    raw === 'clipboard' ||
    raw === 'apps' ||
    raw === 'files' ||
    raw === 'commands' ||
    raw === 'toolkit'
  ) {
    return raw;
  }
  return 'apps';
}

function resolveInitialPanelMode(): StandaloneInitialMode {
  if (typeof window === 'undefined') return 'apps';
  const injected = (
    window as unknown as { __MARKLITE_INITIAL_PANEL_MODE__?: string }
  ).__MARKLITE_INITIAL_PANEL_MODE__;
  if (injected) return normalizePanelMode(injected);
  const queryTab = new URLSearchParams(window.location.search).get('tab');
  if (queryTab) return normalizePanelMode(queryTab);
  return 'apps';
}

export const StandaloneQuickLauncher: React.FC = () => {
  const { tr } = useI18n();
  const [openNonce, setOpenNonce] = useState(1);
  const [focusTrigger, setFocusTrigger] = useState(0);
  const [panelMode, setPanelMode] = useState<StandaloneInitialMode>(() =>
    resolveInitialPanelMode()
  );
  const [clipboardAutoPaste, setClipboardAutoPaste] = useState<boolean>(
    () => resolveSavedPreferences().clipboardAutoPaste
  );
  const [diskStatus, setDiskStatus] = useState<DiskIndexStatus | null>(null);

  useEffect(() => {
    const prefs = resolveSavedPreferences();
    applyThemeToDocument(getThemeById(prefs.themeId));
    setClipboardAutoPaste(prefs.clipboardAutoPaste);
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';

    if (isTauriNativeClient()) {
      void focusQuickLauncherWindowNative().then(() => {
        setFocusTrigger((n) => n + 1);
      });
      void getDiskIndexStatusNative().then(setDiskStatus);
      let unlisten: (() => void) | null = null;
      void listenTauriEvent<string>('marklite-quick-launcher-show', (payload) => {
        const latestPrefs = resolveSavedPreferences();
        applyThemeToDocument(getThemeById(latestPrefs.themeId));
        setClipboardAutoPaste(latestPrefs.clipboardAutoPaste);
        if (typeof payload === 'string' && payload.trim()) {
          setPanelMode(normalizePanelMode(payload.trim()));
        }
        setOpenNonce((n) => n + 1);
        void focusQuickLauncherWindowNative().then(() => {
          setFocusTrigger((n) => n + 1);
        });
        void getDiskIndexStatusNative().then(setDiskStatus);
      }).then((fn) => {
        unlisten = fn;
      });
      return () => {
        unlisten?.();
      };
    }
  }, []);

  const commands = useMemo<PaletteCommandItem[]>(
    () => [
      {
        id: 'ql-hide',
        label: tr('隐藏超级面板', 'Hide Super Panel'),
        shortcut: 'Esc',
        run: () => void hideQuickLauncherWindowNative(),
      },
    ],
    [tr]
  );

  return (
    <CommandPaletteModal
      open={true}
      focusNonce={openNonce}
      focusTrigger={focusTrigger}
      standaloneWindow={true}
      clipboardAutoPaste={clipboardAutoPaste}
      initialMode={panelMode}
      documents={EMPTY_DOCS}
      activeDocId=""
      workspaceFolders={EMPTY_FOLDERS}
      diskSearchEnabled={true}
      diskIndexStatus={diskStatus}
      commands={commands}
      onClose={() => void hideQuickLauncherWindowNative()}
      onSelectDoc={NOOP_SELECT_DOC}
      onOpenWorkspaceEntry={(entry) => {
        if (entry.fullPath) {
          void quickLauncherOpenFileNative(entry.fullPath);
        }
      }}
      onOpenDiskFile={(filePath) => {
        void quickLauncherOpenFileNative(filePath);
      }}
      onQuickAppendTodo={(taskText) => {
        void quickLauncherAppendTodoNative(taskText);
      }}
    />
  );
};

export default StandaloneQuickLauncher;

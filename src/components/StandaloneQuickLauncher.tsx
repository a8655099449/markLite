import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CommandPaletteModal, type PaletteCommandItem } from './CommandPaletteModal';
import {
  focusQuickLauncherWindowNative,
  getDiskIndexStatusNative,
  hideQuickLauncherWindowNative,
  isTauriNativeClient,
  launchListRunningNative,
  listenTauriEvent,
  quickLauncherAppendTodoNative,
  quickLauncherOpenFileNative,
} from '../utils/localFileBridge';
import type { LaunchServiceRuntimeState } from '../utils/launchCodec';
import { buildLaunchPaletteCommands } from '../utils/launchPaletteCommands';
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
  const [resetNonce, setResetNonce] = useState(0);
  const [focusTrigger, setFocusTrigger] = useState(0);
  const [panelMode, setPanelMode] = useState<StandaloneInitialMode>(() =>
    resolveInitialPanelMode()
  );
  const [clipboardAutoPaste, setClipboardAutoPaste] = useState<boolean>(
    () => resolveSavedPreferences().clipboardAutoPaste
  );
  const [diskStatus, setDiskStatus] = useState<DiskIndexStatus | null>(null);
  const [runningLaunchServices, setRunningLaunchServices] = useState<
    LaunchServiceRuntimeState[]
  >([]);
  const appliedThemeIdRef = useRef<ThemeId | null>(null);

  useEffect(() => {
    if (!isTauriNativeClient()) return;
    void launchListRunningNative().then(setRunningLaunchServices);
  }, [openNonce]);

  useEffect(() => {
    const prefs = resolveSavedPreferences();
    if (appliedThemeIdRef.current !== prefs.themeId) {
      applyThemeToDocument(getThemeById(prefs.themeId));
      appliedThemeIdRef.current = prefs.themeId;
    }
    setClipboardAutoPaste(prefs.clipboardAutoPaste);
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';

    if (isTauriNativeClient()) {
      const isPrewarmed = Boolean(
        (window as unknown as { __MARKLITE_PREWARMED__?: boolean }).__MARKLITE_PREWARMED__
      );
      // Never request focus/show on silent background pre-warm; only focus if created on-demand
      if (!isPrewarmed) {
        void focusQuickLauncherWindowNative().then(() => {
          setFocusTrigger((n) => n + 1);
        });
      }
      // Fetch disk index status lazily after initial mount settles so startup stays instant
      const idleStatusTimer = window.setTimeout(() => {
        void getDiskIndexStatusNative().then(setDiskStatus);
      }, 250);

      let unlistenShow: (() => void) | null = null;
      let unlistenHide: (() => void) | null = null;
      void listenTauriEvent<string>('marklite-quick-launcher-show', (payload) => {
        const latestPrefs = resolveSavedPreferences();
        // Skip full-document CSS variable rewrite when theme has not changed
        if (appliedThemeIdRef.current !== latestPrefs.themeId) {
          applyThemeToDocument(getThemeById(latestPrefs.themeId));
          appliedThemeIdRef.current = latestPrefs.themeId;
        }
        setClipboardAutoPaste((prev) =>
          prev === latestPrefs.clipboardAutoPaste ? prev : latestPrefs.clipboardAutoPaste
        );
        if (typeof payload === 'string' && payload.trim()) {
          setPanelMode(normalizePanelMode(payload.trim()));
        }
        // Rust already called show() + SetForegroundWindow + set_focus() synchronously;
        // bumping openNonce focuses the search input immediately in the same React commit
        // without an extra IPC round-trip.
        setOpenNonce((n) => n + 1);
      }).then((fn) => {
        unlistenShow = fn;
      });
      void listenTauriEvent<unknown>('marklite-quick-launcher-hide', () => {
        setResetNonce((n) => n + 1);
      }).then((fn) => {
        unlistenHide = fn;
      });
      return () => {
        window.clearTimeout(idleStatusTimer);
        unlistenShow?.();
        unlistenHide?.();
      };
    }
  }, []);

  const commands = useMemo<PaletteCommandItem[]>(() => {
    const launchCmds = buildLaunchPaletteCommands({
      runningStates: runningLaunchServices,
      onAfterRun: () => {
        void hideQuickLauncherWindowNative();
      },
    });
    return [
      ...launchCmds,
      {
        id: 'ql-hide',
        label: tr('隐藏超级面板', 'Hide Super Panel'),
        shortcut: 'Esc',
        run: () => void hideQuickLauncherWindowNative(),
      },
    ];
  }, [openNonce, runningLaunchServices, tr]);

  return (
    <CommandPaletteModal
      open={true}
      focusNonce={openNonce}
      resetNonce={resetNonce}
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
      onClose={() => {
        setResetNonce((n) => n + 1);
        void hideQuickLauncherWindowNative();
      }}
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

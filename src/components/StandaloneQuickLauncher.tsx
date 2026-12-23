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

function resolveSavedThemeId(): ThemeId {
  try {
    const raw =
      window.localStorage.getItem('marklite:theme') ||
      window.localStorage.getItem('marklite-settings-v2');
    if (raw) {
      if (raw.startsWith('{')) {
        const parsed = JSON.parse(raw) as { theme?: ThemeId };
        if (parsed.theme) return parsed.theme;
      } else {
        return raw as ThemeId;
      }
    }
  } catch {
    // ignore
  }
  return 'pure';
}

export const StandaloneQuickLauncher: React.FC = () => {
  const { tr } = useI18n();
  const [openNonce, setOpenNonce] = useState(1);
  const [focusTrigger, setFocusTrigger] = useState(0);
  const [diskStatus, setDiskStatus] = useState<DiskIndexStatus | null>(null);

  useEffect(() => {
    applyThemeToDocument(getThemeById(resolveSavedThemeId()));
    if (isTauriNativeClient()) {
      void focusQuickLauncherWindowNative().then(() => {
        setFocusTrigger((n) => n + 1);
      });
      void getDiskIndexStatusNative().then(setDiskStatus);
      let unlisten: (() => void) | null = null;
      void listenTauriEvent('marklite-quick-launcher-show', () => {
        applyThemeToDocument(getThemeById(resolveSavedThemeId()));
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
      initialMode="apps"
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

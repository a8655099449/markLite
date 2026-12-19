import { useCallback, useEffect, useRef, useState } from 'react';
import { APP_VERSION } from '../constants/version';
import type { EngineChannel } from '../types/editor';
import {
  cancelNativeUpdateDownload,
  getNativeSkippedUpdateVersions,
  getNativeUpdateState,
  installNativeDownloadedUpdate,
  isTauriNativeClient,
  skipNativeUpdateVersion,
  startNativeUpdateDownload,
  subscribeNativeUpdateState,
} from '../utils/localFileBridge';
import {
  checkGitHubLatestRelease,
  DESKTOP_UPDATE_CHECK_COOLDOWN_MS,
  detectClientOs,
  parseGitHubRepo,
  type DesktopInstallerState,
  type ReleaseUpdateResult,
} from '../utils/updater';
import { safeLocalStorage } from '../utils/safeStorage';

const SKIPPED_VERSIONS_STORAGE_KEY = 'marklite_skipped_update_versions_v1';
const LAST_AUTO_CHECK_STORAGE_KEY = 'marklite_last_auto_update_check_v1';
const AUTO_CHECK_STARTUP_DELAY_MS = 3_000;

export interface DesktopUpdateController {
  updateResult: ReleaseUpdateResult | null;
  checking: boolean;
  installer: DesktopInstallerState;
  nativeInstallerSupported: boolean;
  promptUpdate: ReleaseUpdateResult | null;
  check: (manual?: boolean, refresh?: boolean) => Promise<void>;
  download: () => void;
  cancelDownload: () => void;
  install: (version: string) => void;
  dismissPrompt: () => void;
  skipVersion: (version: string) => void;
}

export function useDesktopUpdate(options: {
  githubRepo: string;
  preferredEngine: EngineChannel;
  autoCheckUpdates: boolean;
}): DesktopUpdateController {
  const { githubRepo, preferredEngine, autoCheckUpdates } = options;

  const [installer, setInstaller] = useState<DesktopInstallerState>({
    status: 'idle',
  });
  const [updateResult, setUpdateResult] = useState<ReleaseUpdateResult | null>(
    null
  );
  const [checking, setChecking] = useState(false);
  const [promptVersion, setPromptVersion] = useState<string | null>(null);

  const dismissedVersionsRef = useRef(new Set<string>());
  const skippedVersionsPromiseRef = useRef<Promise<Set<string>> | null>(null);
  const sequenceRef = useRef(0);
  const checkInFlightRef = useRef(false);

  const nativeInstallerSupported =
    isTauriNativeClient() && detectClientOs() === 'windows';

  const loadSkippedVersions = useCallback(() => {
    if (!skippedVersionsPromiseRef.current) {
      skippedVersionsPromiseRef.current = Promise.resolve()
        .then(async () => {
          const nativeSkipped = await getNativeSkippedUpdateVersions();
          if (nativeSkipped) {
            return new Set(nativeSkipped);
          }
          const raw = safeLocalStorage.getItem(SKIPPED_VERSIONS_STORAGE_KEY);
          const parsed = raw ? (JSON.parse(raw) as unknown) : [];
          return Array.isArray(parsed)
            ? new Set(parsed.filter((v): v is string => typeof v === 'string'))
            : new Set<string>();
        })
        .catch(() => new Set<string>());
    }
    return skippedVersionsPromiseRef.current;
  }, []);

  // Subscribe to native Rust download/verify/install state updates
  useEffect(() => {
    if (!nativeInstallerSupported) return;
    let active = true;
    let changed = false;

    const unsubscribe = subscribeNativeUpdateState<DesktopInstallerState>(
      (next) => {
        changed = true;
        setInstaller(next);
      }
    );

    getNativeUpdateState<DesktopInstallerState>().then((initial) => {
      if (active && !changed && initial) {
        setInstaller(initial);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [nativeInstallerSupported]);

  const applyResult = useCallback(
    async (
      result: ReleaseUpdateResult,
      manual: boolean,
      requestId: number
    ) => {
      const skipped = await loadSkippedVersions();
      if (requestId !== sequenceRef.current) return;

      setUpdateResult(result);

      if (result.status !== 'update-available' || !result.latestVersion) {
        setPromptVersion(null);
        return;
      }

      const latest = result.latestVersion;
      if (
        !manual &&
        !skipped.has(latest) &&
        !dismissedVersionsRef.current.has(latest)
      ) {
        setPromptVersion(latest);
      }
    },
    [loadSkippedVersions]
  );

  const check = useCallback(
    async (manual = true, refresh = manual) => {
      if (checkInFlightRef.current) return;
      checkInFlightRef.current = true;
      const requestId = ++sequenceRef.current;
      setChecking(true);
      try {
        const result = await checkGitHubLatestRelease(
          githubRepo,
          APP_VERSION,
          preferredEngine,
          { refresh }
        );
        await applyResult(result, manual, requestId);
      } finally {
        checkInFlightRef.current = false;
        setChecking(false);
      }
    },
    [applyResult, githubRepo, preferredEngine]
  );

  // Startup auto-check only (no background polling) with a 24h cooldown to avoid GitHub rate limits
  useEffect(() => {
    if (!autoCheckUpdates) return;
    if (!parseGitHubRepo(githubRepo)) return;

    const lastRaw = safeLocalStorage.getItem(LAST_AUTO_CHECK_STORAGE_KEY);
    const lastCheckedAt = lastRaw ? Number(lastRaw) : 0;
    if (
      Number.isFinite(lastCheckedAt) &&
      lastCheckedAt > 0 &&
      Date.now() - lastCheckedAt < DESKTOP_UPDATE_CHECK_COOLDOWN_MS
    ) {
      return;
    }

    const timerId = window.setTimeout(() => {
      safeLocalStorage.setItem(LAST_AUTO_CHECK_STORAGE_KEY, String(Date.now()));
      void check(false, false);
    }, AUTO_CHECK_STARTUP_DELAY_MS);

    return () => {
      window.clearTimeout(timerId);
    };
  }, [autoCheckUpdates, check, githubRepo]);

  const download = useCallback(() => {
    if (
      !nativeInstallerSupported ||
      updateResult?.status !== 'update-available' ||
      !updateResult.latestVersion ||
      !updateResult.matchedAsset
    ) {
      return;
    }

    const asset = updateResult.matchedAsset;
    void startNativeUpdateDownload({
      version: updateResult.latestVersion,
      downloadUrl: asset.browserDownloadUrl,
      fileName: asset.name,
      expectedSha256: asset.sha256,
      expectedSize: asset.size,
    }).catch((err) => {
      setInstaller({
        status: 'error',
        message:
          err instanceof Error ? err.message : '启动更新下载失败，请重试。',
      });
    });
  }, [nativeInstallerSupported, updateResult]);

  const cancelDownload = useCallback(() => {
    void cancelNativeUpdateDownload().catch(() => {});
  }, []);

  const install = useCallback(
    (version: string) => {
      if (!nativeInstallerSupported) return;
      void installNativeDownloadedUpdate(version).catch((err) => {
        setInstaller({
          status: 'error',
          message:
            err instanceof Error ? err.message : '无法启动安装程序，请重试。',
        });
      });
    },
    [nativeInstallerSupported]
  );

  const dismissPrompt = useCallback(() => {
    if (promptVersion) {
      dismissedVersionsRef.current.add(promptVersion);
    }
    setPromptVersion(null);
  }, [promptVersion]);

  const skipVersion = useCallback(
    (version: string) => {
      dismissedVersionsRef.current.add(version);
      setPromptVersion(null);
      void loadSkippedVersions().then(async (skipped) => {
        if (skipped.has(version)) return;
        skipped.add(version);
        const savedNatively = await skipNativeUpdateVersion(version).catch(
          () => false
        );
        if (!savedNatively) {
          safeLocalStorage.setItem(
            SKIPPED_VERSIONS_STORAGE_KEY,
            JSON.stringify([...skipped])
          );
        }
      });
    },
    [loadSkippedVersions]
  );

  const promptUpdate =
    updateResult?.status === 'update-available' &&
    updateResult.latestVersion === promptVersion
      ? updateResult
      : null;

  return {
    updateResult,
    checking,
    installer,
    nativeInstallerSupported,
    promptUpdate,
    check,
    download,
    cancelDownload,
    install,
    dismissPrompt,
    skipVersion,
  };
}

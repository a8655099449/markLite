import React from 'react';
import { CheckCircle2, Download, RefreshCw, RotateCcw, X } from './ThemedIcons';
import { useI18n } from '../i18n';
import type { DesktopUpdateController } from '../hooks/useDesktopUpdate';
import {
  formatByteSize,
  formatTransferSpeed,
  type ReleaseUpdateResult,
} from '../utils/updater';

interface UpdateControlsProps {
  update: ReleaseUpdateResult;
  controller: DesktopUpdateController;
}

export const UpdateControls: React.FC<UpdateControlsProps> = ({
  update,
  controller,
}) => {
  const { tr } = useI18n();
  const {
    installer,
    nativeInstallerSupported,
    download,
    cancelDownload,
    install,
  } = controller;

  const asset = update.matchedAsset;
  const latestVersion = update.latestVersion || '';

  if (installer.status === 'downloading') {
    const percent =
      installer.total > 0
        ? Math.min(100, Math.floor((installer.received / installer.total) * 100))
        : undefined;

    return (
      <div className="flex flex-1 min-w-[200px] items-center gap-2.5">
        <div className="flex-1 min-w-0 space-y-1">
          <div className="flex items-center justify-between gap-2 text-[11px] text-ink-secondary tabular-nums">
            <span>
              {percent === undefined
                ? tr(
                    `正在连接下载 v${installer.version}…`,
                    `Connecting to download v${installer.version}…`
                  )
                : tr(
                    `下载 v${installer.version} · ${percent}%`,
                    `Downloading v${installer.version} · ${percent}%`
                  )}
            </span>
            {installer.bytesPerSecond > 0 && (
              <span className="text-ink-muted">
                {formatTransferSpeed(installer.bytesPerSecond)}
              </span>
            )}
          </div>
          <div className="h-1.5 w-full rounded-full bg-subtle overflow-hidden">
            <div
              className={`h-full bg-accent transition-all duration-200 ${
                percent === undefined ? 'w-1/3 animate-pulse' : ''
              }`}
              style={percent !== undefined ? { width: `${percent}%` } : undefined}
            />
          </div>
        </div>
        <button
          type="button"
          onClick={cancelDownload}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-hairline text-xs text-ink-secondary hover:text-ink hover:bg-subtle transition-colors cursor-pointer shrink-0 whitespace-nowrap"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{tr('取消', 'Cancel')}</span>
        </button>
      </div>
    );
  }

  if (installer.status === 'verifying' || installer.status === 'installing') {
    return (
      <span
        role="status"
        className="inline-flex items-center gap-1.5 text-xs text-ink-secondary"
      >
        <RefreshCw className="w-3.5 h-3.5 animate-spin text-accent" aria-hidden="true" />
        <span>
          {installer.status === 'verifying'
            ? tr(
                `正在校验 v${installer.version} (SHA-256)…`,
                `Verifying v${installer.version} (SHA-256)…`
              )
            : tr(
                `正在重启并安装 v${installer.version}…`,
                `Restarting & installing v${installer.version}…`
              )}
        </span>
      </span>
    );
  }

  if (installer.status === 'ready') {
    const matchesLatest = installer.version === latestVersion;
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 text-[11px] text-ink-muted">
          <CheckCircle2 className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
          <span>
            {installer.signed
              ? tr('数字签名已验证', 'Signature verified')
              : tr('未签名 · SHA-256 已校验', 'Unsigned · SHA-256 verified')}
          </span>
        </span>
        <button
          type="button"
          onClick={() => install(installer.version)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent text-accent-fg text-xs font-medium hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>
            {matchesLatest
              ? tr('重启并更新', 'Restart & Update')
              : tr(
                  `重启并更新至 v${installer.version}`,
                  `Restart & Update to v${installer.version}`
                )}
          </span>
        </button>
        {!matchesLatest && asset && (
          <button
            type="button"
            onClick={download}
            className="px-2.5 py-1.5 rounded-lg border border-hairline text-xs text-ink-secondary hover:text-ink hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
          >
            {tr(`下载 v${latestVersion}`, `Download v${latestVersion}`)}
          </button>
        )}
      </div>
    );
  }

  if (!nativeInstallerSupported || !asset) {
    if (!asset) return null;
    return (
      <a
        href={asset.browserDownloadUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent text-accent-fg text-xs font-medium hover:opacity-90 transition-opacity whitespace-nowrap"
      >
        <Download className="w-3.5 h-3.5" aria-hidden="true" />
        <span>{tr(`下载 ${asset.name}`, `Download ${asset.name}`)}</span>
        {asset.size > 0 && (
          <span className="opacity-85 tabular-nums">
            ({formatByteSize(asset.size)})
          </span>
        )}
      </a>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {installer.status === 'error' && (
        <p role="alert" className="basis-full text-xs text-red-500">
          {installer.message}
        </p>
      )}
      <button
        type="button"
        onClick={download}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent text-accent-fg text-xs font-medium hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap"
      >
        <Download className="w-3.5 h-3.5" aria-hidden="true" />
        <span>
          {installer.status === 'error'
            ? tr('重试下载', 'Retry Download')
            : tr(`更新至 v${latestVersion}`, `Update to v${latestVersion}`)}
        </span>
        {asset.size > 0 && (
          <span className="opacity-85 tabular-nums">
            ({formatByteSize(asset.size)})
          </span>
        )}
      </button>

      {installer.status === 'error' && (
        <a
          href={asset.browserDownloadUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="px-2.5 py-1.5 rounded-lg border border-hairline text-xs text-ink-secondary hover:text-ink hover:bg-subtle transition-colors whitespace-nowrap"
        >
          {tr('手动下载安装包', 'Manual Download')}
        </a>
      )}
    </div>
  );
};

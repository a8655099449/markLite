import React, { useEffect } from 'react';
import { ArrowUpRight, X } from './ThemedIcons';
import { useI18n } from '../i18n';
import type { DesktopUpdateController } from '../hooks/useDesktopUpdate';
import { ReleaseNotes } from './ReleaseNotes';
import { UpdateControls } from './UpdateControls';

interface UpdateDialogProps {
  controller: DesktopUpdateController;
}

export const UpdateDialog: React.FC<UpdateDialogProps> = ({ controller }) => {
  const { isEn, tr } = useI18n();
  const { promptUpdate, installer, dismissPrompt, skipVersion } = controller;

  useEffect(() => {
    if (!promptUpdate) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        dismissPrompt();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dismissPrompt, promptUpdate]);

  if (!promptUpdate || !promptUpdate.latestVersion) return null;

  const downloading =
    installer.status === 'downloading' || installer.status === 'verifying';
  const updateStarted =
    'version' in installer && installer.version === promptUpdate.latestVersion;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/35 flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          dismissPrompt();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="update-dialog-title"
        className="w-full max-w-lg max-h-[85vh] rounded-2xl bg-surface border border-hairline text-ink flex flex-col overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-hairline flex items-center justify-between shrink-0">
          <div>
            <h2
              id="update-dialog-title"
              className="text-sm font-semibold text-ink"
            >
              {tr(
                `发现新版本 v${promptUpdate.latestVersion}`,
                `New Version Available v${promptUpdate.latestVersion}`
              )}
            </h2>
            <p className="text-[11px] text-ink-muted mt-0.5 tabular-nums">
              {tr(
                `当前版本 v${promptUpdate.currentVersion}`,
                `Current v${promptUpdate.currentVersion}`
              )}
              {promptUpdate.publishedAt
                ? tr(
                    ` · 发布于 ${new Date(promptUpdate.publishedAt).toLocaleDateString('zh-CN')}`,
                    ` · Released ${new Date(promptUpdate.publishedAt).toLocaleDateString(
                      isEn ? 'en-US' : 'zh-CN'
                    )}`
                  )
                : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={dismissPrompt}
            aria-label={tr('关闭更新提示', 'Close update dialog')}
            className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-ink-secondary">
              {tr('版本更新内容', 'Release Notes')}
            </h3>
            {promptUpdate.htmlUrl && (
              <a
                href={promptUpdate.htmlUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-0.5 text-xs text-ink-secondary hover:text-ink underline underline-offset-4"
              >
                <span>{tr('查看发行页', 'View Release')}</span>
                <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
              </a>
            )}
          </div>
          <div className="rounded-xl border border-hairline bg-canvas p-3.5">
            <ReleaseNotes notes={promptUpdate.notes} />
          </div>
        </div>

        <div className="px-5 py-3 border-t border-hairline flex flex-wrap items-center justify-end gap-2 shrink-0">
          {!updateStarted && (
            <button
              type="button"
              onClick={() => skipVersion(promptUpdate.latestVersion!)}
              className="mr-auto px-2.5 py-1.5 rounded-lg text-xs text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
            >
              {tr('跳过此版本', 'Skip This Version')}
            </button>
          )}
          <button
            type="button"
            onClick={dismissPrompt}
            className="px-3 py-1.5 rounded-lg border border-hairline text-xs text-ink-secondary hover:text-ink hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
          >
            {downloading ? tr('后台下载', 'Download in Background') : tr('稍后', 'Later')}
          </button>
          <UpdateControls update={promptUpdate} controller={controller} />
        </div>
      </div>
    </div>
  );
};

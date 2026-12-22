import React, { useEffect, useMemo, useState } from 'react';
import { Check, X } from './ThemedIcons';
import { useI18n } from '../i18n';
import { FileTypeIcon } from './FileTypeIcon';
import { StyleIcon } from './StyleIcon';
import {
  ALL_PROJECT_FILE_TYPE_IDS,
  PROJECT_FILE_TYPES,
  PROJECT_TYPE_PRESETS,
  countTreeFilesByProjectType,
  normalizeAllowedFileTypes,
  type FilterableTreeNode,
  type ProjectFileTypeId,
} from '../utils/projectFilter';

export interface ProjectSettingsTargetFolder {
  id: string;
  folderName: string;
  rootPath?: string;
  entries: FilterableTreeNode[];
  allowedFileTypes?: ProjectFileTypeId[];
}

interface ProjectSettingsModalProps {
  folder: ProjectSettingsTargetFolder | null;
  onClose: () => void;
  onSaveAllowedFileTypes: (
    folderId: string,
    allowedFileTypes: ProjectFileTypeId[] | undefined
  ) => void;
}

export const ProjectSettingsModal: React.FC<ProjectSettingsModalProps> = ({
  folder,
  onClose,
  onSaveAllowedFileTypes,
}) => {
  const { isEn, tr } = useI18n();
  const [selectedSet, setSelectedSet] = useState<Set<ProjectFileTypeId>>(() => {
    const init = folder?.allowedFileTypes?.length
      ? folder.allowedFileTypes
      : ALL_PROJECT_FILE_TYPE_IDS;
    return new Set<ProjectFileTypeId>(init);
  });

  useEffect(() => {
    if (!folder) return;
    const init = folder.allowedFileTypes?.length
      ? folder.allowedFileTypes
      : ALL_PROJECT_FILE_TYPE_IDS;
    setSelectedSet(new Set<ProjectFileTypeId>(init));
  }, [folder]);

  useEffect(() => {
    if (!folder) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [folder, onClose]);

  const typeCounts = useMemo(
    () =>
      folder
        ? countTreeFilesByProjectType(folder.entries)
        : { total: 0, byType: {} as Record<ProjectFileTypeId, number> },
    [folder]
  );

  const visibleFileCount = useMemo(() => {
    let sum = 0;
    for (const id of selectedSet) {
      sum += typeCounts.byType[id] || 0;
    }
    return sum;
  }, [selectedSet, typeCounts]);

  if (!folder) return null;

  const isAllSelected = selectedSet.size === ALL_PROJECT_FILE_TYPE_IDS.length;
  const isEmptySelection = selectedSet.size === 0;

  const toggleType = (typeId: ProjectFileTypeId) => {
    setSelectedSet((prev) => {
      const next = new Set(prev);
      if (next.has(typeId)) {
        next.delete(typeId);
      } else {
        next.add(typeId);
      }
      return next;
    });
  };

  const matchesPreset = (presetTypes: readonly ProjectFileTypeId[]): boolean => {
    if (selectedSet.size !== presetTypes.length) return false;
    return presetTypes.every((t) => selectedSet.has(t));
  };

  const handleSave = () => {
    if (isEmptySelection) return;
    const normalized = normalizeAllowedFileTypes(Array.from(selectedSet));
    onSaveAllowedFileTypes(folder.id, normalized);
    onClose();
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="project-settings-modal-title"
        className="w-full max-w-xl rounded-2xl border border-hairline bg-surface text-ink shadow-xl flex flex-col max-h-[86vh] overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-hairline shrink-0">
          <div className="min-w-0 flex items-start gap-2.5">
            <div className="mt-0.5 p-1.5 rounded-lg bg-subtle shrink-0">
              <StyleIcon name="settings" active className="w-4 h-4 shrink-0" />
            </div>
            <div className="min-w-0">
              <h2
                id="project-settings-modal-title"
                className="text-sm font-semibold text-ink truncate"
              >
                {tr(`项目设置 · ${folder.folderName}`, `Project Settings · ${folder.folderName}`)}
              </h2>
              <p
                title={folder.rootPath || folder.folderName}
                className="text-xs text-ink-muted truncate mt-0.5"
              >
                {folder.rootPath || folder.folderName}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={tr('关闭项目设置', 'Close project settings')}
            className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-3.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="text-xs font-medium text-ink">
              {tr('只展示的文件类型', 'Visible File Types')}
            </div>
            <div className="text-xs text-ink-muted tabular-nums">
              <span>
                {tr(
                  `已选 ${selectedSet.size} / ${ALL_PROJECT_FILE_TYPE_IDS.length} 类`,
                  `${selectedSet.size} / ${ALL_PROJECT_FILE_TYPE_IDS.length} types`
                )}
              </span>
              <span aria-hidden="true" className="mx-1.5">
                ·
              </span>
              <span>
                {tr(
                  `展示 ${visibleFileCount} / ${typeCounts.total} 个文件`,
                  `${visibleFileCount} / ${typeCounts.total} files shown`
                )}
              </span>
            </div>
          </div>

          {/* Presets Bar */}
          <div
            role="group"
            aria-label={tr('文件类型快捷预设', 'File type presets')}
            className="flex items-center justify-between gap-1.5 flex-wrap"
          >
            <div className="flex items-center gap-1.5 flex-wrap">
              {PROJECT_TYPE_PRESETS.map((preset) => {
                const active = matchesPreset(preset.types);
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedSet(new Set<ProjectFileTypeId>(preset.types))}
                    className={`px-2.5 py-1 rounded-lg text-[11px] transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-accent text-accent-fg font-medium'
                        : 'bg-subtle text-ink-secondary hover:text-ink hover:bg-hover'
                    }`}
                  >
                    {isEn ? preset.labelEn : preset.label}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => setSelectedSet(new Set())}
              className="px-2 py-1 rounded-lg text-[11px] text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
            >
              {tr('清空重选', 'Clear All')}
            </button>
          </div>

          {/* 12 Fine-Grained File Types Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {PROJECT_FILE_TYPES.map((opt) => {
              const checked = selectedSet.has(opt.id);
              const count = typeCounts.byType[opt.id] || 0;
              const optLabel = isEn ? opt.labelEn : opt.label;
              return (
                <label
                  key={opt.id}
                  className={`flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl border transition-colors cursor-pointer select-none ${
                    checked
                      ? 'border-hairline bg-subtle/45 hover:bg-subtle/80 text-ink'
                      : 'border-hairline/70 bg-transparent text-ink-muted opacity-65 hover:opacity-95 hover:bg-subtle/25'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleType(opt.id)}
                      aria-label={optLabel}
                      className="sr-only"
                    />
                    <span
                      aria-hidden="true"
                      className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors ${
                        checked
                          ? 'bg-accent border-accent text-accent-fg'
                          : 'border-hairline bg-surface'
                      }`}
                    >
                      {checked && <Check className="w-3 h-3" />}
                    </span>
                    <FileTypeIcon
                      fileName={opt.sampleFileName}
                      className="w-4 h-4 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-medium truncate">{optLabel}</div>
                      <div className="text-[11px] text-ink-muted truncate">
                        {opt.extensionsLabel}
                      </div>
                    </div>
                  </div>

                  <span
                    className={`text-xs tabular-nums shrink-0 ${
                      count > 0 ? 'text-ink-secondary font-medium' : 'text-ink-muted/60'
                    }`}
                  >
                    {count}
                  </span>
                </label>
              );
            })}
          </div>

          {isEmptySelection && (
            <p role="alert" className="text-xs text-amber-600 dark:text-amber-400">
              {tr(
                '请至少勾选一种要在该项目目录树中展示的文件类型。',
                'Select at least one file type to display in this project tree.'
              )}
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-t border-hairline bg-surface shrink-0">
          <div>
            {!isAllSelected && (
              <button
                type="button"
                onClick={() => {
                  onSaveAllowedFileTypes(folder.id, undefined);
                  onClose();
                }}
                className="px-2.5 py-1.5 rounded-lg text-xs text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
              >
                {tr('恢复展示全部', 'Reset to All Types')}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg border border-hairline text-xs text-ink-secondary hover:text-ink hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
            >
              {tr('取消', 'Cancel')}
            </button>
            <button
              type="button"
              disabled={isEmptySelection}
              onClick={handleSave}
              className="px-4 py-1.5 rounded-lg bg-accent text-accent-fg text-xs font-medium hover:opacity-90 disabled:opacity-40 transition-opacity cursor-pointer whitespace-nowrap"
            >
              {tr('保存设置', 'Save Settings')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

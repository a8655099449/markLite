import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, X } from './ThemedIcons';
import {
  CREATABLE_FILE_TYPES,
  localizeCreatableFileType,
  previewWorkspaceCreationTarget,
  replaceTypedExtensionForType,
  type CreatableFileTypeId,
  type WorkspaceCreationPreview,
} from '../utils/newFileTemplates';
import { useI18n } from '../i18n';
import { FileTypeIcon } from './FileTypeIcon';
import { StyleIcon } from './StyleIcon';

export interface InlineWorkspaceCreatorProps {
  mode: 'file' | 'dir';
  selectedType: CreatableFileTypeId;
  draft: string;
  existingSiblingNames: readonly string[];
  canCreateDir: boolean;
  indentPx?: number;
  onDraftChange: (next: string) => void;
  onSelectType: (nextType: CreatableFileTypeId) => void;
  onModeChange: (nextMode: 'file' | 'dir') => void;
  onSubmit: (preview: WorkspaceCreationPreview) => void;
  onCancel: () => void;
}

export const InlineWorkspaceCreator: React.FC<InlineWorkspaceCreatorProps> = ({
  mode,
  selectedType,
  draft,
  existingSiblingNames,
  canCreateDir,
  indentPx = 12,
  onDraftChange,
  onSelectType,
  onModeChange,
  onSubmit,
  onCancel,
}) => {
  const { language, tr } = useI18n();
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dropdownWrapperRef = useRef<HTMLDivElement>(null);
  const [typeMenuOpen, setTypeMenuOpen] = useState(false);

  const preview = useMemo(
    () =>
      previewWorkspaceCreationTarget({
        rawInput: draft,
        mode,
        selectedType,
        existingSiblingNames,
      }),
    [draft, existingSiblingNames, mode, selectedType, language]
  );

  const latestRef = useRef({ draft, preview, onSubmit, onCancel });
  latestRef.current = { draft, preview, onSubmit, onCancel };

  // Auto-focus input on mount
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  // Close type dropdown when clicking inside creator outside the dropdown,
  // and submit/cancel when clicking outside the creator entirely
  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      const el = containerRef.current;
      if (!el) return;
      if (el.contains(target)) {
        if (
          dropdownWrapperRef.current &&
          !dropdownWrapperRef.current.contains(target)
        ) {
          setTypeMenuOpen(false);
        }
        return;
      }
      const {
        draft: curDraft,
        preview: curPreview,
        onSubmit: submit,
        onCancel: cancel,
      } = latestRef.current;
      if (curDraft.trim() && !curPreview.isDuplicate) {
        submit(curPreview);
      } else {
        cancel();
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    return () => window.removeEventListener('mousedown', handlePointerDown);
  }, []);

  const cycleTargets = useMemo<Array<CreatableFileTypeId | 'dir'>>(() => {
    const items: Array<CreatableFileTypeId | 'dir'> = CREATABLE_FILE_TYPES.map(
      (opt) => opt.id
    );
    if (canCreateDir) {
      items.push('dir');
    }
    return items;
  }, [canCreateDir]);

  const handleCycleTarget = (step: 1 | -1) => {
    const currentKey: CreatableFileTypeId | 'dir' =
      preview.effectiveMode === 'dir' ? 'dir' : preview.effectiveTypeId;
    const idx = Math.max(0, cycleTargets.indexOf(currentKey));
    const nextKey =
      cycleTargets[(idx + step + cycleTargets.length) % cycleTargets.length];
    if (nextKey === 'dir') {
      onModeChange('dir');
      if (draft.trim()) {
        onDraftChange(draft.replace(/[\\/]+$/, ''));
      }
    } else {
      onModeChange('file');
      onSelectType(nextKey);
      onDraftChange(replaceTypedExtensionForType(draft, nextKey));
    }
  };

  const activeBadgeText =
    preview.effectiveMode === 'dir'
      ? tr('文件夹', 'Folder')
      : preview.extBadge;

  return (
    <div
      ref={containerRef}
      style={{ paddingLeft: `${indentPx}px` }}
      className="pr-1.5 py-1"
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
    >
      <div
        role="region"
        aria-label={tr('快速新建文件或文件夹', 'Quick create file or folder')}
        className="rounded-lg border border-hairline bg-surface p-2 space-y-1.5 shadow-xs"
      >
        {/* Row 1: [Live Icon + Filename Input] + [Type Dropdown (.md ▾)] */}
        <div className="flex items-center gap-1.5">
          <div
            className={`min-w-0 flex-1 h-7 px-2 rounded-md border bg-canvas flex items-center gap-1.5 transition-colors ${
              preview.isDuplicate
                ? 'border-rose-500/75'
                : 'border-hairline focus-within:border-accent'
            }`}
          >
            {preview.effectiveMode === 'dir' ? (
              <StyleIcon
                name="folder-plus"
                active
                className="w-3.5 h-3.5 shrink-0"
              />
            ) : (
              <FileTypeIcon
                kind={preview.docKind}
                fileName={preview.finalLeafName}
                className="w-3.5 h-3.5 shrink-0"
              />
            )}

            <input
              ref={inputRef}
              type="text"
              value={draft}
              onChange={(e) => onDraftChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  setTypeMenuOpen(false);
                  if (!preview.isDuplicate) {
                    onSubmit(preview);
                  }
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  if (typeMenuOpen) {
                    setTypeMenuOpen(false);
                  } else {
                    onCancel();
                  }
                } else if (e.key === 'Tab') {
                  e.preventDefault();
                  handleCycleTarget(e.shiftKey ? -1 : 1);
                }
              }}
              placeholder={preview.defaultPlaceholderStem}
              aria-label={
                preview.effectiveMode === 'dir'
                  ? tr('新文件夹名称', 'New folder name')
                  : tr('新文件名称', 'New file name')
              }
              className="min-w-0 flex-1 bg-transparent text-xs text-ink placeholder:text-ink-muted/65 focus:outline-none"
            />

            {draft.length > 0 && (
              <button
                type="button"
                tabIndex={-1}
                aria-label={tr('清空输入', 'Clear input')}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onDraftChange('');
                  inputRef.current?.focus();
                }}
                className="p-0.5 rounded text-ink-muted hover:text-ink hover:bg-subtle cursor-pointer shrink-0"
              >
                <X className="w-3 h-3" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Right Type Dropdown Trigger & Anchored Popover */}
          <div ref={dropdownWrapperRef} className="relative shrink-0">
            <button
              type="button"
              aria-haspopup="listbox"
              aria-expanded={typeMenuOpen}
              aria-label={tr('选择新建类型', 'Select file type')}
              title={tr('选择文件类型（或按 Tab 切换）', 'Select file type (or press Tab)')}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setTypeMenuOpen((prev) => !prev)}
              className={`h-7 px-2 rounded-md border text-[11px] font-mono text-ink inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                typeMenuOpen
                  ? 'border-accent bg-accent/10 text-accent'
                  : 'border-hairline bg-subtle/75 hover:bg-hover'
              }`}
            >
              <span>{activeBadgeText}</span>
              <ChevronDown
                className={`w-3 h-3 text-ink-muted shrink-0 transition-transform ${
                  typeMenuOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            {typeMenuOpen && (
              <div
                role="listbox"
                aria-label={tr('新建文件类型列表', 'Creatable file types')}
                className="absolute right-0 top-full mt-1 w-44 max-h-64 overflow-y-auto rounded-xl border border-hairline bg-surface p-1 shadow-lg text-xs text-ink z-50"
              >
                {CREATABLE_FILE_TYPES.map((opt) => {
                  const localized = localizeCreatableFileType(opt, language);
                  const isSelected =
                    preview.effectiveMode === 'file' &&
                    preview.effectiveTypeId === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      title={`${localized.label} (${opt.ext}) — ${localized.description}`}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        onModeChange('file');
                        onSelectType(opt.id);
                        onDraftChange(replaceTypedExtensionForType(draft, opt.id));
                        setTypeMenuOpen(false);
                        inputRef.current?.focus();
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left transition-colors cursor-pointer whitespace-nowrap ${
                        isSelected
                          ? 'bg-accent/12 text-accent font-medium'
                          : 'text-ink hover:bg-subtle'
                      }`}
                    >
                      <span className="min-w-0 flex items-center gap-1.5">
                        <FileTypeIcon
                          kind={opt.docKind}
                          fileName={opt.sampleFileName}
                          className="w-3.5 h-3.5 shrink-0"
                        />
                        <span className="truncate">{localized.label}</span>
                      </span>
                      <span className="flex items-center gap-1 shrink-0">
                        <span className="text-[10px] font-mono text-ink-muted">
                          {opt.ext}
                        </span>
                        {isSelected && (
                          <Check className="w-3 h-3 text-accent shrink-0" aria-hidden="true" />
                        )}
                      </span>
                    </button>
                  );
                })}

                {canCreateDir && (
                  <>
                    <div className="my-1 h-px bg-hairline" aria-hidden="true" />
                    <button
                      type="button"
                      role="option"
                      aria-selected={preview.effectiveMode === 'dir'}
                      title={tr(
                        '新建子文件夹（也可直接在末尾输入 /）',
                        'Create subfolder (or end name with /)'
                      )}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        onModeChange('dir');
                        if (draft.trim()) {
                          onDraftChange(draft.replace(/[\\/]+$/, ''));
                        }
                        setTypeMenuOpen(false);
                        inputRef.current?.focus();
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left transition-colors cursor-pointer whitespace-nowrap ${
                        preview.effectiveMode === 'dir'
                          ? 'bg-accent/12 text-accent font-medium'
                          : 'text-ink hover:bg-subtle'
                      }`}
                    >
                      <span className="min-w-0 flex items-center gap-1.5">
                        <StyleIcon
                          name="folder-plus"
                          active={preview.effectiveMode === 'dir'}
                          className="w-3.5 h-3.5 shrink-0"
                        />
                        <span className="truncate">{tr('文件夹', 'Folder')}</span>
                      </span>
                      <span className="flex items-center gap-1 shrink-0">
                        <span className="text-[10px] font-mono text-ink-muted">/</span>
                        {preview.effectiveMode === 'dir' && (
                          <Check className="w-3 h-3 text-accent shrink-0" aria-hidden="true" />
                        )}
                      </span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Row 2: Live Target Preview / Conflict Alert + Action Buttons */}
        <div className="flex items-center justify-between gap-1.5 pt-0.5">
          {preview.isDuplicate ? (
            <span
              role="alert"
              className="min-w-0 flex-1 truncate text-[11px] text-rose-600 dark:text-rose-400"
              title={tr(
                `当前目录已存在 ${preview.finalLeafName}`,
                `${preview.finalLeafName} already exists in this folder`
              )}
            >
              {tr(
                `已存在 ${preview.finalLeafName}`,
                `${preview.finalLeafName} already exists`
              )}
            </span>
          ) : (
            <span
              className="min-w-0 flex-1 truncate text-[11px] text-ink-muted"
              title={tr(
                `将创建：${preview.displayPath}（按 Tab 可循环切换类型）`,
                `Will create: ${preview.displayPath} (press Tab to cycle type)`
              )}
            >
              {draft.trim() ? (
                <span className="font-mono">→ {preview.displayPath}</span>
              ) : (
                tr('回车即建', 'Enter to create')
              )}
            </span>
          )}

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={onCancel}
              className="h-6 px-2 rounded text-[11px] text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {tr('取消', 'Cancel')}
            </button>
            <button
              type="button"
              disabled={preview.isDuplicate}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (!preview.isDuplicate) {
                  setTypeMenuOpen(false);
                  onSubmit(preview);
                }
              }}
              className="h-6 px-2.5 rounded bg-accent text-accent-fg text-[11px] font-medium hover:opacity-90 disabled:opacity-40 transition-opacity cursor-pointer whitespace-nowrap shrink-0"
            >
              {tr('创建', 'Create')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

/**
 * Pure helpers for the Markdown body EditorContextMenu positioning and item states.
 */

export interface ContextMenuPosition {
  x: number;
  y: number;
}

export function clampContextMenuPosition(
  clientX: number,
  clientY: number,
  menuWidth: number,
  menuHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  margin: number = 8
): ContextMenuPosition {
  const maxX = Math.max(margin, viewportWidth - menuWidth - margin);
  const maxY = Math.max(margin, viewportHeight - menuHeight - margin);
  return {
    x: Math.max(margin, Math.min(clientX, maxX)),
    y: Math.max(margin, Math.min(clientY, maxY)),
  };
}

export interface EditorContextMenuItemStates {
  formatDisabled: boolean;
  formatDisabledReason?: string;
  cutDisabled: boolean;
  copyDisabled: boolean;
  pasteDisabled: boolean;
  selectAllDisabled: boolean;
}

export function resolveEditorContextMenuStates(params: {
  readOnly: boolean;
  editable: boolean;
  hasSelection: boolean;
  canFormatMarkdown: boolean;
}): EditorContextMenuItemStates {
  const { readOnly, editable, hasSelection, canFormatMarkdown } = params;
  const formatDisabled = readOnly || !canFormatMarkdown;
  const formatDisabledReason = readOnly
    ? '当前文档为只读状态，无法整理格式'
    : !canFormatMarkdown
      ? '仅支持整理 Markdown 文稿'
      : undefined;

  return {
    formatDisabled,
    formatDisabledReason,
    cutDisabled: readOnly || !editable || !hasSelection,
    copyDisabled: !hasSelection,
    pasteDisabled: readOnly || !editable,
    selectAllDisabled: false,
  };
}

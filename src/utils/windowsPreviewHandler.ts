/**
 * Pure metadata & status helpers for the Windows File Explorer Preview Pane
 * COM handler (`marklite_preview.dll`).
 */

export type WindowsPreviewGroupId = 'markdown' | 'images' | 'structured';

export interface WindowsPreviewGroupMeta {
  id: WindowsPreviewGroupId;
  title: string;
  description: string;
  extensions: readonly string[];
}

export interface WindowsPreviewEnabledGroups {
  markdown: boolean;
  images: boolean;
  structured: boolean;
}

export interface WindowsPreviewHandlerStatus {
  supported: boolean;
  dllInstalled: boolean;
  dllPath: string | null;
  enabledGroups: WindowsPreviewEnabledGroups;
}

export const WINDOWS_PREVIEW_HANDLER_CLSID =
  '{8F4B9A2C-6E31-4D7A-9C52-7B1E4F8A2D60}';

export const WINDOWS_PREVIEW_GROUPS: readonly WindowsPreviewGroupMeta[] = [
  {
    id: 'markdown',
    title: 'Markdown 文档预览',
    description: '在资源管理器右侧直接渲染标题、列表、任务项与代码块（.md / .markdown）',
    extensions: ['.md', '.markdown'],
  },
  {
    id: 'images',
    title: '图片文件预览',
    description: '高画质自适应居中看图，支持滚轮缩放与像素/体积状态栏（.png / .jpg / .gif / .bmp / .ico）',
    extensions: ['.png', '.jpg', '.jpeg', '.gif', '.bmp', '.ico'],
  },
  {
    id: 'structured',
    title: '配置与日志预览',
    description: '带行号与语法着色的结构化文本预览（.json / .yaml / .toml / .ini / .log / .csv）',
    extensions: ['.json', '.yaml', '.yml', '.toml', '.ini', '.log', '.csv', '.tsv'],
  },
];

export const DEFAULT_WINDOWS_PREVIEW_STATUS: WindowsPreviewHandlerStatus = {
  supported: false,
  dllInstalled: false,
  dllPath: null,
  enabledGroups: {
    markdown: false,
    images: false,
    structured: false,
  },
};

export function normalizeWindowsPreviewStatus(
  raw: Partial<WindowsPreviewHandlerStatus> | null | undefined
): WindowsPreviewHandlerStatus {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_WINDOWS_PREVIEW_STATUS,
      enabledGroups: { ...DEFAULT_WINDOWS_PREVIEW_STATUS.enabledGroups },
    };
  }
  return {
    supported: Boolean(raw.supported),
    dllInstalled: Boolean(raw.dllInstalled),
    dllPath: typeof raw.dllPath === 'string' && raw.dllPath.trim() ? raw.dllPath : null,
    enabledGroups: {
      markdown: Boolean(raw.enabledGroups?.markdown),
      images: Boolean(raw.enabledGroups?.images),
      structured: Boolean(raw.enabledGroups?.structured),
    },
  };
}

export function countEnabledWindowsPreviewGroups(
  status: WindowsPreviewHandlerStatus | null | undefined
): number {
  if (!status) return 0;
  let count = 0;
  if (status.enabledGroups.markdown) count += 1;
  if (status.enabledGroups.images) count += 1;
  if (status.enabledGroups.structured) count += 1;
  return count;
}

export function isAnyWindowsPreviewGroupEnabled(
  status: WindowsPreviewHandlerStatus | null | undefined
): boolean {
  return countEnabledWindowsPreviewGroups(status) > 0;
}

export function getWindowsPreviewGroupTitle(group: WindowsPreviewGroupId): string {
  return (
    WINDOWS_PREVIEW_GROUPS.find((item) => item.id === group)?.title ||
    '资源管理器预览'
  );
}

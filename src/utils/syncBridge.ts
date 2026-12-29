import type { MarkdownDocument } from '../types/editor';
import { getDocumentKind } from './docType';
import { buildMarkdownBundleZip } from './knowledgeBundle';

export interface GitRepoStatusResult {
  available: boolean;
  isRepo: boolean;
  branch: string;
  changedCount: number;
  hasRemote: boolean;
  remoteUrl?: string;
  summary: string;
}

export interface GitQuickSyncResult {
  ok: boolean;
  committed: boolean;
  pushed: boolean;
  pulled: boolean;
  message: string;
  backupPath?: string;
  conflictFiles?: string[];
}

export interface GitCloneResult {
  ok: boolean;
  localPath: string;
  branch: string;
  message: string;
}

export interface GitInitLinkResult {
  ok: boolean;
  initialized: boolean;
  committed: boolean;
  pushed: boolean;
  branch: string;
  remoteUrl: string;
  message: string;
  backupPath?: string;
  conflictFiles?: string[];
}

export interface WebDavConfig {
  endpoint: string;
  username?: string;
  password?: string;
  remoteDir?: string;
}

interface TauriGlobalLike {
  __TAURI__?: {
    core?: {
      invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
    };
    invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
  __TAURI_INTERNALS__?: {
    invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
}

function getInvoke() {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as TauriGlobalLike;
  if (win.__TAURI__?.core?.invoke) return win.__TAURI__.core.invoke.bind(win.__TAURI__.core);
  if (win.__TAURI__?.invoke) return win.__TAURI__.invoke.bind(win.__TAURI__);
  if (win.__TAURI_INTERNALS__?.invoke) {
    return win.__TAURI_INTERNALS__.invoke.bind(win.__TAURI_INTERNALS__);
  }
  return null;
}

/**
 * Queries system `git` status for an opened local workspace directory on Tauri Desktop.
 * Adds zero binary size to the `< 2MB` Lite package by delegating to the OS git CLI.
 */
export async function queryWorkspaceGitStatus(
  repoDir: string
): Promise<GitRepoStatusResult | null> {
  const invoke = getInvoke();
  if (!invoke || !repoDir.trim()) return null;
  try {
    return await invoke<GitRepoStatusResult>('git_repo_status', {
      repoDir: repoDir.trim(),
    });
  } catch {
    return null;
  }
}

/**
 * Runs a 1-click smart Git sync on Tauri Desktop:
 * - Links/updates `origin` when `remoteUrl` is supplied
 * - Backs up remote content locally before force-pushing if histories are completely unrelated
 * - Preserves both local and remote copies on partial file conflicts and pushes cleanly
 */
export async function runWorkspaceGitQuickSync(params: {
  repoDir: string;
  commitMessage?: string;
  token?: string;
  remoteUrl?: string;
  branch?: string;
}): Promise<GitQuickSyncResult> {
  const invoke = getInvoke();
  if (!invoke) {
    throw new Error('仅原生桌面客户端支持调用系统 Git 同步本地工作区');
  }
  return await invoke<GitQuickSyncResult>('git_quick_sync', {
    repoDir: params.repoDir.trim(),
    commitMessage: params.commitMessage?.trim() || null,
    token: params.token?.trim() || null,
    remoteUrl: params.remoteUrl?.trim() || null,
    branch: params.branch?.trim() || null,
  });
}

/**
 * Pulls latest changes from origin using the local system `git` CLI on Tauri Desktop.
 */
export async function runWorkspaceGitPull(params: {
  repoDir: string;
  branch?: string;
  token?: string;
  remoteUrl?: string;
}): Promise<GitQuickSyncResult> {
  const invoke = getInvoke();
  if (!invoke) {
    throw new Error('仅原生桌面客户端支持调用本地 Git 拉取指令');
  }
  return await invoke<GitQuickSyncResult>('git_pull_repo', {
    repoDir: params.repoDir.trim(),
    branch: params.branch?.trim() || null,
    token: params.token?.trim() || null,
    remoteUrl: params.remoteUrl?.trim() || null,
  });
}

/**
 * Clones a remote Git repository into a selected parent directory via the local system `git` CLI.
 */
export async function runWorkspaceGitClone(params: {
  remoteUrl: string;
  parentDir: string;
  folderName?: string;
  branch?: string;
  token?: string;
}): Promise<GitCloneResult> {
  const invoke = getInvoke();
  if (!invoke) {
    throw new Error('仅原生桌面客户端支持调用本地 Git 克隆仓库');
  }
  return await invoke<GitCloneResult>('git_clone_repo', {
    remoteUrl: params.remoteUrl.trim(),
    parentDir: params.parentDir.trim(),
    folderName: params.folderName?.trim() || null,
    branch: params.branch?.trim() || null,
    token: params.token?.trim() || null,
  });
}

/**
 * Initializes a local workspace directory as a Git repository, links origin, commits, and optionally pushes.
 */
export async function runWorkspaceGitInitAndLink(params: {
  repoDir: string;
  remoteUrl?: string;
  branch?: string;
  commitMessage?: string;
  token?: string;
  pushNow?: boolean;
}): Promise<GitInitLinkResult> {
  const invoke = getInvoke();
  if (!invoke) {
    throw new Error('仅原生桌面客户端支持调用本地 Git 初始化仓库');
  }
  return await invoke<GitInitLinkResult>('git_init_and_link_remote', {
    repoDir: params.repoDir.trim(),
    remoteUrl: params.remoteUrl?.trim() || null,
    branch: params.branch?.trim() || null,
    commitMessage: params.commitMessage?.trim() || null,
    token: params.token?.trim() || null,
    pushNow: params.pushNow ?? true,
  });
}

/**
 * Opens a native folder picker for selecting where to clone a remote Git repository.
 */
export async function pickNativeSyncParentDir(defaultDir?: string): Promise<string | null> {
  const invoke = getInvoke();
  if (!invoke) return null;
  try {
    return await invoke<string | null>('pick_sync_parent_directory', {
      defaultDir: defaultDir?.trim() || null,
    });
  } catch {
    return null;
  }
}

function encodeBasicAuth(username: string, password: string): string {
  const raw = `${username}:${password}`;
  if (typeof btoa === 'function') {
    const utf8 = new TextEncoder().encode(raw);
    let bin = '';
    for (let i = 0; i < utf8.length; i++) bin += String.fromCharCode(utf8[i]);
    return `Basic ${btoa(bin)}`;
  }
  return `Basic ${Buffer.from(raw, 'utf-8').toString('base64')}`;
}

export function buildWebDavTargetUrl(
  config: WebDavConfig,
  fileName: string = 'MarkLite_Backup.zip'
): string {
  const rawEndpoint = config.endpoint.trim();
  if (!rawEndpoint) {
    throw new Error('请先填写 WebDAV 服务地址（例如 https://dav.jianguoyun.com/dav/）');
  }
  if (!/^https?:\/\//i.test(rawEndpoint)) {
    throw new Error('WebDAV 地址必须以 https:// 或 http:// 开头');
  }
  const base = rawEndpoint.replace(/\/+$/, '');
  const cleanDir = (config.remoteDir || 'MarkLite')
    .trim()
    .replace(/^\/+|\/+$/g, '');
  const encodedDir = cleanDir
    ? cleanDir
        .split('/')
        .filter(Boolean)
        .map((seg) => encodeURIComponent(seg))
        .join('/')
    : '';
  const encodedFile = encodeURIComponent(fileName);
  return encodedDir ? `${base}/${encodedDir}/${encodedFile}` : `${base}/${encodedFile}`;
}

function buildWebDavCollectionUrl(config: WebDavConfig): string | null {
  const cleanDir = (config.remoteDir || 'MarkLite')
    .trim()
    .replace(/^\/+|\/+$/g, '');
  if (!cleanDir) return null;
  const base = config.endpoint.trim().replace(/\/+$/, '');
  const encodedDir = cleanDir
    .split('/')
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  return `${base}/${encodedDir}/`;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return typeof btoa === 'function' ? btoa(bin) : Buffer.from(bytes).toString('base64');
}

function base64ToUint8(b64: string): Uint8Array {
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

/**
 * Pushes open Markdown documents + embedded local images as a portable `.zip` snapshot
 * to any standard WebDAV server (坚果云 / Nextcloud / Alist).
 * Uses Rust native HTTP on desktop (bypassing WebView CORS) and standard `fetch` in browsers.
 */
export async function pushBackupToWebDav(params: {
  config: WebDavConfig;
  docs: MarkdownDocument[];
  imageAssets: Record<string, string>;
  fileName?: string;
}): Promise<{ remoteUrl: string; docCount: number; byteLength: number }> {
  const mdDocs = params.docs.filter((d) => getDocumentKind(d) === 'markdown');
  if (mdDocs.length === 0) {
    throw new Error('当前没有可备份的 Markdown 文稿');
  }
  const archiveName = params.fileName || 'MarkLite_Workspace_Backup.zip';
  const targetUrl = buildWebDavTargetUrl(params.config, archiveName);
  const collectionUrl = buildWebDavCollectionUrl(params.config);
  const zipBytes = buildMarkdownBundleZip({
    docs: mdDocs,
    imageAssets: params.imageAssets,
  });

  const invoke = getInvoke();
  if (invoke) {
    await invoke('webdav_put_binary', {
      targetUrl,
      collectionUrl,
      username: params.config.username?.trim() || null,
      password: params.config.password || null,
      base64Data: uint8ToBase64(zipBytes),
    });
    return {
      remoteUrl: targetUrl,
      docCount: mdDocs.length,
      byteLength: zipBytes.length,
    };
  }

  const headers: Record<string, string> = {};
  if (params.config.username?.trim()) {
    headers.Authorization = encodeBasicAuth(
      params.config.username.trim(),
      params.config.password || ''
    );
  }

  if (collectionUrl) {
    try {
      await fetch(collectionUrl, { method: 'MKCOL', headers });
    } catch {
      // Directory may already exist or server may block MKCOL CORS preflight
    }
  }

  let res: Response;
  try {
    res = await fetch(targetUrl, {
      method: 'PUT',
      headers: {
        ...headers,
        'Content-Type': 'application/zip',
      },
      body: zipBytes.slice().buffer,
    });
  } catch {
    throw new Error(
      '连接 WebDAV 失败（网页端受浏览器跨域 CORS 限制，坚果云等无 CORS 头服务建议在桌面客户端中使用）'
    );
  }

  if (!res.ok) {
    throw new Error(`WebDAV 上传失败 (HTTP ${res.status})`);
  }

  return {
    remoteUrl: targetUrl,
    docCount: mdDocs.length,
    byteLength: zipBytes.length,
  };
}

/**
 * Pulls `MarkLite_Workspace_Backup.zip` from a WebDAV server for 1-click workspace restoration.
 */
export async function pullBackupFromWebDav(params: {
  config: WebDavConfig;
  fileName?: string;
}): Promise<{ bytes: Uint8Array; fileName: string }> {
  const archiveName = params.fileName || 'MarkLite_Workspace_Backup.zip';
  const targetUrl = buildWebDavTargetUrl(params.config, archiveName);

  const invoke = getInvoke();
  if (invoke) {
    const b64 = await invoke<string>('webdav_get_binary', {
      targetUrl,
      username: params.config.username?.trim() || null,
      password: params.config.password || null,
    });
    return { bytes: base64ToUint8(b64), fileName: archiveName };
  }

  const headers: Record<string, string> = {};
  if (params.config.username?.trim()) {
    headers.Authorization = encodeBasicAuth(
      params.config.username.trim(),
      params.config.password || ''
    );
  }

  let res: Response;
  try {
    res = await fetch(targetUrl, { method: 'GET', headers });
  } catch {
    throw new Error(
      '连接 WebDAV 失败（网页端受浏览器跨域 CORS 限制，建议在桌面客户端中拉取同步）'
    );
  }

  if (!res.ok) {
    throw new Error(
      res.status === 404
        ? '云端尚未找到备份归档，请先执行一次「推送备份到 WebDAV」'
        : `WebDAV 拉取失败 (HTTP ${res.status})`
    );
  }

  const buf = await res.arrayBuffer();
  return { bytes: new Uint8Array(buf), fileName: archiveName };
}

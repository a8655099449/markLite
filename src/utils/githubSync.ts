import { isImageFileName, isSheetFileName } from './docType';

export interface ParsedGitHubRepoRef {
  owner: string;
  repo: string;
  fullName: string;
  httpsUrl: string;
  cloneUrl: string;
  sshUrl: string;
  htmlUrl: string;
}

export interface GitHubUserProfile {
  login: string;
  name?: string;
  avatarUrl?: string;
}

export interface CreatedGitHubRepoResult {
  owner: string;
  repo: string;
  fullName: string;
  htmlUrl: string;
  cloneUrl: string;
  sshUrl: string;
  defaultBranch: string;
  isPrivate: boolean;
}

export interface PulledGitHubFile {
  relativePath: string;
  name: string;
  bytes: Uint8Array;
  isBinary: boolean;
  sha: string;
}

export interface PullGitHubRepoResult {
  owner: string;
  repo: string;
  fullName: string;
  branch: string;
  files: PulledGitHubFile[];
  skippedCount: number;
}

export interface GitHubPushFileEntry {
  relativePath: string;
  bytes: Uint8Array;
}

export type GitHubUploadFile = GitHubPushFileEntry;

export interface PushGitHubRepoResult {
  owner: string;
  repo: string;
  fullName: string;
  branch: string;
  commitSha: string;
  uploadedCount: number;
  htmlUrl: string;
}

const GITHUB_API_BASE = 'https://api.github.com';
const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;
const SYNCABLE_TEXT_EXT_RE =
  /\.(md|markdown|txt|todo|diary|daily|launch|json|ya?ml|toml|ini|log|csv|tsv|dxf|har)$/i;
const SYNCABLE_BINARY_EXT_RE =
  /\.(png|jpe?g|webp|gif|bmp|svg|ico|avif|docx|xlsx)$/i;
const IGNORED_PATH_SEGMENT_SET = new Set([
  '.git',
  'node_modules',
  '.svn',
  '.hg',
  '__pycache__',
  '.DS_Store',
  'Thumbs.db',
]);

/**
 * Redacts GitHub Personal Access Tokens and basic-auth secrets from any error or log text.
 */
export function redactSecretFromText(text: string, secret?: string | null): string {
  let out = String(text || '');
  if (secret && secret.trim().length >= 4) {
    out = out.split(secret.trim()).join('***');
  }
  out = out.replace(
    /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{8,}\b/g,
    '***'
  );
  out = out.replace(/\bgithub_pat_[A-Za-z0-9_]{12,}\b/g, '***');
  out = out.replace(/x-access-token:[^\s@'"]+/gi, 'x-access-token:***');
  out = out.replace(/(https?:\/\/)([^:@/\s]+):([^@/\s]+)@/gi, '$1$2:***@');
  return out;
}

/**
 * Parses and strictly validates a user-supplied GitHub repository reference.
 * Accepts `owner/repo`, `https://github.com/owner/repo[.git]`, or `git@github.com:owner/repo[.git]`.
 */
export function parseGitHubRepoInput(raw: string): ParsedGitHubRepoRef | null {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed.startsWith('-') || /\s/.test(trimmed)) {
    return null;
  }

  let owner = '';
  let repo = '';

  const sshMatch = trimmed.match(
    /^(?:ssh:\/\/)?git@github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?$/i
  );
  if (sshMatch) {
    owner = sshMatch[1];
    repo = sshMatch[2];
  } else if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return null;
      }
      const host = parsed.hostname.toLowerCase();
      if (host !== 'github.com' && host !== 'www.github.com') {
        return null;
      }
      const segments = parsed.pathname
        .replace(/^\/+|\/+$/g, '')
        .split('/')
        .filter(Boolean);
      if (segments.length < 2) return null;
      owner = segments[0];
      repo = segments[1].replace(/\.git$/i, '');
    } catch {
      return null;
    }
  } else {
    const clean = trimmed.replace(/^github\.com\//i, '').replace(/\.git$/i, '');
    const parts = clean.split('/').filter(Boolean);
    if (parts.length !== 2) return null;
    owner = parts[0];
    repo = parts[1];
  }

  if (
    !OWNER_RE.test(owner) ||
    !REPO_RE.test(repo) ||
    repo === '.' ||
    repo === '..' ||
    repo.includes('..') ||
    repo.startsWith('-')
  ) {
    return null;
  }

  const fullName = `${owner}/${repo}`;
  const httpsUrl = `https://github.com/${fullName}.git`;
  return {
    owner,
    repo,
    fullName,
    httpsUrl,
    cloneUrl: httpsUrl,
    sshUrl: `git@github.com:${fullName}.git`,
    htmlUrl: `https://github.com/${fullName}`,
  };
}

/**
 * Validates a Git branch name to block invalid ref syntax or CLI option injection.
 */
export function isValidGitBranchName(branch: string): boolean {
  const clean = (branch || '').trim();
  if (!clean || clean.length > 120) return false;
  if (
    clean.startsWith('-') ||
    clean.startsWith('/') ||
    clean.endsWith('/') ||
    clean.endsWith('.') ||
    clean.endsWith('.lock') ||
    clean.includes('..') ||
    clean.includes('@{') ||
    clean.includes('//')
  ) {
    return false;
  }
  if (/[\s~^:?*[\]\\]/.test(clean)) return false;
  for (let i = 0; i < clean.length; i++) {
    const code = clean.charCodeAt(i);
    if (code < 32 || code === 127) return false;
  }
  return true;
}

/**
 * Converts a local folder name into a valid GitHub repository slug.
 */
export function sanitizeGitHubRepoName(raw: string, fallback = 'marklite-notes'): string {
  const cleaned = (raw || '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^A-Za-z0-9._-]/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[._-]+|[._-]+$/g, '')
    .slice(0, 80);
  if (!cleaned || cleaned === '.' || cleaned === '..' || !REPO_RE.test(cleaned)) {
    return fallback;
  }
  return cleaned;
}

/**
 * Suggests a collision-resistant GitHub repository slug from a local folder name.
 * Non-ASCII folder names (e.g. Chinese names) get a stable short hash suffix so
 * different local folders don't silently collide onto the same default repository.
 */
export function suggestGitHubRepoName(folderName: string, prefix = 'notes'): string {
  const cleaned = sanitizeGitHubRepoName(folderName, '');
  if (cleaned) return cleaned;
  const trimmed = (folderName || '').trim();
  if (!trimmed) return `${prefix}-workspace`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < trimmed.length; i++) {
    hash ^= trimmed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  const hex = hash.toString(16).padStart(8, '0').slice(0, 6);
  return `${prefix}-${hex}`;
}

/**
 * Determines whether a relative repository file path is safe and supported by MarkLite cloud sync.
 */
export function isSyncableRepoPath(relativePath: string): {
  allowed: boolean;
  isBinary: boolean;
  normalizedPath: string;
} {
  const normalized = (relativePath || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .trim();
  if (!normalized || normalized.endsWith('/')) {
    return { allowed: false, isBinary: false, normalizedPath: '' };
  }
  const segments = normalized.split('/');
  for (const seg of segments) {
    if (
      !seg ||
      seg === '.' ||
      seg === '..' ||
      IGNORED_PATH_SEGMENT_SET.has(seg) ||
      seg.startsWith('.git')
    ) {
      return { allowed: false, isBinary: false, normalizedPath: '' };
    }
  }
  if (SYNCABLE_TEXT_EXT_RE.test(normalized)) {
    return { allowed: true, isBinary: false, normalizedPath: normalized };
  }
  if (SYNCABLE_BINARY_EXT_RE.test(normalized)) {
    return { allowed: true, isBinary: true, normalizedPath: normalized };
  }
  return { allowed: false, isBinary: false, normalizedPath: normalized };
}

function buildGitHubHeaders(token?: string | null, withJsonBody = false): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  const cleanToken = token?.trim();
  if (cleanToken) {
    headers.Authorization = `Bearer ${cleanToken}`;
  }
  if (withJsonBody) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

export function encodeBytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return typeof btoa === 'function' ? btoa(bin) : Buffer.from(bytes).toString('base64');
}

export function decodeBase64ToBytes(rawBase64: string): Uint8Array {
  const clean = (rawBase64 || '').replace(/\s+/g, '');
  if (typeof atob === 'function') {
    const bin = atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }
  return new Uint8Array(Buffer.from(clean, 'base64'));
}

async function parseGitHubErrorMessage(
  res: Response,
  fallback: string,
  token?: string | null
): Promise<string> {
  let detail = '';
  try {
    const body = (await res.json()) as {
      message?: string;
      errors?: Array<{ message?: string; field?: string }>;
    };
    const firstErr = body.errors?.find((e) => e?.message)?.message;
    detail = [body.message, firstErr].filter(Boolean).join(' · ');
  } catch {
    try {
      detail = (await res.text()).slice(0, 200);
    } catch {
      detail = '';
    }
  }
  if (res.status === 401) {
    return 'GitHub Token 无效或已过期，请检查后重试';
  }
  if (res.status === 403 && /rate limit/i.test(detail)) {
    return 'GitHub API 请求频率受限，请填写 GitHub Token 提高配额后重试';
  }
  if (res.status === 403) {
    return 'GitHub Token 权限不足（创建/推送仓库需要勾选 repo 权限）';
  }
  if (res.status === 404) {
    return '未找到目标 GitHub 仓库或分支（私有仓库请填写有效 Token）';
  }
  if (res.status === 422 && /already exists/i.test(detail)) {
    return '同名 GitHub 仓库已存在，请换一个仓库名称或直接拉取/关联该仓库';
  }
  const combined = detail ? `${fallback} (HTTP ${res.status}: ${detail})` : `${fallback} (HTTP ${res.status})`;
  return redactSecretFromText(combined, token);
}

/**
 * Verifies a GitHub Personal Access Token via `GET /user`.
 */
export async function verifyGitHubToken(
  token: string,
  fetchImpl: typeof fetch = fetch
): Promise<GitHubUserProfile> {
  const clean = (token || '').trim();
  if (!clean) {
    throw new Error('请先输入 GitHub Personal Access Token');
  }
  const res = await fetchImpl(`${GITHUB_API_BASE}/user`, {
    method: 'GET',
    headers: buildGitHubHeaders(clean),
  });
  if (!res.ok) {
    throw new Error(await parseGitHubErrorMessage(res, '验证 GitHub Token 失败', clean));
  }
  const data = (await res.json()) as {
    login?: string;
    name?: string | null;
    avatar_url?: string;
  };
  if (!data.login) {
    throw new Error('无法读取 GitHub 用户信息，请检查 Token 权限');
  }
  return {
    login: data.login,
    name: data.name || undefined,
    avatarUrl: data.avatar_url || undefined,
  };
}

/**
 * Creates a brand-new GitHub repository under the authenticated user's account.
 */
export async function createGitHubRepository(
  params: {
    token: string;
    name: string;
    description?: string;
    isPrivate?: boolean;
    autoInit?: boolean;
  },
  fetchImpl: typeof fetch = fetch
): Promise<CreatedGitHubRepoResult> {
  const cleanToken = (params.token || '').trim();
  if (!cleanToken) {
    throw new Error('创建 GitHub 仓库需要先填写 GitHub Token（需 repo 权限）');
  }
  const repoName = sanitizeGitHubRepoName(params.name, '');
  if (!repoName) {
    throw new Error('请输入有效的仓库名称（仅支持英文、数字、-、_、.）');
  }

  const res = await fetchImpl(`${GITHUB_API_BASE}/user/repos`, {
    method: 'POST',
    headers: buildGitHubHeaders(cleanToken, true),
    body: JSON.stringify({
      name: repoName,
      description: (params.description || '').trim() || 'Synced with MarkLite',
      private: params.isPrivate ?? true,
      auto_init: params.autoInit ?? false,
    }),
  });
  if (!res.ok) {
    throw new Error(await parseGitHubErrorMessage(res, '创建 GitHub 仓库失败', cleanToken));
  }
  const data = (await res.json()) as {
    name: string;
    full_name: string;
    html_url: string;
    clone_url: string;
    ssh_url: string;
    default_branch?: string;
    private?: boolean;
    owner?: { login?: string };
  };
  const owner = data.owner?.login || data.full_name.split('/')[0] || '';
  return {
    owner,
    repo: data.name || repoName,
    fullName: data.full_name || `${owner}/${repoName}`,
    htmlUrl: data.html_url || `https://github.com/${owner}/${repoName}`,
    cloneUrl: data.clone_url || `https://github.com/${owner}/${repoName}.git`,
    sshUrl: data.ssh_url || `git@github.com:${owner}/${repoName}.git`,
    defaultBranch: data.default_branch || 'main',
    isPrivate: Boolean(data.private),
  };
}

/**
 * Pulls supported MarkLite documents & assets from a remote GitHub repository via GitHub REST API.
 * Works seamlessly in both Browser and Desktop environments (public repos work even without a token).
 */
export async function fetchGitHubRepoFiles(
  params: {
    owner: string;
    repo: string;
    branch?: string;
    token?: string;
    maxFiles?: number;
    maxFileBytes?: number;
    onProgress?: (done: number, total: number, currentPath?: string) => void;
  },
  fetchImpl: typeof fetch = fetch
): Promise<PullGitHubRepoResult> {
  const { owner, repo } = params;
  const cleanToken = params.token?.trim() || undefined;
  const maxFiles = params.maxFiles ?? 200;
  const maxFileBytes = params.maxFileBytes ?? 4 * 1024 * 1024;
  const headers = buildGitHubHeaders(cleanToken);

  let targetBranch = (params.branch || '').trim();
  if (targetBranch && !isValidGitBranchName(targetBranch)) {
    throw new Error(`分支名无效：${targetBranch}`);
  }

  if (!targetBranch) {
    const repoRes = await fetchImpl(
      `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
      { method: 'GET', headers }
    );
    if (!repoRes.ok) {
      throw new Error(await parseGitHubErrorMessage(repoRes, '读取远程仓库信息失败', cleanToken));
    }
    const repoMeta = (await repoRes.json()) as { default_branch?: string };
    targetBranch = repoMeta.default_branch || 'main';
  }

  const treeUrl = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
    repo
  )}/git/trees/${encodeURIComponent(targetBranch)}?recursive=1`;
  const treeRes = await fetchImpl(treeUrl, { method: 'GET', headers });
  if (treeRes.status === 409) {
    // Empty GitHub repository (0 commits)
    return {
      owner,
      repo,
      fullName: `${owner}/${repo}`,
      branch: targetBranch,
      files: [],
      skippedCount: 0,
    };
  }
  if (!treeRes.ok) {
    throw new Error(await parseGitHubErrorMessage(treeRes, '获取远程仓库目录树失败', cleanToken));
  }

  const treeData = (await treeRes.json()) as {
    tree?: Array<{
      path?: string;
      type?: string;
      sha?: string;
      size?: number;
    }>;
  };
  const rawNodes = Array.isArray(treeData.tree) ? treeData.tree : [];

  const candidates: Array<{
    path: string;
    sha: string;
    isBinary: boolean;
  }> = [];
  let skippedCount = 0;

  for (const node of rawNodes) {
    if (node.type !== 'blob' || !node.path || !node.sha) continue;
    const check = isSyncableRepoPath(node.path);
    if (!check.allowed) {
      skippedCount += 1;
      continue;
    }
    if (typeof node.size === 'number' && node.size > maxFileBytes) {
      skippedCount += 1;
      continue;
    }
    if (candidates.length >= maxFiles) {
      skippedCount += 1;
      continue;
    }
    candidates.push({
      path: check.normalizedPath,
      sha: node.sha,
      isBinary: check.isBinary,
    });
  }

  const pulled: PulledGitHubFile[] = [];
  let completed = 0;
  const total = candidates.length;
  const concurrency = 4;
  let cursor = 0;

  const worker = async () => {
    while (cursor < total) {
      const idx = cursor++;
      const item = candidates[idx];
      const blobUrl = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
        repo
      )}/git/blobs/${encodeURIComponent(item.sha)}`;
      const blobRes = await fetchImpl(blobUrl, { method: 'GET', headers });
      if (!blobRes.ok) {
        throw new Error(
          await parseGitHubErrorMessage(blobRes, `拉取文件 ${item.path} 失败`, cleanToken)
        );
      }
      const blobJson = (await blobRes.json()) as {
        content?: string;
        encoding?: string;
      };
      const bytes =
        blobJson.encoding === 'base64'
          ? decodeBase64ToBytes(blobJson.content || '')
          : new TextEncoder().encode(blobJson.content || '');
      const name = item.path.split('/').pop() || item.path;
      pulled.push({
        relativePath: item.path,
        name,
        bytes,
        isBinary: item.isBinary,
        sha: item.sha,
      });
      completed += 1;
      params.onProgress?.(completed, total, item.path);
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(concurrency, Math.max(1, total)) }, () => worker())
  );

  pulled.sort((a, b) => a.relativePath.localeCompare(b.relativePath));

  return {
    owner,
    repo,
    fullName: `${owner}/${repo}`,
    branch: targetBranch,
    files: pulled,
    skippedCount,
  };
}

/**
 * Pushes local workspace files to a GitHub repository via GitHub REST API.
 * Handles both existing repositories (Git Data API single atomic commit) and brand-new empty
 * repositories (bootstraps initial commit via Contents API, then commits remaining files).
 */
export async function pushFilesToGitHubRepo(
  params: {
    owner: string;
    repo: string;
    branch?: string;
    token: string;
    files: readonly GitHubPushFileEntry[];
    commitMessage?: string;
    onProgress?: (done: number, total: number, currentPath?: string) => void;
  },
  fetchImpl: typeof fetch = fetch
): Promise<PushGitHubRepoResult> {
  const { owner, repo } = params;
  const cleanToken = (params.token || '').trim();
  if (!cleanToken) {
    throw new Error('推送至 GitHub 需要提供 GitHub Token（需 repo 权限）');
  }

  const safeFiles: Array<{ path: string; bytes: Uint8Array }> = [];
  for (const f of params.files) {
    const check = isSyncableRepoPath(f.relativePath);
    if (!check.allowed) continue;
    safeFiles.push({ path: check.normalizedPath, bytes: f.bytes });
  }
  if (safeFiles.length === 0) {
    throw new Error('当前工作区没有可同步的文档文件');
  }

  const targetBranch = (params.branch || 'main').trim() || 'main';
  if (!isValidGitBranchName(targetBranch)) {
    throw new Error(`分支名无效：${targetBranch}`);
  }

  const headers = buildGitHubHeaders(cleanToken, true);
  const message =
    params.commitMessage?.trim() || 'chore(marklite): sync notes to GitHub';
  const baseRepoApi = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
    repo
  )}`;

  // 1. Check whether target branch ref already exists
  const refRes = await fetchImpl(
    `${baseRepoApi}/git/ref/heads/${encodeURIComponent(targetBranch)}`,
    { method: 'GET', headers: buildGitHubHeaders(cleanToken) }
  );

  let parentCommitSha: string | null = null;
  let baseTreeSha: string | null = null;
  let remainingFiles = safeFiles;

  if (refRes.ok) {
    const refJson = (await refRes.json()) as { object?: { sha?: string } };
    parentCommitSha = refJson.object?.sha || null;
    if (parentCommitSha) {
      const commitRes = await fetchImpl(
        `${baseRepoApi}/git/commits/${encodeURIComponent(parentCommitSha)}`,
        { method: 'GET', headers: buildGitHubHeaders(cleanToken) }
      );
      if (commitRes.ok) {
        const commitJson = (await commitRes.json()) as { tree?: { sha?: string } };
        baseTreeSha = commitJson.tree?.sha || null;
      }
    }
  } else if (refRes.status === 404 || refRes.status === 409) {
    // Empty repository or new branch: bootstrap with first file via Contents API so Git Data API is ready
    const first = safeFiles[0];
    const encodedPath = first.path
      .split('/')
      .map((s) => encodeURIComponent(s))
      .join('/');
    const putRes = await fetchImpl(`${baseRepoApi}/contents/${encodedPath}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        message,
        branch: targetBranch,
        content: encodeBytesToBase64(first.bytes),
      }),
    });
    if (!putRes.ok) {
      throw new Error(
        await parseGitHubErrorMessage(putRes, `初始化提交 ${first.path} 失败`, cleanToken)
      );
    }
    const putJson = (await putRes.json()) as {
      commit?: { sha?: string; tree?: { sha?: string } };
    };
    parentCommitSha = putJson.commit?.sha || null;
    baseTreeSha = putJson.commit?.tree?.sha || null;
    params.onProgress?.(1, safeFiles.length, first.path);
    remainingFiles = safeFiles.slice(1);
    if (remainingFiles.length === 0) {
      return {
        owner,
        repo,
        fullName: `${owner}/${repo}`,
        branch: targetBranch,
        commitSha: parentCommitSha || '',
        uploadedCount: 1,
        htmlUrl: `https://github.com/${owner}/${repo}`,
      };
    }
  } else {
    throw new Error(await parseGitHubErrorMessage(refRes, '查询远程分支状态失败', cleanToken));
  }

  // 2. Upload blobs for remaining files
  const treeEntries: Array<{
    path: string;
    mode: '100644';
    type: 'blob';
    sha: string;
  }> = [];

  let uploaded = safeFiles.length - remainingFiles.length;
  for (const file of remainingFiles) {
    const blobRes = await fetchImpl(`${baseRepoApi}/git/blobs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        content: encodeBytesToBase64(file.bytes),
        encoding: 'base64',
      }),
    });
    if (!blobRes.ok) {
      throw new Error(
        await parseGitHubErrorMessage(blobRes, `上传文件 ${file.path} 失败`, cleanToken)
      );
    }
    const blobJson = (await blobRes.json()) as { sha: string };
    treeEntries.push({
      path: file.path,
      mode: '100644',
      type: 'blob',
      sha: blobJson.sha,
    });
    uploaded += 1;
    params.onProgress?.(uploaded, safeFiles.length, file.path);
  }

  // 3. Create tree
  const treeRes = await fetchImpl(`${baseRepoApi}/git/trees`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      ...(baseTreeSha ? { base_tree: baseTreeSha } : {}),
      tree: treeEntries,
    }),
  });
  if (!treeRes.ok) {
    throw new Error(await parseGitHubErrorMessage(treeRes, '创建 Git 文件树失败', cleanToken));
  }
  const treeJson = (await treeRes.json()) as { sha: string };

  // 4. Create commit
  const newCommitRes = await fetchImpl(`${baseRepoApi}/git/commits`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      message,
      tree: treeJson.sha,
      parents: parentCommitSha ? [parentCommitSha] : [],
    }),
  });
  if (!newCommitRes.ok) {
    throw new Error(await parseGitHubErrorMessage(newCommitRes, '创建 Git 提交失败', cleanToken));
  }
  const newCommitJson = (await newCommitRes.json()) as { sha: string };

  // 5. Update (or create) branch ref
  const updateRefRes = await fetchImpl(
    `${baseRepoApi}/git/refs/heads/${encodeURIComponent(targetBranch)}`,
    {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        sha: newCommitJson.sha,
        force: false,
      }),
    }
  );
  if (!updateRefRes.ok) {
    throw new Error(await parseGitHubErrorMessage(updateRefRes, '更新远程分支指针失败', cleanToken));
  }

  return {
    owner,
    repo,
    fullName: `${owner}/${repo}`,
    branch: targetBranch,
    commitSha: newCommitJson.sha,
    uploadedCount: safeFiles.length,
    htmlUrl: `https://github.com/${owner}/${repo}`,
  };
}

/**
 * Converts pulled GitHub files into browser `File[]` objects carrying `webkitRelativePath`
 * so MarkLite's virtual workspace loader can mount them cleanly in the Sidebar.
 */
export function buildVirtualFilesFromGitHubPull(
  folderName: string,
  pulledFiles: readonly PulledGitHubFile[]
): File[] {
  const cleanRoot = folderName.trim() || 'github-repo';
  return pulledFiles.map((item) => {
    const mime = isImageFileName(item.name)
      ? 'application/octet-stream'
      : isSheetFileName(item.name)
        ? 'application/octet-stream'
        : 'text/plain;charset=utf-8';
    const copy = new Uint8Array(item.bytes.byteLength);
    copy.set(item.bytes);
    const file = new File([copy.buffer], item.name, {
      type: mime,
      lastModified: Date.now(),
    });
    Object.defineProperty(file, 'webkitRelativePath', {
      value: `${cleanRoot}/${item.relativePath}`,
      configurable: true,
    });
    return file;
  });
}

export interface GitHubPullRequest {
  repoInput: string;
  branch?: string;
  token?: string;
  mode: 'api' | 'git-clone';
  parentDir?: string;
  folderName?: string;
  targetFolderId?: string;
}

export interface GitHubInitCreateRequest {
  folderId: string;
  repoName: string;
  description?: string;
  isPrivate: boolean;
  branch: string;
  token: string;
  useLocalGit?: boolean;
}

export interface GitHubProjectSyncRequest {
  folderId: string;
  action: 'pull' | 'push' | 'init-local-git';
  repoInput?: string;
  branch?: string;
  commitMessage?: string;
  token?: string;
  useLocalGit?: boolean;
}

export interface GitHubSyncActionResult {
  ok: boolean;
  message: string;
  repo?: string;
  branch?: string;
  htmlUrl?: string;
  folderId?: string;
  backupPath?: string;
  conflictFiles?: string[];
}


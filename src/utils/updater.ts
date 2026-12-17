import type { EngineChannel } from '../types/editor';

export type OsPlatform = 'windows' | 'macos' | 'linux' | 'unknown';

export interface ParsedGitHubRepo {
  owner: string;
  repo: string;
  slug: string;
}

export interface GitHubReleaseAsset {
  name: string;
  size: number;
  browserDownloadUrl: string;
}

export interface ReleaseUpdateResult {
  status: 'update-available' | 'up-to-date' | 'no-release' | 'error';
  currentVersion: string;
  latestVersion?: string;
  releaseName?: string;
  publishedAt?: string;
  notes?: string;
  htmlUrl?: string;
  matchedAsset?: GitHubReleaseAsset | null;
  allAssets?: GitHubReleaseAsset[];
  message: string;
  checkedAt: number;
}

const VALID_SEGMENT_RE = /^[A-Za-z0-9_.-]{1,100}$/;

/**
 * Parses either "owner/repo" or "https://github.com/owner/repo(/...)" into validated segments.
 * Prevents arbitrary URL / SSRF or path traversal.
 */
export function parseGitHubRepo(rawInput: string): ParsedGitHubRepo | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  let pathPart = trimmed;

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      if (url.hostname.toLowerCase() !== 'github.com') {
        return null;
      }
      pathPart = url.pathname.replace(/^\/+|\/+$/g, '');
    } catch {
      return null;
    }
  } else {
    pathPart = trimmed.replace(/^\/+|\/+$/g, '');
  }

  const parts = pathPart.split('/');
  if (parts.length < 2) return null;

  const owner = parts[0];
  const repo = parts[1].replace(/\.git$/i, '');

  if (
    !VALID_SEGMENT_RE.test(owner) ||
    !VALID_SEGMENT_RE.test(repo) ||
    owner === '.' ||
    owner === '..' ||
    repo === '.' ||
    repo === '..'
  ) {
    return null;
  }

  return {
    owner,
    repo,
    slug: `${owner}/${repo}`,
  };
}

/**
 * Validates that a URL returned by GitHub points strictly to official GitHub HTTPS origins.
 */
export function sanitizeGitHubHttpsUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'github.com' ||
      host.endsWith('.github.com') ||
      host.endsWith('.githubusercontent.com')
    ) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string | null;
}

function parseSemver(versionStr: string): ParsedSemver | null {
  const cleaned = versionStr.trim().replace(/^[vV]\s*/, '');
  const match = cleaned.match(
    /^(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/
  );
  if (!match) return null;
  return {
    major: Number(match[1] || 0),
    minor: Number(match[2] || 0),
    patch: Number(match[3] || 0),
    prerelease: match[4] || null,
  };
}

/**
 * Compares two semantic version strings.
 * Returns -1 if a < b, 0 if a === b, 1 if a > b.
 */
export function compareSemver(a: string, b: string): -1 | 0 | 1 {
  const pa = parseSemver(a);
  const pb = parseSemver(b);

  if (!pa || !pb) {
    const na = a.trim().replace(/^[vV]/, '');
    const nb = b.trim().replace(/^[vV]/, '');
    if (na === nb) return 0;
    return na < nb ? -1 : 1;
  }

  if (pa.major !== pb.major) return pa.major < pb.major ? -1 : 1;
  if (pa.minor !== pb.minor) return pa.minor < pb.minor ? -1 : 1;
  if (pa.patch !== pb.patch) return pa.patch < pb.patch ? -1 : 1;

  // Stable release > prerelease (e.g. 0.1.0 > 0.1.0-beta.1)
  if (!pa.prerelease && pb.prerelease) return 1;
  if (pa.prerelease && !pb.prerelease) return -1;
  if (pa.prerelease && pb.prerelease) {
    if (pa.prerelease === pb.prerelease) return 0;
    return pa.prerelease.localeCompare(pb.prerelease, undefined, {
      numeric: true,
    }) < 0
      ? -1
      : 1;
  }

  return 0;
}

export function detectClientOs(): OsPlatform {
  if (typeof navigator === 'undefined') return 'unknown';
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes('win')) return 'windows';
  if (ua.includes('mac')) return 'macos';
  if (ua.includes('linux')) return 'linux';
  return 'unknown';
}

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function matchesOsAsset(nameLower: string, os: OsPlatform): boolean {
  if (os === 'windows') {
    return /\.(msi|exe)$/i.test(nameLower) || /win|x64-setup/i.test(nameLower);
  }
  if (os === 'macos') {
    return /\.(dmg|pkg)$/i.test(nameLower) || /mac|darwin|aarch64|universal/i.test(nameLower);
  }
  if (os === 'linux') {
    return /\.(appimage|deb|rpm)$/i.test(nameLower) || /linux/i.test(nameLower);
  }
  return true;
}

/**
 * Selects the best matching installer asset from a GitHub Release
 * according to the user's preferred engine ('lite' vs 'compat') and OS.
 */
export function selectMatchingReleaseAsset(
  assets: GitHubReleaseAsset[],
  preferredEngine: EngineChannel,
  os: OsPlatform = detectClientOs()
): GitHubReleaseAsset | null {
  const installers = assets.filter(
    (a) => !/\.(sig|sha256|txt|yml|yaml|json|blockmap)$/i.test(a.name)
  );
  if (installers.length === 0) return null;

  const isLiteTagged = (name: string) =>
    /lite|tauri|\.msi$/i.test(name) && !/compat|electron/i.test(name);
  const isCompatTagged = (name: string) => /compat|electron/i.test(name);

  const engineMatchFn =
    preferredEngine === 'lite' ? isLiteTagged : isCompatTagged;

  // 1. Exact Engine + OS match
  const exact = installers.find(
    (a) => engineMatchFn(a.name) && matchesOsAsset(a.name.toLowerCase(), os)
  );
  if (exact) return exact;

  // 2. Engine match on any OS
  const engineOnly = installers.find((a) => engineMatchFn(a.name));
  if (engineOnly) return engineOnly;

  // 3. Fallback heuristic by size (< 15MB is almost certainly Lite Tauri; > 35MB is Compat Electron) + OS
  const sizeMatch = installers.find((a) => {
    const fitsSize =
      preferredEngine === 'lite'
        ? a.size > 0 && a.size < 15 * 1024 * 1024
        : a.size >= 35 * 1024 * 1024;
    return fitsSize && matchesOsAsset(a.name.toLowerCase(), os);
  });
  if (sizeMatch) return sizeMatch;

  // 4. OS match fallback
  const osOnly = installers.find((a) =>
    matchesOsAsset(a.name.toLowerCase(), os)
  );
  return osOnly || installers[0];
}

/**
 * Queries GitHub's public Releases API for the latest published release.
 */
export async function checkGitHubLatestRelease(
  repoInput: string,
  currentVersion: string,
  preferredEngine: EngineChannel,
  options?: {
    fetchImpl?: typeof fetch;
    os?: OsPlatform;
  }
): Promise<ReleaseUpdateResult> {
  const now = Date.now();
  const parsedRepo = parseGitHubRepo(repoInput);

  if (!parsedRepo) {
    return {
      status: 'error',
      currentVersion,
      message: '请先填写有效的 GitHub 公开仓库（格式：owner/repo）',
      checkedAt: now,
    };
  }

  const fetchFn = options?.fetchImpl || globalThis.fetch;
  const apiUrl = `https://api.github.com/repos/${encodeURIComponent(
    parsedRepo.owner
  )}/${encodeURIComponent(parsedRepo.repo)}/releases/latest`;
  const releasesPageUrl = `https://github.com/${parsedRepo.owner}/${parsedRepo.repo}/releases`;

  try {
    const response = await fetchFn(apiUrl, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
      },
    });

    if (response.status === 404) {
      return {
        status: 'no-release',
        currentVersion,
        htmlUrl: releasesPageUrl,
        message: `仓库 ${parsedRepo.slug} 暂未发布正式 Release（或仓库尚未公开创建）。后续发布首个 Release 后即可在此检测更新。`,
        checkedAt: now,
      };
    }

    if (response.status === 403 || response.status === 429) {
      return {
        status: 'error',
        currentVersion,
        htmlUrl: releasesPageUrl,
        message: 'GitHub 匿名 API 请求频率已达上限，请稍后再试或直接前往 Releases 页面查看。',
        checkedAt: now,
      };
    }

    if (!response.ok) {
      return {
        status: 'error',
        currentVersion,
        htmlUrl: releasesPageUrl,
        message: `检查更新失败（HTTP ${response.status}）`,
        checkedAt: now,
      };
    }

    const payload = (await response.json()) as Record<string, unknown>;
    const rawTag = typeof payload.tag_name === 'string' ? payload.tag_name.trim() : '';

    if (!rawTag) {
      return {
        status: 'no-release',
        currentVersion,
        htmlUrl: releasesPageUrl,
        message: `仓库 ${parsedRepo.slug} 暂无有效的版本标签。`,
        checkedAt: now,
      };
    }

    const latestClean = rawTag.replace(/^[vV]/, '');
    const htmlUrl =
      sanitizeGitHubHttpsUrl(payload.html_url) || releasesPageUrl;
    const releaseName =
      typeof payload.name === 'string' && payload.name.trim()
        ? payload.name.trim()
        : rawTag;
    const publishedAt =
      typeof payload.published_at === 'string' ? payload.published_at : undefined;
    const notes =
      typeof payload.body === 'string' ? payload.body.trim() : undefined;

    const rawAssets = Array.isArray(payload.assets) ? payload.assets : [];
    const safeAssets: GitHubReleaseAsset[] = [];

    for (const item of rawAssets) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const name = typeof rec.name === 'string' ? rec.name.trim() : '';
      const size = typeof rec.size === 'number' ? rec.size : 0;
      const safeDownload = sanitizeGitHubHttpsUrl(rec.browser_download_url);
      if (name && safeDownload) {
        safeAssets.push({
          name,
          size,
          browserDownloadUrl: safeDownload,
        });
      }
    }

    const matchedAsset = selectMatchingReleaseAsset(
      safeAssets,
      preferredEngine,
      options?.os
    );

    const cmp = compareSemver(currentVersion, latestClean);

    if (cmp < 0) {
      return {
        status: 'update-available',
        currentVersion,
        latestVersion: latestClean,
        releaseName,
        publishedAt,
        notes,
        htmlUrl,
        matchedAsset,
        allAssets: safeAssets,
        message: `发现新版本 v${latestClean}`,
        checkedAt: now,
      };
    }

    return {
      status: 'up-to-date',
      currentVersion,
      latestVersion: latestClean,
      releaseName,
      publishedAt,
      htmlUrl,
      matchedAsset,
      allAssets: safeAssets,
      message: `当前已是最新版本 (v${currentVersion})`,
      checkedAt: now,
    };
  } catch {
    return {
      status: 'error',
      currentVersion,
      htmlUrl: releasesPageUrl,
      message: '网络连接异常，无法连接 GitHub Releases 接口。',
      checkedAt: now,
    };
  }
}

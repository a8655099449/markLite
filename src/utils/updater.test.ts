import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkGitHubLatestRelease,
  compareSemver,
  DESKTOP_UPDATE_CHECK_COOLDOWN_MS,
  extractSha256Digest,
  formatByteSize,
  parseGitHubRepo,
  parseSha256SumsText,
  sanitizeGitHubHttpsUrl,
  selectMatchingReleaseAsset,
  type GitHubReleaseAsset,
} from './updater';

test('parseGitHubRepo accepts owner/repo and full GitHub URLs while rejecting unsafe inputs', () => {
  assert.deepEqual(parseGitHubRepo('kuangw/marklite'), {
    owner: 'kuangw',
    repo: 'marklite',
    slug: 'kuangw/marklite',
  });
  assert.deepEqual(
    parseGitHubRepo('https://github.com/kuangw/marklite/releases'),
    {
      owner: 'kuangw',
      repo: 'marklite',
      slug: 'kuangw/marklite',
    }
  );
  assert.deepEqual(parseGitHubRepo('https://github.com/kuangw/marklite.git'), {
    owner: 'kuangw',
    repo: 'marklite',
    slug: 'kuangw/marklite',
  });

  assert.equal(parseGitHubRepo(''), null);
  assert.equal(parseGitHubRepo('only-owner'), null);
  assert.equal(parseGitHubRepo('https://evil.example.com/kuangw/marklite'), null);
  assert.equal(parseGitHubRepo('../etc/passwd'), null);
});

test('compareSemver handles v-prefixes, major/minor/patch, and pre-release tags', () => {
  assert.equal(compareSemver('0.1.0', 'v0.1.0'), 0);
  assert.equal(compareSemver('0.1.0', 'v0.2.0'), -1);
  assert.equal(compareSemver('0.2.1', '0.2.0'), 1);
  assert.equal(compareSemver('1.0.0-beta.1', '1.0.0'), -1);
  assert.equal(compareSemver('1.0.0', '1.0.0-rc.2'), 1);
});

test('selectMatchingReleaseAsset matches Lite (<2MB) vs Compat (Electron) installers per OS', () => {
  const sampleAssets: GitHubReleaseAsset[] = [
    {
      name: 'SHA256SUMS.txt',
      size: 256,
      browserDownloadUrl: 'https://github.com/demo/marklite/releases/download/v0.2.0/SHA256SUMS.txt',
    },
    {
      name: 'MarkLite_pdf_runtime.zip',
      size: 2048000,
      browserDownloadUrl: 'https://github.com/demo/marklite/releases/download/v0.2.0/MarkLite_pdf_runtime.zip',
    },
    {
      name: 'MarkLite_0.2.0_x64_lite.msi',
      size: 1620000,
      browserDownloadUrl: 'https://github.com/demo/marklite/releases/download/v0.2.0/MarkLite_0.2.0_x64_lite.msi',
    },
    {
      name: 'MarkLite_0.2.0_x64_compat_setup.exe',
      size: 82400000,
      browserDownloadUrl: 'https://github.com/demo/marklite/releases/download/v0.2.0/MarkLite_0.2.0_x64_compat_setup.exe',
    },
    {
      name: 'MarkLite_0.2.0_aarch64_lite.dmg',
      size: 1710000,
      browserDownloadUrl: 'https://github.com/demo/marklite/releases/download/v0.2.0/MarkLite_0.2.0_aarch64_lite.dmg',
    },
  ];

  const winLite = selectMatchingReleaseAsset(sampleAssets, 'lite', 'windows');
  assert.equal(winLite?.name, 'MarkLite_0.2.0_x64_lite.msi');
  assert.equal(formatByteSize(winLite!.size), '1.54 MB');

  const winCompat = selectMatchingReleaseAsset(sampleAssets, 'compat', 'windows');
  assert.equal(winCompat?.name, 'MarkLite_0.2.0_x64_compat_setup.exe');

  const macLite = selectMatchingReleaseAsset(sampleAssets, 'lite', 'macos');
  assert.equal(macLite?.name, 'MarkLite_0.2.0_aarch64_lite.dmg');
});

test('sanitizeGitHubHttpsUrl blocks javascript: and non-GitHub hosts', () => {
  assert.equal(sanitizeGitHubHttpsUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeGitHubHttpsUrl('https://evil.com/payload.exe'), null);
  assert.equal(
    sanitizeGitHubHttpsUrl('https://github.com/demo/marklite/releases/tag/v0.2.0'),
    'https://github.com/demo/marklite/releases/tag/v0.2.0'
  );
});

test('checkGitHubLatestRelease handles update-available, up-to-date, and 404 unreleased states', async () => {
  const mockUpdateFetch = (async () =>
    new Response(
      JSON.stringify({
        tag_name: 'v0.2.0',
        name: 'MarkLite v0.2.0 双引擎版',
        published_at: '2026-12-17T00:00:00Z',
        html_url: 'https://github.com/demo/marklite/releases/tag/v0.2.0',
        body: '- 新增双引擎打包\n- 支持粘贴上传图片',
        assets: [
          {
            name: 'MarkLite_0.2.0_x64_lite.msi',
            size: 1572864,
            browser_download_url:
              'https://github.com/demo/marklite/releases/download/v0.2.0/MarkLite_0.2.0_x64_lite.msi',
          },
        ],
      }),
      { status: 200 }
    )) as unknown as typeof fetch;

  const updateRes = await checkGitHubLatestRelease(
    'demo/marklite',
    '0.1.0',
    'lite',
    { fetchImpl: mockUpdateFetch, os: 'windows' }
  );
  assert.equal(updateRes.status, 'update-available');
  assert.equal(updateRes.latestVersion, '0.2.0');
  assert.equal(updateRes.matchedAsset?.name, 'MarkLite_0.2.0_x64_lite.msi');

  const upToDateRes = await checkGitHubLatestRelease(
    'demo/marklite',
    '0.2.0',
    'lite',
    { fetchImpl: mockUpdateFetch, os: 'windows' }
  );
  assert.equal(upToDateRes.status, 'up-to-date');

  const mock404Fetch = (async () =>
    new Response(JSON.stringify({ message: 'Not Found' }), {
      status: 404,
    })) as unknown as typeof fetch;

  const noReleaseRes = await checkGitHubLatestRelease(
    'demo/marklite',
    '0.1.0',
    'lite',
    { fetchImpl: mock404Fetch }
  );
  assert.equal(noReleaseRes.status, 'no-release');
});

test('selectMatchingReleaseAsset prefers setup installer over portable exe and extracts SHA256SUMS fallback', async () => {
  const sampleHash = 'a'.repeat(64);
  const assets: GitHubReleaseAsset[] = [
    {
      name: 'MarkLite_0.1.3_x64_portable.exe',
      size: 1600000,
      browserDownloadUrl: 'https://github.com/demo/marklite/releases/download/v0.1.3/MarkLite_0.1.3_x64_portable.exe',
      state: 'uploaded',
    },
    {
      name: 'MarkLite_0.1.3_x64-setup_lite.exe',
      size: 1200000,
      browserDownloadUrl: 'https://github.com/demo/marklite/releases/download/v0.1.3/MarkLite_0.1.3_x64-setup_lite.exe',
      state: 'uploaded',
    },
    {
      name: 'MarkLite_0.1.3_x64_en-US_lite.msi',
      size: 1550000,
      browserDownloadUrl: 'https://github.com/demo/marklite/releases/download/v0.1.3/MarkLite_0.1.3_x64_en-US_lite.msi',
      state: 'uploaded',
    },
  ];

  const picked = selectMatchingReleaseAsset(assets, 'lite', 'windows');
  assert.equal(picked?.name, 'MarkLite_0.1.3_x64-setup_lite.exe');

  assert.equal(extractSha256Digest(`sha256:${sampleHash.toUpperCase()}`), sampleHash);
  assert.equal(extractSha256Digest('sha256:bad'), undefined);

  const sums = parseSha256SumsText(`${sampleHash}  MarkLite_0.1.3_x64-setup_lite.exe\n`);
  assert.equal(sums['MarkLite_0.1.3_x64-setup_lite.exe'], sampleHash);

  const mockWithSums = (async (url: string | URL) => {
    const u = String(url);
    if (u.endsWith('SHA256SUMS.txt')) {
      return new Response(`${sampleHash}  MarkLite_0.1.3_x64-setup_lite.exe\n`, { status: 200 });
    }
    return new Response(
      JSON.stringify({
        tag_name: 'v0.1.3',
        draft: false,
        prerelease: false,
        assets: [
          {
            name: 'MarkLite_0.1.3_x64-setup_lite.exe',
            size: 1200000,
            state: 'uploaded',
            browser_download_url:
              'https://github.com/demo/marklite/releases/download/v0.1.3/MarkLite_0.1.3_x64-setup_lite.exe',
          },
          {
            name: 'SHA256SUMS.txt',
            size: 128,
            state: 'uploaded',
            browser_download_url:
              'https://github.com/demo/marklite/releases/download/v0.1.3/SHA256SUMS.txt',
          },
        ],
      }),
      { status: 200 }
    );
  }) as unknown as typeof fetch;

  const res = await checkGitHubLatestRelease('demo/marklite', '0.1.2', 'lite', {
    fetchImpl: mockWithSums,
    os: 'windows',
  });
  assert.equal(res.status, 'update-available');
  assert.equal(res.matchedAsset?.sha256, sampleHash);
});

test('DESKTOP_UPDATE_CHECK_COOLDOWN_MS enforces at least a 24-hour auto-check cooldown', () => {
  assert.equal(DESKTOP_UPDATE_CHECK_COOLDOWN_MS, 24 * 60 * 60_000);
});

test('selectMatchingReleaseAsset never cross-matches Windows binaries to macOS clients', () => {
  const winOnlyAssets: GitHubReleaseAsset[] = [
    {
      name: 'MarkLite_0.7.1_x64-setup.exe',
      size: 2040000,
      browserDownloadUrl: 'https://releases.kkjss.top/marklite/MarkLite_0.7.1_x64-setup.exe',
      state: 'uploaded',
    },
    {
      name: 'MarkLite_0.7.1_x64_zh-CN.msi',
      size: 2510000,
      browserDownloadUrl: 'https://releases.kkjss.top/marklite/MarkLite_0.7.1_x64_zh-CN.msi',
      state: 'uploaded',
    },
  ];
  assert.equal(selectMatchingReleaseAsset(winOnlyAssets, 'lite', 'macos'), null);
  assert.equal(
    selectMatchingReleaseAsset(winOnlyAssets, 'lite', 'windows')?.name,
    'MarkLite_0.7.1_x64-setup.exe'
  );
});

test('checkGitHubLatestRelease respects per-platform self-hosted manifest and GitHub fallback scan', async () => {
  const manifestFetch = (async () =>
    new Response(
      JSON.stringify({
        tag_name: 'v0.7.1',
        version: '0.7.1',
        assets: [
          {
            name: 'MarkLite_0.7.1_x64-setup.exe',
            download_url: 'https://releases.kkjss.top/marklite/MarkLite_0.7.1_x64-setup.exe',
            size: 2040000,
          },
        ],
        platforms: {
          windows: {
            tag_name: 'v0.7.1',
            version: '0.7.1',
            assets: [
              {
                name: 'MarkLite_0.7.1_x64-setup.exe',
                download_url: 'https://releases.kkjss.top/marklite/MarkLite_0.7.1_x64-setup.exe',
                size: 2040000,
              },
            ],
          },
          macos: {
            tag_name: 'v0.7.0',
            version: '0.7.0',
            assets: [
              {
                name: 'MarkLite_0.7.0_aarch64_lite.dmg',
                download_url: 'https://releases.kkjss.top/marklite/MarkLite_0.7.0_aarch64_lite.dmg',
                size: 3255000,
              },
            ],
          },
        },
      }),
      { status: 200 }
    )) as unknown as typeof fetch;

  const winRes = await checkGitHubLatestRelease('a8655099449/markLite', '0.7.0', 'lite', {
    fetchImpl: manifestFetch,
    selfHostedUrl: 'https://releases.kkjss.top/marklite/latest.json',
    os: 'windows',
  });
  assert.equal(winRes.status, 'update-available');
  assert.equal(winRes.latestVersion, '0.7.1');
  assert.equal(winRes.matchedAsset?.name, 'MarkLite_0.7.1_x64-setup.exe');

  const macUpToDate = await checkGitHubLatestRelease('a8655099449/markLite', '0.7.0', 'lite', {
    fetchImpl: manifestFetch,
    selfHostedUrl: 'https://releases.kkjss.top/marklite/latest.json',
    os: 'macos',
  });
  assert.equal(macUpToDate.status, 'up-to-date');
  assert.equal(macUpToDate.latestVersion, '0.7.0');

  const macUpgrade = await checkGitHubLatestRelease('a8655099449/markLite', '0.6.9', 'lite', {
    fetchImpl: manifestFetch,
    selfHostedUrl: 'https://releases.kkjss.top/marklite/latest.json',
    os: 'macos',
  });
  assert.equal(macUpgrade.status, 'update-available');
  assert.equal(macUpgrade.latestVersion, '0.7.0');
  assert.equal(macUpgrade.matchedAsset?.name, 'MarkLite_0.7.0_aarch64_lite.dmg');

  // GitHub API fallback: /releases/latest is Windows-only v0.7.1, scan /releases?per_page=8 for macOS v0.7.0
  const ghFallbackFetch = (async (url: string | URL) => {
    const u = String(url);
    if (u.includes('/releases/latest')) {
      return new Response(
        JSON.stringify({
          tag_name: 'v0.7.1',
          assets: [
            {
              name: 'MarkLite_0.7.1_x64-setup.exe',
              size: 2040000,
              browser_download_url:
                'https://github.com/demo/marklite/releases/download/v0.7.1/MarkLite_0.7.1_x64-setup.exe',
            },
          ],
        }),
        { status: 200 }
      );
    }
    return new Response(
      JSON.stringify([
        {
          tag_name: 'v0.7.1',
          assets: [
            {
              name: 'MarkLite_0.7.1_x64-setup.exe',
              size: 2040000,
              browser_download_url:
                'https://github.com/demo/marklite/releases/download/v0.7.1/MarkLite_0.7.1_x64-setup.exe',
            },
          ],
        },
        {
          tag_name: 'v0.7.0',
          assets: [
            {
              name: 'MarkLite_0.7.0_aarch64_lite.dmg',
              size: 3255000,
              browser_download_url:
                'https://github.com/demo/marklite/releases/download/v0.7.0/MarkLite_0.7.0_aarch64_lite.dmg',
            },
          ],
        },
      ]),
      { status: 200 }
    );
  }) as unknown as typeof fetch;

  const ghMacUpToDate = await checkGitHubLatestRelease('demo/marklite', '0.7.0', 'lite', {
    fetchImpl: ghFallbackFetch,
    os: 'macos',
  });
  assert.equal(ghMacUpToDate.status, 'up-to-date');

  const ghMacUpgrade = await checkGitHubLatestRelease('demo/marklite', '0.6.9', 'lite', {
    fetchImpl: ghFallbackFetch,
    os: 'macos',
  });
  assert.equal(ghMacUpgrade.status, 'update-available');
  assert.equal(ghMacUpgrade.latestVersion, '0.7.0');
  assert.equal(ghMacUpgrade.matchedAsset?.name, 'MarkLite_0.7.0_aarch64_lite.dmg');
});

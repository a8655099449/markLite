import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkGitHubLatestRelease,
  compareSemver,
  formatByteSize,
  parseGitHubRepo,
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

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildVirtualFilesFromGitHubPull,
  createGitHubRepository,
  encodeBytesToBase64,
  fetchGitHubRepoFiles,
  isSyncableRepoPath,
  isValidGitBranchName,
  parseGitHubRepoInput,
  pushFilesToGitHubRepo,
  redactSecretFromText,
  sanitizeGitHubRepoName,
  suggestGitHubRepoName,
  verifyGitHubToken,
} from './githubSync';

test('parseGitHubRepoInput accepts shorthand, HTTPS, and SSH GitHub URLs and rejects unsafe inputs', () => {
  assert.deepEqual(parseGitHubRepoInput('octocat/marklite-notes'), {
    owner: 'octocat',
    repo: 'marklite-notes',
    fullName: 'octocat/marklite-notes',
    htmlUrl: 'https://github.com/octocat/marklite-notes',
    httpsUrl: 'https://github.com/octocat/marklite-notes.git',
    cloneUrl: 'https://github.com/octocat/marklite-notes.git',
    sshUrl: 'git@github.com:octocat/marklite-notes.git',
  });

  assert.equal(
    parseGitHubRepoInput('https://github.com/octocat/hello.world.git')?.fullName,
    'octocat/hello.world'
  );
  assert.equal(
    parseGitHubRepoInput('git@github.com:octocat/notes.git')?.fullName,
    'octocat/notes'
  );
  assert.equal(
    parseGitHubRepoInput('ssh://git@github.com/octocat/notes.git')?.fullName,
    'octocat/notes'
  );

  // Reject CLI option injection, traversal, whitespace, and non-GitHub hosts
  assert.equal(parseGitHubRepoInput('--upload-pack=sh'), null);
  assert.equal(parseGitHubRepoInput('-evil/repo'), null);
  assert.equal(parseGitHubRepoInput('https://evil.example.com/a/b'), null);
  assert.equal(parseGitHubRepoInput('octocat/../secret'), null);
  assert.equal(parseGitHubRepoInput('octocat/repo with space'), null);
});

test('isValidGitBranchName, sanitizeGitHubRepoName, isSyncableRepoPath, and redactSecretFromText enforce safety', () => {
  assert.equal(isValidGitBranchName('main'), true);
  assert.equal(isValidGitBranchName('feature/cloud-sync_v2'), true);
  assert.equal(isValidGitBranchName('-flag'), false);
  assert.equal(isValidGitBranchName('a..b'), false);
  assert.equal(isValidGitBranchName('bad@{0}'), false);

  assert.equal(sanitizeGitHubRepoName('My Notes 2026!'), 'My-Notes-2026');
  assert.equal(sanitizeGitHubRepoName('中文笔记库', 'marklite-notes'), 'marklite-notes');
  assert.equal(suggestGitHubRepoName('My Notes 2026!'), 'My-Notes-2026');
  const slugA = suggestGitHubRepoName('待办任务');
  const slugB = suggestGitHubRepoName('工作记录');
  assert.match(slugA, /^notes-[0-9a-f]{6}$/);
  assert.match(slugB, /^notes-[0-9a-f]{6}$/);
  assert.notEqual(slugA, slugB);

  assert.equal(isSyncableRepoPath('README.md').allowed, true);
  assert.equal(isSyncableRepoPath('docs/sprint.todo').allowed, true);
  assert.equal(isSyncableRepoPath('2026/may.diary').allowed, true);
  assert.equal(isSyncableRepoPath('.git/config').allowed, false);
  assert.equal(isSyncableRepoPath('../outside.md').allowed, false);
  assert.equal(isSyncableRepoPath('node_modules/pkg/README.md').allowed, false);
  assert.equal(isSyncableRepoPath('/etc/passwd').allowed, false);

  const secret = 'ghp_SUPERSECRETTOKEN123456';
  const redacted = redactSecretFromText(`fatal: auth failed for ${secret}`, secret);
  assert.equal(redacted.includes(secret), false);
  assert.ok(redacted.includes('***'));
});

test('verifyGitHubToken and createGitHubRepository communicate with GitHub REST API cleanly', async () => {
  const requests: Array<{ url: string; method: string; auth?: string }> = [];
  const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method || 'GET';
    const headers = (init?.headers || {}) as Record<string, string>;
    requests.push({ url, method, auth: headers.Authorization });

    if (url.endsWith('/user') && method === 'GET') {
      return new Response(JSON.stringify({ login: 'octocat', name: 'The Octocat' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.endsWith('/user/repos') && method === 'POST') {
      const body = JSON.parse(String(init?.body || '{}')) as { name: string; private: boolean };
      return new Response(
        JSON.stringify({
          name: body.name,
          full_name: `octocat/${body.name}`,
          html_url: `https://github.com/octocat/${body.name}`,
          clone_url: `https://github.com/octocat/${body.name}.git`,
          ssh_url: `git@github.com:octocat/${body.name}.git`,
          default_branch: 'main',
          private: body.private,
          owner: { login: 'octocat' },
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response('Not Found', { status: 404 });
  }) as typeof fetch;

  const user = await verifyGitHubToken('ghp_test_token', fakeFetch);
  assert.equal(user.login, 'octocat');

  const created = await createGitHubRepository(
    { token: 'ghp_test_token', name: 'my-notes', isPrivate: true },
    fakeFetch
  );
  assert.equal(created.fullName, 'octocat/my-notes');
  assert.equal(created.isPrivate, true);
  assert.equal(requests[0]?.auth, 'Bearer ghp_test_token');
  assert.equal(requests[1]?.method, 'POST');
});

test('fetchGitHubRepoFiles pulls repo tree and builds virtual files cleanly', async () => {
  const readmeB64 = encodeBytesToBase64(new TextEncoder().encode('# Remote Notes\nHello cloud!\n'));
  const todoB64 = encodeBytesToBase64(
    new TextEncoder().encode(
      JSON.stringify({ version: 2, title: 'Sprint', items: [{ id: '1', kind: 'task', text: 'Ship sync', done: false }] })
    )
  );

  const fakeFetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith('/repos/demo/vault')) {
      return new Response(JSON.stringify({ default_branch: 'main' }), { status: 200 });
    }
    if (url.includes('/git/trees/main?recursive=1')) {
      return new Response(
        JSON.stringify({
          tree: [
            { path: 'README.md', type: 'blob', sha: 'sha-readme', size: 32 },
            { path: 'tasks/sprint.todo', type: 'blob', sha: 'sha-todo', size: 120 },
            { path: '.git/HEAD', type: 'blob', sha: 'sha-git', size: 10 },
          ],
          truncated: false,
        }),
        { status: 200 }
      );
    }
    if (url.endsWith('/git/blobs/sha-readme')) {
      return new Response(JSON.stringify({ content: readmeB64, encoding: 'base64' }), {
        status: 200,
      });
    }
    if (url.endsWith('/git/blobs/sha-todo')) {
      return new Response(JSON.stringify({ content: todoB64, encoding: 'base64' }), {
        status: 200,
      });
    }
    return new Response('Not Found', { status: 404 });
  }) as typeof fetch;

  const pulled = await fetchGitHubRepoFiles({ owner: 'demo', repo: 'vault' }, fakeFetch);
  assert.equal(pulled.branch, 'main');
  assert.equal(pulled.files.length, 2);
  assert.deepEqual(
    pulled.files.map((f) => f.relativePath),
    ['README.md', 'tasks/sprint.todo']
  );

  const vFiles = buildVirtualFilesFromGitHubPull('vault', pulled.files);
  assert.equal(vFiles.length, 2);
  assert.equal((vFiles[1] as File & { webkitRelativePath?: string }).webkitRelativePath, 'vault/tasks/sprint.todo');
});

test('pushFilesToGitHubRepo handles brand-new empty repository via Contents API bootstrap and updates existing branches via Git Data API', async () => {
  const calls: string[] = [];
  const fakeFetchEmpty = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method || 'GET';
    calls.push(`${method} ${url}`);
    if (url.includes('/git/ref/heads/main') && method === 'GET') {
      return new Response(JSON.stringify({ message: 'Git Repository is empty.' }), { status: 409 });
    }
    if (url.includes('/contents/') && method === 'PUT') {
      return new Response(
        JSON.stringify({ commit: { sha: 'commit-1', tree: { sha: 'tree-1' } } }),
        { status: 201 }
      );
    }
    if (url.endsWith('/git/blobs') && method === 'POST') {
      return new Response(JSON.stringify({ sha: 'blob-2' }), { status: 201 });
    }
    if (url.endsWith('/git/trees') && method === 'POST') {
      return new Response(JSON.stringify({ sha: 'tree-2' }), { status: 201 });
    }
    if (url.endsWith('/git/commits') && method === 'POST') {
      return new Response(JSON.stringify({ sha: 'commit-2' }), { status: 201 });
    }
    if (url.includes('/git/refs/heads/main') && method === 'PATCH') {
      return new Response(JSON.stringify({ object: { sha: 'commit-2' } }), { status: 200 });
    }
    return new Response('Not Found', { status: 404 });
  }) as typeof fetch;

  const res = await pushFilesToGitHubRepo(
    {
      owner: 'octocat',
      repo: 'fresh-repo',
      branch: 'main',
      token: 'ghp_test',
      files: [
        { relativePath: 'README.md', bytes: new TextEncoder().encode('# Hello') },
        { relativePath: 'notes/a.md', bytes: new TextEncoder().encode('Body') },
      ],
    },
    fakeFetchEmpty
  );

  assert.equal(res.uploadedCount, 2);
  assert.equal(res.commitSha, 'commit-2');
  assert.ok(calls.some((c) => c.startsWith('PUT ') && c.includes('/contents/README.md')));
  assert.ok(calls.some((c) => c.startsWith('POST ') && c.endsWith('/git/blobs')));
  assert.ok(calls.some((c) => c.startsWith('PATCH ') && c.includes('/git/refs/heads/main')));
});

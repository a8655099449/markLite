import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildServiceRuntimeKey,
  createEmptyLaunchConfig,
  parseLaunchConfig,
  resolveEffectiveServiceUrl,
  resolveServiceCwd,
  serializeLaunchConfig,
  sniffLocalUrlFromLogLine,
  stripAnsiCodes,
} from './launchCodec';

test('parseLaunchConfig & serializeLaunchConfig round-trip cleanly and handle invalid JSON gracefully', () => {
  const initial = createEmptyLaunchConfig('我的研发环境');
  const serialized = serializeLaunchConfig(initial);
  const parsed = parseLaunchConfig(serialized);

  assert.equal(parsed.parseError, null);
  assert.equal(parsed.config.title, '我的研发环境');
  assert.equal(parsed.config.projects.length, 1);
  assert.equal(parsed.config.projects[0].services.length, 2);

  const bad = parseLaunchConfig('{invalid json');
  assert.ok(bad.parseError);
  assert.equal(bad.config.projects.length, 0);

  const empty = parseLaunchConfig('');
  assert.equal(empty.parseError, null);
  assert.equal(empty.config.projects.length, 0);
});

test('resolveServiceCwd & buildServiceRuntimeKey normalize Windows and POSIX monorepo paths', () => {
  const proj = { rootDir: 'D:\\projects\\ys-workplace' };
  const svc = { cwd: 'backend', command: 'npm  run   dev' };

  assert.equal(resolveServiceCwd(proj, svc), 'D:\\projects\\ys-workplace\\backend');
  assert.equal(
    resolveServiceCwd({ rootDir: '' }, { cwd: 'frontend' }, 'D:\\projects\\ys-workplace\\dev.launch'),
    'D:\\projects\\ys-workplace\\frontend'
  );
  assert.equal(
    resolveServiceCwd(proj, { cwd: 'D:\\other\\svc' }),
    'D:\\other\\svc'
  );
  assert.equal(
    buildServiceRuntimeKey(proj, svc),
    'd:/projects/ys-workplace/backend::npm run dev'
  );
});

test('stripAnsiCodes, sniffLocalUrlFromLogLine, and resolveEffectiveServiceUrl handle drifted Vite ports', () => {
  const raw = '\x1b[32m➜  Local:\x1b[0m   \x1b[36mhttp://localhost:\x1b[1m5174\x1b[22m/\x1b[0m';
  assert.equal(stripAnsiCodes(raw), '➜  Local:   http://localhost:5174/');
  assert.equal(sniffLocalUrlFromLogLine(raw), 'http://localhost:5174/');
  assert.equal(
    sniffLocalUrlFromLogLine('listening on http://0.0.0.0:8080/api'),
    'http://localhost:8080/api'
  );
  assert.equal(
    resolveEffectiveServiceUrl(
      { url: 'http://localhost:5173', port: 5173 },
      { detectedUrl: 'http://localhost:5174/', port: 5174 }
    ),
    'http://localhost:5174/'
  );
  assert.equal(
    resolveEffectiveServiceUrl({ port: 3000 }, null),
    'http://localhost:3000'
  );
});

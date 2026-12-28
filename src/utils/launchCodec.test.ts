import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildServiceRuntimeKey,
  buildWechatDevToolsActions,
  createEmptyLaunchConfig,
  parseLaunchConfig,
  resolveEffectiveServiceConfig,
  resolveEffectiveServiceUrl,
  resolveServiceCwd,
  serializeLaunchConfig,
  sniffLocalUrlFromLogLine,
  sortServicesByDependencies,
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

test('service actions and WeChat DevTools presets round-trip cleanly', () => {
  const presets = buildWechatDevToolsActions('D:\\projects\\yeshe.booking\\YESpace-miniapp');
  assert.equal(presets.length, 3);
  assert.equal(presets[0].runOnStart, true);
  assert.ok(presets[0].command.includes('--window-mode liteMode'));

  const cfg = createEmptyLaunchConfig('小程序工作台');
  cfg.projects[0].services[0].actions = presets;
  const parsed = parseLaunchConfig(serializeLaunchConfig(cfg));
  assert.equal(parsed.parseError, null);
  assert.equal(parsed.config.projects[0].services[0].actions?.length, 3);
  assert.equal(parsed.config.projects[0].services[0].actions?.[0].runOnStart, true);
  assert.equal(parsed.config.projects[0].services[0].actions?.[2].label, '推手机预览');
});

test('profiles, dependsOn topological sort, and presets work and round-trip cleanly', () => {
  const ordered = sortServicesByDependencies([
    { id: 'web', dependsOn: ['api'] },
    { id: 'miniapp', dependsOn: ['api'] },
    { id: 'api' },
  ]);
  assert.deepEqual(
    ordered.map((x) => x.id),
    ['api', 'web', 'miniapp']
  );

  // Cyclic dependencies should not hang
  const cyclic = sortServicesByDependencies([
    { id: 'a', dependsOn: ['b'] },
    { id: 'b', dependsOn: ['a'] },
  ]);
  assert.equal(cyclic.length, 2);

  const svc = {
    id: 'mini',
    name: 'YESpace 小程序',
    command: 'pnpm dev',
    profiles: [
      { id: 'dev', label: 'dev', command: 'pnpm run dev:weapp:dev' },
      { id: 'local', label: 'local', command: 'pnpm run dev:weapp:local', port: 19093 },
    ],
    activeProfileId: 'local',
    dependsOn: ['api'],
  };
  const eff = resolveEffectiveServiceConfig(svc);
  assert.equal(eff.command, 'pnpm run dev:weapp:local');
  assert.equal(eff.port, 19093);

  const cfg = createEmptyLaunchConfig('联调台');
  cfg.projects[0].services.push(svc);
  cfg.presets = [{ id: 'fullstack', name: '全栈联调', serviceRefs: ['example-project/mini'] }];
  const reparsed = parseLaunchConfig(serializeLaunchConfig(cfg));
  assert.equal(reparsed.parseError, null);
  assert.equal(reparsed.config.presets?.length, 1);
  assert.equal(reparsed.config.projects[0].services[2].activeProfileId, 'local');
  assert.deepEqual(reparsed.config.projects[0].services[2].dependsOn, ['api']);
});

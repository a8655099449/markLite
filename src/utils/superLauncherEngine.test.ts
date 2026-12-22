import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMd5Hex,
  computeNextCronRuns,
  computeSha256Hex,
  convertIdentifierCases,
  decodeBase64Utf8,
  encodeBase64Utf8,
  evaluateSafeMath,
  evaluateSuperQuery,
  generateStrongPassword,
  generateUuidV4,
  jsonToTypeScriptInterfaces,
  parseColorString,
} from './superLauncherEngine';
import {
  clearUnpinnedClipboardEntryList,
  detectClipboardCategory,
  filterClipboardEntryList,
  removeClipboardEntryList,
  togglePinClipboardEntryList,
  upsertClipboardEntryList,
} from './clipboardHistoryStore';

test('UTF-8 Base64, RFC 1321 MD5, and FIPS 180-4 SHA-256 produce exact standard vectors', () => {
  const sample = 'MarkLite 超级工作台 🚀';
  const b64 = encodeBase64Utf8(sample);
  assert.equal(decodeBase64Utf8(b64), sample);

  // Standard test vectors for "abc" and ""
  assert.equal(computeMd5Hex(''), 'd41d8cd98f00b204e9800998ecf8427e');
  assert.equal(computeMd5Hex('abc'), '900150983cd24fb0d6963f7d28e17f72');
  assert.equal(
    computeSha256Hex(''),
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
  );
  assert.equal(
    computeSha256Hex('abc'),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
  );
});

test('evaluateSafeMath computes arithmetic, powers, hex/binary literals, and functions without eval and ignores plain dates', () => {
  assert.equal(evaluateSafeMath('(1280 * 0.85) + 256'), 1344);
  assert.equal(evaluateSafeMath('2^10 + 0xff + 0b1010'), 1024 + 255 + 10);
  assert.equal(evaluateSafeMath('sqrt(144) * 3'), 36);
  assert.equal(evaluateSafeMath('0.1 + 0.2'), 0.3);
  // Plain ISO date should NOT be treated as math subtraction
  assert.equal(evaluateSafeMath('2026-12-21'), null);
  // Division by zero safely returns null
  assert.equal(evaluateSafeMath('100 / 0'), null);
});

test('jsonToTypeScriptInterfaces infers nested interfaces and arrays accurately', () => {
  const ts = jsonToTypeScriptInterfaces(
    {
      userId: 101,
      userName: 'kuang',
      active: true,
      roles: ['admin', 'editor'],
      profile: { theme: 'dark', fontSize: 15 },
    },
    'UserResponse'
  );
  assert.ok(ts.includes('export interface Profile'));
  assert.ok(ts.includes('export interface UserResponse'));
  assert.ok(ts.includes('userId: number;'));
  assert.ok(ts.includes('roles: string[];'));
  assert.ok(ts.includes('profile: Profile;'));
});

test('parseColorString converts HEX, RGB, and HSL bi-directionally', () => {
  const fromHex = parseColorString('#3b82f6');
  assert.ok(fromHex);
  assert.equal(fromHex.hex, '#3B82F6');
  assert.equal(fromHex.rgb, 'rgb(59, 130, 246)');
  assert.ok(fromHex.hsl.startsWith('hsl(217,'));

  const fromRgb = parseColorString('rgb(255, 0, 128)');
  assert.ok(fromRgb);
  assert.equal(fromRgb.hex, '#FF0080');
});

test('convertIdentifierCases, UUID v4, password generator, and Cron predictor work deterministically', () => {
  const cases = convertIdentifierCases('UserAuth_token-ID');
  assert.deepEqual(cases, {
    camelCase: 'userAuthTokenId',
    PascalCase: 'UserAuthTokenId',
    snake_case: 'user_auth_token_id',
    'kebab-case': 'user-auth-token-id',
    CONSTANT_CASE: 'USER_AUTH_TOKEN_ID',
  });

  const uuid = generateUuidV4();
  assert.match(
    uuid,
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
  );

  const pwd = generateStrongPassword(24, true);
  assert.equal(pwd.length, 24);

  const base = new Date('2026-12-21T09:02:15');
  const runs = computeNextCronRuns('*/15 9-18 * * *', 3, base);
  assert.ok(runs);
  assert.equal(runs.length, 3);
  assert.equal(runs[0].getMinutes(), 15);
  assert.equal(runs[1].getMinutes(), 30);
  assert.equal(runs[2].getMinutes(), 45);
});

test('evaluateSuperQuery auto-recognizes timestamps, JSON, JWT, Base64, colors, quick-todo, port, and ip commands', () => {
  const tsCards = evaluateSuperQuery('1734789123', { nowMs: 1734789123000 });
  assert.ok(tsCards.some((c) => c.category === 'timestamp'));

  const jsonCards = evaluateSuperQuery('{"ok":true,"count":3}');
  const jsonCard = jsonCards.find((c) => c.category === 'json');
  assert.ok(jsonCard);
  assert.equal(jsonCard.rows.length, 3);

  const jwtHeader = encodeBase64Utf8(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const jwtPayload = encodeBase64Utf8(
    JSON.stringify({ sub: 'u_1', role: 'admin', exp: 1900000000 })
  );
  const jwtCards = evaluateSuperQuery(`${jwtHeader}.${jwtPayload}.sig`, {
    nowMs: 1734789123000,
  });
  assert.ok(jwtCards.some((c) => c.category === 'jwt'));

  const todoCards = evaluateSuperQuery('todo 优化冷启动速度 #性能 !高优');
  assert.equal(todoCards[0].category, 'todo');
  assert.equal(todoCards[0].quickTodoText, '优化冷启动速度 #性能 !高优');

  const portCards = evaluateSuperQuery('port 3000');
  assert.equal(portCards[0].category, 'port');
  assert.equal(portCards[0].portQuery, 3000);

  const ipCards = evaluateSuperQuery('ip');
  assert.equal(ipCards[0].category, 'ip');
  assert.equal(ipCards[0].isNativeIpPanel, true);
});

test('clipboardHistoryStore deduplicates, categorizes, pins to top, filters, and clears unpinned safely', () => {
  assert.equal(detectClipboardCategory('{"a":1}', 'text'), 'json');
  assert.equal(detectClipboardCategory('https://marklite.app/docs', 'text'), 'url');
  assert.equal(detectClipboardCategory('#3B82F6', 'text'), 'color');
  assert.equal(detectClipboardCategory('1734789123', 'text'), 'timestamp');

  let list = upsertClipboardEntryList([], { text: 'first item', now: 1000 });
  list = upsertClipboardEntryList(list, { text: '{"hello":"world"}', now: 2000 });
  list = upsertClipboardEntryList(list, { text: 'first item', now: 3000 }); // duplicate bumps to top
  assert.equal(list.length, 2);
  assert.equal(list[0].text, 'first item');

  // Pin second item ('{"hello":"world"}') -> moves above unpinned items
  list = togglePinClipboardEntryList(list, list[1].id);
  assert.equal(list[0].pinned, true);
  assert.equal(list[0].category, 'json');

  // Filtering
  const filtered = filterClipboardEntryList(list, 'hello');
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].category, 'json');

  // Clear unpinned preserves pinned items
  const afterClear = clearUnpinnedClipboardEntryList(list);
  assert.equal(afterClear.length, 1);
  assert.equal(afterClear[0].pinned, true);

  const afterRemove = removeClipboardEntryList(afterClear, afterClear[0].id);
  assert.equal(afterRemove.length, 0);
});

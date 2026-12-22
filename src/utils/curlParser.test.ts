import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isCurlCommandText,
  parseCurlCommand,
  wrapCurlAsMarkdownBlock,
} from './curlParser';

test('parseCurlCommand parses Windows CMD Chrome DevTools cURL with caret escapes', () => {
  const sample = `curl --url ^"http://localhost:5174/api/spatial/admin/projects/prj_f909805bae88/buildings/bld_467c82dc01cd/floors/fl_208d87f873b9?dryRun=1^" ^
  -X ^"PATCH^" ^
  -H ^"Accept: */*^" ^
  -H ^"Content-Type: application/json^" ^
  -b ^"Hm_lvt_d214de0a35477415854f2f399b808bc8=1796347024; poe2_copilot_language=zh-CN^" ^
  -H ^"X-Admin-Token: eyJhbGciOiJIUzI1NiJ9.test^" ^
  -H ^"sec-ch-ua: ^\\^"Google Chrome^\\^";v=^\\^"159^\\^"^" ^
  --data-raw ^"^{^\\^"floor_name^\\^":^\\^"18F^\\^"^}^"`;

  assert.equal(isCurlCommandText(sample), true);
  const parsed = parseCurlCommand(sample);
  assert.ok(parsed);
  assert.equal(parsed.method, 'PATCH');
  assert.equal(
    parsed.url,
    'http://localhost:5174/api/spatial/admin/projects/prj_f909805bae88/buildings/bld_467c82dc01cd/floors/fl_208d87f873b9?dryRun=1'
  );
  assert.equal(parsed.origin, 'http://localhost:5174');
  assert.equal(parsed.queryParams.length, 1);
  assert.deepEqual(parsed.queryParams[0], { name: 'dryRun', value: '1' });
  assert.equal(parsed.cookies.length, 2);
  assert.equal(parsed.cookies[1].name, 'poe2_copilot_language');
  assert.equal(parsed.cookies[1].value, 'zh-CN');
  assert.equal(parsed.body, '{"floor_name":"18F"}');
  assert.ok(parsed.bodyJsonPretty?.includes('"floor_name": "18F"'));
  const tokenHeader = parsed.headers.find((h) => h.name === 'X-Admin-Token');
  assert.ok(tokenHeader?.sensitive);
});

test('parseCurlCommand parses standard Bash cURL and infers POST from --data-raw', () => {
  const bash = `curl 'https://api.example.com/v1/tasks?limit=20' \\
  -H 'Authorization: Bearer secret_token' \\
  -H 'Content-Type: application/json' \\
  --data-raw '{"title":"Ship v0.6.2"}'`;

  const parsed = parseCurlCommand(bash);
  assert.ok(parsed);
  assert.equal(parsed.method, 'POST');
  assert.equal(parsed.origin, 'https://api.example.com');
  assert.equal(parsed.pathname, '/v1/tasks');
  assert.equal(parsed.headers.length, 2);
  assert.ok(parsed.bodyJsonPretty?.includes('"title": "Ship v0.6.2"'));
  assert.ok(wrapCurlAsMarkdownBlock(bash).startsWith('```curl\n'));
});

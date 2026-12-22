import test from 'node:test';
import assert from 'node:assert/strict';
import {
  harArchiveToMarkdown,
  harEntryToCurl,
  parseHarContent,
} from './harParser';

test('parseHarContent parses HAR 1.2 entries, pretty JSON bodies, timings, and cURL export', () => {
  const sampleHar = JSON.stringify({
    log: {
      version: '1.2',
      creator: { name: 'WebInspector', version: '537.36' },
      entries: [
        {
          startedDateTime: '2026-12-22T05:00:00.000Z',
          time: 128.4,
          _resourceType: 'fetch',
          serverIPAddress: '127.0.0.1',
          request: {
            method: 'PATCH',
            url: 'http://localhost:5174/api/floors/fl_1?dryRun=true',
            httpVersion: 'HTTP/1.1',
            headers: [
              { name: 'Content-Type', value: 'application/json' },
              { name: 'X-Admin-Token', value: 'abc.def' },
            ],
            queryString: [{ name: 'dryRun', value: 'true' }],
            postData: {
              mimeType: 'application/json',
              text: '{"floor_name":"18F"}',
            },
          },
          response: {
            status: 200,
            statusText: 'OK',
            httpVersion: 'HTTP/1.1',
            headers: [{ name: 'Content-Type', value: 'application/json' }],
            content: {
              size: 27,
              mimeType: 'application/json',
              text: '{"ok":true,"floor":"18F"}',
            },
          },
          timings: {
            blocked: 1.2,
            dns: 0,
            connect: 3.1,
            ssl: -1,
            send: 0.4,
            wait: 120.5,
            receive: 3.2,
          },
        },
        {
          startedDateTime: '2026-12-22T05:00:00.200Z',
          time: 42,
          request: {
            method: 'GET',
            url: 'http://localhost:5174/api/missing',
            headers: [],
          },
          response: {
            status: 404,
            statusText: 'Not Found',
            content: { size: 15, mimeType: 'text/plain', text: 'not found' },
          },
          timings: { wait: 40, receive: 2 },
        },
      ],
    },
  });

  const parsed = parseHarContent(sampleHar);
  assert.equal(parsed.parseError, null);
  assert.equal(parsed.entries.length, 2);
  assert.equal(parsed.errorCount, 1);
  assert.equal(parsed.entries[0].resourceType, 'xhr');
  assert.ok(parsed.entries[0].requestBodyPretty?.includes('"floor_name": "18F"'));
  assert.ok(parsed.entries[0].responseBodyPretty?.includes('"ok": true'));

  const curl = harEntryToCurl(parsed.entries[0]);
  assert.ok(curl.includes('curl '));
  assert.ok(curl.includes('-X PATCH'));
  assert.ok(curl.includes('X-Admin-Token: abc.def'));
  assert.ok(curl.includes('--data-raw'));

  const md = harArchiveToMarkdown(parsed, '测试抓包');
  assert.ok(md.includes('# 测试抓包'));
  assert.ok(md.includes('| 1 | `PATCH` | 200 |'));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { getCharPinyinSyllables, scorePinyinMatch } from './pinyinMatch';
import {
  getAppFrecencyScore,
  normalizeAppUsageKey,
  sortAppsByFrecency,
  type AppUsageMap,
} from './appUsageStore';

test('scorePinyinMatch matches full pinyin, initials, mixed syllable prefixes, and English acronyms', () => {
  // Full pinyin & initials for Chinese desktop apps
  assert.ok(scorePinyinMatch('微信', 'wx') > 0);
  assert.ok(scorePinyinMatch('微信', 'weixin') > 0);
  assert.ok(scorePinyinMatch('微信', 'weix') > 0);
  assert.ok(scorePinyinMatch('迅雷下载', 'xl') > 0);
  assert.ok(scorePinyinMatch('迅雷下载', 'xlxz') > 0);
  assert.ok(scorePinyinMatch('迅雷下载', 'xunlei') > 0);
  assert.ok(scorePinyinMatch('迅雷下载', 'xunl') > 0);
  assert.ok(scorePinyinMatch('硬件助手', 'yjzs') > 0);
  assert.ok(scorePinyinMatch('硬件助手', 'yingjian') > 0);
  assert.ok(scorePinyinMatch('文件夹', 'wjj') > 0);
  assert.ok(scorePinyinMatch('网易云音乐', 'wyyy') > 0);
  assert.ok(scorePinyinMatch('网易云音乐', 'yinyue') > 0);
  assert.ok(scorePinyinMatch('火绒安全', 'hraq') > 0);
  assert.ok(scorePinyinMatch('火绒安全', 'huorong') > 0);
  assert.ok(scorePinyinMatch('腾讯会议', 'txhy') > 0);
  assert.ok(scorePinyinMatch('微信开发者工具', 'wxkfz') > 0);

  // English CamelCase & space-separated acronyms
  assert.ok(scorePinyinMatch('HBuilderX', 'hbx') > 0);
  assert.ok(scorePinyinMatch('WeMeeting', 'wm') > 0);
  assert.ok(scorePinyinMatch('MarkLite', 'ml') > 0);
  assert.ok(scorePinyinMatch('TinyDisk', 'td') > 0);
  assert.ok(scorePinyinMatch('Snow Shot', 'ss') > 0);
  assert.ok(scorePinyinMatch('SpaceSniffer', 'ss') > 0);

  // Exact / prefix beats loose match, non-matching returns 0
  assert.ok(scorePinyinMatch('MarkLite', 'mark') > scorePinyinMatch('MarkLite', 'ml'));
  assert.equal(scorePinyinMatch('迅雷下载', 'chrome'), 0);
  assert.ok(getCharPinyinSyllables('微').includes('wei'));
});

test('sortAppsByFrecency floats most frequently & recently launched apps to the front', () => {
  const now = 1_800_000_000_000;
  const apps = [
    { name: 'Alpha', path: 'C:\\Apps\\Alpha.lnk', source: '开始菜单' },
    { name: 'MarkLite', path: 'C:\\Apps\\MarkLite.lnk', source: '开始菜单' },
    { name: '迅雷下载', path: 'C:\\Apps\\Xunlei.lnk', source: '桌面快捷方式' },
    { name: 'HBuilderX', path: 'C:\\Apps\\HBuilderX.lnk', source: '桌面快捷方式' },
  ];

  const usage: AppUsageMap = {
    [normalizeAppUsageKey('C:\\Apps\\Xunlei.lnk')]: { count: 8, lastUsedAt: now - 3600_000 },
    [normalizeAppUsageKey('C:\\Apps\\MarkLite.lnk')]: { count: 5, lastUsedAt: now - 60_000 },
    [normalizeAppUsageKey('C:\\Apps\\HBuilderX.lnk')]: { count: 1, lastUsedAt: now - 86400_000 * 10 },
  };

  assert.ok(
    getAppFrecencyScore('C:\\Apps\\Xunlei.lnk', usage, now) >
      getAppFrecencyScore('C:\\Apps\\MarkLite.lnk', usage, now)
  );
  const sorted = sortAppsByFrecency(apps, usage, now);
  assert.deepEqual(
    sorted.map((a) => a.name),
    ['迅雷下载', 'MarkLite', 'HBuilderX', 'Alpha']
  );
});

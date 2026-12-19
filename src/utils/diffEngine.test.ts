import assert from 'node:assert/strict';
import test from 'node:test';
import { computeLcsLineDiff } from './diffEngine';

test('computeLcsLineDiff returns empty lines for identical documents', () => {
  const res = computeLcsLineDiff('a\nb\nc', 'a\nb\nc');
  assert.equal(res.added, 0);
  assert.equal(res.removed, 0);
  assert.equal(res.unchanged, 3);
  assert.equal(res.lines.length, 0);
});

test('computeLcsLineDiff accurately tracks insertions, deletions, and line numbers', () => {
  const oldDoc = ['L1', 'L2', 'old3', 'L4', 'L5', 'L6', 'L7', 'L8', 'L9', 'end'].join('\n');
  const newDoc = ['L1', 'L2', 'new3', 'extra', 'L4', 'L5', 'L6', 'L7', 'L8', 'L9', 'end'].join('\n');
  const res = computeLcsLineDiff(oldDoc, newDoc, { contextLines: 1 });
  assert.equal(res.removed, 1);
  assert.equal(res.added, 2);
  assert.ok(res.lines.some((l) => l.kind === 'remove' && l.text === 'old3' && l.oldLineNo === 3));
  assert.ok(res.lines.some((l) => l.kind === 'add' && l.text === 'new3' && l.newLineNo === 3));
  assert.ok(res.lines.some((l) => l.kind === 'add' && l.text === 'extra' && l.newLineNo === 4));
  assert.ok(res.lines.some((l) => l.kind === 'hunk'));
});

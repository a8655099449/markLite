import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyMultiBackspace,
  applyMultiDeleteForward,
  applyMultiIndent,
  applyMultiReplace,
  detectSlashTrigger,
  filterSlashCommands,
  moveMultiCursors,
  selectNextOccurrence,
} from './multiCursor';

test('selectNextOccurrence (Ctrl+D) expands word then adds subsequent matches with wrap-around', () => {
  const doc = 'alpha beta alpha gamma alpha';

  // Collapsed cursor inside first "alpha"
  const step1 = selectNextOccurrence(doc, [{ anchor: 2, focus: 2 }]);
  assert.equal(step1.added, true);
  assert.deepEqual(step1.selections, [{ anchor: 0, focus: 5 }]);

  // Second Ctrl+D -> selects second "alpha"
  const step2 = selectNextOccurrence(doc, step1.selections, step1.primaryIndex);
  assert.equal(step2.added, true);
  assert.deepEqual(step2.selections, [
    { anchor: 0, focus: 5 },
    { anchor: 11, focus: 16 },
  ]);

  // Third Ctrl+D -> selects third "alpha"
  const step3 = selectNextOccurrence(doc, step2.selections, step2.primaryIndex);
  assert.equal(step3.added, true);
  assert.equal(step3.selections.length, 3);

  // Fourth Ctrl+D -> no more matches
  const step4 = selectNextOccurrence(doc, step3.selections, step3.primaryIndex);
  assert.equal(step4.added, false);
  assert.equal(step4.selections.length, 3);
});

test('multi-cursor typing, backspace, delete, indent, and arrow navigation keep offsets synced', () => {
  const doc = 'foo\nfoo\nfoo';
  const cursors = [
    { anchor: 3, focus: 3 },
    { anchor: 7, focus: 7 },
    { anchor: 11, focus: 11 },
  ];

  const typed = applyMultiReplace(doc, cursors, 'Bar', 2);
  assert.equal(typed.value, 'fooBar\nfooBar\nfooBar');
  assert.deepEqual(typed.selections, [
    { anchor: 6, focus: 6 },
    { anchor: 13, focus: 13 },
    { anchor: 20, focus: 20 },
  ]);

  const backspaced = applyMultiBackspace(typed.value, typed.selections, typed.primaryIndex);
  assert.equal(backspaced.value, 'fooBa\nfooBa\nfooBa');

  const tabInserted = applyMultiIndent(backspaced.value, backspaced.selections, false, backspaced.primaryIndex);
  assert.equal(tabInserted.value, 'fooBa  \nfooBa  \nfooBa  ');

  const outdentedSpace = applyMultiIndent('  fooBa\n  fooBa\n  fooBa', [
    { anchor: 4, focus: 4 },
    { anchor: 12, focus: 12 },
    { anchor: 20, focus: 20 },
  ], true, 0);
  assert.equal(outdentedSpace.value, 'fooBa\nfooBa\nfooBa');

  const movedHome = moveMultiCursors(backspaced.value, backspaced.selections, 'home', false, backspaced.primaryIndex);
  assert.deepEqual(movedHome.selections, [
    { anchor: 0, focus: 0 },
    { anchor: 6, focus: 6 },
    { anchor: 12, focus: 12 },
  ]);

  const deleted = applyMultiDeleteForward(backspaced.value, movedHome.selections, movedHome.primaryIndex);
  assert.equal(deleted.value, 'ooBa\nooBa\nooBa');
});

test('detectSlashTrigger and filterSlashCommands detect / at line start or after whitespace', () => {
  assert.deepEqual(detectSlashTrigger('/', 1), {
    triggerStart: 0,
    triggerEnd: 1,
    query: '',
  });
  assert.deepEqual(detectSlashTrigger('hello /tb', 9), {
    triggerStart: 6,
    triggerEnd: 9,
    query: 'tb',
  });
  assert.equal(detectSlashTrigger('https://example.com/', 20), null);

  const tables = filterSlashCommands('表格');
  assert.equal(tables.some((c) => c.action === 'table'), true);

  const codes = filterSlashCommands('code');
  assert.equal(codes.some((c) => c.action === 'codeblock'), true);
});

test('handlePairKey wraps selections (single & multi-cursor) and auto-closes pairs', async () => {
  const { handlePairBackspace, handlePairKey } = await import('./multiCursor');

  // Wrap single selection
  const wrappedSingle = handlePairKey('hello world', [{ anchor: 6, focus: 11 }], '*');
  assert.equal(wrappedSingle?.value, 'hello *world*');
  assert.deepEqual(wrappedSingle?.selections, [{ anchor: 7, focus: 12 }]);

  // Wrap multi-cursor selections
  const wrappedMulti = handlePairKey('foo bar foo', [
    { anchor: 0, focus: 3 },
    { anchor: 8, focus: 11 },
  ], '`', 1);
  assert.equal(wrappedMulti?.value, '`foo` bar `foo`');

  // Auto-close '(' and skip closer ')' and pair backspace
  const autoClosed = handlePairKey('fn', [{ anchor: 2, focus: 2 }], '(');
  assert.equal(autoClosed?.value, 'fn()');
  assert.deepEqual(autoClosed?.selections, [{ anchor: 3, focus: 3 }]);

  const skipped = handlePairKey('fn()', [{ anchor: 3, focus: 3 }], ')');
  assert.deepEqual(skipped?.selections, [{ anchor: 4, focus: 4 }]);

  const pairDel = handlePairBackspace('fn()', [{ anchor: 3, focus: 3 }]);
  assert.equal(pairDel?.value, 'fn');

  // Typing triple backtick should not auto-close the 2nd/3rd backtick
  assert.equal(handlePairKey('`', [{ anchor: 1, focus: 1 }], '`'), null);
});

test('pickCaretOffsetFromCharBoxes resolves exact mid-line offsets and soft-wrapped rows without snapping to line end', async () => {
  const { pickCaretOffsetFromCharBoxes } = await import('./multiCursor');

  // Simulate 10 monospace characters on row 0 (each 10px wide, starting at x = 50, y = 100..124)
  const singleRowBoxes = Array.from({ length: 10 }, (_, i) => ({
    index: i,
    left: 50 + i * 10,
    right: 60 + i * 10,
    top: 100,
    bottom: 124,
  }));

  // Click before line start -> 0
  assert.equal(pickCaretOffsetFromCharBoxes(singleRowBoxes, 20, 112, 10), 0);
  // Click left half of char 4 (x = 90..100, mid = 95, click at 92) -> index 4
  assert.equal(pickCaretOffsetFromCharBoxes(singleRowBoxes, 92, 112, 10), 4);
  // Click right half of char 4 (x = 90..100, mid = 95, click at 98) -> index 5
  assert.equal(pickCaretOffsetFromCharBoxes(singleRowBoxes, 98, 112, 10), 5);
  // Click past end of line -> 10
  assert.equal(pickCaretOffsetFromCharBoxes(singleRowBoxes, 300, 112, 10), 10);

  // Soft-wrapped 2-row line: chars 0..4 on row 0 (y=100..124), chars 5..9 on row 1 (y=128..152)
  const wrappedBoxes = [
    ...Array.from({ length: 5 }, (_, i) => ({
      index: i,
      left: 50 + i * 10,
      right: 60 + i * 10,
      top: 100,
      bottom: 124,
    })),
    ...Array.from({ length: 5 }, (_, i) => ({
      index: 5 + i,
      left: 50 + i * 10,
      right: 60 + i * 10,
      top: 128,
      bottom: 152,
    })),
  ];

  // Click middle of row 0 (x = 73 -> left half of char 2)
  assert.equal(pickCaretOffsetFromCharBoxes(wrappedBoxes, 73, 110, 10), 2);
  // Click middle of row 1 (x = 77 -> right half of char 7 -> index 8)
  assert.equal(pickCaretOffsetFromCharBoxes(wrappedBoxes, 77, 140, 10), 8);
});


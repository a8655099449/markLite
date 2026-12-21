import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  commitEditorHistoryEntry,
  computeInterpolatedBlockScrollTop,
  createInitialEditorHistory,
  inferPreEditSelectionFromDiff,
  resolvePreservedScrollTop,
  shouldEmitUserScrollSync,
  stepEditorHistoryRedo,
  stepEditorHistoryUndo,
} from './editorHistory';

describe('editorHistory & scroll stability utilities', () => {
  it('restores caret to the edit site (NOT offset 0) when undoing the first edit near document bottom', () => {
    const longDoc = Array.from({ length: 120 }, (_, i) => `Line ${i + 1} content here`).join('\n');
    const history = createInitialEditorHistory('doc-1', longDoc);
    const editPos = longDoc.length;

    // User scrolls to bottom and types a burst of characters
    let cur = longDoc;
    const typed = '新增的一段测试文字';
    const baseTime = 10_000;
    for (let i = 0; i < typed.length; i++) {
      cur = cur + typed[i];
      commitEditorHistoryEntry(history, {
        nextValue: cur,
        nextSelections: [{ anchor: cur.length, focus: cur.length }],
        nextPrimaryIndex: 0,
        coalesce: true,
        now: baseTime + i * 40,
      });
    }

    assert.equal(history.stack.length, 2);

    // Press Ctrl+Z -> value reverts to original AND caret stays at editPos (bottom), NEVER 0!
    const undone = stepEditorHistoryUndo(history);
    assert.ok(undone);
    assert.equal(undone.value, longDoc);
    assert.deepEqual(undone.selections, [{ anchor: editPos, focus: editPos }]);

    // Press Ctrl+Y / Redo -> restores typed text AND end caret
    const redone = stepEditorHistoryRedo(history);
    assert.ok(redone);
    assert.equal(redone.value, cur);
    assert.deepEqual(redone.selections, [{ anchor: cur.length, focus: cur.length }]);
  });

  it('restores caret to the second edit site when undoing edit #2 after moving from edit #1', () => {
    const doc = 'Top line\n' + 'middle\n'.repeat(60) + 'Bottom line';
    const history = createInitialEditorHistory('doc-2', doc);

    // Edit #1 near top (offset 3)
    const after1 = doc.slice(0, 3) + '!' + doc.slice(3);
    commitEditorHistoryEntry(history, {
      nextValue: after1,
      nextSelections: [{ anchor: 4, focus: 4 }],
      nextPrimaryIndex: 0,
      coalesce: false,
      now: 1000,
    });

    // User scrolls to bottom and types at end of doc
    const bottomPos = after1.length;
    const after2 = after1 + ' appended';
    commitEditorHistoryEntry(history, {
      nextValue: after2,
      nextSelections: [{ anchor: after2.length, focus: after2.length }],
      nextPrimaryIndex: 0,
      coalesce: false,
      now: 5000,
    });

    // Undo edit #2 -> caret MUST stay at bottomPos, NOT jump back to offset 4!
    const undo2 = stepEditorHistoryUndo(history);
    assert.ok(undo2);
    assert.equal(undo2.value, after1);
    assert.deepEqual(undo2.selections, [{ anchor: bottomPos, focus: bottomPos }]);

    // Undo edit #1 -> now caret moves to edit #1's site (offset 3)
    const undo1 = stepEditorHistoryUndo(history);
    assert.ok(undo1);
    assert.equal(undo1.value, doc);
    assert.deepEqual(undo1.selections, [{ anchor: 3, focus: 3 }]);
  });

  it('infers exact pre-edit selection for insertions, deletions, and replacements', () => {
    assert.deepEqual(inferPreEditSelectionFromDiff('hello world', 'hello big world'), {
      anchor: 6,
      focus: 6,
    });
    assert.deepEqual(inferPreEditSelectionFromDiff('hello big world', 'hello world'), {
      anchor: 6,
      focus: 10,
    });
    assert.deepEqual(inferPreEditSelectionFromDiff('abc def ghi', 'abc XYZ ghi'), {
      anchor: 4,
      focus: 7,
    });
  });

  it('preserves exact scrollTop when caret is already visible and only minimally scrolls if off-screen', () => {
    // Caret already inside [1200, 1800] viewport -> keep exact scrollTop 1200
    assert.equal(
      resolvePreservedScrollTop({
        currentScrollTop: 1200,
        viewportHeight: 600,
        maxScrollTop: 3000,
        caretTop: 1500,
        caretBottom: 1528,
      }),
      1200
    );

    // Caret above viewport -> scroll up just enough to show caret with margin
    assert.equal(
      resolvePreservedScrollTop({
        currentScrollTop: 1200,
        viewportHeight: 600,
        maxScrollTop: 3000,
        caretTop: 400,
        caretBottom: 428,
        margin: 28,
      }),
      372
    );

    // Caret below viewport -> scroll down just enough to reveal caret
    assert.equal(
      resolvePreservedScrollTop({
        currentScrollTop: 100,
        viewportHeight: 600,
        maxScrollTop: 3000,
        caretTop: 900,
        caretBottom: 928,
        margin: 28,
      }),
      356
    );
  });

  it('interpolates scroll position smoothly inside multi-line blocks', () => {
    const topOfBlock = computeInterpolatedBlockScrollTop({
      lineOneBased: 10,
      blockStartLine: 10,
      blockEndLine: 19,
      blockOffsetTop: 500,
      blockHeight: 200,
      topPadding: 24,
    });
    const midOfBlock = computeInterpolatedBlockScrollTop({
      lineOneBased: 15,
      blockStartLine: 10,
      blockEndLine: 19,
      blockOffsetTop: 500,
      blockHeight: 200,
      topPadding: 24,
    });
    assert.equal(topOfBlock, 476);
    assert.equal(midOfBlock, 576);
  });

  it('blocks programmatic scroll echoes and layout-reflow scroll events without recent user intent', () => {
    // Programmatic sync still active -> blocked
    assert.equal(
      shouldEmitUserScrollSync({
        now: 1050,
        programmaticUntil: 1200,
        lastUserInteractAt: 1040,
      }),
      false
    );

    // Layout reflow after preview re-render (no user wheel/pointer on this pane) -> blocked
    assert.equal(
      shouldEmitUserScrollSync({
        now: 5000,
        programmaticUntil: 1000,
        lastUserInteractAt: 0,
      }),
      false
    );

    // Stale interaction (> 650ms ago) -> blocked
    assert.equal(
      shouldEmitUserScrollSync({
        now: 5000,
        programmaticUntil: 1000,
        lastUserInteractAt: 4000,
      }),
      false
    );

    // Fresh real user wheel/pointer/keyboard scroll -> allowed
    assert.equal(
      shouldEmitUserScrollSync({
        now: 5000,
        programmaticUntil: 1000,
        lastUserInteractAt: 4800,
      }),
      true
    );
  });
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { TabScrollMemoryStore } from './tabScrollMemory';

test('TabScrollMemoryStore remembers independent scroll positions per tab and pane', () => {
  const store = new TabScrollMemoryStore();

  store.setPaneOffset('doc-a', 'preview', { scrollTop: 640, scrollLeft: 0 });
  store.setPaneOffset('doc-a', 'source', { scrollTop: 320, scrollLeft: 12 });
  store.setPaneOffset('doc-b', 'launch', { scrollTop: 980, scrollLeft: 0 });

  assert.deepEqual(store.getPaneOffset('doc-a', 'preview'), { scrollTop: 640, scrollLeft: 0 });
  assert.deepEqual(store.getPaneOffset('doc-a', 'source'), { scrollTop: 320, scrollLeft: 12 });
  assert.deepEqual(store.getPaneOffset('doc-b', 'launch'), { scrollTop: 980, scrollLeft: 0 });
  assert.equal(store.getPaneOffset('doc-c', 'preview'), undefined);
});

test('TabScrollMemoryStore clamps negative offsets and clears closed tabs', () => {
  const store = new TabScrollMemoryStore();

  store.mergeSnapshot('doc-a', {
    preview: { scrollTop: -25, scrollLeft: -10 },
  });
  assert.deepEqual(store.getPaneOffset('doc-a', 'preview'), { scrollTop: 0, scrollLeft: 0 });

  store.delete('doc-a');
  assert.equal(store.get('doc-a'), undefined);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lineDiff } from '../web/diff.mjs';

test('line diff marks added, removed and unchanged lines', () => {
  const rows = lineDiff('Same\nOld line\nKeep\n', 'Same\nNew line\nKeep\n');
  assert.deepEqual(rows, [
    { type: 'same', text: 'Same' },
    { type: 'remove', text: 'Old line' },
    { type: 'add', text: 'New line' },
    { type: 'same', text: 'Keep' },
  ]);
  assert.deepEqual(lineDiff('', 'Added'), [{ type: 'add', text: 'Added' }]);
  assert.deepEqual(lineDiff('Removed', ''), [{ type: 'remove', text: 'Removed' }]);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterOptions } from '../web/select.mjs';

test('searchable selects filter across labels, descriptions and values', () => {
  const options = [
    { value: 'auto', label: 'General knowledge', description: 'Editor chooses a document' },
    { value: 'builds/early.md', label: 'Early · builds/early.md' },
    { value: 'hubs', label: 'KnowledgeHub link', description: 'Prioritized during live search' },
  ];
  assert.deepEqual(filterOptions(options, 'PRIORITIZED').map(option => option.value), ['hubs']);
  assert.deepEqual(filterOptions(options, 'early').map(option => option.value), ['builds/early.md']);
  assert.deepEqual(filterOptions(options, 'editor').map(option => option.value), ['auto']);
  assert.deepEqual(filterOptions(options, '  '), options);
  assert.deepEqual(filterOptions(options, 'missing'), []);
});

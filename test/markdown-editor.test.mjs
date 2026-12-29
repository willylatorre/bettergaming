import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEditor } from 'lexical';
import { $convertFromMarkdownString, $convertToMarkdownString, TRANSFORMERS } from '@lexical/markdown';
import { HeadingNode, QuoteNode } from '@lexical/rich-text';
import { ListItemNode, ListNode } from '@lexical/list';
import { CodeNode } from '@lexical/code-core';
import { AutoLinkNode, LinkNode } from '@lexical/link';

function roundTrip(markdown) {
  const editor = createEditor({
    namespace: 'BetterGamingMarkdownEditorTest',
    nodes: [HeadingNode, QuoteNode, ListNode, ListItemNode, CodeNode, LinkNode, AutoLinkNode],
    onError(error) { throw error; },
  });
  editor.update(() => {
    $convertFromMarkdownString(markdown, TRANSFORMERS, undefined, true);
  }, { discrete: true });
  let output = '';
  editor.getEditorState().read(() => {
    output = $convertToMarkdownString(TRANSFORMERS, undefined, true);
  });
  return output;
}

test('Lexical Markdown editor round-trips game guide Markdown', () => {
  const markdown = '# Chapter 3\n\nUse **Rain** as a defensive anchor.\n\n- First item\n- [Guide](https://example.com/guide)\n\n> Keep support alive.';
  assert.equal(roundTrip(markdown), markdown);
});

test('Lexical Markdown editor reflects edits in serialized Markdown', () => {
  const original = '# Title\n\nOld paragraph.';
  const edited = original.replace('Old paragraph.', 'New paragraph.');
  assert.notEqual(roundTrip(edited), roundTrip(original));
  assert.match(roundTrip(edited), /New paragraph\./);
});

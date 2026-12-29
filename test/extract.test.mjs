import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractTextFromFile, MAX_EXTRACTED_TEXT } from '../server/extract.mjs';

test('text uploads are normalized and bounded', async () => {
  const text = await extractTextFromFile('notes.txt', 'text/plain', Buffer.from('First line.\r\n\r\n\r\nSecond line.'));
  assert.equal(text, 'First line.\n\nSecond line.');
  const long = await extractTextFromFile('long.md', 'text/markdown', Buffer.from('x'.repeat(MAX_EXTRACTED_TEXT + 50)));
  assert.equal(long.length, MAX_EXTRACTED_TEXT);
});

test('PDF and Word uploads use their extractors', async () => {
  const pdf = await extractTextFromFile('guide.pdf', 'application/pdf', Buffer.from('pdf'), {
    pdf: async buffer => 'Extracted PDF text from buffer ' + buffer.toString(),
  });
  assert.equal(pdf, 'Extracted PDF text from buffer pdf');
  const word = await extractTextFromFile('guide.docx', '', Buffer.from('docx'), {
    docx: async () => '  Extracted Word document text.  ',
  });
  assert.equal(word, 'Extracted Word document text.');
});

test('unsupported, empty and unreadable uploads produce helpful errors', async () => {
  await assert.rejects(
    extractTextFromFile('legacy.doc', 'application/msword', Buffer.from('x')),
    /Legacy \.doc files are not supported/
  );
  await assert.rejects(extractTextFromFile('archive.zip', 'application/zip', Buffer.from('x')), /Upload a text/);
  await assert.rejects(extractTextFromFile('notes.txt', 'text/plain', Buffer.alloc(0)), /empty/i);
  await assert.rejects(extractTextFromFile('empty.pdf', 'application/pdf', Buffer.from('x'), {
    pdf: async () => '   ',
  }), /No readable text/);
});

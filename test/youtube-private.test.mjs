import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseYouTubeUrl, cleanCaptions, transcriptMarkdown, splitForIngestion } from '../scripts/youtube-private.mjs';
import { transcribeWithOpenRouter, extractYouTube } from '../server/youtube.mjs';

test('YouTube URL parser handles watch, short and timestamped links', () => {
  assert.deepEqual(parseYouTubeUrl('https://www.youtube.com/watch?v=XxMB1egPXls'), { id: 'XxMB1egPXls', url: 'https://www.youtube.com/watch?v=XxMB1egPXls', startSeconds: null });
  const timed = parseYouTubeUrl('https://www.youtube.com/watch?v=HnmRUQ0OxIo&t=2768s');
  assert.equal(timed.id, 'HnmRUQ0OxIo');
  assert.equal(timed.startSeconds, 2768);
  assert.equal(parseYouTubeUrl('https://youtu.be/XxMB1egPXls').id, 'XxMB1egPXls');
  assert.throws(() => parseYouTubeUrl('https://example.com/watch?v=XxMB1egPXls'), /video ID/);
});

test('caption cleaning strips VTT timing tags and repeated auto-caption lines', () => {
  const raw = `WEBVTT

00:00:00.000 --> 00:00:02.000
Hello <c>world</c>

00:00:02.000 --> 00:00:04.000
Hello world

00:00:04.000 --> 00:00:06.000
Hello world again`;
  const cleaned = cleanCaptions(raw);
  assert.equal(cleaned, 'Hello world again');
  assert.equal(cleanCaptions('1\n00:00:01,000 --> 00:00:02,000\nCafe &amp; tea\n'), 'Cafe & tea');
});

test('transcript markdown and chunking preserve a bounded, sourced private file', () => {
  const md = transcriptMarkdown({ id: 'XxMB1egPXls', title: 'Test video', sourceUrl: 'https://www.youtube.com/watch?v=XxMB1egPXls', text: 'Transcript body', method: 'YouTube captions', note: 'Auto captions' });
  assert.match(md, /^# Test video/);
  assert.match(md, /Source: https:\/\/www\.youtube\.com\/watch\?v=XxMB1egPXls/);
  assert.match(md, /## Transcript\n\nTranscript body/);
  const parts = splitForIngestion('a'.repeat(250), 100);
  assert.equal(parts.length, 3);
  assert.ok(parts.every(part => part.length <= 100));
});

test('OpenRouter transcription uses the shared key and base64 JSON payload', async () => {
  const old = process.env.OPENROUTER_API_KEY;
  process.env.OPENROUTER_API_KEY = 'test-openrouter-key';
  try {
    let seen;
    const data = await transcribeWithOpenRouter(Buffer.from('abc'), 'mp3', {
      language: 'en',
      fetchImpl: async (url, options) => {
        seen = { url, options };
        return new Response(JSON.stringify({ text: 'hello world' }), { status: 200, headers: { 'content-type': 'application/json' } });
      },
    });
    assert.equal(data.text, 'hello world');
    assert.equal(seen.url, 'https://openrouter.ai/api/v1/audio/transcriptions');
    assert.equal(seen.options.headers.Authorization, 'Bearer test-openrouter-key');
    const body = JSON.parse(seen.options.body);
    assert.equal(body.model, 'openai/whisper-large-v3-turbo');
    assert.equal(body.input_audio.format, 'mp3');
    assert.equal(body.input_audio.data, Buffer.from('abc').toString('base64'));
    assert.equal(body.language, 'en');
  } finally {
    if (old === undefined) delete process.env.OPENROUTER_API_KEY; else process.env.OPENROUTER_API_KEY = old;
  }
});

test('YouTube extraction rejects non-YouTube URLs before invoking external tools', async () => {
  await assert.rejects(extractYouTube('https://example.com/watch?v=XxMB1egPXls'), /video ID/);
});

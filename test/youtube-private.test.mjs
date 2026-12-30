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

test('admin extraction queue isolates drafts, limits active jobs and expires results',async()=>{
 const {createYoutubeJobs}=await import('../server/youtube-jobs.mjs');
 let resolve,now=1000;const jobs=createYoutubeJobs({clock:()=>now,ttl:100,extract:()=>new Promise(r=>{resolve=r})});
 const job=jobs.start('admin-a',{url:'https://youtu.be/XxMB1egPXls'});
 assert.equal(job.status,'running');
 assert.equal(jobs.start('admin-a',{url:'https://youtube.com/watch?v=XxMB1egPXls&t=4'}).id,job.id);
 assert.throws(()=>jobs.start('admin-b',{url:'https://youtu.be/XxMB1egPXls'}),/Another/);
 assert.throws(()=>jobs.read('admin-b',job.id),/not found/);
 await new Promise(r=>setImmediate(r));
 resolve({text:'Authorized test speech',title:'Example',id:'XxMB1egPXls',url:'https://youtube.com/watch?v=XxMB1egPXls',method:'captions'});
 await new Promise(r=>setImmediate(r));
 assert.equal(jobs.read('admin-a',job.id).result.text,'Authorized test speech');
 now+=101;assert.throws(()=>jobs.read('admin-a',job.id),/expired/);
});
test('queue reports a typed extraction failure and releases the active slot',async()=>{
 const {createYoutubeJobs}=await import('../server/youtube-jobs.mjs');
 const jobs=createYoutubeJobs({extract:async()=>{throw Object.assign(Error('YouTube is rate limiting the server.'),{status:502})}});
 const job=jobs.start('admin',{url:'https://youtu.be/XxMB1egPXls'});
 await new Promise(r=>setImmediate(r));
 assert.deepEqual(jobs.read('admin',job.id),{id:job.id,status:'failed',error:'YouTube is rate limiting the server.'});
 assert.notEqual(jobs.start('admin',{url:'https://youtu.be/XxMB1egPXls'}).id,job.id);
});
test('audio fallback probes ffmpeg with -version and completes without real downloads',async()=>{
 const {mkdtemp,writeFile,rm}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const dir=await mkdtemp(join(tmpdir(),'bg-fake-extraction-'));
 const yt=join(dir,'yt-dlp'),ff=join(dir,'ffmpeg');
 const keys=['YT_DLP_PATH','FFMPEG_PATH','OPENROUTER_API_KEY'];const previous=keys.map(k=>process.env[k]);
 try{
  await writeFile(yt,'#!/bin/sh\nif [ "$1" = "--version" ]; then exit 0; fi\ncase "$*" in *--skip-download*) exit 0;; esac\nwhile [ "$1" != "-o" ]; do shift; done\nfile="$(printf "%s" "$2" | sed "s/%(ext)s/mp3/")"\nprintf fake > "$file"\n',{mode:0o700});
  await writeFile(ff,'#!/bin/sh\nif [ "$1" = "-version" ]; then exit 0; fi\nif [ "$1" = "--version" ]; then exit 8; fi\nfor arg in "$@"; do last="$arg"; done\nprintf fake > "$last"\n',{mode:0o700});
  process.env.YT_DLP_PATH=yt;process.env.FFMPEG_PATH=ff;process.env.OPENROUTER_API_KEY='test-key';
  const result=await extractYouTube('https://youtu.be/XxMB1egPXls',{title:'Fixture',fetchImpl:async()=>new Response(JSON.stringify({text:'Authorized speech fixture.'}),{status:200})});
  assert.equal(result.text,'Authorized speech fixture.');assert.match(result.method,/Audio transcription/);
 }finally{keys.forEach((key,i)=>{if(previous[i]===undefined)delete process.env[key];else process.env[key]=previous[i]});await rm(dir,{recursive:true,force:true})}
});

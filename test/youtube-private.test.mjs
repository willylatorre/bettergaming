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
 const keys=['YT_DLP_PATH','FFMPEG_PATH','OPENROUTER_API_KEY','TRANSCRIPTION_URL','TRANSCRIPTION_API_KEY'];const previous=keys.map(k=>process.env[k]);
 try{
  await writeFile(yt,'#!/bin/sh\nif [ "$1" = "--version" ]; then exit 0; fi\ncase "$*" in *--skip-download*) exit 0;; esac\nwhile [ "$1" != "-o" ]; do shift; done\nfile="$(printf "%s" "$2" | sed "s/%(ext)s/mp3/")"\nprintf fake > "$file"\n',{mode:0o700});
  await writeFile(ff,'#!/bin/sh\nif [ "$1" = "-version" ]; then exit 0; fi\nif [ "$1" = "--version" ]; then exit 8; fi\nfor arg in "$@"; do last="$arg"; done\nprintf fake > "$last"\n',{mode:0o700});
  process.env.YT_DLP_PATH=yt;process.env.FFMPEG_PATH=ff;process.env.OPENROUTER_API_KEY='test-key';process.env.TRANSCRIPTION_URL='https://transcriptfetch.com';process.env.TRANSCRIPTION_API_KEY='test-fallback-key';
  const calls=[];
  let audioFails=false;
  const fetchImpl=async(url)=>{
   if(String(url).includes('transcriptfetch.com')){
    calls.push('captions');
    return new Response(JSON.stringify({data:{kind:'transcript',video_id:'XxMB1egPXls',platform:'youtube',duration:100,source:'captions',title:'Fixture',language:'en',text:'Fallback public caption fixture.'}}),{status:200});
   }
   assert.match(url,/openrouter\.ai/);calls.push('audio');
   return new Response(JSON.stringify(audioFails?{error:'Unavailable'}:{text:'Authorized speech fixture.'}),{status:audioFails?503:200});
  };
  const result=await extractYouTube('https://youtu.be/XxMB1egPXls',{title:'Fixture',fetchImpl});
  assert.equal(result.text,'Authorized speech fixture.');assert.match(result.method,/Audio transcription/);
  assert.deepEqual(calls,['audio']);
  calls.length=0;audioFails=true;
  const fallback=await extractYouTube('https://youtu.be/XxMB1egPXls',{title:'Fixture',fetchImpl});
  assert.match(fallback.method,/TranscriptFetch/);
  assert.deepEqual(calls,['audio','captions']);
  calls.length=0;
  await assert.rejects(extractYouTube('https://youtu.be/XxMB1egPXls',{title:'Fixture',audio:true,fetchImpl}),/OpenRouter transcription failed/);
  assert.deepEqual(calls,['audio']);
 }finally{keys.forEach((key,i)=>{if(previous[i]===undefined)delete process.env[key];else process.env[key]=previous[i]});await rm(dir,{recursive:true,force:true})}
});

test('native failure uses the configured TranscriptFetch SDK once for public captions, not private videos',async()=>{
 const {mkdtemp,writeFile,rm}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const dir=await mkdtemp(join(tmpdir(),'bg-transcriptfetch-'));
 const yt=join(dir,'yt-dlp');
 const keys=['YT_DLP_PATH','TRANSCRIPTION_URL','TRANSCRIPTION_API_KEY'];const previous=keys.map(k=>process.env[k]);
 try{
  process.env.YT_DLP_PATH=yt;process.env.TRANSCRIPTION_URL='https://transcriptfetch.com/api/v2/transcripts/video';process.env.TRANSCRIPTION_API_KEY='fixture-key';
  await writeFile(yt,'#!/bin/sh\nif [ "$1" = "--version" ]; then exit 0; fi\necho "Sign in to confirm you are not a bot" >&2\nexit 1\n',{mode:0o700});
  let calls=0;
  const fetchImpl=async(url,options)=>{
   calls++;assert.equal(url,'https://transcriptfetch.com/api/v2/transcripts/video');
   assert.equal(new Headers(options.headers).get('authorization'),'Bearer fixture-key');
   const body=JSON.parse(options.body);assert.equal(body.video,'XxMB1egPXls');assert.equal(body.mode,'captions');
   return new Response(JSON.stringify({data:{kind:'transcript',video_id:'XxMB1egPXls',platform:'youtube',duration:100,source:'captions',title:'Fixture',language:'en',text:'Public authorized fixture.'}}),{status:200});
  };
  const result=await extractYouTube('https://youtu.be/XxMB1egPXls',{fetchImpl,maxChars:10});
  assert.equal(calls,1);assert.match(result.method,/TranscriptFetch/);assert.equal(result.text,'Public aut');assert.equal(result.truncated,true);
  await writeFile(yt,'#!/bin/sh\nif [ "$1" = "--version" ]; then exit 0; fi\ncase "$*" in *--skip-download*) exit 0;; esac\necho "Audio download unavailable" >&2\nexit 8\n',{mode:0o700});
  const afterAudioFailure=await extractYouTube('https://youtu.be/XxMB1egPXls',{fetchImpl});
  assert.equal(calls,2);assert.match(afterAudioFailure.method,/TranscriptFetch/);
  await assert.rejects(extractYouTube('https://youtu.be/XxMB1egPXls',{fetchImpl,maxDuration:50}),{code:'YOUTUBE_DURATION_LIMIT'});assert.equal(calls,3);
  await writeFile(yt,'#!/bin/sh\nif [ "$1" = "--version" ]; then exit 0; fi\necho "Private video. Sign in." >&2\nexit 1\n',{mode:0o700});
  await assert.rejects(extractYouTube('https://youtu.be/XxMB1egPXls',{fetchImpl}),/requires sign-in/);assert.equal(calls,3);
 }finally{keys.forEach((key,i)=>{if(previous[i]===undefined)delete process.env[key];else process.env[key]=previous[i]});await rm(dir,{recursive:true,force:true})}
});

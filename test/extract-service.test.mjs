import test from 'node:test';
import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createExtractionService} from '../server/extract-service.mjs';

const fixture=fileURLToPath(new URL('./fixtures/extraction-hang.mjs',import.meta.url));
const hang=()=>fork(fixture,[],{stdio:['ignore','ignore','ignore','ipc'],serialization:'advanced'});
const input=Buffer.from('First line with enough text.\r\n\r\n\r\nSecond line.');
const parse=service=>service.withSlot(extract=>extract('notes.txt','text/plain',input));

test('admission rejects concurrent upload before buffering and releases after timeout/child exit',async()=>{
 const service=createExtractionService({startWorker:hang,timeoutMs:150,readRss:null});
 const running=parse(service);
 await assert.rejects(service.withSlot(()=>assert.fail('Busy upload must not read its body')),{status:429,retryAfter:5});
 await assert.rejects(running,{status:413});
 // A new upload can obtain the slot after the timed-out child has exited.
 assert.equal(await service.withSlot(async()=>42),42);
});

test('RSS threshold and cancellation terminate isolated parsers and release capacity',async()=>{
 const service=createExtractionService({startWorker:hang,timeoutMs:3000,readRss:async()=>999,maxRssBytes:100,rssIntervalMs:10});
 await assert.rejects(parse(service),{status:413});
 const aborter=new AbortController(),cancel=createExtractionService({startWorker:hang,readRss:null});
 const running=cancel.withSlot(extract=>extract('notes.txt','text/plain',input,{signal:aborter.signal}));
 aborter.abort();
 await assert.rejects(running,{status:499});
 assert.equal(await cancel.withSlot(async()=>42),42);
});

test('real child parses text and returns actionable input errors without leaking worker logs',async()=>{
 const service=createExtractionService({readRss:null});
 assert.equal(await parse(service),'First line with enough text.\n\nSecond line.');
 await assert.rejects(service.withSlot(extract=>extract('old.doc','application/msword',input)),{status:400,message:/Legacy/});
 assert.equal(await parse(service),'First line with enough text.\n\nSecond line.');
});

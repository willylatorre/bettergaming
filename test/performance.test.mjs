import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {traceRequest,markPerf,measureQuery,countModelTurn,countToolCall,recordUsage,recordRouting,recordUiResult,countToolResult} from '../server/performance.mjs';

test('sampled concurrent requests isolate timing and never log private request/response contents',async t=>{
 const old=process.env.PERF_SAMPLE_RATE;t.after(()=>{if(old===undefined)delete process.env.PERF_SAMPLE_RATE;else process.env.PERF_SAMPLE_RATE=old;});
 const logs=[];t.mock.method(console,'info',line=>logs.push(line));
 const makeResponse=()=>Object.assign(new EventEmitter(),{statusCode:200,headers:{},setHeader(k,v){this.headers[k]=v},write(){return true},end(){this.writableFinished=true;this.emit('finish');this.emit('close')}});
 process.env.PERF_SAMPLE_RATE='1';
 const responses=[makeResponse(),makeResponse()];
 await Promise.all(responses.map((res,i)=>traceRequest({method:'POST',url:'/api/games/private-game/chat?secret=private-input'},res,async()=>{
  await measureQuery(async()=>{if(i)await new Promise(r=>setImmediate(r));return 'secret SQL result'});
  markPerf('provider_start');countModelTurn();
  if(i){countToolCall();countToolResult(false);await measureQuery(async()=>{});}
  recordRouting(i?'latency':'invalid private label');recordUiResult(i?'invalid':'valid');
  recordUsage({inputTokens:10+i,outputTokens:2,modelCalls:2,cachedTokens:3,cost:.004,private:'secret provider output'},i?2:1);
  res.write('private response');res.end('!');
 })));
 assert.equal(logs.length,2);
 const records=logs.map(l=>JSON.parse(l.slice('BG_PERF '.length)));
 assert.deepEqual(records.map(r=>r.queryCount).sort(),[1,2]);
 assert.deepEqual(records.map(r=>r.toolCalls).sort(),[0,1]);
 assert.ok(records.every(r=>r.bodyBytes===17&&r.modelTurns===1&&r.completed));
 assert.equal(new Set(records.map(r=>r.traceId)).size,2);
 const fullyReported=records.find(r=>r.routing==='latency'),partial=records.find(r=>!r.routing);
 assert.equal(fullyReported.costUsd,.004);assert.equal(fullyReported.toolFailures,1);assert.equal(fullyReported.uiResult,'invalid');
 assert.equal(partial.costUsd,undefined);assert.equal(partial.costReportedCalls,1);assert.equal(partial.uiResult,'valid');assert.ok(records.every(r=>r.cachedTokens===3));
 assert.ok(responses.every(r=>records.some(entry=>entry.traceId===r.headers['X-BetterGaming-Trace'])));
 assert.doesNotMatch(logs.join(' '),/private|secret|SQL result/);
 process.env.PERF_SAMPLE_RATE='0';
 const off=makeResponse();
 await traceRequest({method:'POST',url:'/api/games/private-game/chat'},off,async()=>off.end());
 assert.equal(logs.length,2);assert.equal(off.headers['X-BetterGaming-Trace'],undefined);
});

test('report counts SSE failures, correlates only completed traces and never treats unknown cost as free',async()=>{
 const {mkdtemp,writeFile,rm}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');
 const {join}=await import('node:path');
 const {execFile}=await import('node:child_process');
 const {promisify}=await import('node:util');
 const dir=await mkdtemp(join(tmpdir(),'bg-report-'));
 try{
  const base={version:1,type:'request',route:'chat',status:200,completed:true,routing:'latency',chatPath:'prefetched',durationMs:120};
  const records=[
   {...base,traceId:'one',stages:{provider_start:10,provider_first_token:30,provider_complete:110,persisted:115},inputTokens:20,outputTokens:10,cachedTokens:10,costUsd:.001,uiResult:'valid'},
   {...base,traceId:'two',stages:{provider_start:10},durationMs:10000},
   {...base,traceId:'three',stages:{persisted:120},uiResult:'invalid'},
   {version:1,type:'chat-client',traceId:'one',outcome:'complete',firstVisibleTokenMs:40},
   {version:1,type:'chat-client',traceId:'two',outcome:'complete',firstVisibleTokenMs:9999}
  ];
  const file=join(dir,'fixture.json');await writeFile(file,JSON.stringify(records));
  const {stdout}=await promisify(execFile)(process.execPath,['scripts/performance-report.mjs',file]);
  const groups=JSON.parse('['+stdout.trim().replace(/}\n\{/g,'},{')+']');
  const route=groups.find(g=>g.group==='request/chat/latency/prefetched');
  assert.equal(route.attempts,3);assert.equal(route.samples,2);assert.equal(route.failed,1);
  assert.deepEqual(route.metrics.costUsd,{n:1,p50:.001,p95:.001});
  assert.equal(route.metrics.providerTTFTMs.p50,20);assert.equal(route.metrics.effectiveOutputTokensPerSecond.p50,100);
  assert.deepEqual(route.ui,{valid:1,invalid:1,none:0,unreported:0});
  const browser=groups.find(g=>g.group==='chat-client/latency/prefetched');
  assert.equal(browser.samples,1);assert.equal(browser.metrics.firstVisibleTokenMs.p95,40);
 }finally{await rm(dir,{recursive:true,force:true});}
});

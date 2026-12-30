import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {traceRequest,markPerf,measureQuery,countModelTurn,countToolCall,recordUsage} from '../server/performance.mjs';

test('sampled concurrent requests isolate timing and never log private request/response contents',async t=>{
 const old=process.env.PERF_SAMPLE_RATE;t.after(()=>{if(old===undefined)delete process.env.PERF_SAMPLE_RATE;else process.env.PERF_SAMPLE_RATE=old;});
 const logs=[];t.mock.method(console,'info',line=>logs.push(line));
 const makeResponse=()=>Object.assign(new EventEmitter(),{statusCode:200,headers:{},setHeader(k,v){this.headers[k]=v},write(){return true},end(){this.writableFinished=true;this.emit('finish');this.emit('close')}});
 process.env.PERF_SAMPLE_RATE='1';
 const responses=[makeResponse(),makeResponse()];
 await Promise.all(responses.map((res,i)=>traceRequest({method:'POST',url:'/api/games/private-game/chat?secret=private-input'},res,async()=>{
  await measureQuery(async()=>{if(i)await new Promise(r=>setImmediate(r));return 'secret SQL result'});
  markPerf('provider_start');countModelTurn();
  if(i){countToolCall();await measureQuery(async()=>{});}
  recordUsage({inputTokens:10+i,outputTokens:2,private:'secret provider output'});
  res.write('private response');res.end('!');
 })));
 assert.equal(logs.length,2);
 const records=logs.map(l=>JSON.parse(l.slice('BG_PERF '.length)));
 assert.deepEqual(records.map(r=>r.queryCount).sort(),[1,2]);
 assert.deepEqual(records.map(r=>r.toolCalls).sort(),[0,1]);
 assert.ok(records.every(r=>r.bodyBytes===17&&r.modelTurns===1&&r.completed));
 assert.equal(new Set(records.map(r=>r.traceId)).size,2);
 assert.ok(responses.every(r=>records.some(entry=>entry.traceId===r.headers['X-BetterGaming-Trace'])));
 assert.doesNotMatch(logs.join(' '),/private|secret|SQL result/);
 process.env.PERF_SAMPLE_RATE='0';
 const off=makeResponse();
 await traceRequest({method:'POST',url:'/api/games/private-game/chat'},off,async()=>off.end());
 assert.equal(logs.length,2);assert.equal(off.headers['X-BetterGaming-Trace'],undefined);
});

import {AsyncLocalStorage} from 'node:async_hooks';
import {randomUUID} from 'node:crypto';
import {performance} from 'node:perf_hooks';

const context=new AsyncLocalStorage();
const round=n=>Math.round(n*100)/100;
const sampleRate=()=>Math.min(1,Math.max(0,Number(process.env.PERF_SAMPLE_RATE)||0));
const stages=new Set(['authenticated','admission','history','context','provider_start','provider_first_event','provider_first_token','draft_first_token','provider_complete','persisted']);

function routeKind(req){
 const path=(req.url||'').split('?')[0];
 if(req.method==='POST'&&/^\/api\/games\/[a-z0-9-]+\/chat$/.test(path))return 'chat';
 if(req.method!=='GET')return null;
 if(/^\/api\/games\/[a-z0-9-]+\/state$/.test(path))return 'state';
 return ({'/api/workspace':'workspace','/api/me':'session','/api/games':'library','/api/entitlements':'entitlements'})[path]||null;
}

// No user identifiers, URLs, SQL, prompts, messages or provider response bodies.
export function traceRequest(req,res,run){
 const route=routeKind(req);
 if(!route||Math.random()>=sampleRate())return run();
 const trace={id:randomUUID(),route,start:performance.now(),stages:{},queryCount:0,queryMs:0,bodyBytes:0,modelTurns:0,toolCalls:0,toolResults:0,toolFailures:0,usage:{}};
 res.setHeader('X-BetterGaming-Trace',trace.id);
 const write=res.write,end=res.end;
 const count=(chunk,encoding)=>{if(typeof chunk==='string')trace.bodyBytes+=Buffer.byteLength(chunk,typeof encoding==='string'?encoding:undefined);else if(chunk instanceof Uint8Array)trace.bodyBytes+=chunk.byteLength;};
 res.write=function(chunk,encoding,...rest){count(chunk,encoding);return write.call(this,chunk,encoding,...rest)};
 res.end=function(chunk,encoding,...rest){count(chunk,encoding);return end.call(this,chunk,encoding,...rest)};
 let logged=false;
 const finish=()=>{
  if(logged)return;logged=true;
  console.info('BG_PERF '+JSON.stringify({version:1,type:'request',traceId:trace.id,route,status:res.statusCode,completed:res.writableFinished,durationMs:round(performance.now()-trace.start),stages:trace.stages,queryCount:trace.queryCount,queryMs:round(trace.queryMs),bodyBytes:trace.bodyBytes,modelTurns:trace.modelTurns,toolCalls:trace.toolCalls,toolResults:trace.toolResults,toolFailures:trace.toolFailures,...(trace.routing?{routing:trace.routing}:{}),...(trace.uiResult?{uiResult:trace.uiResult}:{}),...(trace.chatPath?{chatPath:trace.chatPath}:{}),...trace.usage}));
 };
 res.once('finish',finish);res.once('close',finish);
 return context.run(trace,run);
}
export function markPerf(stage){
 const trace=context.getStore();
 if(trace&&stages.has(stage)&&!Object.hasOwn(trace.stages,stage))trace.stages[stage]=round(performance.now()-trace.start);
}
export function measureQuery(run){
 const trace=context.getStore();
 if(!trace)return run();
 const start=performance.now();trace.queryCount++;
 return Promise.resolve().then(run).finally(()=>{trace.queryMs+=performance.now()-start});
}
export function recordChatPath(path){const trace=context.getStore();if(trace&&['prefetched','prefetch_miss','agent'].includes(path))trace.chatPath=path;}
export function countModelTurn(){const trace=context.getStore();if(trace)trace.modelTurns++;}
export function countToolCall(){const trace=context.getStore();if(trace)trace.toolCalls++;}
export function countToolResult(ok){const trace=context.getStore();if(trace){trace.toolResults++;if(!ok)trace.toolFailures++;}}
export function recordRouting(sort){const trace=context.getStore();if(trace&&['default','latency','throughput','price'].includes(sort))trace.routing=sort;}
export function recordUiResult(result){const trace=context.getStore();if(trace&&['valid','invalid','none'].includes(result))trace.uiResult=result;}
export function recordUsage(usage,costReportedCalls){
 const trace=context.getStore();if(!trace||!usage)return;
 for(const key of ['inputTokens','outputTokens','totalTokens','modelCalls','cachedTokens','reasoningTokens'])if(Number.isFinite(usage[key])&&usage[key]>=0)trace.usage[key]=usage[key];
 if(Number.isSafeInteger(costReportedCalls)&&costReportedCalls>=0&&costReportedCalls<=usage.modelCalls){
  trace.usage.costReportedCalls=costReportedCalls;
  // SDK totals may contain a partial cost if only some turns reported it.
  if(costReportedCalls>0&&costReportedCalls===usage.modelCalls&&Number.isFinite(usage.cost)&&usage.cost>=0)trace.usage.costUsd=usage.cost;
 }
}
export function recordQueueDelay(job){
 if(Math.random()>=sampleRate()||!['memory','gap','proposal','ingestion','chat_outbox'].includes(job.kind))return;
 const delay=Date.now()-new Date(job.created_at).getTime();
 if(Number.isFinite(delay))console.info('BG_PERF '+JSON.stringify({version:1,type:'queue',kind:job.kind,queueDelayMs:Math.max(0,delay)}));
}

import {readFile} from 'node:fs/promises';
const files=process.argv.slice(2);
if(!files.length){console.error('Usage: node scripts/performance-report.mjs <server-log> [browser-log-or-json]');process.exit(1);}
const records=[];
for(const file of files){
 const text=await readFile(file,'utf8');
 if(text.trim().startsWith('[')){records.push(...JSON.parse(text));continue;}
 for(const line of text.split('\n')){
  const offset=line.indexOf('BG_PERF ');
  if(offset<0)continue;
  try{records.push(JSON.parse(line.slice(offset+8)))}catch{}
 }
}
const routes=new Set(['chat','state','workspace','session','library','entitlements']);
const queueKinds=new Set(['memory','gap','proposal','ingestion','chat_outbox']);
const paths=new Set(['prefetched','prefetch_miss','agent']);
const sorts=new Set(['default','latency','throughput','price']);
const groupPath=r=>paths.has(r.chatPath)?r.chatPath:'unclassified';
const groupSort=r=>sorts.has(r.routing)?r.routing:'unclassified';
const isRequest=r=>r?.version===1&&r.type==='request'&&routes.has(r.route);
const isChat=r=>isRequest(r)&&r.route==='chat';
// SSE can end normally with an error event and HTTP 200. Only a persisted
// answer qualifies as a completed chat; keep other attempts in the denominator.
const completed=r=>isRequest(r)?r.completed===true&&r.status===200&&(!isChat(r)||Number.isFinite(r.stages?.persisted)):r.type==='queue'||r.outcome==='complete';
const byTrace=new Map(records.filter(r=>isChat(r)&&typeof r.traceId==='string').map(r=>[r.traceId,r]));
const groups=new Map();
function add(label,row){const group=groups.get(label)||[];group.push(row);groups.set(label,group);}
for(const r of records){
 if(r?.version!==1)continue;
 if(isRequest(r)){
  add('request/'+r.route,r);
  if(isChat(r))add('request/chat/'+groupSort(r)+'/'+groupPath(r),r);
 }else if(r.type==='queue'&&queueKinds.has(r.kind))add('queue/'+r.kind,r);
 else if(r.type==='navigation'&&['cold','warm'].includes(r.temperature))add('navigation/'+r.temperature,r);
 else if(r.type==='chat-client'){
  add('chat-client',r);
  const match=byTrace.get(r.traceId);
  if(match&&completed(match))add('chat-client/'+groupSort(match)+'/'+groupPath(match),r);
 }
}
const fields=['durationMs','headersMs','feedbackMs','firstVisibleTokenMs','commits','longTaskCount','queryCount','queryMs','bodyBytes','modelTurns','modelCalls','toolCalls','toolResults','toolFailures','inputTokens','outputTokens','totalTokens','cachedTokens','reasoningTokens','costReportedCalls','costUsd','queueDelayMs'];
const stageNames=['authenticated','admission','history','context','provider_start','provider_first_event','provider_first_token','draft_first_token','provider_complete','persisted'];
function delta(r,start,end){
 const a=r.stages?.[start],b=r.stages?.[end];
 return Number.isFinite(a)&&Number.isFinite(b)&&b>=a?b-a:undefined;
}
const derived={
 providerTTFTMs:r=>delta(r,'provider_start','provider_first_token'),
 providerWallMs:r=>delta(r,'provider_start','provider_complete'),
 // Includes all tool rounds/waits, not the raw decoder's token speed.
 effectiveOutputTokensPerSecond:r=>{const ms=delta(r,'provider_start','provider_complete');return ms>0&&Number.isFinite(r.outputTokens)?r.outputTokens*1000/ms:undefined;},
 cacheReadRatio:r=>Number.isFinite(r.cachedTokens)&&r.inputTokens>0&&r.cachedTokens<=r.inputTokens?r.cachedTokens/r.inputTokens:undefined,
};
for(const [group,attempts] of groups){
 const rows=attempts.filter(completed),metrics={};
 for(const metric of [...fields,...stageNames.map(s=>'stages.'+s),...Object.keys(derived)]){
  const values=rows.map(r=>metric.startsWith('stages.')?r.stages?.[metric.slice(7)]:derived[metric]?derived[metric](r):r[metric]).filter(v=>Number.isFinite(v)&&v>=0).sort((a,b)=>a-b);
  if(values.length){const p=q=>values[Math.max(0,Math.ceil(q*values.length)-1)];metrics[metric]={n:values.length,p50:p(.5),p95:p(.95)};}
 }
 const ui={valid:0,invalid:0,none:0,unreported:0};
 for(const row of rows)ui[Object.hasOwn(ui,row.uiResult)&&row.uiResult!=='unreported'?row.uiResult:'unreported']++;
 console.log(JSON.stringify({group,attempts:attempts.length,samples:rows.length,failed:attempts.length-rows.length,metrics,...(group.startsWith('request/chat')?{ui}:{} )},null,2));
}
if(!groups.size){console.error('No recognized performance records found.');process.exitCode=1;}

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
const groups=new Map();
for(const r of records){
 if(r.version!==1)continue;
 if(r.type==='request'&&(!r.completed||r.status!==200)||r.outcome&&r.outcome!=='complete')continue;
 const label=[r.type,r.route||r.kind,r.temperature].filter(Boolean).join('/');
 const group=groups.get(label)||[];group.push(r);groups.set(label,group);
}
const fields=['durationMs','headersMs','feedbackMs','firstVisibleTokenMs','commits','longTaskCount','queryCount','queryMs','bodyBytes','modelTurns','modelCalls','toolCalls','inputTokens','outputTokens','totalTokens','queueDelayMs'];
for(const [group,rows] of groups){
 const metrics={};
 const stages=[...new Set(rows.flatMap(r=>Object.keys(r.stages||{})))];
 for(const metric of [...fields,...stages.map(s=>'stages.'+s)]){
  const values=rows.map(r=>metric.startsWith('stages.')?r.stages?.[metric.slice(7)]:r[metric]).filter(Number.isFinite).sort((a,b)=>a-b);
  if(values.length){const p=q=>values[Math.max(0,Math.ceil(q*values.length)-1)];metrics[metric]={n:values.length,p50:p(.5),p95:p(.95)};}
 }
 console.log(JSON.stringify({group,samples:rows.length,metrics},null,2));
}
if(!groups.size){console.error('No completed performance records found.');process.exitCode=1;}

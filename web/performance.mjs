// Opt-in in the browser console: sessionStorage.setItem('bettergaming:perf','1'); location.reload()
const now=()=>performance.now();
const round=n=>Math.round(n*100)/100;
let enabled=false;
try{enabled=sessionStorage.getItem('bettergaming:perf')==='1'}catch{}
const records=[];
const longTasks=[];
if(enabled&&typeof window!=='undefined'){
 window.bettergamingPerf=()=>records.map(record=>({...record}));
 try{
  new PerformanceObserver(list=>{
   for(const entry of list.getEntries())longTasks.push({start:entry.startTime,duration:entry.duration});
   if(longTasks.length>200)longTasks.splice(0,longTasks.length-200);
  }).observe({type:'longtask',buffered:true});
 }catch{}
}
function publish(record){
 if(!enabled)return;
 records.push(record);if(records.length>200)records.shift();
 console.info('BG_PERF '+JSON.stringify(record));
}
export function beginPerf(type,temperature){
 return enabled?{type,temperature,start:now(),commits:0}:null;
}
export function captureTrace(trace,response){
 if(!trace)return;
 const id=response.headers.get('X-BetterGaming-Trace');
 if(id&&/^[0-9a-f-]{36}$/i.test(id))trace.traceId=id;
 trace.headersMs=round(now()-trace.start);
}
export function perfPaint(trace,label){
 if(!trace||trace[label]!==undefined||trace[label+'Pending'])return;
 trace[label+'Pending']=true;
 // Two animation frames approximate a paint after the React commit.
 requestAnimationFrame(()=>requestAnimationFrame(()=>{
  trace[label]=round(now()-trace.start);
  delete trace[label+'Pending'];
 }));
}
export function finishPerf(trace,outcome='complete'){
 if(!trace||trace.finished)return;
 trace.finished=true;
 const end=now();
 const record={version:1,type:trace.type,temperature:trace.temperature,outcome,traceId:trace.traceId,durationMs:round(end-trace.start),commits:trace.commits,longTaskCount:longTasks.filter(t=>t.start>=trace.start&&t.start<=end).length};
 // Wait for any pending paint measurement; never block application work.
 const publishResult=()=>{
  for(const key of ['headersMs','feedbackMs','firstVisibleTokenMs'])if(Number.isFinite(trace[key]))record[key]=trace[key];
  publish(record);
 };
 if(trace.feedbackMsPending||trace.firstVisibleTokenMsPending)requestAnimationFrame(()=>requestAnimationFrame(publishResult));else publishResult();
}

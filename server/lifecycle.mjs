// One lifecycle for HTTP requests and scheduled work. A terminating instance
// stops accepting new work, then waits for already admitted work to settle.
import {warnBackground,runBackground} from './background.mjs';
export function shutdownGraceSeconds(value=process.env.SHUTDOWN_GRACE_SECONDS){
 const n=Number(value);return Number.isInteger(n)&&n>=10&&n<=300?n:180;
}
export function createLifecycle(db){
 const pending=new Set(),timers=new Set();
 let draining=false,readiness,checkedAt=0,healthy=false;
 function track(promise){
  const work=Promise.resolve(promise);pending.add(work);
  void work.then(()=>pending.delete(work),()=>{pending.delete(work);warnBackground('Request or background task failed');});
  return work;
 }
 function schedule(label,task,ms){
  const timer=setInterval(()=>{if(!draining)track(runBackground(label,task));},ms);timer.unref();timers.add(timer);
 }
 async function ready(){
  if(draining)return false;
  // Coalesce probes; health checks are not an unbounded public DB query API.
  if(Date.now()-checkedAt<2000)return healthy;
  if(!readiness)readiness=Promise.resolve().then(async()=>{
   try{await db.query({text:'SELECT 1',query_timeout:2000});healthy=true;}
   catch{healthy=false;}
   finally{checkedAt=Date.now();readiness=null;}
   return healthy;
  });
  return (await readiness)&&!draining;
 }
 function shutdown(server,signal){
  if(draining)return;
  draining=true;
  console.info('BetterGaming draining after '+signal);
  for(const timer of timers)clearInterval(timer);
  timers.clear();
  const closed=new Promise(resolve=>server.close(()=>resolve()));
  server.closeIdleConnections();
  let timedOut=false,forceTimer;
  const deadline=setTimeout(()=>{
   timedOut=true;console.warn('Graceful shutdown deadline reached; closing remaining connections');
   server.closeAllConnections();
   // Closing SSE sockets triggers the existing request cancellation/lease cleanup.
   forceTimer=setTimeout(()=>process.exit(1),5000);
  },shutdownGraceSeconds()*1000);
  void Promise.allSettled([closed,...pending]).then(()=>db.end()).then(()=>{
   clearTimeout(deadline);clearTimeout(forceTimer);process.exit(timedOut?1:0);
  }).catch(()=>{
   clearTimeout(deadline);clearTimeout(forceTimer);process.exit(1);
  });
 }
 return {get draining(){return draining;},track,schedule,ready,shutdown};
}

// Background errors can contain credentials, SQL, or user content. Report
// only caller-owned operation labels and throttle repeated outage messages.
export function createBackgroundReporter({warn=message=>console.warn(message),now=Date.now,intervalMs=60_000}={}){
 const last=new Map();
 return label=>{
  const at=now();
  if(last.has(label)&&at-last.get(label)<intervalMs)return;
  last.set(label,at);
  warn('Background operation failed: '+label);
 };
}
export const reportBackgroundFailure=createBackgroundReporter();

export function protectBackgroundTask(label,task,report=reportBackgroundFailure){
 return Promise.resolve().then(task).catch(()=>report(label));
}

export function protectDatabasePool(pool,report=reportBackgroundFailure){
 // pg removes an errored idle client before emitting this pool event. A
 // checked-out client may also disconnect between queries (e.g. publication).
 // Keep a listener on each connection as well; pg still discards broken clients.
 const disconnected=()=>report('database connection');
 pool.on('error',disconnected);
 pool.on('connect',client=>client.on('error',disconnected));
 return pool;
}

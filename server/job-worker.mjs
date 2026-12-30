import {reportBackgroundFailure} from './background-safety.mjs';

const laneFilter="(CASE WHEN $1='memory' THEN kind='memory' ELSE kind IN ('gap','ingestion','proposal') END)";
const liveLease="status='running' AND attempts=$2 AND updated_at>clock_timestamp()-interval '30 minutes'";
const expiredLease="status='running' AND updated_at<=clock_timestamp()-interval '30 minutes'";
const stale=Symbol('expired job lease');

// Prepare may call paid providers, but all durable result side effects belong
// in apply, inside the same transaction that owns and completes the job lease.
export function createJobWorker({query,transaction,run,apply,attemptLimit,record=()=>{},report=reportBackgroundFailure}){
 const running=new Set();
 return async function workerTick(lane='knowledge'){
  if(running.has(lane))return;
  running.add(lane);
  let job, failureMessage='Processing failed; retry if needed.';
  try{
   // No automatic requeue: a previous attempt may already have incurred cost.
   // Skip locked rows so recovery doesn't interfere with another completion.
   await query(`WITH expired AS (
    SELECT id FROM jobs WHERE ${expiredLease} AND ${laneFilter}
    ORDER BY updated_at FOR UPDATE SKIP LOCKED LIMIT 100
   ) UPDATE jobs SET status='failed',error='Processing interrupted; retry if needed.',updated_at=clock_timestamp()
    WHERE id IN (SELECT id FROM expired)`,[lane]);
   job=(await query(`UPDATE jobs SET status='running',attempts=attempts+1,updated_at=clock_timestamp()
    WHERE id=(SELECT id FROM jobs WHERE status='queued' AND ${laneFilter}
    ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING *`,[lane])).rows[0];
   if(!job)return;
   record(job);
   if(job.attempts>attemptLimit(job.kind)){
    failureMessage='Maximum processing attempts reached.';
    throw Error(failureMessage);
   }
   const prepared=await run(job);
   await transaction(async sql=>{
    // Check attempt AND deadline against database time, even if the sweeper
    // has not yet marked this row failed. The row lock fences all side effects.
    const fence=[job.id,job.attempts];
    const lease=await sql(`SELECT id FROM jobs WHERE id=$1 AND ${liveLease} FOR UPDATE`,fence);
    if(!lease.rowCount)return;
    const {status,result}=await apply(sql,job,prepared);
    const saved=await sql(`UPDATE jobs SET status=$3,result=$4,error=NULL,updated_at=clock_timestamp()
     WHERE id=$1 AND ${liveLease}`,[...fence,status,JSON.stringify(result)]);
    // Waiting on other rows can cross the deadline. Roll back the effects
    // instead of letting an expired attempt commit.
    if(!saved.rowCount)throw stale;
   });
  }catch(error){
   if(error===stale)return;
   report('model job worker');
   if(job)try{
    await query("UPDATE jobs SET status='failed',error=$3,updated_at=clock_timestamp() WHERE id=$1 AND status='running' AND attempts=$2",[job.id,job.attempts,failureMessage]);
   }catch{
    // The claim remains durable and will expire after reconnect. Never
    // abandon the lane lock or run this paid attempt again automatically.
    report('model job failure persistence');
   }
  }finally{
   running.delete(lane);
  }
 };
}

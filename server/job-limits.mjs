import {checkIngestionModeration} from './moderation-limits.mjs';
const limitError=message=>Object.assign(Error(message),{status:429});
const defaults={ingestion:20,memory:100,gap:100,proposal:20};
function envLimit(key,fallback,max){
 const n=Number(process.env[key]);return Number.isInteger(n)&&n>0&&n<=max?n:fallback;
}
export function jobLimits(kind){
 if(!Object.hasOwn(defaults,kind))throw Error('Unsupported model job');
 return {daily:envLimit('JOB_DAILY_'+kind.toUpperCase(),defaults[kind],10000),pending:envLimit('JOB_MAX_PENDING_PER_PLAYER',15,1000),global:envLimit('JOB_MAX_PENDING_GLOBAL',200,10000),attempts:envLimit('JOB_MAX_ATTEMPTS',3,10)};
}
// Serialize admissions across app instances, not just requests in this process.
// Only model-backed statuses count; moderation proposals cost no model calls.
export async function checkJobAdmission(sql,player,kind,{retry=false}={}){
 const limits=jobLimits(kind);
 await sql('SELECT pg_advisory_xact_lock(1650947132)');
 const counts=(await sql(`SELECT
 count(*) FILTER(WHERE player_id=$1 AND kind=$2 AND created_at>now()-interval '24 hours')::int AS daily,
 count(*) FILTER(WHERE player_id=$1 AND status IN ('queued','running'))::int AS pending,
 count(*) FILTER(WHERE status IN ('queued','running'))::int AS global
 FROM jobs WHERE kind IN ('ingestion','memory','gap','proposal')`,[player,kind])).rows[0];
 if(!retry&&counts.daily>=limits.daily)throw limitError('Daily knowledge processing limit reached. Try again tomorrow.');
 if(counts.pending>=limits.pending||counts.global>=limits.global)throw limitError('Knowledge processing queue is full. Try again later.');
 return limits;
}
export async function retryIngestionJob(sql,job){
 if(job.kind!=='ingestion'||!['failed','review'].includes(job.status))throw Object.assign(Error('Contribution cannot be retried.'),{status:409});
 if(job.attempts>=jobLimits('ingestion').attempts)throw limitError('Maximum processing attempts reached. Submit a new source proposal if needed.');
 await checkJobAdmission(sql,job.player_id,'ingestion',{retry:true});
 await checkIngestionModeration(sql,job.player_id,job.game_id,{retryId:job.id});
 await sql("UPDATE jobs SET status='queued',error=NULL,result=NULL,updated_at=now() WHERE id=$1",[job.id]);
}

import {randomUUID} from 'node:crypto';
import {transaction} from './community.mjs';
import {query} from './store.mjs';

function setting(name,fallback,max){
 const n=Number(process.env[name]);return Number.isInteger(n)&&n>0&&n<=max?n:fallback;
}
export function validateTranscriptionHeaders(headers){
 if(headers['x-source-permission']!=='confirmed')throw Object.assign(Error('Confirm permission to process the source.'),{status:400});
 if(typeof headers['content-type']!=='string'||!headers['content-type'].startsWith('multipart/form-data;'))throw Object.assign(Error('Audio upload must use multipart/form-data.'),{status:400});
 if(Number(headers['content-length'])>25*1024*1024)throw Object.assign(Error('Audio upload exceeds 25 MB.'),{status:413});
}
export async function reserveTranscription(player,run=transaction){
 return run(async sql=>{
  await sql('SELECT pg_advisory_xact_lock(1650947133)');
  const row=(await sql(`SELECT
    count(*) FILTER(WHERE player_id=$1 AND created_at>now()-interval '24 hours')::int AS daily,
    count(*) FILTER(WHERE player_id=$1 AND finished_at IS NULL AND created_at>now()-interval '10 minutes')::int AS active,
    count(*) FILTER(WHERE finished_at IS NULL AND created_at>now()-interval '10 minutes')::int AS global
    FROM transcription_requests`,[player])).rows[0];
  if(row.daily>=setting('TRANSCRIPTION_DAILY_LIMIT',3,100)||row.active>=1||row.global>=setting('TRANSCRIPTION_MAX_ACTIVE',3,100))throw Object.assign(Error('Transcription capacity reached. Try again later.'),{status:429});
  const id=randomUUID();await sql('INSERT INTO transcription_requests(id,player_id) VALUES($1,$2)',[id,player]);return id;
 });
}
export async function releaseTranscription(id,sql=query){
 await sql('UPDATE transcription_requests SET finished_at=now() WHERE id=$1',[id]);
}

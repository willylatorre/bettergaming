// One cross-instance admission gate for public proposals and Studio reviews.
// Include in-flight ingestion jobs so they cannot all arrive in review later.
const positiveInt=(name,fallback,max)=>{const n=Number(process.env[name]);return Number.isInteger(n)&&n>0&&n<=max?n:fallback;};
export function proposalLimits(){
 return {pending:positiveInt('PROPOSAL_MAX_PENDING',10,100),daily:positiveInt('PROPOSAL_DAILY_LIMIT',30,1000),global:positiveInt('PROPOSAL_MAX_PENDING_GLOBAL',500,10000)};
}
export async function checkModerationAdmission(sql,player,{retryId=null}={}){
 await sql('SELECT pg_advisory_xact_lock(1650947135)');
 const limits=proposalLimits();
 const {rows:[counts]}=await sql(`WITH submissions AS (
  SELECT author_player_id AS player_id,status='pending' AS pending,created_at FROM knowledge_proposals
  UNION ALL
  SELECT j.player_id,j.status IN ('queued','running','review'),j.created_at
  FROM jobs j JOIN games g ON g.id=j.game_id
  WHERE g.scope='community' AND j.kind IN ('ingestion','game','source','hub')
    AND ($2::uuid IS NULL OR j.id<>$2)
 ) SELECT count(*) FILTER(WHERE player_id=$1 AND pending)::int AS pending,
 count(*) FILTER(WHERE player_id=$1 AND created_at>now()-interval '24 hours')::int AS daily,
 count(*) FILTER(WHERE pending)::int AS global FROM submissions`,[player,retryId]);
 const deny=message=>{throw Object.assign(Error(message),{status:429});};
 if(counts.pending>=limits.pending)deny('You have too many pending community submissions. Wait for review before submitting more.');
 if(!retryId&&counts.daily>=limits.daily)deny('Daily community submission limit reached. Try again tomorrow.');
 if(counts.global>=limits.global)deny('Community review queue is full. Try again later.');
}
export async function checkIngestionModeration(sql,player,game,options){
 if((await sql("SELECT 1 FROM games WHERE id=$1 AND scope='community'",[game])).rowCount)
  await checkModerationAdmission(sql,player,options);
}

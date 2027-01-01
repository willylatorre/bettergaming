import {warnBackground} from './background.mjs';
import {gitLinksFor} from './community-git.mjs';
import {query,enqueueWithin} from './store.mjs';
import {transaction,submitLink,visibleTo} from './community.mjs';
import {recordQueueDelay} from './performance.mjs';
import {answerContext} from './ui.mjs';

// One atomic statement: there can be no completed chat without a durable
// follow-up event, or a follow-up for an uncommitted answer.
export async function persistChatCompletion({playerId,gameId,userMessageId,answer,lease}){
 const result=await query(`WITH current_attempt AS (
  SELECT u.id FROM messages u
  JOIN player_games pg ON pg.player_id=u.player_id AND pg.game_id=u.game_id
  WHERE u.id=$6 AND u.player_id=$1 AND u.game_id=$2 AND u.role='user'
    AND u.chat_attempt_id=$9 AND u.id>pg.memory_reset_message_id
    AND EXISTS(SELECT 1 FROM active_chat_leases WHERE id=$9 AND player_id=$1 AND expires_at>now())
  FOR UPDATE OF u
 ), saved AS (
  INSERT INTO messages(player_id,game_id,role,content,ui,live_sources,activity,reply_to_message_id)
  SELECT $1,$2,'assistant',$3,$4,$5,$10,id FROM current_attempt RETURNING id,player_id,game_id
 ), recorded AS (
  INSERT INTO chat_outbox(message_id,user_message_id,player_id,game_id,evidence,live_evidence)
  SELECT id,$6,player_id,game_id,$7,$8 FROM saved RETURNING message_id
 ), released AS (
  DELETE FROM active_chat_leases WHERE id=$9 AND player_id=$1
 ) SELECT message_id FROM recorded`,[playerId,gameId,answer.content,JSON.stringify(answer.ui),JSON.stringify(answer.liveSources||[]),userMessageId,JSON.stringify(answer.evidence||[]),JSON.stringify(answer.liveEvidence||[]),lease,JSON.stringify(answer.activity||[])]);
 if(!result.rows.length)throw Object.assign(Error('Chat attempt is no longer current.'),{status:409});
 return result.rows[0].message_id;
}

// Reuse scoped source review and existing job admission (including daily and
// pending limits). A quota denial is not a transient database failure.
export async function scheduleChatFollowups(event,{enqueue,submitSource}){
 const {question,answer,userMessageId,evidence,liveEvidence,sources}=event;
 const skipped=[];
 async function schedule(kind,payload){
  try{await enqueue(kind,payload);return true;}
  catch(error){if(error.status!==429)throw error;skipped.push(kind);return false;}
 }
 await schedule('memory',{question,answer,sourceMessageId:userMessageId});
 await schedule('gap',{question,answer,evidence,liveSources:sources.map(({url,title})=>({url,title}))});
 let ingestionAttempted=false;
 for(const source of sources){
  if(source.origin==='saved')continue;
  let saved;
  try{saved=await submitSource(source);}catch(error){if(error.status!==429)throw error;skipped.push('source');continue;}
  if(saved.status==='review'||saved.status==='saved')source.origin=saved.status==='review'?'pending':'saved';
  const excerpt=liveEvidence.find(e=>e.url===source.url);
  if(saved.created&&!ingestionAttempted&&source.kind==='web'&&excerpt){
   ingestionAttempted=true;
   await schedule('ingestion',{path:'auto',source:source.url,text:excerpt.text,automatic:true});
  }
 }
 return {sources,skipped};
}

let dispatching=false;
export async function dispatchChatOutbox(){
 if(dispatching)return;dispatching=true;
 try{
  // No network call or inference inside this transaction. Row locking and
  // atomic side effects provide restart-safe dispatch without duplicate jobs.
  const outcome=await transaction(async sql=>{
   const event=(await sql(`SELECT o.*,a.content AS answer,a.ui,a.live_sources AS sources,u.content AS question
    FROM chat_outbox o JOIN messages a ON a.id=o.message_id AND a.player_id=o.player_id AND a.game_id=o.game_id AND a.role='assistant'
    JOIN messages u ON u.id=o.user_message_id AND u.player_id=o.player_id AND u.game_id=o.game_id AND u.role='user'
    WHERE o.status='queued' AND o.next_attempt_at<=now()
    ORDER BY o.next_attempt_at,o.message_id FOR UPDATE OF o SKIP LOCKED LIMIT 1`)).rows[0];
   if(!event)return null;
   await sql('SAVEPOINT followup');
   try{
    const game=(await sql('SELECT scope,publication,owner_id FROM games WHERE id=$1 FOR UPDATE',[event.game_id])).rows[0];
    if(!visibleTo(game,event.player_id)){
     await sql('DELETE FROM chat_outbox WHERE message_id=$1',[event.message_id]);
     return {skipped:['game_unavailable'],created_at:event.created_at};
    }
    const {sources,skipped}=await scheduleChatFollowups({
     question:event.question,answer:answerContext(event.answer,event.ui),userMessageId:event.user_message_id,evidence:event.evidence,liveEvidence:event.live_evidence,sources:event.sources
    },{enqueue:(kind,payload)=>enqueueWithin(sql,event.player_id,event.game_id,kind,payload),submitSource:source=>submitLink(event.player_id,event.game_id,source,'source',{automatic:true,sql})});
    await sql("UPDATE messages SET live_sources=$1 WHERE id=$2 AND player_id=$3 AND game_id=$4",[JSON.stringify(sources),event.message_id,event.player_id,event.game_id]);
    await sql('DELETE FROM chat_outbox WHERE message_id=$1',[event.message_id]);
    return {skipped,created_at:event.created_at};
   }catch{
    await sql('ROLLBACK TO SAVEPOINT followup');
    const attempts=event.attempts+1,failed=attempts>=5;
    await sql("UPDATE chat_outbox SET attempts=$2,status=$3,next_attempt_at=now()+($4*interval '1 second') WHERE message_id=$1",[event.message_id,attempts,failed?'failed':'queued',Math.min(60,2**attempts)]);
    return {failed,retry:!failed,created_at:event.created_at};
   }
  });
  if(outcome){
   recordQueueDelay({kind:'chat_outbox',created_at:outcome.created_at});
   if(outcome.failed||outcome.retry)console.warn('Chat outbox '+(outcome.failed?'failed after five attempts':'retry scheduled'));
   if(outcome.skipped?.length)console.warn('Chat outbox skipped:',outcome.skipped.join(','));
  }
 }catch{warnBackground('Chat outbox unavailable; will retry');}finally{dispatching=false;}
}

// Only expose links in the player's own conversation or their own proposals.
export async function getSourceStatus(playerId,gameId,record){
 const {rows:[status]}=await query(`SELECT
  ARRAY(SELECT url FROM knowledge_sources WHERE game_id=$2) AS "savedSources",
  ARRAY(SELECT DISTINCT j.payload->>'url' FROM jobs j WHERE j.game_id=$2 AND j.kind='source' AND j.status='review'
   AND (j.player_id=$1 OR EXISTS(SELECT 1 FROM messages m WHERE m.player_id=$1 AND m.game_id=$2 AND m.role='assistant'
    AND m.live_sources @> jsonb_build_array(jsonb_build_object('url',j.payload->>'url'))))) AS "pendingSources",
  EXISTS(SELECT 1 FROM chat_outbox o JOIN messages m ON m.id=o.message_id WHERE o.player_id=$1 AND o.game_id=$2 AND o.status='queued'
    AND jsonb_array_length(m.live_sources)>0) AS "sourcesPending"`,[playerId,gameId]);
 const links=gitLinksFor(gameId,record,'source');
 return links===null?status:{...status,savedSources:links.map(link=>link.url)};
}

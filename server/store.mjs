import {communityGitEnabled,syncCommunityGit} from './community-git.mjs';
import {replaceDocumentSections} from './document-sections.mjs';
import pg from 'pg';
import {warnBackground} from './background.mjs';
import {measureQuery} from './performance.mjs';
import {checkJobAdmission} from './job-limits.mjs';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import {invalidateGameKnowledge} from './knowledge-cache.mjs';
const poolMax=Number(process.env.DATABASE_POOL_MAX);
export const db=new pg.Pool({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:5000,...(Number.isFinite(poolMax)&&poolMax>=1?{max:Math.floor(poolMax)}:{max:20})});
db.on('error',()=>warnBackground('Idle database connection lost; pool will reconnect'));
export const query=(sql,values=[])=>measureQuery(()=>db.query(sql,values));
export async function init(){
 await query(await readFile(new URL('./schema.sql',import.meta.url),'utf8'));
 // The app no longer ships or imports community guides. A confirmed legacy
 // database may be retained for rollback, but clean installations use Git.
 const legacy=(await query("SELECT EXISTS(SELECT 1 FROM documents d JOIN games g ON g.id=d.game_id WHERE g.scope='community') AS present")).rows[0]?.present===true;
 if(communityGitEnabled()){
  if(legacy&&process.env.KNOWLEDGE_GIT_MIGRATION_CONFIRMED!=='true')throw Error('Confirm the community knowledge migration before enabling Git mode.');
  await syncKnowledge();
 }else if(!legacy){throw Error('Enable KNOWLEDGE_GIT_ENABLED=true to initialize community knowledge from the public repository.');}
 // Existing volumes are indexed before accepting requests. Never overwrite a
 // newer edit: backfill follows the same game-then-document lock order as writes.
 const games=(await query(`SELECT DISTINCT d.game_id FROM documents d JOIN games g ON g.id=d.game_id WHERE ${communityGitEnabled()?"g.scope='local' AND ":''}NOT EXISTS(SELECT 1 FROM document_sections s WHERE s.game_id=d.game_id AND s.path=d.path AND s.revision=d.revision AND s.section_index=0)`)).rows;
 for(const {game_id:game} of games){
  let remaining=true;
  while(remaining)await documentTransaction(async sql=>{
   await sql('SELECT id FROM games WHERE id=$1 FOR UPDATE',[game]);
   const missing=(await sql("SELECT d.path,d.revision,d.markdown FROM documents d WHERE d.game_id=$1 AND NOT EXISTS(SELECT 1 FROM document_sections s WHERE s.game_id=d.game_id AND s.path=d.path AND s.revision=d.revision AND s.section_index=0) ORDER BY d.path LIMIT 20 FOR UPDATE OF d",[game])).rows;
   remaining=missing.length===20;
   for(const row of missing)await replaceDocumentSections(sql,game,row.path,row.revision,row.markdown);
   if(missing.length)await sql('UPDATE games SET knowledge_revision=knowledge_revision+1 WHERE id=$1',[game]);
  });
  invalidateGameKnowledge(game);
 }
}
export function syncKnowledge(){return syncCommunityGit(documentTransaction);}
async function documentTransaction(fn){
 const client=await db.connect(),sql=client.query.bind(client);
 try{await sql('BEGIN');await fn(sql);await sql('COMMIT');}
 catch(error){await sql('ROLLBACK');throw error;}
 finally{client.release();}
}
export async function ensurePlayerGame(player,game){await query('INSERT INTO player_games(player_id,game_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[player,game]);}
export async function memory(player,game){
 const read=async()=>(await query('SELECT LEFT(memory,12000) AS memory,progress,memory_revision,memory_reset_message_id FROM player_games WHERE player_id=$1 AND game_id=$2',[player,game])).rows[0];
 const existing=await read();if(existing)return existing;
 await ensurePlayerGame(player,game);return read();
}
export async function enqueueWithin(sql,player,game,kind,payload){
 const id=randomUUID();
 await checkJobAdmission(sql,player,kind);
 await sql('INSERT INTO jobs(id,player_id,game_id,kind,payload) VALUES($1,$2,$3,$4,$5)',[id,player,game,kind,JSON.stringify(payload)]);
 return id;
}
export async function enqueue(player,game,kind,payload){
 const client=await db.connect(),sql=client.query.bind(client);
 try{await sql('BEGIN');const id=await enqueueWithin(sql,player,game,kind,payload);await sql('COMMIT');return id;}
 catch(error){await sql('ROLLBACK');throw error;}finally{client.release();}
}

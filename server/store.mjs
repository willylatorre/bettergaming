import {communityGitEnabled,syncCommunityGit} from './community-git.mjs';
import {replaceDocumentSections} from './document-sections.mjs';
import pg from 'pg';
import {measureQuery} from './performance.mjs';
import {checkJobAdmission} from './job-limits.mjs';
import { readFile, readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { relative as relativePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import {invalidateGameKnowledge} from './knowledge-cache.mjs';
const poolMax=Number(process.env.DATABASE_POOL_MAX);
export const db=new pg.Pool({connectionString:process.env.DATABASE_URL,...(Number.isFinite(poolMax)&&poolMax>=1?{max:Math.floor(poolMax)}:{max:20})});
export const query=(sql,values=[])=>measureQuery(()=>db.query(sql,values));
export async function init(){
 await query(await readFile(new URL('./schema.sql',import.meta.url),'utf8'));
 const root=new URL('../knowledge/games/',import.meta.url);
 for(const dir of await readdir(root,{withFileTypes:true})){if(!dir.isDirectory())continue; const gameRoot=new URL(dir.name+'/',root); const game=JSON.parse(await readFile(new URL('game.json',gameRoot),'utf8')); await query('INSERT INTO games(id,title,genre,description) VALUES($1,$2,$3,$4) ON CONFLICT(id) DO UPDATE SET title=EXCLUDED.title,genre=EXCLUDED.genre,description=EXCLUDED.description',[dir.name,game.title,game.genre,game.description]);
  if(dir.name==='final-fantasy-resonance'){
   await query("UPDATE games SET logo=$1 WHERE id=$2 AND logo=''",['https://www.jp.square-enix.com/tgs26/assets/img/FFRS-02_Z1e5noS.webp',dir.name]);
   for(const [url,title] of [['https://ffresonance.wiki/','FF Resonance Wiki'],['https://mgn.gg/ffresonance/','MGN guides'],['https://srpgguides.com/final-fantasy-resonance/','SRPG Guides'],['https://vi.ki/ffresonance/','Vi.ki Final Fantasy Resonance wiki'],['https://game8.co/games/Final-Fantasy-Resonance','Game8 Final Fantasy Resonance guide'],['https://www.rpgsite.net/guide/21486-final-fantasy-resonance-walkthrough-100-items-all-achievements-tablet-shards-step-by-step-guide','RPG Site 100% walkthrough'],['https://primagames.com/tips/best-builds-tier-list-in-final-fantasy-resonance','Prima Games build tier list']])await query('INSERT INTO knowledge_hubs(id,game_id,url,title) SELECT $1,$2,$3,$4 WHERE NOT EXISTS(SELECT 1 FROM knowledge_hub_removals WHERE game_id=$2 AND url=$3) ON CONFLICT DO NOTHING',[randomUUID(),dir.name,url,title]);
  }
  const soulMeta={
   'phantom-blade-zero':['https://static0.fextralifeimages.com/file/phantomblade0/logo.png?v=1790624123',[['https://phantombladezero.wiki.fextralife.com/Phantom_Blade_Zero_Wiki','Phantom Blade Zero Wiki'],['https://phantombladezero.wiki.fextralife.com/Combat','Fextralife Combat guide'],['https://phantombladezero.wiki.fextralife.com/Game_Progress_Route','Fextralife Game Progress Route']]],
   'demons-souls':['https://static0.fextralifeimages.com/file/demonssouls/logo.png?v=1789507528',[['https://demonssouls.wiki.fextralife.com/Demon%27s_Souls_Wiki',"Demon's Souls Wiki"]]],
   'dark-souls':['https://static0.fextralifeimages.com/file/darksouls/logo.png?v=1783696691',[['https://darksouls.wiki.fextralife.com/Dark+Souls+Wiki','Dark Souls Wiki']]],
   'dark-souls-2':['https://static0.fextralifeimages.com/file/darksouls2/logo.png?v=1782845417',[['https://darksouls2.wiki.fextralife.com/Dark+Souls+2+Wiki','Dark Souls 2 Wiki']]],
   'dark-souls-3':['https://static0.fextralifeimages.com/file/darksouls3/logo.avif?v=1783607030',[['https://darksouls3.wiki.fextralife.com/Dark+Souls+3+Wiki','Dark Souls 3 Wiki']]],
   'bloodborne':['https://static0.fextralifeimages.com/file/bloodborne/logo.png?v=1787695890',[['https://bloodborne.wiki.fextralife.com/Bloodborne+Wiki','Bloodborne Wiki']]],
   'sekiro':['https://static0.fextralifeimages.com/file/sekiroshadowsdietwice/logo.png?v=1789489027',[['https://sekiroshadowsdietwice.wiki.fextralife.com/Sekiro+Shadows+Die+Twice+Wiki','Sekiro Wiki']]],
   'elden-ring':['https://static0.fextralifeimages.com/file/eldenring/logo.png?v=1783714231',[['https://eldenring.wiki.fextralife.com/Elden+Ring+Wiki','Elden Ring Wiki']]],
  };
  const meta=soulMeta[dir.name];
  if(meta){
   await query("UPDATE games SET logo=$1 WHERE id=$2 AND logo=''",[meta[0],dir.name]);
   for(const [url,title] of meta[1])await query('INSERT INTO knowledge_hubs(id,game_id,url,title) SELECT $1,$2,$3,$4 WHERE NOT EXISTS(SELECT 1 FROM knowledge_hub_removals WHERE game_id=$2 AND url=$3) ON CONFLICT DO NOTHING',[randomUUID(),dir.name,url,title]);
  }
  if(communityGitEnabled())continue;
  for(const file of await readdir(gameRoot,{recursive:true,withFileTypes:true})){
   if(!file.isFile()||!file.name.endsWith('.md'))continue;
   const pathname=file.parentPath+'/'+file.name,relative=relativePath(fileURLToPath(gameRoot),pathname);
   const existing=(await query('SELECT markdown,license FROM documents WHERE game_id=$1 AND path=$2',[dir.name,relative])).rows[0];
   if(existing?.license)continue;
   const seed=await readFile(pathname,'utf8');
   await documentTransaction(async sql=>{
    await sql('SELECT id FROM games WHERE id=$1 FOR UPDATE',[dir.name]);
    if(!existing){
     const inserted=(await sql("INSERT INTO documents(game_id,path,markdown,license) VALUES($1,$2,$3,'CC-BY-SA-4.0') ON CONFLICT(game_id,path) DO NOTHING RETURNING revision",[dir.name,relative,seed])).rows[0];
     if(inserted)await replaceDocumentSections(sql,dir.name,relative,inserted.revision,seed);
     return;
    }
    // Only the unchanged original seed is covered by the repository guide license.
    if(existing.markdown!==seed)return;
    await sql("UPDATE documents SET license='CC-BY-SA-4.0' WHERE game_id=$1 AND path=$2 AND markdown=$3 AND revision=1 AND license IS NULL",[dir.name,relative,seed]);
    await sql("UPDATE document_revisions SET license='CC-BY-SA-4.0' WHERE game_id=$1 AND path=$2 AND markdown=$3 AND revision=1 AND license IS NULL",[dir.name,relative,seed]);
   });
  }
  invalidateGameKnowledge(dir.name);
 }
 if(communityGitEnabled()){
  if(process.env.KNOWLEDGE_GIT_MIGRATION_CONFIRMED!=='true')throw Error('Confirm the community knowledge migration before enabling Git mode.');
  await syncCommunityGit(query);
 }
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
async function documentTransaction(fn){
 const client=await db.connect(),sql=client.query.bind(client);
 try{await sql('BEGIN');await fn(sql);await sql('COMMIT');}
 catch(error){await sql('ROLLBACK');throw error;}
 finally{client.release();}
}
export async function ensurePlayerGame(player,game){await query('INSERT INTO player_games(player_id,game_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[player,game]);}
export async function memory(player,game){
 const read=async()=>(await query('SELECT memory,progress,memory_revision,memory_reset_message_id FROM player_games WHERE player_id=$1 AND game_id=$2',[player,game])).rows[0];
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

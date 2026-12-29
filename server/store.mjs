import pg from 'pg';
import {checkJobAdmission} from './job-limits.mjs';
import { readFile, readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { relative as relativePath } from 'node:path';
import { fileURLToPath } from 'node:url';
export const db=new pg.Pool({connectionString:process.env.DATABASE_URL});
export const query=(sql,values=[])=>db.query(sql,values);
export async function init(){
 await query(await readFile(new URL('./schema.sql',import.meta.url),'utf8'));
 const root=new URL('../knowledge/games/',import.meta.url);
 for(const dir of await readdir(root,{withFileTypes:true})){if(!dir.isDirectory())continue; const gameRoot=new URL(dir.name+'/',root); const game=JSON.parse(await readFile(new URL('game.json',gameRoot),'utf8')); await query('INSERT INTO games(id,title,genre,description) VALUES($1,$2,$3,$4) ON CONFLICT(id) DO UPDATE SET title=EXCLUDED.title,genre=EXCLUDED.genre,description=EXCLUDED.description',[dir.name,game.title,game.genre,game.description]);
  if(dir.name==='final-fantasy-resonance'){
   await query("UPDATE games SET logo=$1 WHERE id=$2 AND logo=''",['https://www.jp.square-enix.com/tgs26/assets/img/FFRS-02_Z1e5noS.webp',dir.name]);
   for(const [url,title] of [['https://ffresonance.wiki/','FF Resonance Wiki'],['https://mgn.gg/ffresonance/','MGN guides'],['https://srpgguides.com/final-fantasy-resonance/','SRPG Guides']])await query('INSERT INTO knowledge_hubs(id,game_id,url,title) SELECT $1,$2,$3,$4 WHERE NOT EXISTS(SELECT 1 FROM knowledge_hub_removals WHERE game_id=$2 AND url=$3) ON CONFLICT DO NOTHING',[randomUUID(),dir.name,url,title]);
  }
  for(const file of await readdir(gameRoot,{recursive:true,withFileTypes:true})){if(!file.isFile()||!file.name.endsWith('.md'))continue; const pathname=file.parentPath+'/'+file.name; const relative=relativePath(fileURLToPath(gameRoot),pathname); const markdown=await readFile(pathname,'utf8');await query("INSERT INTO documents(game_id,path,markdown,license) VALUES($1,$2,$3,'CC-BY-SA-4.0') ON CONFLICT DO NOTHING",[dir.name,relative,markdown]);
  // Only the unchanged original seed is covered by the repository guide license.
  await query("UPDATE documents SET license='CC-BY-SA-4.0' WHERE game_id=$1 AND path=$2 AND markdown=$3 AND revision=1 AND license IS NULL",[dir.name,relative,markdown]);
  await query("UPDATE document_revisions SET license='CC-BY-SA-4.0' WHERE game_id=$1 AND path=$2 AND markdown=$3 AND revision=1 AND license IS NULL",[dir.name,relative,markdown]);}
 }
}
export async function ensurePlayerGame(player,game){await query('INSERT INTO player_games(player_id,game_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[player,game]);}
export async function memory(player,game){await ensurePlayerGame(player,game); return (await query('SELECT memory,progress,memory_revision FROM player_games WHERE player_id=$1 AND game_id=$2',[player,game])).rows[0];}
export async function enqueue(player,game,kind,payload){
 const client=await db.connect(),sql=client.query.bind(client),id=randomUUID();
 try{await sql('BEGIN');await checkJobAdmission(sql,player,kind);await sql('INSERT INTO jobs(id,player_id,game_id,kind,payload) VALUES($1,$2,$3,$4,$5)',[id,player,game,kind,JSON.stringify(payload)]);await sql('COMMIT');return id;}
 catch(error){await sql('ROLLBACK');throw error;}finally{client.release();}
}

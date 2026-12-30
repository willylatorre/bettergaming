import {replaceDocumentSections} from './document-sections.mjs';
import {query} from './store.mjs';
import {transaction} from './community.mjs';
import {invalidateGameKnowledge} from './knowledge-cache.mjs';

const fail=(message,status=404)=>Object.assign(Error(message),{status});
export function canManageRevisions(game,player){
 return !!player&&game?.publication==='published'&&(
  game.scope==='local'&&game.owner_id===player.id||
  game.scope==='community'&&player.admin===true);
}
async function authorizedGame(sql,game,player,lock=false){
 const g=(await sql('SELECT scope,publication,owner_id FROM games WHERE id=$1'+(lock?' FOR UPDATE':''),[game])).rows[0];
 if(!canManageRevisions(g,player))throw fail('Game not found');
}
const fields='revision,created_at,kind,summary,provenance,restored_from,license';
export async function listRevisions(game,path,player,{before=2147483647,sql=query}={}){
 await authorizedGame(sql,game,player);
 const current=(await sql('SELECT revision FROM documents WHERE game_id=$1 AND path=$2',[game,path])).rows[0];
 if(!current)throw fail('Document not found');
 const rows=(await sql('SELECT '+fields+' FROM document_revisions WHERE game_id=$1 AND path=$2 AND revision<$3 ORDER BY revision DESC LIMIT 26',[game,path,before])).rows;
 return {currentRevision:current.revision,revisions:rows.slice(0,25),nextBefore:rows.length>25?rows[24].revision:null};
}
export async function readRevision(game,path,revision,player,sql=query){
 await authorizedGame(sql,game,player);
 const row=(await sql('SELECT '+fields+',markdown FROM document_revisions WHERE game_id=$1 AND path=$2 AND revision=$3',[game,path,revision])).rows[0];
 if(!row)throw fail('Revision not found');
 return row;
}
export async function restoreRevision(game,path,player,{revision,expectedRevision,reason},runTransaction=transaction){
 return runTransaction(async sql=>{
  await authorizedGame(sql,game,player,true);
  const current=(await sql('SELECT revision,markdown FROM documents WHERE game_id=$1 AND path=$2 FOR UPDATE',[game,path])).rows[0];
  if(!current)throw fail('Document not found');
  if(current.revision!==expectedRevision)throw fail('Document changed; refresh revision history before restoring.',409);
  if(revision>=current.revision)throw fail('Select an earlier revision.',400);
  const previous=(await sql('SELECT markdown,provenance,license FROM document_revisions WHERE game_id=$1 AND path=$2 AND revision=$3',[game,path,revision])).rows[0];
  if(!previous)throw fail('Revision not found');
  if(previous.markdown===current.markdown)throw fail('The current document already has this content.',409);
  await sql('UPDATE documents SET markdown=$3,revision=revision+1,updated_at=now(),license=$4 WHERE game_id=$1 AND path=$2',[game,path,previous.markdown,previous.license??null]);
  await sql("UPDATE document_revisions SET kind='restore',actor_id=$4,summary=$5,restored_from=$6,provenance=$7 WHERE game_id=$1 AND path=$2 AND revision=$3",[game,path,current.revision+1,player.id,reason,revision,JSON.stringify(previous.provenance||{})]);
  await replaceDocumentSections(sql,game,path,current.revision+1,previous.markdown);
  invalidateGameKnowledge(game);
  return {revision:current.revision+1,restoredFrom:revision};
 });
}

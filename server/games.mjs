import {communityGitEnabled,gitBacked,gitDocuments,gitDocument} from './community-git.mjs';
import {randomUUID} from 'node:crypto';

// Only published community data or the caller's own local data is readable.
// No admin bypass, and a missing identity is always community-only.
export function visibleGame(game,playerId){
 return (game?.scope==='community'&&game?.publication==='published')||(game?.scope==='local'&&!!playerId&&game.owner_id===playerId);
}
export function gameScope(playerId){
 return {sql:"(g.scope='community' AND g.publication='published' OR (g.scope='local' AND g.owner_id=$1::uuid))",params:[playerId??null]};
}
const fields='g.id,g.title,g.genre,g.description,g.scope,g.publication';
const docFields='d.path,d.markdown,d.revision,d.updated_at';
export function createGameAccess(query){
 return {
  async list(playerId){
   const {sql,params}=gameScope(playerId);
   return (await query(`SELECT ${fields} FROM games g WHERE ${sql} ORDER BY g.title,g.id`,params)).rows;
  },
  async listWithProgress(playerId){
   const {sql,params}=gameScope(playerId);
   return (await query(`SELECT ${fields},COALESCE(pg.progress,'') AS progress FROM games g LEFT JOIN player_games pg ON g.id=pg.game_id AND pg.player_id=$1 WHERE ${sql} ORDER BY g.title,g.id`,params)).rows;
  },
  async get(playerId,id){
   const {sql,params}=gameScope(playerId);
   return (await query(`SELECT ${fields} FROM games g WHERE ${sql} AND g.id=$2`,[...params,id])).rows[0]||null;
  },
  async documents(playerId,id){
   if(communityGitEnabled()){const game=await this.get(playerId,id);if(!game)return [];if(gitBacked(game))return gitDocuments(id,{includeMarkdown:true});}
   const {sql,params}=gameScope(playerId);
   return (await query(`SELECT ${docFields} FROM documents d JOIN games g ON g.id=d.game_id WHERE ${sql} AND g.id=$2 ORDER BY d.path`,[...params,id])).rows;
  },
  async document(playerId,id,path){
   if(communityGitEnabled()){const game=await this.get(playerId,id);if(!game)return null;if(gitBacked(game))return gitDocument(id,path);}
   const {sql,params}=gameScope(playerId);
   return (await query(`SELECT ${docFields} FROM documents d JOIN games g ON g.id=d.game_id WHERE ${sql} AND g.id=$2 AND d.path=$3`,[...params,id,path])).rows[0]||null;
  },
  async createLocal(playerId,{title,genre='',description=''}){
   if(!playerId)throw Object.assign(Error('Sign in required'),{status:401});
   return (await query("INSERT INTO games(id,title,genre,description,scope,publication,owner_id) VALUES($1,$2,$3,$4,'local','published',$5) RETURNING id,title,genre,description,scope,publication",[randomUUID(),title,genre,description,playerId])).rows[0];
  },
  async require(playerId,id){
   const game=await this.get(playerId,id);
   if(!game)throw Object.assign(Error('Game not found'),{status:404});
   return game;
  },
 };
}

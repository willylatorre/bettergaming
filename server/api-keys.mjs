import {createHash, randomBytes, randomUUID} from 'node:crypto';
import {query} from './store.mjs';

const prefix='bgk_';
const fail=(message,status=400)=>Object.assign(Error(message),{status});

export function looksLikeApiKey(value){return typeof value==='string'&&value.startsWith(prefix);}
export function hashApiKey(key){return createHash('sha256').update(key).digest('hex');}
export function generateApiKey(){return prefix+randomBytes(24).toString('base64url');}

export async function createApiKey(playerId,name,sql=query){
 const key=generateApiKey(),id=randomUUID(),keyPrefix=key.slice(0,prefix.length+6);
 const row=(await sql('INSERT INTO api_keys(id,player_id,name,key_hash,prefix) VALUES($1,$2,$3,$4,$5) RETURNING id,name,prefix,created_at,last_used_at,revoked_at',[id,playerId,name,hashApiKey(key),keyPrefix])).rows[0];
 return {...row,key};
}
export async function listApiKeys(playerId,sql=query){
 return (await sql('SELECT id,name,prefix,created_at,last_used_at,revoked_at FROM api_keys WHERE player_id=$1 ORDER BY created_at DESC',[playerId])).rows;
}
export async function revokeApiKey(playerId,id,sql=query){
 const row=(await sql('UPDATE api_keys SET revoked_at=now() WHERE id=$1 AND player_id=$2 AND revoked_at IS NULL RETURNING id',[id,playerId])).rows[0];
 if(!row)throw fail('API key not found',404);
 return {ok:true};
}
export async function verifyApiKey(key,sql=query){
 if(!looksLikeApiKey(key)||key.length>200)return null;
 const row=(await sql('UPDATE api_keys SET last_used_at=now() WHERE key_hash=$1 AND revoked_at IS NULL RETURNING id,player_id',[hashApiKey(key)])).rows[0];
 return row||null;
}

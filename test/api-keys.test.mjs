import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createApiKey,revokeApiKey,verifyApiKey,hashApiKey,looksLikeApiKey} from '../server/api-keys.mjs';

test('knowledge API keys are hashed before storage and verify by digest',async()=>{
 const calls=[];
 const sql=async(query,params=[])=>{
  calls.push({query,params});
  if(query.startsWith('INSERT INTO api_keys'))return {rows:[{id:params[0],name:params[2],prefix:params[4],created_at:'now',last_used_at:null,revoked_at:null}]};
  if(query.startsWith('UPDATE api_keys SET last_used_at'))return {rows:[{id:'key-id',player_id:'player-id'}]};
  if(query.startsWith('UPDATE api_keys SET revoked_at'))return {rows:[{id:'key-id'}]};
  return {rows:[]};
 };
 const created=await createApiKey('player-id','Test key',sql);
 assert.equal(looksLikeApiKey(created.key),true);
 assert.ok(created.key.length>30);
 const insert=calls[0];
 assert.notEqual(insert.params[3],created.key);
 assert.equal(insert.params[3],hashApiKey(created.key));
 assert.equal(insert.params[4],created.key.slice(0,10));
 assert.deepEqual(await verifyApiKey(created.key,sql),{id:'key-id',player_id:'player-id'});
 assert.equal(await verifyApiKey('not-a-key',sql),null);
 assert.deepEqual(await revokeApiKey('player-id','key-id',sql),{ok:true});
 await assert.rejects(revokeApiKey('other-player','key-id',async()=>({rows:[]})),e=>e.status===404);
});

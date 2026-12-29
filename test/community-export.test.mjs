import {test} from 'node:test';
import assert from 'node:assert/strict';
import {communityExport} from '../server/community-export.mjs';
import {createHash} from 'node:crypto';

test('community export only includes public published data and explicit fields',async()=>{
 const sql=async(statement,args)=>{
  assert.match(statement,/g.scope='community' AND g.publication='published'/);
  assert.deepEqual(args,['game']);
  return {rows:[{id:'game',title:'Game',genre:'RPG',description:'desc',owner_id:'secret',logo:'asset',documents:[{path:'bosses/a.md',markdown:'Guide',revision:2,updatedAt:'2026-01-01',license:'CC-BY-SA-4.0',player_id:'secret'}],hubs:[{url:'https://example.org',title:'source',added_by:'secret'}],sources:[]}]};
 };
 const result=await communityExport('game',sql);
 assert.equal(result.license,null);
 assert.equal(result.documents[0].license,'CC-BY-SA-4.0');
 assert.equal(result.licensePolicy.originalGuides,'CC-BY-SA-4.0');
 assert.equal(result.documents[0].sha256,createHash('sha256').update('Guide').digest('hex'));
 const {sha256,...payload}=result;
 assert.equal(sha256,createHash('sha256').update(JSON.stringify(payload)).digest('hex'));
 assert.doesNotMatch(JSON.stringify(result),/secret|asset/);
 assert.deepEqual(await communityExport('game',sql),result);
});
test('unknown, local and pending games return no export',async()=>{
 assert.equal(await communityExport('not-public',async()=>({rows:[]})),null);
});

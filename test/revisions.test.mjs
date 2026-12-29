import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canManageRevisions,listRevisions,readRevision,restoreRevision} from '../server/revisions.mjs';

const alice={id:'alice',admin:false},admin={id:'admin',admin:true},local={scope:'local',owner_id:'alice',publication:'published'},community={scope:'community',publication:'published'};
test('history is restricted to a local owner or community administrator',async()=>{
 assert.equal(canManageRevisions(local,alice),true);
 assert.equal(canManageRevisions(local,admin),false);
 assert.equal(canManageRevisions(community,alice),false);
 assert.equal(canManageRevisions(community,admin),true);
 assert.equal(canManageRevisions({...community,publication:'pending'},admin),false);
 let calls=0;
 const sql=async()=>{calls++;return {rows:[local]}};
 await assert.rejects(listRevisions('game','guide.md',admin,{sql}),/Game not found/);
 await assert.rejects(readRevision('game','guide.md',1,admin,sql),/Game not found/);
 assert.equal(calls,2);
});
test('restore rejects stale and unauthorized calls before writing',async()=>{
 const calls=[];
 const run=async fn=>fn(async(statement)=>{calls.push(statement);return {rows:[calls.length===1?local:{revision:4,markdown:'Current'}]}});
 await assert.rejects(restoreRevision('game','guide.md',alice,{revision:1,expectedRevision:2,reason:'Fix incorrect guide'},run),/Document changed/);
 assert.equal(calls.length,2);
 calls.length=0;
 await assert.rejects(restoreRevision('game','guide.md',admin,{revision:1,expectedRevision:4,reason:'Fix incorrect guide'},run),/Game not found/);
 assert.equal(calls.length,1);
});
test('restore writes the selected content as a new revision and tracks its origin',async()=>{
 const calls=[];
 const run=async fn=>fn(async(statement,params)=>{calls.push({statement,params});return {rows:[calls.length===1?community:calls.length===2?{revision:4,markdown:'Current'}:{markdown:'Earlier',provenance:{url:'https://example.org'}}]}});
 const result=await restoreRevision('game','guide.md',admin,{revision:2,expectedRevision:4,reason:'Fix incorrect guide'},run);
 assert.deepEqual(result,{revision:5,restoredFrom:2});
 assert.equal(calls[3].params[2],'Earlier');
 assert.match(calls[4].statement,/kind='restore'/);
 assert.deepEqual(calls[4].params,['game','guide.md',5,'admin','Fix incorrect guide',2,'{"url":"https://example.org"}']);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createGame,promoteLocalGame} from '../server/community.mjs';
import {gameIdentity,communityGameOptions,matchingCommunityGame} from '../server/game-identity.mjs';

const player='player-a',local={id:'local-ff',title:'Final Fantasy: Resonance',scope:'local',publication:'published',owner_id:player};
const publicGame={id:'ff',title:'Final Fantasy Resonance',scope:'community',publication:'published',genre:'RPG',in_library:true};
const pending={...publicGame,id:'pending',publication:'pending'};
const input={id:'ff',title:local.title,genre:'RPG',description:'Public description',scope:'community'};

function dbFixture({games=[],owned=local}={}){
 const calls=[];
 const sql=async(statement,params=[])=>{
  calls.push({statement,params});
  if(statement.startsWith('SELECT id,title FROM games'))return {rows:owned&&params[0]===owned.id&&params[1]===owned.owner_id&&owned.scope==='local'&&owned.publication==='published'?[owned]:[]};
  if(statement.startsWith('SELECT id,title,scope,publication FROM games'))return {rows:games};
  // The promotion path now checks the shared moderation quota before submitting.
  if(statement.startsWith('WITH submissions AS ('))return {rows:[{pending:0,daily:0,global:0}],rowCount:1};
  if(statement.startsWith('SELECT pg_advisory_xact_lock')||statement.startsWith('INSERT INTO '))return {rows:[],rowCount:1};
  throw Error('Unexpected SQL: '+statement);
 };
 return {calls,run:fn=>fn(sql)};
}
test('community picker includes published games only, including games already joined',()=>{
 assert.equal(gameIdentity('  Fínal Fantasy: Resonance '),gameIdentity(publicGame.title));
 assert.notEqual(gameIdentity('ゲーム'),gameIdentity('別のゲーム'));
 assert.equal(matchingCommunityGame([pending,local,publicGame],local.title),publicGame);
 assert.deepEqual(communityGameOptions([pending,local,publicGame]),[{value:'ff',label:'Final Fantasy Resonance',description:'RPG · Already in your library'}]);
});
test('community title duplicates are refused under a transaction lock, including hidden pending submissions',async()=>{
 for(const existing of [publicGame,pending]){
  const f=dbFixture({games:[existing]});
  await assert.rejects(createGame(player,input,f.run),e=>e.status===409);
  assert.equal(f.calls.length,2);
  assert.match(f.calls[0].statement,/pg_advisory_xact_lock/);
  assert.ok(f.calls.every(c=>!c.statement.startsWith('INSERT')));
 }
 const f=dbFixture({games:[publicGame]});
 const result=await createGame(player,{...input,scope:'local'},f.run);
 assert.equal(result.status,'published');
 assert.equal(f.calls.length,2);
});
test('promotion creates a distinct pending game from explicitly reviewed metadata, without transferring private data',async()=>{
 const f=dbFixture({owned:{...local,description:'private description',logo:'private logo',memory:'private memory'}});
 const result=await promoteLocalGame(player,local.id,{confirm:true,genre:'RPG',description:'Only public description',logo:'ignored'},f.run);
 assert.equal(result.status,'review');assert.notEqual(result.id,local.id);
 const inserts=f.calls.filter(c=>c.statement.startsWith('INSERT'));
 assert.equal(inserts.length,3);
 assert.deepEqual(inserts[0].params,[result.id,local.title,'RPG','Only public description','community','pending',player,'',null]);
 assert.deepEqual(inserts[1].params,[player,result.id]);
 const payload=JSON.parse(inserts[2].params[4]);
 assert.deepEqual(payload,{title:local.title,genre:'RPG',description:'Only public description'});
 assert.doesNotMatch(JSON.stringify(inserts),/private description|private logo|private memory|ignored|local-ff/);
 assert.ok(f.calls.every(c=>!c.statement.startsWith('UPDATE')));
});
test('promotion denies other owners and existing community versions without any writes',async()=>{
 const f=dbFixture();
 await assert.rejects(promoteLocalGame('other-player',local.id,{confirm:true},f.run),e=>e.status===404);
 assert.equal(f.calls.length,1);
 const noConfirm=dbFixture();await assert.rejects(promoteLocalGame(player,local.id,{confirm:false},noConfirm.run),e=>e.status===400);assert.equal(noConfirm.calls.length,0);
 const duplicate=dbFixture({games:[publicGame]});
 await assert.rejects(promoteLocalGame(player,local.id,{confirm:true},duplicate.run),e=>e.status===409);
 assert.ok(duplicate.calls.every(c=>!c.statement.startsWith('INSERT')));
});

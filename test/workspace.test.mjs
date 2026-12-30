import {test} from 'node:test';
import assert from 'node:assert/strict';
import {workspaceLocation,workspaceHref,libraryGames,selectedGame,gameStateFor,putGameState,toChatMessages,createWorkspaceCache,mergeHistoryPage,mergeLatestState} from '../web/workspace.mjs';
const games=[{id:'public',scope:'community'},{id:'ff',scope:'community',in_library:true},{id:'local',scope:'local'},{id:'pending',scope:'community',publication:'pending'}];
test('workspace URLs preserve the active game across views and browser navigation',()=>{
 for(const view of ['chat','knowledge','memory','settings','review'])assert.deepEqual(workspaceLocation(workspaceHref('ff',view)),{game:'ff',view});
 assert.deepEqual(workspaceLocation('/app?game=ff&view=studio'),{game:'ff',view:'knowledge'});
 assert.deepEqual(workspaceLocation('/app?game=../other&view=unknown'),{game:'',view:'chat'});
});
test('game state and chat history stay isolated when responses arrive out of order',()=>{
 const ff={gameId:'ff',messages:[{id:1,role:'user',content:'A'}]},local={gameId:'local',messages:[{id:2,role:'assistant',content:'B',ui:{root:'x'},live_sources:[{url:'https://example.com'}]}]};
 const states=putGameState(putGameState({},'local',local),'ff',ff);
 assert.equal(gameStateFor(states,'local'),local);assert.equal(gameStateFor(states,'ff'),ff);
 assert.equal(putGameState(states,'ff',local),states);assert.equal(gameStateFor(states,'missing'),null);
 assert.deepEqual(toChatMessages(ff.messages),[{id:'1',role:'user',parts:[{type:'text',text:'A'}]}]);
 assert.deepEqual(toChatMessages(local.messages)[0].parts.map(p=>p.type),['text','data-ui','data-sources']);
});

test('workspace prefetch is deduplicated and a stale response cannot overwrite reconciled history or a new login',async()=>{
 let now=0,calls=0;
 const cache=createWorkspaceCache({now:()=>now,ttl:50}),owner=cache.owner();
 const row=id=>({id:String(id),role:'user',content:'message '+id});
 const state=(gameId,messages,nextBefore=null)=>({gameId,messages,nextBefore,progress:''});
 let resolveFirst;
 const load=()=>{calls++;return new Promise(resolve=>{resolveFirst=resolve;});};
 const p=cache.load('ff',load),q=cache.load('ff',load);
 assert.equal(p,q);
 await Promise.resolve();assert.equal(calls,1);
 cache.seed(state('local',[row(9)]));
 resolveFirst(state('ff',[row(10),row(11)],'10'));await p;
 assert.equal(cache.get('local').messages[0].id,'9');
 await cache.load('ff',load);assert.equal(calls,1);
 now=100;let resolveStale;
 const stale=cache.load('ff',()=>new Promise(resolve=>{resolveStale=resolve;}));
 await Promise.resolve();
 cache.patch('ff',owner,old=>mergeHistoryPage(old,{gameId:'ff',messages:[row(12)],nextBefore:null},'after','11'));
 resolveStale(state('ff',[row(10),row(11)]));assert.equal(await stale,undefined);
 assert.deepEqual(cache.get('ff').messages.map(m=>m.id),['10','11','12']);
 cache.patch('ff',owner,old=>mergeHistoryPage(old,{gameId:'ff',messages:[row(8),row(9)],nextBefore:'8'},'before','10'));
 assert.deepEqual(cache.get('ff').messages.map(m=>m.id),['8','9','10','11','12']);
 assert.equal(cache.get('ff').nextBefore,'8');
 const combined=mergeLatestState(cache.get('ff'),state('ff',[row(11),row(12),row(13)],'11'));
 assert.deepEqual(combined.messages.map(m=>m.id),['8','9','10','11','12','13']);
 assert.equal(combined.nextBefore,'8');
 assert.deepEqual(mergeLatestState(combined,state('ff',[row(50)],'50')).messages,[row(50)]);
 let resolveOld;
 const oldLoad=cache.load('ff',()=>new Promise(resolve=>{resolveOld=resolve;}),{force:true});
 await Promise.resolve();cache.reset();cache.seed(state('ff',[row(99)]));
 resolveOld(state('ff',[row(999)]));assert.equal(await oldLoad,undefined);
 assert.equal(cache.patch('ff',owner,old=>({...old,messages:[row(88)]})),undefined);
 assert.deepEqual(cache.get('ff').messages,[row(99)]);assert.equal(cache.get('local'),undefined);
});

test('cursor retrieval is scoped, bounded and lossless beyond JS safe integer precision',async()=>{
 const {readMessagePage,HISTORY_PAGE_SIZE}=await import('../server/workspace.mjs');
 const top=9007199254741099n,rows=Array.from({length:HISTORY_PAGE_SIZE+1},(_,i)=>({id:String(top-BigInt(i)),role:'user',content:'x'}));
 const sql=async(statement,params)=>{
  assert.match(statement,/WHERE player_id=\$1 AND game_id=\$2 AND id<\$3::bigint ORDER BY id DESC LIMIT 26/);
  assert.deepEqual(params,['player','ff',String(top+1n)]);
  return {rows};
 };
 const page=await readMessagePage('player','ff',{before:String(top+1n)},sql);
 assert.equal(page.messages.length,25);assert.equal(page.messages[0].id,String(top-24n));assert.equal(page.nextBefore,page.messages[0].id);
 const delta=await readMessagePage('player','ff',{after:'0'},async(statement,params)=>{
  assert.match(statement,/WHERE player_id=\$1 AND game_id=\$2 AND id>\$3::bigint ORDER BY id ASC LIMIT 26/);
  assert.deepEqual(params,['player','ff','0']);return {rows:[...rows].reverse()};
 });
 assert.equal(delta.nextAfter,delta.messages.at(-1).id);
 await assert.rejects(readMessagePage('player','ff',{before:'9223372036854775808'},sql),e=>e.status===400);
 await assert.rejects(readMessagePage('player','ff',{before:'5',after:'0'},sql),e=>e.status===400);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createSessionLifecycle} from '../lib/session-lifecycle.ts';
import {createChatLifecycle} from '../lib/chat-lifecycle.ts';
import type {Entitlement,GameState,Player} from '../lib/contracts.ts';
import type {StreamView} from '../lib/stream.ts';
function deferred<T>(){let resolve!:(value:T)=>void,reject!:(error:unknown)=>void;const promise=new Promise<T>((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject};}
const entitlement:Entitlement={plan:'test',status:'active',active:true,messageLimit:null,messagesUsed:0,features:{chat:true,studio:false,transcription:false}};
const account=(email:string):{player:Player;entitlement:Entitlement}=>({player:{email,admin:false,mode:'local'},entitlement});
const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));

test('logout aborts refresh and stale restoration, and serialized storage cannot resurrect a prior sign-in',async()=>{
 let stored:string|null='alice',accountRequest=0,refreshSignal:AbortSignal|undefined;
 const lateRefresh=deferred<ReturnType<typeof account>>(),lateWrite=deferred<void>(),writeStarted=deferred<void>();
 const lifecycle=createSessionLifecycle({
  config:async()=>true,readToken:async()=>stored,
  writeToken:async token=>{if(token==='bob'){writeStarted.resolve();await lateWrite.promise;}stored=token;},
  deleteToken:async()=>{stored=null;},
  authenticate:async email=>email,
  account:async(token,signal)=>{if(token==='alice'&&++accountRequest===2){refreshSignal=signal;return lateRefresh.promise;}return account(token);},
  revoke:async()=>{},unauthorized:()=>false,
 });
 await lifecycle.start();assert.equal(lifecycle.getSnapshot().player?.email,'alice');
 const epoch=lifecycle.getSnapshot().signal;
 const refresh=lifecycle.refresh();
 await lifecycle.signOut();
 assert.equal(refreshSignal?.aborted,true);assert.equal(epoch.aborted,true);assert.equal(lifecycle.getSnapshot().token,null);assert.equal(stored,null);
 // Even an abort-ignoring network result cannot restore the old account.
 lateRefresh.resolve(account('alice'));await refresh;
 assert.equal(lifecycle.getSnapshot().player,null);
 const signIn=lifecycle.signIn('bob','password');const rejected=assert.rejects(signIn,/cancelled/);
 await writeStarted.promise;
 const logout=lifecycle.signOut();
 assert.equal(lifecycle.getSnapshot().token,null);
 lateWrite.resolve();await Promise.all([logout,rejected]);assert.equal(stored,null);
 await lifecycle.signIn('carol','password');assert.equal(stored,'carol');assert.equal(lifecycle.getSnapshot().player?.email,'carol');
 // A pending startup request is fenced by logout too.
 const restore=deferred<ReturnType<typeof account>>();
 const starting=createSessionLifecycle({config:async()=>true,readToken:async()=>stored,writeToken:async()=>{},deleteToken:async()=>{stored=null;},authenticate:async()=>'',account:async()=>restore.promise,revoke:async()=>{},unauthorized:()=>false});
 const boot=starting.start();await tick();await starting.signOut();restore.resolve(account('carol'));await boot;
 assert.equal(starting.getSnapshot().token,null);assert.equal(stored,null);
});

test('game switch, stop and logout fence both late stream callbacks and post-stream reconciliation',async()=>{
 const session=new AbortController(),oldStream=deferred<string>(),oldRead=deferred<GameState>();
 let onOldChunk:((view:StreamView)=>void)|undefined,oldSignal:AbortSignal|undefined,readSignal:AbortSignal|undefined,reads=0,refreshes=0,ids=0;
 const message=(gameId:string,content:string):GameState=>({gameId,progress:'',messages:[{id:'1',role:'assistant',content}]});
 const frame=(answer:string):StreamView=>({answer,tool:'',done:false,error:''});
 const gameA=createChatLifecycle({
  sessionSignal:session.signal,newId:()=>String(++ids),refresh:async()=>{refreshes++;},
  read:async signal=>{reads++;if(reads===1)return message('a','A history');readSignal=signal;return oldRead.promise;},
  stream:async(_text,requestId,signal,update)=>{assert.equal(requestId,'1');oldSignal=signal;onOldChunk=update;return oldStream.promise;},
 });
 await gameA.activate();const pending=gameA.send('Question A');assert.equal(gameA.getSnapshot().busy,true);
 onOldChunk?.(frame('Old draft'));assert.equal(gameA.getSnapshot().draft,'Old draft');
 oldStream.resolve('Old stream answer');await tick();assert.ok(readSignal);
 gameA.deactivate();
 assert.equal(oldSignal?.aborted,true);assert.equal(readSignal?.aborted,true);assert.equal(gameA.getSnapshot().busy,false);
 // Reconciliation was already started; switch away even if it ignores abort.
 const newStream=deferred<string>();let onNewChunk:((view:StreamView)=>void)|undefined,newSignal:AbortSignal|undefined,newReads=0;
 const gameB=createChatLifecycle({
  sessionSignal:session.signal,newId:()=>String(++ids),refresh:async()=>{refreshes++;},
  read:async()=>message('b',++newReads===1?'B history':'Server-confirmed answer'),
  stream:async(_text,requestId,signal,update)=>{assert.equal(requestId,'2');newSignal=signal;onNewChunk=update;return newStream.promise;},
 });
 await gameB.activate();oldRead.resolve(message('a','Private old answer'));await pending;onOldChunk?.(frame('late draft'));
 assert.deepEqual(gameA.getSnapshot().messages,[]);assert.equal(gameB.getSnapshot().messages[0].content,'B history');assert.equal(refreshes,0);
 const sending=gameB.send('Question B');onNewChunk?.(frame('Unconfirmed draft'));
 await gameB.stop();assert.equal(newSignal?.aborted,true);assert.equal(gameB.getSnapshot().busy,false);assert.equal(gameB.getSnapshot().loaded,true);
 assert.equal(gameB.getSnapshot().draft,'');assert.equal(gameB.getSnapshot().messages[0].content,'Server-confirmed answer');assert.equal(refreshes,1);
 onNewChunk?.(frame('stale draft'));newStream.resolve('wrong draft');await sending;
 assert.equal(gameB.getSnapshot().messages[0].content,'Server-confirmed answer');
 session.abort();assert.equal(gameB.getSnapshot().loaded,false);assert.deepEqual(gameB.getSnapshot().messages,[]);
});

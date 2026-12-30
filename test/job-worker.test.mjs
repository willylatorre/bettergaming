import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createJobWorker} from '../server/job-worker.mjs';
import {createBackgroundReporter,protectBackgroundTask,protectDatabasePool} from '../server/background-safety.mjs';

const job={id:'job-1',kind:'gap',attempts:1,player_id:'player',game_id:'game'};
const result={gap:true,topic:'equipment',reason:'Missing guide'};
const rows=(...rows)=>({rows,rowCount:rows.length});

function fixture({run=async()=>result,owned=true,finish=true,failPersistence=false}={}){
 const calls=[],logs=[],queued=[job],effects=[];
 const query=async(sql,args)=>{
  calls.push({sql,args});
  if(sql.includes('RETURNING *'))return rows(...queued.splice(0,1));
  if(sql.includes("SET status='failed'")&&args?.[0]===job.id&&failPersistence)throw Error('private connection string');
  return rows();
 };
 const transaction=async fn=>{
  const pending=[];
  const value=await fn(async(sql,args)=>{
   calls.push({sql,args});
   if(sql.startsWith('SELECT'))return owned?rows(job):rows();
   if(sql.startsWith('UPDATE jobs'))return finish?rows(job):rows();
   pending.push(args);return rows();
  });
  effects.push(...pending);
  return value;
 };
 const worker=createJobWorker({query,transaction,run,apply:async(sql,claimed,prepared)=>{
  await sql('INSERT side effect',[claimed.id,prepared]);
  return {status:'done',result:prepared};
 },attemptLimit:()=>3,report:message=>logs.push(message)});
 return {worker,calls,logs,queued,effects};
}

test('failure to persist a failed job never rejects the tick or holds its lane',async()=>{
 let runs=0;
 const f=fixture({run:async()=>{if(++runs===1)throw Error('private model input');return result;},failPersistence:true});
 await f.worker('knowledge');
 assert.equal(runs,1);
 assert.equal(f.effects.length,0);
 assert.ok(f.logs.length>0);
 assert.ok(f.logs.every(message=>!message.includes('private')));
 f.queued.push({...job,id:'job-2'});
 await f.worker('knowledge');
 assert.equal(runs,2);
 assert.deepEqual(f.effects,[['job-2',result]]);
 assert.equal(f.calls.filter(c=>c.sql.includes('RETURNING *')).length,2);
});

test('expired or replaced jobs cannot apply side effects; expiration during commit rolls back',async()=>{
 for(const options of [{owned:false},{finish:false}]){
  const f=fixture(options);
  await f.worker('knowledge');
  assert.equal(f.effects.length,0);
  const lock=f.calls.find(c=>c.sql.startsWith('SELECT')&&c.sql.includes('FOR UPDATE'));
  assert.ok(lock.sql.includes("status='running'"));
  assert.ok(lock.sql.includes('attempts=$2'));
  assert.ok(lock.sql.includes("interval '30 minutes'"));
  assert.deepEqual(lock.args,[job.id,job.attempts]);
  if(options.finish===false){
   const finish=f.calls.find(c=>c.sql.startsWith('UPDATE jobs')&&c.sql.includes('result='));
   assert.ok(finish.sql.includes("interval '30 minutes'"));
  }
 }
});

test('recovery marks expired model work failed, without reclaiming paid attempts',async()=>{
 const f=fixture();
 await f.worker('knowledge');
 const recovery=f.calls[0];
 assert.match(recovery.sql,/status='running'/);
 assert.match(recovery.sql,/status='failed'/);
 assert.match(recovery.sql,/interval '30 minutes'/);
 assert.match(recovery.sql,/FOR UPDATE SKIP LOCKED/);
 assert.match(recovery.sql,/kind IN \('gap','ingestion','proposal'\)/);
 assert.deepEqual(recovery.args,['knowledge']);
 assert.match(f.calls[1].sql,/status='queued'/);
});

test('background timer rejections and pool errors are redacted and throttled',async()=>{
 let now=0;
 const messages=[];
 const report=createBackgroundReporter({warn:m=>messages.push(m),now:()=>now});
 const pool=new EventEmitter(), client=new EventEmitter();
 protectDatabasePool(pool,report);
 pool.emit('error',Error('postgres://sensitive'));
 pool.emit('connect',client);
 client.emit('error',Error('postgres://sensitive'));
 await protectBackgroundTask('job timer',()=>{throw Error('secret query');},report);
 await protectBackgroundTask('job timer',async()=>{throw Error('secret response');},report);
 assert.equal(messages.length,2);
 assert.ok(messages.every(m=>!m.includes('secret')&&!m.includes('sensitive')));
 now=60_000;
 pool.emit('error',Error('postgres://sensitive'));
 assert.equal(messages.length,3);
});

test('the real memory and gap result handlers use the provided transaction',async()=>{
 const {applyJobResult}=await import('../server/jobs.mjs');
 const statements=[];
 const sql=async(statement,args)=>{
  statements.push({statement,args});
  if(statement.startsWith('SELECT memory'))return rows({memory_revision:2,memory_reset_message_id:0});
  if(statement.startsWith('SELECT id,content FROM messages'))return rows({id:3,content:'I want to recruit Rain'});
  if(statement.startsWith('SELECT * FROM memory_items'))return rows();
  if(statement.startsWith('UPDATE player_games'))return rows({memory_revision:3});
  return rows();
 };
 const memory={...job,kind:'memory'};
 const memoryOutcome=await applyJobResult(sql,memory,{extraction:{
  playerId:job.player_id,gameId:job.game_id,expectedRevision:2,userMessageId:3,
  operations:[{op:'ADD',kind:'goal',content:'Recruit Rain',evidence:'I want to recruit Rain',sourceMessageId:3}]
 }});
 assert.equal(memoryOutcome.result.saved,true);
 assert.ok(statements.some(({statement,args})=>statement.startsWith('INSERT INTO memory_items')&&args[1]===job.player_id&&args[2]===job.game_id));
 assert.ok(statements.some(({statement})=>statement.startsWith('UPDATE player_games')));
 const gap=await applyJobResult(sql,{...job,payload:{question:'Where can I get equipment?'}},result);
 assert.deepEqual(gap,{status:'done',result});
 assert.ok(statements.some(({statement,args})=>statement.startsWith('INSERT INTO knowledge_gaps')&&args[1]===job.player_id&&args[2]===job.game_id));
});

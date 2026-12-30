import {test} from 'node:test';
import assert from 'node:assert/strict';
import {workerTick} from '../server/jobs.mjs';
import {runBackground} from '../server/background.mjs';
import {db} from '../server/store.mjs';

test('worker recovers after a failed job and failed failure-write, and fences stale effects',async t=>{
 const warnings=[];
 t.mock.method(console,'warn',(...args)=>warnings.push(args.join(' ')));
 const secret='private provider payload TOKEN';
 db.emit('error',Error(secret));
 assert.ok(db.options.connectionTimeoutMillis>0);
 const job={id:'job',kind:'gap',attempts:1,created_at:new Date().toISOString()};
 let next=job,failPersistence=true,failRun=true,lease=job.attempts,valid=true,effects=0,completed=0,claims=0;
 const sql=async(statement,values)=>{
  if(statement.includes("status='running',attempts=attempts+1")){
   claims++;const candidate=next;next=null;return {rows:candidate?[candidate]:[]};
  }
  if(statement.includes("status='failed'")&&statement.includes('WHERE id=')){
   if(failPersistence)throw Error(secret);
   return {rows:[]};
  }
  if(statement.includes("status='failed'")&&statement.includes("status='running'"))return {rows:[]};
  throw Error('Unexpected worker SQL: '+statement);
 };
 const tx=async fn=>fn(async(statement,values)=>{
  if(statement.startsWith('SELECT status,attempts'))return {rows:[{status:'running',attempts:lease,lease_valid:valid}]};
  if(statement.startsWith('UPDATE jobs SET status=')){completed++;return {rows:[],rowCount:1};}
  throw Error('Unexpected completion SQL: '+statement);
 });
 const processJob=async()=>{
  if(failRun)throw Error(secret);
  return async()=>{effects++;return {gap:true};};
 };
 const options={sql,tx,processJob};
 await workerTick('knowledge',options);
 assert.equal(claims,1);
 assert.equal(effects,0);
 assert.ok(warnings.length>=2);
 await runBackground('Timer failed',()=>{throw Error(secret);});
 const count=warnings.length;
 await runBackground('Timer failed',async()=>{throw Error(secret);});
 assert.equal(warnings.length,count);
 assert.ok(warnings.every(w=>!w.includes(secret)));
 // A later eligible claim runs despite both failures; expired attempt may not apply.
 failPersistence=false;failRun=false;next={...job,id:'stale'};lease=2;
 await workerTick('knowledge',options);
 assert.equal(effects,0);assert.equal(completed,0);
 next={...job,id:'expired',attempts:2};valid=false;
 await workerTick('knowledge',options);
 assert.equal(effects,0);assert.equal(completed,0);
 next={...job,id:'fresh',attempts:2};valid=true;
 await workerTick('knowledge',options);
 assert.equal(claims,4);assert.equal(effects,1);assert.equal(completed,1);
});

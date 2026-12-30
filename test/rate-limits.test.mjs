import {test} from 'node:test';
import assert from 'node:assert/strict';
import {clientAddress,networkBucket,rateKey,enforceRate,enforceChatDailyRates,reserveChatLease,releaseChatLease,policy} from '../server/rate-limits.mjs';
const env={APP_SECRET:'test-secret-at-least-32-characters-long'};
test('forwarding headers are untrusted by default and proxy hops are counted from the right',()=>{
 const req={socket:{remoteAddress:'::ffff:10.0.0.1'},headers:{'x-forwarded-for':'1.2.3.4, 8.8.8.8, 10.0.0.2'}};
 assert.equal(clientAddress(req,{}),'10.0.0.1');
 assert.equal(clientAddress(req,{RATE_LIMIT_TRUST_PROXY_HOPS:'1'}),'10.0.0.2');
 assert.equal(clientAddress(req,{RATE_LIMIT_TRUST_PROXY_HOPS:'2'}),'8.8.8.8');
 assert.equal(clientAddress(req,{RATE_LIMIT_TRUST_PROXY_HOPS:'4'}),'10.0.0.1');
 assert.equal(clientAddress({...req,headers:{'x-forwarded-for':'garbage'}},{RATE_LIMIT_TRUST_PROXY_HOPS:'1'}),'10.0.0.1');
});
test('rate limiter uses a keyed subject and atomic bounded update with retry metadata',async()=>{
 const calls=[],sql=async(statement,params)=>{calls.push({statement,params});return {rows:[{hits:1}]};};
 assert.equal(await enforceRate('chat','player-123',{sql,env}),1);
 
 assert.deepEqual(calls[0].params,['chat',rateKey('player-123',env.APP_SECRET),600,15]);
 assert.doesNotMatch(JSON.stringify(calls),/player-123/);
 assert.notEqual(rateKey('player-123',env.APP_SECRET),rateKey('player-456',env.APP_SECRET));
 await assert.rejects(enforceRate('chat','player-123',{sql:async()=>({rows:[]}),env}),e=>e.status===429&&e.retryAfter===600&&e.code==='rate_limit_reached');
 assert.equal(policy('chatDaily',{}).seconds,86400);
});
test('batched daily admission and chat leases retain denial metadata and per-player/global capacity',async()=>{
 const calls=[],sql=async(_statement,params)=>{calls.push(params);return {rows:[{personal:true,overall:true}]};};
 await enforceChatDailyRates('player-123',{sql,env});
 assert.deepEqual(calls[0],[rateKey('player-123',env.APP_SECRET),rateKey('global',env.APP_SECRET),86400,100,86400,500]);
 for(const result of [{personal:false,overall:false},{personal:true,overall:false}])await assert.rejects(enforceChatDailyRates('p',{env,sql:async()=>({rows:[result]})}),e=>e.status===429&&e.retryAfter===86400);
 const leaseCalls=[],run=async fn=>fn(async(statement,params)=>{leaseCalls.push({statement,params});return {rows:[{player:0,global:0,id:params?.[1]}]}});
 const lease=await reserveChatLease('player-123',run,{});
 assert.deepEqual(leaseCalls[1].params,['player-123',lease,1,8]);
 await releaseChatLease(lease,async(_statement,params)=>{assert.deepEqual(params,[lease]);});
 for(const [counts,code] of [[{player:1,global:1},'chat_concurrency'],[{player:0,global:8},'chat_capacity']]){
  await assert.rejects(reserveChatLease('p',async fn=>fn(async()=>({rows:[counts]})),{}),e=>e.status===429&&e.code===code);
 }
});

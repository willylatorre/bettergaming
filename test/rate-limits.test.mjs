import {test} from 'node:test';
import assert from 'node:assert/strict';
import {clientAddress,networkBucket,rateKey,enforceRate,reserveChatLease,releaseChatLease,policy} from '../server/rate-limits.mjs';
const env={APP_SECRET:'test-secret-at-least-32-characters-long'};
test('forwarding headers are untrusted by default and proxy hops are counted from the right',()=>{
 const req={socket:{remoteAddress:'::ffff:10.0.0.1'},headers:{'x-forwarded-for':'1.2.3.4, 8.8.8.8, 10.0.0.2'}};
 assert.equal(clientAddress(req,{}),'10.0.0.1');
 assert.equal(clientAddress(req,{RATE_LIMIT_TRUST_PROXY_HOPS:'1'}),'10.0.0.2');
 assert.equal(clientAddress(req,{RATE_LIMIT_TRUST_PROXY_HOPS:'2'}),'8.8.8.8');
 assert.equal(clientAddress(req,{RATE_LIMIT_TRUST_PROXY_HOPS:'4'}),'10.0.0.1');
 assert.equal(clientAddress({...req,headers:{'x-forwarded-for':'garbage'}},{RATE_LIMIT_TRUST_PROXY_HOPS:'1'}),'10.0.0.1');
});
test('network rate categories protect auth, MCP and public data without throttling health or static assets',()=>{
 assert.equal(networkBucket('/health','GET'),null);
 assert.equal(networkBucket('/assets/main.js','GET'),null);
 assert.equal(networkBucket('/mcp','POST'),'mcpNetwork');
 assert.equal(networkBucket('/api/auth/sign-in/email','POST'),'auth');
 assert.equal(networkBucket('/api/community/games/game/export','GET'),'public');
 assert.equal(networkBucket('/api/community/games/game/proposals','POST'),'network');
});
test('rate limiter uses a keyed subject and atomic bounded update with retry metadata',async()=>{
 const calls=[],sql=async(statement,params)=>{calls.push({statement,params});return {rows:[{hits:1}]};};
 assert.equal(await enforceRate('chat','player-123',{sql,env}),1);
 assert.match(calls[0].statement,/ON CONFLICT/);assert.match(calls[0].statement,/hits<\$4/);
 assert.deepEqual(calls[0].params,['chat',rateKey('player-123',env.APP_SECRET),600,15]);
 assert.doesNotMatch(JSON.stringify(calls),/player-123/);
 assert.notEqual(rateKey('player-123',env.APP_SECRET),rateKey('player-456',env.APP_SECRET));
 await assert.rejects(enforceRate('chat','player-123',{sql:async()=>({rows:[]}),env}),e=>e.status===429&&e.retryAfter===600&&e.code==='rate_limit_reached');
 assert.equal(policy('chatDaily',{}).seconds,86400);
});
test('chat leases gate both replica-wide capacity and per-player concurrency and release only their own id',async()=>{
 const calls=[],run=async fn=>fn(async(statement,params)=>{calls.push({statement,params});return {rows:[{player:0,global:0}]}});
 const lease=await reserveChatLease('player-123',run,{});
 assert.match(calls[0].statement,/pg_advisory_xact_lock/);
 assert.match(calls[1].statement,/expires_at<=now/);
 assert.deepEqual(calls[3].params,[lease,'player-123']);
 await releaseChatLease(lease,async(statement,params)=>{assert.match(statement,/WHERE id=\$1/);assert.deepEqual(params,[lease]);});
 for(const [counts,code] of [[{player:1,global:1},'chat_concurrency'],[{player:0,global:8},'chat_capacity']]){
  await assert.rejects(reserveChatLease('p',async fn=>fn(async()=>({rows:[counts]})),{}),e=>e.status===429&&e.code===code);
 }
});

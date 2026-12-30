import test from 'node:test';
import assert from 'node:assert/strict';
import {requireActiveEntitlement,reserveChat} from '../server/entitlements.mjs';

test('inactive plans and future message caps are rejected server-side', () => {
 assert.throws(() => requireActiveEntitlement({ status: 'revoked', message_limit: null, messages_used: 0 }), error => error.status === 403 && error.code === 'entitlement_inactive');
 assert.throws(() => requireActiveEntitlement({ status: 'expired', message_limit: null, messages_used: 0 }), error => error.status === 403 && error.code === 'entitlement_inactive');
 assert.throws(() => requireActiveEntitlement({ status: 'active', message_limit: 1, messages_used: 1 }), error => error.status === 429 && error.code === 'message_limit_reached');
 assert.equal(requireActiveEntitlement({ status: 'active', message_limit: null, messages_used: 999 }).status, 'active');
 assert.equal(requireActiveEntitlement({ status: 'active', message_limit: 20, messages_used: 19 }).status, 'active');
});

test('hosted chat admission preserves the cap and charges only a new request ID',async()=>{
 const env={DEPLOYMENT_MODE:'hosted'},player={id:'player'},requestId='request';
 function fixture(entitlement,consumed){
  const calls=[];
  const run=fn=>fn(async(_sql,params)=>{calls.push(params);return calls.length===1?{rows:[entitlement]}:{rowCount:consumed?1:0};});
  return {calls,run};
 }
 const active={status:'active',message_limit:2,messages_used:1};
 const ok=fixture(active,true);
 assert.equal(await reserveChat(player,'game',requestId,{env,run:ok.run}),requestId);
 assert.deepEqual(ok.calls,[['player'],['request','player','game']]);
 const duplicate=fixture(active,false);
 await assert.rejects(reserveChat(player,'game',requestId,{env,run:duplicate.run}),e=>e.code==='duplicate_request');
 const exhausted=fixture({...active,messages_used:2},true);
 await assert.rejects(reserveChat(player,'game',requestId,{env,run:exhausted.run}),e=>e.code==='message_limit_reached');
 assert.equal(exhausted.calls.length,1);
 assert.equal(await reserveChat(player,'game',requestId,{env:{DEPLOYMENT_MODE:'self-hosted'},run:()=>assert.fail('No billing query in self-hosted mode')}),null);
});

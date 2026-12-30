import {test} from 'node:test';
import assert from 'node:assert/strict';
import {apiOrigin,chatAllowed,gamePath} from '../lib/contracts.ts';
import {ChatStream} from '../lib/stream.ts';
test('API origin only accepts HTTPS origins, game IDs encode safely',()=>{assert.equal(apiOrigin(),'https://bettergaming.dev');assert.throws(()=>apiOrigin('http://example.com'));assert.throws(()=>apiOrigin('https://example.com/path'));assert.throws(()=>apiOrigin('https://a:b@example.com'));assert.equal(gamePath('a/b'),'/api/community/games/a%2Fb');});
test('entitlement view matches server allowance',()=>{const e={plan:'trial',status:'active',active:true,messageLimit:2,messagesUsed:1,features:{chat:true,studio:false,transcription:false}};assert.equal(chatAllowed(e),true);assert.equal(chatAllowed({...e,messagesUsed:2}),false);assert.equal(chatAllowed(null),false);});
test('stream handles split SSE frames, replaces abandoned attempts, ignores UI actions, and requires finish',()=>{
 const states:unknown[]=[];const stream=new ChatStream(s=>states.push(s));
 stream.push('data: {"type":"text-start","id":"1"}\n\ndata: {"type":"text-delta","id":"1","delta":"Draft"}\n');
 stream.push('\ndata: {"type":"text-end","id":"1"}\n\ndata: {"type":"text-start","id":"2"}\r\n\r\ndata: {"type":"text-delta","id":"2","delta":"Final"}\n\ndata: {"type":"data-ui","data":{"action":"ignore"}}\n\n');
 assert.throws(()=>stream.finish(),/connection ended/);
 stream.push('data: {"type":"finish"}\n\n');assert.equal(stream.finish(),'Final');assert.ok(states.length>1);
});

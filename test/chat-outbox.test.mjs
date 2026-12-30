import {test} from 'node:test';
import assert from 'node:assert/strict';
import {scheduleChatFollowups} from '../server/chat-outbox.mjs';

test('chat follow-up prioritizes memory, respects admission limits and submits only provider sources',async()=>{
 const events=[],event={question:'Private player question',answer:'Private answer',userMessageId:'42',evidence:[],liveEvidence:[{url:'https://example.com/map',text:'Actual provider excerpt for the map.'},{url:'https://example.com/another',text:'Another provider excerpt.'}],sources:[
  {url:'https://example.com/saved',origin:'saved',kind:'web'},
  {url:'https://example.com/map',kind:'web',title:'Map'},
  {url:'https://example.com/another',kind:'web',title:'Another'},
  {url:'https://example.com/rejected',kind:'web',title:'Rejected'}
 ]};
 const result=await scheduleChatFollowups(event,{
  enqueue:async(kind,payload)=>{events.push({kind,payload});if(kind==='gap')throw Object.assign(Error('Queue full'),{status:429});},
  submitSource:async source=>{events.push({kind:'source',payload:{...source}});return source.title==='Rejected'?{status:'rejected'}:{status:'review',created:true};}
 });
 assert.deepEqual(events.map(e=>e.kind),['memory','gap','source','ingestion','source','source']);
 assert.equal(events[0].payload.sourceMessageId,'42');
 assert.deepEqual(result.skipped,['gap']);
 assert.equal(result.sources[1].origin,'pending');assert.equal(result.sources[3].origin,undefined);
 assert.equal(events[3].payload.text,event.liveEvidence[0].text);
 assert.doesNotMatch(JSON.stringify(events.filter(e=>['source','ingestion'].includes(e.kind))),/Private/);
 // Unexpected failures must propagate so dispatch can roll back and retry.
 await assert.rejects(scheduleChatFollowups(event,{enqueue:async()=>{throw Error('database unavailable')},submitSource:async()=>assert.fail('Should not submit')}),/database unavailable/);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
test('AI SDK stream delivers authoritative text and validated generative UI separately',async()=>{
 const {createChatStream}=await import('../server/chat-stream.mjs');
 const stream=createChatStream(async emit=>{
  emit({type:'reset'});
  emit({type:'delta',text:'Interim text'});
  emit({type:'tool',name:'search_knowledge'});
  emit({type:'reset'});
  emit({type:'delta',text:'Final answer'});
  return {content:'Final answer.',ui:[{type:'checklist',title:'Progress',items:['Find item']}],usage:{inputTokens:10,outputTokens:3},liveSources:[{id:'fixture',url:'https://example.com/map',kind:'image'}]};
 });
 const chunks=[];for await(const chunk of stream)chunks.push(chunk);
 assert.ok(chunks.some(c=>c.type==='data-draft'&&c.data.text==='Interim text'));
 assert.ok(chunks.some(c=>c.type==='data-draft'&&c.data.text===''));
 assert.ok(chunks.some(c=>c.type==='data-status'&&c.transient&&c.data.tool==='search_knowledge'));
 assert.equal(chunks.filter(c=>c.type==='text-delta').map(c=>c.delta).join(''),'Final answer.');
 assert.deepEqual(chunks.find(c=>c.type==='data-ui').data.elements['block-1'],{type:'QuestChecklist',props:{title:'Progress',items:['Find item']},children:[]});
 assert.equal(chunks.find(c=>c.type==='data-sources').data[0].url,'https://example.com/map');
 assert.ok(chunks.some(c=>c.type==='finish'));
});

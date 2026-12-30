import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readUIMessageStream} from 'ai';
import {createChatStream,createProseEmitter} from '../server/chat-stream.mjs';
import {chatMessageText} from '../web/workspace.mjs';

test('AI SDK stream replaces tool drafts, hides split UI fences and sends only the authoritative missing suffix',async()=>{
 const deltas=Array.from({length:500},()=> 'abcdefghijklmnopqrst');
 const content=deltas.join('');
 const stream=createChatStream(async emit=>{
  emit({type:'reset'});emit({type:'delta',text:'Interim text'});
  emit({type:'tool',name:'search_knowledge'});emit({type:'reset'});
  const prose=createProseEmitter(text=>emit({type:'delta',text}));
  for(const delta of deltas)prose(delta);
  prose('``');prose('`better');prose('gaming-ui\n{"private":"not prose"}');
  return {content:content+'.',ui:[{type:'checklist',title:'Progress',items:['Find item']}],usage:{inputTokens:10,outputTokens:3},liveSources:[{id:'fixture',url:'https://example.com/map',kind:'image'}]};
 });
 const [raw,decoded]=stream.tee(),chunks=[],messages=[];
 await Promise.all([(async()=>{for await(const chunk of raw)chunks.push(chunk)})(),(async()=>{for await(const message of readUIMessageStream({stream:decoded}))messages.push(message)})()]);
 assert.ok(chunks.some(c=>c.type==='data-status'&&c.transient&&c.data.tool==='search_knowledge'));
 assert.equal(chatMessageText(messages.at(-1)),content+'.');
 assert.equal(chunks.filter(c=>c.type==='text-delta').map(c=>c.delta).join(''),'Interim text'+content+'.');
 const bytes=Buffer.byteLength(chunks.map(c=>'data: '+JSON.stringify(c)+'\n\n').join(''));
 let draft='';const formerBytes=deltas.reduce((sum,delta)=>{draft+=delta;return sum+Buffer.byteLength('data: '+JSON.stringify({type:'data-draft',id:'draft',data:{text:draft}})+'\n\n')},0);
 assert.ok(bytes<formerBytes/20);
 assert.deepEqual(chunks.find(c=>c.type==='data-ui').data.elements['block-1'],{type:'QuestChecklist',props:{title:'Progress',items:['Find item']},children:[]});
 assert.equal(chunks.find(c=>c.type==='data-sources').data[0].url,'https://example.com/map');
 assert.ok(chunks.some(c=>c.type==='finish'));
});
test('a revised final answer replaces rather than concatenates the streamed draft, including after failure',async()=>{
 for(const fail of [false,true]){
  const stream=createChatStream(async emit=>{
   emit({type:'delta',text:'Original answer'});
   if(fail)throw Error('private provider details');
   return {content:'Corrected answer'};
  });
  let latest;const errors=[];
  for await(const message of readUIMessageStream({stream,onError:error=>errors.push(error)}))latest=message;
  assert.equal(chatMessageText(latest),fail?'':'Corrected answer');
  if(fail){assert.equal(errors.length,1);assert.doesNotMatch(errors[0].message,/private/);}
 }
});

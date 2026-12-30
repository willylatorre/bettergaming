import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readUIMessageStream} from 'ai';
import {createChatStream,createProseEmitter} from '../server/chat-stream.mjs';
import {chatMessageText} from '../web/workspace.mjs';
import {chatActivity} from '../web/chat-activity.mjs';

test('AI SDK stream replaces tool drafts, hides split UI fences and sends only the authoritative missing suffix',async()=>{
 const deltas=Array.from({length:500},()=> 'abcdefghijklmnopqrst');
 const content=deltas.join('');
 const stream=createChatStream(async emit=>{
  emit({type:'reset'});emit({type:'delta',text:'Interim text'});
  emit({type:'tool-start',name:'search_knowledge',id:'call-1',query:'private query'});
  emit({type:'tool-start',name:'search_live',id:'call-2',kind:'image'});
  emit({type:'tool-end',id:'call-1',ok:true,count:3,raw:'private document'});
  emit({type:'tool-end',id:'call-2',ok:false,error:'private provider details'});
  emit({type:'reset'});
  const prose=createProseEmitter(text=>emit({type:'delta',text}));
  for(const delta of deltas)prose(delta);
  prose('``');prose('`better');prose('gaming-ui\n{"private":"not prose"}');
  return {content:content+'.',ui:[{type:'checklist',title:'Progress',items:['Find item']}],usage:{inputTokens:10,outputTokens:3},liveSources:[{id:'fixture',url:'https://example.com/map',kind:'image'}]};
 });
 const [raw,decoded]=stream.tee(),chunks=[],messages=[];
 await Promise.all([(async()=>{for await(const chunk of raw)chunks.push(chunk)})(),(async()=>{for await(const message of readUIMessageStream({stream:decoded}))messages.push(message)})()]);
 const toolParts=messages.at(-1).parts.filter(p=>p.type.startsWith('tool-'));
 assert.deepEqual(toolParts.map(p=>[p.type,p.state]),[['tool-search_knowledge','output-available'],['tool-search_live','output-error']]);
 assert.deepEqual(toolParts[0].output,{count:3});assert.deepEqual(toolParts[0].input,{});
 assert.equal(toolParts[1].errorText,'Lookup unavailable.');
 assert.deepEqual(toolParts[1].input,{kind:'image'});
 assert.ok(messages.some(message=>chatActivity(message)==='Searching game knowledge · +1 more…'));
 assert.ok(messages.some(message=>chatActivity(message)==='Finding map images…'));
 assert.equal(chatActivity(messages.at(-1)),'Preparing answer…');
 assert.doesNotMatch(JSON.stringify(chunks),/private query|private document|private provider details|data-status/);
 assert.equal(chunks.filter(c=>c.type==='start-step').length,2);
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
   emit({type:'reset'});emit({type:'delta',text:'Original answer'});
   emit({type:'tool-start',name:'read_document',id:'pending'});
   if(fail)throw Error('private provider details');
   return {content:'Corrected answer'};
  });
  let latest;const errors=[];
  for await(const message of readUIMessageStream({stream,onError:error=>errors.push(error)}))latest=message;
  assert.equal(chatMessageText(latest),fail?'':'Corrected answer');
  assert.equal(latest.parts.find(p=>p.type==='tool-read_document')?.state,'output-error');
  if(fail){assert.equal(errors.length,1);assert.doesNotMatch(errors[0].message,/private/);}
 }
});

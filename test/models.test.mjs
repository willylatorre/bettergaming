import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../server/model.mjs';
import {EventEmitter} from 'node:events';
import {traceRequest,markPerf} from '../server/performance.mjs';

const textModel=(id,parameters,pricing={prompt:'0.00000025',completion:'0.0000008'})=>({id,name:id,architecture:{input_modalities:['text'],output_modalities:['text']},supported_parameters:parameters,pricing});
test('OpenRouter catalog exposes text models, MCP compatibility, and per-million prices',()=>{
 assert.equal(typeof model.normalizeModels,'function');
 const rows=model.normalizeModels([
  textModel('deepseek/example',['tools','tool_choice']),
  textModel('vendor/plain',[]),
  {...textModel('vendor/image',[]),architecture:{input_modalities:['text'],output_modalities:['image']}},
  textModel('openrouter/auto',[],{prompt:'-1',completion:'-1'}),
  textModel('vendor/unknown',[],{prompt:'',completion:'invalid'})
 ]);
 assert.deepEqual(rows.map(r=>r.id),['openrouter/auto','deepseek/example','vendor/plain','vendor/unknown']);
 assert.equal(rows[0].chat,true);assert.equal(rows[0].input,null);assert.equal(rows[0].output,null);
 assert.equal(rows[1].chat,true);assert.equal(rows[1].input,0.25);assert.equal(rows[1].output,0.8);
 assert.equal(rows[2].chat,false);assert.equal(rows[3].input,null);assert.equal(rows[3].output,null);
});
test('one server OpenRouter key is used in both deployment modes',()=>{
 const previousKey=process.env.OPENROUTER_API_KEY,previousMode=process.env.DEPLOYMENT_MODE;
 try{
  process.env.OPENROUTER_API_KEY='server-key';
  for(const mode of ['self-hosted','hosted']){
   process.env.DEPLOYMENT_MODE=mode;
   assert.equal(model.config({key:'player-supplied'}).key,'server-key');
  }
  delete process.env.OPENROUTER_API_KEY;
  process.env.DEPLOYMENT_MODE='hosted';
  assert.equal(model.config({key:'player-supplied'}).key,undefined);
 }finally{
  if(previousKey===undefined)delete process.env.OPENROUTER_API_KEY;else process.env.OPENROUTER_API_KEY=previousKey;
  if(previousMode===undefined)delete process.env.DEPLOYMENT_MODE;else process.env.DEPLOYMENT_MODE=previousMode;
 }
});
test('agent tool adapter scopes real MCP requests to the active game',async()=>{
 const {McpServer}=await import('@modelcontextprotocol/sdk/server/mcp.js');
 const {Client}=await import('@modelcontextprotocol/sdk/client/index.js');
 const {InMemoryTransport}=await import('@modelcontextprotocol/sdk/inMemory.js');
 const {z}=await import('zod');
 const server=new McpServer({name:'test',version:'1'}),client=new Client({name:'test',version:'1'}),[a,b]=InMemoryTransport.createLinkedPair();
 server.registerTool('search_knowledge',{description:'Search',inputSchema:{game:z.string(),query:z.string()}},async args=>({content:[{type:'text',text:JSON.stringify(args)}]}));
 server.registerTool('list_games',{inputSchema:{}},async()=>({content:[]}));
 await server.connect(a);await client.connect(b);
 try{
  assert.equal(typeof model.createAgentTools,'function');
  const events=[],tools=await model.createAgentTools(client,'active-game',ev=>events.push(ev));
  assert.deepEqual(tools.map(t=>t.function.name),['search_knowledge']);
  const result=await tools[0].function.execute({query:'boss',game:'another-game'},{callId:'fixture-call'});
  assert.deepEqual(JSON.parse(result[0].text),{game:'active-game',query:'boss'});
  assert.deepEqual(events,[{type:'tool-start',name:'search_knowledge',id:'fixture-call',topic:'bosses'},{type:'tool-end',id:'fixture-call',ok:true}]);
  const controller=new AbortController();controller.abort();
  await assert.rejects(tools[0].function.execute({query:'boss'},{callId:'aborted-call',signal:controller.signal}),{name:'AbortError'});
  assert.deepEqual(events.slice(-2),[{type:'tool-start',name:'search_knowledge',id:'aborted-call',topic:'bosses'},{type:'tool-end',id:'aborted-call',ok:false}]);
 }finally{await client.close();await server.close();}
});
test('retrieval-first answers use one provider generation while misses, complex requests and unresolved evidence retain the agent',async t=>{
 const prior=process.env.CHAT_PROVIDER_SORT,priorSample=process.env.PERF_SAMPLE_RATE;t.after(()=>{if(prior===undefined)delete process.env.CHAT_PROVIDER_SORT;else process.env.CHAT_PROVIDER_SORT=prior;if(priorSample===undefined)delete process.env.PERF_SAMPLE_RATE;else process.env.PERF_SAMPLE_RATE=priorSample;});
 process.env.PERF_SAMPLE_RATE='1';const logs=[];t.mock.method(console,'info',line=>logs.push(line));let scenario=0;
 const {OpenRouter,HTTPClient}=await import('@openrouter/sdk');
 const {McpServer}=await import('@modelcontextprotocol/sdk/server/mcp.js');
 const {z}=await import('zod');
 const final='This final answer includes a sourced fact.';
 const sourced={path:'systems/visions.md',heading:'Visions',section_index:1,revision:2,markdown:'Visions grant the party a set of learnable abilities. Training a Vision unlocks abilities that a character can use in combat.',section_sources:['https://example.org/visions'],document_sources:[]};
 const partial={...sourced,heading:'Equipment',markdown:'Weapons are found in several places. Check equipment in the menu to see which items are available.'};
 const screenshot='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR2kAAAAASUVORK5CYII=';
 for(const {question,prefetch,rows,providerTool,images=[]} of [
  {question:'What does a Vision do?',prefetch:true,rows:[sourced],providerTool:false},
  {question:'What does a Vision do?',prefetch:true,rows:[partial],providerTool:true},
  {question:'What does a Vision do?',prefetch:true,rows:[sourced],providerTool:true},
  {question:'At chapter 3, how should I prioritize my party?',prefetch:false,rows:[sourced],providerTool:true},
  {question:'Which one should I level next?',prefetch:false,rows:[sourced],providerTool:true},
  {question:'Find a video guide for the chapter 3 dungeon.',prefetch:false,rows:[sourced],providerTool:true},
  {question:'What does a Vision do?',prefetch:false,rows:[sourced],providerTool:true,images:[screenshot]}
 ]){
  const sort=[undefined,'latency','throughput','price','invalid',undefined][scenario++];
  if(sort===undefined)delete process.env.CHAT_PROVIDER_SORT;else process.env.CHAT_PROVIDER_SORT=sort;
  const server=new McpServer({name:'fixture',version:'1'}),lookups=[];
  server.registerTool('search_knowledge',{inputSchema:{game:z.string(),query:z.string()}},async args=>{
   assert.equal(args.game,'active-game');lookups.push(args.query);
   return {content:[{type:'text',text:JSON.stringify(args.query==='boss'?[sourced]:rows)}]};
  });
  const requests=[];
  const call={type:'function_call',id:'fc_1',call_id:'call_1',name:'search_knowledge',arguments:'{"query":"boss"}',status:'completed'};
  const message={type:'message',id:'msg_1',role:'assistant',status:'completed',content:[{type:'output_text',text:final,annotations:[]}]};
  const router=new OpenRouter({apiKey:'test-key',retryConfig:{strategy:'none'},httpClient:new HTTPClient({fetcher:async request=>{
   const payload=await request.json();requests.push(payload);const useTool=providerTool&&requests.length===1;
   const item=useTool?call:message;
   const response={id:'resp_'+requests.length,object:'response',created_at:1,completed_at:2,status:'completed',error:null,incomplete_details:null,instructions:null,model:'vendor/test',output:[item],metadata:{},max_output_tokens:3500,parallel_tool_calls:true,temperature:null,top_p:null,frequency_penalty:null,presence_penalty:null,tool_choice:'auto',tools:[],usage:{input_tokens:10,input_tokens_details:{cached_tokens:4},output_tokens:5,output_tokens_details:{reasoning_tokens:0},total_tokens:15,cost:0.001}};
   const events=[{type:'response.created',response:{...response,status:'in_progress',output:[]}},
    {type:'response.output_item.added',output_index:0,item:{...item,status:'in_progress'}},
    ...(!useTool?[{type:'response.output_text.delta',item_id:'msg_1',output_index:0,content_index:0,delta:final,logprobs:[]}]:[]),
    {type:'response.output_item.done',output_index:0,item},{type:'response.completed',response}];
   return new Response(events.map((event,i)=>'data: '+JSON.stringify({...event,sequence_number:i})+'\n\n').join('')+'data: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
  }})});
  const events=[];
  const res=Object.assign(new EventEmitter(),{statusCode:200,setHeader(){},write(){},end(){this.writableFinished=true;this.emit('finish')}});
  const answer=await traceRequest({method:'POST',url:'/api/games/active-game/chat'},res,async()=>{const value=await model.chat({c:{key:'test',chat:'vendor/test'},game:'active-game',history:[{role:'user',content:question}],mem:{},images,emit:e=>events.push(e),router,knowledgeServer:server});markPerf('persisted');res.end();return value;});
  const confident=prefetch&&rows[0]===sourced;
  assert.equal(requests.length,providerTool?2:1,question);
  assert.equal(requests[0].tool_choice,confident?'auto':'required');
  if(images.length){assert.equal(requests[0].model,process.env.CHAT_VISION_MODEL||'google/gemini-3-flash-preview');assert.ok(requests[0].input.some(item=>Array.isArray(item.content)&&item.content.some(part=>part.type==='input_image'&&part.image_url===screenshot)));}
  assert.ok(requests[0].instructions.includes('Current game: active-game.'));
  assert.ok(requests[0].instructions.indexOf('Available leaf components')<requests[0].instructions.indexOf('Current game: active-game.'));
  for(const request of requests){assert.equal(request.provider?.sort,['latency','throughput','price'].includes(sort)?sort:undefined);assert.equal(request.max_output_tokens,3500);}
  assert.deepEqual(lookups,[...(prefetch?['Vision']:[]),...(providerTool?['boss']:[])]);
  assert.equal(JSON.stringify(requests[0].input).includes('Server-prefetched MCP evidence'),confident);
  if(confident)assert.ok(JSON.stringify(requests[0].input).includes(sourced.section_sources[0]));
  if(providerTool){assert.equal(requests[1].tool_choice,'auto');assert.ok(requests[1].input.some(i=>i.type==='function_call_output'));assert.ok(events.some(e=>e.type==='tool-end'&&e.id==='call_1'&&e.ok));}
  assert.equal(answer.content,final);assert.equal(answer.usage.modelCalls,requests.length);assert.equal(answer.usage.cachedTokens,4*requests.length);assert.equal(answer.usage.cost,.001*requests.length);
  const trace=JSON.parse(logs.at(-1).slice('BG_PERF '.length));assert.equal(trace.costUsd,answer.usage.cost);assert.equal(trace.costReportedCalls,requests.length);assert.equal(trace.uiResult,'none');assert.equal(trace.cachedTokens,answer.usage.cachedTokens);
  assert.equal(answer.evidence[0]?.path,sourced.path);
  assert.ok(events.some(e=>e.type==='delta'));
 }
});

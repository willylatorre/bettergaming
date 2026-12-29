import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../server/model.mjs';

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
test('automatic routing remains selectable when omitted from catalog',()=>{
 assert.equal(typeof model.normalizeModels,'function');
 assert.deepEqual(model.normalizeModels([]).map(r=>r.id),['openrouter/auto']);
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
test('Flash 1214 is the default and saved model choices apply only in self-hosted mode',()=>{
 const previousChat=process.env.CHAT_MODEL,previousProcessing=process.env.PROCESSING_MODEL,previousMode=process.env.DEPLOYMENT_MODE;
 delete process.env.CHAT_MODEL;delete process.env.PROCESSING_MODEL;process.env.DEPLOYMENT_MODE='self-hosted';
 try{
  const defaultConfig=model.config({});
  assert.equal(defaultConfig.chat,'deepseek/deepseek-v4.1-flash-1214');
  assert.equal(defaultConfig.processing,'deepseek/deepseek-v4.1-flash-1214');
  process.env.CHAT_MODEL='openrouter/auto';
  process.env.PROCESSING_MODEL='deepseek/deepseek-v3.2';
  assert.equal(model.config({}).chat,'openrouter/auto');
  assert.equal(model.config({}).processing,'deepseek/deepseek-v3.2');
  assert.equal(model.config({chat_model:'vendor/chat',processing_model:'vendor/processing'}).chat,'vendor/chat');
  assert.equal(model.config({chat_model:'vendor/chat',processing_model:'vendor/processing'}).processing,'vendor/processing');
  process.env.DEPLOYMENT_MODE='hosted';
  assert.equal(model.config({chat_model:'vendor/chat',processing_model:'vendor/processing'}).chat,'openrouter/auto');
  assert.equal(model.config({chat_model:'vendor/chat',processing_model:'vendor/processing'}).processing,'deepseek/deepseek-v3.2');
 }finally{
  if(previousChat===undefined)delete process.env.CHAT_MODEL;else process.env.CHAT_MODEL=previousChat;
  if(previousProcessing===undefined)delete process.env.PROCESSING_MODEL;else process.env.PROCESSING_MODEL=previousProcessing;
  if(previousMode===undefined)delete process.env.DEPLOYMENT_MODE;else process.env.DEPLOYMENT_MODE=previousMode;
 }
});
test('SDK camelCase model metadata supports tool-enabled Responses models',()=>{
 const row={id:'vendor/sdk',name:'SDK',architecture:{inputModalities:['text'],outputModalities:['text']},supportedParameters:['tools','tool_choice'],endpoints:['/api/v1/responses'],pricing:{prompt:'0.000001',completion:'0.000002'}};
 assert.deepEqual(model.normalizeModels([row]).at(-1),{id:'vendor/sdk',name:'SDK',chat:true,input:1,output:2});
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
  const result=await tools[0].function.execute({query:'boss',game:'another-game'});
  assert.deepEqual(JSON.parse(result[0].text),{game:'active-game',query:'boss'});
  assert.deepEqual(events,[{type:'tool',name:'search_knowledge'}]);
 }finally{await client.close();await server.close();}
});
test('OpenRouter Agent SDK executes an MCP lookup and streams the final answer',async()=>{
 const {OpenRouter,HTTPClient}=await import('@openrouter/sdk');
 const {McpServer}=await import('@modelcontextprotocol/sdk/server/mcp.js');
 const {z}=await import('zod');
 const server=new McpServer({name:'fixture',version:'1'});
 let searched=false;
 server.registerTool('search_knowledge',{inputSchema:{game:z.string(),query:z.string()}},async args=>{
  assert.equal(args.game,'active-game');searched=true;return {content:[{type:'text',text:'A sourced fact'}]};
 });
 const requests=[];
 const call={type:'function_call',id:'fc_1',call_id:'call_1',name:'search_knowledge',arguments:'{"query":"boss"}',status:'completed'};
 const final='This final answer includes a sourced fact.';
 const message={type:'message',id:'msg_1',role:'assistant',status:'completed',content:[{type:'output_text',text:final,annotations:[]}]};
 const router=new OpenRouter({apiKey:'test-key',retryConfig:{strategy:'none'},httpClient:new HTTPClient({fetcher:async request=>{
  const payload=await request.json();requests.push(payload);const first=requests.length===1;
  const item=first?call:message;
  const response={id:'resp_'+requests.length,object:'response',created_at:1,completed_at:2,status:'completed',error:null,incomplete_details:null,instructions:null,model:'vendor/test',output:[item],metadata:{},max_output_tokens:3500,parallel_tool_calls:true,temperature:null,top_p:null,frequency_penalty:null,presence_penalty:null,tool_choice:'auto',tools:[],usage:{input_tokens:10,input_tokens_details:{cached_tokens:0},output_tokens:5,output_tokens_details:{reasoning_tokens:0},total_tokens:15,cost:0.001}};
  const events=[{type:'response.created',response:{...response,status:'in_progress',output:[]}},
   {type:'response.output_item.added',output_index:0,item:{...item,status:'in_progress'}},
   ...(!first?[{type:'response.output_text.delta',item_id:'msg_1',output_index:0,content_index:0,delta:final,logprobs:[]}]:[]),
   {type:'response.output_item.done',output_index:0,item},{type:'response.completed',response}];
  return new Response(events.map((event,i)=>'data: '+JSON.stringify({...event,sequence_number:i})+'\n\n').join('')+'data: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
 }})});
 const events=[];
 const answer=await model.chat({c:{key:'test',chat:'vendor/test'},game:'active-game',history:[{role:'user',content:'Help'}],mem:{},emit:e=>events.push(e),router,knowledgeServer:server});
 assert.equal(searched,true);assert.equal(requests.length,2);assert.equal(requests[0].tool_choice,'required');
 assert.equal(requests[1].tool_choice,'auto');assert.ok(requests[1].input.some(i=>i.type==='function_call_output'));
 assert.equal(answer.content,final);assert.equal(answer.usage.modelCalls,2);
 assert.ok(events.some(e=>e.type==='tool'&&e.name==='search_knowledge'));
 assert.ok(events.some(e=>e.type==='delta'));
});

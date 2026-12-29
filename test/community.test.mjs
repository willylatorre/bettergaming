import {test} from 'node:test';
import assert from 'node:assert/strict';
import {visibleTo,needsReview,logoSchema,linkSchema} from '../server/community.mjs';
import {createKnowledgeServer} from '../server/knowledge.mjs';
import {searchLive,hubMatches} from '../server/live.mjs';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';

test('game scopes isolate local and pending community libraries',()=>{
 const local={scope:'local',publication:'published',owner_id:'alice'};
 const pending={scope:'community',publication:'pending',owner_id:'alice'};
 const published={scope:'community',publication:'published',owner_id:null};
 assert.equal(visibleTo(local,'alice'),true);assert.equal(visibleTo(local,'bob'),false);
 assert.equal(visibleTo(pending,'alice'),true);assert.equal(visibleTo(pending,'bob'),false);
 assert.equal(visibleTo(published,null),true);assert.equal(visibleTo({...pending,publication:'rejected'},'alice'),false);
 assert.equal(needsReview(local),false);assert.equal(needsReview(published),true);
 assert.equal(logoSchema.safeParse('data:image/svg+xml;base64,PHN2Zz4=').success,false);
 assert.equal(linkSchema.safeParse({title:'Bad',url:'javascript:alert(1)'}).success,false);
});
test('MCP rejects private games for a different principal before querying documents, sources or hubs',async()=>{
 const calls=[],server=createKnowledgeServer('bob',async(sql,params)=>{calls.push({sql,params});return {rows:[]}}),client=new Client({name:'test',version:'1'}),[a,b]=InMemoryTransport.createLinkedPair();
 await server.connect(a);await client.connect(b);
 try{
  for(const [name,args] of [['search_knowledge',{query:'secret'}],['read_document',{path:'secret.md'}],['search_sources',{query:'secret'}],['list_knowledge_hubs',{}]]){
   const response=await client.callTool({name,arguments:{game:'private-game',...args}});assert.deepEqual(JSON.parse(response.content[0].text),{error:'Game not found'});
  }
  assert.equal(calls.length,4);assert.ok(calls.every(c=>c.params[0]==='bob'&&c.params[1]==='private-game'&&c.sql.includes('g.owner_id=$1')));
 }finally{await client.close();await server.close()}
});
test('KnowledgeHub search is domain restricted and rejects citations outside the selected section',async()=>{
 const requests=[],router={chat:{send:async r=>{requests.push(r);return {choices:[{message:{content:'Evidence',annotations:[
  {type:'url_citation',urlCitation:{url:'https://guides.example/game/bosses',title:'Bosses',content:'An actual provider excerpt for this guide.'}},
  {type:'url_citation',urlCitation:{url:'https://guides.example/other-game',title:'Other game'}},
  {type:'url_citation',urlCitation:{url:'https://guides.example.evil/game',title:'Fake'}}
 ]}}]}}}};
 const result=await searchLive({router,model:'test/model',game:'Game',query:'boss',kind:'web',hubs:[{url:'https://guides.example/game/'}]});
 assert.deepEqual(requests[0].chatRequest.tools[0].parameters.allowedDomains,['guides.example']);
 assert.equal(result.sources.length,1);assert.equal(result.sources[0].title,'Bosses');assert.equal(result.evidence.length,1);
 assert.equal(hubMatches('https://guides.example/game/','https://guides.example/game2'),false);
});

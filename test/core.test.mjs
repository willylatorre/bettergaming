import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rankDocuments,documentPathSchema,createKnowledgeServer} from '../server/knowledge.mjs';
import {splitAnswer,parseUi} from '../server/ui.mjs';
import {encrypt,decrypt,tokenEqual} from '../server/security.mjs';
import {sseEvents} from '../server/model.mjs';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
test('document retrieval prioritizes exact topic and rejects unsafe paths',()=>{
 const ranked=rankDocuments([{path:'bosses/dragon.md',markdown:'boss'},{path:'visions/firion.md',markdown:'Firion is a vision'}],'Firion vision');
 assert.equal(ranked[0].path,'visions/firion.md');assert.equal(documentPathSchema.safeParse('../secrets.md').success,false);assert.equal(documentPathSchema.safeParse('/index.md').success,false);assert.equal(documentPathSchema.safeParse('index.md').success,true);
});
test('UI catalog validates supported blocks and rejects arbitrary components',()=>{
 const good=[{type:'checklist',title:'Progress',items:['Recruit character']}];assert.deepEqual(parseUi(JSON.stringify(good)),good);assert.deepEqual(parseUi('[{"type":"script"}]'),[]);
 const parsed=splitAnswer('Answer\n```bettergaming-ui\n'+JSON.stringify(good)+'\n```');assert.equal(parsed.content,'Answer');assert.deepEqual(parsed.ui,good);
});
test('API keys encrypted and tamper detection works',()=>{process.env.APP_SECRET='test-secret-at-least-thirty-two-characters';const c=encrypt('test-value');assert.notEqual(c,'test-value');assert.equal(decrypt(c),'test-value');assert.throws(()=>decrypt(c.slice(0,-4)+'AAAA'));assert.equal(tokenEqual('same','same'),true);assert.equal(tokenEqual('x','y'),false)});
test('SSE parser handles split events',async()=>{const stream=new ReadableStream({start(c){for(const s of ['data: {"a":','1}\n\n','data: {"b":2}\n\n','data: [DONE]\n\n'])c.enqueue(new TextEncoder().encode(s));c.close()}});const events=[];for await(const e of sseEvents(stream))events.push(e);assert.deepEqual(events,[{a:1},{b:2}]);});
test('chat and remote MCP share the real SDK tool catalog',async()=>{const server=createKnowledgeServer(),client=new Client({name:'test',version:'1.0.0'});const [a,b]=InMemoryTransport.createLinkedPair();await server.connect(a);await client.connect(b);try{const {tools}=await client.listTools();assert.deepEqual(tools.map(t=>t.name),['list_games','search_knowledge','read_document']);assert.ok(tools[1].inputSchema.properties.query);}finally{await client.close();await server.close();}});

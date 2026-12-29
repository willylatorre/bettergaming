import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rankDocuments,documentPathSchema,createKnowledgeServer} from '../server/knowledge.mjs';
import {splitAnswer,parseUi} from '../server/ui.mjs';
import {encrypt,decrypt,tokenEqual} from '../server/security.mjs';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
test('document retrieval prioritizes exact topic and rejects unsafe paths',()=>{
 const ranked=rankDocuments([{path:'bosses/dragon.md',markdown:'boss'},{path:'visions/firion.md',markdown:'Firion is a vision'}],'Firion vision');
 assert.equal(ranked[0].path,'visions/firion.md');assert.equal(documentPathSchema.safeParse('../secrets.md').success,false);assert.equal(documentPathSchema.safeParse('/index.md').success,false);assert.equal(documentPathSchema.safeParse('index.md').success,true);
});
test('UI catalog validates supported blocks and rejects arbitrary components',()=>{
 const good=[{type:'checklist',title:'Progress',items:['Recruit character']}];assert.equal(parseUi(JSON.stringify(good)).elements['block-1'].type,'QuestChecklist');assert.equal(parseUi('[{"type":"script"}]'),null);
 const parsed=splitAnswer('Answer\n```bettergaming-ui\n'+JSON.stringify(good)+'\n```');assert.equal(parsed.content,'Answer');assert.equal(parsed.ui.elements['block-1'].type,'QuestChecklist');
});
test('API keys encrypted and tamper detection works',()=>{process.env.APP_SECRET='test-secret-at-least-thirty-two-characters';const c=encrypt('test-value');assert.notEqual(c,'test-value');assert.equal(decrypt(c),'test-value');assert.throws(()=>decrypt(c.slice(0,-4)+'AAAA'));assert.equal(tokenEqual('same','same'),true);assert.equal(tokenEqual('x','y'),false)});
test('chat and remote MCP share the real SDK tool catalog',async()=>{const server=createKnowledgeServer(),client=new Client({name:'test',version:'1.0.0'});const [a,b]=InMemoryTransport.createLinkedPair();await server.connect(a);await client.connect(b);try{const {tools}=await client.listTools();assert.deepEqual(tools.map(t=>t.name),['list_games','get_game_info','list_documents','search_knowledge','read_document','search_sources','list_knowledge_hubs']);assert.ok(tools.find(t=>t.name==='search_knowledge').inputSchema.properties.query);assert.ok(tools.find(t=>t.name==='get_game_info').inputSchema.properties.game);}finally{await client.close();await server.close();}});

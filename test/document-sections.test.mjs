import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chunkMarkdown,SECTION_MAX_CHARS,replaceDocumentSections} from '../server/document-sections.mjs';
import {createKnowledgeServer,knowledgeCache} from '../server/knowledge.mjs';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {budgetHistory,budgetMemory} from '../server/model.mjs';

test('long imported guide preserves buried evidence, nested headings, source scope and exact line ranges',async()=>{
 const text='# Walkthrough\n'+('Early game details. '.repeat(90)+'\n\n').repeat(9)+'## Late game\n```md\n# Not a heading\n```\n### Hidden boss\nUse the crystal key. [Guide](https://example.org/boss)\n\n## Sources\nhttps://example.org/full\n';
 const rows=chunkMarkdown(text);
 const boss=rows.find(row=>row.heading.endsWith('Hidden boss'));
 assert.ok(text.indexOf('Use the crystal key')>10000);
 assert.match(boss.markdown,/Use the crystal key/);
 assert.equal(boss.heading,'Walkthrough > Late game > Hidden boss');
 assert.deepEqual(boss.section_sources,['https://example.org/boss']);
 assert.ok(boss.document_sources.includes('https://example.org/full'));
 assert.ok(!rows.some(row=>row.heading.includes('Not a heading')));
 assert.ok(rows.every(row=>row.markdown.length<=SECTION_MAX_CHARS));
 assert.equal(rows.map(row=>row.markdown).join(''),text);
 assert.equal(text.split('\n')[boss.start_line-1],'### Hidden boss');
 assert.ok(boss.end_line>=boss.start_line);
 const calls=[];
 await replaceDocumentSections(async(statement,params)=>{calls.push({statement,params});},'game','guide.md',5,text);
 assert.match(calls[0].statement,/DELETE FROM document_sections/);
 assert.deepEqual(calls[1].params.slice(0,3),['game','guide.md',5]);
 assert.deepEqual(JSON.parse(calls[1].params[3]),rows);
});

test('MCP retrieval caches normalized queries but refreshes after a document revision and rechecks visibility',async()=>{
 let version=1,visible=true,searches=0;
 const sql=async(statement,params)=>{
  if(statement.includes('SELECT g.*'))return {rows:visible?[{knowledge_revision:version}]:[]};
  assert.match(statement,/FROM document_sections/);
  assert.deepEqual(params,['retrieval-test',['crystal','key'],"'crystal':* | 'key':*"]);
  searches++;
  return {rows:[{path:'guide.md',revision:version,section_index:2,markdown:'Crystal key '+version}]};
 };
 const server=createKnowledgeServer('player',sql),client=new Client({name:'test',version:'1'}),[a,b]=InMemoryTransport.createLinkedPair();
 await server.connect(a);await client.connect(b);
 const retrieve=async(query)=>JSON.parse((await client.callTool({name:'search_knowledge',arguments:{game:'retrieval-test',query}})).content[0].text);
 try{
  assert.equal((await retrieve('crystal key'))[0].revision,1);
  assert.equal((await retrieve('Crystal Key'))[0].revision,1);
  assert.equal(searches,1);
  version=2;
  assert.equal((await retrieve('crystal key'))[0].revision,2);
  assert.equal(searches,2);
  visible=false;
  assert.deepEqual(await retrieve('crystal key'),{error:'Game not found'});
  assert.equal(searches,2);
 }finally{await client.close();await server.close();knowledgeCache.invalidateGame('retrieval-test');}
});

test('context budget preserves the question, complete recent turns, progress and user-edited facts',()=>{
 const history=[{role:'user',content:'old'.repeat(100)},{role:'assistant',content:'old response'},{role:'user',content:'recent'},{role:'assistant',content:'response'},{role:'user',content:'current question'}];
 assert.deepEqual(budgetHistory(history,40),history.slice(2));
 const mem={progress:'Chapter 3',items:[{kind:'preference',content:'no spoilers',edited_by:'user'},{kind:'goal',content:'x'.repeat(200),edited_by:'model'}]};
 assert.deepEqual(budgetMemory(mem,150),{progress:mem.progress,items:[mem.items[0]]});
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {memorySearchQuery,memoryRetrievalLimits,boundMemoryContext,MEMORY_CANDIDATES_SQL} from '../server/memory-retrieval.mjs';
import {loadChatContext} from '../server/memory-items.mjs';

test('literal multilingual terms are deduplicated, capped and never interpreted as query operators',()=>{
 assert.equal(memorySearchQuery('What should I do with Fina and Fina, or Rain?'), 'fina OR rain');
 assert.equal(memorySearchQuery('雨 魔法 "Épée" -- DROP; 123'), '魔法 OR épée OR drop OR 123');
 assert.equal(memorySearchQuery('what is it?'), '');
 assert.equal(memorySearchQuery(Array.from({length:100},(_,i)=>'word'+i).join(' ')).split(' OR ').length,20);
 assert.deepEqual(memoryRetrievalLimits({MEMORY_CONTEXT_MAX_ITEMS:'0',MEMORY_CONTEXT_MAX_CHARS:'99999999'}),{maxItems:24,maxChars:16000,recentItems:8});
 assert.deepEqual(memoryRetrievalLimits({MEMORY_CONTEXT_MAX_ITEMS:'4',MEMORY_CONTEXT_MAX_CHARS:'512'}),{maxItems:4,maxChars:512,recentItems:4});
});

test('retrieval uses separately capped scoped pools, indexed relevance, stable ties and deduplication',async()=>{
 const index=await readFile(new URL('../server/schema.sql',import.meta.url),'utf8');
 const scope="player_id=$1 AND game_id=$2 AND status='active'";
 assert.equal(MEMORY_CANDIDATES_SQL.split(scope).length-1,3);
 assert.equal(MEMORY_CANDIDATES_SQL.split('LIMIT $4').length-1,3);
 assert.match(MEMORY_CANDIDATES_SQL,/CASE WHEN kind='progress' THEN 0 ELSE 1 END/);
 assert.match(MEMORY_CANDIDATES_SQL,/row_number\(\) OVER \(ORDER BY updated_at DESC,id\)<=\$5 THEN 2 ELSE 4/);
 assert.match(MEMORY_CANDIDATES_SQL,/3 AS tier,\s+ts_rank/);
 assert.match(MEMORY_CANDIDATES_SQL,/ORDER BY relevance DESC,updated_at DESC,id/);
 assert.match(MEMORY_CANDIDATES_SQL,/DISTINCT ON \(id\)/);
 const expression="to_tsvector('simple'::regconfig,content || ' ' || coalesce(evidence,''))";
 assert.ok(index.includes('USING GIN('+expression+') WHERE status=\'active\''));
 assert.ok(MEMORY_CANDIDATES_SQL.includes(expression+' @@ terms'));
});

test('ordered candidates preserve current progress, user facts, recent facts and older matches within both limits',async()=>{
 const item=(content,edited_by='extractor',status='active')=>({kind:'goal',content,edited_by,status});
 const candidates=[item('Manual build choice','user'),item('Recent quest'),item('Oversized '+ 'x'.repeat(2000)),item('Older Fina vision goal'),item('Hidden superseded','extractor','superseded'),item('Unrelated fallback'),...Array.from({length:1000},(_,i)=>item('Other '+i))];
 const limits={maxItems:3,maxChars:512,recentItems:3};
 const context=await loadChatContext('player-a','game-a','What about Fina?',async(statement,args)=>{
  assert.deepEqual(args,['player-a','game-a','about OR fina',3,3]);
  assert.ok(statement.includes('ORDER BY mi.tier,mi.relevance DESC,mi.updated_at DESC,mi.id'));
  return {rows:[{progress:'Chapter 3',history:[],hubs:[],items:candidates}]};
 },limits);
 assert.equal(context.mem.progress,'Chapter 3');
 assert.deepEqual(context.mem.items.map(x=>x.content),['Manual build choice','Recent quest','Older Fina vision goal']);
 assert.ok(JSON.stringify(context.mem).length<=512);
});

test('the serialized context never exceeds the character budget, including escaped and multibyte progress',()=>{
 for(const progress of ['"\\\n'.repeat(10000),'😀'.repeat(10000),'Chapter 3']){
  const context=boundMemoryContext({progress,items:[{kind:'goal',content:'foo',edited_by:'user'}]},{maxItems:2,maxChars:512});
  assert.ok(JSON.stringify(context).length<=512);
  assert.ok(context.progress.length);
  if(progress.length<512)assert.equal(context.progress,progress);
  else assert.ok(context.progress.endsWith('…'));
 }
 assert.deepEqual(boundMemoryContext({progress:'',items:[]}),{progress:'',items:[]});
});

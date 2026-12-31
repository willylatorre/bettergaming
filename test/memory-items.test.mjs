import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  parseMemoryExtraction,
  evidenceTraceable,
  planMemoryOperations,
  renderMemorySummary,
  buildMemoryContext,
  memoryWasReset,
  loadChatContext,
  listMemoryItems,
  MEMORY_PAGE_SIZE,
  extractionMemory,
  applyMemoryExtraction,
} from '../server/memory-items.mjs';

const activeProgress = {
  id: '11111111-1111-4111-8111-111111111111',
  kind: 'progress',
  content: 'Chapter 2',
  status: 'active',
  edited_by: 'extractor',
};
const activeGoal = {
  id: '22222222-2222-4222-8222-222222222222',
  kind: 'goal',
  content: 'Recruit Rain',
  status: 'active',
  edited_by: 'extractor',
};
const userPreference = {
  id: '33333333-3333-4333-8333-333333333333',
  kind: 'preference',
  content: 'Prefer magic builds',
  status: 'active',
  edited_by: 'user',
};

test('memory extraction JSON is parsed and fenced output is accepted', () => {
  const operations = parseMemoryExtraction('```json\n{"operations":[{"op":"add","kind":"goal","content":"Find the next tablet","evidence":"I want to find the next tablet","source_message_id":42}]}\n```');
  assert.deepEqual(operations, [{op: 'ADD', kind: 'goal', content: 'Find the next tablet', evidence: 'I want to find the next tablet', targetId: undefined, sourceMessageId: 42}]);
  assert.throws(() => parseMemoryExtraction('{"operations":[{"op":"DELETE","kind":"goal","content":"x","evidence":"x"}]}'));
});

test('evidence must quote the user message, never the assistant answer', () => {
  assert.equal(evidenceTraceable('I finished chapter 3', 'Today I finished chapter 3 and moved on.'), true);
  assert.equal(evidenceTraceable('You finished chapter 3', 'I asked about gear.'), false);
});

test('progress updates supersede the active progress item and link history', () => {
  assert.deepEqual(planMemoryOperations({
    operations: [{op: 'ADD', kind: 'progress', content: 'Chapter 3', evidence: 'I reached chapter 3', source_message_id: 7}],
    items: [activeProgress],
    userMessage: 'I reached chapter 3 last night.',
    sourceMessageId: 7,
  }), [{type: 'supersede', target_id: activeProgress.id, kind: 'progress', content: 'Chapter 3', evidence: 'I reached chapter 3', source_message_id: 7}]);
});

test('operations validate targets, source scope and user-edit precedence', () => {
  const plan = (operations, userMessage = 'I want to recruit Rain and I reached chapter 3.') => planMemoryOperations({
    operations,
    items: [activeProgress, activeGoal, userPreference],
    userMessage,
    sourceMessageId: 7,
  });
  assert.deepEqual(plan([{op: 'ADD', kind: 'goal', content: 'Recruit Rain', evidence: 'I want to recruit Rain', source_message_id: 7}])[0].type, 'insert');
  assert.equal(plan([{op: 'UPDATE', kind: 'goal', content: 'Recruit Rain quickly', evidence: 'I want to recruit Rain', target_id: activeGoal.id}])[0].type, 'update');
  assert.equal(plan([{op: 'SUPERSEDE', kind: 'goal', content: 'Recruit Rain next', evidence: 'I want to recruit Rain', target_id: activeGoal.id}])[0].type, 'supersede');
  assert.deepEqual(plan([{op: 'NOOP'}]), []);
  assert.throws(() => plan([{op: 'ADD', kind: 'goal', content: 'Recruit Rain', evidence: 'You should recruit Rain'}]), /quote the user message/);
  assert.throws(() => plan([{op: 'ADD', kind: 'goal', content: 'Recruit Rain', evidence: 'I want to recruit Rain', source_message_id: 99}]), /source message/);
  assert.throws(() => plan([{op: 'UPDATE', kind: 'preference', content: 'Prefer physical builds', evidence: 'I want to recruit Rain', target_id: userPreference.id}]), /User-edited memory/);
  assert.throws(() => plan([{op: 'UPDATE', kind: 'goal', content: 'Recruit Rain', evidence: 'I want to recruit Rain', target_id: '44444444-4444-4444-8444-444444444444'}]), /not active/);
  assert.throws(() => plan([{op: 'UPDATE', kind: 'goal', content: 'Recruit Rain', evidence: 'I want to recruit Rain'}]), /target item/);
});

test('user-edited progress cannot be overwritten by extraction', () => {
  const userProgress = {...activeProgress, edited_by: 'user'};
  assert.throws(() => planMemoryOperations({
    operations: [{op: 'ADD', kind: 'progress', content: 'Chapter 4', evidence: 'I reached chapter 4'}],
    items: [userProgress],
    userMessage: 'I reached chapter 4',
    sourceMessageId: 7,
  }), /User-edited progress/);
});

test('memory summaries and chat context include only active items with provenance', () => {
  const items = [
    activeProgress,
    activeGoal,
    {...userPreference, status: 'superseded', superseded_by: activeGoal.id},
  ];
  assert.equal(renderMemorySummary(items), '- [progress] Chapter 2\n- [goal] Recruit Rain');
  const context = buildMemoryContext({progress: 'Chapter 2', items});
  assert.deepEqual(context, {
    progress: 'Chapter 2',
    items: [
      {kind: 'progress', content: 'Chapter 2', edited_by: 'extractor'},
      {kind: 'goal', content: 'Recruit Rain', edited_by: 'extractor'},
    ],
  });
});

test('memory reset cutoff and scoped context preserve UI-only answers without superseded memory',async()=>{
 assert.equal(memoryWasReset('9007199254740993','9007199254740992'),true);
 assert.equal(memoryWasReset('9007199254740993','9007199254740994'),false);
 const ui={root:'card',elements:{card:{type:'FactCard',props:{title:'Quest'},children:[]}}};
 let calls=0;
 const context=await loadChatContext('player','game','New question',async(_sql,args)=>{
  calls++;assert.deepEqual(args,['player','game','new OR question',24,8]);
  return {rows:[{progress:'Chapter 2',history:[{role:'user',content:'New question'},{role:'assistant',content:'',ui}],items:[{kind:'goal',content:'Recruit Rain',status:'active',edited_by:'user'},{kind:'goal',content:'Old goal',status:'superseded'}],hubs:[{url:'https://example.com',title:'Guide'}]}]};
 },{maxItems:24,maxChars:16000,recentItems:8});
 assert.equal(calls,1);assert.deepEqual(context.history.map(m=>m.role),['user','assistant']);
 assert.equal(context.history[1].content,JSON.stringify(ui));
 assert.deepEqual(context.mem.items,[{kind:'goal',content:'Recruit Rain',edited_by:'user'}]);
 assert.equal(context.hubs[0].url,'https://example.com');
 await assert.rejects(loadChatContext('player','other','question',async()=>({rows:[]})),e=>e.status===404);
});

test('memory pages use precise scoped cursors and refuse to mix revisions after history changes',async()=>{
 const make=(i)=>({id:'11111111-1111-4111-8111-'+String(i).padStart(12,'0'),created_at:'2026-12-30T12:00:00.123456Z',kind:'goal',status:'superseded',content:'quest '+i,source_message_id:'9007199254740993'});
 const rows=Array.from({length:MEMORY_PAGE_SIZE+1},(_,i)=>make(100-i));
 const calls=[];
 const sql=async(statement,args)=>{
  calls.push(args);
  assert.match(statement,/player_id=\$1 AND game_id=\$2 AND status=\$3/);
  assert.match(statement,/LIMIT 21/);
  assert.match(statement,/source_message_id::text/);
  assert.doesNotMatch(statement,/SELECT \*|embedding|lease/);
  if(args.length===5){
   assert.match(statement,/\(created_at,id\)<\(\$4::timestamptz,\$5::uuid\)/);
   assert.equal(args[3],rows[19].created_at);
   assert.equal(args[4],rows[19].id);
  }
  return {rows:[{memory_revision:args.length===5?8:7,items:args.length===5?[rows[20]]:rows,progressItem:null}]};
 };
 const first=await listMemoryItems('alice','ff',{status:'superseded'},sql);
 assert.equal(first.items.length,20);assert.equal(first.items[0].source_message_id,'9007199254740993');
 assert.ok(first.nextBefore);
 await assert.rejects(listMemoryItems('alice','ff',{status:'superseded',before:first.nextBefore,revision:'7'},sql),e=>e.status===409);
 const next=await listMemoryItems('alice','ff',{status:'superseded',before:first.nextBefore,revision:'8'},sql);
 assert.deepEqual(next.items,[rows[20]]);assert.equal(next.nextBefore,null);
 assert.deepEqual(calls[0],['alice','ff','superseded']);
 await assert.rejects(listMemoryItems('alice','ff',{before:'bad!'},sql),e=>e.status===400);
 assert.equal(calls.length,3);
});

test('bounded extraction only mutates visible targets and protects manual edits and resets',async()=>{
 const limits={maxItems:2,maxChars:512,recentItems:2};
 const context=await extractionMemory('alice','ff','Recruit Rain','Chapter 2',async(statement,args)=>{
  assert.match(statement,/SELECT id,kind,content,edited_by,status FROM candidates/);
  assert.deepEqual(args,['alice','ff','recruit OR rain',2,2]);
  return {rows:[{...activeGoal,content:'x'.repeat(12000)},userPreference,activeProgress]};
 },limits);
 assert.ok(JSON.stringify(context).length<=512);
 assert.deepEqual(context.items.map(i=>i.id),[userPreference.id,activeProgress.id]);
 const operation={op:'UPDATE',kind:'goal',content:'Recruit Rain',evidence:'Recruit Rain',targetId:activeGoal.id};
 const input={playerId:'alice',gameId:'ff',expectedRevision:7,operations:[operation],userMessageId:'9007199254740993',candidateIds:context.items.map(i=>i.id)};
 let revision=7,reset='0';
 const sql=async(statement,args)=>{
  assert.deepEqual(args.slice(-2),['alice','ff']);
  if(statement.includes('FROM player_games'))return {rows:[{memory_revision:revision,memory_reset_message_id:reset}]};
  if(statement.includes('FROM messages'))return {rows:[{id:input.userMessageId,content:'Recruit Rain'}]};
  if(statement.includes("kind='progress'"))return {rows:[{...activeProgress,edited_by:'user'}]};
  throw Error('Unexpected mutation: '+statement);
 };
 await assert.rejects(applyMemoryExtraction(sql,input),/not supplied/);
 revision=8;
 await assert.rejects(applyMemoryExtraction(sql,input),e=>e.status===409);
 revision=7;
 await assert.rejects(applyMemoryExtraction(sql,{...input,operations:[{op:'ADD',kind:'progress',content:'Recruit Rain',evidence:'Recruit Rain'}]}),/User-edited progress/);
 reset=input.userMessageId;
 assert.deepEqual(await applyMemoryExtraction(sql,input),{saved:false,noop:true,reset:true});
 assert.ok(renderMemorySummary([{...activeProgress,content:'x'.repeat(12000)},activeGoal]).length<=12000);
 const updated={...activeGoal,content:'Recruit Rain soon'};
 const writes=[];
 const apply=await applyMemoryExtraction(async(statement,args)=>{
  assert.doesNotMatch(statement,/SELECT \* FROM memory_items/);
  if(statement.includes('FROM player_games'))return {rows:[{memory_revision:7,memory_reset_message_id:'0'}]};
  if(statement.includes('FROM messages'))return {rows:[{id:input.userMessageId,content:'Recruit Rain'}]};
  if(statement.includes("kind='progress'"))return {rows:[{...activeProgress,edited_by:'user'}]};
  if(statement.includes('id=ANY')){assert.deepEqual(args,['alice','ff',[activeGoal.id]]);return {rows:[activeGoal]};}
  if(statement.startsWith('UPDATE memory_items')){writes.push(args);return {rowCount:1};}
  if(statement.includes("kind<>'progress'")){assert.match(statement,/LIMIT 24/);return {rows:[updated]};}
  if(statement.startsWith('UPDATE player_games'))return {rows:[{memory:args[0],progress:args[1],memory_revision:8}]};
  throw Error('Unexpected SQL: '+statement);
 },{...input,candidateIds:[activeGoal.id],operations:[{...operation,content:updated.content}]});
 assert.equal(writes.length,1);assert.equal(apply.saved,true);assert.equal(apply.summary.memory_revision,8);
 assert.match(apply.summary.memory,/Chapter 2.*\n.*Recruit Rain soon/);assert.equal('items' in apply.summary,false);

});

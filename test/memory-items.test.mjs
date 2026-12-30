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

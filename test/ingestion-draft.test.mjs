import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateIngestionDraft,IngestionDraftError} from '../server/ingestion-draft.mjs';
import {rankedContributions} from '../web/contribution-ranking.mjs';

test('ingestion passes the exact existing guide and new source to the editor and returns the full merged revision',async()=>{
 const existing='# Guide\n\nExisting verified mechanics.\n'+('Other verified content.\n'.repeat(600));
 const incoming='Authorized transcript: the new upgrade can be purchased at the camp.';
 const source='https://www.youtube.com/watch?v=test1234567';
 const markdown=existing+'\n## Upgrade\n\nThe new upgrade is available at camp.';
 const result=await generateIngestionDraft({}, {requested:'mechanics/guide.md',existing,source,sourceText:incoming,otherPaths:['mechanics/guide.md']},async(config,messages,options)=>{
  const input=JSON.parse(messages[1].content);
  assert.equal(input.existing,existing);
  assert.equal(input.sourceText,incoming);
  assert.equal(input.source,source);
  assert.match(messages[0].content,/COMPLETE updated document/);
  assert.ok(options.maxCompletionTokens>3500&&options.maxCompletionTokens<=12000);
  return JSON.stringify({path:input.requested,markdown,summary:'Integrate camp upgrade'});
 });
 assert.equal(result.markdown,markdown+'\n\nSource: '+source+'\n');
 assert.ok(result.markdown.includes('Existing verified mechanics.'));
 assert.ok(result.markdown.includes('The new upgrade is available at camp.'));
});

test('an unchanged, truncated, or wrong-target model result does not become a reviewable contribution',async()=>{
 const input={requested:'mechanics/guide.md',existing:'# Existing guide',sourceText:'Authorized notes'};
 const bad=['{"path":',JSON.stringify({path:input.requested,markdown:input.existing,summary:'Same'}),JSON.stringify({path:'other/guide.md',markdown:'Different guide',summary:'Wrong target'})];
 for(const response of bad)await assert.rejects(generateIngestionDraft({},input,async()=>response),IngestionDraftError);
});

test('admin active submissions include queued, running and failed ingestion without changing the public pending filter',()=>{
 const jobs=['queued','running','failed','review','pending','done','rejected'].map(status=>({id:status,status,kind:'ingestion'}));
 assert.deepEqual(new Set(rankedContributions(jobs,{status:'active'}).map(j=>j.status)),new Set(['queued','running','failed','review','pending']));
 assert.deepEqual(new Set(rankedContributions(jobs).map(j=>j.status)),new Set(['review','pending']));
});

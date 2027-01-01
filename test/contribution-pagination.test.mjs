import test from 'node:test';
import assert from 'node:assert/strict';
import {summaryPage,fetchSummaryPage} from '../server/summary-page.mjs';

test('paged search retains viewer bindings and carries the lookahead row across the old cap',async()=>{
 const q="100%_O'Brien";
 const params=new URLSearchParams({summary:'1',q,sort:'newest'});
 assert.equal(summaryPage(params),null);
 params.set('offset','-1');
 assert.throws(()=>summaryPage(params),{status:400});
 const data=Array.from({length:251},(_,id)=>({id}));
 async function sql(statement,args){
  assert.deepEqual(args.slice(0,-1),['viewer','game',q]);
  assert.ok(!statement.includes(q));
  assert.match(statement,/WHERE strpos.*\$3::text.*ORDER BY created_at DESC,id LIMIT 51 OFFSET \$4/);
  const offset=args.at(-1);
  return {rows:data.slice(offset,offset+51)};
 }
 async function load(offset){
  params.set('offset',String(offset));
  return fetchSummaryPage(sql,'SELECT * FROM proposals WHERE author=$1 AND game_id=$2',['viewer','game'],summaryPage(params),'votes DESC',['summary']);
 }
 const first=await load(200);
 assert.equal(first.next,250);
 const last=await load(first.next);
 assert.equal(last.next,null);
 assert.deepEqual([...first.items,...last.items],data.slice(200));
});

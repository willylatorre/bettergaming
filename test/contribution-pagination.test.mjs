import test from 'node:test';
import assert from 'node:assert/strict';
import {summaryPage,fetchSummaryPage,summaryStateSql} from '../server/summary-page.mjs';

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
  assert.match(statement,/WHERE \(strpos.*\$3::text.*ORDER BY created_at DESC,id LIMIT 51 OFFSET \$4/);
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

test('filtered pages retain exact offsets across sparse Git revision matches and bind filter values',async()=>{
 const params=new URLSearchParams({summary:'1',offset:'0',q:'guide',kind:'edit',status:'stale'});
 const data=Array.from({length:260},(_,id)=>({id,stale:id===205||id===249}));
 const offsets=[];
 async function sql(statement,args){
  assert.match(statement,/WHERE \(strpos.*\) AND kind=\$3 AND \(CASE .*\)=ANY\(\$4::text\[\]\)/);
  assert.deepEqual(args.slice(0,-1),['viewer','guide','edit',['pending','stale']]);
  const offset=args.at(-1);offsets.push(offset);
  return {rows:data.slice(offset,offset+51)};
 }
 const options={state:summaryStateSql({publication:true,revised:true}),states:['pending','stale'],accept:row=>row.stale};
 const load=()=>fetchSummaryPage(sql,'SELECT * FROM proposals WHERE author=$1',['viewer'],summaryPage(params),'created_at DESC,id',['summary'],options);
 const first=await load();
 assert.deepEqual(first,{items:[],next:200});
 assert.deepEqual(offsets,[0,50,100,150]);
 params.set('offset',String(first.next));
 const last=await load();
 assert.deepEqual(last,{items:[data[205],data[249]],next:null});
});

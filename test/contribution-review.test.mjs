import {test} from 'node:test';
import assert from 'node:assert/strict';
import {approvalRatio,rankedContributions} from '../web/contribution-ranking.mjs';
import {listProposals,readProposal,listProposalComments} from '../server/community.mjs';
import {evaluateProposal} from '../server/review.mjs';

test('ranked contributions prioritize positive ratio and break ties by voter count, without treating no votes as 100%',()=>{
 const base={status:'pending',created_at:'2026-12-30',game_id:'ff',kind:'edit'};
 const rows=[{...base,id:'no-votes',upvotes:0,downvotes:0},{...base,id:'mostly-positive',upvotes:100,downvotes:2},{...base,id:'one-perfect',upvotes:1,downvotes:0},{...base,id:'ten-perfect',upvotes:10,downvotes:0},{...base,id:'negative',upvotes:0,downvotes:2},{...base,id:'resolved',status:'approved',upvotes:100,downvotes:0}];
 assert.deepEqual(rankedContributions(rows).map(x=>x.id),['ten-perfect','one-perfect','mostly-positive','negative','no-votes']);
 assert.equal(approvalRatio(rows[0]),null);
 assert.equal(rankedContributions(rows,{status:'approved'})[0].id,'resolved');
});
test('summary excludes draft bodies, detail uses the immutable base revision, and non-admin cannot read closed proposals',async()=>{
 let calls=[];const sql=async(statement,params)=>{calls.push({statement,params});return {rows:[{id:'p'}]}};
 await listProposals({summaryOnly:true,sql});
 assert.doesNotMatch(calls[0].statement,/body_markdown|dr\.markdown|current_markdown/);
 assert.match(calls[0].statement,/upvotes::float/);
 assert.match(calls[0].statement,/revised.id IS NULL/);
 await readProposal('p',{id:'viewer',admin:false},sql);
 assert.match(calls[1].statement,/dr\.revision=kp\.base_revision/);
 assert.match(calls[1].statement,/kp\.status IN \('pending','changes_requested'\)/);
 assert.deepEqual(calls[1].params,['viewer','p']);
 assert.doesNotMatch(calls[1].statement,/AND revised.id IS NULL/);
 assert.match(calls[1].statement,/CASE WHEN revised.status IN \('pending','changes_requested'\) THEN revised.id ELSE NULL END AS replacement_id/);
 await readProposal('p',{id:'admin',admin:true},sql);
 assert.doesNotMatch(calls[2].statement,/kp\.status IN \('pending','changes_requested'\)/);
 await assert.rejects(readProposal('p',null,async()=>({rows:[]})),/not found/);
 const page=await listProposalComments('p',{admin:false},'100',async(statement,params)=>{
  assert.match(statement,/g.scope='community' AND g.publication='published'/);
  assert.match(statement,/kp.status IN \('pending','changes_requested'\)/);
  assert.deepEqual(params,['p',false,'100']);
  return {rows:Array.from({length:41},(_,i)=>({id:String(99-i)}))};
 });
 assert.equal(page.items.length,40);
 assert.equal(page.next,'60');
 await assert.rejects(listProposalComments('private',null,null,async()=>({rows:[]})),/not found/);
});
test('judge safety cannot be mistaken for permission to auto-publish or a positive recommendation',async()=>{
 const result=await evaluateProposal({}, {},async()=>JSON.stringify({safety:'unsafe',recommendation:'approve',confidence:0.95,reason:'Fixture conflict',evidence:[],conflicts:[],spoilers:false}));
 assert.equal(result.safety,'unsafe');assert.equal(result.recommendation,'needs_changes');
});

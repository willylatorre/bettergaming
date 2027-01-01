import test from 'node:test';
import assert from 'node:assert/strict';
import {rankedContributions,reviewState} from '../web/contribution-ranking.mjs';

test('review filters distinguish changed revisions from accepted edits awaiting publication',()=>{
 const edit={kind:'edit',status:'pending',base_revision:1,current_revision:2};
 const rows=[{...edit,id:'old'},{...edit,id:'open',current_revision:1},{...edit,id:'accepted',publication_status:'queued'},{...edit,id:'blocked',publication_status:'conflict'},{...edit,id:'closed',status:'rejected'},{...edit,id:'requested',status:'changes_requested'},{...edit,id:'revised',status:'changes_requested',revised:true}];
 const ids=status=>rankedContributions(rows,{status}).map(x=>x.id);
 assert.deepEqual(ids('pending'),['open']);
 assert.deepEqual(ids('stale'),['old']);
 assert.deepEqual(ids('publishing'),['accepted']);
 assert.deepEqual(ids('publication_failed'),['blocked']);
 assert.deepEqual(ids('active'),['accepted','blocked','old','open','requested']);
 assert.deepEqual(ids('changes_requested'),['requested']);
 assert.deepEqual(ids('revised'),['revised']);
 assert.equal(reviewState({...edit,status:'approved',publication_status:'synced'}),'approved');
});

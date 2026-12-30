import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkJobAdmission,retryIngestionJob,jobLimits} from '../server/job-limits.mjs';
test('daily quota and global backlog are independently enforced',async()=>{
 const limits=jobLimits('gap');
 for(const counts of [{daily:limits.daily,pending:0,global:0},{daily:0,pending:0,global:limits.global}]){
  await assert.rejects(checkJobAdmission(async()=>({rows:[counts]}),'alice','gap'),e=>e.status===429);
 }
});
test('retry has an independent attempt cap and rejects wrong job kinds',async()=>{
 const never=async()=>{throw Error('Unexpected DB access')};
 await assert.rejects(retryIngestionJob(never,{kind:'ingestion',status:'failed',attempts:jobLimits('ingestion').attempts}),e=>e.status===429);
 await assert.rejects(retryIngestionJob(never,{kind:'memory',status:'failed',attempts:0}),e=>e.status===409);
});

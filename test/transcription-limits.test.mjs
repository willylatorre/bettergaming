import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateTranscriptionHeaders,reserveTranscription} from '../server/transcription-limits.mjs';
test('audio transcription requires explicit source permission and a bounded upload',()=>{
 const valid={'x-source-permission':'confirmed','content-type':'multipart/form-data; boundary=fixture'};
 assert.doesNotThrow(()=>validateTranscriptionHeaders(valid));
 assert.throws(()=>validateTranscriptionHeaders({'content-type':valid['content-type']}),/permission/);
 assert.throws(()=>validateTranscriptionHeaders({...valid,'content-type':'application/json'}),/multipart/);
 assert.throws(()=>validateTranscriptionHeaders({...valid,'content-length':26*1024*1024}),e=>e.status===413);
});
test('transcription reserves capacity before submitting audio and rejects concurrent requests',async()=>{
 const calls=[];
 const run=async fn=>fn(async(statement,params)=>{calls.push({statement,params});return {rows:[{daily:0,active:0,global:0}]}});
 const id=await reserveTranscription('alice',run);
 assert.match(calls[0].statement,/pg_advisory_xact_lock/);
 assert.match(calls[2].statement,/INSERT INTO transcription_requests/);
 assert.deepEqual(calls[2].params,[id,'alice']);
 await assert.rejects(reserveTranscription('alice',async fn=>fn(async()=>({rows:[{daily:1,active:1,global:1}]}))),e=>e.status===429);
});

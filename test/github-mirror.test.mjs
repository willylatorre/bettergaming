import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mirrorConfig,reconcileProposal,enqueueMirror} from '../server/github-mirror.mjs';
const sha=c=>c.repeat(40),base=sha('a'),head=sha('b'),blob=sha('c'),oldBlob=sha('d');
const id='00000000-0000-4000-8000-000000000001',branch='bettergaming-'+id,target='games/game/builds/guide.md';
const baseText='# Guide\nOld\n',body='# Guide\nNew\n';
const config={repo:'owner/private-knowledge',token:'secret',base:'main'};
const row={id,game_id:'game',path:'builds/guide.md',base_hash:createHash('sha256').update(baseText).digest('hex'),body_markdown:body,scope:'community',publication:'published',kind:'edit',license_granted:true,base_revision:3,status:'pending',author_player_id:'private-owner',source_url:'https://example.com/?token=secret',note_text:'private memory'};
function fixture(){
 let repoPrivate=true,baseSha=base,branchSha=null,pr=null,extraFile=false,failMerge=false;
 const writes=[];
 const file=(markdown,sha)=>({type:'file',encoding:'base64',content:Buffer.from(markdown).toString('base64'),sha});
 const api=async(method,path,data)=>{
  if(method!=='GET')writes.push({method,path,data});
  if(path==='')return {private:repoPrivate};
  if(path.startsWith('/pulls?'))return pr?[pr]:[];
  if(path==='/pulls/7'&&method==='GET')return pr;
  if(path==='/pulls/7'&&method==='PATCH'){pr={...pr,state:'closed'};return pr;}
  if(path==='/git/ref/heads/main')return {object:{sha:baseSha}};
  if(path==='/git/ref/heads/'+branch)return branchSha?{object:{sha:branchSha}}:null;
  if(path==='/git/refs'&&method==='POST'){branchSha=data.sha;return {};}
  if(path==='/git/refs/heads/main'&&method==='PATCH'){
   assert.equal(data.force,false);if(failMerge)throw Object.assign(Error('race'),{httpStatus:422});
   baseSha=data.sha;pr={...pr,state:'closed',merged:true};return {};
  }
  if(path==='/contents/'+target&&method==='PUT'){branchSha=head;return {commit:{sha:head}};}
  if(path.startsWith('/contents/'+target+'?ref='))return path.endsWith(head)?file(body,blob):file(baseText,oldBlob);
  if(path==='/git/commits/'+head)return {parents:[{sha:base}]};
  if(path.startsWith('/compare/')){
   if(path==='/compare/'+base+'...'+head)return {status:'ahead',total_commits:1,files:[{filename:target,status:'modified',sha:blob},...(extraFile?[{filename:'private.md'}]:[])]};
   return {status:'identical'};
  }
  if(path==='/pulls'&&method==='POST'){pr={number:7,state:'open',merged:false,head:{ref:branch,sha:head,repo:{full_name:config.repo}},base:{ref:'main',repo:{full_name:config.repo}}};return pr;}
  throw Error('Unexpected API call '+method+' '+path);
 };
 return {api,writes,publicRepo:()=>repoPrivate=false,tamper:()=>extraFile=true,failMerge:()=>failMerge=true,externalMerge:()=>{baseSha=head;pr={...pr,merged:true,state:'closed'};}};
}
test('mirror is opt-in and records only rights-cleared bases',async()=>{
 assert.equal(mirrorConfig({}),null);assert.equal(mirrorConfig({KNOWLEDGE_GITHUB_REPO:'willylatorre/bettergaming',KNOWLEDGE_GITHUB_TOKEN:'secret'}),null);
 let calls=[];const sql=(...args)=>calls.push(args);await enqueueMirror(sql,id,baseText,null);assert.equal(calls.length,0);await enqueueMirror(sql,id,baseText,'CC-BY-SA-4.0');assert.equal(calls.length,1);assert.deepEqual(calls[0][1],[id,row.base_hash]);
});
test('create exact PR, replay without duplicate writes, then approve and synchronize',async()=>{
 const f=fixture(),checkpoints=[];
 const linked=await reconcileProposal(row,config,f.api);assert.deepEqual(linked,{status:'linked',pr_number:7,head_sha:head});
 assert.equal(f.writes.length,3);assert.equal(Buffer.from(f.writes[1].data.content,'base64').toString(),body);assert.doesNotMatch(JSON.stringify(f.writes),/private-owner|private memory|token=secret/);
 await reconcileProposal({...row,...{pr_number:7,head_sha:head}},config,f.api);assert.equal(f.writes.length,3);
 const approved=await reconcileProposal({...row,status:'approved',pr_number:7,head_sha:head},config,f.api,async value=>checkpoints.push(value));assert.equal(approved.status,'synced');assert.equal(checkpoints.at(-1).merge_started,true);
 assert.equal(f.writes.length,4);const replay=await reconcileProposal({...row,status:'approved',pr_number:7,head_sha:head,merge_started:true},config,f.api);assert.equal(replay.status,'synced');assert.equal(f.writes.length,4);
});
test('reject closes a linked PR without publishing; private or unlicensed games never leave the app',async()=>{
 const f=fixture();await reconcileProposal(row,config,f.api);const closed=await reconcileProposal({...row,status:'rejected'},config,f.api);assert.equal(closed.status,'closed');assert.equal(f.writes.at(-1).data.state,'closed');
 for(const candidate of [{...row,scope:'local'},{...row,license_granted:false}]){const g=fixture();await assert.rejects(reconcileProposal(candidate,config,g.api),/not eligible/);assert.equal(g.writes.length,0);}
 const pub=fixture();pub.publicRepo();await assert.rejects(reconcileProposal(row,config,pub.api),/private knowledge repository/);assert.equal(pub.writes.length,0);
});
test('conflicts fail closed on extra files, changed base, external merge and concurrent ref update',async()=>{
 const a=fixture();a.tamper();await assert.rejects(reconcileProposal(row,config,a.api),/exactly/);assert.equal(a.writes.some(w=>w.path==='/pulls'),false);
 const b=fixture();await assert.rejects(reconcileProposal({...row,base_hash:'unexpected'},config,b.api),/base revision/);assert.equal(b.writes.length,0);
 const c=fixture();await reconcileProposal(row,config,c.api);c.externalMerge();await assert.rejects(reconcileProposal(row,config,c.api),/before in-app approval/);
 const d=fixture();await reconcileProposal(row,config,d.api);d.failMerge();await assert.rejects(reconcileProposal({...row,status:'approved'},config,d.api),/branch protection/);assert.equal(d.writes.at(-1).data.force,false);
});

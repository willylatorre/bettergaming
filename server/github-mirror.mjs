import {createHash} from 'node:crypto';
import {db,query} from './store.mjs';

const digest=value=>createHash('sha256').update(value).digest('hex');
const conflict=message=>Object.assign(new Error(message),{conflict:true});
const safeId=/^[a-z0-9-]{1,100}$/;
const safePath=/^(?:[a-z0-9][a-z0-9-]*\/)*[a-z0-9][a-z0-9-]*\.md$/;
const proposalId=/^[a-f0-9-]{36}$/;
const license='CC-BY-SA-4.0';
export function mirrorConfig(env=process.env){
 const repo=env.KNOWLEDGE_GITHUB_REPO,token=env.KNOWLEDGE_GITHUB_TOKEN,base=env.KNOWLEDGE_GITHUB_BRANCH||'main';
 if(!repo||!token||!/^[-\w.]+\/[-\w.]+$/.test(repo)||repo.toLowerCase()==='willylatorre/bettergaming'||!/^[a-zA-Z0-9_-]+$/.test(base)||base.startsWith('bettergaming-'))return null;
 return {repo,token,base};
}
export async function enqueueMirror(sql,id,baseMarkdown,baseLicense){
 // An unlicensed base cannot be exported simply because an edit was licensed.
 if(baseLicense!==license)return;
 await sql('INSERT INTO knowledge_pr_outbox(proposal_id,base_hash) VALUES($1,$2) ON CONFLICT DO NOTHING',[id,digest(baseMarkdown)]);
}
export async function wakeMirror(sql,id){
 await sql("UPDATE knowledge_pr_outbox SET generation=generation+1,status='queued',attempts=0,next_attempt_at=now() WHERE proposal_id=$1",[id]);
}
export async function retryMirror(id,sql=query){
 const result=await sql("UPDATE knowledge_pr_outbox SET generation=generation+1,status='queued',attempts=0,next_attempt_at=now(),error=NULL WHERE proposal_id=$1 AND status IN ('error','conflict') RETURNING proposal_id",[id]);
 return result.rowCount>0;
}

// Small, fixed-origin GitHub REST client, no generic URL input or redirects.
// Do not surface GitHub response bodies: they may contain private metadata.
export function githubClient({repo,token},fetcher=fetch){
 return async (method,path,body)=>{
  const response=await fetcher('https://api.github.com/repos/'+repo+path,{method,headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','Content-Type':'application/json'},redirect:'error',signal:AbortSignal.timeout(10000),...(body===undefined?{}:{body:JSON.stringify(body)})});
  if(response.status===404&&method==='GET')return null;
  if(!response.ok)throw Object.assign(Error('GitHub API request failed ('+response.status+').'),{httpStatus:response.status});
  return response.status===204?null:response.json();
 };
}
const refPath=branch=>'/git/ref/heads/'+branch;
const contentPath=(path,ref)=>'/contents/'+path+'?ref='+encodeURIComponent(ref);
function readMarkdown(file){
 if(file?.type!=='file'||file.encoding!=='base64'||typeof file.content!=='string')throw conflict('Expected a regular Markdown file in the knowledge repository.');
 return Buffer.from(file.content,'base64').toString('utf8');
}
function validSha(sha){return typeof sha==='string'&&/^[a-f0-9]{40}$/.test(sha);}
function requireSha(sha){if(!validSha(sha))throw conflict('GitHub returned an invalid commit reference.');return sha;}

// Reconciliation is deterministic: one branch per proposal, immutable base
// content, one exact changed file, no force push. No arbitrary user metadata.
export async function reconcileProposal(row,config,api=githubClient(config),checkpoint=async()=>{}){
 const {id,game_id,path,base_hash,body_markdown,status}=row;
 if(row.scope!=='community'||row.publication!=='published'||row.kind!=='edit'||!row.license_granted||!proposalId.test(id)||!safeId.test(game_id)||!safePath.test(path)||typeof body_markdown!=='string')throw conflict('Contribution is not eligible for GitHub mirroring.');
 if(row.repository&&(row.repository!==config.repo||row.base_branch!==config.base))throw conflict('Configured repository or branch changed; restore the original configuration.');
 const repository=await api('GET','');
 // Pending, unreviewed proposals must not be broadcast to a public repository.
 if(!repository?.private||repository.archived||repository.disabled)throw conflict('Configure a dedicated, writable private knowledge repository.');
 const target='games/'+game_id+'/'+path,branch='bettergaming-'+id;
 const closed=['rejected','withdrawn','stale'].includes(status);
 let prs=await api('GET','/pulls?state=all&head='+encodeURIComponent(config.repo.split('/')[0]+':'+branch)+'&per_page=100');
 if(!Array.isArray(prs)||prs.length>1)throw conflict('Unexpected pull requests for the contribution branch.');
 let pr=prs[0];
 if(pr){
  pr=await api('GET','/pulls/'+pr.number);
  if(!pr||pr.head.ref!==branch||pr.base.ref!==config.base||pr.head.repo?.full_name?.toLowerCase()!==config.repo.toLowerCase()||pr.base.repo?.full_name?.toLowerCase()!==config.repo.toLowerCase()||(row.pr_number&&row.pr_number!==pr.number))throw conflict('Pull request identity changed.');
 }
 if(closed){
  if(pr?.merged)throw conflict('Pull request was merged outside BetterGaming.');
  if(pr?.state==='open')await api('PATCH','/pulls/'+pr.number,{state:'closed'});
  return {status:'closed',pr_number:pr?.number||null,head_sha:pr?.head.sha||null};
 }
 if(pr?.state==='closed'&&!pr.merged)throw conflict('Pull request was closed outside BetterGaming.');
 if(pr?.merged&&status!=='approved')throw conflict('Pull request was merged before in-app approval.');
 const baseSha=requireSha((await api('GET',refPath(config.base)))?.object?.sha);
 let headSha=(await api('GET',refPath(branch)))?.object?.sha;
 if(pr?.merged&&!headSha)headSha=pr.head.sha;
 if(pr&&headSha!==pr.head.sha)throw conflict('Pull request branch changed or disappeared.');
 if(row.head_sha&&headSha!==row.head_sha)throw conflict('Mirrored head changed outside BetterGaming.');
 if(!headSha){
  if(pr||row.pr_number)throw conflict('Existing pull request branch is missing.');
  const file=await api('GET',contentPath(target,baseSha));
  if(digest(readMarkdown(file))!==base_hash)throw conflict('Repository Markdown differs from the proposal base revision.');
  await api('POST','/git/refs',{ref:'refs/heads/'+branch,sha:baseSha});headSha=baseSha;
 }
 requireSha(headSha);
 let headFile=await api('GET',contentPath(target,headSha));
 // A restart between creating the branch and committing the file is safe.
 if(!pr&&!row.head_sha&&digest(readMarkdown(headFile))===base_hash){
  const ancestry=await api('GET','/compare/'+headSha+'...'+baseSha);
  if(!['ahead','identical'].includes(ancestry?.status))throw conflict('Unexpected contribution branch history.');
  if(digest(readMarkdown(await api('GET',contentPath(target,baseSha))))!==base_hash)throw conflict('Repository base changed before the proposal was mirrored.');
  const updated=await api('PUT','/contents/'+target,{message:'BetterGaming contribution '+id,content:Buffer.from(body_markdown).toString('base64'),sha:headFile.sha,branch});
  headSha=requireSha(updated?.commit?.sha);headFile=await api('GET',contentPath(target,headSha));
 }
 if(readMarkdown(headFile)!==body_markdown)throw conflict('Pull request content differs from the proposed Markdown.');
 const commit=await api('GET','/git/commits/'+headSha);
 if(commit?.parents?.length!==1)throw conflict('Unexpected contribution commit history.');
 const parent=requireSha(commit.parents[0].sha);
 const original=await api('GET',contentPath(target,parent));
 const parentAncestry=await api('GET','/compare/'+parent+'...'+baseSha);
 if(!['ahead','identical'].includes(parentAncestry?.status))throw conflict('Contribution was not based on the knowledge branch.');
 const diff=await api('GET','/compare/'+parent+'...'+headSha);
 if(digest(readMarkdown(original))!==base_hash||diff?.total_commits!==1||diff.files?.length!==1||diff.files[0].filename!==target||diff.files[0].status!=='modified'||diff.files[0].sha!==headFile.sha)throw conflict('Contribution branch must change exactly the proposed Markdown file.');
 if(!pr){
  pr=await api('POST','/pulls',{title:'Knowledge edit: '+game_id+'/'+path,head:branch,base:config.base,body:'BetterGaming contribution `'+id+'` · base revision '+row.base_revision+'.\n\nOriginal contribution licensed CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/). Attribution: BetterGaming contributors. Review and approve in BetterGaming.',maintainer_can_modify:false});
 }
 if(!Number.isSafeInteger(pr?.number)||pr.head?.sha!==headSha)throw conflict('Pull request does not match the verified head.');
 const result={pr_number:pr.number,head_sha:headSha};
 await checkpoint(result);
 if(status!=='approved')return {...result,status:'linked'};
 // A PR merged by another actor before our first sync is never silently accepted.
 if(pr.merged&&!row.merge_started)throw conflict('Pull request was merged outside BetterGaming.');
 const latest=requireSha((await api('GET',refPath(config.base)))?.object?.sha);
 if(!pr.merged&&(await api('GET',refPath(branch)))?.object?.sha!==headSha)throw conflict('Contribution branch changed before approval.');
 const current=await api('GET',contentPath(target,latest));
 if(row.merge_started&&readMarkdown(current)===body_markdown){
  const ancestry=await api('GET','/compare/'+headSha+'...'+latest);
  if(!['ahead','identical'].includes(ancestry?.status))throw conflict('Repository was changed outside the verified contribution.');
  if(!pr.merged)throw Error('Waiting for GitHub to recognize the merged pull request.');
  return {...result,status:'synced'};
 }
 if(digest(readMarkdown(current))!==base_hash)throw conflict('Repository base changed before approval; reconcile manually.');
 if(pr.merged)throw conflict('Merged pull request no longer matches published content.');
 // Updating the ref with force:false is a compare-and-swap equivalent: our
 // commit includes the observed base, so a concurrent change cannot be lost.
 // A merge commit also handles unrelated changes since the PR was opened.
 let mergeSha=headSha;
 if(latest!==parent){
  const baseCommit=await api('GET','/git/commits/'+latest);
  const tree=await api('POST','/git/trees',{base_tree:requireSha(baseCommit?.tree?.sha),tree:[{path:target,mode:'100644',type:'blob',sha:requireSha(headFile.sha)}]});
  const merged=await api('POST','/git/commits',{message:'Approve BetterGaming contribution '+id,tree:requireSha(tree?.sha),parents:[latest,headSha]});
  mergeSha=requireSha(merged?.sha);
 }
 await checkpoint({...result,merge_started:true});
 try{await api('PATCH',refPath(config.base).replace('/git/ref/','/git/refs/'),{sha:mergeSha,force:false});}
 catch(error){if([409,422].includes(error.httpStatus))throw conflict('Repository base advanced or branch protection blocked the update; retry after review.');throw error;}
 // GitHub marks a PR merged when its head becomes reachable from the base.
 // Check the remote result on replay before claiming synchronization.
 const verified=requireSha((await api('GET',refPath(config.base)))?.object?.sha);
 if(verified!==mergeSha)throw conflict('Repository changed during synchronization.');
 const confirmed=await api('GET','/pulls/'+pr.number);
 if(!confirmed?.merged)throw Error('Waiting for GitHub to recognize the merged pull request.');
 return {...result,status:'synced'};
}

let active=false;
export async function dispatchKnowledgeMirror(){
 const config=mirrorConfig();if(!config||active)return;active=true;
 let client,locked=false;
 try{
  client=await db.connect();const sql=(...args)=>client.query(...args);
  locked=(await sql('SELECT pg_try_advisory_lock(913740521) AS locked')).rows[0].locked;if(!locked)return;
  const row=(await sql(`SELECT o.*,p.id,p.game_id,p.path,p.kind,p.license_granted,p.body_markdown,p.base_revision,p.status,g.scope,g.publication
   FROM knowledge_pr_outbox o JOIN knowledge_proposals p ON p.id=o.proposal_id JOIN games g ON g.id=p.game_id
   WHERE o.status IN ('queued','retry','linked') AND o.next_attempt_at<=now() ORDER BY o.next_attempt_at LIMIT 1`)).rows[0];
  if(!row)return;
  await sql('UPDATE knowledge_pr_outbox SET repository=COALESCE(repository,$2),base_branch=COALESCE(base_branch,$3) WHERE proposal_id=$1',[row.id,config.repo,config.base]);
  const checkpoint=async value=>{await sql('UPDATE knowledge_pr_outbox SET pr_number=$2,head_sha=$3,merge_started=merge_started OR $4 WHERE proposal_id=$1',[row.id,value.pr_number,value.head_sha,!!value.merge_started]);};
  try{
   const result=await reconcileProposal(row,config,githubClient(config),checkpoint);
   await sql(`UPDATE knowledge_pr_outbox SET status=CASE WHEN generation=$2 THEN $3 ELSE 'queued' END,pr_number=COALESCE($4,pr_number),head_sha=COALESCE($5,head_sha),attempts=0,error=NULL,next_attempt_at=CASE WHEN generation=$2 THEN now()+interval '10 minutes' ELSE now() END WHERE proposal_id=$1`,[row.id,row.generation,result.status,result.pr_number,result.head_sha]);
  }catch(error){
   const status=error.conflict?'conflict':row.attempts>=5?'error':'retry';
   const message=error.conflict?error.message:error.httpStatus?'GitHub API request failed ('+error.httpStatus+').':'GitHub synchronization failed; retry later.';
   await sql(`UPDATE knowledge_pr_outbox SET status=CASE WHEN generation=$2 THEN $3 ELSE 'queued' END,attempts=attempts+1,error=$4,next_attempt_at=CASE WHEN generation=$2 THEN now()+($5::int*interval '1 second') ELSE now() END WHERE proposal_id=$1`,[row.id,row.generation,status,message,Math.min(900,15*2**row.attempts)]);
  }
 }catch{console.warn('Knowledge mirror worker failed');}finally{
  if(client){let broken=false;if(locked)try{await client.query('SELECT pg_advisory_unlock(913740521)');}catch{broken=true;}client.release(broken);}
  active=false;
 }
}

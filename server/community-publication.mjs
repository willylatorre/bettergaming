import {reportBackgroundFailure} from './background-safety.mjs';
import {communityGitEnabled,communityGitRepo,communityGitBranch,contentHash,gitDocument,gitGameManifest,gitLinkManifest,gitGameId,gitDocumentPath,syncCommunityGit,gitContains} from './community-git.mjs';
import {db,query} from './store.mjs';
const fail=(message,status=409)=>Object.assign(Error(message),{status});
const conflict=message=>Object.assign(Error(message),{conflict:true});
const config=()=>communityGitEnabled()&&process.env.KNOWLEDGE_GITHUB_TOKEN?{repo:communityGitRepo,token:process.env.KNOWLEDGE_GITHUB_TOKEN,base:communityGitBranch}:null;
export async function requestPublication(sql,{id,kind,game,path,markdown,before,reviewer}){
 if(!config())throw fail('Knowledge publication is not configured.');
 if(!gitGameId.test(game)||!(gitDocumentPath.test(path)||kind==='game'&&path==='game.json'||kind==='job'&&path==='links.json')||typeof markdown!=='string')throw fail('Invalid knowledge path.',400);
 if(/(?:github_pat_[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|tf_live_[A-Za-z0-9_-]{12,}|sk-[A-Za-z0-9_-]{24,}|https?:\/\/[^\s/]+:[^\s/@]+@|[?&](?:access_token|api_key|token|signature|password)=)/i.test(markdown))throw fail('The approved text appears to contain a credential or token-bearing URL. Remove it before publishing.',400);
 if(kind!=='game'&&!gitGameManifest(game))throw fail('Publish the game manifest before publishing guides.');
 const row=await sql(`INSERT INTO community_publications(id,kind,game_id,path,base_hash,markdown,reviewer_id) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(id) DO NOTHING RETURNING id`,[id,kind,game,path,before==null?null:contentHash(before),markdown,reviewer]);
 if(!row.rowCount)throw fail('Publication is already queued; check its status.');
 return {status:'publishing'};
}
function apiClient({repo,token},fetcher=fetch){return async(method,path,body)=>{
 const r=await fetcher('https://api.github.com/repos/'+repo+path,{method,headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','Content-Type':'application/json'},redirect:'error',signal:AbortSignal.timeout(12000),...(body===undefined?{}:{body:JSON.stringify(body)})});
 if(r.status===404&&method==='GET')return null;if(!r.ok)throw Object.assign(Error('GitHub request failed ('+r.status+').'),{httpStatus:r.status});return r.json();
};}
const sha=x=>{if(!/^[a-f0-9]{40}$/.test(x||''))throw conflict('Invalid GitHub object reference.');return x;};
const textOf=file=>{if(file==null)return null;if(file.type!=='file'||file.encoding!=='base64')throw conflict('Expected a regular file.');return Buffer.from(file.content,'base64').toString('utf8');};
const hashOf=file=>{const text=textOf(file);return text==null?null:contentHash(text);};
// Only invoked after explicit admin approval. Never send pending submissions,
// arbitrary URLs, uploaded transcripts, or user/AI metadata to public GitHub.
export async function publishApproved(row,settings,api=apiClient(settings),checkpoint=async()=>{}){
 const {repo,base}=settings,target='games/'+row.game_id+'/'+row.path,branch='bettergaming-'+row.id;
 if(!gitGameId.test(row.game_id)||!(/^[a-f0-9-]{36}$/.test(row.id))||!(gitDocumentPath.test(row.path)||row.kind==='game'&&row.path==='game.json'||row.kind==='job'&&row.path==='links.json'))throw conflict('Invalid publication path.');
 const repository=await api('GET','');if(!repository||repository.private||repository.archived||repository.disabled)throw conflict('Expected the writable public knowledge repository.');
 const ref=name=>'/git/ref/heads/'+name,fileAt=(ref)=>api('GET','/contents/'+target+'?ref='+ref);
 let prs=await api('GET','/pulls?state=all&head='+encodeURIComponent(repo.split('/')[0]+':'+branch)+'&per_page=100');if(!Array.isArray(prs)||prs.length>1)throw conflict('Unexpected contribution PRs.');
 let pr=prs[0]?await api('GET','/pulls/'+prs[0].number):null;
 if(pr&&(pr.head.ref!==branch||pr.base.ref!==base||pr.head.repo?.full_name?.toLowerCase()!==repo||pr.base.repo?.full_name?.toLowerCase()!==repo||(row.pr_number&&row.pr_number!==pr.number)))throw conflict('Pull request identity changed.');
 if(pr?.state==='closed'&&!pr.merged)throw conflict('Pull request was closed externally.');
 const baseSha=sha((await api('GET',ref(base)))?.object?.sha);
 let head=(await api('GET',ref(branch)))?.object?.sha||null;
 if(pr?.merged&&!head)head=pr.head.sha;
 if(row.head_sha&&row.head_sha!==head||pr&&pr.head.sha!==head)throw conflict('Contribution head changed.');
 if(!head){if(pr||row.pr_number)throw conflict('Missing publication branch.');if(hashOf(await fileAt(baseSha))!==row.base_hash)throw conflict('Knowledge base changed; regenerate the contribution.');await api('POST','/git/refs',{ref:'refs/heads/'+branch,sha:baseSha});head=baseSha;}
 let file=await fileAt(sha(head));
 if(!pr&&!row.head_sha&&hashOf(file)===row.base_hash){
  const ancestry=await api('GET','/compare/'+head+'...'+baseSha);if(!['ahead','identical'].includes(ancestry?.status)||hashOf(await fileAt(baseSha))!==row.base_hash)throw conflict('Knowledge base changed before publication.');
  const commit=await api('PUT','/contents/'+target,{message:'BetterGaming approved contribution '+row.id,content:Buffer.from(row.markdown).toString('base64'),...(file?{sha:file.sha}:{}),branch});head=sha(commit?.commit?.sha);file=await fileAt(head);
 }
 if(textOf(file)!==row.markdown)throw conflict('PR content does not match the approved edit.');
 const commit=await api('GET','/git/commits/'+head);if(commit?.parents?.length!==1)throw conflict('Unexpected commit history.');const parent=sha(commit.parents[0].sha);
 const ancestry=await api('GET','/compare/'+parent+'...'+baseSha),diff=await api('GET','/compare/'+parent+'...'+head);
 if(!['ahead','identical'].includes(ancestry?.status)||hashOf(await fileAt(parent))!==row.base_hash||diff?.total_commits!==1||diff.files?.length!==1||diff.files[0].filename!==target||diff.files[0].sha!==file.sha||diff.files[0].status!==(row.base_hash===null?'added':'modified'))throw conflict('PR must contain only the exact approved file.');
 if(!pr)pr=await api('POST','/pulls',{title:'Knowledge: '+row.game_id+'/'+row.path,head:branch,base,body:'Approved in BetterGaming. Contribution `'+row.id+'`. Original guide prose (if applicable): CC BY-SA 4.0; BetterGaming contributors.',maintainer_can_modify:false});
 if(!Number.isSafeInteger(pr?.number)||pr.head?.sha!==head)throw conflict('Unexpected PR head.');
 await checkpoint({pr_number:pr.number,head_sha:head});
 if(pr.merged){if(!row.merge_started)throw conflict('PR was merged externally.');const merged=await api('GET','/compare/'+head+'...'+baseSha);if(!['ahead','identical'].includes(merged?.status))throw conflict('Merged PR is not reachable from the public default branch.');return {pr_number:pr.number,head_sha:head};}
 if(row.merge_started){const reachable=await api('GET','/compare/'+head+'...'+baseSha);if(['ahead','identical'].includes(reachable?.status))throw Error('Waiting for GitHub to recognize merge.');}
 const latest=sha((await api('GET',ref(base)))?.object?.sha);if(hashOf(await fileAt(latest))!==row.base_hash)throw conflict('Knowledge base changed before merge.');
 if((await api('GET',ref(branch)))?.object?.sha!==head)throw conflict('PR branch moved before merge.');
 let merge=head;
 if(latest!==parent){const latestCommit=await api('GET','/git/commits/'+latest);const tree=await api('POST','/git/trees',{base_tree:sha(latestCommit?.tree?.sha),tree:[{path:target,mode:'100644',type:'blob',sha:sha(file.sha)}]});const merged=await api('POST','/git/commits',{message:'Merge approved BetterGaming contribution '+row.id,tree:sha(tree?.sha),parents:[latest,head]});merge=sha(merged?.sha);}
 await checkpoint({pr_number:pr.number,head_sha:head,merge_started:true});
 // A non-forced ref update is a fast-forward check against the exact observed
 // base. A concurrent base update cannot silently combine stale document edits.
 try{await api('PATCH','/git/refs/heads/'+base,{sha:merge,force:false});}catch(error){if([409,422].includes(error.httpStatus))throw conflict('Base advanced or branch protection blocked the merge.');throw error;}
 const checked=await api('GET','/pulls/'+pr.number);if(!checked?.merged)throw Error('Waiting for GitHub to recognize merge.');
 return {pr_number:pr.number,head_sha:head};
}
export async function publicationStatus(id,sql=query){return (await sql('SELECT id,status,pr_number,error FROM community_publications WHERE id=$1',[id])).rows[0]||null;}
export async function retryPublication(id){return (await query("UPDATE community_publications SET status='queued',attempts=0,next_attempt_at=now(),error=NULL WHERE id=$1 AND status IN ('error','conflict') RETURNING id",[id])).rowCount>0;}
let busy=false;
export async function publicationTick(){
 const settings=config();if(!settings||busy)return;busy=true;let client,locked=false;
 try{client=await db.connect();const sql=(...args)=>client.query(...args);locked=(await sql('SELECT pg_try_advisory_lock(738264122) AS locked')).rows[0].locked;if(!locked)return;
  const row=(await sql("SELECT p.*,g.scope,g.publication FROM community_publications p JOIN games g ON g.id=p.game_id WHERE p.status IN ('queued','retry') AND p.next_attempt_at<=now() ORDER BY p.next_attempt_at LIMIT 1")).rows[0];if(!row)return;
  try{
   if(row.scope!=='community'||(row.kind==='game'?row.publication!=='pending':row.publication!=='published'))throw conflict('Game no longer eligible for community publication.');
   const checkpoint=async v=>sql('UPDATE community_publications SET pr_number=$2,head_sha=$3,merge_started=merge_started OR $4 WHERE id=$1',[row.id,v.pr_number,v.head_sha,!!v.merge_started]);
   const published=await publishApproved(row,settings,apiClient(settings),checkpoint);await syncCommunityGit(async fn=>{await sql('BEGIN');try{await fn(sql);await sql('COMMIT');}catch(error){await sql('ROLLBACK');throw error;}});if(!await gitContains(published.head_sha))throw Error('Waiting for local Git synchronization.');
   const doc=row.kind==='game'?gitGameManifest(row.game_id):row.path==='links.json'?gitLinkManifest(row.game_id):gitDocument(row.game_id,row.path);if(!doc)throw Error('Waiting for local knowledge synchronization.');
   // If a newer approved external change already exists, Git remains authoritative.
   await sql('BEGIN');try{
    if(row.kind==='proposal')await sql("UPDATE knowledge_proposals SET status='approved',merged_revision=$2,reviewed_by=$3,reviewed_at=now(),updated_at=now() WHERE id=$1 AND status='pending'",[row.id,doc.markdown===row.markdown?doc.revision:null,row.reviewer_id]);
    if(row.kind==='job'||row.kind==='game')await sql("UPDATE jobs SET status='done',reviewed_by=$2,reviewed_at=now(),updated_at=now() WHERE id=$1 AND status='review'",[row.id,row.reviewer_id]);
    if(row.kind==='game')await sql("UPDATE games SET publication='published',owner_id=NULL WHERE id=$1 AND scope='community' AND publication='pending'",[row.game_id]);
    await sql("UPDATE community_publications SET status='synced',markdown=NULL,error=NULL WHERE id=$1",[row.id]);await sql('COMMIT');
   }catch(error){await sql('ROLLBACK');throw error;}
  }catch(error){const status=error.conflict?'conflict':row.attempts>=5?'error':'retry';await sql('UPDATE community_publications SET status=$2,error=$3,attempts=attempts+1,next_attempt_at=now()+($4::int*interval \'1 second\') WHERE id=$1',[row.id,status,error.conflict?error.message:error.httpStatus?'GitHub API failed ('+error.httpStatus+').':'Knowledge publication failed; retry later.',Math.min(900,15*2**row.attempts)]);}
 }catch{reportBackgroundFailure('community publication worker');}finally{if(client){let broken=false;if(locked)try{await client.query('SELECT pg_advisory_unlock(738264122)');}catch{broken=true;}client.release(broken);}busy=false;}
}

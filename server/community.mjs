import {fetchSummaryPage,summaryStateSql} from './summary-page.mjs';
import {communityGitEnabled,gitBacked,gitDocument,documentFor,gitLinkManifest,gitLinksFor,linksFor} from './community-git.mjs';
import {gameIdentity,gameSlug,matchingCommunityGame} from './game-identity.mjs';
import {editLinks} from './community-links.mjs';
import {requestPublication,publicationStatus} from './community-publication.mjs';
import {replaceDocumentSections} from './document-sections.mjs';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {db,query,enqueue} from './store.mjs';
import {normalizeSource} from './live.mjs';
import {retryIngestionJob} from './job-limits.mjs';
import {invalidateGameKnowledge} from './knowledge-cache.mjs';
import {measureQuery} from './performance.mjs';

export const visibleGames="(g.scope='community' AND g.publication='published' OR g.owner_id=$1 AND g.publication IN ('published','pending'))";
export const publicGames="g.scope='community' AND g.publication='published'";
export const gameFields='g.id,g.title,g.genre,g.description,g.scope,g.publication,g.logo,g.release_date::text AS release_date';
export function publicationGameManifest(payload){return {title:payload.title,genre:payload.genre,description:payload.description,...(payload.releaseDate?{releaseDate:payload.releaseDate}:{})};}
export function visibleTo(game,player){return game?.publication==='published'&&game.scope==='community'||!!player&&game?.owner_id===player&&['published','pending'].includes(game.publication);}
export function needsReview(game){return game.scope==='community';}
export const logoSchema=z.string().max(450000).refine(s=>!s||/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(s),'Upload a PNG, JPEG or WebP logo.');
export const linkSchema=z.object({url:z.url().max(2000).refine(u=>!!normalizeSource({url:u},'web'),'Use a public HTTPS link'),title:z.string().trim().min(1).max(250)});
export async function getVisibleGame(id,player,sql=query){return (await sql('SELECT g.* FROM games g WHERE g.id=$2 AND '+visibleGames,[player??null,id])).rows[0];}
export async function getVisibleGameWithMembership(id,player,sql=query){return (await sql('SELECT g.*,EXISTS(SELECT 1 FROM player_games pg WHERE pg.player_id=$1 AND pg.game_id=g.id) AS in_library FROM games g WHERE g.id=$2 AND '+visibleGames,[player,id])).rows[0];}
export async function transaction(fn){const c=await db.connect(),sql=(...args)=>measureQuery(()=>c.query(...args));let broken=false;try{await sql('BEGIN');const result=await fn(sql);await sql('COMMIT');return result;}catch(e){try{await sql('ROLLBACK');}catch{broken=true;}throw e;}finally{c.release(broken);}}
const failure=(msg,status=409)=>Object.assign(Error(msg),{status});
// Serialize community creation and promotion to prevent competing submissions
// for the same title. Pending games belonging to others are never exposed.
async function assertUniqueCommunityGame(sql,title,excluding=null){
 if(!gameIdentity(title))throw failure('Enter a game title containing letters or numbers.',400);
 await sql('SELECT pg_advisory_xact_lock(738264123)');
 const games=(await sql("SELECT id,title,scope,publication FROM games WHERE scope='community' AND publication IN ('published','pending')")).rows;
 const existing=matchingCommunityGame(games.filter(g=>g.id!==excluding),title);
 if(existing)throw failure(existing.publication==='published'?'This game is already in the community catalog. Add it to your library instead.':'A community submission for this game is already awaiting review.');
}
async function createGameWithin(sql,player,input){
 const pending=input.scope==='community';
 if(pending)await assertUniqueCommunityGame(sql,input.title);
 const id=input.id.slice(0,60)+'-'+randomUUID().slice(0,8);
 await sql('INSERT INTO games(id,title,genre,description,scope,publication,owner_id,logo,release_date) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[id,input.title,input.genre,input.description,input.scope,pending?'pending':'published',player,input.logo||'',input.releaseDate||null]);
 await sql('INSERT INTO player_games(player_id,game_id) VALUES($1,$2)',[player,id]);
 if(pending)await insertReview(sql,player,id,'game',{title:input.title,genre:input.genre,description:input.description,...(input.releaseDate?{releaseDate:input.releaseDate}:{})},{before:'',markdown:'# '+input.title+'\n\n'+input.description+'\n\nGenre: '+input.genre+(input.releaseDate?'\nRelease date: '+input.releaseDate:''),summary:input.promoted?'Submit a local game to the community':'Add a new community game'});
 return {id,status:pending?'review':'published'};
}
export async function createGame(player,input,runTransaction=transaction){
 return runTransaction(sql=>createGameWithin(sql,player,input));
}
export async function promoteLocalGame(player,id,input,runTransaction=transaction){
 if(input.confirm!==true)throw failure('Confirm the public game metadata before submitting.',400);
 return runTransaction(async sql=>{
  const local=(await sql("SELECT id,title FROM games WHERE id=$1 AND owner_id=$2 AND scope='local' AND publication='published' FOR UPDATE",[id,player])).rows[0];
  if(!local)throw failure('Game not found',404);
  // Create a separate pending game. Never change the source scope or copy
  // any private documents, messages, progress, memory, source links or logo.
  return createGameWithin(sql,player,{id:gameSlug(local.title),title:local.title,genre:input.genre,description:input.description,releaseDate:input.releaseDate,scope:'community',promoted:true});
 });
}
async function insertReview(sql,player,game,kind,payload,result){
 const id=randomUUID();await sql("INSERT INTO jobs(id,player_id,game_id,kind,status,payload,result) VALUES($1,$2,$3,$4,'review',$5,$6)",[id,player,game,kind,JSON.stringify(payload),JSON.stringify(result)]);return id;
}
export async function submitLink(player,game,input,kind='source',{automatic=false,sql:existingSql}={}){
 const source=normalizeSource(input,kind==='hub'?'web':input.kind||'web');if(!source)throw failure('Invalid source URL',400);
 const save=async sql=>{
  const g=(await sql('SELECT * FROM games WHERE id=$1 FOR UPDATE',[game])).rows[0];if(!visibleTo(g,player))throw failure('Game not found',404);
  const table=kind==='hub'?'knowledge_hubs':'knowledge_sources';
  const gitLinks=gitLinksFor(game,g,kind);
  if(gitLinks!==null?gitLinks.some(link=>link.url===source.url):(await sql('SELECT 1 FROM '+table+' WHERE game_id=$1 AND url=$2',[game,source.url])).rowCount)return {status:'saved',url:source.url};
  if(needsReview(g)){
   const existing=(await sql("SELECT id FROM jobs WHERE game_id=$1 AND kind=$2 AND status='review' AND payload->>'url'=$3",[game,kind,source.url])).rows[0];
   if(existing)return {id:existing.id,status:'review',url:source.url};
   if(automatic&&(await sql("SELECT 1 FROM jobs WHERE game_id=$1 AND kind=$2 AND status='rejected' AND payload->>'url'=$3",[game,kind,source.url])).rowCount)return {status:'rejected',url:source.url};
   const id=await insertReview(sql,player,game,kind,source,{before:'',markdown:'- ['+source.title+']('+source.url+')',summary:kind==='hub'?'Add a prioritized KnowledgeHub link':'Add a source bookmark'});
   return {id,status:'review',url:source.url,created:true};
  }
  await mergeLink(sql,player,game,kind,source);return {status:'saved',url:source.url,created:true};
 };
 return existingSql?save(existingSql):transaction(save);
}
async function mergeLink(sql,player,game,kind,s){
 if(kind==='hub'){await sql('DELETE FROM knowledge_hub_removals WHERE game_id=$1 AND url=$2',[game,s.url]);await sql('INSERT INTO knowledge_hubs(id,game_id,url,title,added_by) VALUES($1,$2,$3,$4,$5) ON CONFLICT(game_id,url) DO NOTHING',[randomUUID(),game,s.url,s.title,player]);}
 else await sql('INSERT INTO knowledge_sources(id,game_id,url,title,kind,thumbnail,added_by) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(game_id,url) DO NOTHING',[randomUUID(),game,s.url,s.title,s.kind,s.thumbnail,player]);
 invalidateGameKnowledge(game);
}
export async function requestHubRemoval(player,game,hubId){
 return transaction(async sql=>{
  const g=(await sql('SELECT * FROM games WHERE id=$1 FOR UPDATE',[game])).rows[0];
  if(!visibleTo(g,player)||g.publication!=='published')throw failure('Game not found',404);
  const hub=(await linksFor(sql,game,g,'hub')).find(link=>link.id===hubId);
  if(!hub)throw failure('KnowledgeHub link not found',404);
  if(needsReview(g)){
   const existing=(await sql("SELECT id FROM jobs WHERE game_id=$1 AND kind='hub' AND status='review' AND payload->>'operation'='remove' AND payload->>'hubId'=$2",[game,hubId])).rows[0];
   if(existing)return {id:existing.id,status:'review'};
   const id=await insertReview(sql,player,game,'hub',{operation:'remove',hubId,url:hub.url,title:hub.title},{before:'- ['+hub.title+']('+hub.url+')',markdown:'',summary:'Remove KnowledgeHub link: '+hub.title});
   return {id,status:'review'};
  }
  await removeHub(sql,player,game,hub);return {status:'removed'};
 });
}
async function removeHub(sql,actor,game,hub){
 await sql('SELECT id FROM games WHERE id=$1 FOR UPDATE',[game]);
 const removed=await sql('DELETE FROM knowledge_hubs WHERE game_id=$1 AND id=$2 RETURNING url',[game,hub.hubId||hub.id]);
 if(!removed.rowCount)throw failure('KnowledgeHub link changed; submit a new proposal.');
 await sql('INSERT INTO knowledge_hub_removals(game_id,url,removed_by) VALUES($1,$2,$3) ON CONFLICT(game_id,url) DO UPDATE SET removed_by=EXCLUDED.removed_by,removed_at=now()',[game,removed.rows[0].url,actor]);
 invalidateGameKnowledge(game);
}
export async function mergeDocument(sql,job,result,actor=job.player_id,license=null){
 // Serialize new-document inserts and competing revisions for the same game.
 const lockedGame=(await sql('SELECT id,scope FROM games WHERE id=$1 FOR UPDATE',[job.game_id])).rows[0];
 if(gitBacked(lockedGame))throw failure('Community Markdown must be published through Git.');
 const current=(await sql('SELECT revision FROM documents WHERE game_id=$1 AND path=$2 FOR UPDATE',[job.game_id,result.path])).rows[0];
 if((current?.revision||0)!==result.baseRevision)throw failure('Document changed; retry to regenerate against the latest revision.');
 if(current)await sql('UPDATE documents SET markdown=$3,revision=revision+1,updated_at=now(),license=$4 WHERE game_id=$1 AND path=$2',[job.game_id,result.path,result.markdown,license]);
 else await sql('INSERT INTO documents(game_id,path,markdown,license) VALUES($1,$2,$3,$4)',[job.game_id,result.path,result.markdown,license]);
 await sql("UPDATE document_revisions SET kind='ingestion',actor_id=$4,contributor_id=$5,job_id=$6,summary=$7,provenance=$8 WHERE game_id=$1 AND path=$2 AND revision=$3",
 [job.game_id,result.path,result.baseRevision+1,actor??null,job.player_id??null,job.id??null,result.summary||'',JSON.stringify(result.provenance||{})]);
 await replaceDocumentSections(sql,job.game_id,result.path,result.baseRevision+1,result.markdown);
 invalidateGameKnowledge(job.game_id);
}
export async function submitDirectEdit(player,gameId,input){
 return transaction(async sql=>{
  const game=(await sql('SELECT * FROM games WHERE id=$1 FOR UPDATE',[gameId])).rows[0];
  if(!visibleTo(game,player))throw failure('Game not found',404);
  const current=await documentFor(sql,gameId,input.path,game,{lock:true});
  if(!current)throw failure('Document not found',404);
  if(current.revision!==input.baseRevision)throw failure('Document changed; reload before editing.',409);
  if(current.markdown===input.markdown)throw failure('No changes to propose.',400);
  const review=needsReview(game);
  if(review&&input.licenseGranted!==true)throw failure('Confirm the CC BY-SA grant for your original community contribution.',400);
  const id=randomUUID(),summary=String(input.summary||'').trim().slice(0,1000)||'Edit '+input.path;
  const result={path:input.path,markdown:input.markdown,summary,before:current.markdown,baseRevision:current.revision,gitBase:gitBacked(game),provenance:{url:input.source||'',method:'direct-edit'}};
  const payload={path:input.path,source:input.source||'',licenseGranted:review&&input.licenseGranted===true,directEdit:true};
  if(review){
   await sql("INSERT INTO jobs(id,player_id,game_id,kind,status,payload,result) VALUES($1,$2,$3,'ingestion','review',$4,$5)",[id,player,gameId,JSON.stringify(payload),JSON.stringify(result)]);
   return {id,status:'review'};
  }
  const job={id,player_id:player,game_id:gameId};
  await sql("INSERT INTO jobs(id,player_id,game_id,kind,status,payload,result) VALUES($1,$2,$3,'ingestion','running',$4,$5)",[id,player,gameId,JSON.stringify(payload),JSON.stringify(result)]);
  await mergeDocument(sql,job,result);
  await sql("UPDATE jobs SET status='done',updated_at=now() WHERE id=$1",[id]);
  return {id,status:'published',revision:current.revision+1};
 });
}
export async function reviewContribution(id,reviewer,action,{licenseVerified=false}={}){
 return transaction(async sql=>{
  if(!(await sql('SELECT 1 FROM players WHERE id=$1 AND admin=true',[reviewer])).rowCount)throw failure('Admin only',403);
  const job=(await sql("SELECT j.*,g.scope,g.publication FROM jobs j JOIN games g ON g.id=j.game_id WHERE j.id=$1 AND g.scope='community' AND j.kind IN ('ingestion','game','source','hub') FOR UPDATE OF j",[id])).rows[0];
  if(!job)throw failure('Contribution not found',404);
  if(communityGitEnabled()&&await publicationStatus(id,sql))throw failure('Publication already approved; use the publication retry control if needed.');
  if(action==='retry'){
   await retryIngestionJob(sql,job);return;
  }
  if(job.status!=='review')throw failure('Contribution is not awaiting review.');

  if(action==='approve'){
   if(job.kind!=='game'&&job.publication!=='published')throw failure('Approve the game first.');
   if(job.kind==='game')await assertUniqueCommunityGame(sql,job.payload.title,job.game_id);
   if(job.kind==='ingestion'){
    if(licenseVerified&&job.payload.licenseGranted!==true)throw failure('The contributor has not granted a guide license.',400);
    if(communityGitEnabled()){
     if(!licenseVerified||job.payload.licenseGranted!==true)throw failure('Confirm the original guide license before public Git publication.',400);
     const current=gitDocument(job.game_id,job.result.path);
     if(!job.result.gitBase||(current?.revision||0)!==job.result.baseRevision||(current?.markdown||'')!==job.result.before)throw failure('Knowledge changed or predates Git cutover; regenerate the contribution.');
     return requestPublication(sql,{id,kind:'job',game:job.game_id,path:job.result.path,markdown:job.result.markdown,before:current?.markdown??null,reviewer});
    }
    await mergeDocument(sql,job,job.result,reviewer,licenseVerified?'CC-BY-SA-4.0':null);
   }
   else if(job.kind==='game'&&communityGitEnabled())return requestPublication(sql,{id,kind:'game',game:job.game_id,path:'game.json',markdown:JSON.stringify(publicationGameManifest(job.payload),null,2)+'\n',before:null,reviewer});
   else if(job.kind==='game')await sql("UPDATE games SET publication='published',owner_id=NULL WHERE id=$1 AND publication='pending'",[job.game_id]);
   else if(communityGitEnabled()&&['hub','source'].includes(job.kind)){
    await sql('SELECT id FROM games WHERE id=$1 FOR UPDATE',[job.game_id]);
    if((await sql("SELECT 1 FROM community_publications WHERE game_id=$1 AND path='links.json' AND status IN ('queued','retry') LIMIT 1",[job.game_id])).rowCount)throw failure('Another link publication is in progress; try again after synchronization.');
    const manifest=gitLinkManifest(job.game_id);
    if(!manifest){
     const old=(await sql('SELECT EXISTS(SELECT 1 FROM knowledge_hubs WHERE game_id=$1 UNION ALL SELECT 1 FROM knowledge_sources WHERE game_id=$1) AS present',[job.game_id])).rows[0];
     if(old?.present)throw failure('Reconcile this game’s existing public links into links.json before approving new bookmarks.');
    }
    let markdown;try{markdown=editLinks(manifest?.data,job.kind,job.payload);}catch(error){throw failure(error.message);}
    return requestPublication(sql,{id,kind:'job',game:job.game_id,path:'links.json',markdown,before:manifest?.markdown??null,reviewer});
   }
   else if(job.kind==='hub'&&job.payload.operation==='remove')await removeHub(sql,reviewer,job.game_id,job.payload);
   else await mergeLink(sql,job.player_id,job.game_id,job.kind,job.payload);
  }else if(job.kind==='game'){
   await sql("UPDATE games SET publication='rejected' WHERE id=$1 AND publication='pending'",[job.game_id]);
   await sql("UPDATE jobs SET status='rejected',updated_at=now() WHERE game_id=$1 AND status='review' AND id<>$2",[job.game_id,id]);
  }
  await sql('UPDATE jobs SET status=$2,reviewed_by=$3,reviewed_at=now(),updated_at=now() WHERE id=$1',[id,action==='approve'?'done':'rejected',reviewer]);
 });
}

const positiveInt=(name,fallback,max)=>{const n=Number(process.env[name]);return Number.isInteger(n)&&n>0&&n<=max?n:fallback;};
export function proposalLimits(){
 return {pending:positiveInt('PROPOSAL_MAX_PENDING',10,100),daily:positiveInt('PROPOSAL_DAILY_LIMIT',30,1000)};
}
export async function submitProposal(player,gameId,input){
 const kind=input.kind;
 const result=await transaction(async sql=>{
  const game=(await sql('SELECT * FROM games WHERE id=$1 FOR UPDATE',[gameId])).rows[0];
  if(!game||game.scope!=='community'||game.publication!=='published')throw failure('Game not found',404);
  if(input.revisionOf){
   // Lock the original before checking for a successor so retries and concurrent
   // submissions cannot create branches or reuse someone else's review.
   const parent=(await sql("SELECT id,status FROM knowledge_proposals WHERE id=$1 AND author_player_id=$2 AND game_id=$3 AND path=$4 AND kind=$5 FOR UPDATE",[input.revisionOf,player,gameId,input.path,kind])).rows[0];
   if(!parent)throw failure('Contribution to revise not found.',404);
   if(parent.status!=='changes_requested')throw failure('This contribution is not awaiting changes.',409);
   const child=(await sql('SELECT id,status FROM knowledge_proposals WHERE revision_of=$1',[parent.id])).rows[0];
   if(child){
    if(child.status==='pending')return {id:child.id,status:child.status,duplicate:true};
    throw failure('A revised contribution was already submitted for this version.',409);
   }
  }
  const current=await documentFor(sql,gameId,input.path,game,{lock:true});
  if(!current)throw failure('Document not found',404);
  if(kind==='edit'){
   if(input.baseRevision!==current.revision)throw failure('Document changed; reload before editing.',409);
   if(current.markdown===input.markdown)throw failure('No changes to propose.',400);
   if(input.licenseGranted!==true)throw failure('Confirm the CC BY-SA grant for your original community contribution.',400);
  }else if(kind==='note'&&input.licenseGranted!==true)throw failure('Confirm the CC BY-SA grant for your original community contribution.',400);
  const limits=proposalLimits(),counts=(await sql("SELECT count(*) FILTER(WHERE status='pending')::int AS pending,count(*) FILTER(WHERE created_at>now()-interval '24 hours')::int AS daily FROM knowledge_proposals WHERE author_player_id=$1",[player])).rows[0];
  if(counts.pending>=limits.pending)throw failure('You have too many pending submissions. Wait for review before submitting more.',429);
  if(counts.daily>=limits.daily)throw failure('Daily submission limit reached. Try again tomorrow.',429);
  const dupParams=[player,gameId,input.path,kind,current.revision];
  let dupCondition="author_player_id=$1 AND game_id=$2 AND path=$3 AND kind=$4 AND base_revision=$5 AND status='pending'";
  if(kind==='edit'){dupParams.push(input.markdown);dupCondition+=' AND body_markdown=$6';}
  else if(kind==='note'){dupParams.push(input.note);dupCondition+=' AND note_text=$6';}
  else{dupParams.push(input.reason,input.note);dupCondition+=' AND report_reason=$6 AND note_text=$7';}
  const existing=input.revisionOf?null:(await sql('SELECT id FROM knowledge_proposals WHERE '+dupCondition+' ORDER BY created_at DESC LIMIT 1',dupParams)).rows[0];
  if(existing&&!input.revisionOf)return {id:existing.id,status:'pending',duplicate:true};
  const summary=kind==='edit'?(String(input.summary||'').trim().slice(0,1000)||'Edit '+input.path):kind==='note'?('Note on '+input.path):('Report: '+String(input.reason||'other').replaceAll('_',' '));
  const id=randomUUID();
  await sql("INSERT INTO knowledge_proposals(id,game_id,path,kind,base_revision,summary,body_markdown,note_text,quoted_text,report_reason,source_url,author_player_id,license_granted,revision_of) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)",
   [id,gameId,input.path,kind,current.revision,summary,kind==='edit'?input.markdown:null,kind==='edit'?null:input.note,kind==='edit'?null:(input.quotedText||''),kind==='report'?input.reason:null,input.source||'',player,kind!=='report'&&input.licenseGranted===true,input.revisionOf||null]);
  if(gitBacked(game)&&kind==='edit')await sql('UPDATE knowledge_proposals SET git_base_markdown=$2 WHERE id=$1',[id,current.markdown]);
  return {id,status:'pending',duplicate:false};
 });
 if(!result.duplicate){
  try{
   if(process.env.OPENROUTER_API_KEY)await enqueue(player,gameId,'proposal',{proposalId:result.id});
   else await query('UPDATE knowledge_proposals SET ai_assessment=$1 WHERE id=$2',[JSON.stringify({recommendation:'unavailable',reason:'Automated review unavailable; check evidence manually.'}),result.id]);
  }catch{await query('UPDATE knowledge_proposals SET ai_assessment=$1 WHERE id=$2',[JSON.stringify({recommendation:'unavailable',reason:'Automated review was not queued.'}),result.id]);}
 }
 return result.duplicate?{id:result.id,status:result.status,duplicate:true}:{id:result.id,status:result.status};
}
export async function listProposals({gameId=null,viewerId=null,includeAll=false,summaryOnly=false,id=null,page=null,sql=query}={}){
 const values=[viewerId||null];
 let where="g.scope='community' AND g.publication='published'";
 if(!includeAll){where+=" AND kp.status IN ('pending','changes_requested')";if(!id)where+=' AND revised.id IS NULL';}
 if(gameId){values.push(gameId);where+=' AND kp.game_id=$'+values.length;}
 if(id){values.push(id);where+=' AND kp.id=$'+values.length;}
 const git=communityGitEnabled();
 const revisionDetail=summaryOnly?'':",kp.revision_of,COALESCE(kp.author_player_id=$1,false) AS is_author,CASE WHEN "+(includeAll?'true':"revised.status IN ('pending','changes_requested')")+' THEN revised.id ELSE NULL END AS replacement_id';
 const detail=summaryOnly?'':git?",kp.body_markdown,kp.note_text,kp.quoted_text,kp.git_base_markdown AS base_markdown":",kp.body_markdown,kp.note_text,kp.quoted_text,d.markdown AS current_markdown,COALESCE(dr.markdown,CASE WHEN d.revision=kp.base_revision THEN d.markdown END) AS base_markdown";
 const revisionJoin=summaryOnly||git?'':'LEFT JOIN document_revisions dr ON dr.game_id=kp.game_id AND dr.path=kp.path AND dr.revision=kp.base_revision';
 const projection=`SELECT kp.id,kp.game_id,g.title AS game_title,kp.path,kp.kind,kp.base_revision,kp.summary,kp.report_reason,kp.source_url,kp.license_granted,kp.status,kp.ai_assessment,kp.merged_revision,kp.created_at,kp.updated_at,kp.reviewed_at,kp.review_reason,(revised.id IS NOT NULL) AS revised${revisionDetail},
  COALESCE(p.username,'Contributor') AS author,COALESCE(reviewer.username,CASE WHEN kp.reviewed_by IS NOT NULL THEN 'Reviewer' END) AS reviewer,${git?'NULL::int':'d.revision'} AS current_revision${detail}${git?",cp.status AS publication_status,cp.pr_number AS pr_number,cp.error AS publication_error":''},
  (SELECT count(*)::int FROM knowledge_proposal_votes v WHERE v.proposal_id=kp.id AND v.value=1) AS upvotes,
  (SELECT count(*)::int FROM knowledge_proposal_votes v WHERE v.proposal_id=kp.id AND v.value=-1) AS downvotes,
  COALESCE((SELECT v.value FROM knowledge_proposal_votes v WHERE v.proposal_id=kp.id AND v.player_id=$1),0) AS my_vote
  FROM knowledge_proposals kp JOIN games g ON g.id=kp.game_id JOIN players p ON p.id=kp.author_player_id
  LEFT JOIN players reviewer ON reviewer.id=kp.reviewed_by
  LEFT JOIN knowledge_proposals revised ON revised.revision_of=kp.id
  ${git?'LEFT JOIN community_publications cp ON cp.id=kp.id':'LEFT JOIN documents d ON d.game_id=kp.game_id AND d.path=kp.path'}
  ${revisionJoin}
  WHERE ${where}`;
 const order=summaryOnly?'CASE WHEN upvotes+downvotes=0 THEN -1 ELSE upvotes::float/(upvotes+downvotes) END DESC,upvotes+downvotes DESC,created_at DESC,id':'created_at DESC,id';
 const checkGitRevision=git&&['pending','stale'].includes(page?.status);
 const accept=checkGitRevision?p=>{
  const doc=gitDocument(p.game_id,p.path);
  const stale=p.status==='stale'||p.status==='pending'&&!p.publication_status&&p.kind==='edit'&&doc?.revision!=null&&Number(doc.revision)!==Number(p.base_revision);
  return page.status==='stale'?stale:!stale;
 }:undefined;
 const filters={state:summaryStateSql({publication:git,revised:true,revision:!git}),...(checkGitRevision?{states:page.status==='stale'?['pending','stale']:['pending','review'],accept}:{})};
 const batch=page&&summaryOnly?await fetchSummaryPage(sql,projection,values,page,order,['summary','game_title','path','author'],filters):null;
 const rows=batch?.items??(await sql('SELECT * FROM ('+projection+') ranked ORDER BY '+order+' LIMIT 200',values)).rows;
 if(git)for(const p of rows){const doc=gitDocument(p.game_id,p.path);p.current_revision=doc?.revision??null;if(!summaryOnly)p.current_markdown=doc?.markdown??null;if(!includeAll){delete p.publication_error;}}
 return batch??rows;
}
export async function readProposal(id,viewer=null,sql=query){
 const rows=await listProposals({id,viewerId:viewer?.id,includeAll:viewer?.admin===true,sql});
 if(!rows.length)throw failure('Contribution not found',404);
 return rows[0];
}
// Discussion follows the proposal's public visibility. Private jobs have no thread.
export async function listProposalComments(id,viewer,before=null,sql=query){
 const {rows}=await sql(`SELECT c.id::text,c.message,c.created_at,c.author
  FROM knowledge_proposals kp JOIN games g ON g.id=kp.game_id
  LEFT JOIN LATERAL (
   SELECT kpc.id,kpc.message,kpc.created_at,COALESCE(p.username,'Contributor') AS author
   FROM knowledge_proposal_comments kpc JOIN players p ON p.id=kpc.player_id
   WHERE kpc.proposal_id=kp.id AND ($3::bigint IS NULL OR kpc.id<$3::bigint)
   ORDER BY kpc.id DESC LIMIT 41
  ) c ON true
  WHERE kp.id=$1 AND g.scope='community' AND g.publication='published'
    AND ($2::boolean OR kp.status IN ('pending','changes_requested'))
  ORDER BY c.id DESC NULLS LAST`,[id,viewer?.admin===true,before]);
 if(!rows.length)throw failure('Contribution not found',404);
 const items=rows.filter(row=>row.id!=null).slice(0,40);
 return {items,next:rows.length>40?items.at(-1).id:null};
}
export async function addProposalComment(id,player,message){
 if(typeof message!=='string'||!message.trim()||message.trim().length>2000)throw failure('Enter a comment up to 2000 characters.',400);
 return transaction(async sql=>{
  const row=(await sql("SELECT kp.status FROM knowledge_proposals kp JOIN games g ON g.id=kp.game_id WHERE kp.id=$1 AND g.scope='community' AND g.publication='published' FOR UPDATE OF kp",[id])).rows[0];
  if(!row)throw failure('Contribution not found',404);
  if(!['pending','changes_requested'].includes(row.status)||communityGitEnabled()&&await publicationStatus(id,sql)||(await sql('SELECT 1 FROM knowledge_proposals WHERE revision_of=$1',[id])).rowCount)throw failure('Discussion is closed.',409);
  return (await sql(`WITH inserted AS (
   INSERT INTO knowledge_proposal_comments(proposal_id,player_id,message) VALUES($1,$2,$3)
   RETURNING id,player_id,message,created_at
  ) SELECT i.id::text,i.message,i.created_at,COALESCE(p.username,'Contributor') AS author
    FROM inserted i JOIN players p ON p.id=i.player_id`,[id,player,message.trim()])).rows[0];
 });
}
export async function voteProposal(player,id,value){
 if(![-1,0,1].includes(value))throw failure('Invalid vote.',400);
 return transaction(async sql=>{
  const row=(await sql("SELECT kp.id,kp.status FROM knowledge_proposals kp JOIN games g ON g.id=kp.game_id WHERE kp.id=$1 AND g.scope='community' AND g.publication='published' FOR UPDATE OF kp",[id])).rows[0];
  if(!row)throw failure('Submission not found',404);
  if(row.status!=='pending')throw failure('Submission is no longer open.',409);
  if(communityGitEnabled()&&await publicationStatus(id,sql))throw failure('Voting closed when publication was approved.',409);
  if(value===0)await sql('DELETE FROM knowledge_proposal_votes WHERE proposal_id=$1 AND player_id=$2',[id,player]);
  else await sql('INSERT INTO knowledge_proposal_votes(proposal_id,player_id,value) VALUES($1,$2,$3) ON CONFLICT(proposal_id,player_id) DO UPDATE SET value=EXCLUDED.value,updated_at=now()',[id,player,value]);
  const counts=(await sql('SELECT (SELECT count(*)::int FROM knowledge_proposal_votes WHERE proposal_id=$1 AND value=1) AS upvotes,(SELECT count(*)::int FROM knowledge_proposal_votes WHERE proposal_id=$1 AND value=-1) AS downvotes',[id])).rows[0];
  return {...counts,myVote:value};
 });
}
export async function reviewProposal(id,reviewer,action,{reason=""}={}){
 return transaction(async sql=>{
  if(!(await sql('SELECT 1 FROM players WHERE id=$1 AND admin=true',[reviewer])).rowCount)throw failure('Admin only',403);
  const proposal=(await sql("SELECT kp.*,g.scope,g.publication FROM knowledge_proposals kp JOIN games g ON g.id=kp.game_id WHERE kp.id=$1 AND g.scope='community' FOR UPDATE OF kp",[id])).rows[0];
  if(!proposal)throw failure('Submission not found',404);
  if(proposal.status!=='pending')throw failure('Submission is not awaiting review.');
  if(communityGitEnabled()&&await publicationStatus(id,sql))throw failure('Publication already approved; use the publication retry control if needed.');
  if(action==='reject'||action==='request-changes'){
   if(!String(reason||'').trim())throw failure('Enter a reason for this review decision.',400);
   if(action==='request-changes'&&proposal.publication!=='published')throw failure('Game is not published.');
   const status=action==='reject'?'rejected':'changes_requested';
   await sql("UPDATE knowledge_proposals SET status=$4,reviewed_by=$2,reviewed_at=now(),updated_at=now(),review_reason=$3 WHERE id=$1",[id,reviewer,String(reason).trim().slice(0,1000),status]);
   return {status};
  }
  if(action!=='approve')throw failure('Unsupported review action.',400);
  if(proposal.publication!=='published')throw failure('Game is not published.');
  if(proposal.kind==='edit'){
   const current=communityGitEnabled()?gitDocument(proposal.game_id,proposal.path):(await sql('SELECT revision FROM documents WHERE game_id=$1 AND path=$2 FOR UPDATE',[proposal.game_id,proposal.path])).rows[0];
   if(!current||current.revision!==proposal.base_revision||communityGitEnabled()&&current.markdown!==proposal.git_base_markdown){
    await sql("UPDATE knowledge_proposals SET status='stale',reviewed_by=$2,reviewed_at=now(),updated_at=now() WHERE id=$1",[id,reviewer]);
    return {status:'stale'};
   }
   if(communityGitEnabled()){
    if(!proposal.license_granted)throw failure('Confirm the original guide license.',400);
    return requestPublication(sql,{id,kind:'proposal',game:proposal.game_id,path:proposal.path,markdown:proposal.body_markdown,before:current.markdown,reviewer});
   }
   await mergeDocument(sql,{id:null,player_id:proposal.author_player_id,game_id:proposal.game_id},{path:proposal.path,markdown:proposal.body_markdown,baseRevision:proposal.base_revision,summary:proposal.summary||'Visitor edit '+proposal.path,provenance:{url:proposal.source_url||'',method:'visitor-proposal',proposalId:id}},reviewer,'CC-BY-SA-4.0');
   await sql("UPDATE knowledge_proposals SET status='approved',merged_revision=$2,reviewed_by=$3,reviewed_at=now(),updated_at=now(),review_reason=$4 WHERE id=$1",[id,proposal.base_revision+1,reviewer,String(reason).trim().slice(0,1000)]);
   return {status:'approved',revision:proposal.base_revision+1};
  }
  await sql("UPDATE knowledge_proposals SET status='approved',reviewed_by=$2,reviewed_at=now(),updated_at=now(),review_reason=$3 WHERE id=$1",[id,reviewer,String(reason).trim().slice(0,1000)]);
  return {status:'approved'};
 });
}

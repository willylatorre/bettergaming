import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, ExternalLink, GitPullRequest, Send, Sparkles, ThumbsDown, ThumbsUp, X } from 'lucide-react';
import { Header } from './public-header.jsx';
import { api } from './api.mjs';
import { lineDiff } from './diff.mjs';
import { signInUrl } from './routes.mjs';
import {reviewState,approvalRatio,rankedContributions} from './contribution-ranking.mjs';
import './catalog.css';
import './contributions-table.css';

const MarkdownEditor = React.lazy(() => import('./markdown-editor.jsx').then(module => ({ default: module.MarkdownEditor })));

const kindLabel = { edit: 'Edit', note: 'Note', report: 'Report', ingestion:'Knowledge edit',source:'Source',hub:'KnowledgeHub',game:'New game' };
const statusLabel={publishing:'Publishing',publication_failed:'Publication blocked',pending:'Pending',review:'Pending review',approved:'Approved',done:'Merged',rejected:'Rejected',stale:'Stale',failed:'Failed',queued:'Queued',running:'Processing',withdrawn:'Withdrawn',changes_requested:'Changes requested',revised:'Revised'};
const reasonLabel = { inaccurate: 'Inaccurate', outdated: 'Outdated', unverified: 'Unsupported / unverified claim', broken_source: 'Broken source', other: 'Other' };

function ProposalDiff({ before = '', after = '' }) {
  const rows = lineDiff(before, after);
  return <div className="text-diff" aria-label="Proposed text diff">{rows.map((r, i) => <div className={'diff-line ' + r.type} key={i}><span>{r.type === 'add' ? '+' : r.type === 'remove' ? '-' : ' '}</span><code>{r.text || ' '}</code></div>)}</div>;
}

function Assessment({ assessment }) {
  if (!assessment) return <p className="submission-assessment muted"><Sparkles size={14} /> AI assessment pending…</p>;
  const recommendation = assessment.recommendation || 'unavailable';
  return <div className="review-evaluation">
    <strong><Sparkles size={14} /> AI assessment: {recommendation.replaceAll('_', ' ')}</strong>
    <span className={'contribution-safety '+(assessment.safety||'unknown')}>Safety: {(assessment.safety||'unknown').replaceAll('_',' ')}</span>
    <span>{assessment.confidence != null ? Math.round(assessment.confidence * 100) + '% confidence · ' : ''}{assessment.reason}</span>
    {assessment.evidence?.length > 0 && <small>Evidence: {assessment.evidence.join('; ')}</small>}
    {assessment.conflicts?.length > 0 && <small>Conflicts: {assessment.conflicts.join('; ')}</small>}
    {assessment.spoilers && <small>Potential spoilers</small>}
    <small>Recommendation only; a person decides whether to publish.</small>
  </div>;
}

export function PublicationStatus({item,onRetry,busy}){
 if(!item.publication_status)return null;
 return <div className="submission-meta"><span className="status">GitHub: {item.publication_status==='synced'?'merged':item.publication_status}</span>{item.pr_number&&<a href={'https://github.com/willylatorre/bettergaming-knowledge/pull/'+item.pr_number} target="_blank" rel="noopener noreferrer">PR #{item.pr_number} <ExternalLink size={12}/></a>}{item.publication_error&&<p className="error">{item.publication_error}</p>}{onRetry&&['error','conflict'].includes(item.publication_status)&&<button className="secondary" disabled={busy} onClick={()=>onRetry(item)}>Retry publication</button>}</div>;
}
export function SubmissionCard({ proposal: p, me, onVote, onDecision, onPublicationRetry, busy }) {
  const publicPath = typeof location !== 'undefined' ? location.pathname + location.search + location.hash : '/games';
  const signedIn = !!me;
  const [reason,setReason]=useState(''),[reviewAction,setReviewAction]=useState('');
  const state=reviewState(p),stale=state==='stale';
  const base=p.base_markdown??(p.current_revision==null||Number(p.current_revision)===Number(p.base_revision)?p.current_markdown:null);
  return <article className="submission-card">
    <div className="submission-head">
      <div>
        <div className="submission-meta"><span className="submission-kind">{kindLabel[p.kind] || p.kind}</span><span className={'status ' + state}>{state === 'pending' ? 'Pending · unverified' : statusLabel[state]||state}</span>{p.status === 'approved' && p.merged_revision && <span className="knowledge-revision">Revision {p.merged_revision}</span>}</div>
        <h3>{p.summary || kindLabel[p.kind]}</h3>
        <p className="muted submission-byline">
          {p.game_title && <a href={'/games/' + p.game_id + '#doc=' + encodeURIComponent(p.path)}>{p.game_title}</a>}
          <span>{p.path}</span><span>by {p.author || 'Contributor'}</span><span>{new Date(p.created_at).toLocaleDateString()}</span>
        </p>
      </div>
      <div className="submission-votes" aria-label="Community votes">
        {signedIn ? <>
          <button type="button" className={'vote-button' + (p.my_vote === 1 ? ' active' : '')} disabled={!!busy || state !== 'pending'} onClick={() => onVote?.(p, p.my_vote === 1 ? 0 : 1)} aria-label="Thumbs up" aria-pressed={p.my_vote === 1}><ThumbsUp size={15} /><span>{p.upvotes || 0}</span></button>
          <button type="button" className={'vote-button' + (p.my_vote === -1 ? ' active' : '')} disabled={!!busy || state !== 'pending'} onClick={() => onVote?.(p, p.my_vote === -1 ? 0 : -1)} aria-label="Thumbs down" aria-pressed={p.my_vote === -1}><ThumbsDown size={15} /><span>{p.downvotes || 0}</span></button>
        </> : <>
          <a className="vote-button" href={signInUrl(publicPath)} aria-label="Sign in to vote up"><ThumbsUp size={15} /><span>{p.upvotes || 0}</span></a>
          <a className="vote-button" href={signInUrl(publicPath)} aria-label="Sign in to vote down"><ThumbsDown size={15} /><span>{p.downvotes || 0}</span></a>
        </>}
      </div>
    </div>
    {p.kind==='edit'&&<><p className="muted">Proposed against revision {p.base_revision??'—'}{p.current_revision!=null?' · Current revision '+p.current_revision:''}</p>{stale&&<p className="error" role="alert">This proposal is stale. It cannot overwrite the newer revision.</p>}{base!=null?<ProposalDiff before={base} after={p.body_markdown||''}/>:<p className="muted">Original revision unavailable; the proposed diff cannot be shown accurately.</p>}</>}
    {p.kind === 'note' && <div className="submission-body"><p>{p.note_text}</p>{p.quoted_text && <blockquote>{p.quoted_text}</blockquote>}</div>}
    {p.kind === 'report' && <div className="submission-body"><p><strong>Reason:</strong> {reasonLabel[p.report_reason] || p.report_reason}</p><p>{p.note_text}</p>{p.quoted_text && <blockquote>{p.quoted_text}</blockquote>}</div>}
    {p.source_url && <a className="submission-source" href={p.source_url} target="_blank" rel="noopener noreferrer">View source <ExternalLink size={13} /></a>}
    <Assessment assessment={p.ai_assessment} />
    {p.reviewed_at&&<p className="muted">Reviewed by {p.reviewer||'Reviewer'} on {new Date(p.reviewed_at).toLocaleDateString()}{p.review_reason?' · '+p.review_reason:''}</p>}
    {p.revision_of&&<p className="muted"><a href={'/contributions?id='+encodeURIComponent(p.revision_of)}>View previous version and discussion</a></p>}
    {state==='revised'&&<p className="notice">A revised proposal was submitted. {p.replacement_id&&<a href={'/contributions?id='+encodeURIComponent(p.replacement_id)}>View revised proposal</a>}</p>}
    {state==='changes_requested'&&<p className="notice">The reviewer requested changes. The contributor can submit a revised version for fresh review.</p>}
    {me?.admin&&p.publication_status&&<PublicationStatus item={p} onRetry={onPublicationRetry} busy={busy}/>}
    {me?.admin && p.status === 'pending' && !p.publication_status && <div className="actions submission-actions">
      <button type="button" className="primary contribution-approve" disabled={!!busy||stale} onClick={() => onDecision?.(p, 'approve', '')}><Check size={15} /> {p.kind === 'edit' ? 'Approve & merge' : 'Approve'}</button>
      <button type="button" className="secondary" disabled={!!busy} onClick={()=>{setReviewAction(reviewAction==='request-changes'?'':'request-changes');setReason('')}}>Request changes</button>
      <button type="button" className="secondary" disabled={!!busy} onClick={()=>{setReviewAction(reviewAction==='reject'?'':'reject');setReason('')}}>Reject</button>
      {reviewAction&&<form className="contribution-reject" onSubmit={e=>{e.preventDefault();onDecision?.(p,reviewAction,reason.trim())}}><label>{reviewAction==='reject'?'Reason for rejection':'What should the contributor change?'}<textarea required value={reason} onChange={e=>setReason(e.target.value)} maxLength={1000}/></label><button type="submit" className="secondary" disabled={!!busy||!reason.trim()}>{reviewAction==='reject'?'Confirm rejection':'Confirm changes requested'}</button></form>}
    </div>}
  </article>;
}

function VoteButtons({item:p,me,onVote,busy}){
 const ratio=approvalRatio(p);
 if(p.adminJob)return <span className="muted">Reviewer only</span>;
 const path=typeof location!=='undefined'?location.pathname+location.search:'/contributions';
 return <div className="contribution-vote-cell"><div className="submission-votes">{[1,-1].map(value=>{
 const Icon=value===1?ThumbsUp:ThumbsDown,count=value===1?p.upvotes:p.downvotes,label=value===1?'Thumbs up':'Thumbs down';
 return me?<button key={value} className={'vote-button'+(p.my_vote===value?' active':'')} type="button" disabled={busy||reviewState(p)!=='pending'} aria-label={label+' '+p.summary} aria-pressed={p.my_vote===value} onClick={()=>onVote?.(p,p.my_vote===value?0:value)}><Icon size={15}/>{count||0}</button>:<a key={value} className="vote-button" href={signInUrl(path)} aria-label={'Sign in to vote '+(value===1?'up':'down')}><Icon size={15}/>{count||0}</a>
 })}</div><small>{ratio===null?'No votes':Math.round(ratio*100)+'% positive'}</small></div>;
}
export function ContributionsTable({items,me,onVote,busyId,showAll=false,remote=null,gameOptions=[],fixedGame=null,more=false,loading=false}){
 const [search,setSearch]=useState(''),[status,setStatus]=useState(showAll?'active':'all'),[game,setGame]=useState(''),[kind,setKind]=useState(''),[sort,setSort]=useState('ratio');
 const games=remote?gameOptions.map(g=>[g.id,g.title]):[...new Map(items.map(i=>[i.game_id,i.game_title])).entries()].sort((a,b)=>String(a[1]).localeCompare(String(b[1])));
 const kinds=remote?(showAll?Object.keys(kindLabel):['edit','note','report']):[...new Set(items.map(i=>i.kind))];
 const states=showAll?Object.keys(statusLabel).filter(s=>!['pending','review'].includes(s)):['changes_requested','stale','publishing','publication_failed'];
 const filtered=rankedContributions(items,{sort,status,game,kind,search:remote?'':search});
 useEffect(()=>{
  if(!remote)return;
  const timer=setTimeout(()=>remote({search:search.trim(),sort,status,game,kind}),250);
  return()=>clearTimeout(timer);
 },[search,sort,status,game,kind,remote]);
 return <div className="contribution-table-panel">
  <div className="contribution-toolbar"><label>Search<input type="search" maxLength={200} placeholder="Search contributions…" value={search} onChange={e=>setSearch(e.target.value)}/></label>{!fixedGame&&<label>Game<select value={game} onChange={e=>setGame(e.target.value)}><option value="">All games</option>{games.map(([id,title])=><option key={id} value={id}>{title||id}</option>)}</select></label>}<label>Type<select value={kind} onChange={e=>setKind(e.target.value)}><option value="">All types</option>{kinds.map(k=><option value={k} key={k}>{kindLabel[k]||k}</option>)}</select></label><label>Status<select value={status} onChange={e=>setStatus(e.target.value)}>{showAll&&<option value="active">Active & failed</option>}<option value="pending">Awaiting review</option><option value="all">All states</option>{states.map(s=><option key={s} value={s}>{statusLabel[s]||s}</option>)}</select></label><label>Order<select value={sort} onChange={e=>setSort(e.target.value)}><option value="ratio">Approval ratio</option><option value="newest">Newest first</option></select></label></div>
  <div className="contribution-count" role="status">{remote?filtered.length+' loaded matches':filtered.length+' of '+items.length+' contributions'}</div>
  <div className="contribution-table-scroll" role="region" aria-label="Community contributions" tabIndex={0}><table className="contribution-table"><thead><tr><th scope="col">Contribution</th><th scope="col">Game</th><th scope="col">Community vote</th><th scope="col">AI judge</th><th scope="col">Status</th><th scope="col">Submitted</th><th scope="col">Review</th></tr></thead><tbody>{filtered.map(p=>{
   const href=p.adminJob?'/community/review?job='+encodeURIComponent(p.id):'/contributions?id='+encodeURIComponent(p.id),assessment=p.ai_assessment;
   const state=reviewState(p);
   return <tr key={(p.adminJob?'job:':'proposal:')+p.id}><td><a className="contribution-title" href={href}>{p.summary||kindLabel[p.kind]||p.kind}</a><small>{kindLabel[p.kind]||p.kind}{p.path?' · '+p.path:''}{p.author?' · '+p.author:''}</small></td><td>{p.game_title}</td><td><VoteButtons item={p} me={me} onVote={onVote} busy={busyId===p.id}/></td><td><span className={'contribution-safety '+(assessment?.safety||'unknown')}>{assessment?(assessment.safety||'unknown').replaceAll('_',' '):'Pending'}</span><small>{assessment?.recommendation?'Recommendation: '+assessment.recommendation.replaceAll('_',' '):'Not assessed'}</small></td><td><span className={'status '+state}>{statusLabel[state]||state}</span>{p.status==='failed'&&p.error&&<small className="error">{p.error}</small>}{p.publication_status&&<small>GitHub: {p.publication_status}{p.pr_number?' · #'+p.pr_number:''}</small>}</td><td>{new Date(p.created_at).toLocaleDateString()}</td><td><a className={'contribution-review-link '+(me?.admin&&['pending','review'].includes(state)?'is-admin':'')} href={href}>{me?.admin&&['pending','review'].includes(state)?'Review':'View'} <GitPullRequest size={14}/></a></td></tr>;
  })}</tbody></table>{!filtered.length&&!loading&&<p className="contribution-empty muted">{more?'No matches in this batch. Load more to continue.':'No matching contributions.'}</p>}</div>
 </div>;
}
const jobRow=j=>({id:j.id,adminJob:true,game_id:j.game_id,game_title:j.title,kind:j.kind,status:j.status,summary:j.result?.summary||kindLabel[j.kind]||j.kind,path:j.result?.path||j.path,error:j.error,created_at:j.created_at,ai_assessment:j.result?.evaluation,publication_status:j.publication_status,pr_number:j.pr_number});
export function SubmissionsPanel({gameId=null,me=null,refreshKey=0,notify,showAll=false}){
 const all=Boolean(showAll&&me?.admin);
 return <PagedPanel key={JSON.stringify([gameId,me?.id,all,refreshKey])} gameId={gameId} me={me} notify={notify} all={all}/>;
}
function PagedPanel({gameId,me,notify,all}){
 const [filter,setFilter]=useState({search:'',sort:'ratio',status:all?'active':'all',game:'',kind:''});
 const change=React.useCallback(next=>setFilter(old=>Object.keys(next).every(k=>old[k]===next[k])?old:next),[]);
 const [gameOptions,setGameOptions]=useState([]);
 useEffect(()=>{if(gameId)return;const controller=new AbortController();api('/api/community/submissions/filters'+(all?'?all=1':''),undefined,{signal:controller.signal}).then(rows=>{if(!controller.signal.aborted)setGameOptions(rows)}).catch(()=>{});return()=>controller.abort();},[gameId,all]);
 const [items,setItems]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[busyId,setBusyId]=useState('');
 const [more,setMore]=useState(false),loader=React.useRef(null);
 useEffect(()=>{
  const controller=new AbortController(),{signal}=controller;
  let proposals=0,jobs=all?0:null,pending=false,timer;
  const activeJobs=new Set();
  setItems([]);setMore(false);setError('');
  function request(admin,offset){
   const params=new URLSearchParams({summary:'1',offset:String(offset),q:filter.search,sort:filter.sort,status:filter.status,kind:filter.kind});
   if(gameId||filter.game)params.set('game',gameId||filter.game);
   if(all)params.set('all','1');
   return api((admin?'/api/admin/jobs?':'/api/community/submissions?')+params,undefined,{signal});
  }
  function merge(rows){
   setItems(old=>{
    const key=row=>(row.adminJob?'job:':'proposal:')+row.id;
    const byId=new Map(old.map(row=>[key(row),row]));
    for(const row of rows)byId.set(key(row),row);
    return [...byId.values()];
   });
  }
  function applyJobs(rows){
   for(const job of rows){
    if(['queued','running'].includes(job.status))activeJobs.add(job.id);
    else activeJobs.delete(job.id);
   }
   merge(rows.map(jobRow));
  }
  function schedule(){
   clearTimeout(timer);
   if(!signal.aborted&&activeJobs.size)timer=setTimeout(poll,4000);
  }
  async function poll(){
   try{
    const ids=[...activeJobs];
    for(let i=0;i<ids.length;i+=50){
     const batch=ids.slice(i,i+50),params=new URLSearchParams({summary:'1',ids:batch.join(',')});
     const rows=await api('/api/admin/jobs?'+params,undefined,{signal});
     if(signal.aborted)return;
     const found=new Set(rows.map(j=>j.id));
     const removed=new Set(batch.filter(id=>!found.has(id)));
     for(const id of removed)activeJobs.delete(id);
     if(removed.size)setItems(old=>old.filter(item=>!item.adminJob||!removed.has(item.id)));
     applyJobs(rows);
    }
   }catch(e){if(!signal.aborted)setError(e.message);}
   finally{schedule();}
  }
  async function load(){
   if(pending||signal.aborted)return;
   pending=true;setLoading(true);setError('');
   try{
    const [p,j]=await Promise.all([proposals===null?null:request(false,proposals),jobs===null?null:request(true,jobs)]);
    if(signal.aborted)return;
    if(p){merge(p.items);proposals=p.next;}
    if(j){applyJobs(j.items);jobs=j.next;schedule();}
    setMore(proposals!==null||jobs!==null);
   }catch(e){if(!signal.aborted){setError(e.message);setMore(true);}}
   finally{pending=false;if(!signal.aborted)setLoading(false);}
  }
  loader.current=load;void load();
  return()=>{controller.abort();clearTimeout(timer);loader.current=null;};
 },[gameId,all,filter]);
 async function vote(p,value){
  const owner=loader.current;
  setBusyId(p.id);setError('');
  try{
   const result=await api('/api/proposals/'+p.id+'/vote',{value});
   if(owner===loader.current)setItems(old=>old.map(item=>item.id===p.id&&!item.adminJob?{...item,...result,my_vote:result.myVote}:item));
  }catch(e){if(owner===loader.current){setError(e.message);notify?.(e.message);}}
  finally{setBusyId('');}
 }
 return <div className="submissions-panel">
  {error&&<p className="error" role="alert">{error}</p>}
  <ContributionsTable items={items} me={me} onVote={vote} busyId={busyId} showAll={all} remote={change} gameOptions={gameOptions} fixedGame={gameId} more={more} loading={loading}/>
  {loading?<p className="muted" role="status">Loading contributions…</p>:more&&<button className="secondary" onClick={()=>loader.current?.()}>Load more contributions</button>}
 </div>;
}
function ProposalDiscussion({proposal,me}){
 const [comments,setComments]=useState([]),[next,setNext]=useState(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(true),[error,setError]=useState('');
 const path='/api/community/submissions/'+encodeURIComponent(proposal.id)+'/comments';
 const open=['pending','changes_requested'].includes(proposal.status)&&!proposal.publication_status&&!proposal.revised;
 useEffect(()=>{
  const controller=new AbortController();
  api(path,undefined,{signal:controller.signal}).then(page=>{setComments(page.items);setNext(page.next)}).catch(e=>{if(!controller.signal.aborted)setError(e.message)}).finally(()=>{if(!controller.signal.aborted)setBusy(false)});
  return ()=>controller.abort();
 },[path]);
 async function older(){
  setBusy(true);setError('');
  try{const page=await api(path+'?before='+encodeURIComponent(next));setComments(old=>[...old,...page.items]);setNext(page.next)}
  catch(e){setError(e.message)}finally{setBusy(false)}
 }
 async function send(event){
  event.preventDefault();if(!message.trim()||busy)return;
  setBusy(true);setError('');
  try{const comment=await api(path,{message:message.trim()});setComments(old=>[comment,...old]);setMessage('')}
  catch(e){setError(e.message)}finally{setBusy(false)}
 }
 return <section className="submission-card contribution-discussion">
  <h3>Discussion</h3>
  {error&&<p className="error" role="alert">{error}</p>}
  {open&&me?<form className="stack" onSubmit={send}><label>Comment<textarea maxLength={2000} rows={3} value={message} onChange={e=>setMessage(e.target.value)} placeholder="Discuss this proposal…" required/></label><p className="muted">Comments are public. Keep personal information and private source material out of the discussion.</p><div className="actions"><button className="primary" disabled={busy||!message.trim()}>Post comment</button></div></form>:open?<a href={signInUrl('/contributions?id='+encodeURIComponent(proposal.id))}>Sign in to join the discussion</a>:<p className="muted">Discussion closed.</p>}
  {comments.map(c=><article key={c.id} className="contribution-comment"><div className="submission-meta"><strong>{c.author}</strong><time dateTime={c.created_at}>{new Date(c.created_at).toLocaleString()}</time></div><p>{c.message}</p></article>)}
  {busy&&<p className="muted" role="status">Loading discussion…</p>}
  {!busy&&!comments.length&&!error&&<p className="muted">No comments yet.</p>}
  {next&&<button type="button" className="secondary" disabled={busy} onClick={older}>Load older comments</button>}
 </section>;
}
function ContributionDetail({id,me}){
 const [item,setItem]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[loading,setLoading]=useState(true),[revising,setRevising]=useState(false);
 const load=()=>api('/api/community/submissions/'+encodeURIComponent(id));
 useEffect(()=>{let live=true;load().then(value=>{if(live)setItem(value)}).catch(e=>{if(live)setError(e.message)}).finally(()=>{if(live)setLoading(false)});return()=>{live=false}},[id,me?.admin]);
 async function vote(p,value){setBusy(true);setError('');try{const result=await api('/api/proposals/'+p.id+'/vote',{value});setItem(old=>({...old,...result,my_vote:result.myVote}))}catch(e){setError(e.message)}finally{setBusy(false)}}
 async function decide(p,action,reason){setBusy(true);setError('');try{const result=await api('/api/admin/proposals/'+p.id+'/'+action,{reason});setItem(await load());setNotice(result.status==='publishing'?'Approved. Publishing to the knowledge repository…':result.status==='approved'?(p.kind==='edit'?'Contribution merged into published knowledge.':'Submission approved; no document was changed.'):result.status==='changes_requested'?'Changes requested. This version is closed for voting and approval.':'Contribution rejected.')}catch(e){setError(e.message);try{setItem(await load())}catch{}}finally{setBusy(false)}}
 async function retry(p){setBusy(true);try{await api('/api/admin/publications/'+p.id,{});setItem(await load());setNotice('Publication queued again.')}catch(e){setError(e.message)}finally{setBusy(false)}}
 return <div className="contribution-detail">{error&&<p className="error" role="alert">{error}</p>}{notice&&<p className="notice" role="status">{notice}</p>}{loading?<p className="muted">Loading proposed change…</p>:item?<><SubmissionCard proposal={item} me={me} onVote={vote} onDecision={decide} onPublicationRetry={retry} busy={busy}/>{item.is_author&&item.status==='changes_requested'&&!item.revised&&!revising&&item.current_revision!=null&&<div className="actions"><button className="primary" onClick={()=>setRevising(true)}>Revise contribution</button></div>}
 {revising&&<ContributionForm key={item.id} game={{id:item.game_id,title:item.game_title}} doc={{path:item.path,markdown:item.current_markdown||'',revision:item.current_revision}} kind={item.kind} revision={item} onClose={()=>{setRevising(false);load().then(setItem).catch(e=>setError(e.message))}} onSubmitted={result=>setItem(old=>({...old,revised:true,replacement_id:result.id}))}/>}
 <ProposalDiscussion key={item.id} proposal={item} me={me}/></>:null}</div>;
}
export function ContributionForm({ game, doc, kind, onClose, revision=null, onSubmitted }) {
  const editing = kind === 'edit';
  const reporting = kind === 'report';
  const title = revision?'Revise contribution':editing?'Suggest an edit':reporting?'Report a problem':'Add a note';
  const baseChanged=!!revision&&editing&&(revision.base_revision!==doc.revision||revision.base_markdown!==doc.markdown);
  const [draft, setDraft] = useState(revision&&editing&&!baseChanged?revision.body_markdown||'':doc.markdown||'');
  const [summary, setSummary] = useState(revision?.summary||'');
  const [source, setSource] = useState(revision?.source_url||'');
  const [authorized, setAuthorized] = useState(false);
  const [licenseGranted, setLicenseGranted] = useState(false);
  const [note, setNote] = useState(revision?.note_text||'');
  const [quotedText, setQuotedText] = useState(revision?.quoted_text||'');
  const [reason, setReason] = useState(revision?.report_reason||'inaccurate');
  const [step, setStep] = useState('draft');
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState(null);
  const [error, setError] = useState('');
  const heading = useRef(null);

  useEffect(() => { heading.current?.focus(); }, [step, receipt]);

  const ready = editing
    ? draft.trim() && draft.length <= 120000 && draft !== (doc.markdown || '')
    : note.trim();
  const canSubmit = ready && (reporting || licenseGranted) && (!editing || authorized);

  function review(event) {
    event.preventDefault();
    if (!ready) return;
    setError('');
    setStep('review');
  }

  async function submit(event) {
    event.preventDefault();
    if (busy || !canSubmit) return;
    setBusy(true);
    setError('');
    const target = { kind, path: doc.path, source: source.trim(), ...(revision?{revisionOf:revision.id}:{}) };
    const payload = editing
      ? { ...target, markdown: draft, summary: summary.trim(), baseRevision: doc.revision, licenseGranted }
      : { ...target, note: note.trim(), quotedText: quotedText.trim(), ...(reporting ? { reason } : { licenseGranted }) };
    try {
      const result = await api('/api/community/games/' + game.id + '/proposals', payload);
      if (!result?.id || result.status !== 'pending') {
        throw Error('BetterGaming could not confirm this submission. Check Contributions before trying again.');
      }
      setReceipt(result);onSubmitted?.(result);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="panel stack contribution-form guided-contribution">
    <div className="section-heading">
      <h3 ref={heading} tabIndex={-1}>{receipt ? (receipt.duplicate ? 'Already submitted' : 'Submitted for review') : title}</h3>
      <button type="button" className="secondary" onClick={onClose} disabled={busy} aria-label="Close contribution form"><X size={15} /></button>
    </div>
    <p className="contribution-target">{game.title} · <span>{doc.path}</span>{editing && ' · Revision ' + doc.revision}</p>
    {baseChanged&&!receipt&&<p className="notice">The guide changed since the original proposal. Start from the latest published text and reapply your edits.</p>}
    {receipt ? <>
      <p className="notice contribution-receipt" role="status"><Check size={16} aria-hidden="true" />{receipt.duplicate ? 'This contribution is already pending review.' : 'Your contribution is pending community review.'}</p>
      <div className="actions"><a className="primary" href={'/contributions?id=' + encodeURIComponent(receipt.id)}>View contribution</a><button type="button" className="secondary" onClick={onClose}>{revision?'Back to original':'Back to guide'}</button></div>
    </> : <>
      <ol className="contribution-steps" aria-label="Submission steps">
        <li aria-current={step === 'draft' ? 'step' : undefined}>1. Draft</li>
        <li aria-current={step === 'review' ? 'step' : undefined}>2. Review and submit</li>
      </ol>
      {error && <p className="error" role="alert">{error}</p>}
      {step === 'draft' ? <form className="stack" onSubmit={review}>
        {editing ? <>
          <div className="editor-field"><span className="editor-field-label">Proposed Markdown</span><React.Suspense fallback={<div className="markdown-editor-loading">Loading editor…</div>}><MarkdownEditor value={draft} onChange={setDraft} ariaLabel="Proposed document Markdown" placeholder="Write or paste Markdown here…" /></React.Suspense></div>
          {draft.length > 120000 && <p className="error" role="alert">Shorten the draft to 120,000 characters or fewer.</p>}
          <label>Change summary (optional)<input value={summary} onChange={e => setSummary(e.target.value)} maxLength={1000} placeholder="Explain what you changed" /></label>
        </> : <>
          {reporting && <label>Reason<select value={reason} onChange={e => setReason(e.target.value)}>{Object.entries(reasonLabel).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>}
          <label>{reporting ? 'Description' : 'Note'}<textarea value={note} onChange={e => setNote(e.target.value)} rows={4} maxLength={4000} required placeholder={reporting ? 'Describe what looks wrong…' : 'Add context or a clarification…'} /></label>
          <label>Quoted text (optional)<textarea value={quotedText} onChange={e => setQuotedText(e.target.value)} rows={2} maxLength={1000} placeholder="Quote the exact passage if relevant" /></label>
        </>}
        <label>Source URL (optional)<input type="url" value={source} onChange={e => setSource(e.target.value)} maxLength={2000} placeholder="https://…" /></label>
        <div className="actions"><button type="button" className="secondary" onClick={onClose}>Cancel</button><button className="primary" disabled={!ready}>{editing ? 'Review changes' : 'Review submission'}</button></div>
      </form> : <form className="stack" onSubmit={submit} aria-busy={busy}>
        <p className="muted">Your submission will be visible to the community and labeled pending until reviewed.</p>
        {editing ? <>
          {summary.trim() && <p className="contribution-preview-text"><strong>Summary</strong> {summary.trim()}</p>}
          <ProposalDiff before={doc.markdown || ''} after={draft} />
        </> : <div className="submission-body contribution-preview-text">
          {reporting && <p><strong>Reason</strong> {reasonLabel[reason]}</p>}
          <p>{note.trim()}</p>
          {quotedText.trim() && <blockquote>{quotedText.trim()}</blockquote>}
        </div>}
        {source.trim() && <p className="contribution-preview-text"><strong>Source</strong> {source.trim()}</p>}
        {editing && <label className="check"><input type="checkbox" checked={authorized} onChange={e => setAuthorized(e.target.checked)} disabled={busy} required /><span>I have permission to contribute this edit.</span></label>}
        {!reporting && <label className="check"><input type="checkbox" checked={licenseGranted} onChange={e => setLicenseGranted(e.target.checked)} disabled={busy} required /><span>I offer the original contribution rights I control under <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a>.</span></label>}
        <div className="actions"><button type="button" className="secondary" disabled={busy} onClick={() => { setError(''); setStep('draft'); }}><ArrowLeft size={15} /> Back to draft</button><button className="primary" disabled={busy || !canSubmit}>{busy ? 'Submitting…' : <>Submit for review <Send size={15} /></>}</button></div>
      </form>}
    </>}
  </div>;
}

export function SubmissionsPage(){
 const [me,setMe]=useState(null),[loading,setLoading]=useState(true);
 const id=typeof location!=='undefined'?new URLSearchParams(location.search).get('id'):null;
 useEffect(()=>{let live=true;api('/api/me').then(user=>{if(live)setMe(user)}).catch(()=>{}).finally(()=>{if(live)setLoading(false)});return()=>{live=false}},[]);
 return <div className="bg-landing catalog-page"><Header signedIn={!!me}/><main className="bg-container catalog-main contributions-main"><a className="back-link" href={id?'/contributions':'/games'}><ArrowLeft size={16}/>{id?'All contributions':'All games'}</a><div className="catalog-heading"><h1>{id?'Contribution details':'Contributions'}</h1><p>{id?'Review the proposed change, evidence and community votes.':'Community knowledge proposals ranked by approval ratio. Vote on useful changes; admins review and publish.'}</p></div>{loading?<p className="muted" role="status">Loading…</p>:id?<ContributionDetail id={id} me={me}/>:<SubmissionsPanel me={me} showAll/>}</main></div>;
}

import React,{useEffect,useState} from 'react';
import {BookOpen,Check,ChevronRight,ExternalLink,FileText,Gamepad2,GitPullRequest,Globe,Lock,Plus,Search,ArrowLeft,Download,X} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import {Header} from './landing.jsx';
import {api} from './api.mjs';
import {genresFor,filterGames,releaseLabel,documentGroups,documentLabel,filterDocumentGroups,initialDocument} from './catalog.mjs';
import {lineDiff} from './diff.mjs';
import {SearchSelect} from './search-select.jsx';
import {signInUrl} from './routes.mjs';
import './catalog.css';

export function GameLogo({game,large=false}){
 const [failed,setFailed]=useState(false);
 useEffect(()=>setFailed(false),[game?.logo]);
 return <span className={'game-logo '+(large?'large':'')}>{game?.logo&&!failed?<img src={game.logo} alt={game.title+' logo'} onError={()=>setFailed(true)} referrerPolicy="no-referrer"/>:<span>{game?.title?.split(/\s+/).slice(0,3).map(s=>s[0]).join('')||'BG'}</span>}</span>;
}
const scopeLabel=g=>g.scope==='local'?'Private library':g.publication==='pending'?'Community · pending':'Community';
export function GameForm({api,notify,onCreated,onClose}){
 const [form,setForm]=useState({title:'',genre:'',description:'',scope:'local',logo:'',releaseDate:''}),[busy,setBusy]=useState(false);
 const set=(k,v)=>setForm(old=>({...old,[k]:v}));
 async function submit(e){e.preventDefault();setBusy(true);try{
  const id=form.title.toLowerCase().trim().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'game';
  const result=await api('/api/games',{...form,releaseDate:form.releaseDate||undefined,id:id.slice(0,60)});notify(result.status==='review'?'Game submitted for community review':'Private game created');await onCreated(result.id);
 }catch(e){notify(e.message)}finally{setBusy(false)}}
 return <form className="panel stack" onSubmit={submit}><div className="section-heading"><h3>Add a game</h3>{onClose&&<button type="button" className="secondary" onClick={onClose}>Cancel</button>}</div>
  <div className="scope-options">{['local','community'].map(scope=><button type="button" key={scope} className={'scope-option '+(form.scope===scope?'chosen':'')} onClick={()=>set('scope',scope)}>{scope==='local'?<Lock size={18}/>:<Globe size={18}/>}<strong>{scope==='local'?'Local game':'Community game'}</strong><small>{scope==='local'?'Only you. Knowledge changes publish automatically.':'Shared library. Contributions require approval.'}</small></button>)}</div>
  <label>Game title<input value={form.title} onChange={e=>set('title',e.target.value)} maxLength={120} required/></label>
  <label>Genre<input value={form.genre} onChange={e=>set('genre',e.target.value)} maxLength={120}/></label>
  <label>Release date (optional)<input type="date" value={form.releaseDate} onChange={e=>set('releaseDate',e.target.value)}/></label>
  <label>Description<textarea value={form.description} onChange={e=>set('description',e.target.value)} rows={3} maxLength={500}/></label>
  <label>Game logo (optional PNG, JPEG or WebP, max 300 KB)<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{const f=e.target.files[0];if(!f)return;if(f.size>300000||!['image/png','image/jpeg','image/webp'].includes(f.type)){notify('Choose a PNG, JPEG or WebP smaller than 300 KB.');e.target.value='';return}const r=new FileReader();r.onload=()=>set('logo',r.result);r.readAsDataURL(f)}}/></label>
  {form.logo&&<GameLogo game={form} large/>}
  <button className="primary" disabled={busy}>{busy?'Creating…':form.scope==='community'?'Submit game for review':'Create local game'}</button>
 </form>;
}
function LinkRows({items,empty}){return items?.length?<div className="rows">{items.map(s=><a className="library-link" key={s.url} href={s.url} target="_blank" rel="noopener noreferrer"><span><strong>{s.title}</strong><small>{s.url}</small></span><ExternalLink size={15}/></a>)}</div>:<p className="muted">{empty}</p>}
export function KnowledgeReader({detail,onContribute,renderDocumentFooter,showExport=true,emptyTitle='No published documents yet',emptyText='Check the community resources while more knowledge is added.',pendingPaths=new Set(),loadDocument}){
 const docs=detail.documents||[],groups=documentGroups(docs);
 const [selected,setSelected]=useState(()=>initialDocument(docs,location.hash)),[section,setSection]=useState('document'),[doc,setDoc]=useState(null),[docLoading,setDocLoading]=useState(false),[docError,setDocError]=useState('');
 const [query,setQuery]=useState(''),[collapsed,setCollapsed]=useState(()=>new Set());
 const selectedMeta=docs.find(d=>d.path===selected);
 const normalizedQuery=query.trim(),visibleGroups=filterDocumentGroups(groups,normalizedQuery),visibleCount=visibleGroups.reduce((n,g)=>n+g.documents.length,0);
 useEffect(()=>{const change=()=>{setSelected(initialDocument(docs,location.hash));setSection('document')};window.addEventListener('hashchange',change);return () =>window.removeEventListener('hashchange',change)},[docs]);
 useEffect(()=>{if(docs.length&&!docs.some(d=>d.path===selected))setSelected(initialDocument(docs,location.hash))},[docs,selected]);
 useEffect(()=>{
  if(section!=='document'||!selected){setDoc(null);setDocError('');setDocLoading(false);return;}
  const known=docs.find(d=>d.path===selected);
  if(known?.markdown){setDoc(known);setDocError('');setDocLoading(false);return;}
  let live=true;setDoc(null);setDocError('');setDocLoading(true);
  const request=loadDocument?loadDocument(selected):api('/api/community/games/'+detail.game.id+'/documents?path='+encodeURIComponent(selected));
  Promise.resolve(request).then(row=>{if(live)setDoc(row)}).catch(e=>{if(live)setDocError(e.message)}).finally(()=>{if(live)setDocLoading(false)});
  return()=>{live=false};
 },[detail.game.id,selected,section,selectedMeta?.revision]);
 function toggleGroup(key){setCollapsed(old=>{const next=new Set(old);if(next.has(key))next.delete(key);else next.add(key);return next})}
 function changeQuery(value){setQuery(value);if(value.trim()&&!normalizedQuery)setCollapsed(new Set())}
 function expandCategory(path){const key=path.includes('/')?path.split('/')[0]:'';setCollapsed(old=>{if(!old.has(key))return old;const next=new Set(old);next.delete(key);return next})}
 function openDoc(path){setSelected(path);setSection('document');expandCategory(path);history.replaceState({},'',location.pathname+location.search+'#doc='+encodeURIComponent(path))}
 function openSection(name){setSection(name);history.replaceState({},'',location.pathname+location.search)}
 function download(){if(!doc)return;const url=URL.createObjectURL(new Blob([doc.markdown,doc.license?'\n\n---\nOriginal guide text · '+doc.license+' (https://creativecommons.org/licenses/by-sa/4.0/) · BetterGaming contributors · https://bettergaming.dev/games/'+detail.game.id+'#doc='+encodeURIComponent(doc.path)+'\n':''],{type:'text/markdown;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=doc.path.split('/').at(-1);a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
 return <div className="knowledge-reader">
  <aside className="knowledge-sidebar" aria-label="Knowledge categories">
   <nav aria-label="Knowledge documents">
    <div className="knowledge-nav-heading"><BookOpen size={17}/><h2>Knowledge</h2><span>{normalizedQuery?visibleCount+' / '+docs.length:docs.length}</span></div>
    <label className="knowledge-search"><Search size={15} aria-hidden="true"/><input type="search" aria-label="Filter documents" placeholder="Filter documents…" value={query} onChange={e=>changeQuery(e.target.value)}/>{query&&<button type="button" onClick={()=>changeQuery('')} aria-label="Clear document filter"><X size={14}/></button>}</label>
    {visibleGroups.map(group=>{
     const isCollapsed=collapsed.has(group.key),listId='knowledge-group-'+group.key;
     return <div className={'knowledge-group'+(isCollapsed?' collapsed':'')} key={group.key}>
      <button type="button" className="knowledge-group-toggle" aria-expanded={!isCollapsed} aria-controls={listId} onClick={()=>toggleGroup(group.key)}><ChevronRight size={13} aria-hidden="true"/><span>{group.label}</span><small>{group.documents.length}</small></button>
      <div className="knowledge-group-docs" id={listId} hidden={isCollapsed}>
       {group.documents.map(d=><button key={d.path} className={'knowledge-nav-item '+(section==='document'&&selected===d.path?'current':'')} aria-current={section==='document'&&selected===d.path?'page':undefined} onClick={()=>openDoc(d.path)} title={d.path}><FileText size={15}/><span>{documentLabel(d.path)}</span>{pendingPaths.has(d.path)&&<small className="knowledge-pending">Pending review</small>}</button>)}
      </div>
     </div>;
    })}
    {normalizedQuery&&!visibleGroups.length&&<p className="knowledge-empty" role="status">No documents match “{normalizedQuery}”.</p>}
   </nav>
   <nav className="knowledge-resources" aria-label="External resources">
    <h3>Links</h3>
    <button className={'knowledge-nav-item '+(section==='hubs'?'current':'')} aria-current={section==='hubs'?'page':undefined} onClick={()=>openSection('hubs')}><Globe size={15}/><span>KnowledgeHub</span><small>{detail.hubs?.length||0}</small></button>
    <button className={'knowledge-nav-item '+(section==='sources'?'current':'')} aria-current={section==='sources'?'page':undefined} onClick={()=>openSection('sources')}><ExternalLink size={15}/><span>Community sources</span><small>{detail.sources?.length||0}</small></button>
    {showExport&&<a className="knowledge-nav-item" href={'/api/community/games/'+detail.game.id+'/export'} download><Download size={15}/><span>Export all (JSON)</span></a>}
   </nav>
  </aside>
 <section className="knowledge-pane">{section==='document'?doc?<><div className="knowledge-document-toolbar"><div><span className="knowledge-path">{doc.path}</span><span className="knowledge-revision">Revision {doc.revision}</span>{doc.license&&<span className="knowledge-license">{doc.license}</span>}{pendingPaths.has(doc.path)&&<span className="knowledge-pending-badge">Pending review</span>}</div><div className="knowledge-toolbar-actions">{onContribute&&<button className="secondary" onClick={()=>onContribute(doc.path)}><Plus size={16}/> Contribute</button>}<button className="secondary" onClick={download}><Download size={16}/> Markdown</button></div></div><article className="knowledge-markdown"><ReactMarkdown>{doc.markdown}</ReactMarkdown>{doc.license&&<p className="knowledge-attribution">Original guide text · <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">{doc.license}</a> · BetterGaming contributors</p>}</article>{renderDocumentFooter&&<div className="knowledge-doc-footer">{renderDocumentFooter(doc)}</div>}</>:docError?<div className="knowledge-markdown"><p className="error" role="alert">{docError}</p></div>:selected?<div className="knowledge-markdown"><p className="muted" role="status">{docLoading?'Loading document…':'Preparing document…'}</p></div>:<div className="knowledge-markdown"><h1>{emptyTitle}</h1><p className="muted">{emptyText}</p></div>:section==='hubs'?<article className="knowledge-markdown"><h1>KnowledgeHub</h1><p className="muted">Prioritized resources used when curated knowledge is incomplete.</p><LinkRows items={detail.hubs} empty="No KnowledgeHub links yet."/></article>:section==='sources'?<article className="knowledge-markdown"><h1>Community sources</h1><LinkRows items={detail.sources} empty="No approved source bookmarks yet."/></article>:<div className="knowledge-markdown"><h1>{emptyTitle}</h1><p className="muted">{emptyText}</p></div>}</section></div>;
}
export function TextDiff({before='',after=''}){
 const rows=lineDiff(before,after);
 return <div className="text-diff" aria-label="Proposed text diff">{rows.map((r,i)=><div className={'diff-line '+r.type} key={i}><span>{r.type==='add'?'+':r.type==='remove'?'-':' '}</span><code>{r.text||' '}</code></div>)}</div>;
}
export function CommunityDashboard({api,notify}){
 const [jobs,setJobs]=useState([]),[filter,setFilter]=useState('review'),[selected,setSelected]=useState(null),[busy,setBusy]=useState(false),[licenseVerified,setLicenseVerified]=useState(false);
 async function load(){try{setJobs(await api('/api/admin/jobs'))}catch(e){notify(e.message)}}
 useEffect(()=>{load();const i=setInterval(load,5000);return()=>clearInterval(i)},[]);
 const job=jobs.find(j=>j.id===selected);
 useEffect(()=>setLicenseVerified(false),[selected]);
 async function action(a){setBusy(true);try{await api('/api/admin/jobs/'+job.id+'/'+a,{licenseVerified:a==='approve'&&licenseVerified});notify(a==='approve'?'Contribution merged':a==='reject'?'Contribution rejected':'Proposal queued again');await load()}catch(e){notify(e.message)}finally{setBusy(false)}}
 return <div className="content review-dashboard"><div className="section-heading"><div><h1>Community review</h1><p className="muted">Review contributions from all players before publishing to shared knowledge.</p></div><span className="review-count"><GitPullRequest size={17}/> {jobs.filter(j=>j.status==='review').length} open</span></div><div className="review-tabs">{[['review','Open'],['done','Merged'],['rejected','Rejected'],['failed','Failed'],['all','All']].map(([value,label])=><button key={value} className={filter===value?'active':''} onClick={()=>{setFilter(value);setSelected(null)}}>{label}</button>)}</div><div className="review-layout"><div className="panel review-list">{jobs.filter(j=>filter==='all'||j.status===filter).map(j=><button className={'proposal-row '+(j.id===selected?'selected-doc':'')} key={j.id} onClick={()=>setSelected(j.id)}><GitPullRequest size={18}/><span><strong>{j.result?.summary||j.kind}</strong><small>{j.title} · {j.kind} · {j.contributor}</small></span><span className={'status '+j.status}>{j.status==='done'?'merged':j.status}</span></button>)}{!jobs.some(j=>filter==='all'||j.status===filter)&&<p className="muted">No matching contributions.</p>}</div>{job&&<div className="panel review-detail"><div className="section-heading"><h3>{job.result?.summary||job.kind}</h3><span className={'status '+job.status}>{job.status}</span></div><p className="muted">{job.title} · {job.result?.path||job.kind} · {job.contributor}</p>{job.result?.evaluation&&<div className="review-evaluation"><strong>Model review: {job.result.evaluation.recommendation.replaceAll('_',' ')}</strong><span>{job.result.evaluation.confidence!=null?Math.round(job.result.evaluation.confidence*100)+'% confidence · ':''}{job.result.evaluation.reason}</span>{job.result.evaluation.evidence?.length>0&&<small>Evidence: {job.result.evaluation.evidence.join('; ')}</small>}{job.result.evaluation.conflicts?.length>0&&<small>Conflicts: {job.result.evaluation.conflicts.join('; ')}</small>}{job.result.evaluation.spoilers&&<small>Potential spoilers</small>}<small>Recommendation only; approval stays with an admin.</small></div>}{job.kind==='game'&&<GameLogo game={{title:job.title,logo:job.logo}} large/>}{job.source||job.url?<a href={job.source||job.url} target="_blank" rel="noopener noreferrer">View source <ExternalLink size={13}/></a>:null}{job.error&&<p className="error">{job.error}</p>}{job.result&&(job.result.markdown||job.result.before)&&<TextDiff before={job.result.before} after={job.result.markdown}/>}{job.status==='review'&&job.kind==='ingestion'&&job.license_granted&&<label className="check"><input type="checkbox" checked={licenseVerified} onChange={e=>setLicenseVerified(e.target.checked)}/> I verified the entire original guide is eligible for CC BY-SA 4.0; third-party material is excluded.</label>}<div className="actions">{job.status==='review'&&<><button className="primary" disabled={busy||job.kind!=='game'&&job.publication!=='published'} onClick={()=>action('approve')}><Check size={16}/> Approve & merge</button><button className="secondary" disabled={busy} onClick={()=>action('reject')}>Reject</button></>}{job.kind==='ingestion'&&job.result?.provenance?.method!=='direct-edit'&&['review','failed'].includes(job.status)&&<button className="secondary" disabled={busy} onClick={()=>action('retry')}>Regenerate</button>}</div>{job.kind!=='game'&&job.publication==='pending'&&<p className="muted">Approve the game contribution first.</p>}</div>}</div></div>;
}
export function PublicLibraryPage({gameId}){
 const [me,setMe]=useState(null),[membership,setMembership]=useState(new Set()),[games,setGames]=useState([]),[detail,setDetail]=useState(null),[search,setSearch]=useState(''),[genres,setGenres]=useState([]),[sort,setSort]=useState('newest'),[error,setError]=useState(''),[actionError,setActionError]=useState(''),[busy,setBusy]=useState(''),[loading,setLoading]=useState(true),[attempt,setAttempt]=useState(0);
 useEffect(()=>{let alive=true;api('/api/me').then(async user=>{if(!alive)return;setMe(user);const list=await api('/api/games');if(alive)setMembership(new Set(list.filter(g=>g.in_library).map(g=>g.id)))}).catch(()=>{});return()=>{alive=false}},[]);
 useEffect(()=>{let alive=true;setLoading(true);setError('');api('/api/community/games'+(gameId?'/'+gameId:'')).then(data=>{if(alive){gameId?setDetail(data):setGames(data);setLoading(false)}}).catch(e=>{if(alive){setError(e.message);setLoading(false)}});return()=>{alive=false}},[gameId,attempt]);
 async function add(id,chat=false){setBusy(id);setActionError('');try{await api('/api/games/'+id+'/library',{});setMembership(old=>new Set([...old,id]));if(chat)location.href='/app?game='+encodeURIComponent(id)}catch(e){setActionError(e.message)}finally{setBusy('')}}
 const actions=g=>me?<div className="catalog-actions"><button className="secondary" disabled={!!busy||membership.has(g.id)} onClick={()=>add(g.id)}>{membership.has(g.id)?<Check size={15}/>:<Plus size={15}/>} {membership.has(g.id)?'In my library':'Add to my library'}</button><button className="primary" disabled={!!busy} onClick={()=>add(g.id,true)}>Chat about this game</button></div>:<div className="catalog-actions"><a className="primary" href={signInUrl('/games/'+g.id)}>Chat about this game</a></div>;
 const filtered=filterGames(games,{search,genres,sort}),options=genresFor(games);
 return <div className="bg-landing catalog-page"><Header signedIn={!!me}/><main className={'bg-container catalog-main'+(gameId?' catalog-detail-main':'')}>
 {loading?<p className="muted" role="status">Loading game knowledge…</p>:error?<div className="catalog-alert" role="alert"><h2>Couldn't load {gameId?'this game':'the catalog'}</h2><p>{error}</p><button className="primary" onClick={()=>setAttempt(x=>x+1)}>Try again</button> <a href="/games">Browse games</a></div>:gameId&&detail?<div className="library"><a className="back-link" href="/games"><ArrowLeft size={16}/> All games</a>{detail.preview==='pending'&&<p className="pending-notice">Pending community review · Only you can see this empty page until an admin approves the game.</p>}<div className="game-detail-top"><GameLogo game={detail.game} large/><div><div className="community-label"><Globe size={14}/> Community game</div><h1>{detail.game.title}</h1><p className="muted">{detail.game.description}</p><p className="muted">{detail.game.genre||'Uncategorized'} · Release: {releaseLabel(detail.game.release_date)}</p>{!detail.preview&&actions(detail.game)}{!detail.preview&&<p className="public-access-note">Knowledge documents, sources and JSON export need no account. Sign in only for AI chat.</p>}</div></div>{actionError&&<p className="error" role="alert">{actionError}</p>}<KnowledgeReader key={detail.game.id} detail={detail}/></div>:<>
 <div className="catalog-heading"><h1>Game catalog</h1><p>Find community-reviewed knowledge, guides and sources for your AI agent. Reading and exporting need no account; sign in only for AI chat.</p></div>
 <div className="catalog-layout"><aside className="catalog-filters"><div className="catalog-filter-heading"><h2>Filters</h2><button onClick={()=>{setGenres([]);setSearch('');setSort('newest')}}>Reset</button></div><label className="library-search"><Search size={17}/><input aria-label="Search games" placeholder="Search games…" value={search} onChange={e=>setSearch(e.target.value)}/></label><fieldset><legend>Genres</legend>{options.length?options.map(g=><label key={g}><input type="checkbox" checked={genres.includes(g)} onChange={e=>setGenres(old=>e.target.checked?[...old,g]:old.filter(x=>x!==g))}/>{g}<span>{games.filter(x=>x.genre?.trim()===g).length}</span></label>):<p className="muted">No genres available.</p>}</fieldset></aside>
 <section className="catalog-results"><div className="catalog-toolbar"><span>{filtered.length} {filtered.length===1?'game':'games'}</span><div className="catalog-sort"><span>Sort</span><SearchSelect ariaLabel="Sort games" value={sort} onChange={setSort} options={[{value:'newest',label:'Newest release'},{value:'oldest',label:'Oldest release'},{value:'title',label:'Title A–Z'}]}/></div></div>{actionError&&<p className="error" role="alert">{actionError}</p>}{filtered.length?<div className="catalog-table-wrap"><table className="catalog-table"><thead><tr><th scope="col">Game</th><th scope="col">Genre</th><th scope="col">Release date</th><th scope="col">Docs</th>{me&&<th scope="col">Actions</th>}</tr></thead><tbody>{filtered.map(g=><tr key={g.id}><td><a href={'/games/'+g.id} className="catalog-game"><GameLogo game={g}/><span><strong>{g.title}</strong><small>{g.description}</small></span></a></td><td>{g.genre||'—'}</td><td>{releaseLabel(g.release_date)}</td><td>{g.document_count}</td>{me&&<td>{actions(g)}</td>}</tr>)}</tbody></table></div>:<div className="catalog-empty"><h3>No games found</h3><p>Try changing your filters.</p></div>}</section></div></>}
 </main></div>;
}

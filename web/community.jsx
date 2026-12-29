import React,{useEffect,useState} from 'react';
import {BookOpen,Check,ChevronRight,ExternalLink,FileText,Gamepad2,GitPullRequest,Globe,Lock,Plus,Search,ArrowLeft} from 'lucide-react';
import ReactMarkdown from 'react-markdown';

export function GameLogo({game,large=false}){
 const [failed,setFailed]=useState(false);
 useEffect(()=>setFailed(false),[game?.logo]);
 return <span className={'game-logo '+(large?'large':'')}>{game?.logo&&!failed?<img src={game.logo} alt={game.title+' logo'} onError={()=>setFailed(true)} referrerPolicy="no-referrer"/>:<span>{game?.title?.split(/\s+/).slice(0,3).map(s=>s[0]).join('')||'BG'}</span>}</span>;
}
const scopeLabel=g=>g.scope==='local'?'Private library':g.publication==='pending'?'Community · pending':'Community';
export function GameForm({api,notify,onCreated,onClose}){
 const [form,setForm]=useState({title:'',genre:'',description:'',scope:'local',logo:''}),[busy,setBusy]=useState(false);
 const set=(k,v)=>setForm(old=>({...old,[k]:v}));
 async function submit(e){e.preventDefault();setBusy(true);try{
  const id=form.title.toLowerCase().trim().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'game';
  const result=await api('/api/games',{...form,id:id.slice(0,60)});notify(result.status==='review'?'Game submitted for community review':'Private game created');await onCreated(result.id);
 }catch(e){notify(e.message)}finally{setBusy(false)}}
 return <form className="panel stack" onSubmit={submit}><div className="section-heading"><h3>Add a game</h3>{onClose&&<button type="button" className="secondary" onClick={onClose}>Cancel</button>}</div>
  <div className="scope-options">{['local','community'].map(scope=><button type="button" key={scope} className={'scope-option '+(form.scope===scope?'chosen':'')} onClick={()=>set('scope',scope)}>{scope==='local'?<Lock size={18}/>:<Globe size={18}/>}<strong>{scope==='local'?'Local game':'Community game'}</strong><small>{scope==='local'?'Only you. Knowledge changes publish automatically.':'Shared library. Contributions require approval.'}</small></button>)}</div>
  <label>Game title<input value={form.title} onChange={e=>set('title',e.target.value)} maxLength={120} required/></label>
  <label>Genre<input value={form.genre} onChange={e=>set('genre',e.target.value)} maxLength={120}/></label>
  <label>Description<textarea value={form.description} onChange={e=>set('description',e.target.value)} rows={3} maxLength={500}/></label>
  <label>Game logo (optional PNG, JPEG or WebP, max 300 KB)<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{const f=e.target.files[0];if(!f)return;if(f.size>300000||!['image/png','image/jpeg','image/webp'].includes(f.type)){notify('Choose a PNG, JPEG or WebP smaller than 300 KB.');e.target.value='';return}const r=new FileReader();r.onload=()=>set('logo',r.result);r.readAsDataURL(f)}}/></label>
  {form.logo&&<GameLogo game={form} large/>}
  <button className="primary" disabled={busy}>{busy?'Creating…':form.scope==='community'?'Submit game for review':'Create local game'}</button>
 </form>;
}
function LinkRows({items,empty}){return items?.length?<div className="rows">{items.map(s=><a className="library-link" key={s.url} href={s.url} target="_blank" rel="noopener noreferrer"><span><strong>{s.title}</strong><small>{s.url}</small></span><ExternalLink size={15}/></a>)}</div>:<p className="muted">{empty}</p>}
function DocumentBrowser({docs=[]}){const [selected,setSelected]=useState(null);useEffect(()=>setSelected(null),[docs]);const doc=docs.find(d=>d.path===selected);return <div className="panel"><h3>Knowledge documents</h3>{docs.length?<><div className="rows">{docs.map(d=><button className={'doc-row '+(selected===d.path?'selected-doc':'')} key={d.path} onClick={()=>setSelected(d.path)}><FileText size={16}/><span>{d.path}</span><small>v{d.revision}</small></button>)}</div>{doc&&<div className="document-content"><ReactMarkdown>{doc.markdown}</ReactMarkdown></div>}</>:<p className="muted">No published documents yet.</p>}</div>}
export function CommunityLibrary({api,gameId,go,onPlay,me,notify,onCreated}){
 const [games,setGames]=useState([]),[detail,setDetail]=useState(null),[search,setSearch]=useState(''),[error,setError]=useState(''),[creating,setCreating]=useState(false),[loading,setLoading]=useState(true);
 useEffect(()=>{let valid=true;setLoading(true);setDetail(null);setError('');api('/api/community/games'+(gameId?'/'+gameId:'')).then(data=>{if(valid){gameId?setDetail(data):setGames(data);setLoading(false)}}).catch(e=>{if(valid){setError(e.message);setLoading(false)}});return()=>{valid=false}},[gameId]);
 if(loading)return <div className="content"><p className="muted">Loading community library…</p></div>;
 if(error)return <div className="content"><p className="error">{error}</p><button className="secondary" onClick={()=>go('/games')}>Browse games</button></div>;
 if(gameId&&detail)return <div className="content library"><button className="back-link" onClick={()=>go('/games')}><ArrowLeft size={16}/> Community games</button><div className="game-detail-top"><GameLogo game={detail.game} large/><div><div className="community-label"><Globe size={14}/> Community game</div><h1>{detail.game.title}</h1><p className="muted">{detail.game.description}</p><button className="primary" onClick={()=>me?onPlay(detail.game.id):go('/sign-in')}><Gamepad2 size={16}/> {me?'Open in chat':'Sign in to play'}</button></div></div><DocumentBrowser docs={detail.documents}/><div className="panel"><h3>KnowledgeHub</h3><p className="muted">Prioritized resources used when curated knowledge is incomplete.</p><LinkRows items={detail.hubs} empty="No KnowledgeHub links yet." /></div><div className="panel"><h3>Community sources</h3><LinkRows items={detail.sources} empty="No approved source bookmarks yet."/></div></div>;
 return <div className="content library"><div className="section-heading"><div><h1>Community games</h1><p className="muted">Browse reviewed gaming knowledge, guides and trusted sources.</p></div>{me&&<button className="primary" onClick={()=>setCreating(!creating)}><Plus size={16}/> Add game</button>}</div>{creating&&<GameForm api={api} notify={notify} onCreated={onCreated} onClose={()=>setCreating(false)}/>}<label className="library-search"><Search size={17}/><input aria-label="Search games" placeholder="Search games…" value={search} onChange={e=>setSearch(e.target.value)}/></label><div className="game-grid">{games.filter(g=>g.title.toLowerCase().includes(search.toLowerCase())).map(g=><button className="game-tile" key={g.id} onClick={()=>go('/games/'+g.id)}><GameLogo game={g} large/><div className="game-tile-body"><strong>{g.title}</strong><small>{g.genre||'Game'} · {g.document_count} documents</small><p>{g.description}</p><span>Browse knowledge <ChevronRight size={15}/></span></div></button>)}</div>{!games.length&&<p className="muted">No published games yet.</p>}</div>;
}
export function TextDiff({before='',after=''}){
 // LCS on lines (bounded for long model output), with a complete remove/add fallback.
 const a=before?before.split('\n'):[],b=after?after.split('\n'):[];
 let rows=[];
 if(a.length*b.length>500000)rows=[...a.map(text=>({type:'remove',text})),...b.map(text=>({type:'add',text}))];
 else{
  const dp=Array.from({length:a.length+1},()=>new Uint16Array(b.length+1));
  for(let i=a.length-1;i>=0;i--)for(let j=b.length-1;j>=0;j--)dp[i][j]=a[i]===b[j]?dp[i+1][j+1]+1:Math.max(dp[i+1][j],dp[i][j+1]);
  let i=0,j=0;while(i<a.length||j<b.length){if(i<a.length&&j<b.length&&a[i]===b[j]){rows.push({type:'same',text:a[i++]});j++;}else if(j<b.length&&(i===a.length||dp[i][j+1]>=dp[i+1][j]))rows.push({type:'add',text:b[j++]});else rows.push({type:'remove',text:a[i++]});}
 }
 return <div className="text-diff" aria-label="Proposed text diff">{rows.map((r,i)=><div className={'diff-line '+r.type} key={i}><span>{r.type==='add'?'+':r.type==='remove'?'-':' '}</span><code>{r.text||' '}</code></div>)}</div>;
}
export function CommunityDashboard({api,notify}){
 const [jobs,setJobs]=useState([]),[filter,setFilter]=useState('review'),[selected,setSelected]=useState(null),[busy,setBusy]=useState(false);
 async function load(){try{setJobs(await api('/api/admin/jobs'))}catch(e){notify(e.message)}}
 useEffect(()=>{load();const i=setInterval(load,5000);return()=>clearInterval(i)},[]);
 const job=jobs.find(j=>j.id===selected);
 async function action(a){setBusy(true);try{await api('/api/admin/jobs/'+job.id+'/'+a,{});notify(a==='approve'?'Contribution merged':a==='reject'?'Contribution rejected':'Proposal queued again');await load()}catch(e){notify(e.message)}finally{setBusy(false)}}
 return <div className="content review-dashboard"><div className="section-heading"><div><h1>Community review</h1><p className="muted">Review contributions from all players before publishing to shared knowledge.</p></div><span className="review-count"><GitPullRequest size={17}/> {jobs.filter(j=>j.status==='review').length} open</span></div><div className="review-tabs">{[['review','Open'],['done','Merged'],['rejected','Rejected'],['failed','Failed'],['all','All']].map(([value,label])=><button key={value} className={filter===value?'active':''} onClick={()=>{setFilter(value);setSelected(null)}}>{label}</button>)}</div><div className="review-layout"><div className="panel review-list">{jobs.filter(j=>filter==='all'||j.status===filter).map(j=><button className={'proposal-row '+(j.id===selected?'selected-doc':'')} key={j.id} onClick={()=>setSelected(j.id)}><GitPullRequest size={18}/><span><strong>{j.result?.summary||j.kind}</strong><small>{j.title} · {j.kind} · {j.contributor}</small></span><span className={'status '+j.status}>{j.status==='done'?'merged':j.status}</span></button>)}{!jobs.some(j=>filter==='all'||j.status===filter)&&<p className="muted">No matching contributions.</p>}</div>{job&&<div className="panel review-detail"><div className="section-heading"><h3>{job.result?.summary||job.kind}</h3><span className={'status '+job.status}>{job.status}</span></div><p className="muted">{job.title} · {job.result?.path||job.kind} · {job.contributor}</p>{job.kind==='game'&&<GameLogo game={{title:job.title,logo:job.logo}} large/>}{job.source||job.url?<a href={job.source||job.url} target="_blank" rel="noopener noreferrer">View source <ExternalLink size={13}/></a>:null}{job.error&&<p className="error">{job.error}</p>}{job.result?.markdown&&<TextDiff before={job.result.before} after={job.result.markdown}/>}<div className="actions">{job.status==='review'&&<><button className="primary" disabled={busy||job.kind!=='game'&&job.publication!=='published'} onClick={()=>action('approve')}><Check size={16}/> Approve & merge</button><button className="secondary" disabled={busy} onClick={()=>action('reject')}>Reject</button></>}{job.kind==='ingestion'&&['review','failed'].includes(job.status)&&<button className="secondary" disabled={busy} onClick={()=>action('retry')}>Regenerate</button>}</div>{job.kind!=='game'&&job.publication==='pending'&&<p className="muted">Approve the game contribution first.</p>}</div>}</div></div>;
}

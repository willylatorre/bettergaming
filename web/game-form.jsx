import React,{useState} from 'react';
import {ArrowLeft,Globe,Lock,Plus} from 'lucide-react';
import {GameLogo} from './game-logo.jsx';
import {SearchSelect} from './search-select.jsx';
import {communityGameOptions,matchingCommunityGame,gameSlug} from '../server/game-identity.mjs';
import './catalog.css';
export function GameForm({api,notify,onCreated,onClose,games=[],promotion=null}){
 const [form,setForm]=useState(()=>({title:promotion?.title||'',genre:promotion?.genre||'',description:'',scope:'community',logo:'',releaseDate:promotion?.release_date||''}));
 const [busy,setBusy]=useState(false),[mode,setMode]=useState(promotion?'submit':'join'),[selected,setSelected]=useState(''),[confirmed,setConfirmed]=useState(false),[error,setError]=useState('');
 const set=(k,v)=>{setError('');setForm(old=>({...old,[k]:v}));};
 const community=form.scope==='community',joining=community&&mode==='join'&&!promotion,options=communityGameOptions(games);
 const picked=games.find(g=>g.id===selected&&g.scope==='community'&&g.publication==='published');
 const duplicate=community&&!joining?matchingCommunityGame(games,form.title):null;
 async function join(game){
  setBusy(true);setError('');try{
   if(!game.in_library)await api('/api/games/'+game.id+'/library',{});
   notify(game.in_library?'Opening your conversation':'Community game added to your library');await onCreated(game.id);
  }catch(e){setError(e.message)}finally{setBusy(false)}
 }
 async function submit(e){
  e.preventDefault();if(busy)return;
  if(joining){if(picked)await join(picked);return;}
  if(duplicate||promotion&&!confirmed)return;
  setBusy(true);setError('');try{
   const result=promotion
    ?await api('/api/games/'+promotion.id+'/promote',{confirm:true,genre:form.genre,description:form.description,releaseDate:form.releaseDate||undefined})
    :await api('/api/games',{...form,releaseDate:form.releaseDate||undefined,id:gameSlug(form.title)});
   notify(result.status==='review'?'Game submitted for community review':'Private game created');await onCreated(result.id,{keepCurrent:!!promotion});
  }catch(e){setError(e.message)}finally{setBusy(false)}
 }
 return <form className="panel stack game-add-form" onSubmit={submit}><div className="section-heading"><h3>{promotion?(duplicate?'Community version':'Submit local game to community'):'Add a game'}</h3>{onClose&&<button type="button" className="secondary" onClick={onClose} disabled={busy}>Cancel</button>}</div>
  {!promotion&&<div className="scope-options" role="group" aria-label="Game type">{['community','local'].map(scope=><button type="button" key={scope} aria-pressed={form.scope===scope} disabled={busy} className={'scope-option '+(form.scope===scope?'chosen':'')} onClick={()=>{set('scope',scope);setMode('join')}}>{scope==='local'?<Lock size={18}/>:<Globe size={18}/>}<strong>{scope==='local'?'Local game':'Community game'}</strong><small>{scope==='local'?'Create a private game just for you.':'Join an existing game and use shared guides.'}</small></button>)}</div>}
  {promotion&&duplicate?<div className="stack"><div className="game-add-preview"><GameLogo game={duplicate}/><div><strong>{duplicate.title}</strong><small>{duplicate.publication==='published'?'Already in the community catalog':'Your community submission is awaiting review'}</small></div></div><p className="muted">Your private game stays unchanged. {duplicate.publication==='published'?'Use the existing community game instead of submitting a duplicate.':'Wait for review before submitting this game again.'}</p>{duplicate.publication==='published'&&<button type="button" className="primary" disabled={busy} onClick={()=>join(duplicate)}>{duplicate.in_library?'Open conversation':'Add to my library'}</button>}</div>:joining?<div className="stack">
   <SearchSelect label="Community game" value={selected} onChange={value=>{setSelected(value);setError('')}} options={options} placeholder="Choose a community game…" searchPlaceholder="Search game titles…" disabled={busy}/>
   {picked&&<div className="game-add-preview"><GameLogo game={picked}/><div><strong>{picked.title}</strong><small>{picked.in_library?'Already in your library':picked.genre||'Community game'}</small>{picked.description&&<p>{picked.description}</p>}</div></div>}
   {!options.length&&<p className="muted">No community games are available yet.</p>}
   <button className="primary" disabled={busy||!picked}>{busy?'Opening…':picked?.in_library?'Open conversation':'Add to my library'}</button>
   <div className="game-add-missing"><span>Can't find your game?</span><button type="button" className="secondary" disabled={busy} onClick={()=>{setMode('submit');setError('')}}><Plus size={16}/> Submit a new community game</button></div>
  </div>:<>
   {promotion?<><div className="game-add-preview"><GameLogo game={promotion}/><div><strong>{promotion.title}</strong><small>Private game → separate community submission</small></div></div><p className="muted">Only the game title and public details below will be submitted for review. Your local game, logo, guides, sources, chat and memory stay private and unchanged.</p></>:community&&<button type="button" className="secondary game-add-back" disabled={busy} onClick={()=>{setMode('join');setError('')}}><ArrowLeft size={16}/> Choose an existing game instead</button>}
   <label>Game title<input value={form.title} onChange={e=>set('title',e.target.value)} maxLength={120} readOnly={!!promotion} required/></label>
   {duplicate?<div className="game-add-preview"><GameLogo game={duplicate}/><div><strong>{duplicate.title}</strong><small>{duplicate.publication==='published'?'Already in the community catalog':'Your community submission is awaiting review'}</small></div>{duplicate.publication==='published'&&<button type="button" className="secondary" disabled={busy} onClick={()=>join(duplicate)}>{duplicate.in_library?'Open game':'Add to library'}</button>}</div>:null}
   <label>Genre<input value={form.genre} onChange={e=>set('genre',e.target.value)} maxLength={120}/></label>
   <label>Release date (optional)<input type="date" value={form.releaseDate} onChange={e=>set('releaseDate',e.target.value)}/></label>
   <label>{promotion?'Public description (optional)':'Description'}<textarea value={form.description} onChange={e=>set('description',e.target.value)} rows={3} maxLength={500}/></label>
   {!promotion&&<><label>Game logo (optional PNG, JPEG or WebP, max 300 KB)<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{const f=e.target.files[0];if(!f)return;if(f.size>300000||!['image/png','image/jpeg','image/webp'].includes(f.type)){notify('Choose a PNG, JPEG or WebP smaller than 300 KB.');e.target.value='';return}const r=new FileReader();r.onload=()=>set('logo',r.result);r.readAsDataURL(f)}}/></label>{form.logo&&<GameLogo game={form} large/>}</>}
   {promotion&&<label className="game-add-confirm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} required/> I have reviewed these details and want to submit them to the public community.</label>}
   <button className="primary" disabled={busy||!!duplicate||!form.title.trim()||!!promotion&&!confirmed}>{busy?'Submitting…':community?'Submit game for review':'Create local game'}</button>
  </>}
  {error&&<p className="error" role="alert">{error}</p>}
 </form>;
}

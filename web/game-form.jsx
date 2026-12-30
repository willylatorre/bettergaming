import React,{useState} from 'react';
import {Globe,Lock} from 'lucide-react';
import {GameLogo} from './game-logo.jsx';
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

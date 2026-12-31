import React,{useEffect,useRef,useState} from 'react';
import {Dialog,DialogBackdrop,DialogClose,DialogContent,DialogDescription,DialogTitle,DialogTrigger} from '@ui-sdk/react/dialog';
import {BookOpen,History,Plus,Pencil,Trash2,UserRound,Sparkles} from 'lucide-react';
import {api} from './api.mjs';
import './player-memory.css';

const kinds={progress:'Progress',goal:'Goals',preference:'Preferences',question_topic:'Question topics',decision:'Decisions'};
const dateLabel=value=>value?new Date(value).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}):'';
const initialDraft=(kind='goal')=>({id:null,kind,content:''});
function MemoryItem({item,onEdit,onForget,busy,history=false}){
 const author=item.edited_by==='user'?'Added or edited by you':item.edited_by==='extractor'?'Remembered from conversation':'Migrated from previous memory';
 return <article className="memory-item"><div className="memory-item-top"><span className="memory-origin">{item.edited_by==='extractor'?<Sparkles size={14}/>:<UserRound size={14}/>} {author}</span>{!history&&<div className="memory-item-actions"><button type="button" className="secondary" aria-label={'Edit '+item.content} disabled={busy} onClick={()=>onEdit(item)}><Pencil size={14}/> Edit</button><button type="button" className="secondary" aria-label={'Forget '+item.content} disabled={busy} onClick={()=>onForget(item)}><Trash2 size={14}/> Forget</button></div>}</div>
  <p className="memory-item-content">{item.content}</p>
  {item.evidence&&<blockquote className="memory-evidence">{item.edited_by==='user'?'Previous source: ':''}“{item.evidence}”</blockquote>}
  <small>{item.source_message_id?'Chat message #'+item.source_message_id+' · ':''}{history?'Superseded '+dateLabel(item.updated_at):dateLabel(item.updated_at||item.created_at)}</small>
 </article>;
}
// A revision change invalidates both lists; a page from an old revision
// must never resurrect a forgotten item or hide a newly superseded one.
function useMemoryPages(request,base,status,revision,enabled=true){
 const [state,setState]=useState({key:null,page:null,loading:false,error:''});
 const generation=useRef(0),controller=useRef(null);
 const key=base+':'+status+':'+revision;
 async function fetchPage(previous=null){
  controller.current?.abort();
  const abort=new AbortController();controller.current=abort;
  const sequence=++generation.current;
  setState({key,page:previous,loading:true,error:''});
  const load=async prior=>{
   const params=new URLSearchParams({status});
   if(prior){params.set('before',prior.nextBefore);params.set('revision',String(prior.memory_revision));}
   return request(base+'/items?'+params,undefined,{signal:abort.signal});
  };
  try{
   let page;
   try{page=await load(previous);}
   catch(e){if(e.status!==409||!previous)throw e;previous=null;page=await load(null);}
   if(abort.signal.aborted||sequence!==generation.current)return;
   if(base!=='/api/games/'+page.gameId+'/memory'||page.status!==status||BigInt(page.memory_revision)<BigInt(revision??0))throw Error('Memory changed; refresh the list.');
   if(previous){
    if(String(previous.memory_revision)!==String(page.memory_revision))throw Error('Memory changed; refresh the list.');
    const seen=new Set(previous.items.map(item=>item.id));
    page={...page,items:[...previous.items,...page.items.filter(item=>!seen.has(item.id))]};
   }
   setState({key,page,loading:false,error:''});
  }catch(e){if(!abort.signal.aborted&&sequence===generation.current)setState({key,page:previous,loading:false,error:e.message});}
 }
 useEffect(()=>{
  if(enabled)void fetchPage();
  return()=>{generation.current++;controller.current?.abort();};
 },[key,enabled,request]);
 const value=state.key===key?state:{page:null,loading:enabled,error:''};
 return {...value,more:()=>fetchPage(value.page),retry:()=>fetchPage()};
}
export function PlayerMemory({game,state,notify,onRefresh,request=api}){
 const [saved,setSaved]=useState(null),[draft,setDraft]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[clearOpen,setClearOpen]=useState(false),[historyOpen,setHistoryOpen]=useState(false);
 const current=saved&&BigInt(saved.memory_revision)>=BigInt(state.memory_revision)?saved:state;
 const base='/api/games/'+game.id+'/memory';
 const activeList=useMemoryPages(request,base,'active',current.memory_revision);
 const historyList=useMemoryPages(request,base,'superseded',current.memory_revision,historyOpen);
 const latestRevision=Math.max(Number(activeList.page?.memory_revision??0),Number(historyList.page?.memory_revision??0));
 useEffect(()=>{if(latestRevision>Number(current.memory_revision??0))void onRefresh?.();},[latestRevision,current.memory_revision]);
 const active=activeList.page?.items||[],past=historyList.page?.items||[];
 const pinned=activeList.page?.progressItem;
 const progress=pinned?[pinned,...active.filter(i=>i.kind==='progress'&&i.id!==pinned.id)]:active.filter(i=>i.kind==='progress');
 const loaded=!!activeList.page;
 function pager(list,label){
  return <>{list.error&&<div className="error" role="alert">{list.error} <button className="secondary" onClick={list.retry}>Retry</button></div>}{list.loading&&<p className="muted" role="status">Loading memory…</p>}{list.page?.nextBefore&&<button className="secondary" type="button" disabled={list.loading||busy} onClick={list.more}>{label}</button>}</>;
 }
 async function mutate(path,data,options,notice){
  setBusy(true);setError('');
  try{const value=await request(base+path,data,options);setSaved(value);setDraft(null);setClearOpen(false);notify?.(notice);void onRefresh?.();}
  catch(e){setError(e.message);}
  finally{setBusy(false);}
 }
 function edit(item){setError('');setDraft({id:item.id,kind:item.kind,content:item.content})}
 function forget(item){void mutate('/items/'+item.id,undefined,{method:'DELETE'},'Memory item forgotten')}
 function submit(e){e.preventDefault();if(!draft?.content.trim())return;void mutate('/items'+(draft.id?'/'+draft.id:''),{kind:draft.kind,content:draft.content.trim()},undefined,'Memory saved')}
 function itemProps(item){return {item,onEdit:edit,onForget:forget,busy}}
 return <div className="content player-memory">
  <div className="section-heading"><div><h1>What I know about this game</h1><p className="muted">Only your remembered progress and preferences for {game.title}.</p></div><button className="secondary" disabled={busy} onClick={()=>{setDraft(initialDraft());setError('')}}><Plus size={16}/> Add memory</button></div>
  {error&&!clearOpen&&<div className="error" role="alert">{error}</div>}
  {draft&&<form className="panel stack memory-edit" onSubmit={submit}>
   <h2>{draft.id?'Edit memory':'Add memory'}</h2>
   <label>Category<select value={draft.kind} onChange={e=>setDraft({...draft,kind:e.target.value})}>{Object.entries(kinds).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
   <label>Remember<textarea autoFocus rows={4} maxLength={12000} required value={draft.content} onChange={e=>setDraft({...draft,content:e.target.value})}/></label>
   <div className="actions"><button type="submit" className="primary" disabled={busy||!draft.content.trim()}>Save memory</button><button type="button" className="secondary" disabled={busy} onClick={()=>setDraft(null)}>Cancel</button></div>
  </form>}
  <section className="memory-group"><div className="memory-group-heading"><h2><BookOpen size={18}/> Current progress</h2>{loaded&&!progress.length&&<button className="secondary" disabled={busy} onClick={()=>setDraft(initialDraft('progress'))}><Plus size={15}/> Set progress</button>}</div>
   {progress.length?progress.map(item=><MemoryItem key={item.id} {...itemProps(item)}/>):<div className="panel muted">{loaded?'No progress recorded.':current.progress||'Loading progress…'}</div>}
  </section>
  {loaded&&!active.length&&!progress.length&&<p className="muted memory-empty">Nothing remembered yet. Tell your companion what you have done, or add memory manually.</p>}
  {Object.entries(kinds).filter(([key])=>key!=='progress').map(([key,title])=>{const entries=active.filter(i=>i.kind===key);return entries.length?<section className="memory-group" key={key}><div className="memory-group-heading"><h2>{title}</h2><span className="muted">{entries.length}</span></div>{entries.map(item=><MemoryItem key={item.id} {...itemProps(item)}/>)}</section>:null})}
  {pager(activeList,'Load more active memory')}
  <details className="memory-history" onToggle={e=>setHistoryOpen(e.currentTarget.open)}><summary><History size={16}/> Memory history</summary>{past.map(item=><MemoryItem key={item.id} item={item} history/>)}{historyList.page&&!past.length&&<p className="muted">No superseded memory.</p>}{historyOpen&&pager(historyList,'Load older memory')}</details>
  <section className="panel memory-reset"><div><h2>Start fresh</h2><p className="muted">Clear active memory and progress for this game. Earlier conversation stays visible but is not used to personalize new replies.</p></div>
   <Dialog open={clearOpen} onOpenChange={value=>{if(!busy){setClearOpen(value);setError('')}}}>
    <DialogTrigger className="secondary" disabled={busy}><Trash2 size={16}/> Clear memory</DialogTrigger>
    <DialogBackdrop className="navigation-backdrop"/>
    <DialogContent className="memory-confirm" initialFocus="content">
     <DialogTitle>Clear memory for {game.title}?</DialogTitle>
     <DialogDescription>All current progress and remembered facts for this game will be superseded. You can see them in memory history. Chat messages stay visible, but the assistant starts fresh and will not use earlier conversation as context. Other games are unaffected.</DialogDescription>
     {error&&<div className="error" role="alert">{error}</div>}
     <div className="actions"><DialogClose className="secondary" disabled={busy}>Cancel</DialogClose><button type="button" className="primary memory-danger" disabled={busy} onClick={()=>mutate('/clear',{confirm:true},undefined,'Memory cleared')}>{busy?'Clearing…':'Clear this game’s memory'}</button></div>
    </DialogContent>
   </Dialog>
  </section>
 </div>;
}

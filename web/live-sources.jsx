import React,{useState} from 'react';
import {Bookmark,Check,ExternalLink,Image,Play,Globe} from 'lucide-react';

export function LiveSources({sources,saved,pendingSources=new Set(),canSave,onSave,scope}){
 const [pending,setPending]=useState(new Set());
 if(!sources?.length)return null;
 async function save(source){
  setPending(old=>new Set(old).add(source.id));
  try{await onSave(source);}finally{setPending(old=>{const next=new Set(old);next.delete(source.id);return next;});}
 }
 return <section className="live-sources" aria-label="Live search sources">
  <div className="source-heading"><Globe size={15}/> {sources.every(s=>s.origin==='saved')?'Saved knowledge sources':sources.some(s=>s.origin==='saved')?'Knowledge & live sources':'Live search results'}</div>
  <div className="source-grid">{sources.map(s=>{
   const checked=s.origin==='saved'||saved.has(s.url),submitted=pendingSources.has(s.url),Symbol=s.kind==='video'?Play:s.kind==='image'?Image:Globe;
   return <article className="source-card" key={s.id}>
    <a className="source-link" href={s.url} target="_blank" rel="noopener noreferrer">
     {s.thumbnail&&<img src={s.thumbnail} alt={s.title} loading="lazy" referrerPolicy="no-referrer" onError={e=>{e.currentTarget.hidden=true;}}/>}
     <div className="source-info"><span className="source-kind"><Symbol size={14}/>{s.kind==='video'?'YouTube':s.kind==='image'?'Image':'Web page'}</span><strong>{s.title}</strong><small>{new URL(s.url).hostname} <ExternalLink size={12}/></small></div>
    </a>
    {canSave&&<button className={'source-save '+(checked?'saved':'')} type="button" disabled={checked||submitted||pending.has(s.id)} onClick={()=>save(s)}>{checked||submitted?<Check size={15}/>:<Bookmark size={15}/>} {checked?'Saved to knowledge':submitted?'Submitted for review':pending.has(s.id)?'Saving…':scope==='community'?'Submit to community':'Save to knowledge'}</button>}
   </article>;
  })}</div>
 </section>;
}

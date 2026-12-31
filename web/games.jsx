import {apiFetch} from './native-api.mjs';
import React,{useEffect,useState} from 'react';
import ReactMarkdown from 'react-markdown';
import { ArrowLeft, ArrowRight, BookOpen, Gamepad2, LoaderCircle, Search, FileText } from 'lucide-react';
import { Header } from './public-header.jsx';
import './games.css';

function GameMark({title}){
 const initials=title.split(/\s+/).filter(Boolean).slice(0,2).map(x=>x[0]).join('').toUpperCase();
 return <div className="kg-game-mark" aria-hidden="true">{initials||<Gamepad2 size={30}/>}</div>;
}

function usePublicGames(gameId){
 const [state,setState]=useState({loading:true,data:null,error:''});
 useEffect(()=>{
  const controller=new AbortController();
  setState({loading:true,data:null,error:''});
  apiFetch('/api/public/games'+(gameId?'/'+encodeURIComponent(gameId):''),{signal:controller.signal})
   .then(async r=>{if(!r.ok)throw Error(r.status===404?'Game not found.':'Unable to load the game library.');return r.json()})
   .then(data=>setState({loading:false,data,error:''}))
   .catch(e=>{if(!controller.signal.aborted)setState({loading:false,data:null,error:e.message})});
  return ()=>controller.abort();
 },[gameId]);
 return state;
}

function Catalog({games}){
 const [search,setSearch]=useState('');
 const filtered=games.filter(g=>(g.title+' '+g.genre).toLowerCase().includes(search.trim().toLowerCase()));
 return <>
  <div className="kg-heading"><div><h1>Community games</h1><p>Browse curated game knowledge, without an account.</p></div><label className="kg-search"><Search size={17}/><input type="search" aria-label="Search games" placeholder="Search games" value={search} onChange={e=>setSearch(e.target.value)}/></label></div>
  <div className="kg-grid">{filtered.map(g=><a className="kg-card" key={g.id} href={'/games/'+g.id}><GameMark title={g.title}/><div className="kg-card-copy"><small>{g.genre||'Game'}</small><h2>{g.title}</h2><p>{g.description}</p><span>Explore knowledge <ArrowRight size={15}/></span></div></a>)}</div>
  {!filtered.length&&<p className="kg-empty">{games.length?'No games match your search.':'No community games have been published yet.'}</p>}
 </>;
}

function GameDetail({game,documents}){
 const [selected,setSelected]=useState(documents[0]?.path||'');
 const doc=documents.find(d=>d.path===selected);
 return <>
  <a className="kg-back" href="/games"><ArrowLeft size={16}/> Community games</a>
  <div className="kg-detail-head"><GameMark title={game.title}/><div><small>{game.genre||'Game'} · Community knowledge</small><h1>{game.title}</h1><p>{game.description}</p></div></div>
  <div className="kg-docs"><aside aria-label="Knowledge documents"><h2><BookOpen size={17}/> Documents</h2>{documents.map(d=><button key={d.path} className={selected===d.path?'kg-selected':''} onClick={()=>setSelected(d.path)} aria-pressed={selected===d.path}><FileText size={15}/><span>{d.path}</span><small>v{d.revision}</small></button>)}</aside><article className="kg-document">{doc?<><div className="kg-doc-head"><span>{doc.path}</span><span>Revision {doc.revision}</span></div><ReactMarkdown components={{a:({node,...props})=><a {...props} target="_blank" rel="noopener noreferrer"/>,img:({alt})=><span>{alt||'Image'}</span>}}>{doc.markdown}</ReactMarkdown></>:<p className="kg-empty">No published documents yet.</p>}</article></div>
 </>;
}

export function GamesLibrary({gameId}){
 const {loading,data,error}=usePublicGames(gameId);
 return <div className="bg-landing"><Header/><main className="bg-container kg-library">{loading?<div className="kg-status" role="status"><LoaderCircle className="spin" size={24}/> Loading knowledge…</div>:error?<div className="kg-status"><h1>{error}</h1><a className="bg-button bg-button-primary" href="/games">Back to games</a></div>:gameId?<GameDetail {...data}/>:<Catalog games={data}/>}</main></div>;
}

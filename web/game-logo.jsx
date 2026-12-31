import {artworkUrl} from './native-api.mjs';
import React,{useState} from 'react';

function Artwork({logo,title,initials}){
 const [loaded,setLoaded]=useState(false),[failed,setFailed]=useState(false);
 return <>
  {!loaded&&<span aria-hidden="true">{initials}</span>}
  {logo&&!failed&&<img src={artworkUrl(logo)} alt={title+' artwork'} style={{display:loaded?undefined:'none'}} referrerPolicy="no-referrer"
   onLoad={()=>setLoaded(true)} onError={()=>{setLoaded(false);setFailed(true)}}/>}
 </>;
}
export function GameLogo({game,large=false}){
 const title=game?.title||'BetterGaming',logo=game?.logo||'';
 const initials=title.split(/\s+/).slice(0,3).map(s=>s[0]).join('')||'BG';
 // Key the loading state by URL instead of resetting it in an effect that
 // can race a cached error event and leave a broken image on screen.
 return <span className={'game-logo '+(large?'large':'')}><Artwork key={logo} logo={logo} title={title} initials={initials}/></span>;
}

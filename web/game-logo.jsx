import React,{useEffect,useState} from 'react';
export function GameLogo({game,large=false}){
 const [failed,setFailed]=useState(false);
 useEffect(()=>setFailed(false),[game?.logo]);
 return <span className={'game-logo '+(large?'large':'')}>{game?.logo&&!failed?<img src={game.logo} alt={game.title+' logo'} onError={()=>setFailed(true)} referrerPolicy="no-referrer"/>:<span>{game?.title?.split(/\s+/).slice(0,3).map(s=>s[0]).join('')||'BG'}</span>}</span>;
}

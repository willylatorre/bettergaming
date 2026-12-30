export const gameViews=['chat','knowledge','memory'];
export function workspaceLocation(href='/app'){
 const url=new URL(href,'http://bettergaming.local');
 const game=url.searchParams.get('game')||'';
 const raw=url.searchParams.get('view');
 const view=url.pathname==='/community/review'?'review':raw==='studio'?'knowledge':['chat','knowledge','memory','settings'].includes(raw)?raw:'chat';
 return {game:/^[a-z0-9-]{1,100}$/.test(game)?game:'',view};
}
export function workspaceHref(game,view='chat'){
 const params=new URLSearchParams();
 if(game)params.set('game',game);
 if(view!=='chat'&&view!=='review')params.set('view',view);
 return (view==='review'?'/community/review':'/app')+(params.size?'?'+params.toString():'');
}
export function libraryGames(games){
 return games.filter(g=>g.scope==='local'||g.in_library||g.publication==='pending');
}
export function selectedGame(games,requested){
 const library=libraryGames(games);
 return library.find(g=>g.id===requested)||library[0]||null;
}
export function gameStateFor(states,game){
 return game?states[game]||null:null;
}
export function putGameState(states,game,value){
 if(value?.gameId&&value.gameId!==game)return states;
 return {...states,[game]:value};
}

export function toChatMessages(messages=[]){
 return (messages||[]).map((m,i)=>({id:String(m.id??i),role:m.role,parts:[{type:'text',text:m.content},...(m.ui?[{type:'data-ui',data:m.ui}]:[]),...(m.live_sources?.length?[{type:'data-sources',data:m.live_sources}]:[])]}));
}

// A live assistant message can contain abandoned tool-turn text parts. Persisted
// messages contain one text part. Never concatenate attempts.
export function chatMessageText(message){
 return message.parts.findLast(p=>p.type==='text')?.text||'';
}

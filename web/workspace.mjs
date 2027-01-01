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

export function toChatMessages(messages=[],sessionImages){
 return (messages||[]).map((m,i)=>({id:String(m.id??i),role:m.role,parts:[{type:'text',text:m.content},/* Legacy history metadata is accepted during deploy, but never used to fetch images. */...(m.image_count?[{type:'data-attachments',data:{count:m.image_count}}]:[]),...(sessionImages?.get(m.request_id)||[]).map((url,i)=>({type:'file',mediaType:url.slice(5,url.indexOf(';')),filename:'Screenshot '+(i+1),url})),...(m.activity?.length?[{type:'data-activity',data:m.activity}]:[]),...(m.ui?[{type:'data-ui',data:m.ui}]:[]),...(m.live_sources?.length?[{type:'data-sources',data:m.live_sources}]:[])]}));
}

// A live assistant message can contain abandoned tool-turn text parts. Persisted
// messages contain one text part. Never concatenate attempts.
export function chatMessageText(message){
 return message.parts.findLast(p=>p.type==='text')?.text||'';
}

// Exact bigint ordering, including ids beyond Number.MAX_SAFE_INTEGER.
export function mergeMessages(existing=[],incoming=[]){
 const rows=new Map(existing.map(row=>[String(row.id),row]));
 for(const row of incoming)rows.set(String(row.id),row);
 return [...rows.values()].sort((a,b)=>BigInt(a.id)<BigInt(b.id)?-1:BigInt(a.id)>BigInt(b.id)?1:0);
}
export function mergeLatestState(old,value){
 if(!old)return value;
 // Retain fetched older pages only when the newest window overlaps. A disjoint
 // window may contain a gap, so start a new contiguous history instead.
 const ids=new Set((old.messages||[]).map(row=>String(row.id)));
 const overlaps=(value.messages||[]).some(row=>ids.has(String(row.id)));
 return overlaps?{...value,messages:mergeMessages(old.messages,value.messages),nextBefore:old.nextBefore}:value;
}
export function mergeHistoryPage(old,page,direction,cursor){
 if(!old||page.gameId!==old.gameId)return old;
 if(direction==='before'&&old.nextBefore!==cursor)return old;
 return {...old,messages:mergeMessages(old.messages,page.messages),...(direction==='before'?{nextBefore:page.nextBefore}:{})};
}
// Session-scoped stale-while-revalidate cache. A patch invalidates any older
// in-flight full-state response, preventing optimistic/targeted data regression.
export function createWorkspaceCache({now=Date.now,ttl=30000}={}){
 let epoch=0,states={},fresh=new Map(),pending=new Map();
 function cancel(game){const flight=pending.get(game);if(flight){pending.delete(game);flight.controller.abort();}}
 function reset(){for(const game of pending.keys())cancel(game);epoch++;states={};fresh.clear();}
 function put(game,value){if(value?.gameId!==game)return false;states=putGameState(states,game,value);return true;}
 function discard(game){cancel(game);fresh.delete(game);if(states[game]){const next={...states};delete next[game];states=next;}}
 function seed(value){if(value&&put(value.gameId,value))fresh.set(value.gameId,now());}
 function patch(game,owner,update){
  if(owner!==epoch||!states[game])return undefined;
  const next=update(states[game]);if(next===states[game]||next?.gameId!==game)return states[game];
  cancel(game);put(game,next);return next;
 }
 function load(game,fetchState,{force=false}={}){
  if(pending.has(game))return pending.get(game).promise;
  if(!force&&states[game]&&fresh.has(game)&&now()-fresh.get(game)<ttl)return Promise.resolve(states[game]);
  const owner=epoch,controller=new AbortController(),flight={controller};
  pending.set(game,flight);
  flight.promise=Promise.resolve().then(()=>fetchState(controller.signal)).then(value=>{
   if(epoch!==owner||pending.get(game)!==flight||value?.gameId!==game)return undefined;
   put(game,mergeLatestState(states[game],value));fresh.set(game,now());return states[game];
  }).catch(error=>{if(epoch===owner&&pending.get(game)===flight)throw error;}).finally(()=>{if(pending.get(game)===flight)pending.delete(game);});
  return flight.promise;
 }
 return {reset,seed,patch,load,discard,snapshot:()=>states,get:game=>states[game],owner:()=>epoch};
}

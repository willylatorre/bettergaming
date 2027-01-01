import {isNativeApp} from './native-api.mjs';
import {beginPerf,finishPerf} from './performance.mjs';
import React,{useCallback,useEffect,useRef,useState} from 'react';
import {MessagesSquare,Database,Settings,LogOut,Plus,BookOpen,CheckCircle2,ArrowRight,ShieldCheck,Menu,LoaderCircle,Globe,GitPullRequest,Lock,PanelLeftOpen,PanelLeftClose} from 'lucide-react';
import {GameLogo} from './game-logo.jsx';
import {CommandPalette} from './command-palette.jsx';
import {matchingCommunityGame} from '../server/game-identity.mjs';
import {Mark} from './mark.jsx';
import {lazyView,ViewBoundary,preloadOnIntent} from './lazy-view.jsx';
import {routeForPath,postLoginDestination} from './routes.mjs';
import {api} from './api.mjs';
import {workspaceLocation,workspaceHref,libraryGames,selectedGame,gameStateFor,createWorkspaceCache,mergeHistoryPage} from './workspace.mjs';
import {useSmallViewport} from './viewport.mjs';
import './navigation.css';
const NavigationDrawer=lazyView(()=>import('./navigation-drawer.jsx'),'NavigationDrawer');
const Chat=lazyView(()=>import('./chat.jsx'),'Chat');
const Studio=lazyView(()=>import('./studio.jsx'),'Studio');
const PlayerMemory=lazyView(()=>import('./player-memory.jsx'),'PlayerMemory');
const GameForm=lazyView(()=>import('./game-form.jsx'),'GameForm');
const SettingsPage=lazyView(()=>import('./settings.jsx'),'SettingsPage');
const CommunityDashboard=lazyView(()=>import('./community-review.jsx'),'CommunityDashboard');
const views={chat:Chat,knowledge:Studio,memory:PlayerMemory,settings:SettingsPage,review:CommunityDashboard,add:GameForm};
const viewIntent=view=>preloadOnIntent(views[view]);
function Brand(){return <div className="brand"><Mark/><strong>better<span>gaming</span><small> /</small></strong></div>}
function Login({onLogin}){const[email,setEmail]=useState(''),[password,setPassword]=useState(''),[err,setErr]=useState(''),[busy,setBusy]=useState(false),[google,setGoogle]=useState(false);useEffect(()=>{api('/api/public/auth-config').then(x=>setGoogle(x.googleEnabled)).catch(()=>{})},[]);async function social(){setBusy(true);setErr('');try{const params=new URLSearchParams(location.search),returnPath=postLoginDestination(location.pathname,params.has('oauth_error')?'':location.search),callbackURL=location.origin+(returnPath&&!returnPath.startsWith('/api/auth/')?returnPath:'/app'),oauth=routeForPath(location.pathname)==='sign-in'&&!params.has('oauth_error')&&params.has('client_id');const data=await api('/api/auth/sign-in/social',{provider:'google',callbackURL,errorCallbackURL:location.origin+'/sign-in?oauth_error=1',oauth_query:oauth?location.search.slice(1)||undefined:undefined});if(data.url)location.href=data.url;else throw Error('Unable to start Google sign-in.')}catch(e){setErr(e.message);setBusy(false)}}async function submit(e){e.preventDefault();setBusy(true);setErr('');try{const params=new URLSearchParams(location.search),oauth=routeForPath(location.pathname)==='sign-in'&&!params.has('oauth_error')&&params.has('client_id');const data=await api('/api/auth/sign-in/email',{email,password,oauth_query:oauth?location.search.slice(1)||undefined:undefined});if(data.url&&data.redirect){location.href=data.url;return;}const destination=postLoginDestination(location.pathname,new URLSearchParams(location.search).has('oauth_error')?'':location.search);if(destination){location.href=destination;return;}await onLogin();}catch(e){setErr(e.message)}finally{setBusy(false)}}return <div className="auth-page"><div className="auth-box"><Brand/><div className="auth-intro"><span className="eyebrow"><ShieldCheck size={14}/> PRIVATE WORKSPACE</span><h1>Ask about your games.</h1><p>Use community knowledge and your personal progress to get answers about the games you love.</p></div><form onSubmit={submit}><label>Email<input type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@example.com" required/></label><label>Password<input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required/></label>{err&&<div className="error">{err}</div>}<button className="primary" disabled={busy}>{busy?'Signing in…':'Sign in'} <ArrowRight size={17}/></button></form>{google&&<button type="button" className="secondary" onClick={social} disabled={busy}>Continue with Google</button>}{new URLSearchParams(location.search).has('oauth_error')&&<p className="muted">Google sign-in failed. Sign in with your existing password and link Google in Settings first.</p>}</div></div>}
function Consent(){const[err,setErr]=useState('');async function answer(accept){try{const result=await api('/api/auth/oauth2/consent',{accept,oauth_query:location.search.slice(1)});const url=result.url||result.redirectURI||result.redirect_uri;if(url)location.href=url;else setErr('Authorization completed. Return to your client.');}catch(e){setErr(e.message)}}return <div className="auth-page"><div className="auth-box"><Brand/><h1>Connect an AI client</h1><p>Allow this client to read game knowledge through MCP? Your chat history, player memory and admin access are not shared.</p><div className="scope"><BookOpen size={18}/> Read-only game knowledge</div><p className="muted">Requested client: {new URLSearchParams(location.search).get("client_id")||"Unknown"}</p>{err&&<div className="error">{err}</div>}<button className="primary" onClick={()=>answer(true)}>Allow access</button><button className="secondary" onClick={()=>answer(false)}>Deny</button></div></div>}
const gameNavViews=[['chat','Conversation',MessagesSquare],['knowledge','Knowledge',Database],['memory','Player memory',BookOpen]];
const scopeText=g=>g.scope==='local'?'Private game':g.publication==='pending'?'Awaiting review':'Community game';
function WorkspaceNavigation({game,games,view,go,select,prefetch,add,promote,communityMatch,me,signOut,desktop,collapsed,toggle}){
 const [hint,setHint]=useState(null);
 function showHint(event){
  if(!collapsed)return;
  const control=event.target.closest('button,a');
  if(!control)return;
  const rect=control.getBoundingClientRect();
  setHint({label:control.getAttribute('aria-label'),top:Math.max(36,Math.min(window.innerHeight-36,rect.top+rect.height/2))});
 }
 const hideHint=()=>setHint(null);
 const ToggleIcon=collapsed?PanelLeftOpen:PanelLeftClose;
 return <div className="workspace-navigation" onFocus={showHint} onBlur={hideHint}
  onPointerOver={showHint} onPointerOut={hideHint} onScroll={hideHint}
  onKeyDown={event=>{if(event.key==='Escape')hideHint()}}>
  {desktop?<div className="sidebar-heading">
   {!collapsed&&<Brand/>}
   <button className="workspace-icon-button" aria-label={collapsed?'Expand sidebar':'Collapse sidebar'}
    aria-expanded={!collapsed} onClick={()=>{hideHint();toggle()}}><ToggleIcon size={18}/></button>
  </div>:<Brand/>}
  {collapsed&&hint&&<span className="sidebar-hint" aria-hidden="true" style={{top:hint.top}}>{hint.label}</span>}
  {game?<div className="workspace-current"><span className="workspace-label">Current game</span><div className="workspace-current-game"><GameLogo game={game}/><div><strong>{game.title}</strong><small>{scopeText(game)}</small></div></div><nav aria-label={game.title+' workspace'}>{gameNavViews.map(([id,label,Icon])=><button aria-label={label} key={id} className={'nav '+(view===id?'active':'')} aria-current={view===id?'page':undefined} onPointerEnter={()=>viewIntent(id)} onFocus={()=>viewIntent(id)} onClick={()=>go(id)}><Icon size={18}/><span>{label}</span></button>)}</nav>{game.scope==='local'&&<button aria-label={communityMatch?'Community version':'Submit to community'} className="nav workspace-promote" onPointerEnter={()=>viewIntent('add')} onFocus={()=>viewIntent('add')} onClick={promote}><Globe size={17}/><span>{communityMatch?'Community version':'Submit to community'}</span></button>}</div>:<p className="muted workspace-no-game">Choose a game to start a conversation.</p>}
  <div className="workspace-games"><div className="workspace-section-title"><span>Your games</span><button className="workspace-icon-button" aria-label="Add game" onPointerEnter={()=>viewIntent('add')} onFocus={()=>viewIntent('add')} onClick={add}><Plus size={18}/></button></div>
   {games.map(g=><button className={'game-nav '+(g.id===game?.id?'selected':'')} key={g.id} aria-label={g.title+' · '+scopeText(g)} aria-pressed={g.id===game?.id} onPointerEnter={()=>prefetch(g.id)} onFocus={()=>prefetch(g.id)} onClick={()=>select(g.id)}><GameLogo game={g}/><span className="workspace-game-title">{g.title}<small>{g.scope==='local'?'Private':g.publication==='pending'?'Pending review':'Community'}</small></span>{g.id===game?.id&&<CheckCircle2 size={16} className="workspace-game-check"/>}</button>)}
   {!games.length&&<p className="muted workspace-no-game">Your library is empty.</p>}
  </div>
  <div className="workspace-global"><span className="workspace-label">BetterGaming</span><a aria-label="Browse community" className="nav" href="/games"><Globe size={18}/><span>Browse community</span></a><a aria-label="Contributions" className="nav" href="/contributions"><GitPullRequest size={18}/><span>Contributions</span></a>{me.admin&&<button aria-label="Community review" className={'nav '+(view==='review'?'active':'')} onPointerEnter={()=>viewIntent('review')} onFocus={()=>viewIntent('review')} onClick={()=>go('review')}><GitPullRequest size={18}/><span>Community review</span></button>}<button aria-label="Settings" className={'nav '+(view==='settings'?'active':'')} onPointerEnter={()=>viewIntent('settings')} onFocus={()=>viewIntent('settings')} onClick={()=>go('settings')}><Settings size={18}/><span>Settings</span></button></div>
  <div className="account"><span className="avatar">{me.email[0].toUpperCase()}</span><div><strong>{me.username||me.email.split('@')[0]}</strong><small>Private workspace</small></div><button title="Sign out" aria-label="Sign out" onClick={signOut}><LogOut size={17}/></button></div>
 </div>
}
const sidebarKey='bettergaming.sidebar.collapsed';
export function App(){
 const [collapsed,setCollapsed]=useState(()=>{
  try{return localStorage.getItem(sidebarKey)==='1'}catch{return false}
 });
 function toggleSidebar(){
  setCollapsed(!collapsed);
  try{localStorage.setItem(sidebarKey,collapsed?'0':'1')}catch{/* Storage may be disabled. */}
 }
 const [me,setMe]=useState(undefined),[entitlement,setEntitlement]=useState(null),[games,setGames]=useState([]),[loaded,setLoaded]=useState(false),[route,setRoute]=useState(location.pathname+location.search),[states,setStates]=useState({}),[stateErrors,setStateErrors]=useState({}),[toast,setToast]=useState(''),[sidebar,setSidebar]=useState(false),[adding,setAdding]=useState(false),[visitedChats,setVisitedChats]=useState(()=>new Set());
 const [cache]=useState(()=>createWorkspaceCache()),session=useRef(null),messageRequests=useRef(new Map()),toastTimer=useRef(null),navPerf=useRef(null);
 const compact=useSmallViewport('(max-width: 900px)');
 const selection=workspaceLocation(route),library=libraryGames(games),game=selectedGame(games,selection.game),active=game?.id||'',view=selection.view==='review'&&!me?.admin?'chat':selection.view,state=gameStateFor(states,active);
 const notify=useCallback(m=>{setToast(m);clearTimeout(toastTimer.current);toastTimer.current=setTimeout(()=>setToast(''),4500)},[]);
 const navigate=(path,{replace=false}={})=>{if(!replace&&path!==location.pathname+location.search){const target=workspaceLocation(path);if(target.view==='chat'){finishPerf(navPerf.current,'interrupted');navPerf.current=beginPerf('navigation',states[target.game]?'warm':'cold');}else{finishPerf(navPerf.current,'interrupted');navPerf.current=null;}}setAdding(false);if(path!==location.pathname+location.search){history[replace?'replaceState':'pushState']({},'',path);setRoute(path);}setSidebar(false);};
 const go=(next,id=active)=>{viewIntent(next);navigate(workspaceHref(id,next));};
 useEffect(()=>{const pop=()=>{setRoute(location.pathname+location.search);setAdding(false);setSidebar(false)};window.addEventListener('popstate',pop);return()=>window.removeEventListener('popstate',pop)},[]);
 const clearSession=useCallback(()=>{
  session.current=null;setAdding(false);setVisitedChats(new Set());cache.reset();messageRequests.current.clear();setMe(null);setEntitlement(null);setGames([]);setStates({});setStateErrors({});setLoaded(false);setSidebar(false);
 },[cache]);
 const publishCache=useCallback(()=>setStates(cache.snapshot()),[cache]);
 async function bootstrap(){
  const owner={lastGame:null,desiredGame:null,savingGame:false};session.current=owner;setAdding(false);setVisitedChats(new Set());cache.reset();messageRequests.current.clear();setStates({});setStateErrors({});setGames([]);setLoaded(false);setMe(undefined);
  try{
   if(['sign-in','consent'].includes(routeForPath(location.pathname))){
    const x=await api('/api/me');if(session.current===owner)setMe(x);return x;
   }
   const initialRoute=location.pathname+location.search,requested=workspaceLocation(initialRoute);
   const value=await api('/api/workspace?game='+encodeURIComponent(requested.game));
   if(session.current!==owner)return;
   owner.lastGame=value.lastGameId||null;
   const restored=value.selectedGameId||value.state?.gameId||selectedGame(value.games,requested.game)?.id;
   // Resolve the authenticated account's preference before rendering the library.
   // Explicit accessible game links win; stale or inaccessible IDs fall back safely.
   if(restored&&restored!==requested.game&&location.pathname+location.search===initialRoute&&['workspace','community-review'].includes(routeForPath(location.pathname)))navigate(workspaceHref(restored,requested.view),{replace:true});
   cache.seed(value.state);publishCache();setMe(value.me);setEntitlement(value.entitlement);setGames(value.games);setLoaded(true);return value.me;
  }catch(e){if(session.current===owner){clearSession();if(e.status!==401)notify(e.message);}}
 }
 async function refreshMe(){
  const owner=session.current;
  try{
   const [x,access]=await Promise.all([api('/api/me'),api('/api/entitlements').catch(()=>null)]);
   if(session.current===owner){if(x.email!==me?.email)return bootstrap();setMe(x);setEntitlement(access);}
   return x;
  }catch(e){if(session.current===owner){if(e.status===401)clearSession();else notify(e.message);}}
 }
 async function refreshGames(){
  const owner=session.current;if(!owner)return [];const g=await api('/api/games');
  if(session.current===owner){const allowed=new Set(libraryGames(g).map(game=>game.id));for(const id of Object.keys(cache.snapshot()))if(!allowed.has(id))cache.discard(id);publishCache();setGames(g);setLoaded(true);}
  return g;
 }
 const refreshState=useCallback(async(id,{force=false}={})=>{
  if(!id||!session.current)return;
  const owner=session.current;
  try{
   const value=await cache.load(id,signal=>api('/api/games/'+id+'/state',undefined,{signal}),{force});
   if(session.current===owner&&value){publishCache();setStateErrors(old=>old[id]?{...old,[id]:''}:old);return cache.get(id);}
  }catch(e){if(session.current===owner){if(e.status===401){clearSession();return;}if(e.status===404){cache.discard(id);publishCache();}setStateErrors(old=>({...old,[id]:e.message}));}}
 },[cache,publishCache,clearSession]);
 const refreshMemory=useCallback(async(id,expectedEpoch=cache.owner())=>{
  const owner=session.current,epoch=cache.owner();if(!owner||epoch!==expectedEpoch||!cache.get(id))return;
  try{
   const value=await api('/api/games/'+id+'/memory');
   if(session.current!==owner||value.gameId!==id)return;
   cache.patch(id,epoch,old=>BigInt(value.memory_revision??0)<BigInt(old.memory_revision??0)?old:{...old,...value});publishCache();
  }catch(e){if(session.current===owner&&e.status===401)clearSession();}
 },[cache,publishCache,clearSession]);
 const loadMessages=useCallback(async(id,direction,expectedEpoch=cache.owner())=>{
  const owner=session.current,epoch=cache.owner(),initial=cache.get(id);
  if(!owner||epoch!==expectedEpoch||!initial)return;
  const key=id+':'+direction;
  if(messageRequests.current.has(key)){
   const result=await messageRequests.current.get(key);
   if(direction==='before'||session.current!==owner)return result;
   // A second completed stream may have committed after the previous delta read.
   return loadMessages(id,direction,epoch);
  }
  const cursor=direction==='before'?initial.nextBefore:String(initial.messages.at(-1)?.id??0);
  if(cursor===null||cursor===undefined)return initial;
  const pending=(async()=>{
   try{
    let anchor=cursor;
    // Normal completion adds two rows. Catch up a bounded number of pages if
    // another device wrote more, then refresh the latest contiguous window.
    for(let i=0;i<4;i++){
     const page=await api('/api/games/'+id+'/messages?'+direction+'='+encodeURIComponent(anchor));
     if(session.current!==owner||page.gameId!==id)return;
     cache.patch(id,epoch,old=>mergeHistoryPage(old,page,direction,cursor));publishCache();
     if(direction==='before'||!page.nextAfter)return cache.get(id);
     anchor=page.nextAfter;
    }
    return refreshState(id,{force:true});
   }catch(e){if(session.current===owner){if(e.status===401)clearSession();else if(e.status===404){cache.discard(id);publishCache();}else notify(e.message);}return undefined;}
  })().finally(()=>{if(messageRequests.current.get(key)===pending)messageRequests.current.delete(key);});
  messageRequests.current.set(key,pending);return pending;
 },[cache,publishCache,refreshState,clearSession,notify]);
 const prefetch=id=>{if(id!==active&&me&&loaded&&(!entitlement?.enforced||entitlement.active)&&!navigator.connection?.saveData)void refreshState(id);};
 useEffect(()=>{if(selection.view==='chat')navPerf.current=beginPerf('navigation','cold');if(routeForPath(location.pathname)==='workspace'&&selection.view!=='review')viewIntent(selection.view);void bootstrap()},[]);
 const onChatReady=useCallback(id=>{
  if(navPerf.current&&me&&loaded&&active===id&&view==='chat'&&(!selection.game||selection.game===active)){const trace=navPerf.current;navPerf.current=null;requestAnimationFrame(()=>requestAnimationFrame(()=>finishPerf(trace)));}
 },[me,loaded,active,view,selection.game]);
 useEffect(()=>{if(!me||!loaded||!active||!state||view!=='chat'||adding||entitlement?.enforced&&!entitlement.active)return;setVisitedChats(old=>old.has(active)?old:new Set([...old,active]));},[me,loaded,active,Boolean(state),view,adding,entitlement]);
 useEffect(()=>{if(me&&routeForPath(location.pathname)==='sign-in')location.replace(postLoginDestination(location.pathname,new URLSearchParams(location.search).has('oauth_error')?'':location.search));},[me?.email]);
 useEffect(()=>{if(loaded&&active&&selection.game!==active&&routeForPath(location.pathname)==='workspace')navigate(workspaceHref(active,view),{replace:true})},[loaded,active,selection.game,view]);
 // Remember only actual game navigation, never hover prefetches. Coalesce
 // rapid switches and serialize writes so an earlier request cannot win later.
 useEffect(()=>{
  const owner=session.current;
  if(!owner||!me||!loaded||!active||selection.game!==active||!['chat','knowledge','memory'].includes(view))return;
  owner.desiredGame=active;if(owner.savingGame||owner.lastGame===active)return;
  owner.savingGame=true;
  void(async()=>{
   try{
    while(session.current===owner&&owner.desiredGame!==owner.lastGame){
     const next=owner.desiredGame;
     try{await api('/api/workspace/last-game',{game:next},{keepalive:true});owner.lastGame=next;}
     catch{if(owner.desiredGame===next)break;}
    }
   }finally{owner.savingGame=false;}
  })();
 },[me?.email,loaded,active,selection.game,view]);
 useEffect(()=>{if(me&&active&&loaded&&['chat','memory','knowledge'].includes(view))void refreshState(active)},[active,view,me?.email,loaded,refreshState]);
 useEffect(()=>{if(me&&active&&view==='memory'&&loaded&&state)void refreshMemory(active)},[active,view,me?.email,loaded,Boolean(state),refreshMemory]);
 async function created(id,{keepCurrent=false}={}){const owner=session.current;await refreshGames();if(session.current===owner){setAdding(false);if(!keepCurrent)go('chat',id)}}
 async function signOut(){try{await api('/api/auth/sign-out',{});clearSession();navigate('/app',{replace:true})}catch(e){if(isNativeApp()){clearSession();navigate('/app',{replace:true})}notify(e.message)}}
 const add=()=>{viewIntent('add');setSidebar(false);setAdding('add')};
 const promote=()=>{viewIntent('add');setSidebar(false);setAdding('promote')};
 if(me===undefined)return <div className="auth-page" role="status"><LoaderCircle className="spin" aria-label="Loading workspace"/></div>;
 if(!me)return <><Login onLogin={bootstrap}/><a className="public-browse" href="/games">Browse community games</a></>;
 if(routeForPath(location.pathname)==='consent')return <Consent/>;
 if(routeForPath(location.pathname)==='sign-in')return <div className="auth-page"><LoaderCircle className="spin"/></div>;
 const blocked=entitlement?.enforced&&!entitlement.active,gameView=['chat','knowledge','memory'].includes(view),showChat=gameView&&view==='chat'&&!adding&&!blocked,nav=<WorkspaceNavigation desktop={!compact} collapsed={!compact&&collapsed} toggle={toggleSidebar} game={game} games={library} view={view} go={go} select={id=>go(gameView?view:'chat',id)} prefetch={prefetch} add={add} promote={promote} communityMatch={game?.scope==='local'?matchingCommunityGame(games,game.title):null} me={me} signOut={signOut}/>;
 const title=view==='settings'?'Settings':view==='review'?'Community review':gameNavViews.find(([id])=>id===view)?.[1]||'Conversation';
 return <div className="app workspace-app">
  {!compact&&<aside className={collapsed?"workspace-sidebar is-collapsed":"workspace-sidebar"} aria-label="Workspace navigation">{nav}</aside>}
  <main>
   <header className="workspace-header">
    {compact&&<ViewBoundary><React.Suspense fallback={<button className="workspace-menu-trigger" disabled aria-busy="true"><Menu size={20}/><span className="workspace-menu-label">Menu</span></button>}><NavigationDrawer open={sidebar} onOpenChange={setSidebar} title="Workspace" trigger={<><Menu size={20}/><span className="workspace-menu-label">Menu</span></>} triggerClassName="workspace-menu-trigger">{nav}</NavigationDrawer></React.Suspense></ViewBoundary>}
    <div className="workspace-header-context">{gameView&&game?<><GameLogo game={game}/><div><strong>{game.title}</strong><small>{title}{view==='chat'&&state?.progress?' · '+state.progress:''}</small></div></>:<div><strong>{title}</strong><small>{gameView?'Choose a game':'Account & community'}</small></div>}</div>
    {gameView&&game&&<span className="workspace-header-scope">{game.scope==='local'?<Lock size={14}/>:<Globe size={14}/>}<span>{scopeText(game)}</span></span>}
    <CommandPalette game={game} games={library} go={go} select={id=>go(gameView?view:'chat',id)} add={add} admin={me.admin}/>
   </header>
   {compact&&gameView&&game&&<nav className="workspace-mobile-tabs" aria-label={game.title+' views'}>{gameNavViews.map(([id,label,Icon])=><button className={view===id?'active':''} key={id} aria-current={view===id?'page':undefined} onPointerEnter={()=>viewIntent(id)} onFocus={()=>viewIntent(id)} onClick={()=>go(id)}><Icon size={16}/><span>{id==='chat'?'Chat':id==='memory'?'Memory':label}</span></button>)}</nav>}
   <ViewBoundary key={adding==='promote'?'promote:'+active:adding||view}><React.Suspense fallback={<div className="content" role="status"><LoaderCircle className="spin"/> Loading…</div>}>{blocked&&gameView?<div className="content"><div className="panel stack"><h1>Access inactive</h1><p>Your hosted companion access is not active. Public game knowledge and MCP remain free.</p><a className="secondary" href="/games">Browse community games</a></div></div>:adding?<div className="content"><GameForm key={adding==='promote'?active:'add'} games={games} promotion={adding==='promote'?game:null} api={api} notify={notify} onCreated={created} onClose={()=>setAdding(false)}/></div>:view==='review'&&me.admin?<CommunityDashboard api={api} notify={notify}/>:view==='settings'?<SettingsPage me={me} entitlement={entitlement} notify={notify} refresh={refreshMe}/>:!loaded?<div className="content" role="status"><LoaderCircle className="spin"/> Loading your games…</div>:!game?<div className="welcome"><h1>Choose a game</h1><p>Add a private game or browse community games to start your own conversation.</p><div className="actions workspace-empty-actions"><button className="primary" onClick={add}>Add a game</button><a className="secondary" href="/games">Browse games</a></div></div>:view==='knowledge'?<Studio key={active} me={me} games={games} active={active} fixedGame notify={notify} onGames={refreshGames}/>:view==='memory'&&state?<PlayerMemory key={active} game={game} state={state} notify={notify} onRefresh={()=>refreshMemory(active)}/>:!state?<div className="content" role="status">{stateErrors[active]?<><p className="error">{stateErrors[active]}</p><button className="secondary" onClick={()=>refreshState(active,{force:true})}>Retry</button></>:<><LoaderCircle className="spin"/> Loading {game.title}…</>}</div>:null}</React.Suspense></ViewBoundary>
   {library.filter(g=>states[g.id]&&(visitedChats.has(g.id)||showChat&&g.id===active)).map(g=><div className="workspace-chat-slot" key={g.id} hidden={!(showChat&&g.id===active)}><ViewBoundary><React.Suspense fallback={showChat&&g.id===active?<div className="content" role="status"><LoaderCircle className="spin"/> Loading conversation…</div>:null}><Chat onVisibleReady={showChat&&g.id===active?onChatReady:undefined} key={cache.owner()+':'+g.id} sessionEpoch={cache.owner()} canSave={true} game={g} state={states[g.id]} visible={showChat&&g.id===active} notify={notify} onLoadMessages={loadMessages} onMemoryRefresh={refreshMemory}/></React.Suspense></ViewBoundary></div>)}
  </main>{toast&&<div className="toast" role="status" aria-atomic="true">{toast}</div>}</div>
}

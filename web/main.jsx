import {beginPerf,captureTrace,perfPaint,finishPerf} from './performance.mjs';
import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Gamepad2,MessagesSquare,Database,Settings,LogOut,Send,Plus,BookOpen,PanelLeftClose,Sparkles,CheckCircle2,ChevronRight,ArrowRight,FileText,ShieldCheck,Menu,LoaderCircle,ExternalLink,Globe,GitPullRequest,Lock} from 'lucide-react';
import {Markdown} from './markdown.jsx';
import {PlayerMemory} from './player-memory.jsx';
import {GameLogo,GameForm,PublicLibraryPage,CommunityDashboard} from './community.jsx';
import {SubmissionsPage} from './contributions.jsx';
import {LiveSources} from './live-sources.jsx';
import {Studio} from './studio.jsx';
import {SearchSelect} from './search-select.jsx';
const GameUI=React.lazy(()=>import('./game-ui.jsx').then(module=>({default:module.Generative})));
function Generative({ui}){return ui?<React.Suspense fallback={null}><GameUI ui={ui}/></React.Suspense>:null;}
import {useChat} from '@ai-sdk/react';
import {DefaultChatTransport} from 'ai';
import './style.css';
import {Landing,NotFound,Pricing} from './landing.jsx';
import {routeForPath,postLoginDestination} from './routes.mjs';
import {api} from './api.mjs';
import {workspaceLocation,workspaceHref,libraryGames,selectedGame,gameStateFor,putGameState,toChatMessages} from './workspace.mjs';
import {NavigationDrawer,useSmallViewport} from './navigation-drawer.jsx';
const initials=s=>s?.split(' ').slice(0,2).map(t=>t[0]).join('')||'BG';
function Brand(){return <div className="brand"><span className="brand-mark"><Gamepad2 size={23}/></span><strong>better<span>gaming</span><small> /</small></strong></div>}
function Login({onLogin}){const[email,setEmail]=useState(''),[password,setPassword]=useState(''),[err,setErr]=useState(''),[busy,setBusy]=useState(false),[google,setGoogle]=useState(false);useEffect(()=>{api('/api/public/auth-config').then(x=>setGoogle(x.googleEnabled)).catch(()=>{})},[]);async function social(){setBusy(true);setErr('');try{const params=new URLSearchParams(location.search),returnPath=postLoginDestination(location.pathname,params.has('oauth_error')?'':location.search),callbackURL=location.origin+(returnPath&&!returnPath.startsWith('/api/auth/')?returnPath:'/app'),oauth=routeForPath(location.pathname)==='sign-in'&&!params.has('oauth_error')&&params.has('client_id');const data=await api('/api/auth/sign-in/social',{provider:'google',callbackURL,errorCallbackURL:location.origin+'/sign-in?oauth_error=1',oauth_query:oauth?location.search.slice(1)||undefined:undefined});if(data.url)location.href=data.url;else throw Error('Unable to start Google sign-in.')}catch(e){setErr(e.message);setBusy(false)}}async function submit(e){e.preventDefault();setBusy(true);setErr('');try{const params=new URLSearchParams(location.search),oauth=routeForPath(location.pathname)==='sign-in'&&!params.has('oauth_error')&&params.has('client_id');const data=await api('/api/auth/sign-in/email',{email,password,oauth_query:oauth?location.search.slice(1)||undefined:undefined});if(data.url&&data.redirect){location.href=data.url;return;}const destination=postLoginDestination(location.pathname,new URLSearchParams(location.search).has('oauth_error')?'':location.search);if(destination){location.href=destination;return;}await onLogin();}catch(e){setErr(e.message)}finally{setBusy(false)}}return <div className="auth-page"><div className="auth-box"><Brand/><div className="auth-intro"><span className="eyebrow"><ShieldCheck size={14}/> PRIVATE WORKSPACE</span><h1>Ask about your games.</h1><p>Use community knowledge and your personal progress to get answers about the games you love.</p></div><form onSubmit={submit}><label>Email<input type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@example.com" required/></label><label>Password<input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required/></label>{err&&<div className="error">{err}</div>}<button className="primary" disabled={busy}>{busy?'Signing in…':'Sign in'} <ArrowRight size={17}/></button></form>{google&&<button type="button" className="secondary" onClick={social} disabled={busy}>Continue with Google</button>}{new URLSearchParams(location.search).has('oauth_error')&&<p className="muted">Google sign-in failed. Sign in with your existing password and link Google in Settings first.</p>}</div></div>}
function Consent(){const[err,setErr]=useState('');async function answer(accept){try{const result=await api('/api/auth/oauth2/consent',{accept,oauth_query:location.search.slice(1)});const url=result.url||result.redirectURI||result.redirect_uri;if(url)location.href=url;else setErr('Authorization completed. Return to your client.');}catch(e){setErr(e.message)}}return <div className="auth-page"><div className="auth-box"><Brand/><h1>Connect an AI client</h1><p>Allow this client to read game knowledge through MCP? Your chat history, player memory and admin access are not shared.</p><div className="scope"><BookOpen size={18}/> Read-only game knowledge</div><p className="muted">Requested client: {new URLSearchParams(location.search).get("client_id")||"Unknown"}</p>{err&&<div className="error">{err}</div>}<button className="primary" onClick={()=>answer(true)}>Allow access</button><button className="secondary" onClick={()=>answer(false)}>Deny</button></div></div>}
function Chat({game,state,onRefresh,notify,canSave,visible}){
 const [saved,setSaved]=useState(()=>new Set(state.savedSources||[])),[pendingSources,setPendingSources]=useState(()=>new Set(state.pendingSources||[]));
 useEffect(()=>{setSaved(new Set(state.savedSources||[]));setPendingSources(new Set(state.pendingSources||[]));},[state.savedSources,state.pendingSources]);
 async function saveSource(source){try{const r=await api('/api/games/'+game.id+'/sources',{id:source.id});if(r.status==='review')setPendingSources(old=>new Set(old).add(source.url));else setSaved(old=>new Set(old).add(source.url));notify(r.status==='review'?'Submitted for community review':'Source saved to knowledge');}catch(e){notify(e.message);}}
 const [prompt,setPrompt]=useState(''),[tool,setTool]=useState(''),end=useRef(null),form=useRef(null),chatVersion=useRef(0),chatPerf=useRef(null);
 const [transport]=useState(()=>new DefaultChatTransport({
  api:'/api/games/'+game.id+'/chat',
  fetch:async(...args)=>{const trace=chatPerf.current,response=await fetch(...args);captureTrace(trace,response);return response;},
  prepareSendMessagesRequest:({messages})=>({body:{message:messages.at(-1).parts.filter(p=>p.type==='text').map(p=>p.text).join(''),requestId:crypto.randomUUID()}})
 }));
 const {messages,sendMessage,status,error,clearError,setMessages}=useChat({
  id:game.id,transport,messages:toChatMessages(state.messages),
  onData:part=>{if(part.type==='data-status')setTool(part.data.tool.replaceAll('_',' '));if(part.type==='data-sources'){setPendingSources(old=>new Set([...old,...part.data.filter(s=>s.origin==='pending').map(s=>s.url)]));setSaved(old=>new Set([...old,...part.data.filter(s=>s.origin==='saved').map(s=>s.url)]))}},
  onFinish:()=>{setTool('');void reconcile();},onError:()=>{setTool('');void reconcile();}
 });
 const busy=status==='submitted'||status==='streaming';
 useEffect(()=>{
  const trace=chatPerf.current;if(!trace)return;
  trace.commits++;
  if(busy){trace.busySeen=true;if(visible)perfPaint(trace,'feedbackMs');}
  if(trace.busySeen&&visible){const last=messages.at(-1);if(last?.role==='assistant'&&last.parts.some(p=>p.type==='text'&&p.text.trim()||p.type==='data-draft'&&p.data?.text?.trim()))perfPaint(trace,'firstVisibleTokenMs');}
  if(!busy&&trace.busySeen){finishPerf(trace,status==='error'?'error':'complete');chatPerf.current=null;}
 });

 async function reconcile(){const version=chatVersion.current,value=await onRefresh();if(value&&(!value.gameId||value.gameId===game.id)&&version===chatVersion.current)setMessages(toChatMessages(value.messages));}
 useEffect(()=>{if(visible)end.current?.scrollIntoView({behavior:'smooth'})},[messages,tool,visible]);
 async function send(question){const q=question.trim();if(!q||busy)return;chatVersion.current++;chatPerf.current=beginPerf('chat-client');setPrompt('');setTool('');clearError();try{await sendMessage({text:q})}catch(e){finishPerf(chatPerf.current,'error');chatPerf.current=null;notify(e.message);}}
 return <div className="chat"><div className="chat-scroll">{messages.length===0?<div className="welcome"><div className="game-emblem"><Gamepad2 size={40}/></div><div className="eyebrow">YOUR GAME COMPANION</div><h1>Ready to chat?</h1><p>Ask anything about {game.title}. I'll use the game knowledge and your progress to help you find the next move.</p><div className="suggestions">{['What should I prioritize at my current chapter?','Help me optimize my party and leveling.','What useful items can I obtain now?','Explain the core combat mechanics.'].map(s=><button key={s} onClick={()=>send(s)}>{s}<ArrowRight size={17}/></button>)}</div></div>:<div className="messages">{messages.map((m,i)=><div key={m.id} className={'message '+m.role}>{m.role==='assistant'&&<div className="assistant-avatar"><Sparkles size={18}/></div>}<div className="message-body"><Markdown>{(m.parts.filter(p=>p.type==='text').map(p=>p.text).join('')||(busy&&i===messages.length-1?m.parts.find(p=>p.type==='data-draft')?.data?.text:''))||' '}</Markdown><Generative ui={m.parts.find(p=>p.type==='data-ui')?.data}/><LiveSources sources={m.parts.find(p=>p.type==='data-sources')?.data} saved={saved} pendingSources={pendingSources} canSave={canSave} scope={game.scope} onSave={saveSource}/></div></div>)}{busy&&<div className="activity"><LoaderCircle size={15} className="spin"/>{tool?'Searching '+tool+'…':'Thinking…'}</div>}<div ref={end}/></div>}</div><div className="composer-wrap">{error&&<div className="error">{error.message}</div>}<form ref={form} className="composer" onSubmit={e=>{e.preventDefault();send(prompt)}}><textarea rows={2} value={prompt} onChange={e=>setPrompt(e.target.value)} placeholder={'Ask about '+game.title+'…'} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();form.current.requestSubmit()}}}/><div className="composer-bottom"><span><Sparkles size={14}/> Game knowledge connected</span><button className="send" type="submit" disabled={busy||!prompt.trim()} aria-label="Send message"><Send size={18}/></button></div></form><small>Answers can be incomplete. Verify game-changing decisions with sources.</small></div></div>}
const autoOption={id:'openrouter/auto',name:'OpenRouter Auto',chat:true,input:null,output:null};
const formatPrice=n=>n===null||n===undefined?'—':'$'+n.toLocaleString('en-US',{maximumSignificantDigits:4});
function ModelSelect({label,value,onChange,models,chatOnly=false}){
 const available=models.filter(m=>!chatOnly||m.chat);
 const selected=available.find(m=>m.id===value);
 const options=[];
 if(!selected&&value)options.push({value,label:value+' (current)'});
 for(const m of available){
  options.push({
   value:m.id,
   label:m.name+(m.id==='openrouter/auto'?' · automatic':m.input!==null&&m.output!==null?' · '+formatPrice(m.input)+' / '+formatPrice(m.output):''),
   description:m.id,
  });
 }
 return <div className="model-picker">
  <SearchSelect label={label} value={value} onChange={onChange} options={options} searchPlaceholder="Search models…"/>
  <small>{selected?.id==='openrouter/auto'?'OpenRouter chooses the model. Pricing varies and may not be the cheapest.':selected?formatPrice(selected.input)+' input / '+formatPrice(selected.output)+' output per million tokens': 'Current model is not in the compatible catalog.'}</small>
 </div>
}
function ApiKeys({notify}){
 const [keys,setKeys]=useState([]),[name,setName]=useState('Default'),[created,setCreated]=useState(null),[busy,setBusy]=useState(false);
 async function load(){try{setKeys(await api('/api/api-keys'))}catch(e){notify(e.message)}}
 useEffect(()=>{load()},[]);
 async function create(e){e.preventDefault();setBusy(true);try{const result=await api('/api/api-keys',{name});setCreated(result);setName('Default');await load();notify('API key created')}catch(e){notify(e.message)}finally{setBusy(false)}}
 async function revoke(id){if(!window.confirm('Revoke this API key? Clients using it will stop working.'))return;setBusy(true);try{await api('/api/api-keys/'+id+'/revoke',{});if(created?.id===id)setCreated(null);await load();notify('API key revoked')}catch(e){notify(e.message)}finally{setBusy(false)}}
 return <div className="panel stack"><h3>Knowledge API keys</h3><p className="muted">Use a key with the read-only MCP knowledge endpoint via <code>Authorization: Bearer &lt;key&gt;</code>. Keys expose published community knowledge only and can be revoked anytime.</p>
  {created&&<div className="stack"><label>New key (shown once)<input readOnly value={created.key} onFocus={e=>e.target.select()}/></label><button type="button" className="secondary" onClick={async()=>{try{await navigator.clipboard.writeText(created.key);notify('Copied API key')}catch{notify('Select and copy the key manually')}}}>Copy key</button></div>}
  <form className="stack" onSubmit={create}><label>Key name<input value={name} maxLength={80} onChange={e=>setName(e.target.value)} required/></label><button className="primary" disabled={busy||!name.trim()}>Create API key</button></form>
  {keys.length===0?<p className="muted">No API keys yet.</p>:<div className="rows">{keys.map(k=><div className="studio-source" key={k.id}><span><strong>{k.name}</strong><small><code>{k.prefix}…</code> · {k.revoked_at?'Revoked':k.last_used_at?'Last used '+new Date(k.last_used_at).toLocaleString():'Never used'}</small></span>{!k.revoked_at&&<button className="secondary" disabled={busy} onClick={()=>revoke(k.id)}>Revoke</button>}</div>)}</div>}
 </div>;
}
function SettingsPage({me,entitlement,notify,refresh}){
 const [chatModel,setChat]=useState(me.chatModel),[processingModel,setProc]=useState(me.processingModel),[models,setModels]=useState([autoOption]),[loading,setLoading]=useState(true),[catalogError,setCatalogError]=useState(''),[reload,setReload]=useState(0),[saving,setSaving]=useState(false);
 useEffect(()=>{if(me.modelsManagedByServer)return;let active=true;setLoading(true);setCatalogError('');api('/api/models').then(data=>{if(active)setModels(data)}).catch(e=>{if(active)setCatalogError(e.message)}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[reload,me.modelsManagedByServer]);
 async function save(e){e.preventDefault();setSaving(true);try{await api('/api/settings',{chatModel,processingModel});await refresh();notify('Settings saved')}catch(e){notify(e.message)}finally{setSaving(false)}}
 return <div className="content">
  <h1>Settings</h1><p className="muted">Model choices and connected tools.</p>
  {me.modelsManagedByServer?<div className="panel stack"><h3>Models</h3><p>Chat model: <code>{me.chatModel}</code></p><p>Memory and ingestion model: <code>{me.processingModel}</code></p><small>Models and the OpenRouter key are configured by the server for this deployment.</small></div>:<form className="panel stack" onSubmit={save}>
   <div className="section-heading model-heading"><h3>Models</h3><button type="button" className="secondary" disabled={loading} onClick={()=>setReload(x=>x+1)}>{loading?'Loading models…':'Reload list'}</button></div>
   {catalogError&&<div className="error" role="status">{catalogError}</div>}
   <ModelSelect label="Chat model" value={chatModel} onChange={setChat} models={models} chatOnly/>
   <ModelSelect label="Memory and ingestion model" value={processingModel} onChange={setProc} models={models}/>
   <small>Chat lists models that advertise tool calling. Prices are estimates from OpenRouter in USD per million tokens; actual provider charges can vary.</small>
   <button className="primary" disabled={saving}>{saving?'Saving…':'Save settings'}</button>
  </form>}
  {me.googleEnabled&&<div className="panel"><h3>Google account</h3><p>Link Google to your existing account for future sign-ins. Use the same email address.</p><button className="secondary" onClick={async()=>{try{const result=await api('/api/auth/link-social',{provider:'google',callbackURL:location.origin+'/app',errorCallbackURL:location.origin+'/app?google_link_error=1'});if(!result.url)throw Error('Unable to start linking');location.href=result.url}catch(e){notify(e.message)}}}>Link Google account</button></div>}
  {entitlement&&<div className="panel"><h3>Access</h3><p className="muted">{entitlement.enforced?`Hosted plan: ${entitlement.plan} · ${entitlement.status}${entitlement.messageLimit!==null?` · ${entitlement.messagesUsed}/${entitlement.messageLimit} messages used`:' · unlimited messages'}`:'Self-hosted · no limits or trials'}</p></div>}
  <div className="panel"><h3>MCP connection</h3><p>Connect external assistants using OAuth or an API key and the read-only game knowledge tools.</p><code>{location.origin}/mcp</code></div>
  <ApiKeys notify={notify}/>
 </div>
}
const gameNavViews=[['chat','Conversation',MessagesSquare],['knowledge','Knowledge',Database],['memory','Player memory',BookOpen]];
const scopeText=g=>g.scope==='local'?'Private game':g.publication==='pending'?'Awaiting review':'Community game';
function WorkspaceNavigation({game,games,view,go,select,add,me,signOut}){
 return <div className="workspace-navigation">
  <Brand/>
  {game?<div className="workspace-current"><span className="workspace-label">Current game</span><div className="workspace-current-game"><GameLogo game={game}/><div><strong>{game.title}</strong><small>{scopeText(game)}</small></div></div><nav aria-label={game.title+' workspace'}>{gameNavViews.map(([id,label,Icon])=><button key={id} className={'nav '+(view===id?'active':'')} aria-current={view===id?'page':undefined} onClick={()=>go(id)}><Icon size={18}/>{label}</button>)}</nav></div>:<p className="muted workspace-no-game">Choose a game to start a conversation.</p>}
  <div className="workspace-games"><div className="workspace-section-title"><span>Your games</span><button className="workspace-icon-button" aria-label="Add game" onClick={add}><Plus size={18}/></button></div>
   {games.map(g=><button className={'game-nav '+(g.id===game?.id?'selected':'')} key={g.id} aria-pressed={g.id===game?.id} onClick={()=>select(g.id)}><GameLogo game={g}/><span className="workspace-game-title">{g.title}<small>{g.scope==='local'?'Private':g.publication==='pending'?'Pending review':'Community'}</small></span>{g.id===game?.id&&<CheckCircle2 size={16} className="workspace-game-check"/>}</button>)}
   {!games.length&&<p className="muted workspace-no-game">Your library is empty.</p>}
  </div>
  <div className="workspace-global"><span className="workspace-label">BetterGaming</span><a className="nav" href="/games"><Globe size={18}/> Browse community</a><a className="nav" href="/contributions"><GitPullRequest size={18}/> Contributions</a>{me.admin&&<button className={'nav '+(view==='review'?'active':'')} onClick={()=>go('review')}><GitPullRequest size={18}/> Community review</button>}<button className={'nav '+(view==='settings'?'active':'')} onClick={()=>go('settings')}><Settings size={18}/> Settings</button></div>
  <div className="account"><span className="avatar">{me.email[0].toUpperCase()}</span><div><strong>{me.username||me.email.split('@')[0]}</strong><small>Private workspace</small></div><button title="Sign out" aria-label="Sign out" onClick={signOut}><LogOut size={17}/></button></div>
 </div>
}
function App(){
 const [me,setMe]=useState(undefined),[entitlement,setEntitlement]=useState(null),[games,setGames]=useState([]),[loaded,setLoaded]=useState(false),[route,setRoute]=useState(location.pathname+location.search),[states,setStates]=useState({}),[stateErrors,setStateErrors]=useState({}),[toast,setToast]=useState(''),[sidebar,setSidebar]=useState(false),[adding,setAdding]=useState(false);
 const session=useRef(null),requests=useRef({}),toastTimer=useRef(null),navPerf=useRef(null);
 const compact=useSmallViewport('(max-width: 900px)');
 const selection=workspaceLocation(route),library=libraryGames(games),game=selectedGame(games,selection.game),active=game?.id||'',view=selection.view==='review'&&!me?.admin?'chat':selection.view,state=gameStateFor(states,active);
 const notify=m=>{setToast(m);clearTimeout(toastTimer.current);toastTimer.current=setTimeout(()=>setToast(''),4500)};
 const navigate=(path,{replace=false}={})=>{if(!replace&&path!==location.pathname+location.search){const target=workspaceLocation(path);if(target.view==='chat'){finishPerf(navPerf.current,'interrupted');navPerf.current=beginPerf('navigation',states[target.game]?'warm':'cold');}else{finishPerf(navPerf.current,'interrupted');navPerf.current=null;}}setAdding(false);if(path!==location.pathname+location.search){history[replace?'replaceState':'pushState']({},'',path);setRoute(path);}setSidebar(false);};
 const go=(next,id=active)=>navigate(workspaceHref(id,next));
 useEffect(()=>{const pop=()=>{setRoute(location.pathname+location.search);setAdding(false);setSidebar(false)};window.addEventListener('popstate',pop);return()=>window.removeEventListener('popstate',pop)},[]);
 async function refreshMe(){try{const x=await api('/api/me');if(session.current!==x.email){session.current=x.email;requests.current={};setStates({});setStateErrors({});setLoaded(false);setGames([])}setMe(x);try{setEntitlement(await api('/api/entitlements'))}catch{setEntitlement(null)}return x}catch{session.current=null;setMe(null)}}
 async function refreshGames(){const owner=session.current;const g=await api('/api/games');if(session.current===owner){setGames(g);setLoaded(true)}return g}
 async function refreshState(id){if(!id)return;const owner=session.current,version=(requests.current[id]||0)+1;requests.current[id]=version;
  try{const value=await api('/api/games/'+id+'/state');if(session.current===owner&&requests.current[id]===version){setStates(old=>putGameState(old,id,value));setStateErrors(old=>({...old,[id]:''}));return value}}
  catch(e){if(session.current===owner&&requests.current[id]===version)setStateErrors(old=>({...old,[id]:e.message}));}
 }
 useEffect(()=>{if(selection.view==='chat')navPerf.current=beginPerf('navigation','cold');void refreshMe()},[]);
 useEffect(()=>{if(navPerf.current&&me&&loaded&&active&&state&&view==='chat'&&(!selection.game||selection.game===active)){const trace=navPerf.current;navPerf.current=null;requestAnimationFrame(()=>requestAnimationFrame(()=>finishPerf(trace)));}},[me,loaded,active,state,view,selection.game]);
 useEffect(()=>{if(!me)return;if(routeForPath(location.pathname)==='sign-in'){location.replace(postLoginDestination(location.pathname,new URLSearchParams(location.search).has('oauth_error')?'':location.search));return;}if(routeForPath(location.pathname)!=='consent')refreshGames().catch(e=>{setLoaded(true);notify(e.message)})},[me?.email]);
 useEffect(()=>{if(loaded&&active&&selection.game!==active&&routeForPath(location.pathname)==='workspace')navigate(workspaceHref(active,view),{replace:true})},[loaded,active,selection.game,view]);
 useEffect(()=>{if(me&&active)void refreshState(active)},[active,me?.email]);
 async function created(id){await refreshGames();setAdding(false);go('chat',id)}
 async function signOut(){try{await api('/api/auth/sign-out',{});session.current=null;requests.current={};setMe(null);setEntitlement(null);setGames([]);setStates({});setStateErrors({});setLoaded(false);setSidebar(false)}catch(e){notify(e.message)}}
 const add=()=>{setSidebar(false);setAdding(true)};
 if(me===undefined)return <div className="auth-page"><LoaderCircle className="spin"/></div>;
 if(!me)return <><Login onLogin={refreshMe}/><a className="public-browse" href="/games">Browse community games</a></>;
 if(routeForPath(location.pathname)==='consent')return <Consent/>;
 if(routeForPath(location.pathname)==='sign-in')return <div className="auth-page"><LoaderCircle className="spin"/></div>;
 const blocked=entitlement?.enforced&&!entitlement.active,gameView=['chat','knowledge','memory'].includes(view),showChat=gameView&&view==='chat'&&!adding&&!blocked,nav=<WorkspaceNavigation game={game} games={library} view={view} go={go} select={id=>go(gameView?view:'chat',id)} add={add} me={me} signOut={signOut}/>;
 const title=view==='settings'?'Settings':view==='review'?'Community review':gameNavViews.find(([id])=>id===view)?.[1]||'Conversation';
 return <div className="app workspace-app">
  {!compact&&<aside className="workspace-sidebar" aria-label="Workspace navigation">{nav}</aside>}
  <main>
   <header className="workspace-header">
    {compact&&<NavigationDrawer open={sidebar} onOpenChange={setSidebar} title="Workspace" trigger={<><Menu size={20}/><span className="workspace-menu-label">Menu</span></>} triggerClassName="workspace-menu-trigger">{nav}</NavigationDrawer>}
    <div className="workspace-header-context">{gameView&&game?<><GameLogo game={game}/><div><strong>{game.title}</strong><small>{title}{view==='chat'&&state?.progress?' · '+state.progress:''}</small></div></>:<div><strong>{title}</strong><small>{gameView?'Choose a game':'Account & community'}</small></div>}</div>
    {gameView&&game&&<span className="workspace-header-scope">{game.scope==='local'?<Lock size={14}/>:<Globe size={14}/>}<span>{scopeText(game)}</span></span>}
   </header>
   {compact&&gameView&&game&&<nav className="workspace-mobile-tabs" aria-label={game.title+' views'}>{gameNavViews.map(([id,label,Icon])=><button className={view===id?'active':''} key={id} aria-current={view===id?'page':undefined} onClick={()=>go(id)}><Icon size={16}/><span>{id==='chat'?'Chat':id==='memory'?'Memory':label}</span></button>)}</nav>}
   {blocked&&gameView?<div className="content"><div className="panel stack"><h1>Access inactive</h1><p>Your hosted companion access is not active. Public game knowledge and MCP remain free.</p><a className="secondary" href="/games">Browse community games</a></div></div>:adding?<div className="content"><GameForm api={api} notify={notify} onCreated={created} onClose={()=>setAdding(false)}/></div>:view==='review'&&me.admin?<CommunityDashboard api={api} notify={notify}/>:view==='settings'?<SettingsPage me={me} entitlement={entitlement} notify={notify} refresh={refreshMe}/>:!loaded?<div className="content" role="status"><LoaderCircle className="spin"/> Loading your games…</div>:!game?<div className="welcome"><h1>Choose a game</h1><p>Add a private game or browse community games to start your own conversation.</p><div className="actions workspace-empty-actions"><button className="primary" onClick={add}>Add a game</button><a className="secondary" href="/games">Browse games</a></div></div>:view==='knowledge'?<Studio key={active} me={me} games={games} active={active} fixedGame notify={notify} onGames={refreshGames}/>:view==='memory'&&state?<PlayerMemory key={active} game={game} state={state} notify={notify} onRefresh={()=>refreshState(active)}/>:!state?<div className="content" role="status">{stateErrors[active]?<><p className="error">{stateErrors[active]}</p><button className="secondary" onClick={()=>refreshState(active)}>Retry</button></>:<><LoaderCircle className="spin"/> Loading {game.title}…</>}</div>:null}
   {library.filter(g=>states[g.id]).map(g=><div className="workspace-chat-slot" key={g.id} hidden={!(showChat&&g.id===active)}><Chat key={me.email+':'+g.id} canSave={true} game={g} state={states[g.id]} visible={showChat&&g.id===active} notify={notify} onRefresh={()=>refreshState(g.id)}/></div>)}
  </main>{toast&&<div className="toast">{toast}</div>}</div>
}
const entryRoute=routeForPath(location.pathname);
createRoot(document.getElementById('root')).render(entryRoute==='landing'?<Landing/>:entryRoute==='pricing'?<Pricing/>:entryRoute==='not-found'?<NotFound/>:entryRoute==='submissions'?<SubmissionsPage/>:['games','game-detail'].includes(entryRoute)?<PublicLibraryPage gameId={entryRoute==='game-detail'?location.pathname.split('/')[2]:null}/>:<App/>);

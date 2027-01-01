import {apiFetch} from './native-api.mjs';
import React,{Activity,memo,useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {Gamepad2,ArrowUp,ArrowRight,ArrowDown,LoaderCircle,Square,ImagePlus,Mic,MicOff,X,Check,AlertCircle,ChevronDown} from 'lucide-react';
import {useChat} from '@ai-sdk/react';
import {DefaultChatTransport} from 'ai';
import {lazyView,ViewBoundary} from './lazy-view.jsx';
import {CopyMessage,MessageActions} from './message-actions.jsx';
import {Mark} from './mark.jsx';
import {ChatWelcome} from './chat-welcome.jsx';
import {LiveSources} from './live-sources.jsx';
import {api} from './api.mjs';
import {toChatMessages,chatMessageText} from './workspace.mjs';
import {chatActivity,activitySteps,activityLabel} from './chat-activity.mjs';
import {MAX_CHAT_IMAGES,imageDataType,IMAGE_TYPES} from '../shared/chat-images.mjs';
import {prepareChatImage} from './chat-images.mjs';
import {createDictation,speechRecognition,canRecordVoice} from './chat-dictation.mjs';
import {beginPerf,captureTrace,perfPaint,finishPerf} from './performance.mjs';
import './chat-controls.css';
import {EntityCards} from './entity-cards.jsx';

const GameUI=React.lazy(()=>import('./game-ui.jsx').then(module=>({default:module.Generative})));
const Generative=memo(function Generative({ui}){return ui?<React.Suspense fallback={null}><GameUI ui={ui}/></React.Suspense>:null;});
const Markdown=lazyView(()=>import('./markdown.jsx'),'Markdown');
const MessageMarkdown=memo(function MessageMarkdown({children,allowEntities}){return <ViewBoundary fallback={<p style={{whiteSpace:'pre-wrap'}}>{children}</p>}><React.Suspense fallback={<p style={{whiteSpace:'pre-wrap'}}>{children}</p>}><Markdown allowEntities={allowEntities}>{children}</Markdown></React.Suspense></ViewBoundary>});
const EMPTY_SET=new Set();

// The SDK replaces only the active message while streaming. Completed rows
// keep stable text and UI props, even if source state changes.
function ActivityDetails({message,title,busy,steps}){
 if(!steps.length&&!busy)return null;
 return <details className="chat-research" open={busy||undefined}>
  <summary><span className="research-indicator">{busy?<LoaderCircle size={14} className="spin"/>:<Check size={14}/>}</span><span role={busy?'status':undefined}>{busy?chatActivity(message,title):'Research · '+steps.length+' '+(steps.length===1?'lookup':'lookups')}</span><ChevronDown size={14} className="research-chevron"/></summary>
  {steps.length>0&&<ol>{steps.map(step=><li key={step.id}><span className={'research-state '+step.state}>{step.state==='running'?<LoaderCircle size={13} className="spin"/>:step.state==='done'?<Check size={13}/>:<AlertCircle size={13}/>}</span><span>{activityLabel(step,title)}{step.state==='error'?' · unavailable':step.state==='done'&&Number.isSafeInteger(step.count)?' · '+step.count+' found':''}</span></li>)}</ol>}
 </details>;
}
const MessageRow=memo(function MessageRow({message,title,gameId,text,role,ui,sources,saved,pendingSources,canSave,scope,onSave,busy,active,onSend,notify}){
 const user=role==='user',hasText=!!text.trim(),files=user?message.parts.filter(p=>p.type==='file'&&imageDataType(p.url)):[];
 const cards=!user?ui?.entities:null;
 const copyText=!user?text.replace(/\[([^\]\n]+)\]\(#entity-[1-6]\)/g,'$1'):text;
 const body=<>
  {hasText&&<div className="message-prose"><MessageMarkdown allowEntities={!user}>{text}</MessageMarkdown></div>}
  <Generative ui={ui}/>
 </>;
 const steps=user?[]:activitySteps(message),hasActivity=!user&&(active||steps.length>0),canCopy=!user&&!active&&hasText;
 return <div className={'message '+role} role="group" aria-label={user?'Your message':'BetterGaming response'}>
  {user&&hasText&&<MessageActions text={text} busy={busy} notify={notify} onSend={question=>onSend(question,files.map(file=>file.url))}/>}
  {!user&&<div className="assistant-avatar" aria-hidden="true"><Mark/></div>}
  <div className="message-body">
   {hasActivity?<div className="assistant-message-meta"><ActivityDetails message={message} title={title} busy={active} steps={steps}/>{canCopy&&<CopyMessage text={copyText} notify={notify}/>}</div>:canCopy&&<CopyMessage text={copyText} notify={notify} className="message-copy-float"/>}
   {files.length>0&&<div className="chat-message-images">{files.map((file,i)=><img key={i} src={file.url} alt={'Attached screenshot '+(i+1)}/>)}</div>}
   {cards?.length?<EntityCards cards={cards}>{body}</EntityCards>:body}
   {sources?.length>0&&<LiveSources sources={sources} saved={saved} pendingSources={pendingSources} canSave={canSave} scope={scope} onSave={onSave}/>}
  </div>
 </div>;
});

// Only the composer subscribes to the draft. Typing cannot render the transcript.
const Composer=memo(function Composer({title,busy,blocked,error,onSend,onStop,recovery,onRetry,onDiscard}){
 const [prompt,setPrompt]=useState(''),[images,setImages]=useState([]),[processing,setProcessing]=useState(false),[notice,setNotice]=useState(''),[listening,setListening]=useState(false);
 const input=useRef(null),picker=useRef(null),recognition=useRef(null),imageWork=useRef(null),blurTimer=useRef(null);
 const [focused,setFocused]=useState(false);
 const compact=!focused&&!prompt&&!images.length&&!processing&&!listening;
 const [voicePhase,setVoicePhase]=useState('idle'),[cloudVoice,setCloudVoice]=useState(()=>!speechRecognition());
 const voiceSupported=!!speechRecognition()||canRecordVoice();
 const voiceAction=voicePhase==='starting'||voicePhase==='stopping'||voicePhase==='transcribing'?'Cancel dictation':listening?'Stop dictation':cloudVoice?'Record with OpenRouter':'Start dictation';
 const limit=12000,remaining=limit-prompt.length;
 const resize=useCallback(()=>{
  if(CSS.supports('field-sizing','content'))return;
  const field=input.current;if(!field)return;
  field.style.height='auto';field.style.height=field.scrollHeight+'px';
 },[]);
 useLayoutEffect(resize,[prompt,compact,focused,resize]);
 useEffect(()=>()=>clearTimeout(blurTimer.current),[]);
 useLayoutEffect(()=>{
  if(CSS.supports('field-sizing','content'))return;
  const field=input.current;let width=field.clientWidth;
  const observer=new ResizeObserver(()=>{if(field.clientWidth!==width){width=field.clientWidth;resize();}});
  observer.observe(field);return ()=>observer.disconnect();
 },[resize]);
 useEffect(()=>{setListening(false);setProcessing(false);return ()=>{const work=imageWork.current;imageWork.current=null;work?.abort();const active=recognition.current;recognition.current=null;active?.abort();};},[]);
 async function attach(files){
  if(imageWork.current)return;
  const chosen=Array.from(files).filter(file=>file.type.startsWith('image/'));
  if(!chosen.length)return;
  if(chosen.length+images.length>MAX_CHAT_IMAGES){setNotice('Attach up to '+MAX_CHAT_IMAGES+' pictures.');return;}
  const work=new AbortController();imageWork.current=work;setProcessing(true);setNotice('');
  try{const prepared=await Promise.all(chosen.map(file=>prepareChatImage(file,work.signal)));if(imageWork.current===work&&!work.signal.aborted)setImages(old=>[...old,...prepared].slice(0,MAX_CHAT_IMAGES));}
  catch(error){if(imageWork.current===work&&!work.signal.aborted)setNotice(error.message);}
  finally{if(imageWork.current===work){imageWork.current=null;work.abort();setProcessing(false);}}
 }
 function toggleVoice(){
  if(recognition.current){recognition.current.stop();return;}
  if(!voiceSupported)return;
  setNotice('');setListening(true);
  const session=createDictation({
   cloud:cloudVoice,onPhase:setVoicePhase,onFallback:()=>setCloudVoice(true),onNotice:setNotice,
   onText:words=>setPrompt(old=>old+(old&&!/\s$/.test(old)?' ':'')+words),
   onDone:()=>{if(recognition.current===session){recognition.current=null;setVoicePhase('idle');setListening(false);}}
  });
  recognition.current=session;session.start();
 }
 function submit(event){
  event.preventDefault();
  if(!busy&&!blocked&&!imageWork.current&&!processing&&!listening&&remaining>=0&&onSend(prompt,images)){setPrompt('');setImages([]);setNotice('');}
 }
 function handleKey(event){
  if(event.nativeEvent.isComposing||event.nativeEvent.keyCode===229)return;
  if(event.key==='Escape'&&recognition.current&&!event.repeat){event.preventDefault();recognition.current.cancel();}
  else if(event.key==='Escape'&&busy&&!event.repeat){event.preventDefault();onStop();}
  else if(event.key==='Enter'&&(event.metaKey||event.ctrlKey)){event.preventDefault();if(!busy&&!blocked&&!event.repeat)event.currentTarget.form.requestSubmit();}
 }
 return <div className="composer-wrap">
  {error&&<div className="error" role="alert">{error.message}</div>}
  {notice&&<div className="error" role="alert">{notice}</div>}
  {recovery&&<div className="composer-recovery" role="status"><div><strong>{recovery.confirmedId?'Reply interrupted':'Message not confirmed'}</strong><span>{recovery.text}{recovery.images.length?' · '+recovery.images.length+' attached':''}{recovery.confirmedId?' · Retry starts a new generation.':''}</span></div><button className="secondary" type="button" disabled={busy} onClick={onRetry}>Retry</button><button className="secondary" type="button" disabled={busy} onClick={onDiscard}>Discard</button></div>}
  <form className={'composer'+(compact?' composer-compact':focused?' composer-focused':'')} onSubmit={submit} onDragOver={e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault();}} onDrop={e=>{if(e.dataTransfer.files.length){e.preventDefault();void attach(e.dataTransfer.files);}}}>
   {images.length>0&&<div className="composer-images">{images.map((url,i)=><div className="composer-image" key={i}><img src={url} alt={'Screenshot '+(i+1)}/><button type="button" aria-label={'Remove screenshot '+(i+1)} onClick={()=>setImages(old=>old.filter((_,j)=>j!==i))}><X size={13}/></button></div>)}</div>}
   <textarea ref={input} rows={1} value={prompt}
    onFocus={()=>{clearTimeout(blurTimer.current);setFocused(true);}} onBlur={()=>{clearTimeout(blurTimer.current);blurTimer.current=setTimeout(()=>setFocused(false),180);}} aria-label={'Ask about '+title}
    aria-invalid={remaining<0} onChange={event=>setPrompt(event.target.value)}
    placeholder={listening?'Dictating…':busy?'Follow up…':'Ask a question…'} onKeyDown={handleKey} onPaste={e=>{const files=Array.from(e.clipboardData.files).filter(f=>f.type.startsWith('image/'));if(files.length){e.preventDefault();void attach(files);}}}/>
   <div className="composer-row">
    <input type="file" ref={picker} accept={IMAGE_TYPES.join(',')} multiple hidden onChange={e=>{void attach(e.target.files);e.target.value='';}}/>
    <button type="button" className="composer-icon" aria-label="Attach pictures" title="Attach pictures" disabled={processing||images.length>=MAX_CHAT_IMAGES} onClick={()=>picker.current?.click()}>{processing?<LoaderCircle size={19} className="spin"/>:<ImagePlus size={20}/>}</button>
    <button className={'composer-icon voice'+(listening?' listening':'')} type="button" aria-pressed={listening} aria-label={voiceAction} title={!voiceSupported?'Dictation is not supported in this browser':voiceAction} disabled={!voiceSupported} onClick={toggleVoice}>{listening?<MicOff size={19}/>:<Mic size={19}/>}</button>
    {busy?<button className="send stop-generation" type="button" onClick={onStop} aria-label="Stop generating" title="Stop generating (Esc)"><Square size={14} fill="currentColor"/></button>
     :<button className="send" type="submit" disabled={(!prompt.trim()&&!images.length)||remaining<0||processing||listening||blocked} aria-label="Send message" title="Send message (Ctrl/⌘ + Enter)"><ArrowUp size={21}/></button>}
   </div>
  </form>
  {remaining<=500&&<div className={'composer-count'+(remaining<0?' invalid':'')} role="status">{remaining<0?'Remove '+(-remaining)+' characters':remaining+' left'}</div>}
  {listening&&<div className="composer-voice-status" role="status">{({starting:'Starting microphone…',listening:'Listening…',recording:'Recording · OpenRouter fallback',stopping:'Finishing dictation…',transcribing:'Transcribing with OpenRouter…'})[voicePhase]} <button type="button" onClick={toggleVoice}>{voiceAction==='Stop dictation'?'Stop':'Cancel'}</button></div>}
  {!listening&&cloudVoice&&voiceSupported&&<div className="composer-voice-status">Voice input uses OpenRouter transcription.</div>}
 </div>;
});

const Transcript=memo(function Transcript({title,scope,game,progress,messages,saved,pendingSources,canSave,onSave,onSend,notify,busy,blocked,follow,sendVersion,hasOlder,loadingOlder,onLoadOlder}){
 const scroll=useRef(null),content=useRef(null),position=useRef(0),seenSend=useRef(sendVersion),prepend=useRef(null);
 const [detached,setDetached]=useState(()=>!follow.current);
 const pin=()=>{const el=scroll.current;if(el){el.scrollTop=el.scrollHeight;position.current=el.scrollTop;}};
 function jumpToLatest(){
  prepend.current=null;follow.current=true;setDetached(false);pin();
  // The control disappears once we resume following. Keep keyboard focus in the transcript.
  scroll.current?.focus({preventScroll:true});
 }
 // Activity restores layout effects when visible again. Never scroll an invisible
 // chat, and restore an earlier reading position when switching games.
 useLayoutEffect(()=>{
  const el=scroll.current;if(!el)return;
  if(follow.current)pin();else el.scrollTop=position.current;
  const observer=new ResizeObserver(()=>{if(follow.current)pin();});
  // Composer growth and keyboard/viewport changes also change the visible reading area.
  observer.observe(el);if(content.current)observer.observe(content.current);
  return()=>observer.disconnect();
 },[follow]);
 useLayoutEffect(()=>{
  if(seenSend.current!==sendVersion){seenSend.current=sendVersion;prepend.current=null;follow.current=true;setDetached(false);}
  const anchor=prepend.current,el=scroll.current;
  if(anchor&&el&&messages[0]?.id!==anchor.first&&messages.some(m=>m.id===anchor.first)){
   el.scrollTop=anchor.top+el.scrollHeight-anchor.height;position.current=el.scrollTop;prepend.current=null;
  }else if(follow.current)pin();
 },[messages,busy,sendVersion,follow]);
 async function loadOlder(){
  const el=scroll.current;if(!el)return;
  follow.current=false;setDetached(true);
  prepend.current={first:messages[0]?.id,top:el.scrollTop,height:el.scrollHeight};
  if(!await onLoadOlder()){
   prepend.current=null;
   if(el.clientHeight&&el.scrollHeight-el.clientHeight-el.scrollTop<=96){follow.current=true;setDetached(false);}
  }
 }
 function onScroll(){
  const el=scroll.current;if(!el||!el.clientHeight)return;
  position.current=el.scrollTop;
  const next=el.scrollHeight-el.clientHeight-el.scrollTop<=96;
  if(next!==follow.current){follow.current=next;setDetached(!next);}
 }
 return <div className="chat-transcript"><div ref={scroll} className="chat-scroll" role="region" aria-label={title+' conversation'} tabIndex={0} onScroll={onScroll}><div ref={content}>{messages.length===0?<ChatWelcome game={game} progress={progress} onSend={onSend} busy={busy||blocked}/>:<div className="messages">{hasOlder&&<div className="actions" style={{justifyContent:'center'}}><button className="secondary" disabled={loadingOlder||busy||blocked} onClick={loadOlder}>{loadingOlder?'Loading…':'Load earlier messages'}</button></div>}{messages.map(m=>{
  const sources=m.parts.find(p=>p.type==='data-sources')?.data,text=chatMessageText(m),ui=m.parts.find(p=>p.type==='data-ui')?.data;
  const active=busy&&m===messages.at(-1)&&m.role==='assistant';
  if(m.role==='assistant'&&!text.trim()&&!ui&&!sources?.length&&!active&&!activitySteps(m).length)return null;
  return <MessageRow key={m.id} message={m} gameId={game.id} title={title} active={active} role={m.role} text={text} ui={ui} sources={sources} saved={sources?.length?saved:EMPTY_SET} pendingSources={sources?.length?pendingSources:EMPTY_SET} canSave={canSave} scope={scope} onSave={onSave} busy={busy||blocked} onSend={onSend} notify={notify}/>;
 })}{busy&&messages.at(-1)?.role!=='assistant'&&<div className="activity" role="status" aria-live="polite"><LoaderCircle size={15} className="spin" aria-hidden="true"/>{chatActivity(messages.at(-1),title)}</div>}</div>}</div></div>{detached&&messages.length>0&&<div className="chat-jump-wrap"><button type="button" className="chat-jump" onClick={jumpToLatest} aria-label="Jump to latest" title="Jump to latest"><ArrowDown size={19} aria-hidden="true"/><span>Jump to latest</span></button></div>}</div>;
});

export const Chat=memo(function Chat({game,state,onLoadMessages,onMemoryRefresh,sessionEpoch,notify,canSave,visible,onVisibleReady}){
 const [saved,setSaved]=useState(()=>new Set(state.savedSources||[])),[pendingSources,setPendingSources]=useState(()=>new Set(state.pendingSources||[])),[sourcesPending,setSourcesPending]=useState(!!state.sourcesPending);
 useEffect(()=>{setSaved(new Set(state.savedSources||[]));setPendingSources(new Set(state.pendingSources||[]));setSourcesPending(!!state.sourcesPending);},[state.savedSources,state.pendingSources,state.sourcesPending]);
 // The SDK finish event no longer waits for source review. Reconcile only
 // lightweight source status while the visible chat has outbox work.
 useEffect(()=>{
  if(!visible||!sourcesPending)return;
  let alive=true,timer,failures=0;
  const controller=new AbortController();
  async function poll(){
   try{
    const result=await api('/api/games/'+game.id+'/source-status',undefined,{signal:controller.signal});
    if(!alive)return;
    setSaved(new Set(result.savedSources||[]));setPendingSources(new Set(result.pendingSources||[]));
    setSourcesPending(!!result.sourcesPending);
    failures=0;if(result.sourcesPending)timer=setTimeout(poll,1500);
   }catch{if(alive)timer=setTimeout(poll,Math.min(30000,1500*2**Math.min(++failures,5)));}
  }
  timer=setTimeout(poll,1000);
  return()=>{alive=false;clearTimeout(timer);controller.abort();};
 },[visible,sourcesPending,game.id]);
 const saveSource=useCallback(async source=>{try{const r=await api('/api/games/'+game.id+'/sources',{id:source.id});if(r.status==='review')setPendingSources(old=>new Set(old).add(source.url));else setSaved(old=>new Set(old).add(source.url));notify(r.status==='review'?'Submitted for community review':'Source saved to knowledge');}catch(e){notify(e.message);}},[game.id,notify]);
 const [sendVersion,setSendVersion]=useState(0),[loadingOlder,setLoadingOlder]=useState(false),chatVersion=useRef(0),reconciledVersion=useRef(-1),reconciling=useRef(false),appliedState=useRef(state.messages),chatPerf=useRef(null),follow=useRef(true),sending=useRef(false);
 const sessionImages=useRef(new Map()),pendingSend=useRef(null);
 const [recovery,setRecovery]=useState(null),[awaitingConfirmation,setAwaitingConfirmation]=useState(false);
 const initialMessages=useMemo(()=>toChatMessages(state.messages,sessionImages.current),[state.messages]);
 const [transport]=useState(()=>new DefaultChatTransport({
  api:'/api/games/'+game.id+'/chat',
  fetch:async(...args)=>{const trace=chatPerf.current,response=await apiFetch(...args);captureTrace(trace,response);return response;},
  prepareSendMessagesRequest:()=>{const draft=pendingSend.current;if(!draft)throw Error('No pending message');return {body:{message:draft.text,images:draft.images.length?draft.images:draft.contextImages,contextImageMessageId:draft.contextImageMessageId,requestId:draft.requestId,...(draft.retryAttemptId?{retryAttemptId:draft.retryAttemptId}:{})}};}
 }));
 const {messages,sendMessage,status,error,clearError,setMessages,stop}=useChat({
  id:game.id,transport,experimental_throttle:32,messages:initialMessages,
  onData:part=>{if(part.type==='data-sources'){
   if(part.data.some(s=>s.origin!=='saved'))setSourcesPending(true);
   const pending=part.data.filter(s=>s.origin==='pending').map(s=>s.url),stored=part.data.filter(s=>s.origin==='saved').map(s=>s.url);
   if(pending.length)setPendingSources(old=>new Set([...old,...pending]));if(stored.length)setSaved(old=>new Set([...old,...stored]));
  }},
  onFinish:({isAbort})=>{if(isAbort){finishPerf(chatPerf.current,'cancelled');chatPerf.current=null;}void reconcile();},onError:()=>{void reconcile();}
 });
 const busy=status==='submitted'||status==='streaming';
 useEffect(()=>{if(visible)onVisibleReady?.(game.id)},[visible,game.id,onVisibleReady]);
 // Activity only hides the presentation, so this cleanup runs on real unmount
 // (for example logout), not when another game becomes active.
 useEffect(()=>()=>{void stop();},[stop]);
 useEffect(()=>{
  const trace=chatPerf.current;if(!trace)return;
  trace.commits++;
  if(busy){trace.busySeen=true;if(visible)perfPaint(trace,'feedbackMs');}
  if(trace.busySeen&&visible){const last=messages.at(-1);if(last?.role==='assistant'&&(chatMessageText(last).trim()||last.parts.some(part=>part.type==='data-ui'&&part.data)))perfPaint(trace,'firstVisibleTokenMs');}
  if(!busy&&trace.busySeen){finishPerf(trace,status==='error'?'error':'complete');chatPerf.current=null;}
 });
 // Rehydrate server-confirmed ids from bounded deltas, never from a full-state
 // reload. Don't replace the SDK's current draft during a later generation.
 useEffect(()=>{
  if(busy||sending.current||reconciling.current||appliedState.current===state.messages)return;
  appliedState.current=state.messages;setMessages(initialMessages);
 },[initialMessages,state.messages,busy,setMessages]);
 async function reconcile(){
  const version=chatVersion.current,draft=pendingSend.current;
  if(!draft||reconciledVersion.current===version)return;
  reconciledVersion.current=version;reconciling.current=true;
  let value;
  try{value=await onLoadMessages(game.id,'after',sessionEpoch);}
  catch{/* The retry retains the same request id when confirmation is unavailable. */}
  finally{
   if(version===chatVersion.current){
    reconciling.current=false;pendingSend.current=null;setAwaitingConfirmation(false);
    const history=value?.gameId===game.id?value.messages:null;
    const confirmed=history?.find(m=>m.role==='user'&&m.request_id===draft.requestId);
    // Older deployments did not link replies; accept an immediately following
    // legacy assistant row as completed during a rolling upgrade.
    const next=confirmed?history[history.indexOf(confirmed)+1]:null;
    const answered=confirmed&&history.some(m=>m.role==='assistant'&&String(m.reply_to_message_id)===String(confirmed.id))||next?.role==='assistant'&&next.reply_to_message_id==null;
    if(confirmed&&draft.images.length){
     const cache=sessionImages.current;cache.set(draft.requestId,draft.images);
     // Retain only three screenshot groups per game, in browser memory.
     while(cache.size>3)cache.delete(cache.keys().next().value);
    }
    setRecovery(answered||confirmed&&next?null:confirmed?{...draft,confirmedId:String(confirmed.id)}:draft);
    if(value?.gameId===game.id){appliedState.current=value.messages;setMessages(toChatMessages(value.messages,sessionImages.current));}
    else setMessages(toChatMessages(appliedState.current,sessionImages.current));
   }
  }
  void onMemoryRefresh(game.id,sessionEpoch);
 }
 async function loadOlder(){
  if(loadingOlder||busy||reconciling.current||pendingSend.current)return false;
  setLoadingOlder(true);const version=chatVersion.current,previous=state.messages[0]?.id;
  try{
   const value=await onLoadMessages(game.id,'before',sessionEpoch);
   if(value?.gameId===game.id&&version===chatVersion.current){appliedState.current=value.messages;setMessages(toChatMessages(value.messages,sessionImages.current));return value.messages[0]?.id!==previous;}
   return false;
  }finally{setLoadingOlder(false);}
 }
 const startSend=useCallback(draft=>{
  if(busy||sending.current||reconciling.current||pendingSend.current)return false;
  pendingSend.current=draft;setRecovery(null);setAwaitingConfirmation(true);
  void Markdown.preload().catch(()=>{});sending.current=true;chatVersion.current++;chatPerf.current=beginPerf('chat-client');follow.current=true;setSendVersion(v=>v+1);clearError();
  void sendMessage({text:draft.text,...(draft.confirmedId?{messageId:draft.confirmedId}:{}),...(draft.images.length?{files:draft.images.map((url,i)=>({type:'file',mediaType:imageDataType(url),filename:'Screenshot '+(i+1),url}))}:{})})
   .catch(e=>{finishPerf(chatPerf.current,'error');chatPerf.current=null;notify(e.message);void reconcile();})
   .finally(()=>{sending.current=false;});
  return true;
 },[busy,clearError,sendMessage,notify,onLoadMessages,game.id,sessionEpoch]);
 const send=useCallback((question,images=[])=>{
  const text=question.trim()||(images.length?'What can you tell me about these gameplay screenshots?':'');
  if(!text||recovery)return false;
  const recent=!images.length&&state.messages.slice(-5).findLast(m=>m.role==='user'&&BigInt(m.id)>BigInt(state.memory_reset_message_id||0)&&sessionImages.current.has(m.request_id));
  return startSend({text,images,contextImages:recent?sessionImages.current.get(recent.request_id):[],contextImageMessageId:recent?String(recent.id):undefined,requestId:crypto.randomUUID()});
 },[startSend,state.messages,state.memory_reset_message_id,recovery]);
 const retry=()=>{if(recovery)startSend(recovery.confirmedId?{...recovery,retryAttemptId:crypto.randomUUID()}:recovery);};
 const discard=()=>{setRecovery(null);clearError();};
 // Keep the SDK controller subscribed outside Activity. Hidden presentation
 // trees preserve drafts and checklist state but don't run layout effects.
 return <div className="chat"><Activity mode={visible?'visible':'hidden'}><Transcript game={game} progress={state.progress} title={game.title} scope={game.scope} messages={messages} saved={saved} pendingSources={pendingSources} canSave={canSave} onSave={saveSource} onSend={send} notify={notify} busy={busy} blocked={awaitingConfirmation||Boolean(recovery)} follow={follow} sendVersion={sendVersion} hasOlder={Boolean(state.nextBefore)} loadingOlder={loadingOlder} onLoadOlder={loadOlder}/><Composer title={game.title} busy={busy} blocked={awaitingConfirmation||Boolean(recovery)} error={error} onSend={send} onStop={stop} recovery={recovery} onRetry={retry} onDiscard={discard}/></Activity></div>;
});

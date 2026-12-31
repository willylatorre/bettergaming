import {apiFetch} from './native-api.mjs';
import React,{Activity,memo,useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {Gamepad2,ArrowUp,ArrowRight,ArrowDown,LoaderCircle,Square,ImagePlus,Mic,MicOff,X,Check,AlertCircle,ChevronDown} from 'lucide-react';
import {useChat} from '@ai-sdk/react';
import {DefaultChatTransport} from 'ai';
import {lazyView,ViewBoundary} from './lazy-view.jsx';
import {MessageActions} from './message-actions.jsx';
import {Mark} from './mark.jsx';
import {ChatWelcome} from './chat-welcome.jsx';
import {LiveSources} from './live-sources.jsx';
import {api} from './api.mjs';
import {toChatMessages,chatMessageText} from './workspace.mjs';
import {chatActivity,activitySteps,activityLabel} from './chat-activity.mjs';
import {MAX_CHAT_IMAGES,imageDataType,IMAGE_TYPES} from '../shared/chat-images.mjs';
import {prepareChatImage} from './chat-images.mjs';
import {beginPerf,captureTrace,perfPaint,finishPerf} from './performance.mjs';
import './chat-controls.css';

const GameUI=React.lazy(()=>import('./game-ui.jsx').then(module=>({default:module.Generative})));
const Generative=memo(function Generative({ui}){return ui?<React.Suspense fallback={null}><GameUI ui={ui}/></React.Suspense>:null;});
const Markdown=lazyView(()=>import('./markdown.jsx'),'Markdown');
const MessageMarkdown=memo(function MessageMarkdown({children}){return <ViewBoundary fallback={<p style={{whiteSpace:'pre-wrap'}}>{children}</p>}><React.Suspense fallback={<p style={{whiteSpace:'pre-wrap'}}>{children}</p>}><Markdown>{children}</Markdown></React.Suspense></ViewBoundary>});
const EMPTY_SET=new Set();

// The SDK replaces only the active message while streaming. Completed rows
// keep stable text and UI props, even if source state changes.
const AttachmentImage=memo(function AttachmentImage({path}){
 const ref=useRef(null),[url,setUrl]=useState(null),[failed,setFailed]=useState(false);
 useEffect(()=>{
  const controller=new AbortController();let started=false;
  async function load(){
   if(started)return;started=true;
   try{const response=await apiFetch(path,{signal:controller.signal});if(!response.ok)throw Error();const data=await response.json();if(!imageDataType(data.url))throw Error();if(!controller.signal.aborted)setUrl(data.url);}
   catch{if(!controller.signal.aborted)setFailed(true);}
  }
  if(url||failed)return;
  const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){observer.disconnect();void load();}},{rootMargin:'200px'}):null;
  if(observer&&ref.current)observer.observe(ref.current);else void load();
  return ()=>{observer?.disconnect();controller.abort();};
 },[path,url,failed]);
 return url?<img src={url} alt="Attached gameplay screenshot"/>:<div className="chat-image-placeholder" ref={ref}>{failed?'Image unavailable':'Loading image…'}</div>;
});
function ActivityDetails({message,title,busy}){
 const steps=activitySteps(message);
 if(!steps.length&&!busy)return null;
 return <details className="chat-research" open={busy||undefined}>
  <summary><span className="research-indicator">{busy?<LoaderCircle size={14} className="spin"/>:<Check size={14}/>}</span><span role={busy?'status':undefined}>{busy?chatActivity(message,title):'Research activity · '+steps.length+' '+(steps.length===1?'lookup':'lookups')}</span><ChevronDown size={14} className="research-chevron"/></summary>
  {steps.length>0&&<ol>{steps.map(step=><li key={step.id}><span className={'research-state '+step.state}>{step.state==='running'?<LoaderCircle size={13} className="spin"/>:step.state==='done'?<Check size={13}/>:<AlertCircle size={13}/>}</span><span>{activityLabel(step,title)}{step.state==='error'?' · unavailable':step.state==='done'&&Number.isSafeInteger(step.count)?' · '+step.count+' found':''}</span></li>)}</ol>}
 </details>;
}
const MessageRow=memo(function MessageRow({message,title,gameId,text,role,ui,sources,saved,pendingSources,canSave,scope,onSave,busy,active,onSend}){
 const files=message.role==='user'?message.parts.filter(p=>p.type==='file'&&imageDataType(p.url)):[];
 const imageCount=message.parts.find(p=>p.type==='data-attachments')?.data?.count||0;
 return <div className={'message '+role}>{role==='assistant'&&<div className="assistant-avatar" aria-label="BetterGaming"><Mark/></div>}<div className="message-body">
 {role==='assistant'&&<ActivityDetails message={message} title={title} busy={active}/>}
 {(files.length>0||imageCount>0)&&<div className="chat-message-images">{files.map((file,i)=><img key={i} src={file.url} alt={'Attached screenshot '+(i+1)}/>)}{Array.from({length:Math.min(imageCount,MAX_CHAT_IMAGES)},(_,i)=><AttachmentImage key={i} path={'/api/games/'+gameId+'/messages/'+message.id+'/images/'+i}/>)}</div>}
 {text.trim()&&<MessageMarkdown>{text}</MessageMarkdown>}<Generative ui={ui}/>{sources?.length>0&&<LiveSources sources={sources} saved={saved} pendingSources={pendingSources} canSave={canSave} scope={scope} onSave={onSave}/>}{text.trim()&&<MessageActions text={text} role={role} busy={busy} onSend={onSend}/>}</div></div>;
});

// Only the composer subscribes to the draft. Typing cannot render the transcript.
const Composer=memo(function Composer({title,busy,error,onSend,onStop}){
 const [prompt,setPrompt]=useState(''),[images,setImages]=useState([]),[processing,setProcessing]=useState(false),[notice,setNotice]=useState(''),[listening,setListening]=useState(false);
 const input=useRef(null),picker=useRef(null),recognition=useRef(null),imageWork=useRef(false),mounted=useRef(true);
 const SpeechRecognition=globalThis.SpeechRecognition||globalThis.webkitSpeechRecognition;
 const limit=12000,remaining=limit-prompt.length;
 const resize=useCallback(()=>{
  if(CSS.supports('field-sizing','content'))return;
  const field=input.current;if(!field)return;
  field.style.height='auto';field.style.height=field.scrollHeight+'px';
 },[]);
 useLayoutEffect(resize,[prompt,resize]);
 useLayoutEffect(()=>{
  if(CSS.supports('field-sizing','content'))return;
  const field=input.current;let width=field.clientWidth;
  const observer=new ResizeObserver(()=>{if(field.clientWidth!==width){width=field.clientWidth;resize();}});
  observer.observe(field);return ()=>observer.disconnect();
 },[resize]);
 useEffect(()=>{mounted.current=true;setListening(false);setProcessing(false);return ()=>{mounted.current=false;const active=recognition.current;recognition.current=null;active?.abort();};},[]);
 async function attach(files){
  if(imageWork.current)return;
  const chosen=Array.from(files).filter(file=>file.type.startsWith('image/'));
  if(!chosen.length)return;
  if(chosen.length+images.length>MAX_CHAT_IMAGES){setNotice('Attach up to '+MAX_CHAT_IMAGES+' pictures.');return;}
  imageWork.current=true;setProcessing(true);setNotice('');
  try{const prepared=await Promise.all(chosen.map(prepareChatImage));if(mounted.current)setImages(old=>[...old,...prepared].slice(0,MAX_CHAT_IMAGES));}
  catch(error){if(mounted.current)setNotice(error.message);}
  finally{imageWork.current=false;if(mounted.current)setProcessing(false);}
 }
 function toggleVoice(){
  if(recognition.current){recognition.current.stop();return;}
  if(!SpeechRecognition)return;
  const speech=new SpeechRecognition();recognition.current=speech;speech.lang=navigator.language||'en-US';speech.continuous=false;speech.interimResults=false;
  speech.onresult=event=>{if(recognition.current!==speech)return;let words='';for(let i=event.resultIndex;i<event.results.length;i++)if(event.results[i].isFinal)words+=event.results[i][0].transcript+' ';if(words.trim())setPrompt(old=>old+(old&&!/\s$/.test(old)?' ':'')+words.trim());};
  speech.onerror=event=>{if(recognition.current===speech&&event.error!=='aborted')setNotice(event.error==='not-allowed'?'Microphone permission was denied. Allow it in your browser settings.':'Dictation unavailable. Try again.');};
  speech.onend=()=>{if(recognition.current===speech){recognition.current=null;setListening(false);}};
  try{setNotice('');speech.start();setListening(true);}catch{recognition.current=null;setListening(false);setNotice('Unable to start dictation.');}
 }
 function submit(event){
  event.preventDefault();
  if(!busy&&!processing&&!listening&&remaining>=0&&onSend(prompt,images)){setPrompt('');setImages([]);setNotice('');}
 }
 function handleKey(event){
  if(event.nativeEvent.isComposing||event.nativeEvent.keyCode===229)return;
  if(event.key==='Escape'&&busy&&!event.repeat){event.preventDefault();onStop();}
  else if(event.key==='Enter'&&(event.metaKey||event.ctrlKey)){event.preventDefault();if(!busy&&!event.repeat)event.currentTarget.form.requestSubmit();}
 }
 return <div className="composer-wrap">
  {error&&<div className="error" role="alert">{error.message}</div>}
  {notice&&<div className="error" role="alert">{notice}</div>}
  <form className="composer" onSubmit={submit} onDragOver={e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault();}} onDrop={e=>{if(e.dataTransfer.files.length){e.preventDefault();void attach(e.dataTransfer.files);}}}>
   {images.length>0&&<div className="composer-images">{images.map((url,i)=><div className="composer-image" key={i}><img src={url} alt={'Screenshot '+(i+1)}/><button type="button" aria-label={'Remove screenshot '+(i+1)} onClick={()=>setImages(old=>old.filter((_,j)=>j!==i))}><X size={13}/></button></div>)}</div>}
   <div className="composer-row">
    <input type="file" ref={picker} accept={IMAGE_TYPES.join(',')} multiple hidden onChange={e=>{void attach(e.target.files);e.target.value='';}}/>
    <button type="button" className="composer-icon" aria-label="Attach pictures" title="Attach pictures" disabled={processing||images.length>=MAX_CHAT_IMAGES} onClick={()=>picker.current?.click()}>{processing?<LoaderCircle size={19} className="spin"/>:<ImagePlus size={20}/>}</button>
    <textarea ref={input} rows={1} value={prompt} aria-label={'Ask about '+title}
     aria-invalid={remaining<0} onChange={event=>setPrompt(event.target.value)}
     placeholder={listening?'Listening…':busy?'Draft a follow-up…':'Ask about '+title+'…'} onKeyDown={handleKey} onPaste={e=>{const files=Array.from(e.clipboardData.files).filter(f=>f.type.startsWith('image/'));if(files.length){e.preventDefault();void attach(files);}}}/>
    <button className={'composer-icon voice'+(listening?' listening':'')} type="button" aria-pressed={listening} aria-label={listening?'Stop dictation':'Start dictation'} title={!SpeechRecognition?'Dictation is not supported in this browser':listening?'Stop dictation':'Dictate message'} disabled={!SpeechRecognition} onClick={toggleVoice}>{listening?<MicOff size={19}/>:<Mic size={19}/>}</button>
    {busy?<button className="send stop-generation" type="button" onClick={onStop} aria-label="Stop generating" title="Stop generating (Esc)"><Square size={14} fill="currentColor"/></button>
     :<button className="send" type="submit" disabled={(!prompt.trim()&&!images.length)||remaining<0||processing||listening} aria-label="Send message" title="Send message (Ctrl/⌘ + Enter)"><ArrowUp size={21}/></button>}
   </div>
  </form>
  {remaining<=500&&<div className={'composer-count'+(remaining<0?' invalid':'')} role="status">{remaining<0?'Remove '+(-remaining)+' characters':remaining+' left'}</div>}
  {listening&&<div className="composer-voice-status" role="status">Listening · Tap the microphone to stop</div>}
 </div>;
});

const Transcript=memo(function Transcript({title,scope,game,progress,messages,saved,pendingSources,canSave,onSave,onSend,busy,follow,sendVersion,hasOlder,loadingOlder,onLoadOlder}){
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
 return <div className="chat-transcript"><div ref={scroll} className="chat-scroll" role="region" aria-label={title+' conversation'} tabIndex={0} onScroll={onScroll}><div ref={content}>{messages.length===0?<ChatWelcome game={game} progress={progress} onSend={onSend} busy={busy}/>:<div className="messages">{hasOlder&&<div className="actions" style={{justifyContent:'center'}}><button className="secondary" disabled={loadingOlder||busy} onClick={loadOlder}>{loadingOlder?'Loading…':'Load earlier messages'}</button></div>}{messages.map(m=>{
  const sources=m.parts.find(p=>p.type==='data-sources')?.data,text=chatMessageText(m),ui=m.parts.find(p=>p.type==='data-ui')?.data;
  const active=busy&&m===messages.at(-1)&&m.role==='assistant';
  if(m.role==='assistant'&&!text.trim()&&!ui&&!sources?.length&&!active&&!activitySteps(m).length)return null;
  return <MessageRow key={m.id} message={m} gameId={game.id} title={title} active={active} role={m.role} text={text} ui={ui} sources={sources} saved={sources?.length?saved:EMPTY_SET} pendingSources={sources?.length?pendingSources:EMPTY_SET} canSave={canSave} scope={scope} onSave={onSave} busy={busy} onSend={onSend}/>;
 })}{busy&&messages.at(-1)?.role!=='assistant'&&<div className="activity" role="status" aria-live="polite"><LoaderCircle size={15} className="spin" aria-hidden="true"/>{chatActivity(messages.at(-1),title)}</div>}</div>}</div></div>{detached&&messages.length>0&&<div className="chat-jump-wrap"><button type="button" className="chat-jump" onClick={jumpToLatest}><ArrowDown size={16} aria-hidden="true"/>Jump to latest</button></div>}</div>;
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
 const initialMessages=useMemo(()=>toChatMessages(state.messages),[state.messages]);
 const [transport]=useState(()=>new DefaultChatTransport({
  api:'/api/games/'+game.id+'/chat',
  fetch:async(...args)=>{const trace=chatPerf.current,response=await apiFetch(...args);captureTrace(trace,response);return response;},
  prepareSendMessagesRequest:({messages})=>({body:{message:messages.at(-1).parts.filter(p=>p.type==='text').map(p=>p.text).join(''),images:messages.at(-1).parts.filter(p=>p.type==='file').map(p=>p.url),requestId:crypto.randomUUID()}})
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
  const version=chatVersion.current;
  if(reconciledVersion.current===version)return;
  reconciledVersion.current=version;reconciling.current=true;
  const value=await onLoadMessages(game.id,'after',sessionEpoch);
  if(version===chatVersion.current){reconciling.current=false;if(value?.gameId===game.id){appliedState.current=value.messages;setMessages(toChatMessages(value.messages));}}
  void onMemoryRefresh(game.id,sessionEpoch);
 }
 async function loadOlder(){
  if(loadingOlder||busy)return false;
  setLoadingOlder(true);const version=chatVersion.current,previous=state.messages[0]?.id;
  try{
   const value=await onLoadMessages(game.id,'before',sessionEpoch);
   if(value?.gameId===game.id&&version===chatVersion.current){appliedState.current=value.messages;setMessages(toChatMessages(value.messages));return value.messages[0]?.id!==previous;}
   return false;
  }finally{setLoadingOlder(false);}
 }
 const send=useCallback((question,images=[])=>{
  const q=question.trim()||(images.length?'What can you tell me about these gameplay screenshots?':'');if(!q||busy||sending.current)return false;
  void Markdown.preload().catch(()=>{});sending.current=true;chatVersion.current++;chatPerf.current=beginPerf('chat-client');follow.current=true;setSendVersion(v=>v+1);clearError();
  void sendMessage({text:q,...(images.length?{files:images.map((url,i)=>({type:'file',mediaType:imageDataType(url),filename:'Screenshot '+(i+1),url}))}:{})}).catch(e=>{finishPerf(chatPerf.current,'error');chatPerf.current=null;notify(e.message);}).finally(()=>{sending.current=false;});
  return true;
 },[busy,clearError,sendMessage,notify]);
 // Keep the SDK controller subscribed outside Activity. Hidden presentation
 // trees preserve drafts and checklist state but don't run layout effects.
 return <div className="chat"><Activity mode={visible?'visible':'hidden'}><Transcript game={game} progress={state.progress} title={game.title} scope={game.scope} messages={messages} saved={saved} pendingSources={pendingSources} canSave={canSave} onSave={saveSource} onSend={send} busy={busy} follow={follow} sendVersion={sendVersion} hasOlder={Boolean(state.nextBefore)} loadingOlder={loadingOlder} onLoadOlder={loadOlder}/><Composer title={game.title} busy={busy} error={error} onSend={send} onStop={stop}/></Activity></div>;
});

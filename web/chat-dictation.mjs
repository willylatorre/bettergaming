// Browser-first speech input, with the MediaRecorder fallback used by AI Elements.
// Keep each capture independent so late browser events cannot modify a newer draft.
import {apiFetch} from './native-api.mjs';
import {MAX_VOICE_BYTES,voiceAudioType} from '../shared/chat-voice.mjs';
const MAX_RECORDING_MS=60000;
const START_TIMEOUT_MS=15000;
const STOP_TIMEOUT_MS=2000;
export const speechRecognition=()=>globalThis.SpeechRecognition||globalThis.webkitSpeechRecognition;
export const canRecordVoice=()=>!!(globalThis.MediaRecorder&&navigator.mediaDevices?.getUserMedia);

export function createDictation({cloud,onPhase,onText,onFallback,onNotice,onDone}){
 let closed=false,phase='starting',timer,speech,stream,recorder,transcript='',chunks=[],bytes=0;
 const request=new AbortController();
 function update(next){phase=next;onPhase(next);}
 function deadline(ms,callback){clearTimeout(timer);timer=setTimeout(callback,ms);}
 function release(){
  clearTimeout(timer);request.abort();
  if(speech){speech.onstart=speech.onaudiostart=speech.onresult=speech.onerror=speech.onend=null;try{speech.abort();}catch{}speech=null;}
  if(recorder){recorder.ondataavailable=recorder.onstop=recorder.onerror=null;try{if(recorder.state!=='inactive')recorder.stop();}catch{}recorder=null;}
  stream?.getTracks().forEach(track=>track.stop());stream=null;chunks=[];bytes=0;
 }
 function finish({text='',notice='',fallback=false}={}){
  if(closed)return;closed=true;release();
  if(text.trim())onText(text.trim());
  if(fallback)onFallback();
  if(notice)onNotice(notice);
  onDone();
 }
 function nativeFailed(message){
  const text=transcript.trim(),fallback=!text&&canRecordVoice();
  finish({text,fallback,notice:fallback?message+' Tap the microphone again to use OpenRouter.':text?'':message});
 }
 function startNative(){
  try{
   const Recognition=speechRecognition();speech=new Recognition();
   speech.lang=navigator.language||'en-US';speech.continuous=false;speech.interimResults=true;
   const started=()=>{if(closed||phase!=='starting')return;update('listening');deadline(MAX_RECORDING_MS,stop);};
   speech.onstart=speech.onaudiostart=started;
   speech.onresult=event=>{
    if(closed)return;started();
    const results=Array.from(event.results);
    const words=results.map(result=>result[0]?.transcript||'').join(' ').trim();
    if(words)transcript=words;
    // Single-utterance recognition can return a final result without an end event.
    if(words&&results.every(result=>result.isFinal))finish({text:transcript});
   };
   speech.onerror=event=>{
    if(closed)return;
    if(event.error==='not-allowed'||event.error==='service-not-allowed'){
     nativeFailed('Browser speech recognition is not available or permission was denied.');
    }else if(event.error==='no-speech'){nativeFailed('No speech was recognized.');}
    else{nativeFailed('Browser speech recognition did not complete.');}
   };
   speech.onend=()=>{if(closed)return;if(transcript)finish({text:transcript});else nativeFailed('No speech was recognized.');};
   deadline(START_TIMEOUT_MS,()=>nativeFailed('Browser speech recognition timed out.'));
   speech.start();
  }catch{nativeFailed('Unable to start browser speech recognition.');}
 }
 async function startRecording(){
  if(!canRecordVoice()){finish({notice:'Microphone recording is unavailable in this app or browser.'});return;}
  try{
   deadline(START_TIMEOUT_MS,()=>finish({notice:'Microphone permission or recording timed out.'}));
   const audio=await navigator.mediaDevices.getUserMedia({audio:true});
   if(closed){audio.getTracks().forEach(track=>track.stop());return;}
   stream=audio;
   const mimeType=['audio/webm;codecs=opus','audio/mp4','audio/webm','audio/ogg;codecs=opus'].find(type=>MediaRecorder.isTypeSupported?.(type));
   recorder=new MediaRecorder(stream,mimeType?{mimeType,audioBitsPerSecond:64000}:{audioBitsPerSecond:64000});
   recorder.ondataavailable=event=>{
    if(closed||!event.data.size)return;
    bytes+=event.data.size;
    if(bytes>MAX_VOICE_BYTES){finish({notice:'Recording is too large. Try a shorter message.'});return;}
    chunks.push(event.data);
   };
   recorder.onerror=()=>finish({notice:'Microphone recording failed. Try again.'});
   recorder.onstop=async()=>{
    if(closed)return;
    clearTimeout(timer);stream?.getTracks().forEach(track=>track.stop());stream=null;
    const audio=new Blob(chunks,{type:recorder.mimeType||chunks[0]?.type||''});chunks=[];
    if(!audio.size){finish({notice:'No audio was recorded. Try again.'});return;}
    if(!voiceAudioType(audio.type)){finish({notice:'This device produced an unsupported audio format.'});return;}
    update('transcribing');deadline(45000,()=>finish({notice:'Transcription timed out. Try again.'}));
    try{
     const response=await apiFetch('/api/voice/transcribe',{method:'POST',body:audio,signal:request.signal});
     const result=await response.json();
     if(!response.ok)throw Error(result.error||'Transcription failed.');
     if(typeof result.text!=='string'||!result.text.trim())throw Error('No speech was recognized.');
     finish({text:result.text});
    }catch(error){if(!closed)finish({notice:error.message||'Transcription failed.'});}
   };
   recorder.start(1000);update('recording');
   deadline(MAX_RECORDING_MS,stop);
  }catch(error){if(!closed)finish({notice:error?.name==='NotAllowedError'?'Microphone permission was denied. Allow access in your device or browser settings.':'Unable to record audio. Try again.'});}
 }
 function stop(){
  if(closed)return;
  if(phase==='starting'||phase==='stopping'||phase==='transcribing'){
   finish({text:transcript});return;
  }
  update('stopping');
  if(speech){
   deadline(STOP_TIMEOUT_MS,()=>transcript?finish({text:transcript}):nativeFailed('Browser speech recognition did not finish.'));
   try{speech.stop();}catch{nativeFailed('Unable to stop browser speech recognition.');}
  }else if(recorder){
   deadline(STOP_TIMEOUT_MS,()=>finish({notice:'Recording did not finish. Try again.'}));
   try{recorder.stop();}catch{finish({notice:'Unable to stop recording. Try again.'});}
  }else{finish();}
 }
 return {
  start(){update('starting');if(cloud||!speechRecognition())void startRecording();else startNative();},
  stop,
  cancel(){finish({text:transcript});},
  // Unmount is silent; never call React state setters after a game switch.
  abort(){if(!closed){closed=true;release();}}
 };
}

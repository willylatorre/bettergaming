import {fork} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {ExtractionError,MAX_EXTRACTED_TEXT,MAX_UPLOAD_BYTES} from './extract-errors.mjs';

const workerPath=fileURLToPath(new URL('./extract-worker.mjs',import.meta.url));
const limitError=()=>new ExtractionError('Document extraction exceeded its resource budget. Try a smaller document or upload plain text.',413);
const unavailable=()=>new ExtractionError('Document extraction is temporarily unavailable. Please try again.',503);
const aborted=()=>new ExtractionError('Document extraction was cancelled.',499);

// Linux deployment: RSS includes external/native allocations that V8 heap limits do not.
// This is a sampled guard (not a hard kernel memory quota).
async function linuxRss(pid){
 const status=await readFile('/proc/'+pid+'/status','utf8');
 const match=/^VmRSS:\s+(\d+)\s+kB/m.exec(status);
 return match?Number(match[1])*1024:0;
}

export function createExtractionService({
 maxActive=1,timeoutMs=15000,maxRssBytes=256*1024*1024,rssIntervalMs=100,
 readRss=process.platform==='linux'?linuxRss:null,startWorker=()=>fork(workerPath,[],{
  env:{NODE_ENV:'production'},execArgv:['--max-old-space-size=128','--max-semi-space-size=8'],
  stdio:['ignore','ignore','ignore','ipc'],serialization:'advanced'
 })
}={}){
 let active=0;
 async function parse(name,mime,buffer,{signal}={}){
  if(signal?.aborted)throw aborted();
  if(!Buffer.isBuffer(buffer)||buffer.length>MAX_UPLOAD_BYTES)throw new ExtractionError('Upload exceeds 12 MB.',413);
  return new Promise((resolve,reject)=>{
   let child;
   try{child=startWorker();}catch{return reject(unavailable());}
   let result,failure,closed=false,checking=false;
   const terminate=error=>{
    if(closed||failure)return;
    failure=error;
    child.kill('SIGKILL');
   };
   const onAbort=()=>terminate(aborted());
   const timer=setTimeout(()=>terminate(limitError()),timeoutMs);
   const monitor=readRss?setInterval(async ()=>{
    if(closed||failure||checking||!child.pid)return;
    checking=true;
    try{if(await readRss(child.pid)>maxRssBytes)terminate(limitError());}catch{/* Process may have already exited. */}
    finally{checking=false;}
   },rssIntervalMs):null;
   child.once('error',()=>terminate(unavailable()));
   child.on('message',message=>{
    if(result||failure)return;
    if(typeof message?.text==='string'&&message.text.length<=MAX_EXTRACTED_TEXT&&message.text.length>=20)result={text:message.text};
    else if([400,413].includes(message?.status)&&typeof message.error==='string'&&message.error.length<=300)result={error:new ExtractionError(message.error,message.status)};
    else terminate(unavailable());
   });
   child.once('close',(code,signalName)=>{
    closed=true;clearTimeout(timer);clearInterval(monitor);signal?.removeEventListener('abort',onAbort);
    // Admission is not released until the child has actually terminated.
    if(failure)return reject(failure);
    if(code!==0||!result)return reject(signalName||code!==0?limitError():unavailable());
    if(result.error)return reject(result.error);
    resolve(result.text);
   });
   signal?.addEventListener('abort',onAbort,{once:true});
   if(signal?.aborted){onAbort();return;}
   try{child.send({name,mime,buffer},error=>{if(error)terminate(unavailable());});}catch{terminate(unavailable());}
  });
 }
 return {
  // Admit before the multipart body is buffered. No unbounded queue.
  async withSlot(task){
   if(active>=maxActive)throw Object.assign(new ExtractionError('Document extraction is busy. Please try again shortly.',429),{retryAfter:5});
   active++;
   try{return await task(parse);}finally{active--;}
  }
 };
}

export const extractionService=createExtractionService();

import {randomUUID} from 'node:crypto';
import {extractYouTube,parseYouTubeUrl} from './youtube.mjs';

// Small, process-local admin extraction queue. No transcript is published or
// stored in public knowledge; a completed draft expires after 30 minutes.
export function createYoutubeJobs({extract=extractYouTube,clock=Date.now,ttl=30*60_000,maxResults=20}={}){
 const jobs=new Map();
 function prune(){
  for(const [id,job] of jobs)if(job.status!=='running'&&clock()-job.finished>=ttl)jobs.delete(id);
  while(jobs.size>=maxResults){const oldest=[...jobs.values()].find(j=>j.status!=='running');if(!oldest)break;jobs.delete(oldest.id);}
 }
 function read(owner,id){
  const job=jobs.get(id);
  if(!job||job.owner!==owner||(job.status!=='running'&&clock()-job.finished>=ttl))throw Object.assign(Error('Extraction expired or was not found. Start it again.'),{status:404});
  return {id:job.id,status:job.status,...(job.result?{result:job.result}:{}),...(job.error?{error:job.error}:{})};
 }
 function start(owner,{url,lang='en',audio=false}){
  const video=parseYouTubeUrl(url);
  prune();
  const active=[...jobs.values()].find(j=>j.status==='running');
  if(active){
   if(active.owner===owner&&active.url===video.url&&active.lang===lang&&active.audio===audio)return read(owner,active.id);
   throw Object.assign(Error('Another YouTube extraction is running. Wait for it to finish.'),{status:429});
  }
  const job={id:randomUUID(),owner,url:video.url,lang,audio,status:'running'};
  jobs.set(job.id,job);
  void Promise.resolve().then(()=>extract(video.url,{lang,audio,maxChars:120000})).then(value=>{
   job.result={text:value.text,title:value.title,videoId:value.id,source:value.url,method:value.method,auto:value.auto,truncated:value.truncated,fullLength:value.fullLength};
   job.status='completed';
  }).catch(error=>{
   job.status='failed';
   job.error=error?.status?String(error.message).slice(0,1000):'Extraction failed unexpectedly. Check server logs or provide notes.';
   if(!error?.status)console.warn('YouTube extraction failed:',error?.name||'Error');
  }).finally(()=>{job.finished=clock()});
  return read(owner,job.id);
 }
 return {start,read};
}
export const youtubeJobs=createYoutubeJobs();

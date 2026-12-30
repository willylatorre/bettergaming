import {randomUUID} from 'node:crypto';
import {isIP} from 'node:net';

function secureUrl(value){
 if(typeof value!=='string'||value.length>2000)return null;
 try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&u.hostname.includes('.')&&!isIP(u.hostname.replace(/^\[|\]$/g,''))&&!/\.(localhost|local|internal|home|test)\.?$/i.test(u.hostname)&&!u.hostname.endsWith('.')?u:null;}catch{return null;}
}
function youtubeVideo(u){
 return (['youtube.com','www.youtube.com','m.youtube.com'].includes(u.hostname)&&(u.pathname==='/watch'&&!!u.searchParams.get('v')||/^\/shorts\/[\w-]+$/.test(u.pathname)))||
  (u.hostname==='youtu.be'&&/^\/[\w-]+$/.test(u.pathname));
}
export function normalizeSource(input,kind){
 const u=secureUrl(input?.url);if(!u||kind==='video'&&!youtubeVideo(u))return null;
 for(const key of [...u.searchParams.keys()])if(/^utm_|^(fbclid|gclid)$/i.test(key))u.searchParams.delete(key);
 const thumb=secureUrl(input.thumbnail);
 return {id:randomUUID(),url:u.href,title:String(input.title||u.hostname).slice(0,250),kind,thumbnail:thumb?.hostname==='imgs.search.brave.com'?thumb.href:null};
}
const rows=value=>Array.isArray(value)?value:[];
const clean=value=>typeof value==='string'?value.replace(/<[^>]*>/g,'').trim().slice(0,1000):'';
function queryFor(game,query,hubs,kind){
 const domains=[...new Set(hubs.map(h=>secureUrl(h.url)?.hostname).filter(Boolean))].slice(0,10);
 const scoped=domains.reduce((acc,domain)=>{const next=acc+(acc?' OR ':' ' )+'site:'+domain;return next.length<=250?next:acc;},'');
 const suffix=scoped||(kind==='video'?' site:youtube.com':'');
 const terms=(game+' '+query+(kind==='video'?' walkthrough':'')).trim().split(/\s+/).slice(0,Math.max(1,50-suffix.trim().split(/\s+/).length)).join(' ');
 return terms.slice(0,Math.max(0,400-suffix.length))+suffix;
}
function collect(candidates,kind,hubs){
 const sources=[],evidence=[],seen=new Set();
 for(const row of candidates){
  const source=normalizeSource({url:row?.url,title:row?.title,thumbnail:row?.thumbnail?.src},kind);
  if(!source||seen.has(source.url)||hubs.length&&!hubs.some(h=>hubMatches(h.url,source.url))||kind==='image'&&!source.thumbnail)continue;
  seen.add(source.url);sources.push(source);
  const snippet=[clean(row.description),...rows(row.extra_snippets).slice(0,2).map(clean)].filter(Boolean).join(' ').slice(0,1000);
  if(snippet.length>=20&&evidence.length<3)evidence.push({url:source.url,text:snippet});
  if(sources.length===5)break;
 }
 return {sources,evidence,summary:evidence.map(e=>e.text).join('\n').slice(0,3500)};
}
export async function searchLive({game,query,kind,braveKey=process.env.BRAVE_SEARCH_API_KEY,fetcher=fetch,signal,hubs=[]}){
 if(!braveKey)return {sources:[],warning:'Live search is not configured.'};
 if(hubs.length&&!hubs.some(h=>secureUrl(h.url)))return {sources:[],warning:'No valid KnowledgeHub scope.'};
 const deadline=signal?AbortSignal.any([signal,AbortSignal.timeout(12000)]):AbortSignal.timeout(12000);
 const request=async endpoint=>{
  const q=queryFor(game,query,hubs,kind);
  const params=new URLSearchParams({q,count:endpoint==='web'?'10':'5'});
  if(endpoint!=='videos')params.set('safesearch','strict');
  if(endpoint==='web')params.set('text_decorations','false');
  const response=await fetcher('https://api.search.brave.com/res/v1/'+endpoint+'/search?'+params,{headers:{Accept:'application/json','X-Subscription-Token':braveKey},signal:deadline,redirect:'error'});
  if(!response.ok){const error=Error('Brave search unavailable');error.status=response.status;throw error;}
  return response.json();
 };
 try{
  if(kind==='image'||kind==='video'){
   try{
    const body=await request(kind==='image'?'images':'videos');
    const result=collect(rows(body.results),kind,hubs);
    if(result.sources.length)return result;
   }catch(error){
    if(deadline.aborted||![400,403,422].includes(error.status))throw error;
   }
  }
  const body=await request('web');
  const candidates=kind==='video'?[...rows(body.videos?.results),...rows(body.web?.results)]:rows(body.web?.results);
  const result=collect(candidates,kind==='video'?'video':'web',hubs);
  return {...result,warning:!result.sources.length?'No matching cited sources found.':kind==='image'?'Image previews unavailable; these are map or guide page links.':undefined};
 }catch{return {sources:[],warning:deadline.aborted?'Live search timed out or was cancelled.':'Live search unavailable. Do not invent sources.'};}
}

export function hubMatches(hub,citation){
 try{const h=secureUrl(hub),c=secureUrl(citation);if(!h||!c||/%(?:2f|5c|25)/i.test(h.pathname+c.pathname))return false;const base=h.pathname.replace(/\/$/,'');return h.origin===c.origin&&(!base||c.pathname===base||c.pathname.startsWith(base+'/'));}catch{return false;}
}

import {createHash} from 'node:crypto';
import {normalizeSource} from './live.mjs';

const kinds=new Set(['web','video','image']);
const credential=/(?:github_pat_[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|tf_live_[A-Za-z0-9_-]{12,}|sk-[A-Za-z0-9_-]{24,})/i;
export function publicLink(input,kind){
 if(kind!=='hub'&&kind!=='source')throw Error('Invalid link category');
 const type=kind==='hub'?'web':input?.kind;
 if(!kinds.has(type)||typeof input?.title!=='string'||!input.title.trim()||input.title.length>250||/[\r\n\u0000-\u001f]/.test(input.title))throw Error('Invalid public link title or kind');
 const link=normalizeSource(input,type);
 if(!link||credential.test(link.url)||credential.test(input.title)||[...new URL(link.url).searchParams.keys()].some(key=>/token|secret|password|credential|signature|authorization|session|api[_-]?key|^key$|^sig$/i.test(key)))throw Error('Use a public HTTPS URL without credentials or signed parameters');
 return kind==='hub'?{url:link.url,title:input.title.trim()}:{url:link.url,title:input.title.trim(),kind:type};
}
export function parseLinks(raw){
 if(!raw||raw.version!==1||!Array.isArray(raw.knowledgeHubs)||!Array.isArray(raw.sources)||raw.knowledgeHubs.length>1000||raw.sources.length>10000)throw Error('Invalid public links manifest');
 const parse=(rows,kind)=>{const seen=new Set();return rows.map(row=>{const link=publicLink(row,kind);if(seen.has(link.url))throw Error('Duplicate public link URL');seen.add(link.url);return link;});};
 return {version:1,knowledgeHubs:parse(raw.knowledgeHubs,'hub'),sources:parse(raw.sources,'source')};
}
export function serializeLinks(raw){return JSON.stringify(parseLinks(raw),null,2)+'\n';}
export function editLinks(current,kind,input){
 const raw=parseLinks(current??{version:1,knowledgeHubs:[],sources:[]});
 const key=kind==='hub'?'knowledgeHubs':'sources',link=publicLink(input,kind),index=raw[key].findIndex(row=>row.url===link.url);
 if(input.operation==='remove'){
  if(kind!=='hub'||index<0||raw[key][index].title!==link.title)throw Error('KnowledgeHub changed; submit a new proposal');
  raw[key].splice(index,1);
 }else{
  if(index>=0)throw Error('Link already published');
  raw[key].push(link);
 }
 return serializeLinks(raw);
}
export function stableLinkId(game,kind,url){
 const h=createHash('sha256').update(JSON.stringify([game,kind,url])).digest('hex');
 return h.slice(0,8)+'-'+h.slice(8,12)+'-8'+h.slice(13,16)+'-a'+h.slice(17,20)+'-'+h.slice(20,32);
}
export function linkRows(game,manifest,kind){
 if(!manifest)return null;
 const rows=kind==='hub'?manifest.knowledgeHubs:manifest.sources;
 return rows.map(link=>({id:stableLinkId(game,kind,link.url),...link,...(kind==='source'?{thumbnail:null,created_at:null}:{})}));
}
export function rankPublicSources(rows,tokens,limit=6){
 return rows.map(({url,title,kind,thumbnail})=>({url,title,kind,thumbnail,score:tokens.reduce((n,t)=>n+(title.toLowerCase().includes(t)?4:0)+(url.toLowerCase().includes(t)?1:0),0)})).filter(row=>row.score>0).sort((a,b)=>b.score-a.score||a.title.localeCompare(b.title)||a.url.localeCompare(b.url)).slice(0,limit).map(({score,...row})=>row);
}

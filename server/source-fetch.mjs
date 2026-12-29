import {lookup} from 'node:dns/promises';
import {isIP} from 'node:net';
import https from 'node:https';

const bad=message=>Object.assign(Error(message),{status:400});
export function assertPublicAddress(address){
 const family=isIP(address);
 if(family===4){
  const [a,b,c]=address.split('.').map(Number);
  if(a===0||a===10||a===127||a>=224||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&(b===168||b===0&&c===0||b===0&&c===2||b===88&&c===99)||a===100&&b>=64&&b<=127||a===198&&(b===18||b===19||b===51&&c===100)||a===203&&b===0&&c===113)throw bad('Source resolves to a non-public address.');
 }else if(family===6){
  // Public unicast range only; exclude documentation and IPv4-mapped forms.
  if(!/^[23][0-9a-f]{3}:/i.test(address)||/^2001:(?:0?db8|[0-9a-f]{0,2}|1[0-9a-f]{2}):/i.test(address)||/^2002:|^3fff:/i.test(address))throw bad('Source resolves to a non-public address.');
 }else throw bad('Invalid source address.');
 return address;
}
export function safeSourceUrl(value){
 let url;try{url=new URL(value);}catch{throw bad('Invalid source URL.');}
 if(url.protocol!=='https:'||url.port&&url.port!=='443'||url.username||url.password||!url.hostname||isIP(url.hostname)||url.hostname==='localhost'||url.hostname.endsWith('.localhost')||url.hostname.endsWith('.local')||url.href.length>2000)throw bad('Only public HTTPS source pages are supported.');
 return url;
}
async function resolvePublic(hostname){
 const addresses=await lookup(hostname,{all:true,verbatim:true});
 if(!addresses.length)throw bad('Source hostname did not resolve.');
 for(const {address} of addresses)assertPublicAddress(address);
 return addresses;
}
function textFromHtml(html){
 const cleaned=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,' ').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,' ').replace(/<(nav|footer|header|aside|form)\b[^>]*>[\s\S]*?<\/\1>/gi,' ').replace(/<\/(?:p|h[1-6]|li|article|section|div|br)>/gi,'\n').replace(/<[^>]+>/g,' ').replace(/&(?:nbsp|amp|lt|gt|quot|#39|#(\d+)|#x([a-f0-9]+));/gi,(entity,dec,hex)=>{if(dec||hex){const cp=parseInt(dec||hex,hex?16:10);return cp>31&&cp<0x110000?String.fromCodePoint(cp):' ';}return {nbsp:' ',amp:'&',lt:'<',gt:'>',quot:'"','#39':"'"}[entity.slice(1,-1).toLowerCase()]||' ';});
 return cleaned.replace(/[\t \r]+/g,' ').replace(/\n[ \n]+/g,'\n').trim().slice(0,30000);
}
export async function fetchSource(value,{resolver=resolvePublic,requester=https.request,maxBytes=300000,maxRedirects=2,timeoutMs=15000}={}){
 const signal=AbortSignal.timeout(timeoutMs);
 const withinDeadline=promise=>new Promise((resolve,reject)=>{
  const abort=()=>reject(bad('Source request timed out.'));
  signal.addEventListener('abort',abort,{once:true});
  if(signal.aborted)abort();
  Promise.resolve(promise).then(resolve,reject).finally(()=>signal.removeEventListener('abort',abort));
 });
 let url=safeSourceUrl(value);
 for(let redirects=0;redirects<=maxRedirects;redirects++){
  const addresses=await withinDeadline(resolver(url.hostname));if(!addresses?.length)throw bad('Source hostname did not resolve.');
  for(const row of addresses)assertPublicAddress(row.address);
  const pinned=addresses[0],family=isIP(pinned.address);
  const response=await withinDeadline(new Promise((resolve,reject)=>{
   const req=requester(url,{method:'GET',headers:{Accept:'text/html, text/plain;q=0.9','Accept-Encoding':'identity','User-Agent':'BetterGaming/1.0 (knowledge ingestion)'},agent:false,family,autoSelectFamily:false,lookup:(_host,opts,cb)=>opts?.all?cb(null,[{address:pinned.address,family}]):cb(null,pinned.address,family),signal,timeout:10000},res=>{
    if([301,302,303,307,308].includes(res.statusCode)){res.destroy();if(!res.headers.location){reject(bad('Source redirect has no destination.'));return;}resolve({redirect:res.headers.location});return;}
    if(res.statusCode!==200){res.destroy();reject(bad('Source returned HTTP '+res.statusCode+'.'));return;}
    const type=String(res.headers['content-type']||'').toLowerCase(),encoding=String(res.headers['content-encoding']||'identity').toLowerCase();
    if(!/^(text\/html|text\/plain)(;|$)/.test(type)||encoding!=='identity'){res.destroy();reject(bad('Only uncompressed HTML and plain-text pages are supported.'));return;}
    const length=Number(res.headers['content-length']);if(length>maxBytes){res.destroy();reject(bad('Source is too large.'));return;}
    let size=0;const chunks=[];res.on('data',chunk=>{size+=chunk.length;if(size>maxBytes){res.destroy();reject(bad('Source is too large.'));}else chunks.push(chunk)});res.on('end',()=>resolve({type,body:Buffer.concat(chunks).toString('utf8')}));res.on('error',reject);res.on('aborted',()=>reject(bad('Source response was interrupted.')));
   });
   req.on('timeout',()=>req.destroy(bad('Source request timed out.')));req.on('error',reject);req.end();
  }));
  if(response.redirect){if(redirects===maxRedirects)throw bad('Too many source redirects.');url=safeSourceUrl(new URL(response.redirect,url).href);continue;}
  const text=response.type.startsWith('text/html')?textFromHtml(response.body):response.body.trim().slice(0,30000);
  if(text.length<40)throw bad('No readable article text found. Supply authorized notes or a transcript instead.');
  return {url:url.href,text};
 }
 throw bad('Too many source redirects.');
}

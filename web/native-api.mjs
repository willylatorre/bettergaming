// Native transport is opt-in at bootstrap. The browser never imports native plugins.
let nativeClient;
export function configureNativeApi(client){nativeClient=client;}
export function isNativeApp(){return !!nativeClient;}
export function apiFetch(path,options){return nativeClient?nativeClient.fetch(path,options):fetch(path,options);}
export function publicApiUrl(path){return nativeClient?nativeClient.url(path):path;}
export function artworkUrl(path){return nativeClient&&/^\/assets\/game-art\/[a-z0-9-]+\.(?:png|jpg|webp|jpeg)$/.test(path)?nativeClient.origin+path:path;}

export async function createNativeApi({origin,storage,fetcher=globalThis.fetch}){
 const backend=new URL(origin);
 if(backend.protocol!=='https:'||backend.origin!==origin)throw Error('Native API requires an HTTPS origin');
 function url(path){
  if(typeof path!=='string'||!path.startsWith('/api/'))throw Error('Invalid native API path');
  const target=new URL(path,origin);
  if(target.origin!==origin||!target.pathname.startsWith('/api/'))throw Error('Invalid native API path');
  return target.href;
 }
 let token=await storage.get(),generation=0,scope=new AbortController(),pending=Promise.resolve();
 const write=value=>{
  const operation=pending.then(()=>value?storage.set(value):storage.remove());
  pending=operation.catch(()=>{});
  return operation;
 };
 function reset(){
  generation++;scope.abort();scope=new AbortController();token=null;
 }
 const signalFor=external=>{
  if(!external)return scope.signal;
  if(typeof AbortSignal.any==='function')return AbortSignal.any([scope.signal,external]);
  // On older WebViews still preserve SDK stop-generation cancellation.
  const controller=new AbortController(),session=scope.signal;
  const stop=()=>{controller.abort();session.removeEventListener('abort',stop);external.removeEventListener('abort',stop);};
  if(session.aborted||external.aborted)stop();
  else{session.addEventListener('abort',stop,{once:true});external.addEventListener('abort',stop,{once:true});}
  return controller.signal;
 };
 async function request(path,options={}){
  const target=url(path),pathname=new URL(target).pathname,login=pathname==='/api/auth/sign-in/email',logout=pathname==='/api/auth/sign-out';
  let authorization=token;
  if(login)reset();
  const owner=generation,headers=new Headers(options.headers);
  if(login){await write(null);authorization=null;if(owner!==generation)throw new DOMException('Session changed','AbortError');}
  headers.delete('authorization');
  if(authorization)headers.set('Authorization','Bearer '+authorization);
  if(logout){
   reset();
   await write(null);
   // Revocation is best effort; credentials have already been removed locally.
   return fetcher(target,{...options,headers,credentials:'omit',redirect:'error'});
  }
  const response=await fetcher(target,{...options,headers,signal:signalFor(options.signal),credentials:'omit',redirect:'error'});
  if(owner!==generation)throw new DOMException('Session changed','AbortError');
  if(login&&response.ok){
   const signed=response.headers.get('set-auth-token');
   if(!signed)throw Error('Native sign-in is not enabled on this server.');
   await write(signed);
   if(owner!==generation)throw new DOMException('Session changed','AbortError');
   token=signed;
  }else if(response.status===401&&authorization){
   reset();await write(null);
   return new Response(JSON.stringify({error:'Sign in required'}),{status:401,headers:{'Content-Type':'application/json'}});
  }
  return response;
 }
 return {origin,url,fetch:request};
}

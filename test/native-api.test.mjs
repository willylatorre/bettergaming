import test from 'node:test';
import assert from 'node:assert/strict';
import {createNativeApi} from '../web/native-api.mjs';
import {nativeRequest} from '../server/native-origin.mjs';

test('native session signs in, preserves streaming and cancels stale work across logout',async()=>{
 let saved=null,streamOptions;
 const storage={get:async()=>saved,set:async value=>{saved=value;},remove:async()=>{saved=null;}};
 const response=()=>new Response('{}',{headers:{'Set-Auth-Token':'signed.session','Content-Type':'application/json'}});
 const fetcher=async(url,options)=>{
  assert.equal(new URL(url).origin,'https://bettergaming.dev');
  assert.equal(options.credentials,'omit');
  assert.equal(options.redirect,'error');
  if(url.endsWith('/sign-in/email')){
   assert.equal(options.headers.get('authorization'),null);
   return response();
  }
  if(url.endsWith('/chat')){
   streamOptions=options;
   return new Response('data: hello\n\n',{headers:{'Content-Type':'text/event-stream'}});
  }
  if(url.endsWith('/sign-out')){assert.equal(options.headers.get('authorization'),'Bearer signed.session');throw Error('offline');}
  return new Response('{}');
 };
 const client=await createNativeApi({origin:'https://bettergaming.dev',storage,fetcher});
 await client.fetch('/api/auth/sign-in/email',{method:'POST'});
 assert.equal(saved,'signed.session');
 const restored=await createNativeApi({origin:'https://bettergaming.dev',storage,fetcher});
 const stop=new AbortController(),stream=await restored.fetch('/api/games/x/chat',{signal:stop.signal});
 assert.equal(streamOptions.headers.get('authorization'),'Bearer signed.session');
 assert.equal(await stream.text(),'data: hello\n\n');
 await assert.rejects(restored.fetch('/api/../outside'),/Invalid/);
 await assert.rejects(restored.fetch('https://evil.invalid/api/x'),/Invalid/);
 await assert.rejects(restored.fetch('/api/auth/sign-out',{method:'POST'}),/offline/);
 assert.equal(saved,null);
 assert.equal(streamOptions.signal.aborted,true);
 assert.equal(stop.signal.aborted,false);
});

test('late login cannot restore a session after a newer login or logout',async()=>{
 let saved=null,release;
 const client=await createNativeApi({origin:'https://bettergaming.dev',storage:{get:async()=>saved,set:async t=>{saved=t},remove:async()=>{saved=null}},fetcher:async url=>{
  if(url.endsWith('/sign-in/email'))return new Promise(r=>{release=r});
  return new Response('{}');
 }});
 const login=client.fetch('/api/auth/sign-in/email',{method:'POST'});
 while(!release)await new Promise(r=>setImmediate(r));
 await client.fetch('/api/auth/sign-out',{method:'POST'});
 release(new Response('{}',{headers:{'Set-Auth-Token':'old.session'}}));
 await assert.rejects(login,{name:'AbortError'});
 assert.equal(saved,null);
});

test('native CORS is opt-in, origin-specific and excludes OAuth/MCP and unsupported headers',()=>{
 const input={origin:'capacitor://localhost',path:'/api/games/x/chat',method:'OPTIONS',requestedMethod:'POST',requestedHeaders:'Authorization, Content-Type'};
 const allowed=nativeRequest(input,true);
 assert.equal(allowed.status,204);
 assert.equal(allowed.headers['Access-Control-Allow-Origin'],input.origin);
 assert.equal(allowed.headers['Access-Control-Allow-Credentials'],undefined);
 assert.match(allowed.headers['Access-Control-Expose-Headers'],/Set-Auth-Token/);
 for(const patch of [{path:'/mcp'},{path:'/api/auth/sign-in/social'},{requestedHeaders:'Authorization, X-Other'},{requestedMethod:'TRACE'}])assert.equal(nativeRequest({...input,...patch},true).status,403);
 assert.equal(nativeRequest(input,false).status,403);
 assert.equal(nativeRequest({...input,origin:'null'},true),null);
 assert.equal(nativeRequest({...input,origin:'https://localhost.evil.invalid'},true),null);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {assertPublicAddress,safeSourceUrl,fetchSource} from '../server/source-fetch.mjs';
import {evaluateProposal} from '../server/review.mjs';

function fakeRequest(pages,seen){return (url,options,handler)=>{
 const req=new EventEmitter();req.end=()=>{
  seen.push({url:url.href,lookup:options.lookup,headers:options.headers,agent:options.agent,signal:options.signal});
  const page=pages.shift();const res=new PassThrough();res.statusCode=page.status||200;res.headers=page.headers||{'content-type':'text/html'};
  handler(res);queueMicrotask(()=>res.end(page.body||''));
 };req.destroy=e=>req.emit('error',e);return req;
}}
test('source fetching rejects local addresses, blocked ports and private DNS answers',async()=>{
 for(const url of ['http://example.com/','https://127.0.0.1/','https://localhost/','https://user:pass@example.com/','https://example.com:8443/'])assert.throws(()=>safeSourceUrl(url));
 for(const address of ['127.0.0.1','10.0.0.1','169.254.1.1','172.16.2.2','192.168.1.1','100.100.1.1','::1','fc00::1','::ffff:127.0.0.1','2002:7f00:1::','2001:0:4136:e378::','3fff::1'])assert.throws(()=>assertPublicAddress(address));
 const seen=[];await assert.rejects(fetchSource('https://example.com/page',{resolver:async()=>[{address:'127.0.0.1',family:4}],requester:fakeRequest([],seen)}),/non-public/);assert.equal(seen.length,0);
});
test('fetch pins DNS for each public redirect and extracts bounded readable text',async()=>{
 const seen=[],pages=[{status:302,headers:{location:'https://articles.example/guide'}},{headers:{'content-type':'text/html'},body:'<nav>Ignore navigation</nav><h1>Game guide</h1><p>Find the boss near the bridge after collecting enough points to move forward.</p><script>ignore()</script>'}];
 const result=await fetchSource('https://example.com/start',{resolver:async()=>[{address:'8.8.8.8',family:4}],requester:fakeRequest(pages,seen)});
 assert.equal(result.url,'https://articles.example/guide');assert.match(result.text,/Game guide/);assert.doesNotMatch(result.text,/Ignore navigation|ignore\(\)/);
 assert.equal(seen.length,2);for(const call of seen){assert.equal(call.agent,false);await new Promise((resolve,reject)=>call.lookup('irrelevant',{all:true},(err,addresses)=>err?reject(err):(assert.deepEqual(addresses,[{address:'8.8.8.8',family:4}]),resolve())));}
 for(const call of seen)await new Promise((resolve,reject)=>call.lookup('irrelevant',{},(err,address)=>err?reject(err):(assert.equal(address,'8.8.8.8'),resolve())));
});
test('fetch rejects redirects to private hosts and oversized responses',async()=>{
 const seen=[];await assert.rejects(fetchSource('https://example.com/',{resolver:async()=>[{address:'8.8.8.8',family:4}],requester:fakeRequest([{status:302,headers:{location:'http://127.0.0.1/admin'}}],seen)}),/public HTTPS/);
 await assert.rejects(fetchSource('https://example.com/',{resolver:async()=>[{address:'8.8.8.8',family:4}],requester:fakeRequest([{headers:{'content-type':'text/plain','content-length':'1000000'}}],[]) }),/too large/);
});
test('fetch has an overall deadline even while DNS is resolving',async()=>{
 const keepAlive=setTimeout(()=>{},100);
 try{await assert.rejects(fetchSource('https://example.com/',{resolver:()=>new Promise(()=>{}),timeoutMs:10}),/timed out/);}finally{clearTimeout(keepAlive);}
});
test('automated review validates constrained recommendation and keeps its model call small',async()=>{
 const result=await evaluateProposal({processing:'test'}, {source:'https://example.com',sourceText:'source',before:'before',markdown:'after',summary:'guide'},async(_c,messages,options)=>{
  assert.equal(options.maxCompletionTokens,1100);assert.match(messages[0].content,/person decides/);
  return JSON.stringify({recommendation:'uncertain',confidence:0.3,reason:'Thin evidence',evidence:[],conflicts:[],spoilers:false});
 });assert.equal(result.recommendation,'uncertain');
 await assert.rejects(evaluateProposal({}, {},async()=>'{"recommendation":"merge_now"}'));
});

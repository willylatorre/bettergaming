import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizeSource,searchLive,hubMatches} from '../server/live.mjs';

const options={game:'Example Game',query:'cave map',braveKey:'fixture'};
const json=value=>Response.json(value);
function fixture(responses){
 const calls=[];
 return {calls,fetcher:async(url,options)=>{
  const parsed=new URL(url);assert.equal(parsed.origin,'https://api.search.brave.com');
  assert.equal(options.headers['X-Subscription-Token'],'fixture');
  assert.equal(options.redirect,'error');assert.ok(options.signal);
  calls.push(parsed);const result=responses.shift();assert.ok(result,'Unexpected request');return result;
 }};
}
test('direct web search restricts KnowledgeHub evidence to the approved origin and path',async()=>{
 const {fetcher,calls}=fixture([json({web:{results:[
  {url:'https://guides.example/game/bosses?utm_source=x',title:'Bosses',description:'A useful actual provider excerpt for this guide.'},
  {url:'https://guides.example/other-game',description:'Unrelated'},
  {url:'https://guides.example.evil/game',description:'Fake'},
  {url:'https://guides.example/game%2fother',description:'Ambiguous'},
  {url:'https://guides.example/game/bosses',description:'Duplicate'}
 ]}})]);
 const result=await searchLive({...options,kind:'web',hubs:[{url:'https://guides.example/game/'}],fetcher});
 assert.equal(calls.length,1);assert.equal(calls[0].pathname,'/res/v1/web/search');
 assert.match(calls[0].searchParams.get('q'),/site:guides.example/);
 assert.equal(result.sources.length,1);assert.equal(result.sources[0].url,'https://guides.example/game/bosses');
 assert.equal(result.evidence.length,1);assert.match(result.summary,/actual provider excerpt/);
 for(const url of ['https://localhost/','https://127.0.0.1/','https://[::1]/','https://intranet.local/','https://example.com:8443/','https://example.com./','javascript:alert(1)','https://a:b@example.com/'])assert.equal(normalizeSource({url},'web'),null);
 for(const url of ['https://guides.example/game2','http://guides.example/game/guide','https://guides.example/game/..%2fother','https://guides.example/game/..%255cother'])assert.equal(hubMatches('https://guides.example/game/',url),false);
});
test('media search only renders trusted image previews and actual YouTube videos; fallback stays on Brave',async()=>{
 const imageFixture=fixture([json({results:[{url:'https://example.com/map',title:'Map',thumbnail:{src:'https://imgs.search.brave.com/cave'}},{url:'https://example.com/evil',thumbnail:{src:'https://evil.example/map'}}]})]);
 const image=await searchLive({...options,kind:'image',fetcher:imageFixture.fetcher});
 assert.equal(imageFixture.calls[0].pathname,'/res/v1/images/search');assert.equal(image.sources.length,1);assert.equal(image.sources[0].thumbnail,'https://imgs.search.brave.com/cave');
 const fallback=fixture([json({results:[]}),json({web:{results:[{url:'https://example.com/map',description:'A useful source page for mapping this cave.'}]}})]);
 const map=await searchLive({...options,kind:'image',fetcher:fallback.fetcher});
 assert.equal(map.sources[0].kind,'web');assert.equal(map.sources[0].thumbnail,null);assert.match(map.warning,/Image previews unavailable/);
 const videoFixture=fixture([new Response('',{status:403}),json({videos:{results:[{url:'https://www.youtube.com/watch?v=abc',title:'Guide'},{url:'https://youtube.com/channel/abc'},{url:'https://youtube.com.evil.example/watch?v=abc'}]}})]);
 const video=await searchLive({...options,kind:'video',fetcher:videoFixture.fetcher});
 assert.deepEqual(videoFixture.calls.map(c=>c.pathname),['/res/v1/videos/search','/res/v1/web/search']);assert.equal(video.sources.length,1);assert.equal(video.sources[0].kind,'video');
 const missing=await searchLive({...options,kind:'web',braveKey:'',fetcher:()=>assert.fail('No request without a key')});assert.match(missing.warning,/not configured/);
 const rate=fixture([new Response('',{status:429})]);const failed=await searchLive({...options,kind:'video',fetcher:rate.fetcher});assert.equal(rate.calls.length,1);assert.deepEqual(failed.sources,[]);
});

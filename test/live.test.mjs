import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizeSource,extractCitations,searchLive,hubMatches} from '../server/live.mjs';
import {rankDocuments} from '../server/knowledge.mjs';
test('live sources accept HTTPS links, normalize tracking and restrict thumbnails',()=>{
 assert.equal(normalizeSource({url:'javascript:alert(1)'},'web'),null);
 assert.equal(normalizeSource({url:'https://a:b@example.com/'},'web'),null);
 const s=normalizeSource({url:'https://example.com/map?utm_source=x&area=3#top',title:'Map',thumbnail:'https://evil.example/map'},'image');
 assert.equal(s.url,'https://example.com/map?area=3#top');assert.equal(s.thumbnail,null);
 assert.equal(normalizeSource({url:'https://example.com',thumbnail:'https://imgs.search.brave.com/abc'},'image').thumbnail,'https://imgs.search.brave.com/abc');
});
test('only provider citations become source cards; video results must be actual YouTube videos',()=>{
 const message={content:'https://fake.example',annotations:[{type:'url_citation',urlCitation:{url:'https://www.youtube.com/watch?v=abc',title:'Guide'}},{type:'web_search_citation',webSearchCitation:{url:'https://youtube.com/channel/abc',title:'Channel'}},{type:'url_citation',urlCitation:{url:'https://youtube.com.evil.example/watch?v=abc',title:'Fake'}}]};
 const sources=extractCitations(message,'video');assert.equal(sources.length,1);assert.equal(sources[0].title,'Guide');
});
test('image fallback returns sourced page links rather than invented thumbnails',async()=>{
 const requests=[];const result=await searchLive({router:{chat:{send:async r=>{requests.push(r);return {choices:[{message:{content:'A map page',annotations:[{type:'url_citation',urlCitation:{url:'https://example.com/map',title:'Map'}}]}}]};}}},model:'vendor/model',game:'Example Game',query:'map of caves',kind:'image',braveKey:''});
 assert.equal(result.sources[0].kind,'web');assert.equal(result.sources[0].thumbnail,null);assert.match(result.warning,/image/i);assert.equal(requests[0].chatRequest.tools[0].type,'openrouter:web_search');
});
test('unrelated documents are not returned as evidence',()=>assert.deepEqual(rankDocuments([{path:'bosses/dragon.md',markdown:'The dragon is strong.'}],'Where is Firion?'),[]));
test('Brave image results use provider thumbnails and retain the actual source page',async()=>{
 const result=await searchLive({router:null,model:'vendor/model',game:'Example Game',query:'cave map',kind:'image',braveKey:'fixture',fetcher:async(url,options)=>{
  assert.equal(new URL(url).hostname,'api.search.brave.com');assert.equal(new URL(url).searchParams.get('q'),'Example Game cave map');assert.equal(options.headers['X-Subscription-Token'],'fixture');
  return new Response(JSON.stringify({results:[{url:'https://example.com/map',title:'Cave map',thumbnail:{src:'https://imgs.search.brave.com/cave'}}]}));
 }});
 assert.equal(result.sources[0].kind,'image');assert.equal(result.sources[0].thumbnail,'https://imgs.search.brave.com/cave');assert.equal(result.sources[0].url,'https://example.com/map');
});

test('hub URLs reject local, alternate-port and ambiguous path matches',()=>{
 for(const url of ['https://localhost/','https://127.0.0.1/','https://[::1]/','https://intranet.local/','https://example.com:8443/','https://example.com./'])assert.equal(normalizeSource({url},'web'),null);
 assert.equal(hubMatches('https://guides.example/game/','https://guides.example/game/guide'),true);
 for(const u of ['http://guides.example/game/guide','https://guides.example:8443/game/guide','https://guides.example/game%2fother','https://guides.example/game/..%2fother','https://guides.example/game/..%255cother'])assert.equal(hubMatches('https://guides.example/game/',u),false);
});

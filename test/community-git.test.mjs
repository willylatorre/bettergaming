import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';
import {loadSnapshot,contentHash,parseGameManifest,syncGameManifest,syncCommunityGit,communityGitRepo} from '../server/community-git.mjs';
import {publicationGameManifest} from '../server/community.mjs';
import {publishApproved} from '../server/community-publication.mjs';
const exec=promisify(execFile);
test('local Git snapshot preserves exact Markdown, independent revision history, and section indexing',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'bg-knowledge-'));try{
  const git=async args=>(await exec('git',args,{cwd:dir})).stdout;
  await git(['init','-q']);await git(['config','user.email','fixture@example.test']);await git(['config','user.name','Fixture']);
  const game=join(dir,'games','demo');await mkdir(game,{recursive:true});await writeFile(join(game,'game.json'),JSON.stringify({title:'Demo',genre:'RPG',description:'Fixture'}));
  const first='# Guide\nOld\n',second='# Guide\n## Secret boss\nFind the crystal.\n';await writeFile(join(game,'index.md'),first);await git(['add','.']);await git(['commit','-qm','Initial']);
  const old=(await git(['rev-parse','HEAD'])).trim();await writeFile(join(game,'links.json'),JSON.stringify({version:1,knowledgeHubs:[],sources:[{url:'https://example.org/guide',title:'Guide',kind:'web'}]}));await git(['add','games/demo/links.json']);await writeFile(join(game,'index.md'),second);await git(['commit','-qam','Update']);const head=(await git(['rev-parse','HEAD'])).trim();
  const snapshot=await loadSnapshot(head,git),doc=snapshot.documents.get('demo').get('index.md');assert.equal(doc.markdown,second);assert.equal(doc.revision,2);assert.equal(doc.sha256,contentHash(second));assert.ok(doc.sections.some(s=>s.heading==='Guide > Secret boss'));assert.equal(snapshot.histories.get('games/demo/index.md')[1].commit,old);
  assert.equal(snapshot.links.get('demo').data.sources[0].title,'Guide');assert.equal(snapshot.links.get('demo').data.knowledgeHubs.length,0);
  const previous=await loadSnapshot(old,git);assert.equal(previous.documents.get('demo').get('index.md').markdown,first);assert.equal(previous.links.has('demo'),false);
  await git(['rm','games/demo/links.json']);await git(['commit','-qm','Remove manifest']);await assert.rejects(loadSnapshot((await git(['rev-parse','HEAD'])).trim(),git),/Keep links.json/);
 }finally{await rm(dir,{recursive:true,force:true});}
});
const sha=c=>c.repeat(40),base=sha('a'),head=sha('b'),blob=sha('c'),oldBlob=sha('d');
const id='00000000-0000-4000-8000-000000000001',branch='bettergaming-'+id,target='games/demo/guide.md',before='# Old\n',after='# New\n';
const settings={repo:'willylatorre/bettergaming-knowledge',base:'main',token:'fixture'};
const row={id,kind:'job',game_id:'demo',path:'guide.md',base_hash:contentHash(before),markdown:after,reviewer_id:'private-id',raw_transcript:'do not send'};
function fixture({target='games/demo/guide.md',before='# Old\n',after='# New\n'}={}){let baseSha=base,branchSha=null,pr=null,race=false;const writes=[];const f=(markdown,sha)=>({type:'file',encoding:'base64',content:Buffer.from(markdown).toString('base64'),sha});const api=async(method,path,data)=>{
 if(method!=='GET')writes.push({method,path,data});if(path==='')return {private:false};if(path.startsWith('/pulls?'))return pr?[pr]:[];if(path==='/pulls/7')return pr;
 if(path==='/git/ref/heads/main')return {object:{sha:baseSha}};if(path==='/git/ref/heads/'+branch)return branchSha?{object:{sha:branchSha}}:null;
 if(path==='/git/refs'&&method==='POST'){branchSha=data.sha;return {};}
 if(path==='/git/refs/heads/main'&&method==='PATCH'){assert.equal(data.force,false);if(race)throw Object.assign(Error('race'),{httpStatus:422});baseSha=data.sha;pr={...pr,merged:true,state:'closed'};return {};}
 if(path==='/contents/'+target&&method==='PUT'){branchSha=head;return {commit:{sha:head}};}
 if(path.startsWith('/contents/'+target+'?ref='))return path.endsWith(head)?f(after,blob):f(before,oldBlob);
 if(path==='/git/commits/'+head)return {parents:[{sha:base}]};if(path==='/compare/'+base+'...'+head)return {status:'ahead',total_commits:1,files:[{filename:target,status:'modified',sha:blob}]};if(path.startsWith('/compare/'))return {status:'identical'};
 if(path==='/pulls'&&method==='POST'){pr={number:7,state:'open',merged:false,head:{ref:branch,sha:head,repo:{full_name:settings.repo}},base:{ref:'main',repo:{full_name:settings.repo}}};return pr;}throw Error('Unexpected API call '+method+' '+path);
 };return {api,writes,race:()=>race=true};}
test('approved publication creates one exact public PR, resumes after merge and fails closed on stale base or concurrent ref update',async()=>{
 const f=fixture(),checkpoints=[];const result=await publishApproved(row,settings,f.api,async v=>checkpoints.push(v));assert.equal(result.pr_number,7);assert.equal(f.writes.length,4);assert.equal(Buffer.from(f.writes[1].data.content,'base64').toString(),after);assert.doesNotMatch(JSON.stringify(f.writes),/private-id|do not send/);assert.equal(checkpoints.at(-1).merge_started,true);
 await publishApproved({...row,pr_number:7,head_sha:head,merge_started:true},settings,f.api);assert.equal(f.writes.length,4);
 const stale=fixture();await assert.rejects(publishApproved({...row,base_hash:'bad'},settings,stale.api),/base changed/);assert.equal(stale.writes.length,0);
 const race=fixture();race.race();await assert.rejects(publishApproved(row,settings,race.api),/branch protection/);assert.equal(race.writes.at(-1).data.force,false);
});

// Metadata moved to Git without deleting local/private data or reviving removed hubs.
test('public manifest defaults validate URLs and seed only visible community games without replacing user metadata',async()=>{
 const game=parseGameManifest('demo',{title:'Demo',genre:'RPG',description:'Fixture',logo:'https://example.org/logo.png',knowledgeHubs:[{title:'Wiki',url:'https://example.org/wiki'}]});
 assert.equal(game.releaseDate,undefined);assert.equal(game.logo,'https://example.org/logo.png');assert.deepEqual(game.knowledgeHubs,[{title:'Wiki',url:'https://example.org/wiki'}]);
 assert.throws(()=>parseGameManifest('demo',{...game,logo:'file:///private'}),/Invalid public game logo/);
 assert.throws(()=>parseGameManifest('demo',{...game,knowledgeHubs:[{title:'Private',url:'https://user:password@example.org/'}]}),/Invalid public KnowledgeHub/);
 const calls=[];await syncGameManifest(async(sql,params)=>{calls.push({sql,params});return {rowCount:1};},game);
 assert.match(calls[0].sql,/games.scope='community' AND games.publication='published'/);assert.match(calls[0].sql,/WHEN games.logo LIKE 'data:image\/%' THEN games.logo ELSE EXCLUDED.logo/);
 assert.equal(calls[0].params[5],null);assert.match(calls[0].sql,/release_date=COALESCE\(EXCLUDED.release_date,games.release_date\)/);
 assert.match(calls[1].sql,/NOT EXISTS\(SELECT 1 FROM knowledge_hub_removals/);assert.match(calls[1].sql,/ON CONFLICT DO NOTHING/);
 calls.length=0;await syncGameManifest(async(sql,params)=>{calls.push({sql,params});return {rowCount:0};},game);assert.equal(calls.length,1,'local game collision must not seed links');
});

test('approved public game date round-trips through the manifest and preserves omitted dates',async()=>{
 const payload={title:'Demo',genre:'RPG',description:'Fixture',releaseDate:'2024-02-29',owner_id:'private',notes:'private notes'};
 const markdown=JSON.stringify(publicationGameManifest(payload));
 assert.deepEqual(JSON.parse(markdown),{title:'Demo',genre:'RPG',description:'Fixture',releaseDate:'2024-02-29'});
 const game=parseGameManifest('demo',JSON.parse(markdown));
 assert.equal(game.releaseDate,'2024-02-29');
 assert.throws(()=>parseGameManifest('demo',{...JSON.parse(markdown),releaseDate:'2024-02-30'}));
 assert.throws(()=>parseGameManifest('demo',{...JSON.parse(markdown),releaseDate:'2024-2-9'}));
 const calls=[];await syncGameManifest(async(sql,params)=>{calls.push({sql,params});return {rowCount:1};},game);
 assert.equal(calls[0].params[5],'2024-02-29');
 assert.match(calls[0].sql,/release_date=COALESCE\(EXCLUDED.release_date,games.release_date\)/);
 assert.deepEqual(publicationGameManifest({...payload,releaseDate:undefined}),{title:'Demo',genre:'RPG',description:'Fixture'});
});

test('approved bookmark uses the same exact-file public PR and conflict protections',async()=>{
 const before=JSON.stringify({version:1,knowledgeHubs:[],sources:[]}),after=JSON.stringify({version:1,knowledgeHubs:[{url:'https://example.org/wiki',title:'Wiki'}],sources:[]});
 const f=fixture({target:'games/demo/links.json',before,after});
 const updated={...row,path:'links.json',base_hash:contentHash(before),markdown:after};
 const result=await publishApproved(updated,settings,f.api);
 assert.equal(result.pr_number,7);
 assert.equal(f.writes[1].path,'/contents/games/demo/links.json');
 assert.equal(Buffer.from(f.writes[1].data.content,'base64').toString(),after);
 assert.doesNotMatch(JSON.stringify(f.writes),/private-id|do not send/);
});

test('chat uses synchronized Git hubs, treats removal as authoritative, and scopes legacy/private fallback',async t=>{
 const root=await mkdtemp(join(tmpdir(),'bg-chat-hubs-'));
 const checkout=join(root,'checkout');await mkdir(checkout);
 const restore={};
 for(const [key,value] of Object.entries({KNOWLEDGE_GIT_ENABLED:'true',KNOWLEDGE_GIT_DIR:root,BRAVE_SEARCH_API_KEY:'fixture',MEMORY_VECTOR_ENABLED:'false'})){
  restore[key]=process.env[key];process.env[key]=value;
 }
 t.after(async()=>{for(const [key,value] of Object.entries(restore)){if(value===undefined)delete process.env[key];else process.env[key]=value;}await rm(root,{recursive:true,force:true});});
 const git=async args=>(await exec('git',args,{cwd:checkout})).stdout;
 await git(['init','-q']);await git(['config','user.email','fixture@example.test']);await git(['config','user.name','Fixture']);await git(['remote','add','origin','https://github.com/'+communityGitRepo+'.git']);
 const directory=join(checkout,'games','demo');await mkdir(directory,{recursive:true});
 await writeFile(join(directory,'game.json'),JSON.stringify({title:'Demo',genre:'RPG',description:'Fixture'}));
 const approved=Array.from({length:12},(_,i)=>({url:'https://approved'+i+'.example.org/game',title:'Approved '+i}));
 const legacy=[{url:'https://legacy.example.org/game',title:'Legacy'}];
 async function sync(hubs){
  if(hubs!==null)await writeFile(join(directory,'links.json'),JSON.stringify({version:1,knowledgeHubs:hubs,sources:[]}));
  await git(['add','.']);await git(['commit','-qm','Sync fixture']);
  await git(['update-ref','refs/remotes/origin/main',(await git(['rev-parse','HEAD'])).trim()]);
  await syncCommunityGit(fn=>fn(async()=>({rowCount:1})),{fetchRemote:false});
 }
 const {loadChatContext}=await import('../server/memory-items.mjs');
 const {chat}=await import('../server/model.mjs');
 const {OpenRouter,HTTPClient}=await import('@openrouter/sdk');
 const {McpServer}=await import('@modelcontextprotocol/sdk/server/mcp.js');
 const {z}=await import('zod');
 let searches=[],expected=[];
 t.mock.method(globalThis,'fetch',async url=>{
  const target=new URL(url);assert.equal(target.origin,'https://api.search.brave.com');searches.push(target.searchParams.get('q'));
  const source=expected[0]?.url||'https://broad.example.org/game';
  return Response.json({web:{results:[{url:source+'/boss',title:'Boss guide',description:'A useful actual provider excerpt about the boss.'}]}});
 });
 async function verify({scope='community',publication='published',hubs}){
  expected=hubs;searches=[];let reads=0;
  const context=await loadChatContext('player','demo','Find a boss guide',async(statement,args)=>{
   reads++;assert.equal(args[0],'player');assert.equal(args[1],'demo');
   return {rows:[{scope,publication,progress:'',history:[{role:'user',content:'Find a boss guide'}],items:[],hubs:legacy}]};
  });
  assert.equal(reads,1);assert.deepEqual(context.hubs,hubs);
  const server=new McpServer({name:'fixture',version:'1'});
  server.registerTool('search_knowledge',{inputSchema:{game:z.string(),query:z.string()}},async()=>({content:[]}));
  let turn=0;
  const router=new OpenRouter({apiKey:'fixture',retryConfig:{strategy:'none'},httpClient:new HTTPClient({fetcher:async()=>{
   const call=++turn===1,final='A sourced answer.';
   const item=call?{type:'function_call',id:'fc_1',call_id:'call_1',name:'search_live',arguments:'{"query":"boss guide","kind":"web"}',status:'completed'}:{type:'message',id:'msg_1',role:'assistant',status:'completed',content:[{type:'output_text',text:final,annotations:[]}]};
   const response={id:'resp_'+turn,object:'response',created_at:1,completed_at:2,status:'completed',error:null,incomplete_details:null,instructions:null,model:'vendor/test',output:[item],metadata:{},max_output_tokens:3500,parallel_tool_calls:true,temperature:null,top_p:null,frequency_penalty:null,presence_penalty:null,tool_choice:'auto',tools:[],usage:{input_tokens:10,input_tokens_details:{cached_tokens:0},output_tokens:5,output_tokens_details:{reasoning_tokens:0},total_tokens:15,cost:0}};
   const events=[{type:'response.created',response:{...response,status:'in_progress',output:[]}},{type:'response.output_item.added',output_index:0,item:{...item,status:'in_progress'}},...(!call?[{type:'response.output_text.delta',item_id:'msg_1',output_index:0,content_index:0,delta:final,logprobs:[]}]:[]),{type:'response.output_item.done',output_index:0,item},{type:'response.completed',response}];
   return new Response(events.map((event,i)=>'data: '+JSON.stringify({...event,sequence_number:i})+'\n\n').join('')+'data: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
  }})});
  const answer=await chat({c:{chat:'vendor/test',key:'fixture'},game:'demo',playerId:'player',...context,emit:()=>{},router,knowledgeServer:server});
  assert.equal(turn,2);assert.equal(searches.length,1);assert.equal(answer.liveSources.length,1);
  if(hubs.length)assert.ok(searches[0].includes('site:'+new URL(hubs[0].url).hostname));
  else assert.doesNotMatch(searches[0],/site:/);
  if(hubs!==legacy)assert.doesNotMatch(searches[0],/legacy\.example\.org/);
 }
 await sync(null);await verify({hubs:legacy});
 await sync(approved);await verify({hubs:approved.slice(0,10)});
 await verify({scope:'local',hubs:legacy});await verify({publication:'pending',hubs:legacy});
 await sync([]);await verify({hubs:[]});
});

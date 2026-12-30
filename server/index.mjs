import {answerContext} from './ui.mjs';
import {transcriptFetchOrigin} from './youtube.mjs';
import { createServer } from 'node:http';
import {traceRequest,markPerf} from './performance.mjs';
import { pipeUIMessageStreamToResponse } from 'ai';
import { createChatStream } from './chat-stream.mjs';
import { readFile,stat } from 'node:fs/promises';
import { resolve,extname,sep } from 'node:path';
import { z } from 'zod';
import { query,init,memory,enqueue,ensurePlayerGame } from './store.mjs';
import { initAuth,getPlayer,authNodeHandler,mcpNodeHandler,googleEnabled,nativeEmailEnabled } from './auth.mjs';
import { config,chat,listModels } from './model.mjs';
import { gameIdSchema,documentPathSchema } from './knowledge.mjs';
import { workerTick } from './jobs.mjs';
import {safeSourceUrl} from './source-fetch.mjs';
import {extractTextFromFile} from './extract.mjs';
import {lookupGames} from './game-lookup.mjs';
import {communityExport} from './community-export.mjs';
import {listRevisions,readRevision,restoreRevision} from './revisions.mjs';
import {retryIngestionJob} from './job-limits.mjs';
import {validateTranscriptionHeaders,reserveTranscription,releaseTranscription} from './transcription-limits.mjs';
import {youtubeJobs} from './youtube-jobs.mjs';
import {entitlementStatus,requireEntitlement,reserveChat,deploymentMode} from './entitlements.mjs';
import {createApiKey,listApiKeys,revokeApiKey} from './api-keys.mjs';
import {clientAddress,networkBucket,enforceRate,cleanRateLimits,reserveChatLease,releaseChatLease} from './rate-limits.mjs';
import {MEMORY_KINDS,MAX_MEMORY_CONTENT,MAX_MEMORY_EVIDENCE,listMemoryItems,storedMemoryContext,addManualMemoryItem,editManualMemoryItem,deleteManualMemoryItem,saveLegacyMemory,clearPlayerMemory,contextualChatHistory} from './memory-items.mjs';
import {createGame,getVisibleGame,visibleGames,publicGames,gameFields,logoSchema,linkSchema,submitLink,requestHubRemoval,reviewContribution,submitDirectEdit,transaction,submitProposal,listProposals,readProposal,voteProposal,reviewProposal} from './community.mjs';
const port=Number(process.env.PORT||3000), origin=process.env.APP_ORIGIN||'http://localhost:3000', secure=origin.startsWith('https:');
if(!process.env.DATABASE_URL)throw Error('DATABASE_URL is required');
if(!process.env.APP_SECRET || process.env.APP_SECRET.length<32)throw Error('APP_SECRET must have at least 32 characters');
await init();
await initAuth();
const interval=setInterval(()=>void workerTick(),1500);interval.unref();
const rateCleanup=setInterval(()=>void cleanRateLimits().catch(()=>console.warn('Rate limit cleanup failed')),15*60*1000);rateCleanup.unref();
const json=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
async function body(req){const chunks=[];let total=0;for await(const c of req){total+=c.length;if(total>1500000)throw Object.assign(Error('Request too large'),{status:413});chunks.push(c);}try{return JSON.parse(Buffer.concat(chunks).toString()||'{}');}catch{throw Object.assign(Error('Invalid JSON'),{status:400});}}
const safeModel=z.string().regex(/^[a-z0-9._-]+\/[a-zA-Z0-9._:-]+$/).max(120);
const proposalInput=z.discriminatedUnion('kind',[
 z.object({kind:z.literal('edit'),path:documentPathSchema,markdown:z.string().min(1).max(120000).refine(value=>value.trim().length>0,{message:'Document text cannot be empty.'}),summary:z.string().trim().max(1000).optional().default(''),source:z.string().trim().max(2000).optional().default(''),baseRevision:z.number().int().min(1).max(2147483647),licenseGranted:z.boolean()}),
 z.object({kind:z.literal('note'),path:documentPathSchema,note:z.string().trim().min(1).max(4000),quotedText:z.string().trim().max(1000).optional().default(''),source:z.string().trim().max(2000).optional().default(''),licenseGranted:z.boolean()}),
 z.object({kind:z.literal('report'),path:documentPathSchema,reason:z.enum(['inaccurate','outdated','unverified','broken_source','other']),note:z.string().trim().min(1).max(4000),quotedText:z.string().trim().max(1000).optional().default(''),source:z.string().trim().max(2000).optional().default('')}),
]);
const activeChats=new Set();
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'};
async function staticFile(req,res,path){const root=resolve('dist');const abs=resolve(root,'.'+path);if(abs!==root&&!abs.startsWith(root+sep))return json(res,403,{error:'Forbidden'});let file=abs;try{if(!(await stat(file)).isFile())file=resolve(root,'index.html');}catch{file=resolve(root,'index.html');}try{const data=await readFile(file);res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Cache-Control':file.includes('/assets/')?'public, max-age=31536000, immutable':'no-cache'});res.end(data);}catch{json(res,503,{error:'Run npm run build first.'});}}
const server=createServer((req,res)=>traceRequest(req,res,async()=>{
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://imgs.search.brave.com https://www.jp.square-enix.com; connect-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'self'");
 if(secure)res.setHeader('Strict-Transport-Security','max-age=31536000');
 res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
 try{
 const path=new URL(req.url,'http://localhost').pathname,method=req.method;
 const bucket=networkBucket(path,method);
 if(bucket)await enforceRate(bucket,clientAddress(req));
 if(path==='/api/public/auth-config'&&method==='GET')return json(res,200,{googleEnabled,nativeEmailEnabled});
 if(path==='/health'){return json(res,200,{ok:true});}
 if(path==='/mcp')return mcpNodeHandler(req,res);
 if(path.startsWith('/api/auth/')||path.startsWith('/.well-known/')){
  if(path.includes('/sign-up')||path.includes('/change-email')||path.includes('/delete-user'))return json(res,403,{error:'Registration and account management are disabled.'});
  return authNodeHandler(req,res);
 }
 if(!path.startsWith('/api/'))return staticFile(req,res,path);
 if(method!=='GET' && req.headers.origin && req.headers.origin!==origin && !(process.env.NODE_ENV!=='production'&&req.headers.origin==='http://localhost:5173'))return json(res,403,{error:'Origin not allowed'});
 if(path==='/api/community/games'&&method==='GET')return json(res,200,(await query('SELECT '+gameFields+', (SELECT count(*)::int FROM documents d WHERE d.game_id=g.id) AS document_count FROM games g WHERE '+publicGames+' ORDER BY g.release_date DESC NULLS LAST,g.title')).rows);
 const exportGame=path.match(/^\/api\/community\/games\/([a-z0-9-]+)\/export$/);
 if(exportGame&&method==='GET'){
  const snapshot=await communityExport(exportGame[1]);if(!snapshot)return json(res,404,{error:'Game not found'});
  res.setHeader('Content-Disposition','attachment; filename="bettergaming-'+snapshot.game.id+'.json"');
  return json(res,200,snapshot);
 }
 const publicDocument=path.match(/^\/api\/community\/games\/([a-z0-9-]+)\/documents$/);
 if(publicDocument&&method==='GET'){
  const id=publicDocument[1];let visible=(await query('SELECT 1 FROM games g WHERE g.id=$1 AND '+publicGames,[id])).rows[0];
  if(!visible){const viewer=await getPlayer(req).catch(()=>null);if(viewer)visible=(await query("SELECT 1 FROM games g WHERE g.id=$1 AND g.owner_id=$2 AND g.scope='community' AND g.publication='pending'",[id,viewer.id])).rows[0];}
  if(!visible)return json(res,404,{error:'Game not found'});
  const docPath=documentPathSchema.parse(new URL(req.url,'http://localhost').searchParams.get('path'));
  const doc=(await query('SELECT path,markdown,revision,updated_at,license FROM documents WHERE game_id=$1 AND path=$2',[id,docPath])).rows[0];
  return doc?json(res,200,doc):json(res,404,{error:'Document not found'});
 }
 const publicGame=path.match(/^\/api\/community\/games\/([a-z0-9-]+)$/);
 if(publicGame&&method==='GET'){
  const id=publicGame[1];let game=(await query('SELECT '+gameFields+' FROM games g WHERE g.id=$1 AND '+publicGames,[id])).rows[0],preview=null;
  if(!game){
   const viewer=await getPlayer(req).catch(()=>null);
   if(viewer){game=(await query('SELECT '+gameFields+" FROM games g WHERE g.id=$1 AND g.owner_id=$2 AND g.scope='community' AND g.publication='pending'",[id,viewer.id])).rows[0];if(game)preview='pending';}
  }
  if(!game)return json(res,404,{error:'Game not found'});
  return json(res,200,{game,preview,documents:(await query('SELECT path,revision,updated_at,license FROM documents WHERE game_id=$1 ORDER BY path',[id])).rows,hubs:(await query('SELECT url,title FROM knowledge_hubs WHERE game_id=$1 ORDER BY title',[id])).rows,sources:(await query('SELECT title,url,kind FROM knowledge_sources WHERE game_id=$1 ORDER BY title',[id])).rows});
 }
 if(path==='/api/community/submissions'&&method==='GET'){
  const params=new URL(req.url,'http://localhost').searchParams,rawGame=params.get('game'),viewer=await getPlayer(req).catch(()=>null);
  return json(res,200,await listProposals({gameId:rawGame?gameIdSchema.parse(rawGame):null,viewerId:viewer?.id||null,includeAll:viewer?.admin===true&&params.get('all')==='1',summaryOnly:params.get('summary')==='1'}));
 }
 const publicProposal=path.match(/^\/api\/community\/submissions\/([a-f0-9-]{36})$/);
 if(publicProposal&&method==='GET')return json(res,200,await readProposal(publicProposal[1],await getPlayer(req).catch(()=>null)));
 const p=await getPlayer(req);if(!p)return json(res,401,{error:'Sign in required'});markPerf('authenticated');
 await enforceRate(method==='GET'?'accountRead':'accountWrite',p.id);
 if(path==='/api/me'&&method==='GET'){const c=config(p),hosted=deploymentMode()==='hosted';return json(res,200,{email:p.email,username:p.username,admin:p.admin,googleEnabled,mode:deploymentMode(),modelsManagedByServer:hosted,chatModel:c.chat,processingModel:c.processing});}
 if(path==='/api/entitlements'&&method==='GET')return json(res,200,await entitlementStatus(p));
 if(path==='/api/api-keys'&&method==='GET')return json(res,200,await listApiKeys(p.id));
 if(path==='/api/api-keys'&&method==='POST'){const i=z.object({name:z.string().trim().min(1).max(80)}).parse(await body(req));return json(res,201,await createApiKey(p.id,i.name));}
 const ownApiKey=path.match(/^\/api\/api-keys\/([a-f0-9-]{36})\/revoke$/);
 if(ownApiKey&&method==='POST')return json(res,200,await revokeApiKey(p.id,ownApiKey[1]));
 if(path==='/api/models'&&method==='GET')return json(res,200,await listModels());
 if(path==='/api/settings'&&method==='POST'){
  if(deploymentMode()==='hosted')return json(res,403,{error:'Model settings are managed by the server.'});
  const i=z.object({chatModel:safeModel,processingModel:safeModel}).parse(await body(req));await query('UPDATE players SET chat_model=$1,processing_model=$2 WHERE id=$3',[i.chatModel,i.processingModel,p.id]);return json(res,200,{ok:true});
 }
 if(path==='/api/games'&&method==='GET')return json(res,200,(await query("SELECT "+gameFields+",COALESCE(pg.progress,'') AS progress,(pg.player_id IS NOT NULL) AS in_library FROM games g LEFT JOIN player_games pg ON g.id=pg.game_id AND pg.player_id=$1 WHERE "+visibleGames+" ORDER BY title",[p.id])).rows);
 if(path==='/api/games'&&method==='POST'){
  const i=z.object({id:gameIdSchema,title:z.string().trim().min(1).max(120),genre:z.string().max(120),description:z.string().max(500),scope:z.enum(['local','community']),logo:logoSchema.optional(),releaseDate:z.iso.date().optional()}).parse(await body(req));
  const created=await createGame(p.id,i);
  if(p.admin&&i.scope==='community'&&created.status==='review'){
   const job=(await query("SELECT id FROM jobs WHERE game_id=$1 AND kind='game' AND status='review' ORDER BY created_at DESC LIMIT 1",[created.id])).rows[0];
   if(job){await reviewContribution(job.id,p.id,'approve');created.status='published';}
  }
  return json(res,201,created);
 }
 const proposalRoute=path.match(/^\/api\/community\/games\/([a-z0-9-]+)\/proposals$/);
 if(proposalRoute&&method==='POST'){
  const input=proposalInput.parse(await body(req));
  if(input.source)safeSourceUrl(input.source);
  const result=await submitProposal(p.id,gameIdSchema.parse(proposalRoute[1]),input);
  return json(res,result.duplicate?200:201,result);
 }
 const proposalVote=path.match(/^\/api\/proposals\/([a-f0-9-]{36})\/vote$/);
 if(proposalVote&&method==='POST'){
  const {value}=z.object({value:z.union([z.literal(-1),z.literal(0),z.literal(1)])}).parse(await body(req));
  return json(res,200,await voteProposal(p.id,proposalVote[1],value));
 }
 const libraryRoute=path.match(/^\/api\/games\/([a-z0-9-]+)\/library$/);
 if(libraryRoute&&method==='POST'){
  const game=await getVisibleGame(gameIdSchema.parse(libraryRoute[1]),p.id);
  if(!game||game.scope!=='community'||game.publication!=='published')return json(res,404,{error:'Game not found'});
  await ensurePlayerGame(p.id,game.id);return json(res,200,{ok:true});
 }
 const historyRoute=path.match(/^\/api\/games\/([a-z0-9-]+)\/revisions$/);
 if(historyRoute){
  const game=gameIdSchema.parse(historyRoute[1]);
  const revisionNumber=z.coerce.number().int().min(1).max(2147483647);
  if(method==='GET'){
   const params=new URL(req.url,'http://localhost').searchParams,doc=documentPathSchema.parse(params.get('path'));
   if(params.has('revision'))return json(res,200,await readRevision(game,doc,revisionNumber.parse(params.get('revision')),p));
   const before=params.has('before')?revisionNumber.parse(params.get('before')):undefined;
   return json(res,200,await listRevisions(game,doc,p,{before}));
  }
  if(method==='POST'){
   const input=z.object({path:documentPathSchema,revision:z.number().int().positive().max(2147483647),expectedRevision:z.number().int().positive().max(2147483646),reason:z.string().trim().min(5).max(500)}).parse(await body(req));
   return json(res,200,await restoreRevision(game,input.path,p,input));
  }
 }
 const hubRemoval=path.match(/^\/api\/games\/([a-z0-9-]+)\/hubs\/remove$/);
 if(hubRemoval&&method==='POST'){
  const {id}=z.object({id:z.uuid()}).parse(await body(req));
  return json(res,202,await requestHubRemoval(p.id,gameIdSchema.parse(hubRemoval[1]),id));
 }
 const clearMemoryRoute=path.match(/^\/api\/games\/([a-z0-9-]+)\/memory\/clear$/);
 if(clearMemoryRoute&&method==='POST'){
  const game=gameIdSchema.parse(clearMemoryRoute[1]),record=await getVisibleGame(game,p.id);if(!record)return json(res,404,{error:'Game not found'});
  z.object({confirm:z.literal(true)}).parse(await body(req));await ensurePlayerGame(p.id,game);
  return json(res,200,await clearPlayerMemory(p.id,game));
 }
 const memoryItemsRoute=path.match(/^\/api\/games\/([a-z0-9-]+)\/memory\/items(?:\/([a-f0-9-]{36}))?$/);
 if(memoryItemsRoute){
  const game=gameIdSchema.parse(memoryItemsRoute[1]),itemId=memoryItemsRoute[2],gameRecord=await getVisibleGame(game,p.id);if(!gameRecord)return json(res,404,{error:'Game not found'});await ensurePlayerGame(p.id,game);
  if(!itemId&&method==='GET')return json(res,200,await listMemoryItems(p.id,game));
  if(!itemId&&method==='POST'){
   const input=z.object({kind:z.enum(MEMORY_KINDS),content:z.string().trim().min(1).max(MAX_MEMORY_CONTENT),evidence:z.string().trim().max(MAX_MEMORY_EVIDENCE).optional()}).parse(await body(req));
   return json(res,201,await addManualMemoryItem(p.id,game,input));
  }
  if(itemId&&['POST','PATCH','PUT'].includes(method)){
   const input=z.object({kind:z.enum(MEMORY_KINDS),content:z.string().trim().min(1).max(MAX_MEMORY_CONTENT)}).parse(await body(req));
   return json(res,200,await editManualMemoryItem(p.id,game,itemId,input));
  }
  if(itemId&&method==='DELETE')return json(res,200,await deleteManualMemoryItem(p.id,game,itemId));
  return json(res,405,{error:'Method not allowed'});
 }
 const match=path.match(/^\/api\/games\/([a-z0-9-]+)\/(state|chat|memory|documents|sources|hubs)$/);
 if(match){const game=gameIdSchema.parse(match[1]),action=match[2];const gameRecord=await getVisibleGame(game,p.id);if(!gameRecord)return json(res,404,{error:'Game not found'});await ensurePlayerGame(p.id,game);
  if(action==='state'&&method==='GET')return json(res,200,{gameId:game,...(await memory(p.id,game)),items:await listMemoryItems(p.id,game),messages:(await query('SELECT id,role,content,ui,live_sources FROM messages WHERE player_id=$1 AND game_id=$2 ORDER BY id DESC LIMIT 100',[p.id,game])).rows.reverse(),savedSources:(await query('SELECT url FROM knowledge_sources WHERE game_id=$1',[game])).rows.map(r=>r.url),pendingSources:(await query("SELECT payload->>'url' AS url FROM jobs WHERE game_id=$1 AND player_id=$2 AND kind='source' AND status='review'",[game,p.id])).rows.map(r=>r.url)});
  if(action==='sources'&&method==='GET')return json(res,200,(await query('SELECT id,url,title,kind,thumbnail,created_at FROM knowledge_sources WHERE game_id=$1 ORDER BY created_at DESC',[game])).rows);
  if(action==='sources'&&method==='POST'){
   const input=z.union([z.object({id:z.uuid()}),linkSchema]).parse(await body(req));
   if('url' in input)return json(res,202,await submitLink(p.id,game,input));
   const {id}=input;
   const source=(await query("SELECT entry.source FROM messages CROSS JOIN LATERAL jsonb_array_elements(live_sources) AS entry(source) WHERE player_id=$1 AND game_id=$2 AND role='assistant' AND entry.source->>'id'=$3 LIMIT 1",[p.id,game,id])).rows[0]?.source;
   if(!source)return json(res,404,{error:'Source not found in your conversation'});
   return json(res,200,await submitLink(p.id,game,source));
  }
  if(action==='hubs'&&method==='GET')return json(res,200,(await query('SELECT id,url,title FROM knowledge_hubs WHERE game_id=$1 ORDER BY title',[game])).rows);
  if(action==='hubs'&&method==='POST')return json(res,202,await submitLink(p.id,game,linkSchema.parse(await body(req)),'hub'));
  if(action==='documents'&&method==='GET'){
   const docPath=new URL(req.url,'http://localhost').searchParams.get('path');
   if(docPath!==null){const doc=(await query('SELECT path,markdown,revision,updated_at,license FROM documents WHERE game_id=$1 AND path=$2',[game,documentPathSchema.parse(docPath)])).rows[0];return doc?json(res,200,doc):json(res,404,{error:'Document not found'});}
   return json(res,200,(await query('SELECT path,revision,updated_at,license FROM documents WHERE game_id=$1 ORDER BY path',[game])).rows);
  }
  if(action==='memory'&&method==='POST'){const i=z.object({memory:z.string().max(12000),progress:z.string().max(1000)}).parse(await body(req));return json(res,200,{ok:true,...(await saveLegacyMemory(p.id,game,i))});}
  if(action==='chat'&&method==='POST'){
   const i=z.object({message:z.string().trim().min(1).max(12000),requestId:z.uuid().optional()}).parse(await body(req)),c=config(p);if(!c.key)return json(res,400,{error:'The server OpenRouter API key is not configured.'});const lock=p.id+':'+game;if(activeChats.has(lock))return json(res,409,{error:'A reply is still in progress.'});activeChats.add(lock);
   let lease;
   try{await enforceRate('chat',p.id);lease=await reserveChatLease(p.id);await enforceRate('chatDaily',p.id);await enforceRate('chatGlobalDaily','global');await reserveChat(p,game,i.requestId);markPerf('admission');const sourceMessageId=(await query("INSERT INTO messages(player_id,game_id,role,content) VALUES($1,$2,'user',$3) RETURNING id",[p.id,game,i.message])).rows[0].id;const history=await contextualChatHistory(p.id,game);markPerf('history');
   const abort=new AbortController(),onClose=()=>{if(!res.writableEnded)abort.abort();};
   res.once('close',onClose);if(res.destroyed)abort.abort();
   let providerWork;
   try{
    const stream=createChatStream(emit=>(providerWork=(async()=>{
     const answer=await chat({c,game,gameTitle:gameRecord.title,playerId:p.id,hubs:(await query('SELECT url,title FROM knowledge_hubs WHERE game_id=$1 ORDER BY created_at LIMIT 10',[game])).rows,history,mem:await storedMemoryContext(p.id,game),emit,signal:abort.signal});
     markPerf('provider_complete');if(abort.signal.aborted)throw Error('Client disconnected.');
     const messageId=(await query("INSERT INTO messages(player_id,game_id,role,content,ui,live_sources) VALUES($1,$2,'assistant',$3,$4,$5) RETURNING id",[p.id,game,answer.content,JSON.stringify(answer.ui),JSON.stringify(answer.liveSources||[])])).rows[0].id;markPerf('persisted');
     for(const [kind,payload] of [['memory',{question:i.message,answer:answerContext(answer.content,answer.ui),sourceMessageId}],['gap',{question:i.message,answer:answerContext(answer.content,answer.ui),evidence:answer.evidence,liveSources:answer.liveSources?.map(({url,title})=>({url,title}))}]]){
      try{await enqueue(p.id,game,kind,payload);}catch(error){console.warn('Background '+kind+' job not queued:',error.status===429?'queue limit':'queue error');}
     }
     // Provider sources only; never submit player messages or model-written URLs to shared reviews.
     let ingestionQueued=false;
     for(const source of (answer.liveSources||[]).filter(s=>s.origin!=='saved'))try{
      const saved=await submitLink(p.id,game,source,'source',{automatic:true});
      if(saved.status==='review'||saved.status==='saved')source.origin=saved.status==='review'?'pending':'saved';
      if(saved.created&&!ingestionQueued){const excerpt=answer.liveEvidence?.find(e=>e.url===source.url);if(excerpt&&source.kind==='web'){await enqueue(p.id,game,'ingestion',{path:'auto',source:source.url,text:excerpt.text,automatic:true});ingestionQueued=true;}}
     }catch(error){console.error('Source contribution failed:',error.message);}
     await query("UPDATE messages SET live_sources=$1 WHERE id=$2 AND player_id=$3",[JSON.stringify(answer.liveSources||[]),messageId,p.id]);
     markPerf('secondary_complete');return answer;
    })()));
    await pipeUIMessageStreamToResponse({response:res,stream,headers:{'X-Accel-Buffering':'no','Cache-Control':'no-cache'},keepAliveMs:15000});
   }finally{if(!res.writableFinished)abort.abort();if(providerWork)await providerWork.catch(()=>{});res.off('close',onClose);}
   }finally{activeChats.delete(lock);await releaseChatLease(lease).catch(()=>console.warn('Chat lease cleanup failed'));}return;
  }
 }
 if(path==='/api/studio/game-lookup'&&method==='GET'){
  const q=new URL(req.url,'http://localhost').searchParams.get('q')||'';
  const term=z.string().trim().min(2).max(100).parse(q);
  return json(res,200,await lookupGames(term,{playerId:p.id}));
 }
 if(path==='/api/studio/extract'&&method==='POST'){
  if(!req.headers['content-type']?.startsWith('multipart/form-data;'))return json(res,400,{error:'Upload must use multipart/form-data.'});
  const chunks=[];let total=0;for await(const c of req){total+=c.length;if(total>12*1024*1024)return json(res,413,{error:'Upload exceeds 12 MB.'});chunks.push(c);}
  let form;try{form=await new Request('http://localhost',{method:'POST',headers:{'content-type':req.headers['content-type']},body:Buffer.concat(chunks)}).formData();}catch{return json(res,400,{error:'Invalid upload.'});}
  const file=form.get('file');if(!file||typeof file==='string')return json(res,400,{error:'Choose a file to upload.'});
  const name=typeof file.name==='string'?file.name:'';
  const text=await extractTextFromFile(name,file.type,Buffer.from(await file.arrayBuffer()));
  return json(res,200,{text,name});
 }
 if(path==='/api/studio/jobs'&&method==='GET')return json(res,200,(await query("SELECT j.id,j.game_id,j.kind,j.status,j.payload->>'source' AS source,j.payload->>'path' AS path,j.result,j.error,j.created_at,g.scope,g.title FROM jobs j JOIN games g ON g.id=j.game_id WHERE j.player_id=$1 AND j.kind IN ('ingestion','game','source','hub') ORDER BY j.created_at DESC LIMIT 100",[p.id])).rows);
 if(path==='/api/studio/gaps'&&method==='GET')return json(res,200,(await query('SELECT * FROM knowledge_gaps WHERE player_id=$1 ORDER BY updated_at DESC LIMIT 100',[p.id])).rows);
 const ownGap=path.match(/^\/api\/studio\/gaps\/([a-f0-9-]{36})$/);
 if(ownGap&&method==='POST'){const {status}=z.object({status:z.enum(['open','resolved','dismissed'])}).parse(await body(req));await query('UPDATE knowledge_gaps SET status=$1,updated_at=now() WHERE id=$2 AND player_id=$3',[status,ownGap[1],p.id]);return json(res,200,{ok:true});}
 const retry=path.match(/^\/api\/studio\/jobs\/([a-f0-9-]{36})\/retry$/);
 if(retry&&method==='POST'){await requireEntitlement(p);await transaction(async sql=>{const job=(await sql("SELECT * FROM jobs WHERE id=$1 AND player_id=$2 AND kind='ingestion' AND status='failed' FOR UPDATE",[retry[1],p.id])).rows[0];if(!job)throw Object.assign(Error('Failed job not found'),{status:404});await retryIngestionJob(sql,job);});return json(res,200,{ok:true});}
  if(path==='/api/studio/transcribe'&&method==='POST'){
   const uploadUrl=process.env.AUDIO_TRANSCRIPTION_URL||(!transcriptFetchOrigin()?process.env.TRANSCRIPTION_URL:'');
   const uploadKey=process.env.AUDIO_TRANSCRIPTION_URL?process.env.AUDIO_TRANSCRIPTION_API_KEY:process.env.TRANSCRIPTION_API_KEY;
   if(!uploadUrl)return json(res,503,{error:'Configure AUDIO_TRANSCRIPTION_URL and AUDIO_TRANSCRIPTION_API_KEY to enable audio file uploads.'});
   await requireEntitlement(p,'transcription');
   validateTranscriptionHeaders(req.headers);
   const reservation=await reserveTranscription(p.id);
   const abort=new AbortController(),onClose=()=>{if(!res.writableEnded)abort.abort();};
   res.once('close',onClose);
   try{
    const chunks=[];let total=0;for await(const c of req){total+=c.length;if(total>25*1024*1024)return json(res,413,{error:'Audio upload exceeds 25 MB.'});chunks.push(c);}
    if(abort.signal.aborted)return;
    const result=await fetch(uploadUrl,{method:'POST',headers:{'Content-Type':req.headers['content-type'],...(uploadKey?{Authorization:'Bearer '+uploadKey}:{})},body:Buffer.concat(chunks),signal:AbortSignal.any([abort.signal,AbortSignal.timeout(180000)])});
    if(!result.ok)return json(res,502,{error:'Transcription service returned '+result.status});
    const parsed=await result.json();if(typeof parsed.text!=='string')return json(res,502,{error:'Transcription service returned no text.'});
    return json(res,200,{text:parsed.text.slice(0,120000)});
   }finally{res.off('close',onClose);await releaseTranscription(reservation).catch(()=>console.warn('Transcription reservation cleanup failed'));}

  }
  if(path==='/api/studio/ingest'&&method==='POST'){
   const i=z.object({game:gameIdSchema,path:z.union([documentPathSchema,z.literal('auto')]),source:z.string().trim().max(2000).optional().default(''),text:z.string().trim().max(120000).optional(),fetchSource:z.boolean().optional(),licenseGranted:z.boolean().optional(),authorized:z.literal(true)})
    .refine(x=>x.fetchSource||x.text?.length>=20,{message:'Add authorized notes or select fetch from URL.'})
    .refine(x=>!x.fetchSource||/^https:\/\//.test(x.source||''),{message:'A public HTTPS source URL is required to fetch a page.'})
    .refine(x=>!x.source||/^https:\/\//.test(x.source),{message:'Only public HTTPS source URLs are supported.'})
    .parse(await body(req));
   if(i.source)safeSourceUrl(i.source);
   const game=await getVisibleGame(i.game,p.id);if(!game)return json(res,404,{error:'Game not found'});if(game.scope==='community'&&!i.licenseGranted)return json(res,400,{error:'Confirm the CC BY-SA grant for your original community contribution.'});await requireEntitlement(p);if(!config(p).key)return json(res,400,{error:'The server OpenRouter API key is not configured.'});const id=await enqueue(p.id,i.game,'ingestion',{path:i.path,source:i.source||'',text:i.text||'',fetchSource:!!i.fetchSource,licenseGranted:game.scope==='community'&&!!i.licenseGranted});return json(res,202,{id});
  }
 if(path==='/api/studio/edit'&&method==='POST'){
  const i=z.object({
   game:gameIdSchema,
   path:documentPathSchema,
   markdown:z.string().min(1).max(120000).refine(value=>value.trim().length>0,{message:'Document text cannot be empty.'}),
   summary:z.string().trim().max(1000).optional().default(''),
   source:z.string().trim().max(2000).optional().default(''),
   baseRevision:z.number().int().min(1).max(2147483647),
   authorized:z.literal(true),
   licenseGranted:z.boolean().optional(),
  }).refine(x=>!x.source||/^https:\/\//.test(x.source),{message:'Only public HTTPS source URLs are supported.'}).parse(await body(req));
  if(i.source)safeSourceUrl(i.source);
  return json(res,201,await submitDirectEdit(p.id,i.game,i));
 }
 if(path.startsWith('/api/admin/')){if(!p.admin)return json(res,403,{error:'Admin only'});
  if(path==='/api/admin/youtube/extract'&&method==='POST'){
   const i=z.object({url:z.string().trim().min(10).max(2000),lang:z.string().regex(/^[a-z]{2}(?:-[A-Za-z]{2})?$/).optional().default('en'),audio:z.boolean().optional()}).parse(await body(req));
   return json(res,202,youtubeJobs.start(p.id,i));
  }
  const youtubeJob=path.match(/^\/api\/admin\/youtube\/extract\/([a-f0-9-]{36})$/);
  if(youtubeJob&&method==='GET')return json(res,200,youtubeJobs.read(p.id,youtubeJob[1]));
  if(path==='/api/admin/gaps'&&method==='GET')return json(res,200,(await query('SELECT * FROM knowledge_gaps WHERE player_id=$1 ORDER BY updated_at DESC LIMIT 100',[p.id])).rows);
  const gap=path.match(/^\/api\/admin\/gaps\/([a-f0-9-]{36})$/);
  if(gap&&method==='POST'){const {status}=z.object({status:z.enum(['open','resolved','dismissed'])}).parse(await body(req));await query('UPDATE knowledge_gaps SET status=$1,updated_at=now() WHERE id=$2 AND player_id=$3',[status,gap[1],p.id]);return json(res,200,{ok:true});}
  if(path==='/api/admin/jobs'&&method==='GET'&&new URL(req.url,'http://localhost').searchParams.get('summary')==='1')return json(res,200,(await query("SELECT j.id,j.game_id,j.kind,j.status,j.created_at,g.title,jsonb_build_object('summary',j.result->>'summary','path',j.result->>'path','evaluation',j.result->'evaluation') AS result FROM jobs j JOIN games g ON g.id=j.game_id WHERE g.scope='community' AND j.kind IN ('ingestion','game','source','hub') ORDER BY (j.status='review') DESC,j.created_at DESC LIMIT 200")).rows);
  if(path==='/api/admin/jobs'&&method==='GET')return json(res,200,(await query("SELECT j.id,j.game_id,j.kind,j.status,j.payload->>'source' AS source,j.payload->>'url' AS url,j.result,j.error,j.created_at,j.reviewed_at,(j.payload->>'licenseGranted'='true') AS license_granted,g.title,g.publication,CASE WHEN j.kind='game' THEN g.logo ELSE '' END AS logo,p.email AS contributor FROM jobs j JOIN games g ON g.id=j.game_id JOIN players p ON p.id=j.player_id WHERE g.scope='community' AND j.kind IN ('ingestion','game','source','hub') ORDER BY (j.status='review') DESC,j.created_at DESC LIMIT 200")).rows);
  if(path==='/api/admin/proposals'&&method==='GET')return json(res,200,await listProposals({viewerId:p.id,includeAll:true}));
  const proposalReview=path.match(/^\/api\/admin\/proposals\/([a-f0-9-]{36})\/(approve|reject)$/);
  if(proposalReview&&method==='POST'){
   const {reason}=z.object({reason:z.string().trim().max(1000).optional().default('')}).parse(await body(req));
   const result=await reviewProposal(proposalReview[1],p.id,proposalReview[2],{reason});
   if(result.status==='stale')return json(res,409,{error:'Document changed; this submission is stale and cannot overwrite newer revisions.',...result});
   return json(res,200,{ok:true,...result});
  }
  const j=path.match(/^\/api\/admin\/jobs\/([a-f0-9-]{36})\/(approve|reject|retry)$/);
  if(j&&method==='POST'){const input=z.object({licenseVerified:z.boolean().optional()}).parse(await body(req));await reviewContribution(j[1],p.id,j[2],input);return json(res,200,{ok:true});}
 }
 return json(res,404,{error:'Not found'});
 }catch(e){if(res.headersSent){res.end();return;}if(e instanceof z.ZodError)return json(res,400,{error:e.issues.map(x=>x.message).join('; ')});if(e.retryAfter)res.setHeader('Retry-After',String(e.retryAfter));if(!e.status||e.status>=500)console.error('HTTP request failed:',e.code||e.name||'Error');json(res,e.status||500,{error:e.status?e.message:'Request failed. Check server logs.',...(e.code?{code:e.code}:{})});}
}));
server.listen(port,'0.0.0.0',()=>console.log('BetterGaming listening on '+port));

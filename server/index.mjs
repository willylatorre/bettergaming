import {summaryPage,fetchSummaryPage,summaryStateSql} from './summary-page.mjs';
import {nativeRequest} from './native-origin.mjs';
import {listWorkspaceGames,workspaceGame,readWorkspaceState,readWorkspaceMemory,readMessagePage} from './workspace.mjs';
import {communityGitEnabled,gitBacked,gitDocuments,documentFor,documentsFor,linksFor,gitCommit} from './community-git.mjs';
import {publicationTick,retryPublication,publicationStatus} from './community-publication.mjs';
import {transcriptFetchOrigin} from './youtube.mjs';
import {randomUUID} from 'node:crypto';
import {normalizeChatImages} from './chat-images.mjs';
import { createServer } from 'node:http';
import {traceRequest,markPerf} from './performance.mjs';
import { pipeUIMessageStreamToResponse } from 'ai';
import {imageDataType,MAX_CHAT_IMAGES,MAX_IMAGE_DATA_LENGTH} from '../shared/chat-images.mjs';
import {collectActivity} from '../shared/chat-activity.mjs';
import { createChatStream } from './chat-stream.mjs';
import { readFile,stat } from 'node:fs/promises';
import { resolve,extname,sep } from 'node:path';
import {hashedAsset,retainedAsset,publishWebAssets} from './web-assets.mjs';
import { z } from 'zod';
import { db,query,init,enqueue,ensurePlayerGame,syncKnowledge } from './store.mjs';
import { initAuth,getPlayer,authNodeHandler,mcpNodeHandler,googleEnabled,nativeEmailEnabled } from './auth.mjs';
import { config,chat,listModels,transcribeVoice } from './model.mjs';
import {MAX_VOICE_BYTES,voiceAudioType} from '../shared/chat-voice.mjs';
import {normalizeVoiceAudio} from './voice-audio.mjs';
import { gameIdSchema,documentPathSchema } from './knowledge.mjs';
import { workerTick } from './jobs.mjs';
import {createLifecycle} from './lifecycle.mjs';
import {withDatabaseLock,STARTUP_LOCK} from './db-locks.mjs';
import {memoryEmbeddingTick} from './memory-vector.mjs';
import {persistChatCompletion,dispatchChatOutbox,getSourceStatus} from './chat-outbox.mjs';
import {safeSourceUrl} from './source-fetch.mjs';
import {extractionService} from './extract-service.mjs';
import {MAX_UPLOAD_BYTES} from './extract-errors.mjs';
import {lookupGames} from './game-lookup.mjs';
import {communityExport} from './community-export.mjs';
import {listRevisions,readRevision,restoreRevision} from './revisions.mjs';
import {retryIngestionJob} from './job-limits.mjs';
import {validateTranscriptionHeaders,reserveTranscription,reserveVoiceTranscription,releaseTranscription} from './transcription-limits.mjs';
import {youtubeJobs} from './youtube-jobs.mjs';
import {entitlementStatus,requireEntitlement,reserveChat,deploymentMode} from './entitlements.mjs';
import {createApiKey,listApiKeys,revokeApiKey} from './api-keys.mjs';
import {clientAddress,networkBucket,enforceRate,enforceChatDailyRates,cleanRateLimits,reserveChatLease,releaseChatLease} from './rate-limits.mjs';
import {MEMORY_KINDS,MAX_MEMORY_CONTENT,MAX_MEMORY_EVIDENCE,listMemoryItems,loadChatContext,addManualMemoryItem,editManualMemoryItem,deleteManualMemoryItem,saveLegacyMemory,clearPlayerMemory} from './memory-items.mjs';
import {createGame,promoteLocalGame,getVisibleGame,getVisibleGameWithMembership,publicGames,gameFields,logoSchema,linkSchema,submitLink,requestHubRemoval,reviewContribution,submitDirectEdit,transaction,submitProposal,listProposals,readProposal,voteProposal,reviewProposal,listProposalComments,addProposalComment} from './community.mjs';
const port=Number(process.env.PORT||3000), origin=process.env.APP_ORIGIN||'http://localhost:3000', secure=origin.startsWith('https:');
if(!process.env.DATABASE_URL)throw Error('DATABASE_URL is required');
if(!process.env.APP_SECRET || process.env.APP_SECRET.length<32)throw Error('APP_SECRET must have at least 32 characters');
// Do not replace a healthy container until migrations, auth and knowledge
// initialization have succeeded. Serialize startup against other replicas.
await withDatabaseLock(STARTUP_LOCK,async()=>{await init();await initAuth();});
if(process.env.NODE_ENV==='production'&&!(await stat(resolve('dist/index.html'))).isFile())throw Error('Missing production web build');
// Copy immutable assets into the shared volume before the new instance is ready.
await publishWebAssets();
const lifecycle=createLifecycle(db);
if(process.env.WEB_ASSET_CACHE_DIR)lifecycle.schedule('Web asset retention refresh failed',publishWebAssets,24*60*60*1000);
if(communityGitEnabled()){
 lifecycle.schedule('Knowledge Git sync failed; retaining last valid snapshot',syncKnowledge,60000);
 lifecycle.schedule('Publication tick failed',publicationTick,5000);
}
lifecycle.schedule('Memory worker tick failed',()=>workerTick('memory'),1500);
lifecycle.schedule('Knowledge worker tick failed',()=>workerTick('knowledge'),1500);
lifecycle.schedule('Chat outbox tick failed',dispatchChatOutbox,1500);
lifecycle.schedule('Memory embedding tick failed',memoryEmbeddingTick,10000);
lifecycle.schedule('Rate limit cleanup failed',cleanRateLimits,15*60*1000);
const json=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
async function body(req){const chunks=[];let total=0;for await(const c of req){total+=c.length;if(total>1500000)throw Object.assign(Error('Request too large'),{status:413});chunks.push(c);}try{return JSON.parse(Buffer.concat(chunks).toString()||'{}');}catch{throw Object.assign(Error('Invalid JSON'),{status:400});}}
const safeModel=z.string().regex(/^[a-z0-9._-]+\/[a-zA-Z0-9._:-]+$/).max(120);
const proposalInput=z.discriminatedUnion('kind',[
 z.object({kind:z.literal('edit'),path:documentPathSchema,revisionOf:z.uuid().optional(),markdown:z.string().min(1).max(120000).refine(value=>value.trim().length>0,{message:'Document text cannot be empty.'}),summary:z.string().trim().max(1000).optional().default(''),source:z.string().trim().max(2000).optional().default(''),baseRevision:z.number().int().min(1).max(2147483647),licenseGranted:z.boolean()}),
 z.object({kind:z.literal('note'),path:documentPathSchema,revisionOf:z.uuid().optional(),note:z.string().trim().min(1).max(4000),quotedText:z.string().trim().max(1000).optional().default(''),source:z.string().trim().max(2000).optional().default(''),licenseGranted:z.boolean()}),
 z.object({kind:z.literal('report'),path:documentPathSchema,revisionOf:z.uuid().optional(),reason:z.enum(['inaccurate','outdated','unverified','broken_source','other']),note:z.string().trim().min(1).max(4000),quotedText:z.string().trim().max(1000).optional().default(''),source:z.string().trim().max(2000).optional().default('')}),
]);
const requiredSummaryPage=params=>{params.set('summary','1');if(!params.has('offset'))params.set('offset','0');return summaryPage(params);};
const activeChats=new Set();
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.gif':'image/gif','.avif':'image/avif','.webmanifest':'application/manifest+json','.woff':'font/woff','.woff2':'font/woff2','.wasm':'application/wasm'};
async function staticFile(req,res,path){
 const root=resolve('dist'),abs=resolve(root,'.'+path);
 if(abs!==root&&!abs.startsWith(root+sep))return json(res,403,{error:'Forbidden'});
 if(req.method!=='GET'&&req.method!=='HEAD')return json(res,405,{error:'Method not allowed'});
 const read=async file=>{if(!file)return null;try{return await readFile(file);}catch(error){if(!['ENOENT','EISDIR','ENOTDIR'].includes(error.code))throw error;return null;}};
 let file=abs,data=await read(file);
 if(data===null){
  file=retainedAsset(path);data=await read(file);
 }
 if(data===null){
  // Missing chunks and other assets are never HTML, even during a rollout.
  if(path==='/assets'||path.startsWith('/assets/')||extname(path)||req.headers.accept&&!String(req.headers.accept).includes('text/html')&&!String(req.headers.accept).includes('*/*'))return json(res,404,{error:'Asset not found'});
  file=resolve(root,'index.html');data=await read(file);
  if(data===null)return json(res,503,{error:'Run npm run build first.'});
 }
 res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Cache-Control':hashedAsset(path)?'public, max-age=31536000, immutable':'no-cache','Content-Length':data.length});
 res.end(req.method==='HEAD'?undefined:data);
}
const server=createServer((req,res)=>lifecycle.track(traceRequest(req,res,async()=>{
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://imgs.search.brave.com https://www.jp.square-enix.com; connect-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'self'");
 if(secure)res.setHeader('Strict-Transport-Security','max-age=31536000');
 res.setHeader('Permissions-Policy','camera=(), microphone=(self), geolocation=()');
 try{
 const path=new URL(req.url,'http://localhost').pathname,method=req.method;
 if(path==='/health')return json(res,200,{ok:true});
 if(path==='/ready'){const ok=await lifecycle.ready();return json(res,ok?200:503,{ok});}
 if(lifecycle.draining){res.setHeader('Connection','close');res.setHeader('Retry-After','2');return json(res,503,{error:'Instance is restarting. Please retry.'});}
 const native=nativeRequest({origin:req.headers.origin,path,method,requestedMethod:req.headers['access-control-request-method'],requestedHeaders:req.headers['access-control-request-headers']},nativeEmailEnabled);
 if(native){
  if(native.status===403)return json(res,403,{error:'Native request not allowed'});
  for(const [key,value] of Object.entries(native.headers))res.setHeader(key,value);
  if(native.status===204){res.writeHead(204);return res.end();}
  if(req.headers.cookie)return json(res,403,{error:'Cookies are not allowed for native requests'});
 }
 const bucket=networkBucket(path,method);
 if(bucket)await enforceRate(bucket,clientAddress(req));
 if(path==='/api/public/auth-config'&&method==='GET')return json(res,200,{googleEnabled:!native&&googleEnabled,nativeEmailEnabled});
 if(path==='/mcp')return mcpNodeHandler(req,res);
 if(path.startsWith('/api/auth/')||path.startsWith('/.well-known/')){
  if(path.includes('/sign-up')||path.includes('/change-email')||path.includes('/delete-user'))return json(res,403,{error:'Registration and account management are disabled.'});
  return authNodeHandler(req,res);
 }
 if(!path.startsWith('/api/'))return staticFile(req,res,path);
 if(!native && method!=='GET' && req.headers.origin && req.headers.origin!==origin && !(process.env.NODE_ENV!=='production'&&req.headers.origin==='http://localhost:5173'))return json(res,403,{error:'Origin not allowed'});
 if(path==='/api/community/games'&&method==='GET')return json(res,200,(await query('SELECT '+gameFields+', (SELECT count(*)::int FROM documents d WHERE d.game_id=g.id) AS document_count FROM games g WHERE '+publicGames+' ORDER BY g.release_date DESC NULLS LAST,g.title')).rows.map(g=>gitBacked(g)?{...g,document_count:gitDocuments(g.id).length}:g));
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
  const doc=await documentFor(query,id,docPath,{scope:'community'});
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
  return json(res,200,{game,preview,documents:await documentsFor(query,id,game),hubs:(await linksFor(query,id,game,'hub')).map(({url,title})=>({url,title})),sources:(await linksFor(query,id,game,'source')).map(({title,url,kind})=>({title,url,kind}))});
 }
 if(path==='/api/community/submissions/filters'&&method==='GET'){
  const params=new URL(req.url,'http://localhost').searchParams,viewer=await getPlayer(req).catch(()=>null),all=viewer?.admin===true&&params.get('all')==='1';
  const {rows}=await query("SELECT g.id,g.title FROM games g WHERE g.scope='community' AND ((g.publication='published' AND EXISTS(SELECT 1 FROM knowledge_proposals kp WHERE kp.game_id=g.id AND ($1::boolean OR (kp.status IN ('pending','changes_requested') AND NOT EXISTS(SELECT 1 FROM knowledge_proposals child WHERE child.revision_of=kp.id))))) OR ($1::boolean AND EXISTS(SELECT 1 FROM jobs j WHERE j.game_id=g.id AND j.kind IN ('ingestion','game','source','hub')))) ORDER BY g.title,g.id",[all]);
  return json(res,200,rows);
 }
 if(path==='/api/community/submissions'&&method==='GET'){
  const params=new URL(req.url,'http://localhost').searchParams,rawGame=params.get('game'),viewer=await getPlayer(req).catch(()=>null);
  return json(res,200,await listProposals({gameId:rawGame?gameIdSchema.parse(rawGame):null,viewerId:viewer?.id||null,includeAll:viewer?.admin===true&&params.get('all')==='1',summaryOnly:true,page:requiredSummaryPage(params)}));
 }
 const publicProposal=path.match(/^\/api\/community\/submissions\/([a-f0-9-]{36})$/);
 if(publicProposal&&method==='GET')return json(res,200,await readProposal(publicProposal[1],await getPlayer(req).catch(()=>null)));
 const proposalDiscussion=path.match(/^\/api\/community\/submissions\/([a-f0-9-]{36})\/comments$/);
 if(proposalDiscussion&&method==='GET'){
  const before=new URL(req.url,'http://localhost').searchParams.get('before');
  if(before!==null&&(!/^\d{1,19}$/.test(before)||BigInt(before)<1n||BigInt(before)>9223372036854775807n))return json(res,400,{error:'Invalid comment cursor.'});
  return json(res,200,await listProposalComments(proposalDiscussion[1],await getPlayer(req).catch(()=>null),before));
 }
 const p=await getPlayer(req);if(!p)return json(res,401,{error:'Sign in required'});markPerf('authenticated');
 await enforceRate(method==='GET'?'accountRead':'accountWrite',p.id);
 if(proposalDiscussion&&method==='POST'){
  const {message}=z.object({message:z.string().trim().min(1).max(2000)}).parse(await body(req));
  return json(res,201,await addProposalComment(proposalDiscussion[1],p.id,message));
 }

 const me=()=>{const c=config(p),hosted=deploymentMode()==='hosted';return {email:p.email,username:p.username,admin:p.admin,googleEnabled:!native&&googleEnabled,mode:deploymentMode(),modelsManagedByServer:hosted,chatModel:c.chat,processingModel:c.processing};};
 if(path==='/api/voice/transcribe'&&method==='POST'){
  if(!config(p).key)return json(res,503,{error:'Voice transcription is not configured on the server.'});
  const type=voiceAudioType(req.headers['content-type']);
  if(!type)return json(res,415,{error:'Unsupported recording format.'});
  if(Number(req.headers['content-length'])>MAX_VOICE_BYTES)return json(res,413,{error:'Recording is too large.'});
  await requireEntitlement(p,'transcription');
  const reservation=await reserveVoiceTranscription(p.id);
  const abort=new AbortController(),onClose=()=>{if(!res.writableEnded)abort.abort();};
  res.once('close',onClose);
  const uploadTimer=setTimeout(()=>req.destroy(),20000);
  try{
   const chunks=[];let total=0;
   for await(const chunk of req){total+=chunk.length;if(total>MAX_VOICE_BYTES)return json(res,413,{error:'Recording is too large.'});chunks.push(chunk);}
   clearTimeout(uploadTimer);
   if(!total)return json(res,400,{error:'No audio was recorded.'});
   if(abort.signal.aborted)return;
   const audio=await normalizeVoiceAudio(Buffer.concat(chunks),type,{signal:abort.signal});
   const text=await transcribeVoice(audio,'audio/wav',{signal:AbortSignal.any([abort.signal,AbortSignal.timeout(40000)])});
   if(!abort.signal.aborted)return json(res,200,{text});
  }finally{clearTimeout(uploadTimer);res.off('close',onClose);await releaseTranscription(reservation).catch(()=>console.warn('Voice transcription reservation cleanup failed'));}
 }
 if(path==='/api/me'&&method==='GET')return json(res,200,me());
 if(path==='/api/workspace'&&method==='GET'){
  const requested=new URL(req.url,'http://localhost').searchParams.get('game')||'';
  const [games,entitlement]=await Promise.all([listWorkspaceGames(p.id),entitlementStatus(p).catch(()=>null)]);
  const game=workspaceGame(games,requested,p.last_game_id);
  const state=game?await readWorkspaceState(p.id,game.id,game).catch(()=>null):null;
  return json(res,200,{me:me(),entitlement,games,state,selectedGameId:game?.id||null,lastGameId:p.last_game_id||null});
 }
 if(path==='/api/workspace/last-game'&&method==='POST'){
  const {game}=z.object({game:gameIdSchema}).parse(await body(req));
  const record=await getVisibleGameWithMembership(game,p.id);
  if(!record||!workspaceGame([record],game))return json(res,404,{error:'Game not in your library'});
  await query('UPDATE players SET last_game_id=$1 WHERE id=$2 AND last_game_id IS DISTINCT FROM $1',[game,p.id]);
  return json(res,200,{ok:true});
 }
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
 if(path==='/api/games'&&method==='GET')return json(res,200,await listWorkspaceGames(p.id));
 if(path==='/api/games'&&method==='POST'){
  const i=z.object({id:gameIdSchema,title:z.string().trim().min(1).max(120),genre:z.string().max(120),description:z.string().max(500),scope:z.enum(['local','community']),logo:logoSchema.optional(),releaseDate:z.iso.date().optional()}).parse(await body(req));
  const created=await createGame(p.id,i);
  return json(res,201,created);
 }
 const promotionRoute=path.match(/^\/api\/games\/([a-z0-9-]+)\/promote$/);
 if(promotionRoute&&method==='POST'){
  const input=z.object({confirm:z.literal(true),genre:z.string().trim().max(120),description:z.string().trim().max(500),releaseDate:z.iso.date().optional()}).parse(await body(req));
  return json(res,201,await promoteLocalGame(p.id,gameIdSchema.parse(promotionRoute[1]),input));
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
  const game=gameIdSchema.parse(clearMemoryRoute[1]),record=await getVisibleGameWithMembership(game,p.id);if(!record)return json(res,404,{error:'Game not found'});
  z.object({confirm:z.literal(true)}).parse(await body(req));if(!record.in_library)await ensurePlayerGame(p.id,game);
  return json(res,200,await clearPlayerMemory(p.id,game));
 }
 const memoryItemsRoute=path.match(/^\/api\/games\/([a-z0-9-]+)\/memory\/items(?:\/([a-f0-9-]{36}))?$/);
 if(memoryItemsRoute){
  const game=gameIdSchema.parse(memoryItemsRoute[1]),itemId=memoryItemsRoute[2],gameRecord=await getVisibleGameWithMembership(game,p.id);if(!gameRecord)return json(res,404,{error:'Game not found'});if(!gameRecord.in_library)await ensurePlayerGame(p.id,game);
  if(!itemId&&method==='GET'){
   const params=new URL(req.url,'http://localhost').searchParams;
   return json(res,200,await listMemoryItems(p.id,game,{status:params.get('status')??'active',before:params.get('before'),revision:params.get('revision')}));
  }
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
 const match=path.match(/^\/api\/games\/([a-z0-9-]+)\/(state|chat|messages|memory|documents|sources|source-status|hubs)$/);
 if(match){const game=gameIdSchema.parse(match[1]),action=match[2];const gameRecord=await getVisibleGameWithMembership(game,p.id);if(!gameRecord)return json(res,404,{error:'Game not found'});
  if(action==='source-status'&&method==='GET')return json(res,200,await getSourceStatus(p.id,game,gameRecord));
  if(!gameRecord.in_library)await ensurePlayerGame(p.id,game);
  if(action==='state'&&method==='GET')return json(res,200,await readWorkspaceState(p.id,game,gameRecord));
  if(action==='messages'&&method==='GET'){
   const params=new URL(req.url,'http://localhost').searchParams;
   return json(res,200,await readMessagePage(p.id,game,{before:params.get('before'),after:params.get('after')}));
  }
  if(action==='memory'&&method==='GET')return json(res,200,await readWorkspaceMemory(p.id,game));
  if(action==='sources'&&method==='GET')return json(res,200,await linksFor(query,game,gameRecord,'source'));
  if(action==='sources'&&method==='POST'){
   const input=z.union([z.object({id:z.uuid()}),linkSchema]).parse(await body(req));
   if('url' in input)return json(res,202,await submitLink(p.id,game,input));
   const {id}=input;
   const source=(await query("SELECT entry.source FROM messages CROSS JOIN LATERAL jsonb_array_elements(live_sources) AS entry(source) WHERE player_id=$1 AND game_id=$2 AND role='assistant' AND entry.source->>'id'=$3 LIMIT 1",[p.id,game,id])).rows[0]?.source;
   if(!source)return json(res,404,{error:'Source not found in your conversation'});
   return json(res,200,await submitLink(p.id,game,source));
  }
  if(action==='hubs'&&method==='GET')return json(res,200,await linksFor(query,game,gameRecord,'hub'));
  if(action==='hubs'&&method==='POST')return json(res,202,await submitLink(p.id,game,linkSchema.parse(await body(req)),'hub'));
  if(action==='documents'&&method==='GET'){
   const docPath=new URL(req.url,'http://localhost').searchParams.get('path');
   if(docPath!==null){const doc=await documentFor(query,game,documentPathSchema.parse(docPath),gameRecord);return doc?json(res,200,doc):json(res,404,{error:'Document not found'});}
   return json(res,200,await documentsFor(query,game,gameRecord)); 
  }
  if(action==='memory'&&method==='POST'){const i=z.object({memory:z.string().max(12000),progress:z.string().max(1000)}).parse(await body(req));return json(res,200,{ok:true,...(await saveLegacyMemory(p.id,game,i))});}
  if(action==='chat'&&method==='POST'){
   const i=z.object({message:z.string().trim().min(1).max(12000),images:z.array(z.string().max(MAX_IMAGE_DATA_LENGTH).refine(value=>Boolean(imageDataType(value)),'Invalid image')).max(MAX_CHAT_IMAGES).default([]),contextImageMessageId:z.string().regex(/^[1-9][0-9]{0,18}$/).refine(id=>/^[1-9][0-9]{0,18}$/.test(id)&&BigInt(id)<=9223372036854775807n).optional(),requestId:z.uuid().optional(),retryAttemptId:z.uuid().optional()}).refine(value=>!value.retryAttemptId||Boolean(value.requestId),'Retry requires the original request id.').refine(value=>!value.contextImageMessageId||value.images.length>0,'Screenshot context requires pictures.').parse(await body(req)),c=config(p);if(!c.key)return json(res,400,{error:'The server OpenRouter API key is not configured.'});const lock=p.id+':'+game;if(activeChats.has(lock))return json(res,409,{error:'A reply is still in progress.'});activeChats.add(lock);
   let lease,lockHeld=true;
   const releaseLocal=()=>{if(lockHeld){activeChats.delete(lock);lockHeld=false;}};
   try{
    await enforceRate('chat',p.id);lease=await reserveChatLease(p.id);
    const requestId=i.requestId||randomUUID();
    const existing=await query('SELECT id FROM messages WHERE player_id=$1 AND game_id=$2 AND request_id=$3',[p.id,game,requestId]);
    if(existing.rows.length&&!i.retryAttemptId)return json(res,409,{error:'This message has already been submitted. Refresh the conversation.'});
    await enforceChatDailyRates(p.id);
    const images=await normalizeChatImages(i.images);
    // Persist only the question and idempotency key; the bytes are transient.
    const sourceMessageId=await transaction(async sql=>{
     await sql('SELECT id FROM players WHERE id=$1 FOR UPDATE',[p.id]);
     const duplicate=(await sql("SELECT m.id,m.content,m.chat_attempt_id,pg.memory_reset_message_id FROM messages m JOIN player_games pg ON pg.player_id=m.player_id AND pg.game_id=m.game_id WHERE m.player_id=$1 AND m.game_id=$2 AND m.request_id=$3 AND m.role='user' FOR UPDATE OF m",[p.id,game,requestId])).rows[0];
     const conflict=message=>Object.assign(Error(message),{status:409});
     if(duplicate){
      if(!i.retryAttemptId)throw conflict('This message has already been submitted.');
      if(duplicate.content!==i.message||BigInt(duplicate.id)<=BigInt(duplicate.memory_reset_message_id))throw conflict('This question cannot be retried.');
      if((await sql('SELECT 1 FROM messages WHERE player_id=$1 AND game_id=$2 AND id>$3 LIMIT 1',[p.id,game,duplicate.id])).rowCount)throw conflict('The conversation has already moved on. Refresh before retrying.');
      if(duplicate.chat_attempt_id&&(await sql('SELECT 1 FROM active_chat_leases WHERE id=$1 AND expires_at>now()',[duplicate.chat_attempt_id])).rowCount)throw conflict('The original reply is still in progress.');
     }else if(i.retryAttemptId)throw conflict('The original question was not found. Refresh the conversation.');
     if(i.contextImageMessageId){
      const {rows}=await sql("SELECT recent.id FROM (SELECT m.id,m.role FROM messages m JOIN player_games pg ON pg.player_id=m.player_id AND pg.game_id=m.game_id WHERE m.player_id=$1 AND m.game_id=$2 AND m.id>pg.memory_reset_message_id ORDER BY m.id DESC LIMIT 5) recent WHERE recent.id=$3 AND recent.role='user'",[p.id,game,i.contextImageMessageId]);
      if(!rows.length)throw Object.assign(Error('Screenshot context is no longer recent. Attach it again.'),{status:400});
     }
     // A deliberate new generation consumes usage; an unconfirmed first
     // submission keeps its original idempotency key. No duplicate question.
     await reserveChat(p,game,i.retryAttemptId||requestId,{run:fn=>fn(sql)});
     if(duplicate){
      await sql('UPDATE messages SET chat_attempt_id=$1 WHERE id=$2',[lease,duplicate.id]);
      return duplicate.id;
     }
     return (await sql("INSERT INTO messages(player_id,game_id,role,content,request_id,chat_attempt_id) VALUES($1,$2,'user',$3,$4,$5) RETURNING id",[p.id,game,i.message,requestId,lease])).rows[0].id;
    });markPerf('admission');
    const context=await loadChatContext(p.id,game,i.message);
    if(i.contextImageMessageId){
     const source=context.history.find(m=>m.id===i.contextImageMessageId&&m.role==='user');
     if(source)source.images=images;
    }
    markPerf('history');
   const abort=new AbortController(),onClose=()=>{if(!res.writableEnded)abort.abort();};
   res.once('close',onClose);if(res.destroyed)abort.abort();
   let providerWork;
   try{
    const stream=createChatStream(emit=>(providerWork=(async()=>{
     const activity=[];
     const answer=await chat({c,game,gameTitle:gameRecord.title,playerId:p.id,...context,images:i.contextImageMessageId?[]:images,emit:event=>{collectActivity(activity,event);emit(event);},signal:abort.signal});
     answer.activity=activity.map(step=>step.state==='running'?{...step,state:'error'}:step);
     markPerf('provider_complete');if(abort.signal.aborted)throw Error('Client disconnected.');
     // Commit the answer, outbox and lease release before AI SDK emits finish.
     await persistChatCompletion({playerId:p.id,gameId:game,userMessageId:sourceMessageId,answer,lease});
     lease=undefined;releaseLocal();markPerf('persisted');return answer;
    })()));
    await pipeUIMessageStreamToResponse({response:res,stream,headers:{'X-Accel-Buffering':'no','Cache-Control':'no-cache'},keepAliveMs:15000});
   }finally{if(!res.writableFinished)abort.abort();if(providerWork)await providerWork.catch(()=>{});res.off('close',onClose);}
   }finally{releaseLocal();await releaseChatLease(lease).catch(()=>console.warn('Chat lease cleanup failed'));}return;
  }
 }
 if(path==='/api/studio/game-lookup'&&method==='GET'){
  const q=new URL(req.url,'http://localhost').searchParams.get('q')||'';
  const term=z.string().trim().min(2).max(100).parse(q);
  return json(res,200,await lookupGames(term,{playerId:p.id}));
 }
 if(path==='/api/studio/extract'&&method==='POST'){
  if(!req.headers['content-type']?.startsWith('multipart/form-data;'))return json(res,400,{error:'Upload must use multipart/form-data.'});
  return await extractionService.withSlot(async extract=>{
   const abort=new AbortController(),onClose=()=>abort.abort();
   res.once('close',onClose);
   // Terminate abandoned/slow uploads before they can occupy the admission slot indefinitely.
   const uploadTimer=setTimeout(()=>req.destroy(),60000);
   try{
    const declared=Number(req.headers['content-length']);
    if(declared>MAX_UPLOAD_BYTES)return json(res,413,{error:'Upload exceeds 12 MB.'});
    const chunks=[];let total=0;for await(const c of req){total+=c.length;if(total>MAX_UPLOAD_BYTES)return json(res,413,{error:'Upload exceeds 12 MB.'});chunks.push(c);}
    clearTimeout(uploadTimer);
    let form;try{form=await new Request('http://localhost',{method:'POST',headers:{'content-type':req.headers['content-type']},body:Buffer.concat(chunks)}).formData();}catch{return json(res,400,{error:'Invalid upload.'});}
    const file=form.get('file');if(!file||typeof file==='string')return json(res,400,{error:'Choose a file to upload.'});
    const name=typeof file.name==='string'?file.name:'';
    const text=await extract(name,file.type,Buffer.from(await file.arrayBuffer()),{signal:abort.signal});
    if(!res.destroyed)return json(res,200,{text,name});
   }catch(error){if(!res.destroyed)throw error;}
   finally{clearTimeout(uploadTimer);res.off('close',onClose);}
  });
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
   const game=await getVisibleGame(i.game,p.id);if(!game)return json(res,404,{error:'Game not found'});if(game.scope==='community'&&!i.licenseGranted)return json(res,400,{error:'Confirm the CC BY-SA grant for your original community contribution.'});await requireEntitlement(p);if(!config(p).key)return json(res,400,{error:'The server OpenRouter API key is not configured.'});const id=await enqueue(p.id,i.game,'ingestion',{path:i.path,source:i.source||'',text:i.text||'',fetchSource:!!i.fetchSource,licenseGranted:game.scope==='community'&&!!i.licenseGranted});return json(res,202,{id,status:'queued'});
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
  if(path==='/api/admin/background'&&method==='GET')return json(res,200,{knowledgeCommit:gitCommit(),
   outbox:(await query("SELECT status,count(*)::int AS count,EXTRACT(EPOCH FROM now()-min(created_at))::int AS oldest_seconds FROM chat_outbox GROUP BY status")).rows,
   publications:(await query("SELECT status,count(*)::int AS count FROM community_publications GROUP BY status")).rows,
   jobs:(await query("SELECT kind,status,count(*)::int AS count FROM jobs WHERE kind IN ('memory','gap','ingestion','proposal') AND status IN ('queued','running','failed') GROUP BY kind,status")).rows
  });
  if(path==='/api/admin/gaps'&&method==='GET')return json(res,200,(await query('SELECT * FROM knowledge_gaps WHERE player_id=$1 ORDER BY updated_at DESC LIMIT 100',[p.id])).rows);
  const gap=path.match(/^\/api\/admin\/gaps\/([a-f0-9-]{36})$/);
  if(gap&&method==='POST'){const {status}=z.object({status:z.enum(['open','resolved','dismissed'])}).parse(await body(req));await query('UPDATE knowledge_gaps SET status=$1,updated_at=now() WHERE id=$2 AND player_id=$3',[status,gap[1],p.id]);return json(res,200,{ok:true});}
  if(path==='/api/admin/jobs'&&method==='GET'&&new URL(req.url,'http://localhost').searchParams.get('summary')==='1'){
   const params=new URL(req.url,'http://localhost').searchParams,page=summaryPage(params);
   const projection="SELECT j.id,j.game_id,j.kind,j.status,j.created_at,j.error,j.payload->>'path' AS path,g.title,cp.status AS publication_status,cp.pr_number,cp.error AS publication_error,jsonb_build_object('summary',j.result->>'summary','path',j.result->>'path','evaluation',j.result->'evaluation') AS result FROM jobs j JOIN games g ON g.id=j.game_id LEFT JOIN community_publications cp ON cp.id=j.id WHERE g.scope='community' AND j.kind IN ('ingestion','game','source','hub')";
   const order="(status='review') DESC,created_at DESC,id";
   if(params.has('ids')){
    const ids=z.array(z.uuid()).min(1).max(50).parse(params.get('ids').split(','));
    return json(res,200,(await query(projection+' AND j.id=ANY($1::uuid[])', [ids])).rows);
   }
   if(page){
    const game=new URL(req.url,'http://localhost').searchParams.get('game');
    const values=game?[gameIdSchema.parse(game)]:[];
    return json(res,200,await fetchSummaryPage(query,projection+(game?' AND j.game_id=$1':''),values,page,'created_at DESC,id',["result->>'summary'","title","coalesce(result->>'path',path)"],{state:summaryStateSql({publication:true})}));
   }
   return json(res,200,(await query("SELECT * FROM ("+projection+") ranked ORDER BY "+order+" LIMIT 200")).rows);
  }
  if(path==='/api/admin/jobs'&&method==='GET')return json(res,200,(await query("SELECT j.id,j.game_id,j.kind,j.status,j.payload->>'source' AS source,j.payload->>'url' AS url,j.result,j.error,j.created_at,j.reviewed_at,cp.status AS publication_status,cp.pr_number,cp.error AS publication_error,(j.payload->>'licenseGranted'='true') AS license_granted,g.title,g.publication,CASE WHEN j.kind='game' THEN g.logo ELSE '' END AS logo,p.email AS contributor FROM jobs j JOIN games g ON g.id=j.game_id JOIN players p ON p.id=j.player_id LEFT JOIN community_publications cp ON cp.id=j.id WHERE g.scope='community' AND j.kind IN ('ingestion','game','source','hub') ORDER BY (j.status='review') DESC,j.created_at DESC LIMIT 200")).rows);
  if(path==='/api/admin/proposals'&&method==='GET')return json(res,200,await listProposals({viewerId:p.id,includeAll:true,page:requiredSummaryPage(new URL(req.url,'http://localhost').searchParams)}));
  const publication=path.match(/^\/api\/admin\/publications\/([a-f0-9-]{36})$/);
  if(publication&&method==='GET')return json(res,200,await publicationStatus(publication[1]));
  if(publication&&method==='POST'){if(!await retryPublication(publication[1]))return json(res,409,{error:'No failed publication to retry.'});return json(res,200,{ok:true});}
  const proposalReview=path.match(/^\/api\/admin\/proposals\/([a-f0-9-]{36})\/(approve|reject|request-changes)$/);
  if(proposalReview&&method==='POST'){
   const {reason}=z.object({reason:z.string().trim().max(1000).optional().default('')}).parse(await body(req));
   const result=await reviewProposal(proposalReview[1],p.id,proposalReview[2],{reason});
   if(result.status==='stale')return json(res,409,{error:'Document changed; this submission is stale and cannot overwrite newer revisions.',...result});
   return json(res,200,{ok:true,...result});
  }
  const j=path.match(/^\/api\/admin\/jobs\/([a-f0-9-]{36})\/(approve|reject|retry)$/);
  if(j&&method==='POST'){const input=z.object({licenseVerified:z.boolean().optional()}).parse(await body(req));const result=await reviewContribution(j[1],p.id,j[2],input);return json(res,200,{ok:true,...result});}
 }
 return json(res,404,{error:'Not found'});
 }catch(e){if(res.headersSent){res.end();return;}if(e instanceof z.ZodError)return json(res,400,{error:e.issues.map(x=>x.message).join('; ')});if(e.retryAfter)res.setHeader('Retry-After',String(e.retryAfter));if(!e.status||e.status>=500)console.error('HTTP request failed:',e.code||e.name||'Error');json(res,e.status||500,{error:e.status?e.message:'Request failed. Check server logs.',...(e.code?{code:e.code}:{})});}
})));
process.once('SIGTERM',()=>lifecycle.shutdown(server,'SIGTERM'));
process.once('SIGINT',()=>lifecycle.shutdown(server,'SIGINT'));
server.listen(port,'0.0.0.0',()=>console.log('BetterGaming listening on '+port));

import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { pipeUIMessageStreamToResponse } from 'ai';
import { createChatStream } from './chat-stream.mjs';
import { readFile,stat } from 'node:fs/promises';
import { resolve,extname,sep } from 'node:path';
import { z } from 'zod';
import { query,init,memory,enqueue,ensurePlayerGame } from './store.mjs';
import { encrypt } from './security.mjs';
import { initAuth,getPlayer,authNodeHandler,mcpNodeHandler } from './auth.mjs';
import { config,chat,defaultModel,listModels } from './model.mjs';
import { gameIdSchema,documentPathSchema } from './knowledge.mjs';
import { workerTick,approveJob } from './jobs.mjs';
const port=Number(process.env.PORT||3000), origin=process.env.APP_ORIGIN||'http://localhost:3000', secure=origin.startsWith('https:');
if(!process.env.DATABASE_URL)throw Error('DATABASE_URL is required');
if(!process.env.APP_SECRET || process.env.APP_SECRET.length<32)throw Error('APP_SECRET must have at least 32 characters');
await init();
await initAuth();
const interval=setInterval(()=>void workerTick(),1500);interval.unref();
const json=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
async function body(req){const chunks=[];let total=0;for await(const c of req){total+=c.length;if(total>1500000)throw Object.assign(Error('Request too large'),{status:413});chunks.push(c);}try{return JSON.parse(Buffer.concat(chunks).toString()||'{}');}catch{throw Object.assign(Error('Invalid JSON'),{status:400});}}
const safeModel=z.string().regex(/^[a-z0-9._-]+\/[a-zA-Z0-9._:-]+$/).max(120);
const activeChats=new Set();
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'};
async function staticFile(req,res,path){const root=resolve('dist');const abs=resolve(root,'.'+path);if(abs!==root&&!abs.startsWith(root+sep))return json(res,403,{error:'Forbidden'});let file=abs;try{if(!(await stat(file)).isFile())file=resolve(root,'index.html');}catch{file=resolve(root,'index.html');}try{const data=await readFile(file);res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Cache-Control':file.includes('/assets/')?'public, max-age=31536000, immutable':'no-cache'});res.end(data);}catch{json(res,503,{error:'Run npm run build first.'});}}
const server=createServer(async(req,res)=>{
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://imgs.search.brave.com; connect-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'self'");
 const path=new URL(req.url,'http://localhost').pathname,method=req.method;
 try{
 if(path==='/health'){return json(res,200,{ok:true});}
 if(path==='/mcp')return mcpNodeHandler(req,res);
 if(path.startsWith('/api/auth/')||path.startsWith('/.well-known/')){
  if(path.includes('/sign-up')||path.includes('/change-email')||path.includes('/delete-user'))return json(res,403,{error:'Registration and account management are disabled.'});
  return authNodeHandler(req,res);
 }
 if(!path.startsWith('/api/'))return staticFile(req,res,path);
 if(method!=='GET' && req.headers.origin && req.headers.origin!==origin && !(process.env.NODE_ENV!=='production'&&req.headers.origin==='http://localhost:5173'))return json(res,403,{error:'Origin not allowed'});
 const p=await getPlayer(req);if(!p)return json(res,401,{error:'Sign in required'});
 if(path==='/api/me'&&method==='GET')return json(res,200,{email:p.email,admin:p.admin,hasKey:!!(p.encrypted_key||process.env.OPENROUTER_API_KEY),chatModel:p.chat_model||process.env.CHAT_MODEL||defaultModel,processingModel:p.processing_model||process.env.PROCESSING_MODEL||defaultModel});
 if(path==='/api/models'&&method==='GET')return json(res,200,await listModels());
 if(path==='/api/settings'&&method==='POST'){
  const i=z.object({key:z.string().max(300).optional(),chatModel:safeModel,processingModel:safeModel}).parse(await body(req));await query('UPDATE players SET encrypted_key=COALESCE($1,encrypted_key),chat_model=$2,processing_model=$3 WHERE id=$4',[i.key?encrypt(i.key):null,i.chatModel,i.processingModel,p.id]);return json(res,200,{ok:true});
 }
 if(path==='/api/games'&&method==='GET')return json(res,200,(await query('SELECT g.*,COALESCE(pg.progress,\'\') AS progress FROM games g LEFT JOIN player_games pg ON g.id=pg.game_id AND pg.player_id=$1 ORDER BY title',[p.id])).rows);
 const match=path.match(/^\/api\/games\/([a-z0-9-]+)\/(state|chat|memory|documents|sources)$/);
 if(match){const game=gameIdSchema.parse(match[1]),action=match[2];const gameRecord=(await query('SELECT title FROM games WHERE id=$1',[game])).rows[0];if(!gameRecord)return json(res,404,{error:'Game not found'});await ensurePlayerGame(p.id,game);
  if(action==='state'&&method==='GET')return json(res,200,{...(await memory(p.id,game)),messages:(await query('SELECT id,role,content,ui,live_sources FROM messages WHERE player_id=$1 AND game_id=$2 ORDER BY id DESC LIMIT 100',[p.id,game])).rows.reverse(),savedSources:(await query('SELECT url FROM knowledge_sources WHERE game_id=$1',[game])).rows.map(r=>r.url)});
  if(action==='sources'&&method==='GET')return json(res,200,(await query('SELECT id,url,title,kind,thumbnail,created_at FROM knowledge_sources WHERE game_id=$1 ORDER BY created_at DESC',[game])).rows);
  if(action==='sources'&&method==='POST'){
   if(!p.admin)return json(res,403,{error:'Admin only'});
   const {id}=z.object({id:z.uuid()}).parse(await body(req));
   const source=(await query("SELECT entry.source FROM messages CROSS JOIN LATERAL jsonb_array_elements(live_sources) AS entry(source) WHERE player_id=$1 AND game_id=$2 AND role='assistant' AND entry.source->>'id'=$3 LIMIT 1",[p.id,game,id])).rows[0]?.source;
   if(!source)return json(res,404,{error:'Source not found in your conversation'});
   await query('INSERT INTO knowledge_sources(id,game_id,url,title,kind,thumbnail,added_by) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(game_id,url) DO NOTHING',[randomUUID(),game,source.url,source.title,source.kind,source.thumbnail,p.id]);
   return json(res,200,{ok:true,url:source.url});
  }
  if(action==='documents'&&method==='GET')return json(res,200,(await query('SELECT path,markdown,revision,updated_at FROM documents WHERE game_id=$1 ORDER BY path',[game])).rows);
  if(action==='memory'&&method==='POST'){const i=z.object({memory:z.string().max(12000),progress:z.string().max(1000)}).parse(await body(req));await query('UPDATE player_games SET memory=$1,progress=$2,memory_revision=memory_revision+1 WHERE player_id=$3 AND game_id=$4',[i.memory,i.progress,p.id,game]);return json(res,200,{ok:true});}
  if(action==='chat'&&method==='POST'){
   const i=z.object({message:z.string().trim().min(1).max(12000)}).parse(await body(req)),c=config(p);if(!c.key)return json(res,400,{error:'Add your OpenRouter API key in Settings.'});const lock=p.id+':'+game;if(activeChats.has(lock))return json(res,409,{error:'A reply is still in progress.'});activeChats.add(lock);
   try{await query("INSERT INTO messages(player_id,game_id,role,content) VALUES($1,$2,'user',$3)",[p.id,game,i.message]);const history=(await query('SELECT role,content FROM messages WHERE player_id=$1 AND game_id=$2 ORDER BY id DESC LIMIT 20',[p.id,game])).rows.reverse();
   const abort=new AbortController(),onClose=()=>{if(!res.writableEnded)abort.abort();};
   res.once('close',onClose);
   try{
    const stream=createChatStream(async emit=>{
     const answer=await chat({c,game,gameTitle:gameRecord.title,history,mem:await memory(p.id,game),emit,signal:abort.signal});
     if(abort.signal.aborted)throw Error('Client disconnected.');
     await query("INSERT INTO messages(player_id,game_id,role,content,ui,live_sources) VALUES($1,$2,'assistant',$3,$4,$5)",[p.id,game,answer.content,JSON.stringify(answer.ui),JSON.stringify(answer.liveSources||[])]);
     await enqueue(p.id,game,'memory',{question:i.message,answer:answer.content});
     if(p.admin)await enqueue(p.id,game,'gap',{question:i.message,answer:answer.content,evidence:answer.evidence,liveSources:answer.liveSources?.map(({url,title})=>({url,title}))});
     return answer;
    });
    await pipeUIMessageStreamToResponse({response:res,stream,headers:{'X-Accel-Buffering':'no','Cache-Control':'no-cache'},keepAliveMs:15000});
   }finally{res.off('close',onClose);}
   }finally{activeChats.delete(lock);}return;
  }
 }
 if(path.startsWith('/api/admin/')){if(!p.admin)return json(res,403,{error:'Admin only'});
  if(path==='/api/admin/gaps'&&method==='GET')return json(res,200,(await query('SELECT * FROM knowledge_gaps WHERE player_id=$1 ORDER BY updated_at DESC LIMIT 100',[p.id])).rows);
  const gap=path.match(/^\/api\/admin\/gaps\/([a-f0-9-]{36})$/);
  if(gap&&method==='POST'){const {status}=z.object({status:z.enum(['open','resolved','dismissed'])}).parse(await body(req));await query('UPDATE knowledge_gaps SET status=$1,updated_at=now() WHERE id=$2 AND player_id=$3',[status,gap[1],p.id]);return json(res,200,{ok:true});}
  if(path==='/api/admin/jobs'&&method==='GET')return json(res,200,(await query("SELECT id,game_id,kind,status,payload->>'source' AS source,payload->>'path' AS path,result,error,created_at FROM jobs WHERE player_id=$1 AND kind='ingestion' ORDER BY created_at DESC LIMIT 50",[p.id])).rows);
  if(path==='/api/admin/transcribe'&&method==='POST'){
   if(!process.env.TRANSCRIPTION_URL)return json(res,503,{error:'Configure TRANSCRIPTION_URL and TRANSCRIPTION_API_KEY on the server to enable audio transcription.'});
   if(!req.headers['content-type']?.startsWith('multipart/form-data;'))return json(res,400,{error:'Audio upload must use multipart/form-data.'});
   const chunks=[];let total=0;for await(const c of req){total+=c.length;if(total>25*1024*1024)return json(res,413,{error:'Audio upload exceeds 25 MB.'});chunks.push(c);}
   const result=await fetch(process.env.TRANSCRIPTION_URL,{method:'POST',headers:{'Content-Type':req.headers['content-type'],...(process.env.TRANSCRIPTION_API_KEY?{Authorization:'Bearer '+process.env.TRANSCRIPTION_API_KEY}:{})},body:Buffer.concat(chunks),signal:AbortSignal.timeout(180000)});
   if(!result.ok)return json(res,502,{error:'Transcription service returned '+result.status});
   const parsed=await result.json();if(typeof parsed.text!=='string')return json(res,502,{error:'Transcription service returned no text.'});
   return json(res,200,{text:parsed.text.slice(0,120000)});
  }
  if(path==='/api/admin/ingest'&&method==='POST'){const i=z.object({game:gameIdSchema,path:z.union([documentPathSchema,z.literal('auto')]),source:z.url().max(2000).refine(x=>/^https?:\/\//.test(x)),text:z.string().trim().min(20).max(120000),authorized:z.literal(true)}).parse(await body(req));if(!config(p).key)return json(res,400,{error:'Configure OpenRouter first.'});const id=await enqueue(p.id,i.game,'ingestion',{path:i.path,source:i.source,text:i.text});return json(res,202,{id});}
  const j=path.match(/^\/api\/admin\/jobs\/([a-f0-9-]{36})\/(approve|reject|retry)$/);
  if(j&&method==='POST'){if(j[2]==='approve')await approveJob(j[1],p.id);else await query("UPDATE jobs SET status=$3,updated_at=now() WHERE id=$1 AND player_id=$2 AND kind='ingestion' AND status=$4",[j[1],p.id,j[2]==='reject'?'rejected':'queued',j[2]==='reject'?'review':'failed']);return json(res,200,{ok:true});}
  if(path==='/api/admin/games'&&method==='POST'){const i=z.object({id:gameIdSchema,title:z.string().min(1).max(120),genre:z.string().max(120),description:z.string().max(500)}).parse(await body(req));await query('INSERT INTO games(id,title,genre,description) VALUES($1,$2,$3,$4)',[i.id,i.title,i.genre,i.description]);return json(res,201,{ok:true});}
 }
 return json(res,404,{error:'Not found'});
 }catch(e){if(res.headersSent){res.end();return;}if(e instanceof z.ZodError)return json(res,400,{error:e.issues.map(x=>x.message).join('; ')});console.error(e.message);json(res,e.status||500,{error:e.status?e.message:'Request failed. Check server logs.'});}
});
server.listen(port,'0.0.0.0',()=>console.log('BetterGaming listening on '+port));

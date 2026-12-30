import {createHmac,randomUUID} from 'node:crypto';
import {isIP} from 'node:net';
import {query} from './store.mjs';
import {transaction} from './community.mjs';

const rules={
 network:['HTTP_RATE_NETWORK',600,60],
 public:['HTTP_RATE_PUBLIC',240,60],
 auth:['HTTP_RATE_AUTH',60,60],
 mcpNetwork:['HTTP_RATE_MCP_NETWORK',180,60],
 mcpAccount:['HTTP_RATE_MCP_ACCOUNT',120,60],
 accountRead:['HTTP_RATE_ACCOUNT_READ',240,60],
 accountWrite:['HTTP_RATE_ACCOUNT_WRITE',60,60],
 chat:['HTTP_RATE_CHAT',15,600],
 chatDaily:['HTTP_RATE_CHAT_DAILY',100,86400],
 chatGlobalDaily:['HTTP_RATE_CHAT_GLOBAL_DAILY',500,86400],
};
function bounded(name,fallback,max,env=process.env){
 const raw=env[name],n=Number(raw);
 return raw!==undefined&&raw!==''&&Number.isInteger(n)&&n>=1&&n<=max?n:fallback;
}
export function policy(bucket,env=process.env){
 const rule=rules[bucket];if(!rule)throw Error('Unknown rate limit bucket');
 return {limit:bounded(rule[0],rule[1],100000,env),seconds:rule[2]};
}
const rejected=(message,seconds,code='rate_limit_reached')=>Object.assign(Error(message),{status:429,retryAfter:seconds,code});
function normalizeIp(value){
 if(typeof value!=='string')return null;
 const clean=value.trim().replace(/^::ffff:/i,'');
 return isIP(clean)?clean.toLowerCase():null;
}
export function clientAddress(req,env=process.env){
 const peer=normalizeIp(req.socket?.remoteAddress)||'unknown';
 // Default: ignore untrusted forwarding headers. With N trusted proxy hops,
 // select the Nth address from the right of X-Forwarded-For.
 const hops=bounded('RATE_LIMIT_TRUST_PROXY_HOPS',0,10,env);
 if(!hops||typeof req.headers?.['x-forwarded-for']!=='string')return peer;
 const chain=req.headers['x-forwarded-for'].split(',');
 return chain.length>=hops?normalizeIp(chain[chain.length-hops])||peer:peer;
}
export function rateKey(identity,secret=process.env.APP_SECRET){
 if(typeof secret!=='string'||secret.length<32)throw Error('APP_SECRET is required for rate limiting');
 return createHmac('sha256',secret).update(String(identity)).digest('hex');
}
export function networkBucket(path,method){
 if(path==='/health')return null;
 if(path==='/mcp')return 'mcpNetwork';
 if(path.startsWith('/api/auth/'))return 'auth';
 if(path.startsWith('/.well-known/')||path.startsWith('/api/community/')&&method==='GET'||path.startsWith('/api/public/'))return 'public';
 return path.startsWith('/api/')?'network':null;
}
export async function enforceRate(bucket,identity,{sql=query,env=process.env}={}){
 const {limit,seconds}=policy(bucket,env);
 const {rows}=await sql(`INSERT INTO http_rate_windows(bucket,subject,window_start,hits)
 VALUES($1,$2,to_timestamp(floor(extract(epoch FROM statement_timestamp())/$3::int)*$3::int),1)
 ON CONFLICT(bucket,subject,window_start) DO UPDATE SET hits=http_rate_windows.hits+1
 WHERE http_rate_windows.hits<$4
 RETURNING hits`,[bucket,rateKey(identity,env.APP_SECRET),seconds,limit]);
 if(!rows.length)throw rejected('Too many requests. Please try again later.',seconds);
 return rows[0].hits;
}
// Personal then global admission in one statement. If the personal bucket
// rejects, global is untouched; if global rejects, personal remains charged.
export async function enforceChatDailyRates(playerId,{sql=query,env=process.env}={}){
 const personal=policy('chatDaily',env),global=policy('chatGlobalDaily',env);
 const {rows:[result]}=await sql(`WITH personal AS (
  INSERT INTO http_rate_windows(bucket,subject,window_start,hits)
  VALUES('chatDaily',$1,to_timestamp(floor(extract(epoch FROM statement_timestamp())/$3::int)*$3::int),1)
  ON CONFLICT(bucket,subject,window_start) DO UPDATE SET hits=http_rate_windows.hits+1
   WHERE http_rate_windows.hits<$4 RETURNING hits
 ), overall AS (
  INSERT INTO http_rate_windows(bucket,subject,window_start,hits)
  SELECT 'chatGlobalDaily',$2,to_timestamp(floor(extract(epoch FROM statement_timestamp())/$5::int)*$5::int),1 FROM personal WHERE true
  ON CONFLICT(bucket,subject,window_start) DO UPDATE SET hits=http_rate_windows.hits+1
   WHERE http_rate_windows.hits<$6 RETURNING hits
 ) SELECT EXISTS(SELECT 1 FROM personal) AS personal,EXISTS(SELECT 1 FROM overall) AS overall`,[rateKey(playerId,env.APP_SECRET),rateKey('global',env.APP_SECRET),personal.seconds,personal.limit,global.seconds,global.limit]);
 if(!result.personal)throw rejected('Too many requests. Please try again later.',personal.seconds);
 if(!result.overall)throw rejected('Too many requests. Please try again later.',global.seconds);
}
export async function cleanRateLimits(sql=query){
 await Promise.all([
  sql("DELETE FROM http_rate_windows WHERE (bucket IN ('chatDaily','chatGlobalDaily') AND window_start<now()-interval '2 days') OR (bucket NOT IN ('chatDaily','chatGlobalDaily') AND window_start<now()-interval '2 hours')"),
  sql("DELETE FROM active_chat_leases WHERE expires_at<=now()")
 ]);
}
export async function reserveChatLease(playerId,run=transaction,env=process.env){
 const playerLimit=bounded('CHAT_MAX_ACTIVE_PER_PLAYER',1,20,env),globalLimit=bounded('CHAT_MAX_ACTIVE_GLOBAL',8,500,env);
 return run(async sql=>{
  // Keep the lock as a separate statement: after waiting, READ COMMITTED
  // must take a fresh snapshot before counting and conditionally inserting.
  await sql('SELECT pg_advisory_xact_lock(1650947134)');
  const id=randomUUID();
  const {rows:[result]}=await sql(`WITH counts AS (
   SELECT count(*) FILTER(WHERE player_id=$1)::int AS player,count(*)::int AS global
   FROM active_chat_leases WHERE expires_at>statement_timestamp()
  ), reserved AS (
   INSERT INTO active_chat_leases(id,player_id,expires_at)
   SELECT $2,$1,statement_timestamp()+interval '5 minutes' FROM counts WHERE player<$3 AND global<$4 RETURNING id
  ) SELECT counts.*,(SELECT id FROM reserved) AS id FROM counts`,[playerId,id,playerLimit,globalLimit]);
  if(result.player>=playerLimit)throw rejected('Another reply is still in progress. Please wait.',10,'chat_concurrency');
  if(result.global>=globalLimit)throw rejected('The chat service is busy. Please try again shortly.',10,'chat_capacity');
  if(result.id!==id)throw Error('Chat lease reservation failed');
  return id;
 });
}
export async function releaseChatLease(id,sql=query){
 if(id)await sql('DELETE FROM active_chat_leases WHERE id=$1',[id]);
}

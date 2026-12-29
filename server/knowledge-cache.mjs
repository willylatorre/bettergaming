// Bounded, revision-invalidated in-memory cache for hot knowledge queries.
// It stores only small bounded responses (top excerpts, document metadata,
// one document at a time), never a full game corpus. Busy games stay hot;
// idle games are evicted by LRU and misses are single-flighted per key.

function positiveInt(value,fallback){
 const n=Number(value);
 return Number.isFinite(n)&&n>=1?Math.floor(n):fallback;
}

const defaults={
 maxEntries:positiveInt(process.env.KNOWLEDGE_CACHE_MAX_ENTRIES,1000),
 maxBytes:positiveInt(process.env.KNOWLEDGE_CACHE_MAX_BYTES,32*1024*1024),
 ttlMs:positiveInt(process.env.KNOWLEDGE_CACHE_TTL_MS,60000)
};

function byteSize(value){
 try{return Buffer.byteLength(JSON.stringify(value));}catch{return 0;}
}

export function createKnowledgeCache({maxEntries=defaults.maxEntries,maxBytes=defaults.maxBytes,ttlMs=defaults.ttlMs,now=Date.now}={}){
 const entries=new Map();
 const gameKeys=new Map();
 const pending=new Map();
 const gameVersions=new Map();
 let epoch=0,totalBytes=0;
 const stats={hits:0,misses:0,deduped:0,evictions:0,invalidations:0};

 function track(gameId,key){
  if(!gameId)return;
  let keys=gameKeys.get(gameId);
  if(!keys){keys=new Set();gameKeys.set(gameId,keys);}
  keys.add(key);
 }
 function untrack(gameId,key){
  if(!gameId)return;
  const keys=gameKeys.get(gameId);
  if(!keys)return;
  keys.delete(key);
  if(!keys.size)gameKeys.delete(gameId);
 }
 function remove(key){
  const entry=entries.get(key);
  if(!entry)return false;
  entries.delete(key);
  totalBytes-=entry.bytes;
  untrack(entry.gameId,key);
  return true;
 }
 function evict(){
  while(entries.size>maxEntries||totalBytes>maxBytes){
   const oldest=entries.keys().next().value;
   if(oldest===undefined)break;
   remove(oldest);
   stats.evictions++;
  }
 }
 function get(key){
  const entry=entries.get(key);
  if(!entry)return undefined;
  if(entry.expires<=now()){remove(key);return undefined;}
  entries.delete(key);entries.set(key,entry);
  return entry.value;
 }
 function set(key,value,{gameId=null,ttl=ttlMs}={}){
  if(maxEntries<1||maxBytes<1)return false;
  if(entries.has(key))remove(key);
  const bytes=byteSize(value);
  if(bytes>maxBytes)return false;
  entries.set(key,{value,gameId,bytes,expires:now()+ttl});
  totalBytes+=bytes;
  track(gameId,key);
  evict();
  return entries.has(key);
 }
 async function cached(key,{gameId=null,ttl=ttlMs}={},loader){
  const value=get(key);
  if(value!==undefined){stats.hits++;return value;}
  stats.misses++;
  const pendingEpoch=epoch,gameVersion=gameId?(gameVersions.get(gameId)||0):0;
  const pendingKey=key+'@'+pendingEpoch+':'+gameVersion;
  if(pending.has(pendingKey)){stats.deduped++;return pending.get(pendingKey);}
  let loaded;
  try{loaded=loader();}catch(error){loaded=Promise.reject(error);}
  const promise=Promise.resolve(loaded).then(result=>{
   if(epoch===pendingEpoch&&(!gameId||(gameVersions.get(gameId)||0)===gameVersion))set(key,result,{gameId,ttl});
   return result;
  }).finally(()=>pending.delete(pendingKey));
  pending.set(pendingKey,promise);
  return promise;
 }
 function invalidateGame(gameId){
  if(!gameId)return 0;
  gameVersions.set(gameId,(gameVersions.get(gameId)||0)+1);
  stats.invalidations++;
  const keys=gameKeys.get(gameId);
  if(!keys)return 0;
  let count=0;
  for(const key of [...keys])if(remove(key))count++;
  return count;
 }
 function clear(){
  epoch++;
  entries.clear();gameKeys.clear();pending.clear();gameVersions.clear();totalBytes=0;
 }
 function snapshot(){
  return {...stats,entries:entries.size,bytes:totalBytes,pending:pending.size,games:gameKeys.size};
 }
 return {get,set,cached,invalidateGame,clear,stats:snapshot};
}

export const knowledgeCache=createKnowledgeCache();
export function invalidateGameKnowledge(gameId){return knowledgeCache.invalidateGame(gameId);}

import {OpenRouter} from '@openrouter/sdk';
import {query} from './store.mjs';
import {boundMemoryContext,memoryRetrievalLimits} from './memory-retrieval.mjs';

const integer=(value,fallback,min,max)=>{const number=Number(value);return Number.isSafeInteger(number)&&number>=min&&number<=max?number:fallback};
export function vectorConfig(env=process.env){
 const enabled=env.MEMORY_VECTOR_ENABLED==='true' && Boolean(env.MEMORY_EMBEDDING_MODEL?.trim());
 return {enabled,model:env.MEMORY_EMBEDDING_MODEL?.trim()||'',dimensions:integer(env.MEMORY_VECTOR_DIMENSIONS,768,128,2000),minItems:integer(env.MEMORY_VECTOR_MIN_ITEMS,40,1,10000),dailyCalls:integer(env.MEMORY_VECTOR_DAILY_CALLS,100,1,10000),dailyChars:integer(env.MEMORY_VECTOR_DAILY_CHARS,100000,1000,10000000)};
}
// A failed lookup is not permanent: the optional migration may run after
// startup, or the database may briefly be unavailable. Coalesce the lookup.
let schemaCache;
export function vectorSchema(sql=query,{dimensions=vectorConfig().dimensions,now=Date.now}={}){
 if(schemaCache?.sql===sql&&schemaCache.dimensions===dimensions&&now()<schemaCache.expires)return schemaCache.promise;
 const entry={sql,dimensions,expires:Infinity};
 schemaCache=entry;
 entry.promise=Promise.resolve().then(async()=>{
  let namespace=null;
  try{
   const {rows:[row]}=await sql(`SELECT n.nspname AS schema_name, format_type(a.atttypid,a.atttypmod) AS column_type
    FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace cn ON cn.oid=c.relnamespace
    JOIN pg_type t ON t.oid=a.atttypid JOIN pg_namespace n ON n.oid=t.typnamespace
    WHERE cn.nspname=current_schema() AND c.relname='memory_items' AND a.attname='embedding' AND NOT a.attisdropped AND t.typname='vector'`);
   if(row?.schema_name&&row.column_type?.endsWith(`(${dimensions})`))namespace=row.schema_name;
  }catch{}
  entry.expires=namespace?Infinity:now()+60000;
  return namespace;
 });
 return entry.promise;
}
export function vectorLiteral(vector,dimensions){
 if(!Array.isArray(vector)||vector.length!==dimensions||vector.some(n=>typeof n!=='number'||!Number.isFinite(n))||!vector.some(n=>n!==0))throw Error('Invalid embedding dimensions');
 return '['+vector.join(',')+']';
}
async function reserveEmbedding(sql,config){
 const {rowCount}=await sql(`INSERT INTO memory_embedding_usage(day,calls,characters)
 SELECT (now() AT TIME ZONE 'UTC')::date,1,$1
 WHERE $1::int<=$3::int AND $2::int>=1
 ON CONFLICT(day) DO UPDATE SET calls=memory_embedding_usage.calls+1,characters=memory_embedding_usage.characters+EXCLUDED.characters
 WHERE memory_embedding_usage.calls<$2 AND memory_embedding_usage.characters+EXCLUDED.characters<=$3 RETURNING day`,[config.characters,config.dailyCalls,config.dailyChars]);
 return rowCount>0;
}
export async function embed(text,{config=vectorConfig(),sql=query,generate}={}){
 if(!config.enabled||!text||text.length>12000||text.length>config.dailyChars)return null;
 if(!await reserveEmbedding(sql,{...config,characters:text.length}))return null;
 const call=generate||((input)=>new OpenRouter({apiKey:process.env.OPENROUTER_API_KEY,appTitle:'BetterGaming',timeoutMs:8000,retryConfig:{strategy:'none'}}).embeddings.generate({requestBody:{model:config.model,input,dimensions:config.dimensions,encodingFormat:'float'}}));
 const result=await call(text);
 const literal=vectorLiteral(result.data?.[0]?.embedding,config.dimensions);
 console.info('BG_MEMORY_EMBED '+JSON.stringify({tokens:result.usage?.totalTokens??null,cost:result.usage?.cost??null}));
 return literal;
}
const quote=s=>'"'+s.replaceAll('"','""')+'"';
export function vectorNearestSQL(schema){
 const vectorType=quote(schema)+'.vector';
 return `SELECT id,kind,content,evidence,edited_by,status,updated_at FROM memory_items
  WHERE player_id=$1 AND game_id=$2 AND status='active' AND embedding IS NOT NULL
   AND embedding_model=$3 AND embedding_source_updated_at=updated_at
  ORDER BY embedding OPERATOR(${quote(schema)}.<=>) $4::${vectorType},updated_at DESC,id LIMIT $5`;
}
export function fuseMemory(lexical,semantic,limits=memoryRetrievalLimits()){
 const pinned=lexical.filter(x=>x.tier<=2),rest=lexical.filter(x=>x.tier>2),seen=new Set(pinned.map(x=>x.id));
 const scores=new Map();
 const add=(rows,weight)=>rows.forEach((row,index)=>{if(seen.has(row.id))return;const entry=scores.get(row.id)||{row,score:0};entry.score+=weight/(60+index+1);scores.set(row.id,entry)});
 add(rest,1);add(semantic,1);
 const ranked=[...pinned,...[...scores.values()].sort((a,b)=>b.score-a.score||String(b.row.updated_at).localeCompare(String(a.row.updated_at))||String(a.row.id).localeCompare(String(b.row.id))).map(x=>x.row)];
 return ranked.slice(0,limits.maxItems);
}
export async function hybridMemory({playerId,gameId,question,progress,lexical,sql=query,config=vectorConfig(),limits=memoryRetrievalLimits(),schema=vectorSchema,embedQuery=embed}){
 const fallback=()=>boundMemoryContext({progress,items:lexical},limits);
 if(!config.enabled||!question||!process.env.OPENROUTER_API_KEY)return fallback();
 try{
  const namespace=await schema(sql,{dimensions:config.dimensions});if(!namespace)return fallback();
  const count=(await sql("SELECT count(*)::int AS total FROM memory_items WHERE player_id=$1 AND game_id=$2 AND status='active'",[playerId,gameId])).rows[0]?.total||0;
  if(count<config.minItems)return fallback();
  const vector=await embedQuery(question,{config,sql});if(!vector)return fallback();
  const nearest=(await sql(vectorNearestSQL(namespace),[playerId,gameId,config.model,vector,limits.maxItems])).rows;
  return boundMemoryContext({progress,items:fuseMemory(lexical,nearest,limits)},limits);
 }catch{return fallback()}
}
let embeddingRunning=false;
export async function memoryEmbeddingTick(options={}){
 if(embeddingRunning)return;embeddingRunning=true;
 try{return await runEmbeddingTick(options)}finally{embeddingRunning=false}
}
async function runEmbeddingTick({sql=query,config=vectorConfig(),schema=vectorSchema,embedDocument=embed}={}){
 const namespace=config.enabled&&process.env.OPENROUTER_API_KEY?await schema(sql,{dimensions:config.dimensions}):null;
 if(!namespace)return;
 const row=(await sql(`UPDATE memory_items SET embedding_lease_until=now()+interval '2 minutes'
  WHERE id=(SELECT id FROM memory_items WHERE status='active' AND (embedding IS NULL OR embedding_model IS DISTINCT FROM $1 OR embedding_source_updated_at IS DISTINCT FROM updated_at)
   AND (embedding_lease_until IS NULL OR embedding_lease_until<now()) AND (embedding_retry_at IS NULL OR embedding_retry_at<now())
   ORDER BY updated_at DESC,id FOR UPDATE SKIP LOCKED LIMIT 1)
  RETURNING id,player_id,game_id,kind,content,evidence,
   updated_at::text AS source_version,embedding_lease_until::text AS lease_version`,[config.model])).rows[0];
 if(!row)return;
 // The pg driver parses timestamptz into millisecond Dates. Return text at
 // full database precision and cast it back in every compare-and-set.
 const text=[row.kind,row.content,row.evidence].filter(Boolean).join(': ').slice(0,12000);
 const fence=[row.id,row.source_version,row.lease_version];
 let vector;
 try{vector=await embedDocument(text,{config,sql});}
 catch{
  const result=await sql(`UPDATE memory_items SET embedding_lease_until=NULL,embedding_attempts=embedding_attempts+1,
   embedding_retry_at=now()+least(86400, power(2,least(embedding_attempts,10))*60)*interval '1 second'
   WHERE id=$1 AND status='active' AND updated_at=$2::timestamptz AND embedding_lease_until=$3::timestamptz AND embedding_lease_until>now()`,fence);
  return result.rowCount===1?'retry':'stale';
 }
 if(!vector){
  const result=await sql(`UPDATE memory_items SET embedding_lease_until=NULL,embedding_retry_at=now()+interval '1 day'
   WHERE id=$1 AND status='active' AND updated_at=$2::timestamptz AND embedding_lease_until=$3::timestamptz AND embedding_lease_until>now()`,fence);
  return result.rowCount===1?'deferred':'stale';
 }
 const result=await sql(`UPDATE memory_items SET embedding=$1::${quote(namespace)}.vector,embedding_model=$2,embedding_source_updated_at=updated_at,
    embedding_lease_until=NULL,embedding_retry_at=NULL,embedding_attempts=0
    WHERE id=$3 AND status='active' AND updated_at=$4::timestamptz AND embedding_lease_until=$5::timestamptz AND embedding_lease_until>now()`,[vector,config.model,...fence]);
 return result.rowCount===1?'saved':'stale';
}

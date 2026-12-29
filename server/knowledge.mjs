import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { query } from './store.mjs';
import {visibleGames,gameFields,getVisibleGame} from './community.mjs';
import {knowledgeCache} from './knowledge-cache.mjs';
export {knowledgeCache};
export const gameIdSchema=z.string().regex(/^[a-z0-9-]{1,100}$/);
export const documentPathSchema=z.string().regex(/^(?:[a-z0-9][a-z0-9-]*\/)*[a-z0-9][a-z0-9-]*\.md$/);
const categorySchema=z.string().regex(/^[a-z0-9][a-z0-9-]{0,99}$/);
const stopWords=new Set(['the','is','are','where','what','how','can','get','for','with','and','this','that','of','to','in','my','it','do','you','me','at','on']);
export function queryTokens(term){
 return [...new Set(term.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[])].filter(t=>t.length>1&&!stopWords.has(t));
}
export function tsqueryFromTokens(tokens){
 return tokens.map(t=>`'${t}':*`).join(' | ');
}
export function rankDocuments(docs,term,limit=6){
 const tokens=queryTokens(term);
 return docs.map(d=>({ ...d, score:tokens.reduce((s,t)=>s+(d.path.toLowerCase().includes(t)?4:0)+(d.markdown.toLowerCase().includes(t)?1:0),0)})).filter(d=>d.score>0).sort((a,b)=>b.score-a.score||a.path.localeCompare(b.path)).slice(0,limit);
}
// Filter via a GIN-indexed tsvector, rank in PostgreSQL, and return only top
// excerpts so full game corpora never enter Node memory.
const documentSearchSql=`SELECT path,LEFT(markdown,$4) AS markdown,revision,updated_at,license FROM (
 SELECT d.path,d.markdown,d.revision,d.updated_at,d.license,
  (SELECT COALESCE(sum((CASE WHEN strpos(lower(d.path),t.token)>0 THEN 4 ELSE 0 END)+(CASE WHEN strpos(lower(d.markdown),t.token)>0 THEN 1 ELSE 0 END)),0)
   FROM unnest($2::text[]) AS t(token)) AS score
 FROM documents d
 WHERE d.game_id=$1 AND to_tsvector('simple',d.path||' '||d.markdown) @@ to_tsquery('simple',$5)
) ranked WHERE score>0 ORDER BY score DESC,path ASC LIMIT $3`;
const sourceSearchSql=`SELECT url,title,kind,thumbnail FROM (
 SELECT s.url,s.title,s.kind,s.thumbnail,
  (SELECT COALESCE(sum((CASE WHEN strpos(lower(s.title),t.token)>0 THEN 4 ELSE 0 END)+(CASE WHEN strpos(lower(s.url),t.token)>0 THEN 1 ELSE 0 END)),0)
   FROM unnest($2::text[]) AS t(token)) AS score
 FROM knowledge_sources s
 WHERE s.game_id=$1 AND to_tsvector('simple',s.title||' '||s.url) @@ to_tsquery('simple',$4)
) ranked WHERE score>0 ORDER BY score DESC,title ASC,url ASC LIMIT $3`;
export function createKnowledgeServer(playerId=null,sql=query){
 const server=new McpServer({name:'BetterGaming',version:'0.1.0'});
 const register=(name,description,inputSchema,fn)=>server.registerTool(name,{description,inputSchema},async args=>({content:[{type:'text',text:JSON.stringify(args.game&&!await getVisibleGame(args.game,playerId,sql)?{error:'Game not found'}:await fn(args))}]}));
 const cached=(key,gameId,loader)=>knowledgeCache.cached(key,{gameId},loader);
 const categoriesFor=game=>cached(`categories:${game}`,game,async()=>(await sql("SELECT CASE WHEN strpos(path,'/')>0 THEN split_part(path,'/',1) ELSE 'overview' END AS category,count(*)::int AS count FROM documents WHERE game_id=$1 GROUP BY 1 ORDER BY 1",[game])).rows);
 register('list_games','List available game knowledge packages. Use query to search by title or ID and limit/offset to page through large catalogs.',{query:z.string().trim().max(200).optional(),limit:z.number().int().min(1).max(100).optional(),offset:z.number().int().min(0).max(10000000).optional()},async({query:term,limit=50,offset=0})=>{
  const normalized=(term||'').trim().toLowerCase(),tokens=queryTokens(normalized),values=[playerId];
  let filter='';
  if(normalized){
   if(tokens.length){values.push(tsqueryFromTokens(tokens));filter=" AND to_tsvector('simple',g.title||' '||g.id) @@ to_tsquery('simple',$2)";}
   else{values.push(normalized);filter=' AND strpos(lower(g.title||\' \'||g.id),$2)>0';}
  }
  values.push(limit);const limitParam=values.length;
  values.push(offset);const offsetParam=values.length;
  return (await sql('SELECT '+gameFields+' FROM games g WHERE '+visibleGames+filter+' ORDER BY g.title,g.id LIMIT $'+limitParam+' OFFSET $'+offsetParam,values)).rows;
 });
 register('get_game_info','Get complete metadata for one game: internal ID, title, genre, description, scope, publication, release date, logo, category counts, document count, hub/source counts, and document identifiers (paths).',{game:gameIdSchema},async({game})=>cached(`game-info:${game}`,game,async()=>{
  const row=(await sql('SELECT '+gameFields+',(SELECT count(*)::int FROM documents d WHERE d.game_id=g.id) AS document_count,(SELECT count(*)::int FROM knowledge_hubs h WHERE h.game_id=g.id) AS hub_count,(SELECT count(*)::int FROM knowledge_sources s WHERE s.game_id=g.id) AS source_count FROM games g WHERE g.id=$1',[game])).rows[0];
  if(!row)return {error:'Game not found'};
  const categories=await categoriesFor(game);
  const documents=(await sql('SELECT path,revision,updated_at,license FROM documents WHERE game_id=$1 ORDER BY path LIMIT 100',[game])).rows;
  return {game:row,categories,documentCount:row.document_count,documentIds:documents.map(d=>d.path),documents,nextOffset:documents.length<row.document_count?documents.length:null};
 }));
 register('list_documents','List document paths and categories for a game without loading Markdown. Use it to discover categories such as walkthrough or builds, page through all documents, or inspect paths before read_document.',{game:gameIdSchema,category:categorySchema.optional(),query:z.string().trim().max(200).optional(),limit:z.number().int().min(1).max(100).optional(),offset:z.number().int().min(0).max(1000000).optional()},async({game,category,query:term,limit=50,offset=0})=>{
  const normalized=(term||'').trim().toLowerCase();
  return cached(`doc-index:${game}:${category||''}:${normalized}:${limit}:${offset}`,game,async()=>{
   const categoryRows=await categoriesFor(game);
   const conditions=['game_id=$1'],params=[game];
   if(category==='overview')conditions.push("strpos(path,'/')=0");
   else if(category){params.push(category);conditions.push(`split_part(path,'/',1)=$${params.length}`);}
   if(normalized){params.push(normalized);conditions.push(`strpos(lower(path),$${params.length})>0`);}
   const where=conditions.join(' AND ');
   const total=(await sql('SELECT count(*)::int AS total FROM documents WHERE '+where,params)).rows[0]?.total||0;
   const documentParams=[...params,limit,offset];
   const documents=(await sql('SELECT path,revision,updated_at,license FROM documents WHERE '+where+' ORDER BY path LIMIT $'+(params.length+1)+' OFFSET $'+(params.length+2),documentParams)).rows;
   return {game,categories:categoryRows,documents,total,nextOffset:offset+documents.length<total?offset+documents.length:null};
  });
 });
 register('search_knowledge','Find relevant, sourced Markdown documents for a specific game. Results may be incomplete; use list_documents to browse categories and paths if a search misses.',{game:gameIdSchema,query:z.string().min(1).max(1000)},async({game,query:term})=>{
  const tokens=queryTokens(term);
  if(!tokens.length)return [];
  const key=`doc-search:${game}:${[...tokens].sort().join(' ')}`;
  return cached(key,game,async()=> (await sql(documentSearchSql,[game,tokens,6,10000,tsqueryFromTokens(tokens)])).rows);
 });
 register('read_document','Read one exact game document, including its source URLs.',{game:gameIdSchema,path:documentPathSchema},async({game,path})=>cached(`doc:${game}:${path}`,game,async()=>(await sql('SELECT path,markdown,revision,updated_at,license FROM documents WHERE game_id=$1 AND path=$2',[game,path])).rows[0]||{error:'Document not found'}));
 register('search_sources','Find previously saved source links for a game. These are trusted bookmarks, not verified factual documents.',{game:gameIdSchema,query:z.string().min(1).max(1000)},async({game,query:term})=>{
  const tokens=queryTokens(term);
  if(!tokens.length)return [];
  const key=`source-search:${game}:${[...tokens].sort().join(' ')}`;
  return cached(key,game,async()=> (await sql(sourceSearchSql,[game,tokens,6,tsqueryFromTokens(tokens)])).rows);
 });
 register('list_knowledge_hubs','List approved prioritized source sites and pages for a game. Check these before broad live search.',{game:gameIdSchema},async({game})=>cached(`hubs:${game}`,game,async()=>(await sql('SELECT url,title FROM knowledge_hubs WHERE game_id=$1 ORDER BY created_at LIMIT 100',[game])).rows));
 return server;
}

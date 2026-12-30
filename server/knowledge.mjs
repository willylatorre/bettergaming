import {gitBacked,gitCommit,gitList,gitSearch,gitDocument,gitLinksFor} from './community-git.mjs';
import {rankPublicSources} from './community-links.mjs';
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
 return [...new Set(term.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[])].filter(t=>t.length>1&&t.length<=80&&!stopWords.has(t)).slice(0,24);
}
export function tsqueryFromTokens(tokens){
 return tokens.map(t=>`'${t}':*`).join(' | ');
}
// Filter via a GIN-indexed tsvector, rank in PostgreSQL, and return only top
// excerpts so full game corpora never enter Node memory.
const documentSearchSql=`WITH scored AS (
 SELECT s.path,s.revision,s.section_index,s.heading,s.markdown,s.start_line,s.end_line,
  s.section_sources,s.document_sources,d.updated_at,d.license,
  m.matched_terms,m.body_matches,m.heading_matches,
  cardinality(m.matched_terms)*8+m.heading_matches*4+m.body_matches*2+m.path_matches+
   ts_rank_cd(s.search_vector,to_tsquery('simple',$3)) AS score
 FROM document_sections s
 JOIN documents d ON d.game_id=s.game_id AND d.path=s.path AND d.revision=s.revision
 CROSS JOIN LATERAL (
  SELECT ARRAY(SELECT token FROM unnest($2::text[]) t(token)
   WHERE strpos(lower(s.heading),token)>0 OR strpos(lower(s.markdown),token)>0 OR strpos(lower(s.path),token)>0) AS matched_terms,
   count(*) FILTER (WHERE strpos(lower(s.markdown),token)>0)::int AS body_matches,
   count(*) FILTER (WHERE strpos(lower(s.heading),token)>0)::int AS heading_matches,
   count(*) FILTER (WHERE strpos(lower(s.path),token)>0)::int AS path_matches
  FROM unnest($2::text[]) t(token)
 ) m
 WHERE s.game_id=$1 AND s.search_vector @@ to_tsquery('simple',$3)
), ranked AS (
 SELECT *,row_number() OVER(PARTITION BY path ORDER BY score DESC,section_index) AS per_path FROM scored
), top_sections AS (
 SELECT * FROM ranked WHERE score>0 AND per_path<=3 ORDER BY score DESC,path,section_index LIMIT 6
)
SELECT s.path,s.revision,s.section_index,s.heading,s.markdown,s.start_line,s.end_line,s.section_sources,
 s.document_sources,s.updated_at,s.license,s.matched_terms,s.body_matches,s.heading_matches,s.score,
 jsonb_strip_nulls(jsonb_build_object('url',r.provenance->>'url','method',r.provenance->>'method')) AS provenance
FROM top_sections s LEFT JOIN document_revisions r ON r.game_id=$1 AND r.path=s.path AND r.revision=s.revision
ORDER BY s.score DESC,s.path,s.section_index`;
const sourceSearchSql=`SELECT url,title,kind,thumbnail FROM (
 SELECT s.url,s.title,s.kind,s.thumbnail,
  (SELECT COALESCE(sum((CASE WHEN strpos(lower(s.title),t.token)>0 THEN 4 ELSE 0 END)+(CASE WHEN strpos(lower(s.url),t.token)>0 THEN 1 ELSE 0 END)),0)
   FROM unnest($2::text[]) AS t(token)) AS score
 FROM knowledge_sources s
 WHERE s.game_id=$1 AND to_tsvector('simple',s.title||' '||s.url) @@ to_tsquery('simple',$4)
) ranked WHERE score>0 ORDER BY score DESC,title ASC,url ASC LIMIT $3`;
export function createKnowledgeServer(playerId=null,sql=query){
 const server=new McpServer({name:'BetterGaming',version:'0.1.0'});
 const register=(name,description,inputSchema,fn)=>server.registerTool(name,{description,inputSchema},async args=>{
  const gameRecord=args.game?await getVisibleGame(args.game,playerId,sql):null;
  return {content:[{type:'text',text:JSON.stringify(args.game&&!gameRecord?{error:'Game not found'}:await fn(args,gameRecord))}]};
 });
 const cached=(key,gameId,loader)=>knowledgeCache.cached(key,{gameId},loader);
 const categoriesFor=(game,version)=>cached(`categories:${game}:${version}`,game,async()=>(await sql("SELECT CASE WHEN strpos(path,'/')>0 THEN split_part(path,'/',1) ELSE 'overview' END AS category,count(*)::int AS count FROM documents WHERE game_id=$1 GROUP BY 1 ORDER BY 1",[game])).rows);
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
 register('get_game_info','Get complete metadata for one game: internal ID, title, genre, description, scope, publication, release date, logo, category counts, document count, hub/source counts, and document identifiers (paths).',{game:gameIdSchema},async({game},record)=>cached(`game-info:${game}:${gitBacked(record)?gitCommit():record.knowledge_revision??0}`,game,async()=>{
  const row=(await sql('SELECT '+gameFields+',(SELECT count(*)::int FROM documents d WHERE d.game_id=g.id) AS document_count,(SELECT count(*)::int FROM knowledge_hubs h WHERE h.game_id=g.id) AS hub_count,(SELECT count(*)::int FROM knowledge_sources s WHERE s.game_id=g.id) AS source_count FROM games g WHERE g.id=$1',[game])).rows[0];
  if(!row)return {error:'Game not found'};
  if(gitBacked(record)){const listed=gitList(game),count=listed.total;const hubs=gitLinksFor(game,record,'hub'),sources=gitLinksFor(game,record,'source');return {game:{...row,document_count:count,...(hubs===null?{}:{hub_count:hubs.length,source_count:sources.length})},categories:listed.categories,documentCount:count,documentIds:listed.documents.map(d=>d.path),documents:listed.documents,nextOffset:listed.nextOffset};}
  const categories=await categoriesFor(game,record.knowledge_revision??0);
  const documents=(await sql('SELECT path,revision,updated_at,license FROM documents WHERE game_id=$1 ORDER BY path LIMIT 100',[game])).rows;
  return {game:row,categories,documentCount:row.document_count,documentIds:documents.map(d=>d.path),documents,nextOffset:documents.length<row.document_count?documents.length:null};
 }));
 register('list_documents','List document paths and categories for a game without loading Markdown. Use it to discover categories such as walkthrough or builds, page through all documents, or inspect paths before read_document.',{game:gameIdSchema,category:categorySchema.optional(),query:z.string().trim().max(200).optional(),limit:z.number().int().min(1).max(100).optional(),offset:z.number().int().min(0).max(1000000).optional()},async({game,category,query:term,limit=50,offset=0},record)=>{
  const normalized=(term||'').trim().toLowerCase();
  return cached(`doc-index:${game}:${gitBacked(record)?gitCommit():record.knowledge_revision??0}:${category||''}:${normalized}:${limit}:${offset}`,game,async()=>{
   if(gitBacked(record))return gitList(game,{category,query:normalized,limit,offset});
   const categoryRows=await categoriesFor(game,record.knowledge_revision??0);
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
 register('search_knowledge','Find relevant exact Markdown sections, with heading, line range, matched terms, and source URLs. Section sources are local links; document sources and revision provenance are broader attribution, not proof of each claim. If results miss, search again or browse document paths.',{game:gameIdSchema,query:z.string().min(1).max(1000)},async({game,query:term},record)=>{
  const tokens=queryTokens(term);
  if(!tokens.length)return [];
  const key=`doc-search:${game}:${gitBacked(record)?gitCommit():record.knowledge_revision??0}:${[...tokens].sort().join(' ')}`;
  return cached(key,game,async()=>gitBacked(record)?gitSearch(game,tokens):(await sql(documentSearchSql,[game,tokens,tsqueryFromTokens(tokens)])).rows);
 });
 register('read_document','Read one exact game document, including its source URLs.',{game:gameIdSchema,path:documentPathSchema},async({game,path},record)=>cached(`doc:${game}:${gitBacked(record)?gitCommit():record.knowledge_revision??0}:${path}`,game,async()=>(gitBacked(record)?gitDocument(game,path):(await sql('SELECT path,markdown,revision,updated_at,license FROM documents WHERE game_id=$1 AND path=$2',[game,path])).rows[0])||{error:'Document not found'}));
 register('search_sources','Find previously saved source links for a game. These are trusted bookmarks, not verified factual documents.',{game:gameIdSchema,query:z.string().min(1).max(1000)},async({game,query:term},record)=>{
  const tokens=queryTokens(term);
  if(!tokens.length)return [];
  const key=`source-search:${game}:${[...tokens].sort().join(' ')}`;
  return cached(key,game,async()=>{const rows=gitLinksFor(game,record,'source');return rows===null?(await sql(sourceSearchSql,[game,tokens,6,tsqueryFromTokens(tokens)])).rows:rankPublicSources(rows,tokens);});
 });
 register('list_knowledge_hubs','List approved prioritized source sites and pages for a game. Check these before broad live search.',{game:gameIdSchema},async({game},record)=>cached(`hubs:${game}`,game,async()=>{const rows=gitLinksFor(game,record,'hub');return rows===null?(await sql('SELECT url,title FROM knowledge_hubs WHERE game_id=$1 ORDER BY created_at LIMIT 100',[game])).rows:rows.slice(0,100).map(({url,title})=>({url,title}));}));
 return server;
}

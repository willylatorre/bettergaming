import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { query } from './store.mjs';
import {visibleGames,gameFields,getVisibleGame} from './community.mjs';
export const gameIdSchema=z.string().regex(/^[a-z0-9-]{1,100}$/);
export const documentPathSchema=z.string().regex(/^(?:[a-z0-9][a-z0-9-]*\/)*[a-z0-9][a-z0-9-]*\.md$/);
export function rankDocuments(docs,term,limit=6){
 const tokens=[...new Set(term.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[])].filter(t=>t.length>1&&!['the','is','are','where','what','how','can','get','for','with','and','this','that','of','to','in','my','it','do','you','me','at','on'].includes(t));
 return docs.map(d=>({ ...d, score:tokens.reduce((s,t)=>s+(d.path.toLowerCase().includes(t)?4:0)+(d.markdown.toLowerCase().includes(t)?1:0),0)})).filter(d=>d.score>0).sort((a,b)=>b.score-a.score||a.path.localeCompare(b.path)).slice(0,limit);
}
export function createKnowledgeServer(playerId=null,sql=query){
 const server=new McpServer({name:'BetterGaming',version:'0.1.0'});
 const register=(name,description,inputSchema,fn)=>server.registerTool(name,{description,inputSchema},async args=>({content:[{type:'text',text:JSON.stringify(args.game&&!await getVisibleGame(args.game,playerId,sql)?{error:'Game not found'}:await fn(args))}]}));
 register('list_games','List available game knowledge packages.',{},async()=> (await sql('SELECT '+gameFields+' FROM games g WHERE '+visibleGames+' ORDER BY title',[playerId])).rows);
 register('search_knowledge','Find relevant, sourced Markdown documents for a specific game. Results may be incomplete.',{game:gameIdSchema,query:z.string().min(1).max(1000)},async({game,query:term})=>rankDocuments((await sql('SELECT path,markdown,revision,updated_at,license FROM documents WHERE game_id=$1',[game])).rows,term).map(d=>({...d,markdown:d.markdown.slice(0,10000)})));
 register('read_document','Read one exact game document, including its source URLs.',{game:gameIdSchema,path:documentPathSchema},async({game,path})=>(await sql('SELECT path,markdown,revision,updated_at,license FROM documents WHERE game_id=$1 AND path=$2',[game,path])).rows[0]||{error:'Document not found'});
 register('search_sources','Find previously saved source links for a game. These are trusted bookmarks, not verified factual documents.',{game:gameIdSchema,query:z.string().min(1).max(1000)},async({game,query:term})=>rankDocuments((await sql('SELECT url,title,kind,thumbnail FROM knowledge_sources WHERE game_id=$1 ORDER BY created_at DESC LIMIT 500',[game])).rows.map(r=>({...r,path:r.title,markdown:r.url})),term).map(({url,title,kind,thumbnail})=>({url,title,kind,thumbnail})));
 register('list_knowledge_hubs','List approved prioritized source sites and pages for a game. Check these before broad live search.',{game:gameIdSchema},async({game})=>(await sql('SELECT url,title FROM knowledge_hubs WHERE game_id=$1 ORDER BY created_at',[game])).rows);
 return server;
}

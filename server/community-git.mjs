import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdir,stat} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {z} from 'zod';
import {normalizeSource} from './live.mjs';
import {parseLinks,linkRows} from './community-links.mjs';
import {chunkMarkdown} from './document-sections.mjs';
import {knowledgeCache} from './knowledge-cache.mjs';

const execute=promisify(execFile);
export const communityGitEnabled=()=>process.env.KNOWLEDGE_GIT_ENABLED==='true';
export const communityGitRepo='willylatorre/bettergaming-knowledge';
export const communityGitBranch='main';
export const gitGameId=/^[a-z0-9-]{1,100}$/;
export const gitDocumentPath=/^(?:[a-z0-9][a-z0-9-]*\/)*[a-z0-9][a-z0-9-]*\.md$/;
export const contentHash=markdown=>createHash('sha256').update(markdown).digest('hex');
export const gitBacked=game=>communityGitEnabled()&&game?.scope==='community';
const root=()=>resolve(process.env.KNOWLEDGE_GIT_DIR||'/data/knowledge','checkout');
const remote='https://github.com/'+communityGitRepo+'.git';
const gitEnv=()=>({PATH:process.env.PATH,HOME:process.env.HOME,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_TERMINAL_PROMPT:'0',GIT_ALLOW_PROTOCOL:'https',LC_ALL:'C'});
async function git(args,{cwd=root(),maxBuffer=64*1024*1024}={}){
 const {stdout}=await execute('git',['-c','core.hooksPath=/dev/null',...args],{cwd,env:gitEnv(),timeout:90000,maxBuffer});return stdout;
}
let current={commit:null,games:new Map(),documents:new Map(),links:new Map(),histories:new Map()},syncing;
export const gitCommit=()=>current.commit;
export async function gitContains(commit){if(!current.commit||!commit)return false;try{await git(['merge-base','--is-ancestor',commit,current.commit]);return true;}catch{return false;}}
export const gitGameManifest=id=>current.games.get(id)||null;
export const gitLinkManifest=id=>current.links.get(id)||null;
export const gitLinksFor=(id,record,kind)=>gitBacked(record)&&record.publication==='published'?linkRows(id,gitLinkManifest(id)?.data,kind):null;
export async function linksFor(sql,id,record,kind){
 const rows=gitLinksFor(id,record,kind);
 if(rows!==null)return rows;
 return (await sql(kind==='hub'?'SELECT id,url,title FROM knowledge_hubs WHERE game_id=$1 ORDER BY title':'SELECT id,url,title,kind,thumbnail,created_at FROM knowledge_sources WHERE game_id=$1 ORDER BY created_at DESC',[id])).rows;
}
export const gitDocuments=(game,{includeMarkdown=false}={})=>[...(current.documents.get(game)?.values()||[])].map(({sections,blob,markdown,terms,...meta})=>includeMarkdown?{...meta,markdown}:meta);
export function gitDocument(game,path){const doc=current.documents.get(game)?.get(path);if(!doc)return null;const {sections,blob,terms,...result}=doc;return result;}
export function gitCategories(game){const counts=new Map();for(const {path} of gitDocuments(game)){const key=path.includes('/')?path.split('/')[0]:'overview';counts.set(key,(counts.get(key)||0)+1);}return [...counts].sort(([a],[b])=>a.localeCompare(b)).map(([category,count])=>({category,count}));}
export function gitList(game,{category,query='',limit=100,offset=0}={}){const docs=gitDocuments(game).filter(d=>(!category||(category==='overview'?!d.path.includes('/'):d.path.startsWith(category+'/')))&&d.path.includes(query.toLowerCase()));return {game,categories:gitCategories(game),documents:docs.slice(offset,offset+limit),total:docs.length,nextOffset:offset+limit<docs.length?offset+limit:null};}
export function gitSearch(game,tokens){
 const ranked=[];
 for(const doc of current.documents.get(game)?.values()||[]){for(const section of doc.sections){
  const {body,heading,path}=section.search,matched_terms=tokens.filter(t=>body.includes(t)||heading.includes(t)||path.includes(t)).length;
  if(!matched_terms)continue;
  const body_matches=tokens.filter(t=>body.includes(t)).length,heading_matches=tokens.filter(t=>heading.includes(t)).length,path_matches=tokens.filter(t=>path.includes(t)).length;
  const {search,...part}=section;
  ranked.push({...part,path:doc.path,revision:doc.revision,updated_at:doc.updated_at,license:doc.license,matched_terms,body_matches,heading_matches,score:matched_terms*10+body_matches+heading_matches*4+path_matches*4,provenance:{method:'git',commit:doc.commit}});
 }}
 const counts=new Map();return ranked.sort((a,b)=>b.score-a.score||a.path.localeCompare(b.path)||a.section_index-b.section_index).filter(s=>{const count=counts.get(s.path)||0;counts.set(s.path,count+1);return count<3;}).slice(0,6);
}
export function parseGitHistory(raw){
 const histories=new Map();let commit=null,time=null;
 for(const line of raw.split('\n')){if(line.startsWith('@@')){[commit,time]=line.slice(2).split(' ');continue;}if(!line.startsWith('games/')||!(line.endsWith('.md')||line.endsWith('/links.json'))||!commit)continue;const entries=histories.get(line)||[];if(entries.at(-1)?.commit!==commit)entries.push({commit,created_at:new Date(Number(time)*1000).toISOString()});histories.set(line,entries);}
 return histories;
}
export function gitHistory(game,path){const entries=current.histories.get('games/'+game+'/'+path)||[];return entries.map((entry,i)=>({...entry,revision:entries.length-i,kind:'git',summary:'Community knowledge change',provenance:{commit:entry.commit},license:'CC-BY-SA-4.0'}));}
export async function gitHistoricalDocument(game,path,revision){const entry=gitHistory(game,path).find(x=>x.revision===revision);if(!entry)return null;try{return {...entry,markdown:await git(['show',entry.commit+':games/'+game+'/'+path])};}catch{return null;}}
export function parseGameManifest(id,raw){
 if(!raw||typeof raw.title!=='string'||typeof raw.genre!=='string'||typeof raw.description!=='string')throw Error('Invalid public game manifest');
 const logo=raw.logo===undefined||raw.logo===''?'':normalizeSource({url:raw.logo},'web')?.url;
 if(logo===undefined)throw Error('Invalid public game logo URL');
 const releaseDate=raw.releaseDate===undefined?undefined:z.iso.date().parse(raw.releaseDate);
 const hubs=raw.knowledgeHubs??[];
 if(!Array.isArray(hubs)||hubs.length>1000)throw Error('Invalid KnowledgeHub starter links');
 const links=new Map();for(const hub of hubs){if(typeof hub?.title!=='string'||!hub.title.trim())throw Error('Invalid KnowledgeHub starter title');const link=normalizeSource(hub,'web');if(!link)throw Error('Invalid public KnowledgeHub URL');links.set(link.url,{url:link.url,title:link.title});}
 return {id,title:raw.title,genre:raw.genre,description:raw.description,logo,releaseDate,knowledgeHubs:[...links.values()]};
}
// Public URL defaults follow the manifest. Preserve uploaded image data,
// never restore removed hubs, and never touch local games.
export async function syncGameManifest(sql,game){
 const result=await sql("INSERT INTO games(id,title,genre,description,logo,release_date,scope,publication) VALUES($1,$2,$3,$4,$5,$6,'community','published') ON CONFLICT(id) DO UPDATE SET title=EXCLUDED.title,genre=EXCLUDED.genre,description=EXCLUDED.description,release_date=COALESCE(EXCLUDED.release_date,games.release_date),logo=CASE WHEN games.logo LIKE 'data:image/%' THEN games.logo ELSE EXCLUDED.logo END WHERE games.scope='community' AND games.publication='published' RETURNING id",[game.id,game.title,game.genre,game.description,game.logo,game.releaseDate??null]);
 if(!result.rowCount||!game.knowledgeHubs.length)return;
 const links=game.knowledgeHubs.map(link=>({...link,id:randomUUID()}));
 await sql(`INSERT INTO knowledge_hubs(id,game_id,url,title)
 SELECT h.id,$1,h.url,h.title FROM jsonb_to_recordset($2::jsonb) AS h(id uuid,url text,title text)
 WHERE NOT EXISTS(SELECT 1 FROM knowledge_hub_removals r WHERE r.game_id=$1 AND r.url=h.url)
 ON CONFLICT DO NOTHING`,[game.id,JSON.stringify(links)]);
}
export async function loadSnapshot(commit,runGit=git){
 const entries=(await runGit(['ls-tree','-r','-z',commit,'games'])).split('\0').filter(Boolean);
 const history=parseGitHistory(await runGit(['log','--first-parent','--diff-merges=first-parent','--no-renames','--format=@@%H %ct','--name-only',commit,'--','games']));
 const next={commit,games:new Map(),documents:new Map(),links:new Map(),histories:history};
 const files=[];for(const entry of entries){const [header,path]=entry.split('\t');const [mode,type,blob]=header.split(' '),[,game,...parts]=path.split('/'),relative=parts.join('/');if(mode!=='100644'||type!=='blob'||!gitGameId.test(game)||!(relative==='game.json'||relative==='links.json'||gitDocumentPath.test(relative)))continue;files.push({game,relative,blob,path});}
 for(let i=0;i<files.length;i+=12)await Promise.all(files.slice(i,i+12).map(async({game,relative,blob,path})=>{
  if(relative==='game.json'){next.games.set(game,parseGameManifest(game,JSON.parse(await runGit(['show',commit+':'+path]))));return;}
  if(relative==='links.json'){const markdown=await runGit(['show',commit+':'+path]);next.links.set(game,{markdown,data:parseLinks(JSON.parse(markdown))});return;}
  const histories=history.get(path)||[];if(!histories.length)throw Error('Missing document history');const previous=current.documents.get(game)?.get(relative),markdown=previous?.blob===blob?previous.markdown:await runGit(['show',commit+':'+path]);
  const sections=previous?.blob===blob?previous.sections:chunkMarkdown(markdown).map(section=>({...section,search:{body:section.markdown.toLowerCase(),heading:section.heading.toLowerCase(),path:relative}}));
  if(!next.documents.has(game))next.documents.set(game,new Map());next.documents.get(game).set(relative,{path:relative,blob,commit:histories[0].commit,revision:histories.length,updated_at:histories[0].created_at,license:'CC-BY-SA-4.0',markdown,sections,sha256:contentHash(markdown)});
 }));
 for(const [id,docs] of next.documents){if(!next.games.has(id))throw Error('Game Markdown has no game.json: '+id);next.documents.set(id,new Map([...docs].sort(([a],[b])=>a.localeCompare(b))));}
 for(const id of next.links.keys())if(!next.games.has(id))throw Error('Public links have no game manifest: '+id);
 for(const path of history.keys())if(path.endsWith('/links.json')&&next.games.has(path.split('/')[1])&&!next.links.has(path.split('/')[1]))throw Error('Keep links.json with empty arrays instead of deleting the manifest.');
 if(!next.games.size)throw Error('Knowledge repository has no game manifests; merge the migration PR first.');return next;
}
export async function syncCommunityGit(transaction,{fetchRemote=true}={}){
 if(!communityGitEnabled())return null;if(syncing)return syncing;
 syncing=(async()=>{
  const checkout=root(),parent=resolve(checkout,'..');await mkdir(parent,{recursive:true});
  if(!await stat(resolve(checkout,'.git')).catch(()=>null)){await git(['clone','--no-checkout','--single-branch','--branch',communityGitBranch,remote,checkout],{cwd:parent});}
  if((await git(['remote','get-url','origin'])).trim()!==remote)throw Error('Unexpected knowledge checkout origin');
  // Read Git objects rather than an editable worktree. No credentials, hooks, or remote calls on chat paths.
  if(fetchRemote)await git(['fetch','--no-tags','origin',communityGitBranch]);
  const commit=(await git(['rev-parse','refs/remotes/origin/'+communityGitBranch])).trim();
  // Another replica may have validated a newer snapshot. Never allow an
  // older in-memory commit to bypass the shared checkout's high-water mark.
  const verified=(await git(['rev-parse','--verify','refs/bettergaming/validated']).catch(()=>'' )).trim();
  for(const ancestor of new Set([current.commit,verified]))if(ancestor)await git(['merge-base','--is-ancestor',ancestor,commit]);
  if(commit===current.commit)return commit;
  const candidate=await loadSnapshot(commit);
  // Keep the game lock through hub insertion so concurrent removal tombstones win.
  for(const game of candidate.games.values())await transaction(sql=>syncGameManifest(sql,candidate.links.has(game.id)?{...game,knowledgeHubs:[]}:game));
  await git(['update-ref','refs/bettergaming/validated',commit]);
  current=candidate;knowledgeCache.clear();return commit;
 })().finally(()=>{syncing=null;});return syncing;
}
export async function documentFor(sql,game,path,record,{lock=false}={}){
 if(gitBacked(record))return gitDocument(game,path);
 return (await sql('SELECT path,markdown,revision,updated_at,license FROM documents WHERE game_id=$1 AND path=$2'+(lock?' FOR UPDATE':''),[game,path])).rows[0]||null;
}
export async function documentsFor(sql,game,record,{includeMarkdown=false}={}){
 if(gitBacked(record))return gitDocuments(game,{includeMarkdown});
 return (await sql('SELECT path,'+(includeMarkdown?'markdown,':'')+'revision,updated_at,license FROM documents WHERE game_id=$1 ORDER BY path',[game])).rows;
}

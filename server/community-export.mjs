import {communityGitEnabled,gitDocuments,gitLinksFor} from './community-git.mjs';
import {createHash} from 'node:crypto';
import {query} from './store.mjs';
import {publicGames} from './community.mjs';

// One statement gives a consistent, published-only snapshot. The explicit
// projections intentionally omit logos, contributor identities and job data.
export async function communityExport(id,sql=query){
 const row=(await sql(`SELECT g.id,g.title,g.genre,g.description,
 ${communityGitEnabled()?"'[]'::jsonb":"COALESCE((SELECT jsonb_agg(jsonb_build_object('path',d.path,'markdown',d.markdown,'revision',d.revision,'updatedAt',d.updated_at,'license',d.license) ORDER BY d.path) FROM documents d WHERE d.game_id=g.id),'[]'::jsonb)"} AS documents,
 COALESCE((SELECT jsonb_agg(jsonb_build_object('url',h.url,'title',h.title) ORDER BY h.url) FROM knowledge_hubs h WHERE h.game_id=g.id),'[]'::jsonb) AS hubs,
 COALESCE((SELECT jsonb_agg(jsonb_build_object('url',s.url,'title',s.title,'kind',s.kind) ORDER BY s.url) FROM knowledge_sources s WHERE s.game_id=g.id),'[]'::jsonb) AS sources
 FROM games g WHERE g.id=$1 AND ${publicGames}`,[id])).rows[0];
 if(!row)return null;
 const payload={format:'bettergaming.community',version:1,license:null,licensePolicy:{originalGuides:'CC-BY-SA-4.0',url:'https://creativecommons.org/licenses/by-sa/4.0/',attribution:'BetterGaming contributors',scope:'Original guide prose only; third-party material and unmarked documents are excluded from the blanket label.'},
 game:{id:row.id,title:row.title,genre:row.genre,description:row.description},
 documents:(communityGitEnabled()?gitDocuments(id,{includeMarkdown:true}).map(d=>({...d,updatedAt:d.updated_at})):row.documents).map(d=>({path:d.path,markdown:d.markdown,revision:d.revision,updatedAt:d.updatedAt,license:d.license||null,sha256:createHash('sha256').update(d.markdown).digest('hex')})),
 knowledgeHubs:(gitLinksFor(id,{scope:'community',publication:'published'},'hub')??row.hubs).map(h=>({url:h.url,title:h.title})),
 sources:(gitLinksFor(id,{scope:'community',publication:'published'},'source')??row.sources).map(s=>({url:s.url,title:s.title,kind:s.kind}))};
 return {...payload,sha256:createHash('sha256').update(JSON.stringify(payload)).digest('hex')};
}

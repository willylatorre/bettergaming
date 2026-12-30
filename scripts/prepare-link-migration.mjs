// Stage public link manifests only. No DB edits, credentials, uploads or merges.
import {mkdir,writeFile,stat} from 'node:fs/promises';
import {resolve} from 'node:path';
import {serializeLinks} from '../server/community-links.mjs';
const [originArg,outArg]=process.argv.slice(2);
if(!originArg||!outArg)throw Error('Usage: node scripts/prepare-link-migration.mjs <app-origin> <new-output-directory>');
const origin=new URL(originArg);
if(!['http:','https:'].includes(origin.protocol)||origin.username||origin.password)throw Error('Use an app origin without credentials.');
const out=resolve(outArg);if(await stat(out).catch(()=>null))throw Error('Use a new empty staging directory.');
const get=async path=>{const r=await fetch(new URL(path,origin),{redirect:'error',signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('Export failed: '+r.status);return r.json();};
const games=await get('/api/community/games'),staged=[];
for(const game of games){
 if(game.scope!=='community'||game.publication!=='published'||!/^[a-z0-9-]{1,100}$/.test(game.id))continue;
 const snapshot=await get('/api/community/games/'+game.id+'/export');
 if(snapshot.format!=='bettergaming.community'||snapshot.game.id!==game.id)throw Error('Unexpected public export format');
 const data={version:1,knowledgeHubs:snapshot.knowledgeHubs,sources:snapshot.sources};
 // Validation fails closed, including duplicate URLs and credential-like params.
 // Never log a rejected URL or silently discard an existing public link.
 let text;try{text=serializeLinks(data);}catch{throw Error('Public links need manual review for game '+game.id);}
 staged.push({id:game.id,text,hubs:data.knowledgeHubs.length,sources:data.sources.length});
}
await mkdir(out,{recursive:true});
for(const game of staged){const target=resolve(out,'games',game.id);await mkdir(target,{recursive:true});await writeFile(resolve(target,'links.json'),game.text);}
console.log(JSON.stringify(staged.map(({id,hubs,sources})=>({id,hubs,sources})),null,2));

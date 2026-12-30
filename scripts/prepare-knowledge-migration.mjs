// Run against the legacy PUBLIC export API before activating Git mode. Writes
// only a local staging directory, never the DB or a remote Git repository.
import {mkdir,writeFile,stat} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {createHash} from 'node:crypto';
const [originArg,outArg]=process.argv.slice(2);if(!originArg||!outArg)throw Error('Usage: node scripts/prepare-knowledge-migration.mjs <app-origin> <new-output-directory>');
const origin=new URL(originArg);if(!['http:','https:'].includes(origin.protocol)||origin.username||origin.password)throw Error('Use an app origin without credentials.');
const out=resolve(outArg);if(await stat(out).catch(()=>null))throw Error('Use a new empty staging directory.');await mkdir(out,{recursive:true});
const get=async path=>{const r=await fetch(new URL(path,origin),{redirect:'error',signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('Export failed: '+r.status);return r.json();};
const games=await get('/api/community/games'),report={games:0,written:0,skipped:[]};
for(const game of games){
 if(game.scope!=='community'||game.publication!=='published'||!/^[a-z0-9-]{1,100}$/.test(game.id))continue;
 const snapshot=await get('/api/community/games/'+game.id+'/export');if(snapshot.format!=='bettergaming.community'||snapshot.game.id!==game.id)throw Error('Unexpected export format');
 const target=resolve(out,'games',game.id);await mkdir(target,{recursive:true});const {title,genre,description}=snapshot.game;await writeFile(resolve(target,'game.json'),JSON.stringify({title,genre,description},null,2)+'\n');report.games++;
 for(const d of snapshot.documents){if(!/^(?:[a-z0-9][a-z0-9-]*\/)*[a-z0-9][a-z0-9-]*\.md$/.test(d.path)||typeof d.markdown!=='string')throw Error('Invalid guide path/content');
  if(createHash('sha256').update(d.markdown).digest('hex')!==d.sha256)throw Error('Document hash mismatch');
  if(d.license!=='CC-BY-SA-4.0'){report.skipped.push({game:game.id,path:d.path,revision:d.revision,reason:'No whole-document license'});continue;}
  const destination=resolve(target,d.path);await mkdir(dirname(destination),{recursive:true});await writeFile(destination,d.markdown);report.written++;
 }
}
await writeFile(resolve(out,'migration-report.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));

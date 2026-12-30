// Verify actual Rollup output, not source import strings. Dynamic descendants
// are intentionally excluded; a route's static closure must not load another
// screen or its heavy dependencies before the user requests it.
import {gzipSync} from 'node:zlib';

export function routeBundles(){
 return {
  name:'bettergaming-route-bundles',
  apply:'build',
  generateBundle(_,bundle){
   const chunks=Object.values(bundle).filter(file=>file.type==='chunk');
   const byFile=new Map(chunks.map(chunk=>[chunk.fileName,chunk]));
   const route=name=>{
    const found=chunks.find(chunk=>Object.keys(chunk.modules).some(id=>id.endsWith('/web/'+name+'.jsx')));
    if(!found)this.error('Missing route module: '+name);
    return found;
   };
   const entry=chunks.find(chunk=>chunk.isEntry);
   if(!entry)this.error('Missing entry chunk');
   function closure(roots){
    const seen=new Set();
    function visit(chunk){
     if(!chunk||seen.has(chunk))return;
     seen.add(chunk);
     for(const filename of chunk.imports)visit(byFile.get(filename));
    }
    roots.forEach(visit);return [...seen];
   }
   const sdk=/\/node_modules\/(?:@ai-sdk\/|ai\/)/;
   const editor=/\/node_modules\/(?:@lexical\/|lexical\/)/;
   const jsonRender=/\/node_modules\/@json-render\//;
   const markdown=/\/node_modules\/(?:react-markdown\/|remark-gfm\/)/;
   const privateViews=/\/web\/(?:workspace-app|chat|studio|settings|player-memory|game-form|community-review)\.jsx$/;
   const otherViews=/\/web\/(?:landing|community|contributions|knowledge-reader|studio|settings|player-memory|game-form|community-review)\.jsx$/;
   const rules=[
    ['entry',[entry],[privateViews,otherViews,sdk,editor,jsonRender,markdown]],
    ['landing',[entry,route('landing')],[privateViews,sdk,editor,jsonRender,markdown]],
    ['catalog',[entry,route('community')],[privateViews,sdk,editor,jsonRender,markdown]],
    ['workspace shell',[entry,route('workspace-app')],[otherViews,/\/web\/chat\.jsx$/,sdk,editor,jsonRender,markdown]],
    ['empty desktop chat',[entry,route('workspace-app'),route('chat')],[otherViews,editor,jsonRender,markdown]],
    ['desktop chat with history',[entry,route('workspace-app'),route('chat'),route('markdown')],[otherViews,editor,jsonRender]],
    ['desktop Studio',[entry,route('workspace-app'),route('studio')],[/\/web\/(?:chat|community|community-review|contributions|landing|settings|player-memory|game-form)\.jsx$/,sdk,editor,jsonRender]],
   ];
   for(const [name,roots,forbidden] of rules){
    const files=closure(roots);
    const unexpected=files.flatMap(chunk=>Object.keys(chunk.modules)).find(id=>forbidden.some(pattern=>pattern.test(id)));
    if(unexpected)this.error(name+' eagerly imports '+unexpected);
    const bytes=files.reduce((total,chunk)=>total+gzipSync(chunk.code).length,0);
    this.info(name+': '+(bytes/1000).toFixed(1)+' kB gzip JS across '+files.length+' chunks');
   }
  }
 };
}

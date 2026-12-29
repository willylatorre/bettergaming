export function genresFor(games){return [...new Set(games.map(g=>g.genre?.trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b));}
export function filterGames(games,{search='',genres=[],sort='newest'}={}){
 const term=search.trim().toLowerCase();
 return games.filter(g=>(!genres.length||genres.includes(g.genre?.trim()))&&[g.title,g.genre,g.description].some(v=>v?.toLowerCase().includes(term))).sort((a,b)=>{
  if(sort==='title')return a.title.localeCompare(b.title);
  if(!a.release_date||!b.release_date)return Number(!a.release_date)-Number(!b.release_date)||a.title.localeCompare(b.title);
  return (sort==='oldest'?a.release_date.localeCompare(b.release_date):b.release_date.localeCompare(a.release_date))||a.title.localeCompare(b.title);
 });
}
export function releaseLabel(date){return date?new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeZone:'UTC'}).format(new Date(date+'T00:00:00Z')):'Unknown';}

export function documentLabel(path){
 const name=path.split('/').at(-1).replace(/\.md$/i,'');
 return name.toLowerCase()==='index'?'Overview':name.replace(/[-_]+/g,' ').replace(/\b\w/g,c=>c.toUpperCase());
}
export function documentGroups(docs){
 const groups=new Map();
 for(const doc of docs){
  const parts=doc.path.split('/'),category=parts.length>1?parts[0]:'';
  if(!groups.has(category))groups.set(category,[]);
  groups.get(category).push(doc);
 }
 return [...groups].sort(([a],[b])=>a.localeCompare(b)).map(([key,documents])=>({key,label:key?documentLabel(key):'Overview',documents:documents.sort((a,b)=>a.path.localeCompare(b.path))}));
}
export function filterDocumentGroups(groups,query){
 const tokens=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
 if(!tokens.length)return groups;
 return groups.map(group=>{
  const category=(group.key+' '+group.label).toLowerCase();
  const documents=group.documents.filter(doc=>{
   const haystack=category+' '+doc.path.toLowerCase()+' '+documentLabel(doc.path).toLowerCase();
   return tokens.every(token=>haystack.includes(token));
  });
  return {...group,documents};
 }).filter(group=>group.documents.length);
}
export function initialDocument(docs,hash=''){
 let requested;
 try{requested=new URLSearchParams(hash.replace(/^#/, '')).get('doc')}catch{}
 return docs.find(d=>d.path===requested)?.path||docs.find(d=>d.path==='index.md')?.path||docs[0]?.path||'';
}

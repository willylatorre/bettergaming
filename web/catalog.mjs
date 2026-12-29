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

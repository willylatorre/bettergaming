// Shared by the catalog picker and server-side duplicate guard. Ignore case,
// accents, whitespace and punctuation, but keep letters from every language.
export const gameIdentity=title=>String(title??'').normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'').replace(/[^\p{L}\p{N}]+/gu,'');
export function matchingCommunityGame(games,title){
 const identity=gameIdentity(title);
 if(!identity)return null;
 const match=game=>game.scope==='community'&&gameIdentity(game.title)===identity;
 return games.find(game=>match(game)&&game.publication==='published')||games.find(game=>match(game)&&game.publication==='pending')||null;
}
export const gameSlug=title=>String(title??'').normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,60)||'game';
export const communityGameOptions=games=>games.filter(game=>game.scope==='community'&&game.publication==='published').sort((a,b)=>a.title.localeCompare(b.title)).map(game=>({value:game.id,label:game.title,description:[game.genre,game.in_library?'Already in your library':''].filter(Boolean).join(' · ')}));

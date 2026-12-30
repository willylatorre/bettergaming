// Only public catalog responses. Never accept an identity from the request.
export async function publicGamesResponse(method,path,access){
 if(!path.startsWith('/api/public/'))return null;
 if(method!=='GET')return {status:405,data:{error:'Read-only public knowledge'}};
 if(path==='/api/public/games')return {status:200,data:await access.list(null)};
 const match=path.match(/^\/api\/public\/games\/([a-z0-9-]{1,100})$/);
 if(match){
  const game=await access.get(null,match[1]);
  if(game)return {status:200,data:{game,documents:await access.documents(null,game.id)}};
 }
 return {status:404,data:{error:'Game not found'}};
}

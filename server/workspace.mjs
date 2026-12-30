import {query,memory} from './store.mjs';
import {gameFields,visibleGames} from './community.mjs';
import {listMemoryItems} from './memory-items.mjs';
import {getSourceStatus} from './chat-outbox.mjs';

export const HISTORY_PAGE_SIZE=25;
const MAX_ID=9223372036854775807n;
function cursor(value,{allowZero=false}={}){
 if(value===null||value===undefined)return null;
 if(typeof value!=='string'||!/^(0|[1-9]\d{0,18})$/.test(value)||BigInt(value)>MAX_ID||!allowZero&&value==='0')throw Object.assign(Error('Invalid message cursor'),{status:400});
 return value;
}
export async function listWorkspaceGames(player,sql=query){
 return (await sql("SELECT "+gameFields+",COALESCE(pg.progress,'') AS progress,(pg.player_id IS NOT NULL) AS in_library FROM games g LEFT JOIN player_games pg ON g.id=pg.game_id AND pg.player_id=$1 WHERE "+visibleGames+" ORDER BY title",[player])).rows;
}
export function workspaceGame(games,requested){
 const library=games.filter(g=>g.scope==='local'||g.in_library||g.publication==='pending');
 return library.find(g=>g.id===requested)||library[0]||null;
}
// Cursor values remain decimal strings; the bigint DB ids may exceed JS Number precision.
export async function readMessagePage(player,game,{before=null,after=null}={},sql=query){
 before=cursor(before);after=cursor(after,{allowZero:true});
 if(before!==null&&after!==null)throw Object.assign(Error('Use only one message cursor'),{status:400});
 const forward=after!==null,anchor=forward?after:before,params=[player,game];
 const filter=anchor===null?'':(params.push(anchor),' AND id'+(forward?'>':'<')+'$3::bigint');
 const result=await sql('SELECT id,role,content,ui,live_sources FROM messages WHERE player_id=$1 AND game_id=$2'+filter+' ORDER BY id '+(forward?'ASC':'DESC')+' LIMIT '+(HISTORY_PAGE_SIZE+1),params);
 const hasMore=result.rows.length>HISTORY_PAGE_SIZE,rows=result.rows.slice(0,HISTORY_PAGE_SIZE);
 if(!forward)rows.reverse();
 return {gameId:game,messages:rows,nextBefore:!forward&&hasMore?String(rows[0].id):null,nextAfter:forward&&hasMore?String(rows.at(-1).id):null};
}
export async function readWorkspaceMemory(player,game){
 // memory() ensures membership for an authorized local/pending game.
 const [summary,items]=await Promise.all([memory(player,game),listMemoryItems(player,game)]);
 return {gameId:game,...summary,items};
}
export async function readWorkspaceState(player,game,record){
 const [summary,history,sources]=await Promise.all([readWorkspaceMemory(player,game),readMessagePage(player,game),getSourceStatus(player,game,record)]);
 return {...summary,...history,...sources};
}

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {workspaceLocation,workspaceHref,libraryGames,selectedGame,gameStateFor,putGameState,toChatMessages} from '../web/workspace.mjs';
const games=[{id:'public',scope:'community'},{id:'ff',scope:'community',in_library:true},{id:'local',scope:'local'},{id:'pending',scope:'community',publication:'pending'}];
test('workspace URLs preserve the active game across views and browser navigation',()=>{
 for(const view of ['chat','knowledge','memory','settings','review'])assert.deepEqual(workspaceLocation(workspaceHref('ff',view)),{game:'ff',view});
 assert.deepEqual(workspaceLocation('/app?game=ff&view=studio'),{game:'ff',view:'knowledge'});
 assert.deepEqual(workspaceLocation('/app?game=../other&view=unknown'),{game:'',view:'chat'});
});
test('only library games can be the current personal game',()=>{
 assert.deepEqual(libraryGames(games).map(g=>g.id),['ff','local','pending']);
 assert.equal(selectedGame(games,'public').id,'ff');assert.equal(selectedGame(games,'local').id,'local');assert.equal(selectedGame([],'ff'),null);
});
test('game state and chat history stay isolated when responses arrive out of order',()=>{
 const ff={gameId:'ff',messages:[{id:1,role:'user',content:'A'}]},local={gameId:'local',messages:[{id:2,role:'assistant',content:'B',ui:{root:'x'},live_sources:[{url:'https://example.com'}]}]};
 const states=putGameState(putGameState({},'local',local),'ff',ff);
 assert.equal(gameStateFor(states,'local'),local);assert.equal(gameStateFor(states,'ff'),ff);
 assert.equal(putGameState(states,'ff',local),states);assert.equal(gameStateFor(states,'missing'),null);
 assert.deepEqual(toChatMessages(ff.messages),[{id:'1',role:'user',parts:[{type:'text',text:'A'}]}]);
 assert.deepEqual(toChatMessages(local.messages)[0].parts.map(p=>p.type),['text','data-ui','data-sources']);
});

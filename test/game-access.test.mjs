import test from 'node:test';
import assert from 'node:assert/strict';
import { createKnowledgeServer } from '../server/knowledge.mjs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

test('public handler only calls community scope and never loads denied documents',async()=>{
 const {publicGamesResponse}=await import('../server/public-games.mjs');
 let calls=[];
 const access={
  async list(player){calls.push(['list',player]);return [{id:'public-game'}]},
  async get(player,game){calls.push(['get',player,game]);return game==='public-game'?{id:game}:null},
  async documents(player,game){calls.push(['documents',player,game]);return [{path:'index.md',markdown:'public'}]}
 };
 assert.equal((await publicGamesResponse('GET','/api/public/games',access)).status,200);
 assert.equal((await publicGamesResponse('GET','/api/public/games/private-game',access)).status,404);
 assert.equal((await publicGamesResponse('POST','/api/public/games',access)).status,405);
 assert.equal((await publicGamesResponse('GET','/api/games',access)),null);
 assert.deepEqual(calls,[['list',null],['get',null,'private-game']]);
 assert.equal((await publicGamesResponse('GET','/api/public/games/public-game',access)).data.documents[0].markdown,'public');
 assert.deepEqual(calls.slice(-2),[['get',null,'public-game'],['documents',null,'public-game']]);
});

test('in-app MCP rejects substituting another game before reading its documents',async()=>{
 let documentQueries=0;
 const sql=async(text,params)=>{
  if(text.includes('FROM games g WHERE g.id=$2'))return {rows:params[1]==='owned-game'?[{id:'owned-game',scope:'local',publication:'published',owner_id:'owner'}]:[]};
  if(text.includes('FROM documents')){documentQueries++;return {rows:[{path:'index.md',markdown:'private',revision:4,updated_at:null,license:null}]};}
  return {rows:[]};
 };
 const server=createKnowledgeServer('owner',sql),client=new Client({name:'scope',version:'1'});
 const [a,b]=InMemoryTransport.createLinkedPair();await server.connect(a);await client.connect(b);
 try{
  const denied=await client.callTool({name:'read_document',arguments:{game:'other-game',path:'index.md'}});
  assert.deepEqual(JSON.parse(denied.content[0].text),{error:'Game not found'});
  const search=await client.callTool({name:'search_knowledge',arguments:{game:'other-game',query:'test'}});
  assert.deepEqual(JSON.parse(search.content[0].text),{error:'Game not found'});
  assert.equal(documentQueries,0);
  const allowed=await client.callTool({name:'read_document',arguments:{game:'owned-game',path:'index.md'}});
  assert.equal(JSON.parse(allowed.content[0].text).markdown,'private');
  assert.equal(documentQueries,1);
 }finally{await client.close();await server.close();}
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createGameAccess, visibleGame, gameScope } from '../server/games.mjs';
import { createKnowledgeServer } from '../server/knowledge.mjs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

test('visibility allows published community and owned local games only',()=>{
 const own={scope:'local',publication:'published',owner_id:'alice'},other={scope:'local',publication:'published',owner_id:'bob'};
 assert.equal(visibleGame(own,'alice'),true);
 assert.equal(visibleGame(other,'alice'),false);
 assert.equal(visibleGame(own,null),false);
 assert.equal(visibleGame({scope:'community',publication:'pending',owner_id:'alice'},'alice'),false);
 assert.equal(visibleGame({scope:'community',publication:'rejected',owner_id:null},null),false);
 assert.equal(visibleGame({scope:'community',publication:'published',owner_id:null},null),true);
 assert.equal(gameScope(null).params[0],null);
 assert.equal(gameScope('alice').params[0],'alice');
});

test('PostgreSQL isolates public and private games and their documents', {skip:!process.env.TEST_DATABASE_URL},async()=>{
 const pool=new pg.Pool({connectionString:process.env.TEST_DATABASE_URL});
 const conn=await pool.connect(),schema='test_'+randomUUID().replaceAll('-','');
 try{
  await conn.query('CREATE SCHEMA '+schema);
  await conn.query('SET search_path TO '+schema);
  const sql=await readFile(new URL('../server/schema.sql',import.meta.url),'utf8');
  await conn.query(sql);await conn.query(sql);
  const q=(s,v)=>conn.query(s,v),access=createGameAccess(q);
  const a=randomUUID(),b=randomUUID();
  await q('INSERT INTO players(id,email,admin) VALUES($1,$2,true),($3,$4,false)',[a,'a@example.test',b,'b@example.test']);
  await q("INSERT INTO games(id,title,scope,publication) VALUES('final-fantasy-resonance','FF','community','published')");
  const ga=await access.createLocal(a,{title:'Same title',genre:'',description:''}),gb=await access.createLocal(b,{title:'Same title',genre:'',description:''});
  assert.notEqual(ga.id,gb.id);
  for(const [id,content] of [[ga.id,'Alice private'],[gb.id,'Bob private'],['final-fantasy-resonance','Community']])await q('INSERT INTO documents(game_id,path,markdown,revision) VALUES($1,$2,$3,4)',[id,'index.md',content]);
  assert.deepEqual((await access.list(null)).map(g=>g.id),['final-fantasy-resonance']);
  assert.deepEqual(new Set((await access.list(a)).map(g=>g.id)),new Set([ga.id,'final-fantasy-resonance']));
  assert.equal(await access.get(null,ga.id),null);
  assert.equal(await access.get(a,gb.id),null);
  await assert.rejects(access.require(a,gb.id),{status:404});
  await assert.rejects(access.createLocal(null,{title:'No owner'}),{status:401});
  assert.deepEqual(new Set((await access.listWithProgress(a)).map(g=>g.id)),new Set([ga.id,'final-fantasy-resonance']));
  assert.ok(!(await access.list(null)).some(g=>'owner_id' in g||'visibility' in g));
  assert.equal((await access.documents(a,ga.id))[0].revision,4);
  assert.deepEqual(await access.documents(null,ga.id),[]);
  assert.deepEqual(await access.documents(a,gb.id),[]);
  assert.equal(await access.document(a,gb.id,'index.md'),null);
  assert.equal((await access.document(null,'final-fantasy-resonance','index.md')).markdown,'Community');
 }finally{await conn.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');conn.release();await pool.end();}
});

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

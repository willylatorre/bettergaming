import {test} from 'node:test';
import assert from 'node:assert/strict';
import {filterGames,genresFor,releaseLabel} from '../web/catalog.mjs';
import {api} from '../web/api.mjs';
const games=[{title:'Unknown',genre:'RPG'},{title:'Older',release_date:'2020-01-01',genre:'Action'},{title:'Latest',release_date:'2026-01-01',genre:'RPG'}];
test('catalog orders known dates newest first, unknown last, and combines genre/search',()=>{
 assert.deepEqual(filterGames(games).map(g=>g.title),['Latest','Older','Unknown']);
 assert.deepEqual(filterGames(games,{sort:'oldest'}).map(g=>g.title),['Older','Latest','Unknown']);
 assert.deepEqual(filterGames(games,{genres:['RPG'],search:'latest'}).map(g=>g.title),['Latest']);
 assert.deepEqual(genresFor(games),['Action','RPG']);assert.equal(releaseLabel(null),'Unknown');
});
test('HTML gateway errors and malformed API data never expose JSON parser errors',async t=>{
 t.mock.method(globalThis,'fetch',async()=>new Response('<!DOCTYPE html>',{status:503,headers:{'content-type':'text/html'}}));
 await assert.rejects(api('/api/community/games'),/temporarily unavailable/);
 globalThis.fetch.mock.mockImplementation(async()=>new Response('<html>',{headers:{'content-type':'text/html'}}));
 await assert.rejects(api('/api/community/games'),/unexpected response/);
 globalThis.fetch.mock.mockImplementation(async()=>new Response('{"error":"Game not found"}',{status:404,headers:{'content-type':'application/json'}}));
 await assert.rejects(api('/api/community/games'),/Game not found/);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {api} from '../web/api.mjs';
test('HTML gateway errors and malformed API data never expose JSON parser errors',async t=>{
 t.mock.method(globalThis,'fetch',async()=>new Response('<!DOCTYPE html>',{status:503,headers:{'content-type':'text/html'}}));
 await assert.rejects(api('/api/community/games'),/temporarily unavailable/);
 globalThis.fetch.mock.mockImplementation(async()=>new Response('<html>',{headers:{'content-type':'text/html'}}));
 await assert.rejects(api('/api/community/games'),/unexpected response/);
 globalThis.fetch.mock.mockImplementation(async()=>new Response('{"error":"Game not found"}',{status:404,headers:{'content-type':'application/json'}}));
 await assert.rejects(api('/api/community/games'),/Game not found/);
});
import {documentGroups,documentLabel,initialDocument} from '../web/catalog.mjs';
test('knowledge navigation groups real paths and restores a linked document',()=>{
 const docs=[{path:'builds/chapter-03.md'},{path:'characters/rain.md'},{path:'index.md'},{path:'builds/late-game.md'}];
 assert.deepEqual(documentGroups(docs).map(g=>[g.label,g.documents.length]),[['Overview',1],['Builds',2],['Characters',1]]);
 assert.equal(documentLabel('builds/chapter-03.md'),'Chapter 03');
 assert.equal(initialDocument(docs),'index.md');
 assert.equal(initialDocument(docs,'#doc=characters%2Frain.md'),'characters/rain.md');
 assert.equal(initialDocument(docs,'#doc=missing.md'),'index.md');
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createKnowledgeCache} from '../server/knowledge-cache.mjs';

test('knowledge cache dedupes concurrent misses and invalidates a changed game',async()=>{
 const cache=createKnowledgeCache({maxEntries:10,maxBytes:1024,ttlMs:1000,now:()=>0});
 let calls=0,release;
 const loader=()=>{calls++;return new Promise(resolve=>{release=resolve;});};
 const first=cache.cached('search:g1:boss',{gameId:'g1',ttl:100},loader),second=cache.cached('search:g1:boss',{gameId:'g1',ttl:100},loader);
 assert.equal(calls,1);
 release(['result']);
 assert.deepEqual(await first,['result']);assert.deepEqual(await second,['result']);
 assert.equal(calls,1);assert.equal(cache.stats().deduped,1);
 await cache.cached('search:g1:boss',{gameId:'g1',ttl:100},loader);assert.equal(calls,1);
 assert.equal(cache.invalidateGame('g1'),1);
 await cache.cached('search:g1:boss',{gameId:'g1',ttl:100},()=>Promise.resolve(['fresh']));
 assert.deepEqual(cache.get('search:g1:boss'),['fresh']);
 assert.equal(cache.stats().invalidations,1);
});

test('knowledge cache stays bounded by entries and bytes and expires entries',async()=>{
 let clock=0;
 const cache=createKnowledgeCache({maxEntries:2,maxBytes:64,ttlMs:50,now:()=>clock});
 cache.set('a',['x'.repeat(10)]);cache.set('b',['y'.repeat(10)]);cache.set('c',['z'.repeat(10)]);
 assert.equal(cache.stats().entries,2);
 assert.equal(cache.get('a'),undefined);
 assert.deepEqual(cache.get('b'),['y'.repeat(10)]);
 clock=51;
 assert.equal(cache.get('b'),undefined);
 cache.clear();assert.equal(cache.stats().entries,0);
});

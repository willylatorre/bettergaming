import {test} from 'node:test';
import assert from 'node:assert/strict';
import {documentPathSchema} from '../server/knowledge.mjs';
test('document paths reject traversal and absolute paths',()=>{
 assert.equal(documentPathSchema.safeParse('../secrets.md').success,false);assert.equal(documentPathSchema.safeParse('/index.md').success,false);assert.equal(documentPathSchema.safeParse('index.md').success,true);
});

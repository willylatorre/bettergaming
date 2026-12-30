import {test} from 'node:test';
import assert from 'node:assert/strict';
import {editLinks,parseLinks,serializeLinks,linkRows,rankPublicSources,stableLinkId} from '../server/community-links.mjs';
const hub={url:'https://example.org/wiki',title:'Wiki'};
const source={url:'https://example.org/guide',title:'Crystal guide',kind:'web'};
const data={version:1,knowledgeHubs:[hub],sources:[source]};
test('public link manifests serialize only reviewed fields, preserving links and omitting private metadata',()=>{
 const raw={...data,privateNote:'secret note',sources:[{...source,added_by:'private user',thumbnail:'private thumbnail'}]};
 assert.deepEqual(JSON.parse(serializeLinks(raw)),data);
 assert.throws(()=>parseLinks({...data,sources:[source,source]}),/Duplicate/);
 assert.throws(()=>parseLinks({...data,sources:[{...source,url:'https://example.org/?access_token=hidden'}]}),/credentials/);
 assert.throws(()=>parseLinks({...data,sources:[{...source,url:'https://example.org/?X-Amz-Signature=hidden'}]}),/credentials/);
 assert.throws(()=>parseLinks({...data,sources:[{...source,url:'https://user:password@example.org/'}]}),/credentials/);
 assert.throws(()=>parseLinks({...data,version:2}),/Invalid/);
});
test('approved link add and removal only change targeted entry and never revive a removed starter hub',()=>{
 assert.deepEqual(JSON.parse(editLinks(data,'hub',{...hub,operation:'remove'})),{...data,knowledgeHubs:[]});
 assert.throws(()=>editLinks(data,'hub',{...hub,title:'wrong',operation:'remove'}),/changed/);
 assert.throws(()=>editLinks(data,'source',source),/already/);
 assert.deepEqual(JSON.parse(editLinks(null,'source',source)),{version:1,knowledgeHubs:[],sources:[source]});
});
test('Git link rows distinguish migrated empty manifests from legacy and have stable scoped IDs',()=>{
 assert.equal(linkRows('game',null,'hub'),null);
 assert.deepEqual(linkRows('game',{...data,knowledgeHubs:[]},'hub'),[]);
 const rows=linkRows('game',data,'source');
 assert.equal(rows[0].id,stableLinkId('game','source',source.url));
 assert.notEqual(rows[0].id,stableLinkId('other','source',source.url));
 assert.deepEqual(rankPublicSources(rows,['crystal']),[{...source,thumbnail:null}]);
 assert.deepEqual(rankPublicSources(rows,['missing']),[]);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {groundEntityCards} from '../server/model.mjs';

test('entity cards keep only named entities and exact URLs supported by matching evidence',()=>{
 const key={id:'entity-1',kind:'item',name:'Amber Key',summary:'Opens the west gate.',sourceUrl:'https://wiki.example.org/amber-key'};
 const gate={id:'entity-2',kind:'location',name:'West Gate',summary:'A locked gate.',sourceUrl:key.sourceUrl};
 const stranger={id:'entity-3',kind:'character',name:'Unknown Knight',summary:'Lives nearby.'};
 const ui={root:'root',elements:{root:{type:'Stack',props:{},children:[]}},entities:[key,gate,stranger]};
 const result=groundEntityCards(ui,[{markdown:'The Amber Key opens a locked door.',section_sources:[key.sourceUrl]}],[{text:'West Gate is locked.',url:'https://wiki.example.org/west-gate'}]);
 assert.deepEqual(result.entities,[key,{id:gate.id,kind:gate.kind,name:gate.name,summary:gate.summary}]);
 assert.equal(groundEntityCards(ui,[],[]),null);
});

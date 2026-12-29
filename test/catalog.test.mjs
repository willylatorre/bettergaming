import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as ui from '../server/ui.mjs';

const block=(type,props)=>({type,props,children:[]});
const spec=(...blocks)=>({root:'root',elements:{root:{type:'Stack',props:{},children:blocks.map((_,i)=>'block-'+(i+1))},...Object.fromEntries(blocks.map((b,i)=>['block-'+(i+1),b]))}});
const checklist=block('QuestChecklist',{title:'Next steps',items:['Recruit a character','Find the item']});
test('JSON Render catalog includes the complete gaming vocabulary',()=>{
 assert.equal(typeof ui.normalizeUi,'function');
 const modelSpec=spec(block('PartyBuild',{title:'Party',members:[{name:'Hero',role:'Support',equipment:['Starter item'],notes:'Keep healing available'}]}),block('EquipmentComparison',{title:'Gear',items:[{name:'Sword',stats:[{label:'Attack',value:'+5'}],tradeoff:'More damage'}]}),block('BossStrategy',{title:'Boss',phases:[{name:'Preparation',details:['Heal before starting']}]}),checklist,block('ProgressionPath',{title:'Vision training',rows:[{name:'Hero',steps:['Level 1','Level 4']}]}));
 assert.deepEqual(ui.normalizeUi(modelSpec),modelSpec);
 assert.ok(ui.uiPrompt.includes('PartyBuild'));
 const names=ui.gameCatalog.componentNames;
 assert.deepEqual(names.sort(),['BossStrategy','EquipmentComparison','FactCard','PartyBuild','ProgressionPath','QuestChecklist','Stack'].sort());
});
test('catalog rejects actions, dynamic props, unknown types, cyclic trees and oversized payloads',()=>{
 assert.equal(typeof ui.normalizeUi,'function');
 for(const invalid of [
  {...spec(checklist),state:{secret:'x'}},
  spec({...checklist,on:{press:{action:'setState'}}}),
  spec(block('QuestChecklist',{title:{$state:'/private'},items:['Test']})),
  spec(block('Unknown',{title:'x'})),
  spec({...checklist,children:['root']}),
  spec(block('QuestChecklist',{title:'x',items:Array(25).fill('x')})),
  {...spec(checklist),root:'missing'},
  spec({...checklist,props:{...checklist.props,html:'<script>bad</script>'}}),
  {root:'root',elements:{root:{type:'Stack',props:{},children:['block-1','block-1']},'block-1':checklist}},
 ])assert.equal(ui.normalizeUi(invalid),null);
});
test('legacy saved JSON UI arrays are converted into the current catalog',()=>{
 assert.equal(typeof ui.normalizeUi,'function');
 const old=[{type:'checklist',title:'Next steps',items:['Recruit a character','Find the item']}];
 assert.deepEqual(ui.normalizeUi(old),spec(checklist));
 assert.equal(ui.normalizeUi([]),null);
});
test('fenced spec is removed from prose even if the JSON is incomplete',()=>{
 const good=spec(checklist);
 assert.deepEqual(ui.splitAnswer('Answer\n\x60\x60\x60bettergaming-ui\n'+JSON.stringify(good)+'\n\x60\x60\x60'),{content:'Answer',ui:good});
 assert.deepEqual(ui.splitAnswer('Answer\n\x60\x60\x60bettergaming-ui\n{"root":'),{content:'Answer',ui:null});
});

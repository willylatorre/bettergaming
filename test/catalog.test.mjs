import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as ui from '../server/ui.mjs';

const block=(type,props)=>({type,props,children:[]});
const spec=(...blocks)=>({root:'root',elements:{root:{type:'Stack',props:{},children:blocks.map((_,i)=>'block-'+(i+1))},...Object.fromEntries(blocks.map((b,i)=>['block-'+(i+1),b]))}});
const checklist=block('QuestChecklist',{title:'Next steps',items:['Recruit a character','Find the item']});
test('JSON Render catalog includes the complete gaming vocabulary',()=>{
 assert.equal(typeof ui.normalizeUi,'function');
 const modelSpec=spec(block('PartyBuild',{title:'Party',members:[{name:'Hero',role:'Support',equipment:['Starter item'],notes:'Keep healing available'}]}),block('CharacterProfile',{title:'Hero overview',name:'Hero',role:'Support',element:'Light',abilities:['Cure'],equipment:['Staff'],notes:'Unlocked in chapter 2'}),block('EquipmentComparison',{title:'Gear',items:[{name:'Sword',stats:[{label:'Attack',value:'+5'}],tradeoff:'More damage'}]}),block('ProgressionTimeline',{title:'Story timeline',milestones:[{label:'Chapter 1',title:'Arrival',detail:'Meet the party'},{label:'Chapter 2',title:'Unlock'}]}),block('BossStrategy',{title:'Boss',phases:[{name:'Preparation',details:['Heal before starting']}]}));
 assert.deepEqual(ui.normalizeUi(modelSpec),modelSpec);
 const referenceSpec=spec(block('FactCard',{title:'Mechanic',items:[{label:'Stagger',value:'Closes the break gauge'}]}),checklist,block('ProgressionPath',{title:'Vision training',rows:[{name:'Hero',steps:['Level 1','Level 4']}]}));
 assert.deepEqual(ui.normalizeUi(referenceSpec),referenceSpec);
 assert.ok(ui.uiPrompt.includes('PartyBuild'));
 assert.match(ui.uiPrompt,/Do not repeat identical information/);
 assert.match(ui.uiPrompt,/CharacterProfile/);
 assert.match(ui.uiPrompt,/ProgressionTimeline/);
 assert.match(ui.uiPrompt,/Example props:/);
 const names=ui.gameCatalog.componentNames;
 assert.deepEqual(names.sort(),['BossStrategy','CharacterProfile','EquipmentComparison','FactCard','PartyBuild','ProgressionPath','ProgressionTimeline','QuestChecklist','Stack','Table'].sort());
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

test('table catalog enforces rectangular bounded output',()=>{
 const valid=spec(block('Table',{title:'Comparison',columns:['Option','Reason'],rows:[['A','Known'],['B','Unknown']]}));
 assert.deepEqual(ui.normalizeUi(valid),valid);
 assert.equal(ui.normalizeUi(spec(block('Table',{title:'Broken',columns:['Option','Reason'],rows:[['A','Known','Extra']]}))),null);
 assert.match(ui.uiPrompt,/Do not infer inventory from chapter alone/);
});

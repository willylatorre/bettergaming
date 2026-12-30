import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as ui from '../server/ui.mjs';

const block=(type,props)=>({type,props,children:[]});
const spec=(...blocks)=>({root:'root',elements:{root:{type:'Stack',props:{},children:blocks.map((_,i)=>'block-'+(i+1))},...Object.fromEntries(blocks.map((b,i)=>['block-'+(i+1),b]))}});
const checklist=block('QuestChecklist',{title:'Next steps',items:['Recruit a character','Find the item']});
test('catalog rejects actions, dynamic props, unknown types, cyclic trees and oversized payloads',()=>{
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
test('fenced spec is removed from prose even if the JSON is incomplete',()=>{
 const good=spec(checklist);
 assert.deepEqual(ui.splitAnswer('Answer\n\x60\x60\x60bettergaming-ui\n'+JSON.stringify(good)+'\n\x60\x60\x60'),{content:'Answer',ui:good});
 assert.deepEqual(ui.splitAnswer('Answer\n\x60\x60\x60bettergaming-ui\n{"root":'),{content:'Answer',ui:null});
});

test('table catalog enforces rectangular bounded output',()=>{
 const valid=spec(block('Table',{title:'Comparison',columns:['Option','Reason'],rows:[['A','Known'],['B','Unknown']]}));
 assert.deepEqual(ui.normalizeUi(valid),valid);
 assert.equal(ui.normalizeUi(spec(block('Table',{title:'Broken',columns:['Option','Reason'],rows:[['A','Known','Extra']]}))),null);
});


test('route stepper produces a validated widget-only answer and retains context for future questions',()=>{
 const stepper=spec(block('RouteStepper',{title:'Unlock route',steps:[{title:'Reach the gate',location:'Example area'},{title:'Claim the reward'}]}));
 const result=ui.splitAnswer('\x60\x60\x60bettergaming-ui\n'+JSON.stringify(stepper)+'\n\x60\x60\x60');
 assert.deepEqual(result,{content:'',ui:stepper});assert.match(ui.answerContext(result.content,result.ui),/Claim the reward/);
 assert.match(ui.splitAnswer('\x60\x60\x60bettergaming-ui\n{}').content,/Unable to render/);
 assert.equal(ui.normalizeUi(spec(block('RouteStepper',{title:'Invalid',steps:[]}))),null);
});

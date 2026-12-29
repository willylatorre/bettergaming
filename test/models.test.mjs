import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../server/model.mjs';

const textModel=(id,parameters,pricing={prompt:'0.00000025',completion:'0.0000008'})=>({id,name:id,architecture:{input_modalities:['text'],output_modalities:['text']},supported_parameters:parameters,pricing});
test('OpenRouter catalog exposes text models, MCP compatibility, and per-million prices',()=>{
 assert.equal(typeof model.normalizeModels,'function');
 const rows=model.normalizeModels([
  textModel('deepseek/example',['tools','tool_choice']),
  textModel('vendor/plain',[]),
  {...textModel('vendor/image',[]),architecture:{input_modalities:['text'],output_modalities:['image']}},
  textModel('openrouter/auto',[],{prompt:'-1',completion:'-1'}),
  textModel('vendor/unknown',[],{prompt:'',completion:'invalid'})
 ]);
 assert.deepEqual(rows.map(r=>r.id),['openrouter/auto','deepseek/example','vendor/plain','vendor/unknown']);
 assert.equal(rows[0].chat,true);assert.equal(rows[0].input,null);assert.equal(rows[0].output,null);
 assert.equal(rows[1].chat,true);assert.equal(rows[1].input,0.25);assert.equal(rows[1].output,0.8);
 assert.equal(rows[2].chat,false);assert.equal(rows[3].input,null);assert.equal(rows[3].output,null);
});
test('automatic routing remains selectable when omitted from catalog',()=>{
 assert.equal(typeof model.normalizeModels,'function');
 assert.deepEqual(model.normalizeModels([]).map(r=>r.id),['openrouter/auto']);
});

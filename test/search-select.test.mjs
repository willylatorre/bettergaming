import {test} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';

test('community game picker uses the SDK combobox and retains its accessible label and selected game', async () => {
 const vite=await createServer({configFile:false,optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,watch:null,hmr:false},esbuild:{jsx:'automatic'},appType:'custom'});
 try{
  const {SearchSelect}=await vite.ssrLoadModule('/web/search-select.jsx');
  const {GameForm}=await vite.ssrLoadModule('/web/community.jsx');
  const options=[{value:'dark-souls-2',label:'Dark Souls II',description:'Action RPG'},{value:'dark-souls-3',label:'Dark Souls III',description:'Action RPG'}];
  const render=(props={})=>renderToStaticMarkup(React.createElement(SearchSelect,{label:'Community game',placeholder:'Choose a community game…',options,...props}));
  const empty=render({value:''});
  assert.match(empty,/data-slot="select-trigger"[^>]*role="combobox"/);
  const label=empty.match(/data-slot="select-label" id="([^"]+)">Community game/);
  assert.ok(label);
  assert.ok(empty.includes('aria-labelledby="'+label[1]+'"'));
  assert.match(empty,/data-slot="select-value"[^>]*data-placeholder[^>]*>Choose a community game…/);
  const selected=render({value:'dark-souls-2'});
  assert.match(selected,/data-slot="select-value"[^>]*>Dark Souls II<\/span>/);
  assert.doesNotMatch(selected,/data-placeholder/);
  assert.match(render({value:'removed-game'}),/data-placeholder/);
  assert.match(render({value:'dark-souls-2',disabled:true}),/<button[^>]*disabled/);
  const sort=renderToStaticMarkup(React.createElement(SearchSelect,{ariaLabel:'Sort games',value:'dark-souls-2',options}));
  assert.match(sort,/aria-label="Sort games"/);
  const gameForm=renderToStaticMarkup(React.createElement(GameForm,{games:[{id:'dark-souls-2',title:'Dark Souls II',scope:'community',publication:'published'}]}));
  assert.match(gameForm,/data-slot="select-trigger"/);
  assert.match(gameForm,/<button class="primary" disabled="">Add to my library<\/button>/);
 }finally{await vite.close()}
});

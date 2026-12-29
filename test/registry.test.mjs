import {test} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';
test('real React JSON Render registry renders legacy and new gaming widgets',async()=>{
 const vite=await createServer({configFile:false,optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,watch:null,hmr:false},esbuild:{jsx:'automatic'},appType:'custom'});
 try{
  const {Generative}=await vite.ssrLoadModule('/web/game-ui.jsx');
  const legacy=[{type:'checklist',title:'Next steps',items:['Recruit a character','Find item']}];
  const markup=renderToStaticMarkup(React.createElement(Generative,{ui:legacy}));
  assert.match(markup,/Next steps/);assert.match(markup,/Recruit a character/);assert.match(markup,/checkbox/);
  const build={root:'root',elements:{root:{type:'Stack',props:{},children:['block-1']},'block-1':{type:'PartyBuild',props:{title:'Recommended party',members:[{name:'Example hero',role:'Support',equipment:['Staff'],notes:'Healing'}]},children:[]}}};
  const buildMarkup=renderToStaticMarkup(React.createElement(Generative,{ui:build}));
  assert.match(buildMarkup,/Recommended party/);assert.match(buildMarkup,/Example hero/);assert.match(buildMarkup,/Support/);
 }finally{await vite.close();}
});

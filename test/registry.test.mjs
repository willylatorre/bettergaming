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
  const profile={root:'root',elements:{root:{type:'Stack',props:{},children:['block-1','block-2']},'block-1':{type:'CharacterProfile',props:{title:'Hero overview',name:'Example hero',role:'Tank',element:'Light',abilities:['Shield Wall'],equipment:['Sword'],notes:'Unlocked in chapter 2'},children:[]},'block-2':{type:'ProgressionTimeline',props:{title:'Story timeline',milestones:[{label:'Chapter 1',title:'Arrival',detail:'Meet the party'},{label:'Chapter 2',title:'Unlock'}]},children:[]}}};
  const profileMarkup=renderToStaticMarkup(React.createElement(Generative,{ui:profile}));
  assert.match(profileMarkup,/Hero overview/);assert.match(profileMarkup,/Shield Wall/);assert.match(profileMarkup,/Story timeline/);assert.match(profileMarkup,/Chapter 2/);
 }finally{await vite.close();}
});
test('community review renders added and removed lines and pending source status',async()=>{
 const vite=await createServer({configFile:false,optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,watch:null,hmr:false},esbuild:{jsx:'automatic'},appType:'custom'});
 try{
  const {TextDiff,GameLogo}=await vite.ssrLoadModule('/web/community.jsx');
  const {LiveSources}=await vite.ssrLoadModule('/web/live-sources.jsx');
  const diff=renderToStaticMarkup(React.createElement(TextDiff,{before:'same\nold',after:'same\nnew'}));
  assert.match(diff,/diff-line remove/);assert.match(diff,/diff-line add/);assert.match(diff,/old/);assert.match(diff,/new/);
  assert.match(renderToStaticMarkup(React.createElement(GameLogo,{game:{title:'Final Fantasy Resonance'}})),/FFR/);
  const source={id:'1',url:'https://example.com/guide',title:'Guide',kind:'web'};
  const card=renderToStaticMarkup(React.createElement(LiveSources,{sources:[source],saved:new Set(),pendingSources:new Set([source.url]),scope:'community',canSave:true}));
  assert.match(card,/Submitted for review/);assert.match(card,/disabled/);
 }finally{await vite.close()}
});

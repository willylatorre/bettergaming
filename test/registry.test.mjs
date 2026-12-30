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
  const route={root:'root',elements:{root:{type:'Stack',props:{},children:['block-1']},'block-1':{type:'RouteStepper',props:{title:'Unlock path',steps:[{title:'Reach the gate',location:'Example area'},{title:'Claim reward',detail:'Complete the prerequisite'}]},children:[]}}};
  const routeMarkup=renderToStaticMarkup(React.createElement(Generative,{ui:route}));
  assert.match(routeMarkup,/<ol class="route-stepper">/);assert.match(routeMarkup,/Reach the gate/);assert.match(routeMarkup,/Example area/);assert.match(routeMarkup,/Claim reward/);

 }finally{await vite.close();}
});
test('community review renders added and removed lines and pending source status',async()=>{
 const vite=await createServer({configFile:false,optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,watch:null,hmr:false},esbuild:{jsx:'automatic'},appType:'custom'});
 try{
  const {TextDiff}=await vite.ssrLoadModule('/web/text-diff.jsx');
  const {GameLogo}=await vite.ssrLoadModule('/web/game-logo.jsx');
  const {LiveSources}=await vite.ssrLoadModule('/web/live-sources.jsx');
  const diff=renderToStaticMarkup(React.createElement(TextDiff,{before:'same\nold',after:'same\nnew'}));
  assert.match(diff,/diff-line remove/);assert.match(diff,/diff-line add/);assert.match(diff,/old/);assert.match(diff,/new/);
  assert.match(renderToStaticMarkup(React.createElement(GameLogo,{game:{title:'Final Fantasy Resonance'}})),/FFR/);
  const source={id:'1',url:'https://example.com/guide',title:'Guide',kind:'web'};
  const card=renderToStaticMarkup(React.createElement(LiveSources,{sources:[source],saved:new Set(),pendingSources:new Set([source.url]),scope:'community',canSave:true}));
  assert.match(card,/Submitted for review/);assert.match(card,/disabled/);
  const {SubmissionCard,ContributionsTable}=await vite.ssrLoadModule('/web/contributions.jsx');
  const proposal={id:'p1',game_id:'game',game_title:'Game',path:'guide.md',kind:'edit',status:'pending',summary:'Fix guide',author:'Alice',created_at:new Date().toISOString(),upvotes:2,downvotes:1,my_vote:0,body_markdown:'new line',current_markdown:'old line',source_url:'https://example.com/source',ai_assessment:{recommendation:'needs_changes',confidence:0.7,reason:'Needs a source',evidence:['quote'],conflicts:[],spoilers:false}};
  const ownerCard=renderToStaticMarkup(React.createElement(SubmissionCard,{proposal,me:{admin:true}}));
  assert.match(ownerCard,/Pending · unverified/);assert.match(ownerCard,/AI assessment: needs changes/);assert.match(ownerCard,/Approve &amp; merge/);assert.match(ownerCard,/diff-line add/);assert.match(ownerCard,/Thumbs up/);
  const anonCard=renderToStaticMarkup(React.createElement(SubmissionCard,{proposal,me:null}));
  assert.match(anonCard,/Sign in to vote up/);assert.match(anonCard,/\/sign-in\?return=/);
  const table=renderToStaticMarkup(React.createElement(ContributionsTable,{items:[proposal],me:{admin:true}}));
  assert.match(table,/<table/);assert.match(table,/67% positive/);assert.match(table,/\/contributions\?id=p1/);assert.doesNotMatch(table,/diff-line/);
 }finally{await vite.close()}
});
test('responsive drawer uses an accessible dialog trigger and knowledge categories use disclosure buttons',async()=>{
 const vite=await createServer({configFile:false,optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,watch:null,hmr:false},esbuild:{jsx:'automatic'},appType:'custom'});
 const previous=globalThis.location;
 try{
  const {NavigationDrawer}=await vite.ssrLoadModule('/web/navigation-drawer.jsx');
  const {KnowledgeReader}=await vite.ssrLoadModule('/web/knowledge-reader.jsx');
  const drawer=renderToStaticMarkup(React.createElement(NavigationDrawer,{open:false,onOpenChange:()=>{},title:'Game knowledge',trigger:'Browse knowledge'},'Navigation'));
  assert.match(drawer,/Browse knowledge/);assert.match(drawer,/<button/);assert.match(drawer,/aria-haspopup="dialog"/);
  globalThis.location={hash:''};
  const html=renderToStaticMarkup(React.createElement(KnowledgeReader,{detail:{game:{id:'ff',title:'Game'},documents:[{path:'bosses/strategies.md',revision:1},{path:'characters/rain.md',revision:1}]}}));
  assert.match(html,/Knowledge documents/);assert.match(html,/aria-expanded="false"/);assert.match(html,/Bosses/i);assert.match(html,/Characters/i);assert.doesNotMatch(html,/aria-expanded="true"/);
 }finally{if(previous===undefined)delete globalThis.location;else globalThis.location=previous;await vite.close()}
});
test('Markdown and JSON Render produce real accessible tables, including formatted cells',async()=>{
 const vite=await createServer({configFile:false,optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,watch:null,hmr:false},esbuild:{jsx:'automatic'},appType:'custom'});
 try{
  const {Markdown}=await vite.ssrLoadModule('/web/markdown.jsx');
  const {Generative}=await vite.ssrLoadModule('/web/game-ui.jsx');
  const text='## Picks\n\n| Hero | Why |\n| --- | --- |\n| **Rain** | A \\| B |\n| Lasswell | [Guide](https://example.com) |\n\nEnd.';
  const html=renderToStaticMarkup(React.createElement(Markdown,null,text));
  assert.match(html,/<table>/);assert.match(html,/<th scope="col">Hero<\/th>/);assert.match(html,/<strong>Rain<\/strong>/);assert.match(html,/A \| B/);assert.match(html,/End\./);assert.doesNotMatch(html,/\| --- \|/);
  const raw=renderToStaticMarkup(React.createElement(Markdown,null,'\x60\x60\x60\n| A | B |\n| --- | --- |\n\x60\x60\x60'));
  assert.match(raw,/<pre>/);assert.doesNotMatch(raw,/<table>/);
  const table={root:'root',elements:{root:{type:'Stack',props:{},children:['block-1']},'block-1':{type:'Table',props:{title:'Assignments',columns:['Hero','Vision'],rows:[['Rain','Unknown']]},children:[]}}};
  const widget=renderToStaticMarkup(React.createElement(Generative,{ui:table}));
  assert.match(widget,/Assignments/);assert.match(widget,/<th scope="row">Rain<\/th>/);assert.match(widget,/<td>Unknown<\/td>/);
 }finally{await vite.close()}
});
test('player memory shows scoped remembered items, provenance, history and clear control',async()=>{
 const vite=await createServer({configFile:false,optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,watch:null,hmr:false},esbuild:{jsx:'automatic'},appType:'custom'});
 try{
  const {PlayerMemory}=await vite.ssrLoadModule('/web/player-memory.jsx');
  const items=[{id:'one',status:'active',kind:'progress',content:'Chapter 3',edited_by:'extractor',evidence:'I reached chapter 3',source_message_id:'7'},{id:'two',status:'superseded',kind:'goal',content:'Previous goal',edited_by:'user'}];
  const html=renderToStaticMarkup(React.createElement(PlayerMemory,{game:{id:'ff',title:'Example game'},state:{items,memory_revision:2}}));
  assert.match(html,/What I know about this game/);assert.match(html,/Example game/);assert.match(html,/Chapter 3/);assert.match(html,/Chat message #7/);assert.match(html,/Previous goal/);assert.match(html,/Clear memory/);assert.match(html,/Remembered from conversation/);
  const empty=renderToStaticMarkup(React.createElement(PlayerMemory,{game:{id:'ff',title:'Example game'},state:{items:[],memory_revision:3}}));assert.match(empty,/Nothing remembered yet/);
 }finally{await vite.close()}
});

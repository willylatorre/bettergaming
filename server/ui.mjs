import {defineCatalog} from '@json-render/core';
import {schema} from '@json-render/react/schema';
import {z} from 'zod';

const title=z.string().min(1).max(160);
const short=z.string().min(1).max(150);
const detail=z.string().min(1).max(600);
const entries=(item,max)=>z.array(item).min(1).max(max);
const stat=z.strictObject({label:short,value:z.string().min(1).max(1000)});
const props={
 Stack:z.strictObject({}),
 FactCard:z.strictObject({title,items:entries(stat,12)}),
 PartyBuild:z.strictObject({title,members:entries(z.strictObject({name:short,role:short,equipment:entries(short,8),notes:detail}),8)}),
 CharacterProfile:z.strictObject({title,name:short,role:short,element:short.optional(),abilities:entries(short,8).optional(),equipment:entries(short,8).optional(),notes:detail.optional()}),
 EquipmentComparison:z.strictObject({title,items:entries(z.strictObject({name:short,stats:entries(stat,8),tradeoff:detail}),6)}),
 ProgressionPath:z.strictObject({title,rows:entries(z.strictObject({name:short,steps:entries(short,8)}),10)}),
 ProgressionTimeline:z.strictObject({title,milestones:entries(z.strictObject({label:short,title:short,detail:detail.optional()}),12)}),
 BossStrategy:z.strictObject({title,phases:entries(z.strictObject({name:short,details:entries(detail,6)}),8)}),
 QuestChecklist:z.strictObject({title,items:entries(z.string().min(1).max(200),12)})
};
const descriptions={
 Stack:'Root layout: one vertical column of up to five game components.',
 FactCard:'Compact key/value reference facts for one game mechanic, item, or character.',
 PartyBuild:'Recommended party members with roles, equipment or visions, and the reasoning for each.',
 CharacterProfile:'Single character overview with role, element or affinity, key abilities, equipment or visions, and usage or unlock notes.',
 EquipmentComparison:'Compare equipment or build choices side by side using known stats and qualitative tradeoffs.',
 ProgressionPath:'Ordered leveling, unlock, or vision progression steps for each character.',
 ProgressionTimeline:'Ordered chapter, arc, act or milestone timeline with key events, unlocks and goals at each stage.',
 BossStrategy:'Preparation and fight phases, with expandable strategy details. No spoilers unless requested.',
 QuestChecklist:'A locally interactive checklist of tasks, unlocks, or quest steps; do not mark tasks completed.'
};
export const gameCatalog=defineCatalog(schema,{
 components:Object.fromEntries(Object.entries(props).map(([name,definition])=>[name,{props:definition,slots:name==='Stack'?['default']:[],events:[],description:descriptions[name]}])),
 actions:{}
});

// JSON Render supports expressive bindings and actions; this gaming catalog
// intentionally accepts literal data only and a shallow tree. The model never
// gets access to application state, navigation, network or memory mutations.
const leafType=Object.keys(props).filter(name=>name!=='Stack');
const element=z.discriminatedUnion('type',Object.entries(props).map(([type,p])=>z.strictObject({type:z.literal(type),props:p,children:type==='Stack'?entries(z.string().regex(/^block-[1-5]$/),5):z.array(z.never()).length(0)})));
const tree=z.strictObject({root:z.literal('root'),elements:z.record(z.string().regex(/^(root|block-[1-5])$/),element)});
const legacy=z.array(z.discriminatedUnion('type',[
 z.strictObject({type:z.literal('card'),...props.FactCard.shape}),
 z.strictObject({type:z.literal('progression'),...props.ProgressionPath.shape}),
 z.strictObject({type:z.literal('checklist'),...props.QuestChecklist.shape})
])).min(1).max(5);
const legacyTypes={card:'FactCard',progression:'ProgressionPath',checklist:'QuestChecklist'};
function convertLegacy(value){
 const parsed=legacy.safeParse(value);
 if(!parsed.success)return null;
 const entries=parsed.data.map(({type,...p},i)=>['block-'+(i+1),{type:legacyTypes[type],props:p,children:[]}]);
 return {root:'root',elements:{root:{type:'Stack',props:{},children:entries.map(([id])=>id)},...Object.fromEntries(entries)}};
}
export function normalizeUi(value){
 try{
  if(value==null||JSON.stringify(value).length>24000)return null;
  const candidate=Array.isArray(value)?convertLegacy(value):value;
  const parsed=tree.safeParse(candidate);
  if(!parsed.success)return null;
  const spec=parsed.data,root=spec.elements.root;
  if(root?.type!=='Stack'||Object.keys(spec.elements).length!==root.children.length+1||new Set(root.children).size!==root.children.length)return null;
  if(root.children.some(id=>!Object.hasOwn(spec.elements,id)||!leafType.includes(spec.elements[id].type)))return null;
  return gameCatalog.validate(spec).success?spec:null;
 }catch{return null;}
}
export function parseUi(text){try{return normalizeUi(JSON.parse(text));}catch{return null;}}
const example={root:'root',elements:{root:{type:'Stack',props:{},children:['block-1']},'block-1':{type:'QuestChecklist',props:{title:'Next steps',items:['Find the item']},children:[]}}};
const examples={
 FactCard:{title:'Mechanic',items:[{label:'Stagger',value:'Short reference fact'}]},
 PartyBuild:{title:'Suggested party',members:[{name:'Hero',role:'Tank',equipment:['Sword'],notes:'Why this member fits'}]},
 CharacterProfile:{title:'Hero overview',name:'Hero',role:'Tank',element:'Light',abilities:['Shield Wall'],equipment:['Sword'],notes:'How to use or unlock this character'},
 EquipmentComparison:{title:'Gear comparison',items:[{name:'Sword A',stats:[{label:'Attack',value:'+10'}],tradeoff:'Higher damage, no defense'}]},
 ProgressionPath:{title:'Progression plan',rows:[{name:'Hero',steps:['Level 1','Level 10','Level 20']}]},
 ProgressionTimeline:{title:'Chapter timeline',milestones:[{label:'Chapter 1',title:'Arrival',detail:'Key event or goal'},{label:'Chapter 2',title:'Unlock',detail:'What changes'}]},
 BossStrategy:{title:'Boss strategy',phases:[{name:'Preparation',details:['What to bring before the fight']}]},
 QuestChecklist:{title:'Next steps',items:['Find the item']}
};
export const uiPrompt=[
 'Answer the question normally in Markdown. When the answer matches one of the component intents below, include exactly one fenced bettergaming-ui JSON Render spec after the prose. This is expected, not optional: do not omit the UI just because the prose already explains it. Keep the prose complete, and only include facts grounded in retrieved evidence or player context. Never invent data; if a matching component would require unknown information, omit the fence.',
 'Choose components by intent: party, team, character roster, roles, equipment/visions or recommended lineup -> PartyBuild. Single character overview, who is X, role, element/affinity, abilities or how to use/unlock a character -> CharacterProfile. Equipment, weapon, gear, build comparison or "which is better" -> EquipmentComparison. Per-character leveling, unlock or vision training step sequences -> ProgressionPath. Chapter, arc, act, story progression or ordered milestone timeline -> ProgressionTimeline. Boss fight, enemy strategy, preparation or fight phases -> BossStrategy. Quest steps, tasks, unlocks or actionable next steps -> QuestChecklist. Mechanic, item or reference facts without one of the above structures -> FactCard. Stack 1–5 components when the answer spans multiple intents (for example CharacterProfile plus PartyBuild, or ProgressionTimeline plus QuestChecklist).',
 'Return a complete JSON object, not JSON patches. Required root key "root" with a Stack and 1–5 child IDs "block-1" through "block-5". Every leaf has type, props and children: []. No actions, events, expressions, state, HTML, links or extra properties. Use literal strings. The fence label must be exactly bettergaming-ui.',
 'Example format (illustrative, not game evidence):\n```bettergaming-ui\n'+JSON.stringify(example)+'\n```',
 'Available leaf components (intent, props JSON Schema, and literal prop shape example — all values illustrative, not game evidence):',
 ...leafType.map(type=>type+' — '+descriptions[type]+' Schema: '+JSON.stringify(z.toJSONSchema(props[type],{target:'draft-7'}))+' Example props: '+JSON.stringify(examples[type]))
].join('\n');
export function splitAnswer(text){
 const fence=text.match(/(?:^|\n)?```bettergaming-ui[^\S\n]*\n?/);
 if(!fence)return {content:text,ui:null};
 const content=text.slice(0,fence.index).trim();
 const remainder=text.slice(fence.index+fence[0].length);
 const end=remainder.indexOf('```');
 return {content,ui:end<0?null:parseUi(remainder.slice(0,end).trim())};
}

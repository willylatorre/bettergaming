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
 Table:z.strictObject({title,columns:z.array(short).min(2).max(6),rows:entries(z.array(z.string().max(600)).min(2).max(6),20)}),
 PartyBuild:z.strictObject({title,members:entries(z.strictObject({name:short,role:short,equipment:entries(short,8),alternatives:entries(short,4).optional(),notes:detail}),8)}),
 CharacterProfile:z.strictObject({title,name:short,role:short,element:short.optional(),abilities:entries(short,8).optional(),equipment:entries(short,8).optional(),notes:detail.optional()}),
 EquipmentComparison:z.strictObject({title,items:entries(z.strictObject({name:short,stats:entries(stat,8),tradeoff:detail}),6)}),
 ProgressionPath:z.strictObject({title,rows:entries(z.strictObject({name:short,steps:entries(short,8)}),10)}),
 RouteStepper:z.strictObject({title,steps:entries(z.strictObject({title:short,detail:detail.optional(),location:short.optional()}),12)}),
 ProgressionTimeline:z.strictObject({title,milestones:entries(z.strictObject({label:short,title:short,detail:detail.optional()}),12)}),
 BossStrategy:z.strictObject({title,phases:entries(z.strictObject({name:short,details:entries(detail,6)}),8)}),
 QuestChecklist:z.strictObject({title,items:entries(z.string().min(1).max(200),12)})
};
const descriptions={
 Stack:'Root layout: one vertical column of up to five game components.',
 FactCard:'Compact key/value reference facts for one game mechanic, item, or character.',
 Table:'Compact row-oriented table for comparisons, assignments, item locations, ranks, or other tabular evidence. Every row has exactly the same number of cells as columns.',
 PartyBuild:'Recommended party members with roles, equipment or visions, and the reasoning for each.',
 CharacterProfile:'Single character overview with role, element or affinity, key abilities, equipment or visions, and usage or unlock notes.',
 EquipmentComparison:'Compare equipment or build choices side by side using known stats and qualitative tradeoffs.',
 ProgressionPath:'Ordered leveling, unlock, or vision progression steps for each character.',
 RouteStepper:'Ordered actionable instructions: what to do next, routes, acquisition sequences, combat turns and unlock prerequisites. One action per step.',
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
  if(root.children.some(id=>{const e=spec.elements[id];return e.type==='Table'&&e.props.rows.some(row=>row.length!==e.props.columns.length)}))return null;
  return gameCatalog.validate(spec).success?spec:null;
 }catch{return null;}
}
export function parseUi(text){try{return normalizeUi(JSON.parse(text));}catch{return null;}}
const example={root:'root',elements:{root:{type:'Stack',props:{},children:['block-1']},'block-1':{type:'QuestChecklist',props:{title:'Next steps',items:['Find the item']},children:[]}}};
const examples={
 FactCard:{title:'Mechanic',items:[{label:'Stagger',value:'Short reference fact'}]},
 Table:{title:'Assignments',columns:['Character','Current assignment','Alternative (if available)'],rows:[['Hero','Example gear','Unknown']]},
 PartyBuild:{title:'Suggested party',members:[{name:'Hero',role:'Tank',equipment:['Sword'],alternatives:['Spear'],notes:'Why this member fits'}]},
 CharacterProfile:{title:'Hero overview',name:'Hero',role:'Tank',element:'Light',abilities:['Shield Wall'],equipment:['Sword'],notes:'How to use or unlock this character'},
 EquipmentComparison:{title:'Gear comparison',items:[{name:'Sword A',stats:[{label:'Attack',value:'+10'}],tradeoff:'Higher damage, no defense'}]},
 ProgressionPath:{title:'Progression plan',rows:[{name:'Hero',steps:['Level 1','Level 10','Level 20']}]},
 RouteStepper:{title:'How to unlock the item',steps:[{title:'Reach the gate',location:'Example area',detail:'Complete the prerequisite'},{title:'Claim the item'}]},
 ProgressionTimeline:{title:'Chapter timeline',milestones:[{label:'Chapter 1',title:'Arrival',detail:'Key event or goal'},{label:'Chapter 2',title:'Unlock',detail:'What changes'}]},
 BossStrategy:{title:'Boss strategy',phases:[{name:'Preparation',details:['What to bring before the fight']}]},
 QuestChecklist:{title:'Next steps',items:['Find the item']}
};
export const uiPrompt=[
 'Default to a very short answer: one direct sentence or the appropriate widget, typically under 80 words of prose. No greeting, introduction, recap, offer to help, follow-up question or conversational filler. Only ask a brief clarification if essential facts are missing and no safe useful answer is possible. Expand only when the user requests detail or the task genuinely needs it. Prefer a structured UI for lists, comparisons, builds, and actionable sequences; do not repeat its content in prose. For a widget-only response use no prose unless a short conclusion, uncertainty or citation is needed. Cite actual evidence in concise Markdown outside the UI.',
 'Choose the most useful component: item locations, roster assignments, stats and comparisons -> Table; actual simultaneous party lineup -> PartyBuild; one character -> CharacterProfile; equipment tradeoffs -> EquipmentComparison; sequential training per character -> ProgressionPath; instructions, turn-by-turn combat, routes, how to obtain or unlock something -> RouteStepper; chapter or milestone overview -> ProgressionTimeline; boss preparation and phases -> BossStrategy; independent tasks, missables, quests or collectible goals -> QuestChecklist. For multi-step questions always consider a stepper or checklist rather than a wall of prose. Prefer one component, at most two if distinct. Keep widget titles short and skip introductory text. Each card note should normally be one short sentence; avoid duplicating the title or equipment.',
 'For builds, distinguish what is unlocked or obtainable from what the player explicitly owns or has equipped. Do not infer inventory from chapter alone. Respect limited copies, slot limits, character availability, prerequisites and mutually exclusive choices. PartyBuild equipment is the simultaneous recommended loadout; place alternatives in the optional alternatives list, never as simultaneous equipment. If the roster or exact values are not verified, say unknown or label assumptions. Never fabricate stats, mastery ranks, unlocks or tier ratings. Cross-check conflicts against evidence; cite actual sources, not illustrative catalog examples.',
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
 const ui=end<0?null:parseUi(remainder.slice(0,end).trim());
 return {content:content||(!ui?'Unable to render this answer. Please try again.':''),ui};
}

// Keep widget-only answers meaningful to the next model turn and background jobs.
export function answerContext(content,ui){
 return content?.trim()?content:ui?JSON.stringify(ui).slice(0,4000):'';
}

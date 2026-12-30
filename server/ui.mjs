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
 Table:'Compact row-oriented table for comparisons, assignments, item locations, ranks, or other tabular evidence. Every row has exactly the same number of cells as columns.',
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
  if(root.children.some(id=>{const e=spec.elements[id];return e.type==='Table'&&e.props.rows.some(row=>row.length!==e.props.columns.length)}))return null;
  return gameCatalog.validate(spec).success?spec:null;
 }catch{return null;}
}
export function parseUi(text){try{return normalizeUi(JSON.parse(text));}catch{return null;}}
const example={root:'root',elements:{root:{type:'Stack',props:{},children:['block-1']},'block-1':{type:'QuestChecklist',props:{title:'Next steps',items:['Find the item']},children:[]}}};
const examples={
 FactCard:{title:'Mechanic',items:[{label:'Stagger',value:'Short reference fact'}]},
 Table:{title:'Assignments',columns:['Character','Current assignment','Alternative (if available)'],rows:[['Hero','Example gear','Unknown']]},
 PartyBuild:{title:'Suggested party',members:[{name:'Hero',role:'Tank',equipment:['Sword'],notes:'Why this member fits'}]},
 CharacterProfile:{title:'Hero overview',name:'Hero',role:'Tank',element:'Light',abilities:['Shield Wall'],equipment:['Sword'],notes:'How to use or unlock this character'},
 EquipmentComparison:{title:'Gear comparison',items:[{name:'Sword A',stats:[{label:'Attack',value:'+10'}],tradeoff:'Higher damage, no defense'}]},
 ProgressionPath:{title:'Progression plan',rows:[{name:'Hero',steps:['Level 1','Level 10','Level 20']}]},
 ProgressionTimeline:{title:'Chapter timeline',milestones:[{label:'Chapter 1',title:'Arrival',detail:'Key event or goal'},{label:'Chapter 2',title:'Unlock',detail:'What changes'}]},
 BossStrategy:{title:'Boss strategy',phases:[{name:'Preparation',details:['What to bring before the fight']}]},
 QuestChecklist:{title:'Next steps',items:['Find the item']}
};
export const uiPrompt=[
 'Answer in concise Markdown with a direct, evidence-backed recommendation. Use a structured UI only when it improves the answer. Do not repeat identical information in prose, Markdown tables and widgets. Keep the key conclusion and qualifications in prose so it remains useful if the widget is unavailable. Prefer one concise Table for multi-row comparisons and item/party assignments, or a standard Markdown table on separate lines (header, separator, one row per line), never both for the same data.',
 'Choose components by intent: tabular comparison, roster assignments, locations, levels, costs or stats -> Table; actual party lineup with simultaneous compatible equipment -> PartyBuild; one character -> CharacterProfile; equipment/gear tradeoffs with shared attributes -> EquipmentComparison; sequential per-character training -> ProgressionPath; chapter or milestone timeline -> ProgressionTimeline; boss preparation/fight phases -> BossStrategy; actionable tasks -> QuestChecklist; compact reference -> FactCard. Prefer one or two distinct components, only stack more if genuinely useful. Avoid long dense cards for rows that fit a table.',
 'For builds, distinguish what is unlocked or obtainable from what the player explicitly owns or has equipped. Do not infer inventory from chapter alone. Respect limited copies, slot limits, character availability, prerequisites and mutually exclusive choices. Label alternative options separately; never present alternatives as simultaneous equipment. If the roster or exact values are not verified, say unknown, ask a focused question, or label an assumption. Never make up exact stats, mastery ranks, unlocks or tier ratings. Cross-check conflicts against actual evidence; cite actual sources, not illustrative catalog examples.',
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

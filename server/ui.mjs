import {defineCatalog} from '@json-render/core';
import {schema} from '@json-render/react/schema';
import {z} from 'zod';

const title=z.string().min(1).max(160);
const short=z.string().min(1).max(150);
const detail=z.string().min(1).max(600);
const entries=(item,max)=>z.array(item).min(1).max(max);
const stat=z.strictObject({label:short,value:z.string().min(1).max(1000)});
const priority=z.enum(['now','next','later','keep']);
const upgrade=z.strictObject({name:short,current:z.string().min(1).max(40),target:z.string().min(1).max(40),benefit:detail,priority,cost:short.optional()});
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
 UpgradePlan:z.strictObject({title,groups:entries(z.strictObject({name:short,role:short.optional(),upgrades:entries(upgrade,8)}),8)}),
 RankedChoices:z.strictObject({title,items:entries(z.strictObject({name:short,reason:detail,tradeoff:detail.optional(),verdict:short.optional()}),10)}),
 Loadout:z.strictObject({title,name:short,role:short.optional(),slots:entries(z.strictObject({slot:short,item:short,note:detail.optional(),alternative:short.optional()}),12)}),
 MetricComparison:z.strictObject({title,metric:short,unit:z.string().max(30),items:z.array(z.strictObject({name:short,value:z.number().min(0).max(1e12),note:short.optional()})).min(2).max(10)}),
 UnlockRequirements:z.strictObject({title,requirements:entries(z.strictObject({name:short,status:z.enum(['met','missing','unknown']),detail:detail.optional()}),10),nextAction:detail.optional()}),
 FarmingRoutes:z.strictObject({title,target:short,routes:entries(z.strictObject({location:short,method:detail,availability:z.enum(['repeatable','once','limited','unknown']),yield:short.optional(),requirement:short.optional()}),6)}),
 CombatRotation:z.strictObject({title,opening:entries(short,8).optional(),loop:entries(short,10),resetWhen:short.optional()}),
 BuildBreakpoints:z.strictObject({title,subject:short,breakpoints:entries(z.strictObject({threshold:short,unlock:short,impact:detail.optional()}),8)}),
 ResourcePlan:z.strictObject({title,resource:short,onHand:short.optional(),allocations:entries(z.strictObject({action:z.enum(['spend','save','defer']),target:short,amount:short.optional(),reason:detail}),8)}),
 QuestChecklist:z.strictObject({title,items:entries(z.string().min(1).max(200),12)})
};
const descriptions={
 Stack:'Root layout: one vertical column of up to five game components.',
 FactCard:'Compact key/value reference facts for one game mechanic, item, or character.',
 Table:'Compact row-oriented table for comparisons, assignments, item locations, ranks, or other tabular evidence. Every row has exactly the same number of cells as columns.',
 PartyBuild:'Recommended party members with roles, equipment or visions, and the reasoning for each.',
 CharacterProfile:'Single character overview with role, element or affinity, key abilities, equipment or visions, and usage or unlock notes.',
 EquipmentComparison:'Compare equipment or build choices side by side using known stats and qualitative tradeoffs.',
 ProgressionPath:'Short consecutive levels, unlock names or locations. Each step should be a brief label, not a recommendation or sentence; use UpgradePlan for investment decisions.',
 RouteStepper:'Ordered actionable instructions: what to do next, routes, acquisition sequences, combat turns and unlock prerequisites. One action per step.',
 ProgressionTimeline:'Ordered chapter, arc, act or milestone timeline with key events, unlocks and goals at each stage.',
 BossStrategy:'Preparation and fight phases, with expandable strategy details. No spoilers unless requested.',
 UpgradePlan:'Prioritized upgrades or mastery, skill, gear and resource investment plans grouped by character or category. Separate current and target rank/level, payoff, optional known cost and timing (now, next, later, keep). Keep means retain the current value (current equals target).',
 RankedChoices:'Ordered recommendations, best picks, tier or farming priorities with a concise reason, optional drawback and optional evidence-supported verdict for each option.',
 Loadout:'One character or build with distinct equipment, skill, vision or perk slots, item per slot, optional substitution and why it fits.',
 MetricComparison:'Horizontal zero-based bars for two to ten known nonnegative values of one metric with a common unit. Use for real numeric comparisons such as costs, damage, HP or quantities, never subjective ratings or guessed percentages.',
 UnlockRequirements:'What must be true before a quest, character, class or area unlocks. Mark met or missing only when player context confirms it; otherwise use unknown.',
 FarmingRoutes:'Where to get a specific item or material. Separate repeatable routes, one-time rewards and limited sources; include verified yield or entry requirement when useful.',
 CombatRotation:'A repeatable in-game ability or turn sequence. Separate one-time opener from the loop and state when to reset if known. Use BossStrategy for enemy phases.',
 BuildBreakpoints:'What changes at specific verified levels, ranks, stacks or stat thresholds for one character, ability or piece of gear. Use UpgradePlan to recommend what to invest in next.',
 ResourcePlan:'Where to spend or hold one named currency or material across competing goals. Specify an amount only when known or explicitly proposed as an allocation from a known budget.',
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
const element=z.discriminatedUnion('type',Object.entries(props).map(([type,p])=>z.strictObject({type:z.literal(type),props:p,children:type==='Stack'?z.array(z.string().regex(/^block-[1-5]$/)).max(5):z.array(z.never()).length(0)})));
const tree=z.strictObject({root:z.literal('root'),elements:z.record(z.string().regex(/^(root|block-[1-5])$/),element),entities:z.unknown().optional()});
const entity=z.strictObject({
 id:z.string().regex(/^entity-[1-6]$/),
 kind:z.enum(['item','location','character']),
 name:z.string().trim().min(1).max(100),
 summary:z.string().trim().min(1).max(280),
 sourceUrl:z.string().max(2000).optional()
});
function entityCards(input){
 if(!Array.isArray(input))return [];
 const cards=[],ids=new Set(),names=new Set();
 for(const entry of input.slice(0,6)){
  const result=entity.safeParse(entry);
  if(!result.success)continue;
  const card=result.data,name=card.name.toLowerCase();
  if(ids.has(card.id)||names.has(name))continue;
  if(card.sourceUrl){
   try{
    const url=new URL(card.sourceUrl);
    if(url.protocol!=='https:'||url.username||url.password)delete card.sourceUrl;
   }catch{delete card.sourceUrl;}
  }
  cards.push(card);ids.add(card.id);names.add(name);
 }
 return cards;
}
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
  const {entities,...spec}=parsed.data,root=spec.elements.root;
  const cards=entityCards(entities);
  if(root?.type!=='Stack'||Object.keys(spec.elements).length!==root.children.length+1||new Set(root.children).size!==root.children.length)return null;
  if(root.children.some(id=>!Object.hasOwn(spec.elements,id)||!leafType.includes(spec.elements[id].type)))return null;
  if(root.children.some(id=>{
   const e=spec.elements[id];
   return (e.type==='Table'&&e.props.rows.some(row=>row.length!==e.props.columns.length))
    ||(e.type==='UpgradePlan'&&e.props.groups.some(group=>group.upgrades.some(upgrade=>upgrade.priority==='keep'&&upgrade.current!==upgrade.target)));
  }))return null;
  if(!root.children.length&&!cards.length)return null;
  if(!gameCatalog.validate(spec).success)return null;
  return cards.length?{...spec,entities:cards}:spec;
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
 UpgradePlan:{title:'Next upgrades',groups:[{name:'Hero',role:'Support',upgrades:[{name:'Example skill',current:'4',target:'7',benefit:'Unlock the next passive',priority:'now',cost:'200 points'},{name:'Example gear',current:'5',target:'5',benefit:'Already has the needed effect',priority:'keep'}]}]},
 RankedChoices:{title:'Best options',items:[{name:'Option A',reason:'Fits the current goal',tradeoff:'Requires a rare material',verdict:'Best fit'},{name:'Option B',reason:'Available sooner'}]},
 Loadout:{title:'Recommended loadout',name:'Hero',role:'Support',slots:[{slot:'Weapon',item:'Example staff',note:'Supports healing',alternative:'Example wand'}]},
 MetricComparison:{title:'Upgrade costs',metric:'Cost',unit:'points',items:[{name:'Option A',value:200},{name:'Option B',value:500}]},
 UnlockRequirements:{title:'Unlock the arena',requirements:[{name:'Finish the qualifier',status:'met'},{name:'Arena permit',status:'unknown'}],nextAction:'Check your key items for the arena permit.'},
 FarmingRoutes:{title:'Where to get upgrade ore',target:'Upgrade ore',routes:[{location:'Lower mine',method:'Repeat the gathering circuit',availability:'repeatable'},{location:'Mining quest',method:'Claim the completion reward',availability:'once'}]},
 CombatRotation:{title:'Support rotation',opening:['Apply the shield'],loop:['Refresh the buff','Use the recovery skill'],resetWhen:'Reapply the shield after a phase transition.'},
 BuildBreakpoints:{title:'Passive unlocks',subject:'Example skill',breakpoints:[{threshold:'Rank 4',unlock:'Guard passive',impact:'Improves survivability after blocking.'}]},
 ResourcePlan:{title:'Plan your upgrade tokens',resource:'Upgrade tokens',onHand:'6',allocations:[{action:'spend',target:'Main weapon',amount:'2',reason:'Unlocks the next upgrade tier.'},{action:'save',target:'Next unlock',amount:'4',reason:'Reserve the remainder for the next upgrade.'}]},
 QuestChecklist:{title:'Next steps',items:['Find the item']}
};
export const uiPrompt=[
 'Default to a very short answer: one direct sentence or the appropriate widget, typically under 80 words of prose. No greeting, introduction, recap, offer to help, follow-up question or conversational filler. Only ask a brief clarification if essential facts are missing and no safe useful answer is possible. Expand only when the user requests detail or the task genuinely needs it. Prefer a structured UI for lists, comparisons, builds, and actionable sequences; do not repeat its content in prose. For a widget-only response use no prose unless a short conclusion, uncertainty or citation is needed. Cite actual evidence in concise Markdown outside the UI.',
 'Choose the layout by the gameplay decision the player is making. For any grounded multi-step plan, set of options, build, route or list of requirements, default to purpose-built UI even if the player did not ask for a table or visual. Use a direct sentence for an isolated fact or when evidence cannot support useful structure.',
 'Investment: “what level next?” → UpgradePlan. Put the character with the most urgent confirmed investment first. Within each group, order now, next, later, keep. Use separate rows for each leg of a rank path, with the payoff for each; keep unknown starting ranks explicit. “What unlocks at each rank?” → BuildBreakpoints. “What should I spend or save this currency on?” → ResourcePlan.',
 'Access and acquisition: “can I unlock this now?” → UnlockRequirements. “Where can I farm it?” → FarmingRoutes; repeatable and one-time sources must be distinguishable. “How do I get there from here?” → RouteStepper. Use QuestChecklist for independent tasks and ProgressionTimeline for milestones rather than directions.',
 'Fights and builds: “what do I cast or do each turn?” → CombatRotation for a repeatable loop; BossStrategy for enemy phases and counters. Use Loadout for one character’s slots, PartyBuild for a simultaneous lineup, CharacterProfile for an overview, and RankedChoices for alternatives ordered by fit. Use EquipmentComparison for multiple known attributes, MetricComparison for one verified numeric metric with a shared unit, and Table for other genuinely tabular evidence.',
 'Use one widget when it covers the decision. Combine two or three only when each helps with a different decision: UpgradePlan plus ResourcePlan for level targets and competing spending, UnlockRequirements plus RouteStepper for access and directions, or BossStrategy plus CombatRotation for enemy cues and player inputs. Keep the primary decision first. Do not restate the widget in prose or repeat a list across widgets. Use the game’s names for resources, ranks, mechanics and slots, with short labels and concrete payoffs.',
 'For builds, distinguish what is unlocked or obtainable from what the player explicitly owns or has equipped. Do not infer inventory from chapter alone. Respect limited copies, slot limits, character availability, prerequisites and mutually exclusive choices. PartyBuild equipment is the simultaneous recommended loadout; place alternatives in the optional alternatives list, never as simultaneous equipment. If the roster or exact values are not verified, say unknown or label assumptions. Never fabricate stats, mastery ranks, unlocks or tier ratings. Cross-check conflicts against evidence; cite actual sources, not illustrative catalog examples.',
 'Return a complete JSON object, not JSON patches. Required root key "root" with a Stack and up to 5 child IDs "block-1" through "block-5". Every leaf has type, props and children: []. No actions, events, expressions, state, HTML or extra properties. No links inside leaf props. Use literal strings. The fence label must be exactly bettergaming-ui.',
 'Make key named items, places or characters inspectable when retrieved evidence supports a useful summary. Add an optional top-level entities array with up to six entries shaped like {"id":"entity-1","kind":"item","name":"Example compass","summary":"Reveals nearby landmarks.","sourceUrl":"https://wiki.example.org/compass"}. The URL is optional: copy an exact page URL returned for that entity in this turn’s evidence, preferably its wiki page. Never guess a URL or use the wiki homepage as a substitute. Use only item, location or character. Omit ambiguous names, speculative details, and future spoilers. In prose use [Exact name](#entity-1) for the first useful mention. In widgets keep the exact plain entity name in a named field so the app can link it. If only prose and entity cards are needed, use an empty Stack children array.',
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
 const prose=content?.trim()||'';
 if(!ui)return prose;
 const widget=JSON.stringify(ui).slice(0,4000);
 return prose?prose+'\nGameplay UI: '+widget:widget;
}

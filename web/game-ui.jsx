import React,{useMemo,useState} from 'react';
import {defineRegistry,JSONUIProvider,Renderer} from '@json-render/react';
import {Checkbox,CheckboxIndicator} from '@ui-sdk/react/checkbox';
import {Accordion,AccordionHeader,AccordionItem,AccordionPanel,AccordionTrigger} from '@ui-sdk/react/accordion';
import {ArrowRight,Check,ChevronDown,Shield,Users,Swords,Route,ListChecks,BookOpen,UserRound,Milestone,Table2,TrendingUp,ListOrdered,Package,ChartNoAxesColumn,LockKeyhole,Pickaxe,Repeat2,Coins} from 'lucide-react';
import {gameCatalog,normalizeUi} from '../server/ui.mjs';
import {EntityName} from './entity-cards.jsx';
import './game-widgets.css';

function Widget({title,icon:Icon,children}){
 return <section className="game-widget"><div className="game-widget-heading"><Icon size={17} aria-hidden="true"/><h3>{title}</h3></div>{children}</section>;
}
function FactCard({props}){
 return <Widget title={props.title} icon={BookOpen}><dl className="game-facts">{props.items.map((item,i)=><div key={i}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}</dl></Widget>;
}
function Table({props}){
 return <Widget title={props.title} icon={Table2}><div className="comparison-table-wrap" tabIndex={0} role="region" aria-label={props.title}><table className="comparison-table game-data-table"><thead><tr>{props.columns.map((column,i)=><th key={i} scope="col">{column}</th>)}</tr></thead><tbody>{props.rows.map((row,i)=><tr key={i}>{row.map((cell,j)=>j===0?<th scope="row" key={j}>{cell}</th>:<td key={j}>{cell}</td>)}</tr>)}</tbody></table></div></Widget>;
}
function PartyBuild({props}){
 return <Widget title={props.title} icon={Users}><div className="party-grid">{props.members.map((member,i)=><article key={i} className="party-member"><div className="party-member-title"><span className="member-avatar" aria-hidden="true"><UserRound size={19}/></span><div><h4><EntityName>{member.name}</EntityName></h4><span className="member-role">{member.role}</span></div></div><div className="party-loadout"><span className="character-profile-label">Recommended</span><div className="equipment-list" aria-label="Recommended equipment or Visions">{member.equipment.map((item,j)=><span key={j}>{item}</span>)}</div></div>{member.alternatives?.length>0&&<div className="party-alternatives"><span className="character-profile-label">Alternatives</span><div className="equipment-list">{member.alternatives.map((item,j)=><span key={j}>{item}</span>)}</div></div>}<p>{member.notes}</p></article>)}</div></Widget>;
}
function CharacterProfile({props}){
 return <Widget title={props.title} icon={UserRound}><div className="character-profile">
  <div className="character-profile-head"><span className="member-avatar member-avatar-large" aria-hidden="true"><UserRound size={23}/></span><div><h4><EntityName>{props.name}</EntityName></h4><span className="member-role">{props.role}{props.element?' · '+props.element:''}</span></div></div>
  {props.abilities?.length>0&&<div className="character-profile-section"><span className="character-profile-label">Abilities</span><div className="equipment-list">{props.abilities.map((ability,i)=><span key={i}>{ability}</span>)}</div></div>}
  {props.equipment?.length>0&&<div className="character-profile-section"><span className="character-profile-label">Equipment or Visions</span><div className="equipment-list">{props.equipment.map((item,i)=><span key={i}>{item}</span>)}</div></div>}
  {props.notes&&<p className="character-profile-notes">{props.notes}</p>}
 </div></Widget>;
}
function EquipmentComparison({props}){
 const labels=[...new Set(props.items.flatMap(item=>item.stats.map(stat=>stat.label)))];
 return <Widget title={props.title} icon={Swords}>
  <div className="equipment-comparison">
   <div className="comparison-table-wrap equipment-table" tabIndex={0} role="region" aria-label={props.title+' comparison'}>
    <table className="comparison-table">
     <thead><tr><th scope="col">Attribute</th>{props.items.map((item,i)=><th scope="col" key={i}><EntityName>{item.name}</EntityName></th>)}</tr></thead>
     <tbody>
      {labels.map(label=><tr key={label}>
       <th scope="row">{label}</th>
       {props.items.map((item,i)=><td key={i}>{item.stats.find(stat=>stat.label===label)?.value??'—'}</td>)}
      </tr>)}
      <tr><th scope="row">Tradeoff</th>{props.items.map((item,i)=><td key={i}>{item.tradeoff}</td>)}</tr>
     </tbody>
    </table>
   </div>
   <div className="equipment-options">
    {props.items.map((item,i)=><article className="equipment-option" key={i}>
     <h4><EntityName>{item.name}</EntityName></h4>
     <dl>
      {item.stats.map((stat,j)=><div key={j}><dt>{stat.label}</dt><dd>{stat.value}</dd></div>)}
      <div><dt>Tradeoff</dt><dd>{item.tradeoff}</dd></div>
     </dl>
    </article>)}
   </div>
  </div>
 </Widget>;
}
function ProgressionPath({props}){
 return <Widget title={props.title} icon={Route}><div className="progression-list">{props.rows.map((row,i)=><div className="progression-row" key={i}><strong>{row.name}</strong><ol className="progression-steps">{row.steps.map((step,j)=><li key={j}>{j>0&&<ArrowRight size={14} aria-hidden="true"/>}<span>{step}</span></li>)}</ol></div>)}</div></Widget>;
}
function RouteStepper({props}){
 return <Widget title={props.title} icon={Route}><ol className="route-stepper">{props.steps.map((step,i)=><li key={i}><span className="route-step-index" aria-hidden="true">{i+1}</span><div className="route-step-body"><strong>{step.title}</strong>{step.location&&<span className="route-step-location"><EntityName>{step.location}</EntityName></span>}{step.detail&&<p>{step.detail}</p>}</div></li>)}</ol></Widget>;
}
function ProgressionTimeline({props}){
 return <Widget title={props.title} icon={Milestone}><ol className="timeline-list">{props.milestones.map((milestone,i)=><li key={i} className="timeline-item"><span className="timeline-marker" aria-hidden="true"><Milestone size={13}/></span><div className="timeline-content"><span className="timeline-label">{milestone.label}</span><strong>{milestone.title}</strong>{milestone.detail&&<p>{milestone.detail}</p>}</div></li>)}</ol></Widget>;
}
function BossStrategy({props}){
 return <Widget title={props.title} icon={Shield}><Accordion defaultValue={['phase-0']} className="boss-phases">{props.phases.map((phase,i)=><AccordionItem key={i} value={'phase-'+i} className="boss-phase"><AccordionHeader className="boss-phase-header"><AccordionTrigger className="boss-phase-trigger"><span>{phase.name}</span><ChevronDown size={16} aria-hidden="true"/></AccordionTrigger></AccordionHeader><AccordionPanel className="boss-phase-panel"><ul>{phase.details.map((detail,j)=><li key={j}>{detail}</li>)}</ul></AccordionPanel></AccordionItem>)}</Accordion></Widget>;
}
const priorityLabels={now:'Do now',next:'Next',later:'Later',keep:'Keep'};
function UpgradePlan({props}){
 return <Widget title={props.title} icon={TrendingUp}><div className="upgrade-groups">{props.groups.map((group,i)=><section className="upgrade-group" key={i}>
  <div className="upgrade-group-heading"><h4>{group.name}</h4>{group.role&&<span>{group.role}</span>}</div>
  <ul className="upgrade-list">{group.upgrades.map((upgrade,j)=><li key={j} className="upgrade-row">
   <div className="upgrade-heading"><strong>{upgrade.name}</strong><span className={'upgrade-priority '+upgrade.priority}>{priorityLabels[upgrade.priority]}</span></div>
   <div className="upgrade-values"><span className="upgrade-current">{upgrade.current}</span>{upgrade.priority!=='keep'&&<><ArrowRight size={14} aria-label="to"/><strong>{upgrade.target}</strong></>}{upgrade.cost&&<span className="upgrade-cost">{upgrade.cost}</span>}</div>
   <p>{upgrade.benefit}</p>
  </li>)}</ul>
 </section>)}</div></Widget>;
}
function RankedChoices({props}){
 return <Widget title={props.title} icon={ListOrdered}><ol className="ranked-choices">{props.items.map((item,i)=><li key={i}>
  <span className="choice-index" aria-hidden="true">{i+1}</span><div className="choice-content"><div className="choice-heading"><strong><EntityName>{item.name}</EntityName></strong>{item.verdict&&<span className="choice-verdict">{item.verdict}</span>}</div><p>{item.reason}</p>{item.tradeoff&&<p className="choice-tradeoff"><strong>Tradeoff:</strong> {item.tradeoff}</p>}</div>
 </li>)}</ol></Widget>;
}
function Loadout({props}){
 return <Widget title={props.title} icon={Package}><div className="loadout-heading"><strong><EntityName>{props.name}</EntityName></strong>{props.role&&<span>{props.role}</span>}</div><dl className="loadout-grid">{props.slots.map((slot,i)=><div key={i} className="loadout-slot"><dt>{slot.slot}</dt><dd><strong><EntityName>{slot.item}</EntityName></strong>{slot.note&&<p>{slot.note}</p>}{slot.alternative&&<p className="loadout-alternative">Alternative: {slot.alternative}</p>}</dd></div>)}</dl></Widget>;
}
const metricNumber=new Intl.NumberFormat(undefined,{maximumSignificantDigits:15});
function MetricComparison({props}){
 const max=Math.max(...props.items.map(item=>item.value),1e-12);
 return <Widget title={props.title} icon={ChartNoAxesColumn}><div className="metric-label">{props.metric}{props.unit&&' · '+props.unit}</div><ul className="metric-comparison">{props.items.map((item,i)=><li key={i}>
  <div className="metric-row-heading"><strong><EntityName>{item.name}</EntityName></strong><span>{metricNumber.format(item.value)}{props.unit&&' '+props.unit}</span></div>
  <div className="metric-track" aria-hidden="true"><div style={{width:(item.value/max*100)+'%'}}/></div>{item.note&&<p>{item.note}</p>}
 </li>)}</ul></Widget>;
}
const requirementLabels={met:'Met',missing:'Missing',unknown:'Unconfirmed'};
function UnlockRequirements({props}){
 return <Widget title={props.title} icon={LockKeyhole}>
  <ul className="game-detail-list">{props.requirements.map((requirement,i)=><li key={i}>
   <div className="game-detail-heading"><strong>{requirement.name}</strong><span className={'game-detail-tag '+requirement.status}>{requirementLabels[requirement.status]}</span></div>
   {requirement.detail&&<p>{requirement.detail}</p>}
  </li>)}</ul>
  {props.nextAction&&<p className="game-detail-foot"><strong>Next step</strong> {props.nextAction}</p>}
 </Widget>;
}
const farmAvailability={repeatable:'Repeatable',once:'One-time reward',limited:'Limited',unknown:'Availability unconfirmed'};
function FarmingRoutes({props}){
 return <Widget title={props.title} icon={Pickaxe}>
  <p className="game-detail-context">Target · <EntityName>{props.target}</EntityName></p>
  <ul className="game-detail-list">{props.routes.map((route,i)=><li key={i}>
   <div className="game-detail-heading"><strong><EntityName>{route.location}</EntityName></strong><span className="game-detail-tag">{farmAvailability[route.availability]}</span></div>
   <p>{route.method}</p>
   {(route.yield||route.requirement)&&<dl className="game-detail-facts">
    {route.yield&&<div><dt>Yield</dt><dd>{route.yield}</dd></div>}
    {route.requirement&&<div><dt>Requires</dt><dd>{route.requirement}</dd></div>}
   </dl>}
  </li>)}</ul>
 </Widget>;
}
function CombatRotation({props}){
 return <Widget title={props.title} icon={Repeat2}>
  <div className="game-rotation">
   {props.opening&&<div><h4>Opener</h4><ol>{props.opening.map((action,i)=><li key={i}>{action}</li>)}</ol></div>}
   <div><h4>Repeat</h4><ol>{props.loop.map((action,i)=><li key={i}>{action}</li>)}</ol></div>
  </div>
  {props.resetWhen&&<p className="game-detail-foot"><strong>Reset when</strong> {props.resetWhen}</p>}
 </Widget>;
}
function BuildBreakpoints({props}){
 return <Widget title={props.title} icon={Milestone}>
  <p className="game-detail-context"><EntityName>{props.subject}</EntityName></p>
  <dl className="game-breakpoints">{props.breakpoints.map((point,i)=><div key={i}>
   <dt>{point.threshold}</dt><dd><strong>{point.unlock}</strong>{point.impact&&<p>{point.impact}</p>}</dd>
  </div>)}</dl>
 </Widget>;
}
const allocationLabels={spend:'Spend',save:'Save',defer:'Defer'};
function ResourcePlan({props}){
 return <Widget title={props.title} icon={Coins}>
  <p className="game-detail-context">{props.resource}{props.onHand&&' · On hand: '+props.onHand}</p>
  <ul className="game-detail-list">{props.allocations.map((allocation,i)=><li key={i}>
   <div className="game-detail-heading">
    <strong><EntityName>{allocation.target}</EntityName></strong>
    <span className={'game-detail-tag '+allocation.action}>{allocationLabels[allocation.action]}{allocation.amount&&' · '+allocation.amount}</span>
   </div>
   <p>{allocation.reason}</p>
  </li>)}</ul>
 </Widget>;
}
function QuestChecklist({props}){
 const [checked,setChecked]=useState(()=>new Set());
 const completed=props.items.filter((_,i)=>checked.has(i)).length;
 return <Widget title={props.title} icon={ListChecks}>
  <div className="quest-progress"><progress value={completed} max={props.items.length} aria-label="Checklist progress"/><span aria-live="polite">{completed}/{props.items.length} checked</span></div>
  <div className="quest-items">{props.items.map((item,i)=><label key={i} className={'quest-item'+(checked.has(i)?' completed':'')}><Checkbox className="game-check-control" checked={checked.has(i)} onCheckedChange={value=>setChecked(prev=>{const next=new Set(prev);if(value===true)next.add(i);else next.delete(i);return next;})}><CheckboxIndicator className="game-check-indicator"><Check size={14} aria-hidden="true"/></CheckboxIndicator></Checkbox><span>{item}</span></label>)}</div>
  <div className="quest-footer"><small className="quest-note">Saved only in this view.</small>{completed>0&&<button type="button" className="quest-reset" onClick={()=>setChecked(new Set())}>Reset</button>}</div>
 </Widget>;
}
const {registry}=defineRegistry(gameCatalog,{components:{
 Stack:({children})=><div className="game-widget-stack">{children}</div>,
 FactCard,Table,PartyBuild,CharacterProfile,EquipmentComparison,ProgressionPath,RouteStepper,ProgressionTimeline,BossStrategy,QuestChecklist,UpgradePlan,RankedChoices,Loadout,MetricComparison,
 UnlockRequirements,FarmingRoutes,CombatRotation,BuildBreakpoints,ResourcePlan
}});
export function Generative({ui}){
 const spec=useMemo(()=>normalizeUi(ui),[ui]);
 if(!spec?.elements.root.children.length)return null;
 return <JSONUIProvider registry={registry}><Renderer spec={{root:spec.root,elements:spec.elements}} registry={registry}/></JSONUIProvider>;
}

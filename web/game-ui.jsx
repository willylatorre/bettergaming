import React,{useMemo,useState} from 'react';
import {defineRegistry,JSONUIProvider,Renderer} from '@json-render/react';
import {Checkbox,CheckboxIndicator} from '@ui-sdk/react/checkbox';
import {Accordion,AccordionHeader,AccordionItem,AccordionPanel,AccordionTrigger} from '@ui-sdk/react/accordion';
import {ArrowRight,Check,ChevronDown,Shield,Users,Swords,Route,ListChecks,BookOpen,UserRound,Milestone,Table2} from 'lucide-react';
import {gameCatalog,normalizeUi} from '../server/ui.mjs';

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
 return <Widget title={props.title} icon={Users}><div className="party-grid">{props.members.map((member,i)=><article key={i} className="party-member"><div className="party-member-title"><span className="member-avatar" aria-hidden="true">{member.name.trim().charAt(0).toUpperCase()}</span><div><h4>{member.name}</h4><span className="member-role">{member.role}</span></div></div><div className="equipment-list" aria-label="Equipment or Visions">{member.equipment.map((item,j)=><span key={j}>{item}</span>)}</div><p>{member.notes}</p></article>)}</div></Widget>;
}
function CharacterProfile({props}){
 return <Widget title={props.title} icon={UserRound}><div className="character-profile">
  <div className="character-profile-head"><span className="member-avatar member-avatar-large" aria-hidden="true">{props.name.trim().charAt(0).toUpperCase()}</span><div><h4>{props.name}</h4><span className="member-role">{props.role}{props.element?' · '+props.element:''}</span></div></div>
  {props.abilities?.length>0&&<div className="character-profile-section"><span className="character-profile-label">Abilities</span><div className="equipment-list">{props.abilities.map((ability,i)=><span key={i}>{ability}</span>)}</div></div>}
  {props.equipment?.length>0&&<div className="character-profile-section"><span className="character-profile-label">Equipment or Visions</span><div className="equipment-list">{props.equipment.map((item,i)=><span key={i}>{item}</span>)}</div></div>}
  {props.notes&&<p className="character-profile-notes">{props.notes}</p>}
 </div></Widget>;
}
function EquipmentComparison({props}){
 const labels=[...new Set(props.items.flatMap(item=>item.stats.map(stat=>stat.label)))];
 return <Widget title={props.title} icon={Swords}><div className="comparison-table-wrap" tabIndex={0} aria-label={props.title+' comparison'}><table className="comparison-table"><thead><tr><th scope="col">Attribute</th>{props.items.map((item,i)=><th scope="col" key={i}>{item.name}</th>)}</tr></thead><tbody>{labels.map(label=><tr key={label}><th scope="row">{label}</th>{props.items.map((item,i)=><td key={i}>{item.stats.find(stat=>stat.label===label)?.value??'—'}</td>)}</tr>)}<tr><th scope="row">Tradeoff</th>{props.items.map((item,i)=><td key={i}>{item.tradeoff}</td>)}</tr></tbody></table></div></Widget>;
}
function ProgressionPath({props}){
 return <Widget title={props.title} icon={Route}><div className="progression-list">{props.rows.map((row,i)=><div className="progression-row" key={i}><strong>{row.name}</strong><ol className="progression-steps">{row.steps.map((step,j)=><li key={j}>{j>0&&<ArrowRight size={14} aria-hidden="true"/>}<span>{step}</span></li>)}</ol></div>)}</div></Widget>;
}
function ProgressionTimeline({props}){
 return <Widget title={props.title} icon={Milestone}><ol className="timeline-list">{props.milestones.map((milestone,i)=><li key={i} className="timeline-item"><span className="timeline-marker" aria-hidden="true"/><div className="timeline-content"><span className="timeline-label">{milestone.label}</span><strong>{milestone.title}</strong>{milestone.detail&&<p>{milestone.detail}</p>}</div></li>)}</ol></Widget>;
}
function BossStrategy({props}){
 return <Widget title={props.title} icon={Shield}><Accordion defaultValue={['phase-0']} className="boss-phases">{props.phases.map((phase,i)=><AccordionItem key={i} value={'phase-'+i} className="boss-phase"><AccordionHeader className="boss-phase-header"><AccordionTrigger className="boss-phase-trigger"><span>{phase.name}</span><ChevronDown size={16} aria-hidden="true"/></AccordionTrigger></AccordionHeader><AccordionPanel className="boss-phase-panel"><ul>{phase.details.map((detail,j)=><li key={j}>{detail}</li>)}</ul></AccordionPanel></AccordionItem>)}</Accordion></Widget>;
}
function QuestChecklist({props}){
 const [checked,setChecked]=useState(()=>new Set());
 const completed=props.items.filter((_,i)=>checked.has(i)).length;
 return <Widget title={props.title} icon={ListChecks}>
  <div className="quest-progress"><progress value={completed} max={props.items.length} aria-label="Checklist progress"/><span aria-live="polite">{completed}/{props.items.length} checked</span></div>
  <div className="quest-items">{props.items.map((item,i)=><label key={i} className={'quest-item'+(checked.has(i)?' completed':'')}><Checkbox className="game-check-control" checked={checked.has(i)} onCheckedChange={value=>setChecked(prev=>{const next=new Set(prev);if(value===true)next.add(i);else next.delete(i);return next;})}><CheckboxIndicator className="game-check-indicator"><Check size={14} aria-hidden="true"/></CheckboxIndicator></Checkbox><span>{item}</span></label>)}</div>
  <small className="quest-note">Checkmarks are local to this view.</small>
 </Widget>;
}
const {registry}=defineRegistry(gameCatalog,{components:{
 Stack:({children})=><div className="game-widget-stack">{children}</div>,
 FactCard,Table,PartyBuild,CharacterProfile,EquipmentComparison,ProgressionPath,ProgressionTimeline,BossStrategy,QuestChecklist
}});
export function Generative({ui}){
 const spec=useMemo(()=>normalizeUi(ui),[ui]);
 if(!spec)return null;
 return <JSONUIProvider registry={registry}><Renderer spec={spec} registry={registry}/></JSONUIProvider>;
}

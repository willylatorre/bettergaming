export const TOOL_NAMES=['get_game_info','search_knowledge','read_document','list_documents','search_sources','search_live'];
export const LIVE_KINDS=['web','image','video'];
export const TOPICS=['builds','progression','equipment','bosses'];
export function researchTopic(query){
 if(typeof query!=='string')return undefined;
 if(/\b(builds?|team|party|skills?|visions?)\b/i.test(query))return 'builds';
 if(/\b(next|progression|level(?:ing)?|chapter|walkthrough)\b/i.test(query))return 'progression';
 if(/\b(equipment|gear|weapon|armor)\b/i.test(query))return 'equipment';
 if(/\b(boss(?:es)?|fight|combat)\b/i.test(query))return 'bosses';
}
export function safeToolInput(event){
 return {...(event.name==='search_live'&&LIVE_KINDS.includes(event.kind)?{kind:event.kind}:{}),...(TOPICS.includes(event.topic)?{topic:event.topic}:{})};
}
export function collectActivity(steps,event){
 if(event.type==='tool-start'&&TOOL_NAMES.includes(event.name)&&typeof event.id==='string'&&event.id.length>0&&event.id.length<=200&&steps.length<40&&!steps.some(s=>s.id===event.id)){
  steps.push({id:event.id,name:event.name,input:safeToolInput(event),state:'running'});
 }else if(event.type==='tool-end'){
  const step=steps.find(s=>s.id===event.id&&s.state==='running');
  if(step){step.state=event.ok===true?'done':'error';if(Number.isSafeInteger(event.count)&&event.count>=0)step.count=event.count;}
 }
}

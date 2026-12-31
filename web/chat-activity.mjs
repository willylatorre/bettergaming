import {getToolName,isToolUIPart} from 'ai';

const labels={
 get_game_info:'Checking game details',
 search_knowledge:'Searching game knowledge',
 read_document:'Reading game guides',
 list_documents:'Finding relevant guides',
 search_sources:'Checking saved sources',
 search_live:'Searching the web'
};
const liveLabels={image:'Finding map images',video:'Finding video guides',web:'Searching the web'};
const topicLabels={builds:'Inspecting builds and team options',progression:'Checking progression and next steps',equipment:'Comparing equipment',bosses:'Checking combat and boss guides'};

export function activitySteps(message){
 if(message?.role!=='assistant')return [];
 const stored=message.parts.find(p=>p.type==='data-activity')?.data;
 if(Array.isArray(stored))return stored;
 return message.parts.filter(isToolUIPart).map(part=>({
  id:part.toolCallId,name:getToolName(part),input:part.input,
  state:part.state==='input-streaming'||part.state==='input-available'?'running':part.state==='output-available'?'done':'error',
  count:part.output?.count
 }));
}
export function activityLabel(step,title){
 const {name,input}=step;
 if(name==='search_live'&&Object.hasOwn(liveLabels,input?.kind))return liveLabels[input.kind];
 if(['search_knowledge','read_document','list_documents'].includes(name)&&Object.hasOwn(topicLabels,input?.topic))return topicLabels[input.topic];
 if(title&&name==='get_game_info')return 'Checking '+title+' data';
 if(title&&name==='search_knowledge')return 'Searching '+title+' knowledge';
 return Object.hasOwn(labels,name)?labels[name]:'Researching';
}
export function chatActivity(message,title){
 if(message?.role!=='assistant')return title?'Connecting to '+title+' assistant…':'Thinking…';
 const steps=activitySteps(message),active=steps.filter(s=>s.state==='running');
 return active.length?activityLabel(active[0],title)+(active.length>1?' · +'+(active.length-1)+' more':'')+'…':steps.length?(title?'Reviewing research and preparing the answer…':'Preparing answer…'):(title?'Consulting '+title+' assistant…':'Thinking…');
}

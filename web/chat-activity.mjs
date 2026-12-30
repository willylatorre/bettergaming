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

// Only show active research for the current assistant turn. Never display
// model-supplied arguments, raw tool results, or provider error strings.
export function chatActivity(message){
 if(message?.role!=='assistant')return 'Thinking…';
 const parts=message.parts.filter(isToolUIPart);
 const pending=parts.filter(p=>p.state==='input-streaming'||p.state==='input-available');
 const active=pending.map(part=>{
  const name=getToolName(part);
  return name==='search_live'&&Object.hasOwn(liveLabels,part.input?.kind)?liveLabels[part.input.kind]:Object.hasOwn(labels,name)?labels[name]:'Researching';
 });
 return active.length?active[0]+(active.length>1?' · +'+(active.length-1)+' more':'')+'…':parts.length?'Preparing answer…':'Thinking…';
}

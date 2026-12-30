import { createUIMessageStream } from 'ai';
import { normalizeUi } from './ui.mjs';

const toolNames=new Set(['get_game_info','search_knowledge','read_document','list_documents','search_sources','search_live']);
const liveKinds=new Set(['web','image','video']);

// Each attempt has a distinct AI SDK text part; the most recent part wins.
// Native tool parts are a small, redacted view of real agent tool executions.
export function createChatStream(run){
 return createUIMessageStream({
  async execute({writer}){
   writer.write({type:'start'});
   let draft='',partId=null,sequence=0,stepOpen=false,acceptEvents=true;
   const activeTools=new Set(),seenTools=new Set();
   const closePart=()=>{if(partId!==null){writer.write({type:'text-end',id:partId});partId=null;}};
   const startPart=()=>{closePart();draft='';partId='answer-'+(++sequence);writer.write({type:'text-start',id:partId});};
   const append=text=>{
    if(!text)return;
    if(partId===null)startPart();
    draft+=text;
    writer.write({type:'text-delta',id:partId,delta:text});
   };
   const settleTool=(id,ok,count)=>{
    if(!activeTools.delete(id))return;
    if(ok)writer.write({type:'tool-output-available',toolCallId:id,output:Number.isSafeInteger(count)&&count>=0?{count}:{}});
    else writer.write({type:'tool-output-error',toolCallId:id,errorText:'Lookup unavailable.'});
   };
   const finishStep=()=>{
    for(const id of activeTools)settleTool(id,false);
    closePart();
    if(stepOpen){writer.write({type:'finish-step'});stepOpen=false;}
   };
   const emit=event=>{
    if(!acceptEvents)return;
    if(event.type==='reset'){
     finishStep();writer.write({type:'start-step'});stepOpen=true;startPart();
    }
    if(event.type==='delta')append(event.text);
    if(event.type==='tool-start'&&toolNames.has(event.name)&&typeof event.id==='string'&&event.id.length>0&&event.id.length<=200&&!seenTools.has(event.id)&&seenTools.size<40){
     seenTools.add(event.id);activeTools.add(event.id);
     const input=event.name==='search_live'&&liveKinds.has(event.kind)?{kind:event.kind}:{};
     writer.write({type:'tool-input-available',toolCallId:event.id,toolName:event.name,input});
    }
    if(event.type==='tool-end')settleTool(event.id,event.ok===true,event.count);
   };
   let answer;
   try{answer=await run(emit);}catch(error){
    // Never make an abandoned tool turn look like a completed answer.
    acceptEvents=false;startPart();finishStep();throw error;
   }
   acceptEvents=false;
   const ui=normalizeUi(answer.ui);
   // Reuse a matching streamed prefix; otherwise replace the part.
   if(partId===null||!answer.content.startsWith(draft))startPart();
   append(answer.content.slice(draft.length));finishStep();
   writer.write({type:'data-ui',id:'ui',data:ui});
   if(answer.liveSources?.length)writer.write({type:'data-sources',id:'sources',data:answer.liveSources});
   if(answer.usage)writer.write({type:'data-usage',id:'usage',data:answer.usage});
   writer.write({type:'finish',finishReason:'stop'});
  },
  onError:error=>typeof error?.message==='string'&&error.message.startsWith('OpenRouter request')?error.message:'Unable to complete the answer. Please try again.'
 });
}

// Withhold only a suffix that could be the beginning of a UI fence. Once the
// fence starts, stop emitting prose; the complete result is validated separately.
export function createProseEmitter(emit){
 const fence='```bettergaming-ui';
 let pending='',stopped=false;
 return delta=>{
  if(stopped)return;
  const text=pending+delta,index=text.indexOf(fence);
  if(index!==-1){stopped=true;pending='';if(index)emit(text.slice(0,index));return;}
  let held=Math.min(fence.length-1,text.length);
  while(held&&!fence.startsWith(text.slice(-held)))held--;
  const safe=text.slice(0,text.length-held);
  pending=held?text.slice(-held):'';
  if(safe)emit(safe);
 };
}

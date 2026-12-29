import { createUIMessageStream } from 'ai';
import { normalizeUi } from './ui.mjs';

// AI SDK transports draft text, tool activity and validated final UI as distinct
// message parts. Only the final answer is persisted by the caller.
export function createChatStream(run){
 return createUIMessageStream({
  async execute({writer}){
   writer.write({type:'start'});
   let draft='';
   const emit=event=>{
    if(event.type==='reset'){draft='';writer.write({type:'data-draft',id:'draft',data:{text:draft}});}
    if(event.type==='delta'){draft+=event.text;writer.write({type:'data-draft',id:'draft',data:{text:draft}});}
    if(event.type==='tool')writer.write({type:'data-status',data:{tool:event.name},transient:true});
   };
   const answer=await run(emit);
   const ui=normalizeUi(answer.ui);
   writer.write({type:'data-draft',id:'draft',data:{text:''}});
   writer.write({type:'text-start',id:'answer'});
   writer.write({type:'text-delta',id:'answer',delta:answer.content});
   writer.write({type:'text-end',id:'answer'});
   writer.write({type:'data-ui',id:'ui',data:ui});
   if(answer.liveSources?.length)writer.write({type:'data-sources',id:'sources',data:answer.liveSources});
   if(answer.usage)writer.write({type:'data-usage',id:'usage',data:answer.usage});
   writer.write({type:'data-status',data:{tool:''},transient:true});
   writer.write({type:'finish',finishReason:'stop'});
  },
  onError:error=>typeof error?.message==='string'&&error.message.startsWith('OpenRouter request')?error.message:'Unable to complete the answer. Please try again.'
 });
}

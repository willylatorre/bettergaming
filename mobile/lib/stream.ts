// The backend sends AI SDK UI-message SSE. Only literal text is consumed here.
export type StreamView={draft:string;answer:string;tool:string;done:boolean;error:string};
export class ChatStream {
 private pending='';
 private view:StreamView={draft:'',answer:'',tool:'',done:false,error:''};
 private readonly update:(state:StreamView)=>void;
 constructor(update:(state:StreamView)=>void){this.update=update;}
 push(chunk:string) {
  this.pending+=chunk;
  if(this.pending.length>2_000_000)throw new Error('Response exceeds stream safety limit.');
  let match:RegExpExecArray|null;
  while((match=/\r?\n\r?\n/.exec(this.pending))){
   const frame=this.pending.slice(0,match.index);
   this.pending=this.pending.slice(match.index+match[0].length);
   const payload=frame.split(/\r?\n/).filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trimStart()).join('\n');
   if(!payload||payload==='[DONE]')continue;
   let item:Record<string,any>;try{item=JSON.parse(payload)}catch{continue}
   if(item.type==='data-draft'&&typeof item.data?.text==='string')this.view.draft=item.data.text;
   if(item.type==='text-delta'&&typeof item.delta==='string')this.view.answer+=item.delta;
   if(item.type==='data-status'&&typeof item.data?.tool==='string')this.view.tool=item.data.tool;
   if(item.type==='error')this.view.error=typeof item.errorText==='string'?item.errorText:'Unable to complete the answer.';
   if(item.type==='finish')this.view.done=true;
   this.update({...this.view});
  }
 }
 finish(){if(this.view.error)throw new Error(this.view.error);if(!this.view.done)throw new Error('The connection ended before the answer finished. Refresh the conversation.');return this.view.answer;}
}

import React,{useState} from 'react';
import {Copy,Ellipsis,Pencil,RotateCcw} from 'lucide-react';
import {Popover,PopoverTrigger,PopoverContent,PopoverTitle} from '@ui-sdk/react/popover';
import './message-actions.css';

async function copyMessage(text,notify){
 try{await navigator.clipboard.writeText(text);notify('Copied');}
 catch{notify('Copy unavailable. Select the message text to copy it.');}
}

export function CopyMessage({text,notify,className=''}){
 return <button type="button" className={'message-action-trigger '+className} aria-label="Copy response" title="Copy response" onClick={()=>void copyMessage(text,notify)}><Copy size={16} aria-hidden="true"/></button>;
}

// Only user messages need an overflow menu. The popover keeps the actions and
// the optional editor out of the transcript's layout until explicitly opened.
export function MessageActions({text,busy,onSend,notify}){
 const [open,setOpen]=useState(false),[editing,setEditing]=useState(false),[draft,setDraft]=useState('');
 function changeOpen(next){setOpen(next);if(!next){setEditing(false);setDraft('');}}
 function submit(event){
  event.preventDefault();
  if(!busy&&draft.trim()&&draft.trim().length<=12000&&onSend(draft)){changeOpen(false);notify('Sent as a new message');}
 }
 return <div className="message-actions">
  <Popover open={open} onOpenChange={changeOpen}>
   <PopoverTrigger className="message-action-trigger" aria-label="Message actions" title="Message actions"><Ellipsis size={20} aria-hidden="true"/></PopoverTrigger>
   <PopoverContent className={'message-action-popover'+(editing?' editing':'')} side="bottom" align="start" sideOffset={6} collisionPadding={12} aria-label={editing?'Edit your question':'Message actions'}>
    {editing?<form onSubmit={submit}>
     <PopoverTitle className="message-edit-title">Edit your question</PopoverTitle>
     <textarea aria-label="Revised question" value={draft} onChange={event=>setDraft(event.target.value)} rows={4} autoFocus/>
     <p>This sends a new message; the original stays in history.</p>
     {draft.trim().length>12000&&<p role="alert">Shorten your question to 12,000 characters.</p>}
     <div className="message-edit-footer"><button type="button" className="secondary" onClick={()=>changeOpen(false)}>Cancel</button><button className="primary" disabled={busy||!draft.trim()||draft.trim().length>12000}>Send revision</button></div>
    </form>:<div className="message-action-options">
     <button type="button" onClick={()=>{void copyMessage(text,notify);changeOpen(false);}}><Copy size={16} aria-hidden="true"/> Copy</button>
     <button type="button" disabled={busy} onClick={()=>{setDraft(text);setEditing(true);}}><Pencil size={16} aria-hidden="true"/> Edit &amp; resend</button>
     <button type="button" disabled={busy} onClick={()=>{if(onSend(text)){changeOpen(false);notify('Sent again as a new message');}}}><RotateCcw size={16} aria-hidden="true"/> Ask again</button>
    </div>}
   </PopoverContent>
  </Popover>
 </div>;
}

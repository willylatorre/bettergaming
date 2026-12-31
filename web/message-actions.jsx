import React,{useState} from 'react';
import './message-actions.css';
export function MessageActions({text,role,busy,onSend}){
 const [editing,setEditing]=useState(false),[draft,setDraft]=useState(text),[notice,setNotice]=useState('');
 async function copy(){
  try{await navigator.clipboard.writeText(text);setNotice('Copied');}
  catch{setNotice('Copy unavailable. Select the message text to copy it.');}
 }
 function submit(event){
  event.preventDefault();
  if(!busy&&draft.trim()&&draft.trim().length<=12000&&onSend(draft)){setEditing(false);setNotice('Sent as a new message');}
 }
 return <div className="message-actions">
  <div className="message-action-buttons">
   <button type="button" onClick={copy}>Copy</button>
   {role==='user'&&<><button type="button" disabled={busy} onClick={()=>{setDraft(text);setEditing(true);setNotice('')}}>Edit & resend</button>
   <button type="button" disabled={busy} onClick={()=>{if(onSend(text))setNotice('Sent again as a new message')}}>Ask again</button></>}
  </div>
  {notice&&<span role="status">{notice}</span>}
  {editing&&<form onSubmit={submit}>
   <label>Edit your question<textarea value={draft} onChange={event=>setDraft(event.target.value)} rows={3}/></label>
   <p>This sends a new message. Your earlier conversation stays in the history.</p>
   {draft.trim().length>12000&&<p role="alert">Shorten your question to 12,000 characters.</p>}
   <button className="primary" disabled={busy||!draft.trim()||draft.trim().length>12000}>Send revised question</button>
   <button type="button" className="secondary" onClick={()=>setEditing(false)}>Cancel</button>
  </form>}
 </div>;
}

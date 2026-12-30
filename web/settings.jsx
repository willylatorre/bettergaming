import React,{useEffect,useState} from 'react';
import {SearchSelect} from './search-select.jsx';
import {api} from './api.mjs';
const autoOption={id:'openrouter/auto',name:'OpenRouter Auto',chat:true,input:null,output:null};
const formatPrice=n=>n===null||n===undefined?'—':'$'+n.toLocaleString('en-US',{maximumSignificantDigits:4});
function ModelSelect({label,value,onChange,models,chatOnly=false}){
 const available=models.filter(m=>!chatOnly||m.chat);
 const selected=available.find(m=>m.id===value);
 const options=[];
 if(!selected&&value)options.push({value,label:value+' (current)'});
 for(const m of available){
  options.push({
   value:m.id,
   label:m.name+(m.id==='openrouter/auto'?' · automatic':m.input!==null&&m.output!==null?' · '+formatPrice(m.input)+' / '+formatPrice(m.output):''),
   description:m.id,
  });
 }
 return <div className="model-picker">
  <SearchSelect label={label} value={value} onChange={onChange} options={options} searchPlaceholder="Search models…"/>
  <small>{selected?.id==='openrouter/auto'?'OpenRouter chooses the model. Pricing varies and may not be the cheapest.':selected?formatPrice(selected.input)+' input / '+formatPrice(selected.output)+' output per million tokens': 'Current model is not in the compatible catalog.'}</small>
 </div>
}
function ApiKeys({notify}){
 const [keys,setKeys]=useState([]),[name,setName]=useState('Default'),[created,setCreated]=useState(null),[busy,setBusy]=useState(false);
 async function load(){try{setKeys(await api('/api/api-keys'))}catch(e){notify(e.message)}}
 useEffect(()=>{load()},[]);
 async function create(e){e.preventDefault();setBusy(true);try{const result=await api('/api/api-keys',{name});setCreated(result);setName('Default');await load();notify('API key created')}catch(e){notify(e.message)}finally{setBusy(false)}}
 async function revoke(id){if(!window.confirm('Revoke this API key? Clients using it will stop working.'))return;setBusy(true);try{await api('/api/api-keys/'+id+'/revoke',{});if(created?.id===id)setCreated(null);await load();notify('API key revoked')}catch(e){notify(e.message)}finally{setBusy(false)}}
 return <div className="panel stack"><h3>Knowledge API keys</h3><p className="muted">Use a key with the read-only MCP knowledge endpoint via <code>Authorization: Bearer &lt;key&gt;</code>. Keys expose published community knowledge only and can be revoked anytime.</p>
  {created&&<div className="stack"><label>New key (shown once)<input readOnly value={created.key} onFocus={e=>e.target.select()}/></label><button type="button" className="secondary" onClick={async()=>{try{await navigator.clipboard.writeText(created.key);notify('Copied API key')}catch{notify('Select and copy the key manually')}}}>Copy key</button></div>}
  <form className="stack" onSubmit={create}><label>Key name<input value={name} maxLength={80} onChange={e=>setName(e.target.value)} required/></label><button className="primary" disabled={busy||!name.trim()}>Create API key</button></form>
  {keys.length===0?<p className="muted">No API keys yet.</p>:<div className="rows">{keys.map(k=><div className="studio-source" key={k.id}><span><strong>{k.name}</strong><small><code>{k.prefix}…</code> · {k.revoked_at?'Revoked':k.last_used_at?'Last used '+new Date(k.last_used_at).toLocaleString():'Never used'}</small></span>{!k.revoked_at&&<button className="secondary" disabled={busy} onClick={()=>revoke(k.id)}>Revoke</button>}</div>)}</div>}
 </div>;
}
export function SettingsPage({me,entitlement,notify,refresh}){
 const [chatModel,setChat]=useState(me.chatModel),[processingModel,setProc]=useState(me.processingModel),[models,setModels]=useState([autoOption]),[loading,setLoading]=useState(true),[catalogError,setCatalogError]=useState(''),[reload,setReload]=useState(0),[saving,setSaving]=useState(false);
 useEffect(()=>{if(me.modelsManagedByServer)return;let active=true;setLoading(true);setCatalogError('');api('/api/models').then(data=>{if(active)setModels(data)}).catch(e=>{if(active)setCatalogError(e.message)}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[reload,me.modelsManagedByServer]);
 async function save(e){e.preventDefault();setSaving(true);try{await api('/api/settings',{chatModel,processingModel});await refresh();notify('Settings saved')}catch(e){notify(e.message)}finally{setSaving(false)}}
 return <div className="content">
  <h1>Settings</h1><p className="muted">Model choices and connected tools.</p>
  {me.modelsManagedByServer?<div className="panel stack"><h3>Models</h3><p>Chat model: <code>{me.chatModel}</code></p><p>Memory and ingestion model: <code>{me.processingModel}</code></p><small>Models and the OpenRouter key are configured by the server for this deployment.</small></div>:<form className="panel stack" onSubmit={save}>
   <div className="section-heading model-heading"><h3>Models</h3><button type="button" className="secondary" disabled={loading} onClick={()=>setReload(x=>x+1)}>{loading?'Loading models…':'Reload list'}</button></div>
   {catalogError&&<div className="error" role="status">{catalogError}</div>}
   <ModelSelect label="Chat model" value={chatModel} onChange={setChat} models={models} chatOnly/>
   <ModelSelect label="Memory and ingestion model" value={processingModel} onChange={setProc} models={models}/>
   <small>Chat lists models that advertise tool calling. Prices are estimates from OpenRouter in USD per million tokens; actual provider charges can vary.</small>
   <button className="primary" disabled={saving}>{saving?'Saving…':'Save settings'}</button>
  </form>}
  {me.googleEnabled&&<div className="panel"><h3>Google account</h3><p>Link Google to your existing account for future sign-ins. Use the same email address.</p><button className="secondary" onClick={async()=>{try{const result=await api('/api/auth/link-social',{provider:'google',callbackURL:location.origin+'/app',errorCallbackURL:location.origin+'/app?google_link_error=1'});if(!result.url)throw Error('Unable to start linking');location.href=result.url}catch(e){notify(e.message)}}}>Link Google account</button></div>}
  {entitlement&&<div className="panel"><h3>Access</h3><p className="muted">{entitlement.enforced?`Hosted plan: ${entitlement.plan} · ${entitlement.status}${entitlement.messageLimit!==null?` · ${entitlement.messagesUsed}/${entitlement.messageLimit} messages used`:' · unlimited messages'}`:'Self-hosted · no limits or trials'}</p></div>}
  <div className="panel"><h3>MCP connection</h3><p>Connect external assistants using OAuth or an API key and the read-only game knowledge tools.</p><code>{location.origin}/mcp</code></div>
  <ApiKeys notify={notify}/>
 </div>
}

import {publicApiUrl} from './native-api.mjs';
import React,{useEffect,useRef,useState} from 'react';
import {BookOpen,ChevronLeft,ChevronRight,ExternalLink,FileText,GitPullRequest,Globe,Plus,Search,Download,X} from 'lucide-react';
import {Markdown} from './markdown.jsx';
import {Collapsible,CollapsibleTrigger,CollapsiblePanel} from '@ui-sdk/react/collapsible';
import {useSmallViewport} from './viewport.mjs';
import './navigation.css';
import {api} from './api.mjs';
import {documentGroups,documentLabel,filterDocumentGroups,initialDocument} from './catalog.mjs';
import {signInUrl} from './routes.mjs';
import {lazyView,ViewBoundary} from './lazy-view.jsx';
const NavigationDrawer=lazyView(()=>import('./navigation-drawer.jsx'),'NavigationDrawer');
const ContributionForm=lazyView(()=>import('./contributions.jsx'),'ContributionForm');
const SubmissionsPanel=lazyView(()=>import('./contributions.jsx'),'SubmissionsPanel');
import './catalog.css';
function LinkRows({items,empty}){return items?.length?<div className="rows">{items.map(s=><a className="library-link" key={s.url} href={s.url} target="_blank" rel="noopener noreferrer"><span><strong>{s.title}</strong><small>{s.url}</small></span><ExternalLink size={15}/></a>)}</div>:<p className="muted">{empty}</p>}
export function KnowledgeReader({detail,onContribute,onEdit,renderDocumentFooter,showExport=true,emptyTitle='No published documents yet',emptyText='Check the community resources while more knowledge is added.',pendingPaths=new Set(),loadDocument,publicContributions=false,me=null,notify,refreshKey=0,onChanged}){
 const docs=detail.documents||[],groups=documentGroups(docs);
 const [selected,setSelected]=useState(()=>initialDocument(docs,location.hash)),[section,setSection]=useState('document'),[doc,setDoc]=useState(null),[docLoading,setDocLoading]=useState(false),[docError,setDocError]=useState('');
 const [query,setQuery]=useState(''),[expanded,setExpanded]=useState(()=>new Set()),[searchCollapsed,setSearchCollapsed]=useState(()=>new Set()),[composer,setComposer]=useState(''),[drawer,setDrawer]=useState(false),[retry,setRetry]=useState(0);
 const paneRef=useRef(null);
 const compact=useSmallViewport('(max-width: 1100px)');
 const selectedMeta=docs.find(d=>d.path===selected);
 useEffect(()=>{setComposer('');if(selected){const key=selected.includes('/')?selected.split('/')[0]:'';setExpanded(old=>new Set([...old,key]))}},[selected]);
 const orderedDocs=groups.flatMap(group=>group.documents),documentIndex=orderedDocs.findIndex(item=>item.path===selected);
 const previousDoc=orderedDocs[documentIndex-1],nextDoc=documentIndex>=0?orderedDocs[documentIndex+1]:null;
 const normalizedQuery=query.trim(),visibleGroups=filterDocumentGroups(groups,normalizedQuery),visibleCount=visibleGroups.reduce((n,g)=>n+g.documents.length,0);
 useEffect(()=>{const change=()=>{setSelected(initialDocument(docs,location.hash));setSection('document')};window.addEventListener('hashchange',change);return () =>window.removeEventListener('hashchange',change)},[docs]);
 useEffect(()=>{if(docs.length&&!docs.some(d=>d.path===selected))setSelected(initialDocument(docs,location.hash))},[docs,selected]);
 useEffect(()=>{
  if(section!=='document'||!selected){setDoc(null);setDocError('');setDocLoading(false);return;}
  const known=docs.find(d=>d.path===selected);
  if(known?.markdown){setDoc(known);setDocError('');setDocLoading(false);return;}
  let live=true;setDoc(null);setDocError('');setDocLoading(true);
  const request=loadDocument?loadDocument(selected):api('/api/community/games/'+detail.game.id+'/documents?path='+encodeURIComponent(selected));
  Promise.resolve(request).then(row=>{if(live)setDoc(row)}).catch(e=>{if(live)setDocError(e.message)}).finally(()=>{if(live)setDocLoading(false)});
  return()=>{live=false};
 },[detail.game.id,selected,section,selectedMeta?.revision,retry]);
 function toggleGroup(key,open){const update=normalizedQuery?setSearchCollapsed:setExpanded,include=normalizedQuery?!open:open;update(old=>{const next=new Set(old);if(include)next.add(key);else next.delete(key);return next})}
 function changeQuery(value){setQuery(value);if(value.trim()!==normalizedQuery)setSearchCollapsed(new Set())}
 function expandCategory(path){const key=path.includes('/')?path.split('/')[0]:'';setExpanded(old=>new Set([...old,key]))}
 function openDoc(path){paneRef.current?.scrollIntoView({block:'start'});paneRef.current?.focus({preventScroll:true});setSelected(path);setSection('document');setDrawer(false);expandCategory(path);history.replaceState({},'',location.pathname+location.search+'#doc='+encodeURIComponent(path))}
 function openSection(name){setSection(name);setDrawer(false);history.replaceState({},'',location.pathname+location.search)}
 function download(){if(!doc)return;const url=URL.createObjectURL(new Blob([doc.markdown,doc.license?'\n\n---\nOriginal guide text · '+doc.license+' (https://creativecommons.org/licenses/by-sa/4.0/) · BetterGaming contributors · https://bettergaming.dev/games/'+detail.game.id+'#doc='+encodeURIComponent(doc.path)+'\n':''],{type:'text/markdown;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=doc.path.split('/').at(-1);a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
 const navigation=<aside className="knowledge-sidebar" aria-label="Knowledge categories">
   <nav aria-label="Knowledge documents">
    <div className="knowledge-nav-heading"><BookOpen size={17}/><h2>Knowledge</h2><span>{normalizedQuery?visibleCount+' / '+docs.length:docs.length}</span></div>
    <label className="knowledge-search"><Search size={15} aria-hidden="true"/><input type="search" aria-label="Filter documents" placeholder="Filter documents…" value={query} onChange={e=>changeQuery(e.target.value)}/>{query&&<button type="button" onClick={()=>changeQuery('')} aria-label="Clear document filter"><X size={14}/></button>}</label>
    {visibleGroups.map(group=>{
     const isCollapsed=normalizedQuery?searchCollapsed.has(group.key):!expanded.has(group.key);
     return <Collapsible className={'knowledge-group'+(isCollapsed?' collapsed':'')} key={group.key} open={!isCollapsed} onOpenChange={open=>toggleGroup(group.key,open)}>
      <CollapsibleTrigger className="knowledge-group-toggle"><ChevronRight size={13} aria-hidden="true"/><span>{group.label}</span><small>{group.documents.length}</small></CollapsibleTrigger>
      <CollapsiblePanel className="knowledge-group-docs">
       {group.documents.map(d=><button key={d.path} className={'knowledge-nav-item '+(section==='document'&&selected===d.path?'current':'')} aria-current={section==='document'&&selected===d.path?'page':undefined} onClick={()=>openDoc(d.path)} title={d.path}><FileText size={15}/><span>{documentLabel(d.path)}</span>{pendingPaths.has(d.path)&&<small className="knowledge-pending">Pending review</small>}</button>)}
      </CollapsiblePanel>
     </Collapsible>;
    })}
    {normalizedQuery&&!visibleGroups.length&&<p className="knowledge-empty" role="status">No documents match “{normalizedQuery}”.</p>}
   </nav>
   <nav className="knowledge-resources" aria-label="External resources">
    <h3>Links</h3>
    <button className={'knowledge-nav-item '+(section==='hubs'?'current':'')} aria-current={section==='hubs'?'page':undefined} onClick={()=>openSection('hubs')}><Globe size={15}/><span>KnowledgeHub</span><small>{detail.hubs?.length||0}</small></button>
    <button className={'knowledge-nav-item '+(section==='sources'?'current':'')} aria-current={section==='sources'?'page':undefined} onClick={()=>openSection('sources')}><ExternalLink size={15}/><span>Community sources</span><small>{detail.sources?.length||0}</small></button>
    {publicContributions&&<button className={'knowledge-nav-item '+(section==='submissions'?'current':'')} aria-current={section==='submissions'?'page':undefined} onClick={()=>openSection('submissions')}><GitPullRequest size={15}/><span>Community submissions</span></button>}
    {showExport&&<a className="knowledge-nav-item" href={publicApiUrl('/api/community/games/'+detail.game.id+'/export')} download><Download size={15}/><span>Export all (JSON)</span></a>}
   </nav>
  </aside>;
 return <div className={'knowledge-reader'+(compact?' compact':'')}>
  {compact?<div className="knowledge-mobile-bar"><ViewBoundary><React.Suspense fallback={<button className="navigation-trigger" disabled aria-busy="true"><BookOpen size={16}/> Browse knowledge</button>}><NavigationDrawer open={drawer} onOpenChange={setDrawer} title={detail.game.title+' knowledge'} trigger={<><BookOpen size={16}/> Browse knowledge <span>({docs.length})</span></>}>{navigation}</NavigationDrawer></React.Suspense></ViewBoundary><span>{section==='document'&&selected?documentLabel(selected):section==='hubs'?'KnowledgeHub':section==='sources'?'Sources':'Submissions'}</span></div>:navigation}
 <section className="knowledge-pane" ref={paneRef} tabIndex={-1} aria-label="Knowledge content">{section==='document'?doc?<><div className="knowledge-document-toolbar"><div><span className="knowledge-path">{doc.path}</span><span className="knowledge-revision">Revision {doc.revision}</span>{doc.license&&<span className="knowledge-license">{doc.license}</span>}{pendingPaths.has(doc.path)&&<span className="knowledge-pending-badge">Pending review</span>}</div><div className="knowledge-toolbar-actions">{publicContributions&&!composer&&(me?<><button className="secondary" onClick={()=>setComposer('edit')}><Plus size={16}/> Suggest edit</button><button className="secondary" onClick={()=>setComposer('note')}>Add note</button><button className="secondary" onClick={()=>setComposer('report')}>Report problem</button></>:<a className="secondary" href={signInUrl(typeof location!=='undefined'?location.pathname+location.search+location.hash:'/games/'+detail.game.id)}>Sign in to contribute</a>)}{onContribute&&<button className="secondary" onClick={()=>onContribute(doc.path)}><Plus size={16}/> Contribute source</button>}{onEdit&&<button className="secondary" onClick={()=>onEdit(doc.path)}>Edit document</button>}<button className="secondary" onClick={download}><Download size={16}/> Markdown</button></div></div>{publicContributions&&composer&&<div className="contribution-form-wrap"><ViewBoundary><React.Suspense fallback={<p role="status">Loading contribution form…</p>}><ContributionForm key={doc.path+':'+doc.revision+':'+composer} game={detail.game} doc={doc} kind={composer} onClose={()=>{setComposer('');paneRef.current?.focus({preventScroll:true})}}/></React.Suspense></ViewBoundary></div>}<article className="knowledge-markdown knowledge-reading-column"><Markdown>{doc.markdown}</Markdown>{doc.license&&<p className="knowledge-attribution">Original guide text · <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">{doc.license}</a> · BetterGaming contributors</p>}</article>{(previousDoc||nextDoc)&&<nav className="knowledge-pagination" aria-label="Adjacent documents">
 {previousDoc?<button className="secondary" onClick={()=>openDoc(previousDoc.path)}><ChevronLeft size={18} aria-hidden="true"/><span><small>Previous document</small><strong>{documentLabel(previousDoc.path)}</strong></span></button>:<span/>}
 {nextDoc&&<button className="secondary" onClick={()=>openDoc(nextDoc.path)}><span><small>Next document</small><strong>{documentLabel(nextDoc.path)}</strong></span><ChevronRight size={18} aria-hidden="true"/></button>}
 </nav>}{renderDocumentFooter&&<div className="knowledge-doc-footer">{renderDocumentFooter(doc)}</div>}</>:docError?<div className="knowledge-markdown"><h2>Couldn’t load this document</h2><p className="error" role="alert">{docError}</p><button className="secondary" onClick={()=>setRetry(value=>value+1)}>Try again</button></div>:selected?<div className="knowledge-markdown"><p className="muted" role="status">{docLoading?'Loading document…':'Preparing document…'}</p></div>:<div className="knowledge-markdown"><h1>{emptyTitle}</h1><p className="muted">{emptyText}</p></div>:section==='hubs'?<article className="knowledge-markdown"><h1>KnowledgeHub</h1><p className="muted">Prioritized resources used when curated knowledge is incomplete.</p><LinkRows items={detail.hubs} empty="No KnowledgeHub links yet."/></article>:section==='sources'?<article className="knowledge-markdown"><h1>Community sources</h1><LinkRows items={detail.sources} empty="No approved source bookmarks yet."/></article>:section==='submissions'?<article className="knowledge-markdown"><h1>Community submissions</h1><p className="muted">Proposals, notes and reports from signed-in readers. They are pending and unverified until reviewed.</p><ViewBoundary><React.Suspense fallback={<p role="status">Loading submissions…</p>}><SubmissionsPanel gameId={detail.game.id} me={me} refreshKey={refreshKey} onUpdated={onChanged} notify={notify}/></React.Suspense></ViewBoundary></article>:<div className="knowledge-markdown"><h1>{emptyTitle}</h1><p className="muted">{emptyText}</p></div>}</section></div>;
}

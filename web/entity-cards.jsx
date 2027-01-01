import React,{createContext,useContext,useId,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {ExternalLink,X} from 'lucide-react';
import './entity-cards.css';

const EntityContext=createContext(null);
const kindLabel={item:'Item',location:'Location',character:'Character'};
const nameKey=value=>value.trim().toLowerCase();

function EntityCard({card,onClose}){
 const dialog=useRef(null),headingId=useId();
 useLayoutEffect(()=>{
  const element=dialog.current;
  element.showModal();
  return ()=>element.close();
 },[]);
 return <dialog ref={dialog} className="entity-card" aria-labelledby={headingId} onClose={event=>{if(!event.currentTarget.open)onClose();}} onClick={event=>{
  if(event.target===dialog.current)dialog.current.close();
 }}>
  <div className="entity-card-inner">
   <div className="entity-card-header">
    <div><span className="entity-kind">{kindLabel[card.kind]}</span><h3 id={headingId}>{card.name}</h3></div>
    <button type="button" className="entity-card-close" aria-label="Close details" onClick={()=>dialog.current.close()}><X size={18} aria-hidden="true"/></button>
   </div>
   <p>{card.summary}</p>
   {card.sourceUrl&&<a href={card.sourceUrl} target="_blank" rel="noopener noreferrer">Open reference <ExternalLink size={15} aria-hidden="true"/></a>}
  </div>
 </dialog>;
}

export function EntityCards({cards,children}){
 const [active,setActive]=useState(null);
 const context=useMemo(()=>({
  byId:new Map(cards.map(card=>[card.id,card])),
  byName:new Map(cards.map(card=>[nameKey(card.name),card])),
  open:setActive
 }),[cards]);
 return <EntityContext.Provider value={context}>
  {children}
  {active&&<EntityCard card={active} onClose={()=>setActive(null)}/>}
 </EntityContext.Provider>;
}

function EntityButton({card,children,open}){
 return <button type="button" className="entity-mention" aria-haspopup="dialog" onClick={()=>open(card)}>{children}</button>;
}

// Widget labels must match the named reference exactly, ignoring case.
export function EntityName({children}){
 const context=useContext(EntityContext);
 const card=typeof children==='string'&&context?.byName.get(nameKey(children));
 return card?<EntityButton card={card} open={context.open}>{children}</EntityButton>:children;
}

export function EntityLink({id,children}){
 const context=useContext(EntityContext),card=context?.byId.get(id);
 return card?<EntityButton card={card} open={context.open}>{children}</EntityButton>:children;
}

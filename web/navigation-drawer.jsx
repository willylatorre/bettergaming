import React,{useEffect,useState} from 'react';
import {Dialog,DialogTrigger,DialogBackdrop,DialogContent,DialogTitle,DialogClose} from '@ui-sdk/react/dialog';
import {X} from 'lucide-react';
import './navigation.css';

export function useSmallViewport(query){
 const [small,setSmall]=useState(()=>typeof window!=='undefined'&&window.matchMedia(query).matches);
 useEffect(()=>{const media=window.matchMedia(query),update=()=>setSmall(media.matches);update();media.addEventListener('change',update);return()=>media.removeEventListener('change',update)},[query]);
 return small;
}
export function NavigationDrawer({open,onOpenChange,title,trigger,triggerClassName='navigation-trigger',children}){
 return <Dialog open={open} onOpenChange={onOpenChange}>
  <DialogTrigger className={triggerClassName}>{trigger}</DialogTrigger>
  <DialogBackdrop className="navigation-backdrop"/>
  <DialogContent className="navigation-drawer" initialFocus="content">
   <div className="navigation-drawer-heading"><DialogTitle>{title}</DialogTitle><DialogClose className="navigation-close" aria-label="Close navigation"><X size={20}/></DialogClose></div>
   <div className="navigation-drawer-body">{children}</div>
  </DialogContent>
 </Dialog>;
}

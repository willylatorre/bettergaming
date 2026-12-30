import React from 'react';
import {Dialog,DialogTrigger,DialogBackdrop,DialogContent,DialogTitle,DialogClose} from '@ui-sdk/react/dialog';
import {X} from 'lucide-react';
import './navigation.css';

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

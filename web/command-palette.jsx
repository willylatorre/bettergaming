import React,{useState} from 'react';
import {Search,X,ArrowRight,MessagesSquare,Database,BookOpen,Settings,Globe,GitPullRequest,Plus,Check} from 'lucide-react';
import {Dialog,DialogTrigger,DialogShortcut,DialogBackdrop,DialogContent,DialogTitle,DialogClose} from '@ui-sdk/react/dialog';
import {Command,CommandInput,CommandList,CommandItem,CommandGroup,CommandGroupLabel,CommandEmpty} from '@ui-sdk/react/command';
import {GameLogo} from './game-logo.jsx';
import './command-palette.css';

export function CommandPalette({game,games,go,select,add,admin}){
 const [open,setOpen]=useState(false);
 const groups=[
  ...(game?[{label:'Current game',items:[
   {id:'chat',label:'Conversation',icon:MessagesSquare,keywords:['chat','ask'],run:()=>go('chat')},
   {id:'knowledge',label:'Knowledge',icon:Database,keywords:['guides','studio','documents'],run:()=>go('knowledge')},
   {id:'memory',label:'Player memory',icon:BookOpen,keywords:['progress','profile'],run:()=>go('memory')}
  ]}]:[]),
  {label:'Your games',items:games.map(g=>({id:'game:'+g.id,label:g.title,game:g,keywords:[g.scope==='local'?'private':'community'],run:()=>select(g.id)}))},
  {label:'Workspace',items:[
   {id:'add',label:'Add a game',icon:Plus,keywords:['new','library'],run:add},
   {id:'catalog',label:'Browse community',icon:Globe,keywords:['catalog','games'],run:()=>{location.href='/games'}},
   {id:'contributions',label:'Contributions',icon:GitPullRequest,keywords:['proposals','submissions'],run:()=>{location.href='/contributions'}},
   ...(admin?[{id:'review',label:'Community review',icon:GitPullRequest,keywords:['admin','moderation'],run:()=>go('review')}]:[]),
   {id:'settings',label:'Settings',icon:Settings,keywords:['account','preferences'],run:()=>go('settings')}
  ]}
 ];
 function run(id){
  const item=groups.flatMap(group=>group.items).find(item=>item.id===id);
  if(!item)return;
  setOpen(false);
  item.run();
 }
 return <Dialog open={open} onOpenChange={setOpen}>
  <DialogTrigger className="palette-trigger" aria-label="Search games and actions" shortcut="mod+k"><Search size={17} aria-hidden="true"/><span>Quick search</span><DialogShortcut className="palette-shortcut"/></DialogTrigger>
  <DialogBackdrop className="palette-backdrop"/>
  <DialogContent className="palette-dialog" initialFocus=".palette-input">
   <div className="palette-heading"><DialogTitle>Quick search</DialogTitle><DialogClose className="palette-close" aria-label="Close quick search"><X size={18}/></DialogClose></div>
   <Command className="palette-command" autoHighlight loop filter="fuzzy" onAction={run}>
    <div className="palette-search"><Search size={19} aria-hidden="true"/><CommandInput className="palette-input" aria-label="Search games and actions" placeholder="Find a game or action…"/></div>
    <CommandEmpty className="palette-empty">No matching games or actions.</CommandEmpty>
    <CommandList className="palette-list">
     {groups.filter(group=>group.items.length).map(group=><CommandGroup key={group.label} className="palette-group"><CommandGroupLabel className="palette-group-label">{group.label}</CommandGroupLabel>
      {group.items.map(item=><CommandItem key={item.id} value={item.id} label={item.label} keywords={item.keywords} className="palette-item">
       {item.game?<GameLogo game={item.game}/>:<item.icon size={18} aria-hidden="true"/>}<span>{item.label}</span>{item.game?.id===game?.id&&item.game?<Check size={16} aria-label="Current game"/>:<ArrowRight className="palette-arrow" size={15} aria-hidden="true"/>}
      </CommandItem>)}
     </CommandGroup>)}
    </CommandList>
   </Command>
   <div className="palette-footer"><span><kbd>↑</kbd> <kbd>↓</kbd> Navigate</span><span><kbd>↵</kbd> Open</span><span><kbd>Esc</kbd> Close</span></div>
  </DialogContent>
 </Dialog>;
}

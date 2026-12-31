import type {GameState,Message} from './contracts.ts';
import type {StreamView} from './stream.ts';

type State={messages:Message[];message:string;draft:string;tool:string;busy:boolean;loaded:boolean;error:string};
type Dependencies={
 read:(signal:AbortSignal)=>Promise<GameState>;
 stream:(text:string,requestId:string,signal:AbortSignal,update:(view:StreamView)=>void)=>Promise<string>;
 refresh:()=>Promise<void>;
 newId:()=>string;
 sessionSignal:AbortSignal;
};
const empty=():State=>({messages:[],message:'',draft:'',tool:'',busy:false,loaded:false,error:''});

export function createChatLifecycle(deps:Dependencies){
 let state=empty(),confirmed:Message[]=[],active=false,operation:AbortController|null=null;
 const listeners=new Set<()=>void>();
 const emit=(patch:Partial<State>)=>{state={...state,...patch};for(const listener of listeners)listener();};
 const valid=(owner:AbortController)=>active&&operation===owner&&!owner.signal.aborted&&!deps.sessionSignal.aborted;
 function begin(){operation?.abort();const owner=new AbortController();operation=owner;return owner;}
 function deactivate(){
  active=false;operation?.abort();operation=null;confirmed=[];
  deps.sessionSignal.removeEventListener('abort',deactivate);
  emit(empty());
 }
 async function reconcile(owner:AbortController){
  try{
   const result=await deps.read(owner.signal);
   if(valid(owner)){confirmed=result.messages;emit({messages:confirmed,loaded:true});}
  }catch(error){
   if(valid(owner))emit({messages:confirmed,loaded:false,error:(error as Error).message});
  }
  if(!valid(owner))return false;
  operation=null;emit({busy:false,draft:'',tool:''});return true;
 }
 async function activate(){
  deactivate();if(deps.sessionSignal.aborted)return;
  active=true;deps.sessionSignal.addEventListener('abort',deactivate,{once:true});
  emit(empty());await reconcile(begin());
 }
 async function reload(){
  if(!active||state.busy||deps.sessionSignal.aborted)return;
  emit({loaded:false,error:''});await reconcile(begin());
 }
 async function send(text:string){
  text=text.trim();
  if(!active||deps.sessionSignal.aborted||!text||state.busy||!state.loaded)return;
  const requestId=deps.newId(),owner=begin();
  emit({busy:true,error:'',message:'',draft:'',tool:'',messages:[...confirmed,{id:'pending:'+requestId,role:'user',content:text}]});
  try{
   await deps.stream(text,requestId,owner.signal,view=>{if(valid(owner))emit({draft:view.answer,tool:view.tool});});
  }catch(error){if(valid(owner))emit({error:(error as Error).message,draft:'',tool:''});}
  finally{
   // Only a server read can commit the final answer. The aborted stream's
   // callbacks (including late finally blocks) cannot affect another scope.
   if(valid(owner)){
    if(await reconcile(owner)&&active&&!deps.sessionSignal.aborted)void deps.refresh().catch(()=>{});
   }
  }
 }
 async function stop(){
  if(!active||!state.busy)return;
  const owner=begin();
  emit({messages:confirmed,draft:'',tool:'',busy:true,error:''});
  if(await reconcile(owner)&&active&&!deps.sessionSignal.aborted)void deps.refresh().catch(()=>{});
 }
 function setMessage(message:string){if(active&&!deps.sessionSignal.aborted)emit({message});}
 return {getSnapshot:()=>state,subscribe:(listener:()=>void)=>{listeners.add(listener);return()=>{listeners.delete(listener);}},activate,deactivate,reload,send,stop,setMessage};
}

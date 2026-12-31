import type {Player,Entitlement} from './contracts.ts';

type Account={player:Player;entitlement:Entitlement};
type Snapshot={token:string|null;player:Player|null;entitlement:Entitlement|null;busy:boolean;nativeEnabled:boolean;epoch:number;signal:AbortSignal};
type Dependencies={
 config:(signal:AbortSignal)=>Promise<boolean>;
 readToken:()=>Promise<string|null>;
 writeToken:(token:string)=>Promise<void>;
 deleteToken:()=>Promise<void>;
 authenticate:(email:string,password:string,signal:AbortSignal)=>Promise<string>;
 account:(token:string,signal:AbortSignal)=>Promise<Account>;
 revoke:(token:string)=>Promise<void>;
 unauthorized:(error:unknown)=>boolean;
};

export function createSessionLifecycle(deps:Dependencies){
 let scope=new AbortController(),epoch=0,refreshController:AbortController|null=null;
 let state:Snapshot={token:null,player:null,entitlement:null,busy:true,nativeEnabled:false,epoch,signal:scope.signal};
 const listeners=new Set<()=>void>();
 let storage=Promise.resolve();
 const emit=(patch:Partial<Snapshot>)=>{state={...state,...patch};for(const listener of listeners)listener();};
 const current=(owner:AbortController)=>owner===scope&&!owner.signal.aborted;
 function rotate(busy:boolean){
  scope.abort();refreshController?.abort();refreshController=null;
  scope=new AbortController();
  emit({token:null,player:null,entitlement:null,busy,epoch:++epoch,signal:scope.signal});
  return scope;
 }
 // SecureStore writes are serialized, so an old sign-in write can't finish
 // after a later sign-out deletion or overwrite a newer session.
 function persist(work:()=>Promise<void>){
  const next=storage.then(work);storage=next.catch(()=>{});return next;
 }
 function clear(owner:AbortController){
  if(!current(owner))return Promise.resolve();
  rotate(false);
  return persist(deps.deleteToken);
 }
 async function start(){
  const owner=rotate(true);
  try{
   const enabled=await deps.config(owner.signal);if(!current(owner))return;
   emit({nativeEnabled:enabled});
   await storage;if(!current(owner))return;
   const token=await deps.readToken();if(!current(owner)||!enabled||!token)return;
   const account=await deps.account(token,owner.signal);
   if(current(owner))emit({token,...account});
  }catch(error){if(current(owner)&&deps.unauthorized(error))await clear(owner).catch(()=>{});}
  finally{if(current(owner))emit({busy:false});}
 }
 async function signIn(email:string,password:string){
  if(!state.nativeEnabled)throw Error('Native sign-in has not been enabled on this server.');
  const owner=rotate(true);
  try{
   const token=await deps.authenticate(email,password,owner.signal);
   if(!current(owner))throw Error('Sign-in was cancelled.');
   const account=await deps.account(token,owner.signal);
   if(!current(owner))throw Error('Sign-in was cancelled.');
   await persist(async()=>{if(current(owner))await deps.writeToken(token);});
   if(!current(owner))throw Error('Sign-in was cancelled.');
   emit({token,...account,busy:false});
  }catch(error){
   if(current(owner))await clear(owner).catch(()=>{});
   throw error;
  }
 }
 async function signOut(){
  const token=state.token;
  // Immediately hide account data and cancel every refresh/chat in this epoch.
  const deletion=clear(scope);
  const results=await Promise.allSettled([deletion,token?deps.revoke(token):Promise.resolve()]);
  for(const result of results)if(result.status==='rejected')throw result.reason;
 }
 async function refresh(){
  const owner=scope,token=state.token;if(!token||!current(owner))return;
  refreshController?.abort();const controller=new AbortController();refreshController=controller;
  const valid=()=>current(owner)&&refreshController===controller&&!controller.signal.aborted;
  const abort=()=>controller.abort();owner.signal.addEventListener('abort',abort,{once:true});
  try{
   const account=await deps.account(token,controller.signal);
   if(valid())emit(account);
  }catch(error){
   if(!valid())return;
   if(deps.unauthorized(error))await clear(owner);
   else throw error;
  }finally{owner.signal.removeEventListener('abort',abort);if(refreshController===controller)refreshController=null;}
 }
 function dispose(){scope.abort();refreshController?.abort();refreshController=null;}
 return {getSnapshot:()=>state,subscribe:(listener:()=>void)=>{listeners.add(listener);return()=>{listeners.delete(listener);}},start,signIn,signOut,refresh,dispose};
}

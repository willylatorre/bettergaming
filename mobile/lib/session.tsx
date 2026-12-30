import React,{createContext,useContext,useEffect,useState} from 'react';
import * as SecureStore from 'expo-secure-store';
import {ApiError,json,request} from './api';
import type {Player,Entitlement} from './contracts';
const KEY='bettergaming.session.v1';
type Session={token:string|null;player:Player|null;entitlement:Entitlement|null;busy:boolean;nativeEnabled:boolean;signIn:(email:string,password:string)=>Promise<void>;signOut:()=>Promise<void>;refresh:()=>Promise<void>};
const Context=createContext<Session|null>(null);
export function SessionProvider({children}:{children:React.ReactNode}){
 const [token,setToken]=useState<string|null>(null),[player,setPlayer]=useState<Player|null>(null),[entitlement,setEntitlement]=useState<Entitlement|null>(null),[busy,setBusy]=useState(true),[nativeEnabled,setNativeEnabled]=useState(false);
 async function clear(){await SecureStore.deleteItemAsync(KEY);setToken(null);setPlayer(null);setEntitlement(null);}
 async function restore(value:string){try{const [p,e]=await Promise.all([json<Player>('/api/me',{token:value}),json<Entitlement>('/api/entitlements',{token:value})]);setToken(value);setPlayer(p);setEntitlement(e);}catch(error){if(error instanceof ApiError&&error.status===401)await clear();throw error;}}
 useEffect(()=>{void (async()=>{try{const conf=await json<{nativeEmailEnabled?:boolean}>('/api/public/auth-config');setNativeEnabled(!!conf.nativeEmailEnabled);const saved=await SecureStore.getItemAsync(KEY);if(saved&&conf.nativeEmailEnabled)await restore(saved);}catch{}finally{setBusy(false)}})()},[]);
 async function signIn(email:string,password:string){
  if(!nativeEnabled)throw new Error('Native sign-in has not been enabled on this server.');
  const response=await request('/api/auth/sign-in/email',{body:{email,password}});
  if(!response.ok)throw new Error('Sign-in failed. Check your email and password.');
  const signed=response.headers.get('set-auth-token');
  if(!signed)throw new Error('Native sign-in is unavailable.');
  await restore(signed);try{await SecureStore.setItemAsync(KEY,signed);}catch(error){await clear();throw error;}
 }
 async function signOut(){try{if(token){const response=await request('/api/auth/sign-out',{token,body:{}});if(!response.ok)throw new Error('Server sign-out failed.');}}finally{await clear();}}
 async function refresh(){if(token)await restore(token);}
 return <Context.Provider value={{token,player,entitlement,busy,nativeEnabled,signIn,signOut,refresh}}>{children}</Context.Provider>;
}
export function useSession(){const state=useContext(Context);if(!state)throw new Error('Missing session provider');return state;}

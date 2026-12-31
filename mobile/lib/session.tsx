import React,{createContext,useContext,useEffect,useState,useSyncExternalStore} from 'react';
import * as SecureStore from 'expo-secure-store';
import {ApiError,json,request} from './api';
import type {Player,Entitlement} from './contracts';
import {createSessionLifecycle} from './session-lifecycle';
const KEY='bettergaming.session.v1';
type Lifecycle=ReturnType<typeof createSessionLifecycle>;
type Session=ReturnType<Lifecycle['getSnapshot']>&Pick<Lifecycle,'signIn'|'signOut'|'refresh'>;
const Context=createContext<Session|null>(null);
export function SessionProvider({children}:{children:React.ReactNode}){
 const [lifecycle]=useState(()=>createSessionLifecycle({
  config:async signal=>!!(await json<{nativeEmailEnabled?:boolean}>('/api/public/auth-config',{signal})).nativeEmailEnabled,
  readToken:()=>SecureStore.getItemAsync(KEY),
  writeToken:token=>SecureStore.setItemAsync(KEY,token),
  deleteToken:()=>SecureStore.deleteItemAsync(KEY),
  authenticate:async(email,password,signal)=>{
   const response=await request('/api/auth/sign-in/email',{body:{email,password},signal});
   if(!response.ok)throw Error('Sign-in failed. Check your email and password.');
   const token=response.headers.get('set-auth-token');if(!token)throw Error('Native sign-in is unavailable.');
   return token;
  },
  account:async(token,signal)=>{
   const [player,entitlement]=await Promise.all([json<Player>('/api/me',{token,signal}),json<Entitlement>('/api/entitlements',{token,signal})]);
   return {player,entitlement};
  },
  revoke:async token=>{const response=await request('/api/auth/sign-out',{token,body:{}});if(!response.ok)throw Error('Server sign-out failed.');},
  unauthorized:error=>error instanceof ApiError&&error.status===401,
 }));
 const state=useSyncExternalStore(lifecycle.subscribe,lifecycle.getSnapshot,lifecycle.getSnapshot);
 useEffect(()=>{void lifecycle.start();return lifecycle.dispose;},[lifecycle]);
 return <Context.Provider value={{...state,signIn:lifecycle.signIn,signOut:lifecycle.signOut,refresh:lifecycle.refresh}}>{children}</Context.Provider>;
}
export function useSession(){const state=useContext(Context);if(!state)throw Error('Missing session provider');return state;}

import {Capacitor} from '@capacitor/core';
import {SecureStorage} from '@aparajita/capacitor-secure-storage';
import {configureNativeApi,createNativeApi} from '../web/native-api.mjs';
import './native.css';

async function start(){
 if(!Capacitor.isNativePlatform())throw Error('Open this build in the BetterGaming native app.');
 const origin=import.meta.env.VITE_NATIVE_API_ORIGIN||'https://bettergaming.dev';
 const key='bettergaming.session:'+origin;
 await SecureStorage.setSynchronize(false);
 configureNativeApi(await createNativeApi({origin,storage:{
  get:()=>SecureStorage.get(key,false,false),
  set:value=>SecureStorage.set(key,value),
  remove:()=>SecureStorage.remove(key,false),
 }}));
 if(location.pathname==='/')history.replaceState(null,'','/app');
 await import('../web/main.jsx');
}
start().catch(()=>{
 document.getElementById('root').textContent='Unable to initialize secure BetterGaming storage. Restart the app to try again.';
});

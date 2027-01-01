import {copyFile,mkdir,readdir,rename,rm,stat,utimes} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';

// Only flat, content-hashed Vite outputs can be shared or served from the
// persistent cache. Never expose other files in the backing volume.
const hashed=/^[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{8,}\.(?:js|css|woff2?|png|jpe?g|webp|svg|gif|avif|wasm)$/;
const root=()=>process.env.WEB_ASSET_CACHE_DIR?resolve(process.env.WEB_ASSET_CACHE_DIR):null;
const retention=14*24*60*60*1000;
export function hashedAsset(path){
 const name=path.startsWith('/assets/')?path.slice(8):'';
 return hashed.test(name)?name:null;
}
export function retainedAsset(path){
 const dir=root(),name=hashedAsset(path);
 return dir&&name?resolve(dir,name):null;
}
export async function publishWebAssets(){
 const dir=root();if(!dir)return;
 const source=resolve('dist/assets');
 await mkdir(dir,{recursive:true});
 const now=new Date();
 for(const entry of await readdir(source,{withFileTypes:true})){
  if(!entry.isFile()||!hashed.test(entry.name))continue;
  const destination=resolve(dir,entry.name);
  try{await utimes(destination,now,now);}
  catch(error){
   if(error.code!=='ENOENT')throw error;
   const tmp=resolve(dir,'.'+randomUUID()+'.tmp');
   try{await copyFile(resolve(source,entry.name),tmp);await rename(tmp,destination);}
   finally{await rm(tmp,{force:true});}
  }
 }
 // Active replicas refresh their build daily; older builds are retained for
 // two weeks. A failed cleanup must not prevent a healthy new build serving.
 for(const entry of await readdir(dir,{withFileTypes:true})){
  if(!entry.isFile()||!hashed.test(entry.name))continue;
  const file=resolve(dir,entry.name);
  try{if(Date.now()-(await stat(file)).mtimeMs>retention)await rm(file,{force:true});}
  catch(error){if(error.code!=='ENOENT')console.warn('Old web asset cleanup failed');}
 }
}

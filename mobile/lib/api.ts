import {fetch as expoFetch} from 'expo/fetch';
import {apiOrigin,playerGamePath} from './contracts';
import {ChatStream, type StreamView} from './stream';
export const ORIGIN=apiOrigin(process.env.EXPO_PUBLIC_API_ORIGIN);
export class ApiError extends Error {constructor(public readonly status:number,message:string){super(message);}}
export async function request(path:string,{token,body,signal}:{token?:string|null;body?:unknown;signal?:AbortSignal}={}){
 if(!path.startsWith('/api/')||path.startsWith('//'))throw new Error('Invalid API path.');
 const response=await expoFetch(ORIGIN+path,{method:body===undefined?'GET':'POST',headers:{Accept:'application/json',...(body===undefined?{}:{'Content-Type':'application/json'}),...(token?{Authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)}),signal,credentials:'omit',redirect:'error'});
 return response;
}
export async function json<T>(path:string,options:Parameters<typeof request>[1]={}):Promise<T>{
 const response=await request(path,options);
 const data=response.headers.get('content-type')?.includes('application/json')?await response.json():null;
 if(!response.ok||data===null)throw new ApiError(response.status,data?.error||data?.message||'BetterGaming is temporarily unavailable.');
 return data as T;
}
export async function streamChat(game:string,token:string,message:string,requestId:string,signal:AbortSignal,update:(state:StreamView)=>void){
 const response=await request(playerGamePath(game)+'/chat',{token,body:{message,requestId},signal});
 if(!response.ok){const data=response.headers.get('content-type')?.includes('application/json')?await response.json():null;throw new ApiError(response.status,data?.error||'Unable to send message.');}
 if(!response.body||!response.headers.get('content-type')?.includes('text/event-stream'))throw new Error('Streaming response unavailable.');
 const reader=response.body.getReader(),decoder=new TextDecoder(),stream=new ChatStream(update);
 try{for(;;){const next=await reader.read();if(next.done)break;stream.push(decoder.decode(next.value,{stream:true}));}stream.push(decoder.decode());return stream.finish();}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}

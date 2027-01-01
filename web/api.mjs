import {apiFetch} from './native-api.mjs';
export async function api(path,data,{method=data===undefined?'GET':'POST',signal,keepalive=false}={}){
 let response;
 try{response=await apiFetch(path,data===undefined?{method,signal,keepalive}:{method,signal,keepalive,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});}
 catch{throw Error('Unable to reach BetterGaming. Please try again.');}
 if(response.status>=500)throw Error('BetterGaming is temporarily unavailable. Please try again in a moment.');
 if(!response.headers.get('content-type')?.includes('application/json'))throw Error('BetterGaming returned an unexpected response. Please try again.');
 let result;try{result=await response.json()}catch{throw Error('BetterGaming returned an unexpected response. Please try again.');}
 if(!response.ok)throw Object.assign(Error(result.error||result.message||'Request failed'),{status:response.status});
 return result;
}

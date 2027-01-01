// Exact WebView origins only; CORS is not authentication.
export const nativeOrigins=['capacitor://localhost','https://localhost'];
const methods=['GET','POST','PATCH','PUT','DELETE','OPTIONS'];
const headers=['authorization','content-type'];
const sourceHeaders=[...headers,'x-source-permission'];
const authPaths=new Set(['/api/auth/sign-in/email','/api/auth/sign-out']);
export function nativeRequest({origin,path,method,requestedMethod,requestedHeaders},enabled){
 if(!nativeOrigins.includes(origin))return null;
 if(!enabled||!path.startsWith('/api/')||(path.startsWith('/api/auth/')&&!authPaths.has(path)))return {status:403};
 const allowedHeaders=path==='/api/studio/transcribe'?sourceHeaders:headers;
 if(!methods.includes(method)||(method==='OPTIONS'&&(!methods.includes(requestedMethod)||requestedMethod==='OPTIONS'||(requestedHeaders||'').split(',').some(h=>h.trim()&&!allowedHeaders.includes(h.trim().toLowerCase())))))return {status:403};
 return {status:method==='OPTIONS'?204:0,headers:{
  'Access-Control-Allow-Origin':origin,
  'Access-Control-Allow-Methods':methods.join(', '),
  'Access-Control-Allow-Headers':allowedHeaders.join(', '),
  'Access-Control-Expose-Headers':'Set-Auth-Token, X-BetterGaming-Trace, x-vercel-ai-ui-message-stream',
  'Vary':'Origin',
 }};
}

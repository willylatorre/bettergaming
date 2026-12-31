import {nativeOrigins} from './native-origin.mjs';
import { betterAuth } from 'better-auth';
import { jwt,bearer } from 'better-auth/plugins';
import { mcp, requireMcpAuth } from '@better-auth/mcp';
import { getMigrations } from 'better-auth/db/migration';
import { fromNodeHeaders,toNodeHandler } from 'better-auth/node';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { db,query } from './store.mjs';
import { randomUUID } from 'node:crypto';
import { createKnowledgeServer } from './knowledge.mjs';
import {googleProviderOptions,identityForSession,adminUsername,migratePlayerIdentity} from './identity.mjs';
import {ensureOwnerEntitlement} from './entitlements.mjs';
import {looksLikeApiKey,verifyApiKey} from './api-keys.mjs';
import {enforceRate} from './rate-limits.mjs';
const origin=process.env.APP_ORIGIN||'http://localhost:3000';
const google=googleProviderOptions();
export const googleEnabled=!!google;
export const nativeEmailEnabled=process.env.ENABLE_NATIVE_EMAIL_AUTH==='true';
export const auth=betterAuth({
 baseURL:origin,basePath:'/api/auth',secret:process.env.APP_SECRET,database:db,
 emailAndPassword:{enabled:true},socialProviders:google?{google}:{},account:{accountLinking:{enabled:true,disableImplicitLinking:true,allowDifferentEmails:false}},trustedOrigins:[origin,...(nativeEmailEnabled?nativeOrigins:[]),...(process.env.NODE_ENV!=='production'?['http://localhost:5173']:[])],
 disabledPaths:['/token'],
 plugins:[...(nativeEmailEnabled?[bearer({requireSignature:true})]:[]),jwt({disableSettingJwtHeader:true}),mcp({loginPage:'/sign-in',consentPage:'/consent',resource:origin+'/mcp',scopes:['openid','profile','email','offline_access','knowledge:read'],allowDynamicClientRegistration:true,allowUnauthenticatedClientRegistration:true})]
});
export async function initAuth(){
 const migration=await getMigrations(auth.options);await migration.runMigrations();await migratePlayerIdentity(query);
 const email=process.env.ADMIN_EMAIL?.trim().toLowerCase(),password=process.env.ADMIN_PASSWORD;
 if(!email||!password)return;
 if(password.length<12)throw Error('ADMIN_PASSWORD must have at least 12 characters');
 let found=(await query('SELECT id FROM "user" WHERE email=$1',[email])).rows[0];
 if(!found){const result=await auth.api.signUpEmail({body:{email,password,name:'Administrator'}});found=result.user;}
 if(!found?.id)throw Error('Unable to bootstrap admin identity');
 const bound=await query('INSERT INTO players(id,email,admin,auth_user_id,username) VALUES($1,$2,true,$3,$4) ON CONFLICT(email) DO UPDATE SET admin=true,auth_user_id=EXCLUDED.auth_user_id,username=COALESCE(EXCLUDED.username,players.username) WHERE players.auth_user_id IS NULL OR players.auth_user_id=EXCLUDED.auth_user_id RETURNING id',[randomUUID(),email,found.id,adminUsername()]);
 if(!bound.rowCount)throw Error('Admin email is bound to a different auth identity');
 await ensureOwnerEntitlement(bound.rows[0].id);
}
export async function getPlayer(req){const session=await auth.api.getSession({headers:fromNodeHeaders(req.headers)});const id=identityForSession(session);if(!id)return null;return (await query('SELECT * FROM players WHERE auth_user_id=$1',[id])).rows[0]||null;}
export const authNodeHandler=toNodeHandler(auth);
async function handleKnowledgeMcp(request,playerId){
 if(request.method!=='POST')return new Response(null,{status:405});
 try{await enforceRate('mcpAccount',playerId);}catch(error){
  if(error.status===429)return new Response(JSON.stringify({error:error.message,code:error.code}),{status:429,headers:{'Content-Type':'application/json','Retry-After':String(error.retryAfter)}});
  throw error;
 }
 const server=createKnowledgeServer(null),transport=new WebStandardStreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});
 await server.connect(transport);try{return await transport.handleRequest(request);}finally{await server.close();}
}
const oauthMcpNodeHandler=toNodeHandler(requireMcpAuth(auth,async(request,claims)=>{
 const player=claims.sub&&(await query('SELECT id FROM players WHERE auth_user_id=$1',[claims.sub])).rows[0];
 if(!player)return new Response('Forbidden',{status:403});
 return handleKnowledgeMcp(request,player.id);
},{resource:origin+'/mcp',requiredScopes:['knowledge:read']}));
async function apiKeyMcpHandler(request){
 try{
  const match=/^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization')||''),key=match?.[1];
  const player=key&&looksLikeApiKey(key)?await verifyApiKey(key):null;
  if(!player)return new Response(JSON.stringify({error:'Invalid API key'}),{status:401,headers:{'Content-Type':'application/json','WWW-Authenticate':'Bearer realm="bettergaming"'}});
  return handleKnowledgeMcp(request,player.player_id);
 }catch(error){console.error('API key MCP request failed:',error.message);return new Response(JSON.stringify({error:'Request failed'}),{status:500,headers:{'Content-Type':'application/json'}});}
}
const apiKeyMcpNodeHandler=toNodeHandler(apiKeyMcpHandler);
export function mcpNodeHandler(req,res){
 const key=/^Bearer\s+(\S+)$/i.exec(req.headers.authorization||'')?.[1];
 return looksLikeApiKey(key)?apiKeyMcpNodeHandler(req,res):oauthMcpNodeHandler(req,res);
}

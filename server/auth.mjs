import { betterAuth } from 'better-auth';
import { jwt } from 'better-auth/plugins';
import { mcp, requireMcpAuth } from '@better-auth/mcp';
import { getMigrations } from 'better-auth/db/migration';
import { fromNodeHeaders,toNodeHandler } from 'better-auth/node';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { db,query } from './store.mjs';
import { randomUUID } from 'node:crypto';
import { createKnowledgeServer } from './knowledge.mjs';
const origin=process.env.APP_ORIGIN||'http://localhost:3000';
export const auth=betterAuth({
 baseURL:origin,basePath:'/api/auth',secret:process.env.APP_SECRET,database:db,
 emailAndPassword:{enabled:true},trustedOrigins:[origin,...(process.env.NODE_ENV!=='production'?['http://localhost:5173']:[])],
 disabledPaths:['/token'],
 plugins:[jwt({disableSettingJwtHeader:true}),mcp({loginPage:'/sign-in',consentPage:'/consent',resource:origin+'/mcp',scopes:['openid','profile','email','offline_access','knowledge:read'],allowDynamicClientRegistration:true,allowUnauthenticatedClientRegistration:true})]
});
export async function initAuth(){
 const migration=await getMigrations(auth.options);await migration.runMigrations();
 const email=process.env.ADMIN_EMAIL?.trim().toLowerCase(),password=process.env.ADMIN_PASSWORD;
 if(!email||!password)return;
 if(password.length<12)throw Error('ADMIN_PASSWORD must have at least 12 characters');
 const found=(await query('SELECT id FROM "user" WHERE email=$1',[email])).rows[0];
 if(!found)await auth.api.signUpEmail({body:{email,password,name:'Administrator'}});
 await query('INSERT INTO players(id,email,admin) VALUES($1,$2,true) ON CONFLICT(email) DO UPDATE SET admin=true',[randomUUID(),email]);
}
export async function getPlayer(req){const session=await auth.api.getSession({headers:fromNodeHeaders(req.headers)});if(!session)return null;return (await query('SELECT * FROM players WHERE email=$1',[session.user.email.toLowerCase()])).rows[0]||null;}
export const authNodeHandler=toNodeHandler(auth);
export const mcpNodeHandler=toNodeHandler(requireMcpAuth(auth,async(request,claims)=>{
 const player=claims.sub&&(await query('SELECT p.id FROM "user" u JOIN players p ON lower(u.email)=p.email WHERE u.id=$1',[claims.sub])).rows[0];
 if(!player)return new Response('Forbidden',{status:403});
 if(request.method!=='POST')return new Response(null,{status:405});
 const server=createKnowledgeServer(player.id),transport=new WebStandardStreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});
 await server.connect(transport);try{return await transport.handleRequest(request);}finally{await server.close();}
},{resource:origin+'/mcp',requiredScopes:['knowledge:read']}));

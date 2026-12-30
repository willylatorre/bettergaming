import test from 'node:test';
import assert from 'node:assert/strict';
import {betterAuth} from 'better-auth';
import {bearer} from 'better-auth/plugins';
import {memoryAdapter} from 'better-auth/adapters/memory';

test('native session uses a signed bearer token, rejects unsigned/tampered tokens and revokes on sign-out',async()=>{
 const auth=betterAuth({baseURL:'https://example.test',secret:'native-auth-test-secret-at-least-32-characters',database:memoryAdapter({user:[],session:[],account:[],verification:[]}),emailAndPassword:{enabled:true},plugins:[bearer({requireSignature:true})]});
 const email='native@example.test',password='test-password-1234';
 await auth.api.signUpEmail({body:{name:'Native test',email,password}});
 const response=await auth.api.signInEmail({body:{email,password},asResponse:true});
 assert.equal(response.status,200);
 const token=response.headers.get('set-auth-token'),body=await response.json();
 assert.ok(token);
 const headers=value=>new Headers({authorization:'Bearer '+value});
 const session=await auth.api.getSession({headers:headers(token)});
 assert.equal(session.user.email,email);
 assert.equal(await auth.api.getSession({headers:headers(body.token)}),null);
 assert.equal(await auth.api.getSession({headers:headers(token+'bad')}),null);
 await auth.api.signOut({headers:headers(token)});
 assert.equal(await auth.api.getSession({headers:headers(token)}),null);
});

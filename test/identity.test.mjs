import test from 'node:test';
import assert from 'node:assert/strict';
import {googleProviderOptions,identityForSession} from '../server/identity.mjs';

test('Google is opt-in and cannot register new accounts',()=>{
 assert.equal(googleProviderOptions({}),undefined);
 assert.throws(()=>googleProviderOptions({GOOGLE_CLIENT_ID:'id'}),/both/);
 assert.deepEqual(googleProviderOptions({GOOGLE_CLIENT_ID:'id',GOOGLE_CLIENT_SECRET:'secret'}),{clientId:'id',clientSecret:'secret',disableSignUp:true});
});
test('session resolution requires immutable user ID, not a claimed email',()=>{
 assert.equal(identityForSession({user:{id:'verified-auth-id',email:'admin@example.test'}}),'verified-auth-id');
 assert.equal(identityForSession({user:{email:'admin@example.test'}}),null);
 assert.equal(identityForSession(null),null);
});

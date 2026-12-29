import test from 'node:test';
import assert from 'node:assert/strict';
import {googleProviderOptions,identityForSession,adminUsername} from '../server/identity.mjs';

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
test('admin username is configuration, not a credential or privilege grant',()=>{
 assert.equal(adminUsername({ADMIN_USERNAME:'adri.latorre'}),'adri.latorre');
 assert.equal(adminUsername({}),null);
 assert.throws(()=>adminUsername({ADMIN_USERNAME:'bad username'}),/ADMIN_USERNAME/);
});

test('PostgreSQL identity migration binds existing players once and preserves roles', {skip:!process.env.TEST_DATABASE_URL},async()=>{
 const {default:pg}=await import('pg');
 const {randomUUID}=await import('node:crypto');
 const {migratePlayerIdentity}=await import('../server/identity.mjs');
 const pool=new pg.Pool({connectionString:process.env.TEST_DATABASE_URL});
 const conn=await pool.connect(),schema='identity_'+randomUUID().replaceAll('-','');
 try{
  await conn.query('CREATE SCHEMA '+schema+'; SET search_path TO '+schema);
  await conn.query("CREATE TABLE players(id uuid PRIMARY KEY,email text UNIQUE NOT NULL,admin boolean NOT NULL); CREATE TABLE \"user\"(id text PRIMARY KEY,email text NOT NULL UNIQUE)");
  const player=randomUUID(),other=randomUUID();
  await conn.query('INSERT INTO players VALUES($1,$2,true),($3,$4,false)',[player,'owner@example.test',other,'ambiguous@example.test']);
  await conn.query('INSERT INTO "user" VALUES($1,$2),($3,$4),($5,$6)',['owner-id','owner@example.test','ambiguous-1','ambiguous@example.test','ambiguous-2','Ambiguous@example.test']);
  const q=(sql,args)=>conn.query(sql,args);
  await migratePlayerIdentity(q);await migratePlayerIdentity(q);
  let row=(await q('SELECT * FROM players WHERE id=$1',[player])).rows[0];
  assert.equal(row.auth_user_id,'owner-id');assert.equal(row.admin,true);
  assert.equal((await q('SELECT auth_user_id FROM players WHERE id=$1',[other])).rows[0].auth_user_id,null);
  // A new auth account using a former email must not take over an already bound player.
  await q('UPDATE "user" SET email=$2 WHERE id=$1',['owner-id','new@example.test']);
  await q('INSERT INTO "user" VALUES($1,$2)',['new-id','owner@example.test']);
  await migratePlayerIdentity(q);
  row=(await q('SELECT * FROM players WHERE id=$1',[player])).rows[0];
  assert.equal(row.auth_user_id,'owner-id');
  assert.equal((await q("SELECT id FROM players WHERE auth_user_id='new-id'")).rowCount,0);
 }finally{await conn.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');conn.release();await pool.end();}
});

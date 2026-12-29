import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
const {
 deploymentMode, entitlementsEnforced, entitlementView, requireActiveEntitlement,
 ensureOwnerEntitlement, getEntitlement, entitlementStatus, requireEntitlement, reserveChat
} = await import('../server/entitlements.mjs');

test('deployment mode defaults safely to self-hosted and only hosted enforces entitlements', () => {
 assert.equal(deploymentMode({}), 'self-hosted');
 assert.equal(deploymentMode({ DEPLOYMENT_MODE: 'self-hosted' }), 'self-hosted');
 assert.equal(deploymentMode({ DEPLOYMENT_MODE: 'other' }), 'self-hosted');
 assert.equal(deploymentMode({ DEPLOYMENT_MODE: 'hosted' }), 'hosted');
 assert.equal(entitlementsEnforced({}), false);
 assert.equal(entitlementsEnforced({ DEPLOYMENT_MODE: 'hosted' }), true);
});

test('self-hosted has no trial, quota or feature gates', () => {
 const view = entitlementView(null);
 assert.equal(view.mode, 'self-hosted');
 assert.equal(view.enforced, false);
 assert.equal(view.active, true);
 assert.deepEqual(view.features, { chat: true, studio: true, transcription: true });
 assert.equal(view.games, 'all');
 assert.equal(view.messageLimit, null);
 assert.equal(view.messagesUsed, 0);
});

test('current hosted trial has the same unlimited all-games access as paid', () => {
 const trial = entitlementView({ plan: 'trial', status: 'active', message_limit: null, messages_used: 37 });
 assert.equal(trial.mode, 'hosted');
 assert.equal(trial.enforced, true);
 assert.equal(trial.active, true);
 assert.equal(trial.plan, 'trial');
 assert.deepEqual(trial.features, { chat: true, studio: true, transcription: true });
 assert.equal(trial.games, 'all');
 assert.equal(trial.messageLimit, null);
 assert.equal(trial.messagesUsed, 37);
});

test('inactive plans and future message caps are rejected server-side', () => {
 assert.throws(() => requireActiveEntitlement({ status: 'revoked', message_limit: null, messages_used: 0 }), error => error.status === 403 && error.code === 'entitlement_inactive');
 assert.throws(() => requireActiveEntitlement({ status: 'expired', message_limit: null, messages_used: 0 }), error => error.status === 403 && error.code === 'entitlement_inactive');
 assert.throws(() => requireActiveEntitlement({ status: 'active', message_limit: 1, messages_used: 1 }), error => error.status === 429 && error.code === 'message_limit_reached');
 assert.equal(requireActiveEntitlement({ status: 'active', message_limit: null, messages_used: 999 }).status, 'active');
 assert.equal(requireActiveEntitlement({ status: 'active', message_limit: 20, messages_used: 19 }).status, 'active');
});

test('PostgreSQL hosted entitlements reserve usage atomically and never refund', { skip: !process.env.TEST_DATABASE_URL }, async () => {
 process.env.DEPLOYMENT_MODE = 'hosted';
 const { db, query, init } = await import('../server/store.mjs');
 const admin = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
 await admin.connect();
 const schema = 'entitlements_' + randomUUID().replaceAll('-', '');
 const owner = randomUUID(), alice = randomUUID(), bob = randomUUID(), newbie = randomUUID();
 const game = 'entitlement-test-' + randomUUID();
 try {
  await admin.query('CREATE SCHEMA ' + schema);
  db.on('connect', client => { client.query('SET search_path TO ' + schema).catch(() => {}); });
  await init();
  await query('INSERT INTO players(id,email,admin) VALUES($1,$2,true),($3,$4,false),($5,$6,false)',
   [owner, owner + '@example.test', alice, alice + '@example.test', bob, bob + '@example.test']);
  await query('INSERT INTO games(id,title) VALUES($1,$2)', [game, 'Entitlement test']);
  await init();

  const ownerRow = (await query('SELECT * FROM entitlements WHERE player_id=$1', [owner])).rows[0];
  assert.equal(ownerRow.plan, 'complimentary');
  assert.equal(ownerRow.status, 'active');
  assert.equal(ownerRow.message_limit, null);
  const aliceRow = (await query('SELECT * FROM entitlements WHERE player_id=$1', [alice])).rows[0];
  assert.equal(aliceRow.plan, 'trial');
  assert.equal(aliceRow.status, 'active');
  assert.equal(aliceRow.message_limit, null);

  await query("UPDATE entitlements SET plan='trial' WHERE player_id=$1", [owner]);
  await ensureOwnerEntitlement(owner);
  assert.equal((await getEntitlement({ id: owner, admin: true })).plan, 'complimentary');

  const firstRequest = randomUUID();
  assert.equal(await reserveChat({ id: alice, admin: false }, game, firstRequest), firstRequest);
  for (let i = 0; i < 24; i++) await reserveChat({ id: alice, admin: false }, game, randomUUID());
  assert.equal((await getEntitlement({ id: alice, admin: false })).messages_used, 25);
  assert.equal((await query('SELECT count(*)::int AS n FROM chat_usage WHERE player_id=$1', [alice])).rows[0].n, 25);
  await assert.rejects(reserveChat({ id: alice, admin: false }, game, firstRequest), error => error.status === 409 && error.code === 'duplicate_request');
  assert.equal((await getEntitlement({ id: alice, admin: false })).messages_used, 25);

  const selfHostedCount = (await query('SELECT count(*)::int AS n FROM chat_usage WHERE player_id=$1', [alice])).rows[0].n;
  process.env.DEPLOYMENT_MODE = 'self-hosted';
  assert.equal(await reserveChat({ id: alice, admin: false }, game), null);
  assert.equal(await requireEntitlement({ id: alice, admin: false }), null);
  assert.equal((await entitlementStatus({ id: alice, admin: false })).mode, 'self-hosted');
  assert.equal((await query('SELECT count(*)::int AS n FROM chat_usage WHERE player_id=$1', [alice])).rows[0].n, selfHostedCount);
  process.env.DEPLOYMENT_MODE = 'hosted';

  await query('INSERT INTO players(id,email,admin) VALUES($1,$2,false)', [newbie, newbie + '@example.test']);
  const created = await entitlementStatus({ id: newbie, admin: false });
  assert.equal(created.plan, 'trial');
  assert.equal(created.active, true);
  assert.equal(created.messageLimit, null);

  await query('UPDATE entitlements SET message_limit=1 WHERE player_id=$1', [bob]);
  const concurrent = await Promise.allSettled([
   reserveChat({ id: bob, admin: false }, game, randomUUID()),
   reserveChat({ id: bob, admin: false }, game, randomUUID())
  ]);
  assert.equal(concurrent.filter(result => result.status === 'fulfilled').length, 1);
  const rejected = concurrent.find(result => result.status === 'rejected');
  assert.equal(rejected.reason.status, 429);
  assert.equal(rejected.reason.code, 'message_limit_reached');
  assert.equal((await getEntitlement({ id: bob, admin: false })).messages_used, 1);
  assert.equal((await query('SELECT count(*)::int AS n FROM chat_usage WHERE player_id=$1', [bob])).rows[0].n, 1);

  await query("UPDATE entitlements SET status='revoked' WHERE player_id=$1", [bob]);
  await assert.rejects(reserveChat({ id: bob, admin: false }, game, randomUUID()), error => error.status === 403 && error.code === 'entitlement_inactive');
  await assert.rejects(requireEntitlement({ id: bob, admin: false }), error => error.code === 'entitlement_inactive');
 } finally {
  await db.end().catch(() => {});
  await admin.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE').catch(() => {});
  await admin.end().catch(() => {});
 }
});

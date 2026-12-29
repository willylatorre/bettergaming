import { randomUUID } from 'node:crypto';
import { db, query } from './store.mjs';

const failure = (message, status, code) => Object.assign(Error(message), { status, code });

export function deploymentMode(env = process.env) {
 return env.DEPLOYMENT_MODE === 'hosted' ? 'hosted' : 'self-hosted';
}

export function entitlementsEnforced(env = process.env) {
 return deploymentMode(env) === 'hosted';
}

export function entitlementView(entitlement) {
 if (!entitlement) {
  return {
   mode: 'self-hosted', enforced: false, plan: 'self-hosted', status: 'active', active: true,
   features: { chat: true, studio: true, transcription: true }, games: 'all',
   messageLimit: null, messagesUsed: 0
  };
 }
 const active = entitlement.status === 'active';
 return {
  mode: 'hosted', enforced: true, plan: entitlement.plan, status: entitlement.status, active,
  features: { chat: active, studio: active, transcription: active }, games: 'all',
  messageLimit: entitlement.message_limit, messagesUsed: entitlement.messages_used
 };
}

export function requireActiveEntitlement(entitlement, feature = 'chat') {
 if (!entitlement || entitlement.status !== 'active') {
  throw failure('Your hosted access is not active. Public knowledge and MCP remain free.', 403, 'entitlement_inactive');
 }
 if (feature === 'chat' && entitlement.message_limit !== null && entitlement.messages_used >= entitlement.message_limit) {
  throw failure('Your chat allowance has been used.', 429, 'message_limit_reached');
 }
 return entitlement;
}

async function ensureEntitlement(playerId, plan = 'trial') {
 await query('INSERT INTO entitlements(player_id,plan) VALUES($1,$2) ON CONFLICT(player_id) DO NOTHING', [playerId, plan]);
}

export async function ensureOwnerEntitlement(playerId) {
 await query(`INSERT INTO entitlements(player_id,plan,status,message_limit) VALUES($1,'complimentary','active',NULL)
  ON CONFLICT(player_id) DO UPDATE SET plan='complimentary',status='active',message_limit=NULL,updated_at=now()`, [playerId]);
}

export async function getEntitlement(player) {
 if (!entitlementsEnforced()) return null;
 await ensureEntitlement(player.id, player.admin ? 'complimentary' : 'trial');
 return (await query('SELECT * FROM entitlements WHERE player_id=$1', [player.id])).rows[0];
}

export async function entitlementStatus(player) {
 return entitlementView(await getEntitlement(player));
}

export async function requireEntitlement(player, feature = 'chat') {
 if (!entitlementsEnforced()) return null;
 const entitlement = await getEntitlement(player);
 return requireActiveEntitlement(entitlement, feature);
}

// Admission consumes usage permanently. There is no refund/release path:
// BetterGaming pays for provider inference even when a request fails, times out,
// is aborted, or the client disconnects.
export async function reserveChat(player, gameId, requestId = randomUUID()) {
 if (!entitlementsEnforced()) return null;
 const client = await db.connect();
 try {
  await client.query('BEGIN');
  await client.query('INSERT INTO entitlements(player_id,plan) VALUES($1,$2) ON CONFLICT(player_id) DO NOTHING', [player.id, player.admin ? 'complimentary' : 'trial']);
  const entitlement = (await client.query('SELECT * FROM entitlements WHERE player_id=$1 FOR UPDATE', [player.id])).rows[0];
  requireActiveEntitlement(entitlement, 'chat');
  const id = requestId || randomUUID();
  if ((await client.query('SELECT 1 FROM chat_usage WHERE id=$1', [id])).rowCount) {
   throw failure('This request has already been submitted.', 409, 'duplicate_request');
  }
  await client.query('INSERT INTO chat_usage(id,player_id,game_id) VALUES($1,$2,$3)', [id, player.id, gameId]);
  await client.query('UPDATE entitlements SET messages_used=messages_used+1,updated_at=now() WHERE player_id=$1', [player.id]);
  await client.query('COMMIT');
  return id;
 } catch (error) {
  await client.query('ROLLBACK');
  throw error;
 } finally {
  client.release();
 }
}

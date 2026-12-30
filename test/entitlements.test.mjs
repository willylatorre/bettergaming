import test from 'node:test';
import assert from 'node:assert/strict';
import {requireActiveEntitlement} from '../server/entitlements.mjs';

test('inactive plans and future message caps are rejected server-side', () => {
 assert.throws(() => requireActiveEntitlement({ status: 'revoked', message_limit: null, messages_used: 0 }), error => error.status === 403 && error.code === 'entitlement_inactive');
 assert.throws(() => requireActiveEntitlement({ status: 'expired', message_limit: null, messages_used: 0 }), error => error.status === 403 && error.code === 'entitlement_inactive');
 assert.throws(() => requireActiveEntitlement({ status: 'active', message_limit: 1, messages_used: 1 }), error => error.status === 429 && error.code === 'message_limit_reached');
 assert.equal(requireActiveEntitlement({ status: 'active', message_limit: null, messages_used: 999 }).status, 'active');
 assert.equal(requireActiveEntitlement({ status: 'active', message_limit: 20, messages_used: 19 }).status, 'active');
});

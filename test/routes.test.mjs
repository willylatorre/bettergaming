import test from 'node:test';
import assert from 'node:assert/strict';
import { routeForPath, postLoginDestination } from '../web/routes.mjs';

test('public landing has its own route', () => {
  assert.equal(routeForPath('/'), 'landing');
});
test('private workspace and OAuth routes are distinct', () => {
  assert.equal(routeForPath('/app'), 'workspace');
  assert.equal(routeForPath('/community/review'), 'community-review');
  assert.equal(routeForPath('/app/'), 'workspace');
  assert.equal(routeForPath('/sign-in'), 'sign-in');
  assert.equal(routeForPath('/consent'), 'consent');
  assert.equal(routeForPath('/consent/'), 'consent');
});
test('an unknown public path is not a private workspace', () => {
  assert.equal(routeForPath('/games'), 'games');
  assert.equal(routeForPath('/games/final-fantasy-resonance'), 'game-detail');
  assert.equal(routeForPath('/games/a/b'), 'not-found');
  assert.equal(routeForPath('/invalid'), 'not-found');
});
test('ordinary sign-in returns to app and OAuth sign-in retains the entire query', () => {
  assert.equal(postLoginDestination('/sign-in', ''), '/app');
  assert.equal(postLoginDestination('/sign-in/', '?client_id=test&state=a%2Fb'), '/api/auth/oauth2/authorize?client_id=test&state=a%2Fb');
  assert.equal(postLoginDestination('/app', ''), null);
  assert.equal(postLoginDestination('/consent', '?state=123'), null);
});

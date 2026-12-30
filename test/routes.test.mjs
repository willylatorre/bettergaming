import test from 'node:test';
import assert from 'node:assert/strict';
import { postLoginDestination, safeReturnPath, signInUrl } from '../web/routes.mjs';

test('ordinary sign-in returns to app and OAuth sign-in retains the entire query', () => {
  assert.equal(postLoginDestination('/sign-in', ''), '/app');
  assert.equal(postLoginDestination('/sign-in/', '?client_id=test&state=a%2Fb'), '/api/auth/oauth2/authorize?client_id=test&state=a%2Fb');
  assert.equal(postLoginDestination('/app', ''), null);
  assert.equal(postLoginDestination('/consent', '?state=123'), null);
});
test('chat sign-in returns to a public game and rejects unsafe return paths', () => {
  assert.equal(signInUrl('/games/final-fantasy-resonance'), '/sign-in?return=%2Fgames%2Ffinal-fantasy-resonance');
  assert.equal(signInUrl('/app'), '/sign-in');
  assert.equal(postLoginDestination('/sign-in', '?return=%2Fgames%2Ffinal-fantasy-resonance'), '/games/final-fantasy-resonance');
  assert.equal(postLoginDestination('/sign-in', '?return=%2Fgames%2Ffinal-fantasy-resonance%3Ftab%3Dguides%23doc%3Dindex.md'), '/games/final-fantasy-resonance?tab=guides#doc=index.md');
  for (const unsafe of ['https://evil.example', '//evil.example/path', '/\\evil.example', '/sign-in', '/consent', '/api/auth/sign-out', 'games/final-fantasy-resonance']) {
    assert.equal(postLoginDestination('/sign-in', '?return=' + encodeURIComponent(unsafe)), '/app');
    assert.equal(safeReturnPath(unsafe), '/app');
  }
});

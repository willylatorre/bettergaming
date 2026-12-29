import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gameSlug, existingGameFor, parseWikipediaPages, applyWikidata, applyGenreLabels, lookupGames } from '../server/game-lookup.mjs';

test('game slugs and duplicate matching identify existing catalog entries', () => {
  assert.equal(gameSlug('Final Fantasy VII: Rebirth'), 'final-fantasy-vii-rebirth');
  const games = [
    { id: 'final-fantasy-resonance', title: 'Final Fantasy Resonance' },
    { id: 'some-rpg-1234abcd', title: 'Some RPG' },
  ];
  assert.equal(existingGameFor(games, { title: 'final fantasy resonance' }).id, 'final-fantasy-resonance');
  assert.equal(existingGameFor(games, { title: 'Some RPG' }).id, 'some-rpg-1234abcd');
  assert.equal(existingGameFor(games, { title: 'Final' }), null);
  assert.equal(existingGameFor(games, { title: 'New Game' }), null);
});

test('Wikipedia and Wikidata metadata normalize into game form fields', () => {
  const candidates = parseWikipediaPages({
    query: { pages: {
      2: { index: 2, title: 'Second', extract: 'Second game.', pageprops: { wikibase_item: 'Q2' } },
      1: { index: 1, title: 'First', extract: 'A   spaced\n description', pageprops: { wikibase_item: 'Q1' } },
    } },
  });
  assert.deepEqual(candidates.map(candidate => candidate.title), ['First', 'Second']);
  assert.equal(candidates[0].description, 'A spaced description');
  const withClaims = applyWikidata(candidates, {
    Q1: { claims: { P136: [{ mainsnak: { datavalue: { value: { id: 'Q100' } } } }], P577: [{ mainsnak: { datavalue: { value: { time: '+1997-01-31T00:00:00Z', precision: 11 } } } }] } },
  });
  assert.equal(withClaims[0].releaseDate, '1997-01-31');
  assert.deepEqual(withClaims[0].genreIds, ['Q100']);
  const labeled = applyGenreLabels(withClaims, { Q100: { labels: { en: { value: 'Role-playing game' } } } });
  assert.equal(labeled[0].genre, 'Role-playing game');
});

test('lookup combines public metadata and marks duplicates in visible games', async () => {
  const calls = [];
  const fetcher = async url => {
    calls.push(url.toString());
    if (url.hostname === 'en.wikipedia.org') return {
      ok: true,
      json: async () => ({
        query: { pages: { 1: { index: 1, title: 'Example Quest', extract: 'An example role-playing game.', pageprops: { wikibase_item: 'Q99' } } } },
      }),
    };
    if (url.searchParams.get('props') === 'claims|descriptions') return {
      ok: true,
      json: async () => ({ entities: { Q99: { claims: { P136: [{ mainsnak: { datavalue: { value: { id: 'Q7' } } } }], P577: [{ mainsnak: { datavalue: { value: { time: '+2024-05-02T00:00:00Z', precision: 11 } } } }] } } } }),
    };
    return { ok: true, json: async () => ({ entities: { Q7: { labels: { en: { value: 'Role-playing game' } } } } }) };
  };
  const sql = async (statement, params) => {
    assert.match(statement, /g\.owner_id=\$1/);
    assert.deepEqual(params, ['alice']);
    return { rows: [{ id: 'example-quest-1234abcd', title: 'Example Quest', scope: 'community', publication: 'pending' }] };
  };
  const results = await lookupGames('Example Quest', { fetcher, sql, playerId: 'alice' });
  assert.equal(results.length, 1);
  assert.equal(results[0].title, 'Example Quest');
  assert.equal(results[0].genre, 'Role-playing game');
  assert.equal(results[0].releaseDate, '2024-05-02');
  assert.equal(results[0].existing.id, 'example-quest-1234abcd');
  assert.equal(calls.length, 3);
});

test('lookup failure is bounded and explains manual fallback', async () => {
  await assert.rejects(
    lookupGames('Broken', { fetcher: async () => ({ ok: false }), sql: async () => ({ rows: [] }) }),
    error => error.status === 502 && /manually/.test(error.message)
  );
  assert.deepEqual(await lookupGames('a', { fetcher: async () => { throw Error('should not fetch'); } }), []);
});

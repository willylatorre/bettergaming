import { query } from './store.mjs';
import { visibleGames, gameFields } from './community.mjs';

const headers = {
  Accept: 'application/json',
  'User-Agent': 'BetterGaming/0.1 (game metadata lookup; https://bettergaming.dev)',
};

const clean = value => String(value || '').replace(/\s+/g, ' ').trim();

export function gameSlug(title) {
  return clean(title)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'game';
}

export function existingGameFor(games, candidate) {
  if (!games?.length || !candidate?.title) return null;
  const title = clean(candidate.title).toLowerCase();
  const slug = gameSlug(candidate.title);
  const createdId = new RegExp('^' + slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '-[a-f0-9]{8}$');
  return games.find(game =>
    clean(game.title).toLowerCase() === title ||
    gameSlug(game.title) === slug ||
    game.id === slug ||
    createdId.test(game.id)
  ) || null;
}

export function parseWikipediaPages(data) {
  return Object.values(data?.query?.pages || {})
    .sort((a, b) => (a.index ?? Number.MAX_SAFE_INTEGER) - (b.index ?? Number.MAX_SAFE_INTEGER))
    .map(page => ({
      title: clean(page.title),
      description: clean(page.extract).slice(0, 500),
      genre: '',
      releaseDate: '',
      wikidata: page.pageprops?.wikibase_item || null,
      logoUrl: page.thumbnail?.source || '',
    }))
    .filter(candidate => candidate.title);
}

function releaseDateFromClaims(claims) {
  const dates = (claims?.P577 || [])
    .map(claim => claim?.mainsnak?.datavalue?.value)
    .filter(value => value?.time)
    .map(value => {
      const match = /^\+?(\d{4})-(\d{2})-(\d{2})/.exec(value.time);
      if (!match || Number(value.precision ?? 11) < 11) return null;
      return `${match[1]}-${match[2]}-${match[3]}`;
    })
    .filter(Boolean)
    .sort();
  return dates[0] || '';
}

function genreIdsFromClaims(claims) {
  return [...new Set((claims?.P136 || [])
    .map(claim => claim?.mainsnak?.datavalue?.value?.id)
    .filter(id => /^Q\d+$/.test(id || '')))];
}

export function applyWikidata(candidates, entities = {}) {
  return candidates.map(candidate => {
    const entity = candidate.wikidata && entities[candidate.wikidata];
    if (!entity?.claims) return candidate;
    const description = candidate.description || clean(entity.descriptions?.en?.value).slice(0, 500);
    return {
      ...candidate,
      description,
      releaseDate: releaseDateFromClaims(entity.claims),
      genreIds: genreIdsFromClaims(entity.claims),
    };
  });
}

export function applyGenreLabels(candidates, entities = {}) {
  return candidates.map(({ genreIds = [], ...candidate }) => {
    const labels = [...new Set(genreIds
      .map(id => clean(entities[id]?.labels?.en?.value))
      .filter(Boolean))];
    return { ...candidate, genre: labels.slice(0, 3).join(', ').slice(0, 120) };
  });
}

async function fetchJson(fetcher, url, signal) {
  return fetcher(url, { headers, signal });
}

export async function lookupGames(term, { sql = query, playerId = null, fetcher = fetch, timeoutMs = 8000 } = {}) {
  const search = clean(term);
  if (search.length < 2) return [];
  const wiki = new URL('https://en.wikipedia.org/w/api.php');
  wiki.searchParams.set('action', 'query');
  wiki.searchParams.set('format', 'json');
  wiki.searchParams.set('generator', 'search');
  wiki.searchParams.set('gsrsearch', search + ' video game');
  wiki.searchParams.set('gsrnamespace', '0');
  wiki.searchParams.set('gsrlimit', '6');
  wiki.searchParams.set('prop', 'pageimages|extracts|pageprops');
  wiki.searchParams.set('exintro', '1');
  wiki.searchParams.set('explaintext', '1');
  wiki.searchParams.set('exsentences', '3');
  wiki.searchParams.set('piprop', 'thumbnail');
  wiki.searchParams.set('pithumbsize', '300');
  wiki.searchParams.set('ppprop', 'wikibase_item');

  let response;
  try {
    response = await fetchJson(fetcher, wiki, AbortSignal.timeout(timeoutMs));
  } catch {
    throw Object.assign(Error('Game lookup is unavailable right now. You can still add the details manually.'), { status: 502 });
  }
  if (!response.ok) {
    throw Object.assign(Error('Game lookup is unavailable right now. You can still add the details manually.'), { status: 502 });
  }
  let data;
  try {
    data = await response.json();
  } catch {
    throw Object.assign(Error('Game lookup returned an unexpected response. You can still add the details manually.'), { status: 502 });
  }
  let candidates = parseWikipediaPages(data);
  if (!candidates.length) return [];

  const ids = [...new Set(candidates.map(candidate => candidate.wikidata).filter(Boolean))];
  if (ids.length) {
    try {
      const wikidata = new URL('https://www.wikidata.org/w/api.php');
      wikidata.searchParams.set('action', 'wbgetentities');
      wikidata.searchParams.set('format', 'json');
      wikidata.searchParams.set('ids', ids.join('|'));
      wikidata.searchParams.set('props', 'claims|descriptions');
      wikidata.searchParams.set('languages', 'en');
      const entityResponse = await fetchJson(fetcher, wikidata, AbortSignal.timeout(timeoutMs));
      if (entityResponse.ok) {
        candidates = applyWikidata(candidates, (await entityResponse.json())?.entities || {});
        const genreIds = [...new Set(candidates.flatMap(candidate => candidate.genreIds || []))];
        if (genreIds.length) {
          const genres = new URL('https://www.wikidata.org/w/api.php');
          genres.searchParams.set('action', 'wbgetentities');
          genres.searchParams.set('format', 'json');
          genres.searchParams.set('ids', genreIds.join('|'));
          genres.searchParams.set('props', 'labels');
          genres.searchParams.set('languages', 'en');
          const genreResponse = await fetchJson(fetcher, genres, AbortSignal.timeout(timeoutMs));
          if (genreResponse.ok) candidates = applyGenreLabels(candidates, (await genreResponse.json())?.entities || {});
        }
      }
    } catch {
      // Metadata enrichment is best-effort; Wikipedia results remain usable.
    }
  }
  candidates = candidates.map(({ genreIds, ...candidate }) => candidate);

  const games = (await sql(
    'SELECT ' + gameFields + ' FROM games g WHERE ' + visibleGames + ' ORDER BY g.title',
    [playerId]
  )).rows;
  return candidates.map(candidate => {
    const existing = existingGameFor(games, candidate);
    return {
      ...candidate,
      existing: existing ? {
        id: existing.id,
        title: existing.title,
        scope: existing.scope,
        publication: existing.publication,
      } : null,
    };
  });
}

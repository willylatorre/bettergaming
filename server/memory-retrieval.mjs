const DEFAULT_MAX_ITEMS = 24;
const DEFAULT_MAX_CHARS = 16000;
const RECENT_ITEMS = 8;
const stopwords = new Set('a an and are as at be by can could do does for from had has have how i if in is it its me my of on or our should that the their them then there these they this to was were what when where which who why will with would you your'.split(' '));

function limit(value, fallback, min, max) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= min && n <= max ? n : fallback;
}

export function memoryRetrievalLimits(env = process.env) {
  const maxItems = limit(env.MEMORY_CONTEXT_MAX_ITEMS, DEFAULT_MAX_ITEMS, 1, 48);
  return {
    maxItems,
    maxChars: limit(env.MEMORY_CONTEXT_MAX_CHARS, DEFAULT_MAX_CHARS, 512, DEFAULT_MAX_CHARS),
    recentItems: Math.min(RECENT_ITEMS, maxItems),
  };
}

// Only literal words reach websearch_to_tsquery; OR allows older memories to
// match an entity even when the rest of the question is unrelated.
export function memorySearchQuery(question) {
  const words = String(question ?? '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  return [...new Set(words.filter(word => word.length >= 2 && word.length <= 40 && !stopwords.has(word)))].slice(0, 20).join(' OR ');
}

function fitProgress(progress, maxChars) {
  const chars = Array.from(progress);
  let low = 0, high = chars.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    const candidate = chars.slice(0, mid).join('') + (mid < chars.length ? '…' : '');
    if (JSON.stringify({progress:candidate,items:[]}).length <= maxChars) low = mid;
    else high = mid - 1;
  }
  const candidate = chars.slice(0, low).join('') + (low < chars.length ? '…' : '');
  return JSON.stringify({progress:candidate,items:[]}).length <= maxChars ? candidate : '';
}

export function boundMemoryContext(mem, {maxItems = DEFAULT_MAX_ITEMS, maxChars = DEFAULT_MAX_CHARS} = {}) {
  const progress = fitProgress(String(mem?.progress ?? ''), maxChars);
  const context = {progress, items:[]};
  let used = JSON.stringify(context).length;
  for (const item of mem?.items || []) {
    if (context.items.length >= maxItems) break;
    if (item.status && item.status !== 'active') continue;
    const length = JSON.stringify(item).length + (context.items.length ? 1 : 0);
    if (used + length > maxChars) continue;
    context.items.push(item);
    used += length;
  }
  return context;
}

// Independently capped, scoped candidate pools preserve recent/pinned facts
// without fetching every active item. The indexed match pool ranks older facts.
const searchVector = "to_tsvector('simple'::regconfig,content || ' ' || coalesce(evidence,''))";
export const MEMORY_CANDIDATES_SQL = `
  search_query AS (SELECT websearch_to_tsquery('simple'::regconfig,$3) AS terms),
  priority AS (
    SELECT id,kind,content,evidence,edited_by,status,updated_at,
      CASE WHEN kind='progress' THEN 0 ELSE 1 END AS tier,0::real AS relevance
    FROM memory_items
    WHERE player_id=$1 AND game_id=$2 AND status='active' AND (kind='progress' OR edited_by='user')
    ORDER BY tier,updated_at DESC,id LIMIT $4
  ),
  recent_candidates AS (
    SELECT id,kind,content,evidence,edited_by,status,updated_at
    FROM memory_items
    WHERE player_id=$1 AND game_id=$2 AND status='active'
    ORDER BY updated_at DESC,id LIMIT $4
  ),
  recent AS (
    SELECT *,CASE WHEN row_number() OVER (ORDER BY updated_at DESC,id)<=$5 THEN 2 ELSE 4 END AS tier,0::real AS relevance
    FROM recent_candidates
  ),
  relevant AS (
    SELECT id,kind,content,evidence,edited_by,status,updated_at,3 AS tier,
      ts_rank(${searchVector},terms) AS relevance
    FROM memory_items CROSS JOIN search_query
    WHERE player_id=$1 AND game_id=$2 AND status='active' AND ${searchVector} @@ terms
    ORDER BY relevance DESC,updated_at DESC,id LIMIT $4
  ),
  candidates AS (
    SELECT DISTINCT ON (id) * FROM (
      SELECT * FROM priority UNION ALL SELECT * FROM recent UNION ALL SELECT * FROM relevant
    ) ranked ORDER BY id,tier,relevance DESC
  )`;

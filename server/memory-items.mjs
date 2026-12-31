import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {answerContext} from './ui.mjs';
import { db, query } from './store.mjs';
import {memoryRetrievalLimits,memorySearchQuery,boundMemoryContext,MEMORY_CANDIDATES_SQL} from './memory-retrieval.mjs';
import {hybridMemory} from './memory-vector.mjs';
import {gitLinksFor} from './community-git.mjs';
import {visibleGames} from './community.mjs';

export const MEMORY_KINDS = ['progress', 'goal', 'preference', 'question_topic', 'decision'];
export const MEMORY_OPERATIONS = ['ADD', 'UPDATE', 'SUPERSEDE', 'NOOP'];
export const MAX_MEMORY_CONTENT = 12000;
export const MAX_MEMORY_EVIDENCE = 1000;
export const MEMORY_PAGE_SIZE = 20;
const SUMMARY_ITEMS=24;
const SUMMARY_CHARS=12000;

const failure = (message, status = 400) => Object.assign(Error(message), { status });

const numericId = z.union([
  z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  z.string().trim().regex(/^[1-9]\d{0,18}$/),
]);

const operationSchema = z.object({
  op: z.string().transform(value => value.trim().toUpperCase()).refine(value => MEMORY_OPERATIONS.includes(value), 'Unsupported memory operation'),
  kind: z.enum(MEMORY_KINDS).optional(),
  content: z.string().max(MAX_MEMORY_CONTENT).optional(),
  evidence: z.string().max(MAX_MEMORY_EVIDENCE).optional(),
  target_id: z.string().uuid().optional(),
  targetId: z.string().uuid().optional(),
  source_message_id: numericId.optional(),
  sourceMessageId: numericId.optional(),
});

const extractionSchema = z.object({ operations: z.array(operationSchema).max(20) });

export function parseMemoryExtraction(text) {
  let parsed;
  try {
    parsed = JSON.parse(String(text).trim().replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, ''));
  } catch {
    throw failure('Memory extraction returned invalid JSON.');
  }
  return extractionSchema.parse(parsed).operations.map(operation => ({
    op: operation.op,
    kind: operation.kind,
    content: operation.content,
    evidence: operation.evidence,
    targetId: operation.target_id || operation.targetId,
    sourceMessageId: operation.source_message_id ?? operation.sourceMessageId,
  }));
}

function normalizedQuote(value) {
  return String(value || '').toLowerCase().replace(/[`"'“”‘’]/g, '').replace(/\s+/g, ' ').trim();
}

export function evidenceTraceable(evidence, userMessage) {
  const quote = normalizedQuote(evidence);
  const message = normalizedQuote(userMessage);
  return quote.length >= 2 && message.includes(quote);
}

export function renderMemorySummary(items) {
  let out='';
  for(const item of items){
    if(item.status!=='active')continue;
    const line=(out?'\n':'')+`- [${item.kind}] ${String(item.content).trim()}`;
    if(out.length+line.length>SUMMARY_CHARS){
      if(!out)out=line.slice(0,SUMMARY_CHARS-1).replace(/[\uD800-\uDBFF]$/,'')+'…';
      continue;
    }
    out+=line;
  }
  return out;
}

export function currentProgress(items, fallback = '') {
  const progress = items.filter(item => item.status === 'active' && item.kind === 'progress');
  return progress.length ? progress.at(-1).content : fallback;
}

export function buildMemoryContext({ progress = '', items = [] }) {
  return {
    progress,
    items: items
      .filter(item => item.status === 'active')
      .map(item => ({
        kind: item.kind,
        content: item.content,
        ...(item.evidence ? { evidence: item.evidence } : {}),
        edited_by: item.edited_by,
      })),
  };
}

/**
 * Validate model operations against the actual user message and active items,
 * producing concrete insert/update/supersede actions for the database layer.
 */
export function planMemoryOperations({ operations = [], items = [], userMessage, sourceMessageId }) {
  const active = new Map(items.filter(item => item.status === 'active').map(item => [item.id, { ...item }]));
  const superseded = new Set();
  const actions = [];
  let progressPlaceholder = null;

  for (const raw of operations) {
    if (!raw || typeof raw !== 'object') throw failure('Invalid memory operation.');
    const operation = operationSchema.parse(raw);
    if (operation.op === 'NOOP') continue;
    const targetId = operation.target_id || operation.targetId;
    const suppliedSourceId = operation.source_message_id ?? operation.sourceMessageId;
    if (suppliedSourceId !== undefined && String(suppliedSourceId) !== String(sourceMessageId)) {
      throw failure('Memory source message does not match the user message.');
    }
    const kind = operation.kind;
    const content = operation.content?.trim();
    const evidence = operation.evidence?.trim();
    if (!kind || !MEMORY_KINDS.includes(kind)) throw failure('Memory operation kind is invalid.');
    if (!content || content.length > MAX_MEMORY_CONTENT) throw failure('Memory item content is invalid.');
    if (!evidence || evidence.length > MAX_MEMORY_EVIDENCE || !evidenceTraceable(evidence, userMessage)) {
      throw failure('Memory evidence must quote the user message.');
    }

    const requireTarget = () => {
      if (!targetId) throw failure('Memory operation requires a target item.');
      const target = active.get(targetId);
      if (!target || superseded.has(targetId)) throw failure('Memory target item is not active.');
      if(target.kind==='progress'&&kind!=='progress')throw failure('Progress items require progress operations.');
      if (target.edited_by === 'user') throw failure('User-edited memory cannot be overwritten by extraction.');
      return target;
    };

    if (kind === 'progress') {
      if (progressPlaceholder) throw failure('Multiple progress updates in one extraction are not supported.');
      let target = null;
      if (operation.op === 'UPDATE' || operation.op === 'SUPERSEDE') {
        target = requireTarget();
        if (target.kind !== 'progress') throw failure('Progress operations must target a progress item.');
      }
      const existingProgress = [...active.values()].find(item => item.kind === 'progress' && !superseded.has(item.id) && item.id !== target?.id);
      if(existingProgress?.edited_by==='user')throw failure('User-edited progress cannot be overwritten by extraction.');
      if (!target && existingProgress) {
        target = existingProgress;
      }
      if (target) {
        superseded.add(target.id);
        actions.push({ type: 'supersede', target_id: target.id, kind, content, evidence, source_message_id: sourceMessageId });
      } else {
        actions.push({ type: 'insert', kind, content, evidence, source_message_id: sourceMessageId });
      }
      progressPlaceholder = true;
      continue;
    }

    if (operation.op === 'ADD') {
      actions.push({ type: 'insert', kind, content, evidence, source_message_id: sourceMessageId });
    } else if (operation.op === 'UPDATE') {
      const target = requireTarget();
      active.set(target.id, { ...target, kind, content, evidence });
      actions.push({ type: 'update', target_id: target.id, kind, content, evidence, source_message_id: sourceMessageId });
    } else if (operation.op === 'SUPERSEDE') {
      const target = requireTarget();
      superseded.add(target.id);
      actions.push({ type: 'supersede', target_id: target.id, kind, content, evidence, source_message_id: sourceMessageId });
    }
  }
  return actions;
}

async function lockPlayerGame(sql, playerId, gameId) {
  const row = (await sql('SELECT LEFT(memory,12000) AS memory,progress,memory_revision,memory_reset_message_id FROM player_games WHERE player_id=$1 AND game_id=$2 FOR UPDATE', [playerId, gameId])).rows[0];
  if (!row) throw failure('Game not found', 404);
  return row;
}

// The full history is stored, but no summary or mutation loads it.
const ITEM_FIELDS="id,kind,content,status,source_message_id::text AS source_message_id,evidence,edited_by,to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') AS created_at,updated_at,superseded_by";
async function progressItem(sql,playerId,gameId){
  return (await sql(`SELECT ${ITEM_FIELDS} FROM memory_items WHERE player_id=$1 AND game_id=$2 AND status='active' AND kind='progress' ORDER BY (edited_by='user') DESC,memory_items.created_at DESC,id DESC LIMIT 1`,[playerId,gameId])).rows[0];
}
async function commitSummary(sql, playerId, gameId) {
  const progress=await progressItem(sql,playerId,gameId);
  const {rows}=await sql("SELECT kind,content,status FROM memory_items WHERE player_id=$1 AND game_id=$2 AND status='active' AND kind<>'progress' ORDER BY (edited_by='user') DESC,updated_at DESC,id LIMIT "+SUMMARY_ITEMS,[playerId,gameId]);
  const memory=renderMemorySummary(progress?[progress,...rows]:rows);
  const updated = await sql('UPDATE player_games SET memory=$1,progress=$2,memory_revision=memory_revision+1 WHERE player_id=$3 AND game_id=$4 RETURNING memory,progress,memory_revision,memory_reset_message_id', [memory,progress?.content||'',playerId,gameId]);
  return updated.rows[0];
}

async function insertItem(sql, playerId, gameId, item, editedBy) {
  const id = randomUUID();
  await sql(
    'INSERT INTO memory_items(id,player_id,game_id,kind,content,status,source_message_id,evidence,edited_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [id, playerId, gameId, item.kind, item.content, 'active', item.source_message_id || null, item.evidence || null, editedBy]
  );
  return id;
}

async function applyActions(sql, playerId, gameId, actions, editedBy) {
  for (const action of actions) {
    if (action.type === 'insert') {
      await insertItem(sql, playerId, gameId, action, editedBy);
    } else if (action.type === 'update') {
      const result = await sql(
        "UPDATE memory_items SET kind=$1,content=$2,evidence=$3,source_message_id=$4,edited_by=$5,updated_at=now() WHERE id=$6 AND player_id=$7 AND game_id=$8 AND status='active' AND edited_by<>'user'",
        [action.kind, action.content, action.evidence || null, action.source_message_id || null, editedBy, action.target_id, playerId, gameId]
      );
      if (!result.rowCount) throw failure('Memory target item is not active or is user-edited.');
    } else if (action.type === 'supersede') {
      const newId = await insertItem(sql, playerId, gameId, action, editedBy);
      const result = await sql(
        "UPDATE memory_items SET status='superseded',superseded_by=$1,updated_at=now() WHERE id=$2 AND player_id=$3 AND game_id=$4 AND status='active' AND edited_by<>'user'",
        [newId, action.target_id, playerId, gameId]
      );
      if (!result.rowCount) throw failure('Memory target item is not active or is user-edited.');
    }
  }
}

// Immutable creation timestamp + UUID avoids lossy JS Date conversion and
// unstable pagination when records share a timestamp. Revision stamps protect
// clients from mixing pages across edits, supersedes or clears.
function encodeCursor(item){return Buffer.from(item.created_at+'|'+item.id).toString('base64url');}
function decodeCursor(value){
 if(value===null||value===undefined)return null;
 if(typeof value!=='string'||value.length>120||!/^[A-Za-z0-9_-]+$/.test(value))throw failure('Invalid memory cursor');
 const parts=Buffer.from(value,'base64url').toString().split('|'),[timestamp,id]=parts;
 if(parts.length!==2||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(timestamp)||!z.uuid().safeParse(id).success)throw failure('Invalid memory cursor');
 const date=new Date(timestamp);
 if(!Number.isFinite(+date)||date.toISOString().slice(0,19)!==timestamp.slice(0,19))throw failure('Invalid memory cursor');
 return parts;
}
export async function listMemoryItems(playerId,gameId,{status='active',before=null,revision=null}={},sql=query){
 if(!['active','superseded'].includes(status))throw failure('Invalid memory status');
 if(revision!==null&&(!/^\d{1,10}$/.test(revision)||Number(revision)>2147483647))throw failure('Invalid memory revision');
 const cursor=decodeCursor(before),params=[playerId,gameId,status];
 const filter=cursor?(params.push(...cursor),' AND (created_at,id)<($4::timestamptz,$5::uuid)'):'';
 const {rows:[row]}=await sql(`SELECT pg.memory_revision,
  COALESCE((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.created_at DESC,p.id DESC) FROM (
   SELECT ${ITEM_FIELDS} FROM memory_items WHERE player_id=$1 AND game_id=$2 AND status=$3${filter}
   ORDER BY memory_items.created_at DESC,id DESC LIMIT ${MEMORY_PAGE_SIZE+1}
  ) p),'[]'::jsonb) AS items,
  ${status==='active'?`(SELECT to_jsonb(p) FROM (SELECT ${ITEM_FIELDS} FROM memory_items WHERE player_id=$1 AND game_id=$2 AND status='active' AND kind='progress' ORDER BY (edited_by='user') DESC,memory_items.created_at DESC,id DESC LIMIT 1) p)`:'NULL'} AS "progressItem"
  FROM player_games pg WHERE pg.player_id=$1 AND pg.game_id=$2`,params);
 if(!row)throw failure('Game not found',404);
 if(revision!==null&&String(row.memory_revision)!==String(revision))throw failure('Memory changed; refresh the list.',409);
 const items=row.items.slice(0,MEMORY_PAGE_SIZE);
 return {gameId:gameId,status,memory_revision:row.memory_revision,items,progressItem:row.progressItem,nextBefore:row.items.length>MEMORY_PAGE_SIZE?encodeCursor(items.at(-1)):null};
}

// A single statement uses one MVCC snapshot after the user message commit.
// Project just the active context; never fetch superseded history for inference.
export async function loadChatContext(playerId,gameId,question,sql=query,limits=memoryRetrievalLimits()){
 const {rows:[row]}=await sql(`WITH ${MEMORY_CANDIDATES_SQL} SELECT pg.progress,g.scope,g.publication,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('id',h.id::text,'role',h.role,'content',h.content,'ui',h.ui) ORDER BY h.id)
   FROM (SELECT id,role,content,CASE WHEN content='' THEN ui ELSE NULL END AS ui FROM messages
    WHERE player_id=$1 AND game_id=$2 AND id>pg.memory_reset_message_id ORDER BY id DESC LIMIT 20) h),'[]'::jsonb) AS history,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('id',mi.id,'tier',mi.tier,'updated_at',mi.updated_at,'kind',mi.kind,'content',mi.content,'evidence',mi.evidence,'edited_by',mi.edited_by,'status',mi.status) ORDER BY mi.tier,mi.relevance DESC,mi.updated_at DESC,mi.id)
   FROM candidates mi),'[]'::jsonb) AS items,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('url',h.url,'title',h.title) ORDER BY h.created_at,h.id)
   FROM (SELECT id,url,title,created_at FROM knowledge_hubs WHERE game_id=$2 ORDER BY created_at,id LIMIT 10) h),'[]'::jsonb) AS hubs
 FROM player_games pg JOIN games g ON g.id=pg.game_id
 WHERE pg.player_id=$1 AND pg.game_id=$2 AND ${visibleGames}`,[playerId,gameId,memorySearchQuery(question),limits.maxItems,limits.recentItems]);
 if(!row)throw failure('Game not found',404);
 // Use the same local Git snapshot as MCP and the catalog. An empty
 // manifest is authoritative; only a missing manifest or nonpublic game
 // falls back to the scoped SQL links from the context snapshot.
 const hubs=(gitLinksFor(gameId,row,'hub')??row.hubs).slice(0,10).map(({url,title})=>({url,title}));
 const ranked=await hybridMemory({playerId,gameId,question,progress:row.progress,lexical:row.items,sql,limits});
 return {history:row.history.map(({id,role,content,ui})=>({role,content:answerContext(content,ui),...(id?{id}:{})})),mem:boundMemoryContext(buildMemoryContext(ranked),limits),hubs};
}
export async function extractionMemory(playerId,gameId,question,progress,sql=query,limits=memoryRetrievalLimits()){
 const {rows}=await sql(`WITH ${MEMORY_CANDIDATES_SQL}
  SELECT id,kind,content,edited_by,status FROM candidates
  ORDER BY tier,relevance DESC,updated_at DESC,id LIMIT $4`,[playerId,gameId,memorySearchQuery(question),limits.maxItems,limits.recentItems]);
 // Retain only IDs actually exposed to extraction; no hidden ID can be targeted.
 return boundMemoryContext({progress:String(progress||'').slice(0,1000),items:rows.map(({id,kind,content,edited_by,status})=>({id,kind,content,edited_by,status}))},limits);
}

// The caller owns the transaction and locks the job attempt before this write.
export async function applyMemoryExtraction(sql,{ playerId, gameId, expectedRevision, operations, userMessageId, candidateIds=[] }) {
  const old = await lockPlayerGame(sql, playerId, gameId);
  const message = (await sql("SELECT id,content FROM messages WHERE id=$1 AND player_id=$2 AND game_id=$3 AND role='user'", [userMessageId, playerId, gameId])).rows[0];
  if (!message) throw failure('Source user message is missing or out of scope.');
  if (memoryWasReset(old.memory_reset_message_id,message.id))return {saved:false,noop:true,reset:true};
  if (expectedRevision !== undefined && expectedRevision !== null && Number(old.memory_revision) !== Number(expectedRevision)) throw failure('Memory changed during extraction; review or retry.',409);
  const allowed=new Set(candidateIds);
  const targets=[...new Set(operations.map(op=>op.targetId||op.target_id).filter(Boolean))];
  if(targets.some(id=>!allowed.has(id)))throw failure('Memory target was not supplied to extraction.');
  const progress=await progressItem(sql,playerId,gameId);
  const items=targets.length?(await sql(`SELECT ${ITEM_FIELDS} FROM memory_items WHERE player_id=$1 AND game_id=$2 AND status='active' AND id=ANY($3::uuid[])`,[playerId,gameId,targets])).rows:[];
  if(progress&&!items.some(item=>item.id===progress.id))items.unshift(progress);
  const actions = planMemoryOperations({ operations, items, userMessage: message.content, sourceMessageId: message.id });
  if (!actions.length)return { saved: false, noop: true };
  await applyActions(sql, playerId, gameId, actions, 'extractor');
  const summary = await commitSummary(sql, playerId, gameId);
  return { saved: true, summary };
}

export async function addManualMemoryItem(playerId, gameId, { kind, content, evidence = null }) {
  const value = content?.trim(), quote = evidence?.trim() || null;
  if (!MEMORY_KINDS.includes(kind) || !value || value.length > MAX_MEMORY_CONTENT) throw failure('Memory item content is invalid.');
  if (quote && quote.length > MAX_MEMORY_EVIDENCE) throw failure('Memory evidence is too long.');
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const sql = client.query.bind(client);
    const old = await lockPlayerGame(sql, playerId, gameId);
    let actions;
    if (kind === 'progress') {
      const existing = await progressItem(sql,playerId,gameId);
      actions = existing
        ? [{ type: 'supersede', target_id: existing.id, kind, content: value, evidence: quote }]
        : [{ type: 'insert', kind, content: value, evidence: quote }];
    } else actions = [{ type: 'insert', kind, content: value, evidence: quote }];
    // Manual edits may supersede user or extractor items; bypass extraction's user-item guard.
    for (const action of actions) {
      if (action.type === 'supersede') {
        const newId = await insertItem(sql, playerId, gameId, action, 'user');
        await sql("UPDATE memory_items SET status='superseded',superseded_by=$1,updated_at=now() WHERE id=$2 AND player_id=$3 AND game_id=$4 AND status='active'", [newId, action.target_id, playerId, gameId]);
      } else await insertItem(sql, playerId, gameId, action, 'user');
    }
    const summary = await commitSummary(sql, playerId, gameId);
    await client.query('COMMIT');
    return summary;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function editManualMemoryItem(playerId, gameId, itemId, { kind, content }) {
  const value = content?.trim();
  if (!MEMORY_KINDS.includes(kind) || !value || value.length > MAX_MEMORY_CONTENT) throw failure('Memory item content is invalid.');
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const sql = client.query.bind(client);
    const old = await lockPlayerGame(sql, playerId, gameId);
    const target = (await sql("SELECT evidence,source_message_id FROM memory_items WHERE id=$1 AND player_id=$2 AND game_id=$3 AND status='active' FOR UPDATE", [itemId, playerId, gameId])).rows[0];
    if (!target) throw failure('Memory item not found', 404);
    const newId = await insertItem(sql, playerId, gameId, { kind, content: value, evidence: target.evidence, source_message_id: target.source_message_id }, 'user');
    await sql("UPDATE memory_items SET status='superseded',superseded_by=$1,updated_at=now() WHERE id=$2 AND player_id=$3 AND game_id=$4", [newId, itemId, playerId, gameId]);
    if(kind==='progress')await sql("UPDATE memory_items SET status='superseded',superseded_by=$1,updated_at=now() WHERE player_id=$2 AND game_id=$3 AND kind='progress' AND status='active' AND id<>$1",[newId,playerId,gameId]);
    const summary = await commitSummary(sql, playerId, gameId);
    await client.query('COMMIT');
    return summary;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function deleteManualMemoryItem(playerId, gameId, itemId) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const sql = client.query.bind(client);
    const old = await lockPlayerGame(sql, playerId, gameId);
    const updated = await sql("UPDATE memory_items SET status='superseded',updated_at=now() WHERE id=$1 AND player_id=$2 AND game_id=$3 AND status='active'", [itemId, playerId, gameId]);
    if (!updated.rowCount) throw failure('Memory item not found', 404);
    const summary = await commitSummary(sql, playerId, gameId);
    await client.query('COMMIT');
    return summary;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function saveLegacyMemory(playerId, gameId, { progress, memory }) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const sql = client.query.bind(client);
    const old = await lockPlayerGame(sql, playerId, gameId);
    const currentMemory=old.memory;
    if (typeof progress === 'string' && progress.trim() !== old.progress) {
      const value = progress.trim();
      const existing = await progressItem(sql,playerId,gameId);
      if (existing) {
        await sql("UPDATE memory_items SET status='superseded',updated_at=now() WHERE id=$1 AND player_id=$2 AND game_id=$3 AND status='active'", [existing.id, playerId, gameId]);
      }
      if (value) await insertItem(sql, playerId, gameId, { kind: 'progress', content: value }, 'user');
    }
    if (typeof memory === 'string' && memory.trim() !== currentMemory.trim()) {
      const existing = (await sql("SELECT id FROM memory_items WHERE player_id=$1 AND game_id=$2 AND status='active' AND kind='decision' AND edited_by='user' ORDER BY created_at DESC,id DESC LIMIT 1",[playerId,gameId])).rows[0];
      if (existing) await sql("UPDATE memory_items SET status='superseded',updated_at=now() WHERE id=$1 AND player_id=$2 AND game_id=$3 AND status='active'", [existing.id, playerId, gameId]);
      if (memory.trim()) await insertItem(sql, playerId, gameId, { kind: 'decision', content: memory.trim() }, 'user');
    }
    const summary = await commitSummary(sql, playerId, gameId);
    await client.query('COMMIT');
    return summary;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}


export function memoryWasReset(resetMessageId,sourceMessageId){
 return BigInt(sourceMessageId)<=BigInt(resetMessageId||0);
}
// Clear memory, not chat history. Lock against chat lease reservation so a
// concurrent answer cannot reintroduce pre-reset context after the boundary.
export async function clearPlayerMemory(playerId,gameId){
 const client=await db.connect();
 try{
  await client.query('BEGIN');
  const sql=client.query.bind(client);
  await sql('SELECT pg_advisory_xact_lock(1650947134)');
  if((await sql('SELECT 1 FROM active_chat_leases WHERE player_id=$1 AND expires_at>now() LIMIT 1',[playerId])).rowCount)throw failure('Wait for your ongoing reply to finish before clearing memory.',409);
  await lockPlayerGame(sql,playerId,gameId);
  await sql("UPDATE memory_items SET status='superseded',updated_at=now() WHERE player_id=$1 AND game_id=$2 AND status='active'",[playerId,gameId]);
  await sql('UPDATE player_games SET memory_reset_message_id=COALESCE((SELECT max(id) FROM messages WHERE player_id=$1 AND game_id=$2),0) WHERE player_id=$1 AND game_id=$2',[playerId,gameId]);
  const summary=await commitSummary(sql,playerId,gameId);
  await client.query('COMMIT');
  return summary;
 }catch(error){await client.query('ROLLBACK');throw error;}
 finally{client.release();}
}

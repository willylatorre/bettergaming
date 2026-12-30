import {test} from 'node:test';
import assert from 'node:assert/strict';
import {vectorConfig,vectorSchema,vectorLiteral,vectorNearestSQL,fuseMemory,hybridMemory,embed,memoryEmbeddingTick} from '../server/memory-vector.mjs';

const config={enabled:true,model:'provider/model',dimensions:3,minItems:2,dailyCalls:3,dailyChars:1000};
const item=(id,tier=3)=>({id,tier,kind:'goal',content:id,edited_by:tier===1?'user':'extractor',status:'active',updated_at:'2026-01-01'});

test('disabled vector mode and invalid vectors cannot make provider requests',async()=>{
 assert.equal(vectorConfig({MEMORY_VECTOR_ENABLED:'true'}).enabled,false);
 assert.equal(vectorConfig({MEMORY_VECTOR_ENABLED:'false',MEMORY_EMBEDDING_MODEL:'model'}).enabled,false);
 assert.equal(vectorLiteral([0,1,2],3),'[0,1,2]');
 for(const invalid of [[0,0,0],[1,NaN,2],[1,2],[1,'2',3]])assert.throws(()=>vectorLiteral(invalid,3),/Invalid embedding/);
 const fallback=await hybridMemory({playerId:'a',gameId:'b',question:'Fina',progress:'Chapter 3',lexical:[item('p',0),item('f')],config:{...config,enabled:false},sql:()=>{throw Error('SQL must not run')}});
 assert.deepEqual(fallback.items.map(x=>x.id),['p','f']);
});

test('semantic ranks fuse with lexical while progress and manual edits stay ahead',()=>{
 const merged=fuseMemory([item('progress',0),item('manual',1),item('fina'),item('quest')],[item('quest'),item('other'),item('fina')],{maxItems:4,maxChars:1000});
 assert.deepEqual(merged.map(x=>x.id),['progress','manual','quest','fina']);
 assert.match(vectorNearestSQL('extensions'),/player_id=\$1 AND game_id=\$2 AND status='active'/);
 assert.match(vectorNearestSQL('extensions'),/embedding_source_updated_at=updated_at/);
 assert.match(vectorNearestSQL('extensions'),/OPERATOR\("extensions"\.<=>\) \$4::"extensions"\.vector/);
});

test('hybrid provider failures and missing schema fall back to scoped lexical context',async t=>{
 const old=process.env.OPENROUTER_API_KEY;process.env.OPENROUTER_API_KEY='mock-key';t.after(()=>{if(old===undefined)delete process.env.OPENROUTER_API_KEY;else process.env.OPENROUTER_API_KEY=old});
 let calls=0;
 const lexical=[item('progress',0),item('fina')];
 const sql=async(query,args)=>{calls++;assert.deepEqual(args,['player','game']);return {rows:[{total:100}]}};
 const params={playerId:'player',gameId:'game',question:'Fina',progress:'Chapter 3',lexical,sql,config,schema:async()=>null};
 assert.deepEqual((await hybridMemory(params)).items.map(x=>x.id),['progress','fina']);assert.equal(calls,0);
 const failed=await hybridMemory({...params,schema:async()=> 'extensions',embedQuery:async()=>{throw Error('provider down')}});
 assert.deepEqual(failed.items.map(x=>x.id),['progress','fina']);assert.equal(calls,1);
 const queries=[];
 const successful=await hybridMemory({...params,schema:async()=> 'extensions',embedQuery:async()=> '[0,1,2]',sql:async(q,args)=>{queries.push([q,args]);return q.includes('count(*)')?{rows:[{total:100}]}:{rows:[item('other')]}}});
 assert.deepEqual(queries[1][1],['player','game',config.model,'[0,1,2]',24]);
 assert.equal(successful.mem,undefined);
 assert.ok(successful.items.some(x=>x.id==='other'));
});

test('embedding reservation caps all provider attempts and records no raw text',async t=>{
 const logs=[];t.mock.method(console,'info',v=>logs.push(v));
 let requested=0;
 let reservations=0;
 const sql=async(statement,args)=>{
  reservations++;
  assert.match(statement,/SELECT .*1,\$1\s+WHERE \$1::int<=\$3::int AND \$2::int>=1/);
  return {rowCount:args[0]>4?0:1};
 };
 const generate=async input=>{requested++;assert.equal(input,'Fina');return {data:[{embedding:[1,0,0]}],usage:{totalTokens:2,cost:0.0001}}};
 assert.equal(await embed('Fina',{sql,config,generate}),'[1,0,0]');
 assert.equal(await embed('Long text',{sql,config,generate}),null);
 assert.equal(await embed('x'.repeat(1001),{sql,config,generate}),null);
 assert.equal(reservations,2);
 assert.equal(requested,1);
 assert.doesNotMatch(logs.join(' '),/Fina|Long text/);
});

test('worker leases a single active item, writes only the exact version and retries without blocking chat',async t=>{
 const old=process.env.OPENROUTER_API_KEY;process.env.OPENROUTER_API_KEY='mock-key';t.after(()=>{if(old===undefined)delete process.env.OPENROUTER_API_KEY;else process.env.OPENROUTER_API_KEY=old});
 const row={id:'id',player_id:'player',game_id:'game',kind:'goal',content:'Fina',source_version:'2026-01-01 10:11:12.123456+00',lease_version:'2026-01-02 10:11:12.654321+00'};
 const calls=[];let rowCount=1;const sql=async(statement,args)=>{calls.push([statement,args]);return statement.includes('RETURNING id,player_id')?{rows:[row]}:{rows:[],rowCount}};
 assert.equal(await memoryEmbeddingTick({sql,config,schema:async()=> 'extensions',embedDocument:async()=> '[0,1,0]'}),'saved');
 assert.match(calls[0][0],/FOR UPDATE SKIP LOCKED/);
 assert.match(calls[0][0],/updated_at::text AS source_version/);
 assert.match(calls[0][0],/embedding_lease_until::text AS lease_version/);
 assert.match(calls[1][0],/status='active' AND updated_at=\$4::timestamptz AND embedding_lease_until=\$5::timestamptz AND embedding_lease_until>now\(\)/);
 assert.deepEqual(calls[1][1],['[0,1,0]',config.model,'id',row.source_version,row.lease_version]);
 calls.length=0;
 assert.equal(await memoryEmbeddingTick({sql,config,schema:async()=> 'extensions',embedDocument:async()=>{throw Error('secret memory: Fina')}}),'retry');
 assert.match(calls[1][0],/embedding_retry_at/);
 assert.doesNotMatch(JSON.stringify(calls),/secret memory/);
 assert.deepEqual(calls[1][1],['id',row.source_version,row.lease_version]);
 assert.match(calls[1][0],/updated_at=\$2::timestamptz AND embedding_lease_until=\$3::timestamptz AND embedding_lease_until>now\(\)/);
 calls.length=0;
 assert.equal(await memoryEmbeddingTick({sql,config,schema:async()=> 'extensions',embedDocument:async()=>null}),'deferred');
 assert.deepEqual(calls[1][1],['id',row.source_version,row.lease_version]);
 rowCount=0;
 for(const embedDocument of [async()=> '[0,1,0]',async()=>null,async()=>{throw Error('provider failed')}])
  assert.equal(await memoryEmbeddingTick({sql,config,schema:async()=> 'extensions',embedDocument}),'stale');
});

test('schema discovery coalesces callers and recovers after transient failure with a cooldown',async()=>{
 let time=0,calls=0;
 const sql=async()=>{if(++calls===1)throw Error('database unavailable');return {rows:[{schema_name:'extensions',column_type:'vector(3)'}]}};
 const options={dimensions:3,now:()=>time};
 assert.deepEqual(await Promise.all([vectorSchema(sql,options),vectorSchema(sql,options)]),[null,null]);
 assert.equal(calls,1);
 time=1000;
 assert.equal(await vectorSchema(sql,options),null);assert.equal(calls,1);
 time=61000;
 assert.deepEqual(await Promise.all([vectorSchema(sql,options),vectorSchema(sql,options)]),['extensions','extensions']);
 assert.equal(calls,2);
 assert.equal(await vectorSchema(sql,{...options,dimensions:4}),null);
 assert.equal(calls,3);
});

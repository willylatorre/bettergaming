import pg from 'pg';
import {warnBackground} from './background.mjs';

// Session locks coordinate independent containers using the same PostgreSQL.
// Use a dedicated connection so holding a lock never exhausts the request pool
// (including installations with DATABASE_POOL_MAX=1).
export const STARTUP_LOCK=738264124;
export const KNOWLEDGE_SYNC_LOCK=738264125;
export async function withDatabaseLock(key,work){
 const client=new pg.Client({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:5000});
 client.on('error',()=>warnBackground('Database advisory lock connection lost'));
 try{
  await client.connect();
  await client.query('SELECT pg_advisory_lock($1::bigint)',[key]);
  return await work(client);
 }finally{
  // Closing the session releases the lock even when work throws.
  await client.end().catch(()=>{});
 }
}

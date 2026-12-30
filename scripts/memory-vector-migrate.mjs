import pg from 'pg';
import {vectorConfig} from '../server/memory-vector.mjs';

const config=vectorConfig();
if(!process.env.DATABASE_URL||!config.enabled)throw Error('Set DATABASE_URL, MEMORY_VECTOR_ENABLED=true and MEMORY_EMBEDDING_MODEL.');
const db=new pg.Client({connectionString:process.env.DATABASE_URL});
await db.connect();
try{
 await db.query('BEGIN');
 // Supabase may have installed vector in its extensions schema already.
 await db.query('CREATE EXTENSION IF NOT EXISTS vector');
 const namespace=(await db.query("SELECT n.nspname FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace WHERE e.extname='vector'")).rows[0]?.nspname;
 if(!namespace)throw Error('pgvector extension unavailable');
 const type='"'+namespace.replaceAll('"','""')+'".vector('+config.dimensions+')';
 await db.query(`ALTER TABLE memory_items ADD COLUMN IF NOT EXISTS embedding ${type}`);
 const fields=(await db.query("SELECT a.attname,format_type(a.atttypid,a.atttypmod) AS type FROM pg_attribute a WHERE a.attrelid='memory_items'::regclass AND a.attname='embedding' AND NOT a.attisdropped")).rows;
 if(!fields[0]?.type.endsWith('('+config.dimensions+')'))throw Error('Existing vector dimensions differ from MEMORY_VECTOR_DIMENSIONS; use a compatible model.');
 await db.query(`ALTER TABLE memory_items ADD COLUMN IF NOT EXISTS embedding_model text, ADD COLUMN IF NOT EXISTS embedding_source_updated_at timestamptz, ADD COLUMN IF NOT EXISTS embedding_lease_until timestamptz, ADD COLUMN IF NOT EXISTS embedding_retry_at timestamptz, ADD COLUMN IF NOT EXISTS embedding_attempts int NOT NULL DEFAULT 0`);
 await db.query('CREATE TABLE IF NOT EXISTS memory_embedding_usage(day date PRIMARY KEY,calls integer NOT NULL,characters integer NOT NULL)');
 await db.query("CREATE INDEX IF NOT EXISTS memory_embedding_pending_idx ON memory_items(updated_at DESC,id) WHERE status='active'");
 await db.query('COMMIT');
 console.info('Memory vector schema ready; restart the app before enabling hybrid retrieval.');
}catch(error){await db.query('ROLLBACK');throw error}finally{await db.end()}

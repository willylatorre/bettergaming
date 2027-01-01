CREATE TABLE IF NOT EXISTS players (
 id uuid PRIMARY KEY, email text UNIQUE NOT NULL, admin boolean NOT NULL DEFAULT false,
 chat_model text, processing_model text
);
ALTER TABLE players DROP COLUMN IF EXISTS encrypted_key;
ALTER TABLE players ADD COLUMN IF NOT EXISTS last_game_id text;
CREATE TABLE IF NOT EXISTS games (
 id text PRIMARY KEY, title text NOT NULL, genre text NOT NULL DEFAULT '', description text NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS documents (
 game_id text NOT NULL REFERENCES games(id), path text NOT NULL, markdown text NOT NULL, revision integer NOT NULL DEFAULT 1,
 updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(game_id,path)
);
CREATE TABLE IF NOT EXISTS player_games (
 player_id uuid NOT NULL REFERENCES players(id), game_id text NOT NULL REFERENCES games(id),
 memory text NOT NULL DEFAULT '', progress text NOT NULL DEFAULT '', memory_revision integer NOT NULL DEFAULT 0,
 PRIMARY KEY(player_id,game_id)
);
ALTER TABLE player_games ADD COLUMN IF NOT EXISTS memory_reset_message_id bigint NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS messages (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, player_id uuid NOT NULL REFERENCES players(id), game_id text NOT NULL REFERENCES games(id),
 role text NOT NULL CHECK(role IN ('user','assistant')), content text NOT NULL, ui jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS memory_items (
 id uuid PRIMARY KEY,
 player_id uuid NOT NULL REFERENCES players(id),
 game_id text NOT NULL REFERENCES games(id),
 kind text NOT NULL CHECK(kind IN ('progress','goal','preference','question_topic','decision')),
 content text NOT NULL CHECK(char_length(content) BETWEEN 1 AND 12000),
 status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','superseded')),
 source_message_id bigint REFERENCES messages(id),
 evidence text CHECK(evidence IS NULL OR char_length(evidence)<=1000),
 edited_by text NOT NULL CHECK(edited_by IN ('extractor','user','migration')),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 superseded_by uuid REFERENCES memory_items(id)
);
CREATE INDEX IF NOT EXISTS memory_items_player_game_status_idx ON memory_items(player_id,game_id,status);
CREATE INDEX IF NOT EXISTS memory_items_page_idx ON memory_items(player_id,game_id,status,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS memory_items_summary_idx ON memory_items(player_id,game_id,(edited_by='user') DESC,updated_at DESC,id) WHERE status='active' AND kind<>'progress';
-- Rebuildable search data; no provider calls or extension needed.
CREATE INDEX IF NOT EXISTS memory_items_active_search_idx ON memory_items USING GIN(to_tsvector('simple'::regconfig,content || ' ' || coalesce(evidence,''))) WHERE status='active';
CREATE INDEX IF NOT EXISTS memory_items_active_recent_idx ON memory_items(player_id,game_id,updated_at DESC,id) WHERE status='active';
-- Preserve legacy summaries as items once; later edits and extraction own the rows.
INSERT INTO memory_items(id,player_id,game_id,kind,content,edited_by)
 SELECT gen_random_uuid(),pg.player_id,pg.game_id,'decision',btrim(pg.memory),'migration'
 FROM player_games pg
 WHERE btrim(pg.memory)<>'' AND NOT EXISTS (SELECT 1 FROM memory_items mi WHERE mi.player_id=pg.player_id AND mi.game_id=pg.game_id)
 ON CONFLICT DO NOTHING;
INSERT INTO memory_items(id,player_id,game_id,kind,content,edited_by)
 SELECT gen_random_uuid(),pg.player_id,pg.game_id,'progress',btrim(pg.progress),'migration'
 FROM player_games pg
 WHERE btrim(pg.progress)<>'' AND NOT EXISTS (SELECT 1 FROM memory_items mi WHERE mi.player_id=pg.player_id AND mi.game_id=pg.game_id AND mi.kind='progress')
 ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS jobs (
 id uuid PRIMARY KEY, player_id uuid NOT NULL REFERENCES players(id), game_id text NOT NULL REFERENCES games(id),
 kind text NOT NULL CHECK(kind IN ('memory','ingestion')), status text NOT NULL DEFAULT 'queued',
 payload jsonb NOT NULL, result jsonb, error text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS jobs_status_idx ON jobs(status,created_at);
CREATE INDEX IF NOT EXISTS messages_player_game_idx ON messages(player_id,game_id,id);
-- Screenshot bytes are deliberately ephemeral. Remove the old persisted
-- payloads; message text, ids, activity and memory remain unchanged.
ALTER TABLE messages DROP COLUMN IF EXISTS images;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS request_id uuid;
-- Keep the originating question and current attempt durable without storing attachments.
ALTER TABLE messages ADD COLUMN IF NOT EXISTS reply_to_message_id bigint REFERENCES messages(id);
ALTER TABLE messages ADD COLUMN IF NOT EXISTS chat_attempt_id uuid;
CREATE UNIQUE INDEX IF NOT EXISTS messages_reply_to_idx ON messages(reply_to_message_id) WHERE reply_to_message_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS messages_request_idx ON messages(player_id,game_id,request_id) WHERE request_id IS NOT NULL;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS activity jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS live_sources jsonb NOT NULL DEFAULT '[]'::jsonb;
CREATE TABLE IF NOT EXISTS knowledge_sources (
 id uuid PRIMARY KEY, game_id text NOT NULL REFERENCES games(id), url text NOT NULL,
 title text NOT NULL, kind text NOT NULL CHECK(kind IN ('web','video','image')), thumbnail text,
 added_by uuid NOT NULL REFERENCES players(id), created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(game_id,url)
);
CREATE TABLE IF NOT EXISTS knowledge_gaps (
 id uuid PRIMARY KEY, player_id uuid NOT NULL REFERENCES players(id), game_id text NOT NULL REFERENCES games(id),
 topic text NOT NULL, question text NOT NULL, reason text NOT NULL,
 status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','resolved','dismissed')),
 occurrences integer NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(player_id,game_id,topic)
);
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='jobs'::regclass AND conname='jobs_kind_check' AND pg_get_constraintdef(oid) NOT LIKE '%gap%') THEN
  ALTER TABLE jobs DROP CONSTRAINT jobs_kind_check;
  ALTER TABLE jobs ADD CONSTRAINT jobs_kind_check CHECK(kind IN ('memory','ingestion','gap'));
 END IF;
END $$;

-- Existing seeded knowledge is community knowledge; new private games are owned.
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='games' AND column_name='scope' AND table_schema=current_schema()) THEN
  ALTER TABLE games ADD COLUMN scope text NOT NULL DEFAULT 'community' CHECK(scope IN ('local','community'));
  ALTER TABLE games ADD COLUMN publication text NOT NULL DEFAULT 'published' CHECK(publication IN ('published','pending','rejected'));
  ALTER TABLE games ADD COLUMN owner_id uuid REFERENCES players(id);
  ALTER TABLE games ADD COLUMN logo text NOT NULL DEFAULT '';
  UPDATE games SET scope='local',owner_id=(SELECT id FROM players WHERE admin ORDER BY email LIMIT 1) WHERE id<>'final-fantasy-resonance' AND EXISTS(SELECT 1 FROM players WHERE admin);
 END IF;
END $$;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES players(id);
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='jobs'::regclass AND conname='jobs_kind_check' AND pg_get_constraintdef(oid) NOT LIKE '%hub%') THEN
  ALTER TABLE jobs DROP CONSTRAINT jobs_kind_check;
  ALTER TABLE jobs ADD CONSTRAINT jobs_kind_check CHECK(kind IN ('memory','ingestion','gap','game','source','hub'));
 END IF;
END $$;
CREATE TABLE IF NOT EXISTS knowledge_hubs (
 id uuid PRIMARY KEY, game_id text NOT NULL REFERENCES games(id), url text NOT NULL, title text NOT NULL,
 added_by uuid REFERENCES players(id), created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(game_id,url)
);
CREATE INDEX IF NOT EXISTS games_owner_idx ON games(owner_id);
CREATE INDEX IF NOT EXISTS jobs_game_status_idx ON jobs(game_id,status);

-- Keep an immutable content snapshot for each document revision. Existing
-- installations start at the current revision: earlier content is not invented.
CREATE TABLE IF NOT EXISTS document_revisions (
 game_id text NOT NULL REFERENCES games(id), path text NOT NULL, revision integer NOT NULL,
 markdown text NOT NULL, created_at timestamptz NOT NULL,
 kind text NOT NULL DEFAULT 'baseline' CHECK(kind IN ('baseline','ingestion','restore')),
 actor_id uuid REFERENCES players(id), contributor_id uuid REFERENCES players(id),
 job_id uuid REFERENCES jobs(id), summary text NOT NULL DEFAULT '',
 provenance jsonb NOT NULL DEFAULT '{}'::jsonb, restored_from integer,
 PRIMARY KEY(game_id,path,revision)
);
INSERT INTO document_revisions(game_id,path,revision,markdown,created_at)
 SELECT game_id,path,revision,markdown,updated_at FROM documents
 ON CONFLICT DO NOTHING;
CREATE OR REPLACE FUNCTION snapshot_document_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
  IF NEW.revision=OLD.revision AND NEW.markdown=OLD.markdown THEN RETURN NEW; END IF;
  IF NEW.revision<>OLD.revision+1 THEN RAISE EXCEPTION 'Document revision must advance by one'; END IF;
 END IF;
 INSERT INTO document_revisions(game_id,path,revision,markdown,created_at)
 VALUES(NEW.game_id,NEW.path,NEW.revision,NEW.markdown,NEW.updated_at);
 RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS document_revision_snapshot ON documents;
CREATE TRIGGER document_revision_snapshot AFTER INSERT OR UPDATE OF markdown,revision ON documents
 FOR EACH ROW EXECUTE FUNCTION snapshot_document_revision();

-- Optional verified catalog metadata; unknown release dates stay NULL.
ALTER TABLE games ADD COLUMN IF NOT EXISTS release_date date;
-- Removed seed hubs must not silently reappear on redeploy.
CREATE TABLE IF NOT EXISTS knowledge_hub_removals (
 game_id text NOT NULL REFERENCES games(id), url text NOT NULL,
 removed_by uuid REFERENCES players(id), removed_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(game_id,url)
);

-- Model-backed jobs have bounded admissions and retry attempts.
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS jobs_player_kind_created_idx ON jobs(player_id,kind,created_at);

CREATE TABLE IF NOT EXISTS transcription_requests (
 id uuid PRIMARY KEY, player_id uuid NOT NULL REFERENCES players(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 finished_at timestamptz
);
ALTER TABLE transcription_requests ADD COLUMN IF NOT EXISTS purpose text NOT NULL DEFAULT 'source';
CREATE INDEX IF NOT EXISTS transcription_player_created_idx ON transcription_requests(player_id,created_at);

-- Explicit coverage of original community guide prose. Null indicates no
-- blanket assertion about that revision's rights (older licensed portions
-- retain their existing licenses).
ALTER TABLE documents ADD COLUMN IF NOT EXISTS license text CHECK(license IS NULL OR license='CC-BY-SA-4.0');
ALTER TABLE document_revisions ADD COLUMN IF NOT EXISTS license text CHECK(license IS NULL OR license='CC-BY-SA-4.0');
CREATE OR REPLACE FUNCTION snapshot_document_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
  IF NEW.revision=OLD.revision AND NEW.markdown=OLD.markdown THEN RETURN NEW; END IF;
  IF NEW.revision<>OLD.revision+1 THEN RAISE EXCEPTION 'Document revision must advance by one'; END IF;
 END IF;
 INSERT INTO document_revisions(game_id,path,revision,markdown,created_at,license)
 VALUES(NEW.game_id,NEW.path,NEW.revision,NEW.markdown,NEW.updated_at,NEW.license);
 RETURN NEW;
END;
$$;

-- Hosted access state is independent from admin roles. A null message_limit
-- means unlimited; the current hosted trial has the same access as paid users.
CREATE TABLE IF NOT EXISTS entitlements (
 player_id uuid PRIMARY KEY REFERENCES players(id),
 plan text NOT NULL DEFAULT 'trial' CHECK(plan IN ('trial','paid','complimentary')),
 status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','expired','revoked')),
 message_limit integer CHECK(message_limit IS NULL OR message_limit >= 0),
 messages_used integer NOT NULL DEFAULT 0 CHECK(messages_used >= 0),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS chat_usage (
 id uuid PRIMARY KEY,
 player_id uuid NOT NULL REFERENCES players(id),
 game_id text NOT NULL REFERENCES games(id),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_usage_player_created_idx ON chat_usage(player_id,created_at);
INSERT INTO entitlements(player_id,plan)
 SELECT id,CASE WHEN admin THEN 'complimentary' ELSE 'trial' END FROM players
 ON CONFLICT(player_id) DO NOTHING;

-- Read-only knowledge API keys. Only a SHA-256 digest and display prefix are stored.
CREATE TABLE IF NOT EXISTS api_keys (
 id uuid PRIMARY KEY,
 player_id uuid NOT NULL REFERENCES players(id),
 name text NOT NULL,
 key_hash text NOT NULL UNIQUE,
 prefix text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 last_used_at timestamptz,
 revoked_at timestamptz
);
CREATE INDEX IF NOT EXISTS api_keys_player_idx ON api_keys(player_id);

-- Scale indexes for large game catalogs and GIN full-text candidate filtering.
CREATE INDEX IF NOT EXISTS games_catalog_title_idx ON games(title) WHERE scope='community' AND publication='published';
CREATE INDEX IF NOT EXISTS games_owner_title_idx ON games(owner_id,title) WHERE owner_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS games_search_idx ON games USING GIN (to_tsvector('simple',title||' '||id));
CREATE INDEX IF NOT EXISTS knowledge_sources_search_idx ON knowledge_sources USING GIN (to_tsvector('simple',title||' '||url));
CREATE INDEX IF NOT EXISTS knowledge_sources_game_created_idx ON knowledge_sources(game_id,created_at DESC);
CREATE INDEX IF NOT EXISTS knowledge_hubs_game_created_idx ON knowledge_hubs(game_id,created_at);

-- Visitor contributions live in their own proposal table and never modify
-- published documents directly. Only signed-in players may submit or vote.
ALTER TABLE players ADD COLUMN IF NOT EXISTS username text;
ALTER TABLE players ADD COLUMN IF NOT EXISTS auth_user_id text;
CREATE TABLE IF NOT EXISTS knowledge_proposals (
 id uuid PRIMARY KEY,
 game_id text NOT NULL REFERENCES games(id),
 path text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('edit','note','report')),
 base_revision integer NOT NULL DEFAULT 0,
 summary text NOT NULL DEFAULT '',
 body_markdown text,
 note_text text,
 quoted_text text,
 report_reason text CHECK(report_reason IS NULL OR report_reason IN ('inaccurate','outdated','unverified','broken_source','other')),
 source_url text NOT NULL DEFAULT '',
 author_player_id uuid NOT NULL REFERENCES players(id),
 license_granted boolean NOT NULL DEFAULT false,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','withdrawn','stale','changes_requested')),
 ai_assessment jsonb,
 reviewed_by uuid REFERENCES players(id),
 reviewed_at timestamptz,
 merged_revision integer,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE knowledge_proposals ADD COLUMN IF NOT EXISTS review_reason text NOT NULL DEFAULT '';
ALTER TABLE knowledge_proposals ADD COLUMN IF NOT EXISTS revision_of uuid REFERENCES knowledge_proposals(id);
CREATE UNIQUE INDEX IF NOT EXISTS knowledge_proposals_revision_of_idx ON knowledge_proposals(revision_of) WHERE revision_of IS NOT NULL;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='knowledge_proposals'::regclass AND conname='knowledge_proposals_status_check' AND pg_get_constraintdef(oid) NOT LIKE '%changes_requested%') THEN
  ALTER TABLE knowledge_proposals DROP CONSTRAINT knowledge_proposals_status_check;
  ALTER TABLE knowledge_proposals ADD CONSTRAINT knowledge_proposals_status_check CHECK(status IN ('pending','approved','rejected','withdrawn','stale','changes_requested'));
 END IF;
END $$;
CREATE TABLE IF NOT EXISTS knowledge_proposal_comments (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 proposal_id uuid NOT NULL REFERENCES knowledge_proposals(id) ON DELETE CASCADE,
 player_id uuid NOT NULL REFERENCES players(id),
 message text NOT NULL CHECK(char_length(message) BETWEEN 1 AND 2000),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS knowledge_proposal_comments_thread_idx ON knowledge_proposal_comments(proposal_id,id DESC);

CREATE INDEX IF NOT EXISTS knowledge_proposals_game_status_idx ON knowledge_proposals(game_id,status,created_at DESC);
CREATE INDEX IF NOT EXISTS knowledge_proposals_author_created_idx ON knowledge_proposals(author_player_id,created_at DESC);
CREATE TABLE IF NOT EXISTS knowledge_proposal_votes (
 proposal_id uuid NOT NULL REFERENCES knowledge_proposals(id) ON DELETE CASCADE,
 player_id uuid NOT NULL REFERENCES players(id),
 value integer NOT NULL CHECK(value IN (-1,1)),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(proposal_id,player_id)
);
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='jobs'::regclass AND conname='jobs_kind_check' AND pg_get_constraintdef(oid) NOT LIKE '%proposal%') THEN
  ALTER TABLE jobs DROP CONSTRAINT jobs_kind_check;
  ALTER TABLE jobs ADD CONSTRAINT jobs_kind_check CHECK(kind IN ('memory','ingestion','gap','game','source','hub','proposal'));
 END IF;
END $$;

-- Replica-safe fixed windows and admission leases. Subjects use keyed hashes,
-- not raw addresses, API keys or account identifiers.
CREATE TABLE IF NOT EXISTS http_rate_windows (
 bucket text NOT NULL, subject text NOT NULL, window_start timestamptz NOT NULL,
 hits integer NOT NULL CHECK(hits>0),
 PRIMARY KEY(bucket,subject,window_start)
);
CREATE INDEX IF NOT EXISTS http_rate_windows_expiry_idx ON http_rate_windows(window_start);
CREATE TABLE IF NOT EXISTS active_chat_leases (
 id uuid PRIMARY KEY, player_id uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
 expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS active_chat_leases_expiry_idx ON active_chat_leases(expires_at);

-- Chat completion is committed together with its durable, DB-only follow-up.
CREATE TABLE IF NOT EXISTS chat_outbox (
 message_id bigint PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
 user_message_id bigint NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
 player_id uuid NOT NULL REFERENCES players(id),
 game_id text NOT NULL REFERENCES games(id),
 evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
 live_evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
 attempts integer NOT NULL DEFAULT 0,
 status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','failed')),
 next_attempt_at timestamptz NOT NULL DEFAULT now(),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_outbox_ready_idx ON chat_outbox(next_attempt_at,message_id) WHERE status='queued';
CREATE INDEX IF NOT EXISTS chat_outbox_player_game_idx ON chat_outbox(player_id,game_id) WHERE status='queued';

-- Indexed evidence sections are replaced in the same transaction as document edits.
ALTER TABLE games ADD COLUMN IF NOT EXISTS knowledge_revision bigint NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS document_sections (
 game_id text NOT NULL, path text NOT NULL, revision integer NOT NULL,
 section_index integer NOT NULL, heading text NOT NULL, markdown text NOT NULL,
 start_line integer NOT NULL, end_line integer NOT NULL,
 section_sources jsonb NOT NULL, document_sources jsonb NOT NULL,
 search_vector tsvector GENERATED ALWAYS AS (
  setweight(to_tsvector('simple'::regconfig,heading),'A') ||
  setweight(to_tsvector('simple'::regconfig,markdown),'B') ||
  setweight(to_tsvector('simple'::regconfig,path),'C')
 ) STORED,
 PRIMARY KEY(game_id,path,section_index),
 FOREIGN KEY(game_id,path) REFERENCES documents(game_id,path) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS document_sections_search_idx ON document_sections USING GIN(search_vector);
DROP INDEX IF EXISTS documents_search_idx;
CREATE OR REPLACE FUNCTION bump_knowledge_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE games SET knowledge_revision=knowledge_revision+1 WHERE id=CASE WHEN TG_OP='DELETE' THEN OLD.game_id ELSE NEW.game_id END;
 RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS document_knowledge_revision ON documents;
CREATE TRIGGER document_knowledge_revision AFTER INSERT OR UPDATE OF markdown,revision,license OR DELETE ON documents
 FOR EACH ROW EXECUTE FUNCTION bump_knowledge_revision();

-- Staging only: public community Markdown lives in the knowledge Git repo.
CREATE TABLE IF NOT EXISTS community_publications (
 id uuid PRIMARY KEY,
 kind text NOT NULL CHECK(kind IN ('proposal','job','game','restore')),
 game_id text NOT NULL REFERENCES games(id),
 path text NOT NULL,
 base_hash text,
 markdown text,
 reviewer_id uuid NOT NULL REFERENCES players(id),
 status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','retry','synced','conflict','error')),
 pr_number integer,
 head_sha text,
 merge_started boolean NOT NULL DEFAULT false,
 attempts integer NOT NULL DEFAULT 0,
 next_attempt_at timestamptz NOT NULL DEFAULT now(),
 error text
);
CREATE INDEX IF NOT EXISTS community_publications_due_idx ON community_publications(next_attempt_at) WHERE status IN ('queued','retry');
ALTER TABLE knowledge_proposals ADD COLUMN IF NOT EXISTS git_base_markdown text;

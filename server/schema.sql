CREATE TABLE IF NOT EXISTS players (
 id uuid PRIMARY KEY, email text UNIQUE NOT NULL, admin boolean NOT NULL DEFAULT false,
 encrypted_key text, chat_model text, processing_model text
);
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
CREATE TABLE IF NOT EXISTS messages (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, player_id uuid NOT NULL REFERENCES players(id), game_id text NOT NULL REFERENCES games(id),
 role text NOT NULL CHECK(role IN ('user','assistant')), content text NOT NULL, ui jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS jobs (
 id uuid PRIMARY KEY, player_id uuid NOT NULL REFERENCES players(id), game_id text NOT NULL REFERENCES games(id),
 kind text NOT NULL CHECK(kind IN ('memory','ingestion')), status text NOT NULL DEFAULT 'queued',
 payload jsonb NOT NULL, result jsonb, error text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS jobs_status_idx ON jobs(status,created_at);
CREATE INDEX IF NOT EXISTS messages_player_game_idx ON messages(player_id,game_id,id);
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

-- Manth initial schema. Public graph facts are reusable; runs, requirements and decisions are private to the local project.
CREATE TABLE IF NOT EXISTS schema_migrations (id text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS repositories (
  id bigint PRIMARY KEY,                -- stable GitHub repository ID
  full_name text NOT NULL,
  data jsonb NOT NULL,                  -- validated Repository contract
  observed_at timestamptz NOT NULL,
  source text NOT NULL                  -- fixture | live
);
CREATE INDEX IF NOT EXISTS repositories_full_name ON repositories (lower(full_name));

CREATE TABLE IF NOT EXISTS developers (
  id bigint PRIMARY KEY,
  login text NOT NULL,
  observed_at timestamptz NOT NULL,
  source text NOT NULL
);

CREATE TABLE IF NOT EXISTS edges (
  id text PRIMARY KEY,
  kind text NOT NULL,
  from_ref text NOT NULL,
  to_ref text NOT NULL,
  status text NOT NULL CHECK (status IN ('observed','inferred')),
  source_locator text NOT NULL,
  source_revision text,
  observed_at timestamptz NOT NULL,
  evidence_id text,
  source text NOT NULL,
  UNIQUE (kind, from_ref, to_ref)
);

CREATE TABLE IF NOT EXISTS evidence (
  id text PRIMARY KEY,
  run_id text,
  data jsonb NOT NULL,
  verified boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS evidence_run ON evidence (run_id);

CREATE TABLE IF NOT EXISTS runs (
  id text PRIMARY KEY,
  idempotency_key text UNIQUE,
  idea text NOT NULL,
  constraints jsonb NOT NULL,
  mode text NOT NULL,
  status text NOT NULL,
  strategy text NOT NULL,
  error text,
  usage jsonb NOT NULL,
  outcome jsonb,
  cancel_requested boolean NOT NULL DEFAULT false,
  claimed_by text,
  attempts int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS run_events (
  run_id text NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  seq int NOT NULL,
  data jsonb NOT NULL,
  PRIMARY KEY (run_id, seq)
);

CREATE TABLE IF NOT EXISTS requirements (
  id text PRIMARY KEY,
  run_id text NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  position int NOT NULL,
  data jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS recommendations (
  id text PRIMARY KEY,
  run_id text NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  data jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS recommendations_run ON recommendations (run_id);

CREATE TABLE IF NOT EXISTS provider_cache (
  key text PRIMARY KEY,
  body jsonb NOT NULL,
  fetched_at timestamptz NOT NULL
);

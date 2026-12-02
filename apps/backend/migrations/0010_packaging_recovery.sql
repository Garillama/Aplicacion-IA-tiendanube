CREATE TABLE IF NOT EXISTS recovery_imports (
  id uuid PRIMARY KEY,
  bundle_hash text NOT NULL UNIQUE CHECK (bundle_hash ~ '^[0-9a-f]{64}$'),
  schema_version integer NOT NULL CHECK (schema_version = 2),
  status text NOT NULL CHECK (status IN ('applied', 'rolled_back')),
  summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  rolled_back_at timestamptz
);

CREATE TABLE IF NOT EXISTS recovery_project_selections (
  id uuid PRIMARY KEY,
  import_id uuid NOT NULL REFERENCES recovery_imports(id) ON DELETE CASCADE,
  name text NOT NULL,
  remote_origin text,
  push_policy text NOT NULL CHECK (push_policy IN ('always', 'manual')),
  status text NOT NULL CHECK (status IN ('pending', 'resolved')),
  project_id uuid REFERENCES projects(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  CHECK ((status = 'pending' AND project_id IS NULL AND resolved_at IS NULL) OR
         (status = 'resolved' AND project_id IS NOT NULL AND resolved_at IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS recovery_project_selections_import_idx
  ON recovery_project_selections(import_id, status, created_at);

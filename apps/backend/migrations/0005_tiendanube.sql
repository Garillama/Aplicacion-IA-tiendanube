ALTER TABLE connections DROP CONSTRAINT IF EXISTS connections_status_check;
ALTER TABLE connections ADD CONSTRAINT connections_status_check
  CHECK (status IN ('disconnected', 'configured', 'connected', 'error'));

CREATE TABLE IF NOT EXISTS tiendanube_sync_runs (
  id uuid PRIMARY KEY,
  connection_id uuid NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  resource text NOT NULL CHECK (resource IN ('products', 'categories', 'customers', 'orders', 'pages')),
  status text NOT NULL CHECK (status IN ('queued', 'running', 'completed', 'failed', 'cancelled')),
  filters jsonb NOT NULL DEFAULT '{}'::jsonb,
  max_pages integer NOT NULL DEFAULT 10 CHECK (max_pages BETWEEN 1 AND 1000),
  item_count integer NOT NULL DEFAULT 0 CHECK (item_count >= 0),
  page_count integer NOT NULL DEFAULT 0 CHECK (page_count >= 0),
  checkpoint jsonb,
  rate_limit jsonb,
  cancellation_requested boolean NOT NULL DEFAULT false,
  error jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tiendanube_project_links (
  connection_id uuid PRIMARY KEY REFERENCES connections(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tiendanube_change_proposals (
  id uuid PRIMARY KEY,
  connection_id uuid NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  resource text NOT NULL CHECK (resource IN ('products', 'categories', 'pages')),
  operation text NOT NULL CHECK (operation IN ('create', 'update', 'delete')),
  resource_id text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL CHECK (status IN ('review', 'approved', 'executing', 'completed', 'rejected', 'failed')),
  review_hash text NOT NULL CHECK (review_hash ~ '^[0-9a-f]{64}$'),
  approved_hash text,
  result jsonb,
  error jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  approved_at timestamptz,
  executed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (operation = 'create' AND resource_id IS NULL) OR
    (operation IN ('update', 'delete') AND resource_id ~ '^[1-9][0-9]*$')
  )
);

CREATE TABLE IF NOT EXISTS tiendanube_oauth_states (
  id uuid PRIMARY KEY,
  connection_id uuid NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  state_hash text NOT NULL UNIQUE CHECK (state_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS tiendanube_sync_runs_connection_idx
  ON tiendanube_sync_runs(connection_id, created_at DESC);
CREATE INDEX IF NOT EXISTS tiendanube_proposals_connection_idx
  ON tiendanube_change_proposals(connection_id, created_at DESC);
CREATE INDEX IF NOT EXISTS tiendanube_oauth_states_expiry_idx
  ON tiendanube_oauth_states(expires_at) WHERE consumed_at IS NULL;

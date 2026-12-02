CREATE TABLE IF NOT EXISTS figma_oauth_states (
  id uuid PRIMARY KEY,
  connection_id uuid NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  state_hash text NOT NULL UNIQUE CHECK (state_hash ~ '^[0-9a-f]{64}$'),
  encrypted_verifier text NOT NULL,
  redirect_uri text NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS figma_inspections (
  id uuid PRIMARY KEY,
  connection_id uuid NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  source_url text NOT NULL,
  file_key text NOT NULL CHECK (file_key ~ '^[A-Za-z0-9_-]{10,128}$'),
  node_id text,
  status text NOT NULL CHECK (status IN ('review', 'approved', 'rejected', 'failed')),
  file_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  design_context jsonb NOT NULL DEFAULT '{}'::jsonb,
  proposal jsonb NOT NULL DEFAULT '{}'::jsonb,
  review_hash text NOT NULL CHECK (review_hash ~ '^[0-9a-f]{64}$'),
  approved_hash text CHECK (approved_hash IS NULL OR approved_hash ~ '^[0-9a-f]{64}$'),
  error jsonb,
  observed_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  approved_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (node_id IS NULL OR node_id ~ '^[0-9]+(:[0-9]+)+$'),
  CHECK (status <> 'approved' OR (approved_hash = review_hash AND approved_at IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS figma_oauth_states_expiry_idx
  ON figma_oauth_states(expires_at) WHERE consumed_at IS NULL;
CREATE INDEX IF NOT EXISTS figma_inspections_connection_idx
  ON figma_inspections(connection_id, created_at DESC);

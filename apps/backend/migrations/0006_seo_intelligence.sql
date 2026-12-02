CREATE TABLE IF NOT EXISTS seo_audits (
  id uuid PRIMARY KEY,
  tiendanube_connection_id uuid REFERENCES connections(id) ON DELETE SET NULL,
  search_console_connection_id uuid REFERENCES connections(id) ON DELETE SET NULL,
  base_url text NOT NULL,
  status text NOT NULL CHECK (status IN ('running', 'completed', 'failed')),
  summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  error jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS seo_url_records (
  id uuid PRIMARY KEY,
  audit_id uuid NOT NULL REFERENCES seo_audits(id) ON DELETE CASCADE,
  url text NOT NULL,
  page_type text NOT NULL CHECK (page_type IN ('home', 'product', 'category', 'page', 'search', 'filter', 'pagination', 'variant', 'unknown')),
  sources jsonb NOT NULL DEFAULT '[]'::jsonb,
  recommendation text NOT NULL CHECK (recommendation IN ('indexar', 'no_indexar', 'corregir', 'revisar')),
  certainty text NOT NULL CHECK (certainty IN ('verified_by_tool', 'code_hypothesis', 'requires_external_verification')),
  reasons jsonb NOT NULL DEFAULT '[]'::jsonb,
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (audit_id, url)
);

CREATE TABLE IF NOT EXISTS search_console_oauth_states (
  id uuid PRIMARY KEY,
  connection_id uuid NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  state_hash text NOT NULL UNIQUE CHECK (state_hash ~ '^[0-9a-f]{64}$'),
  encrypted_verifier text NOT NULL,
  redirect_uri text NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS seo_external_evidence (
  id uuid PRIMARY KEY,
  audit_id uuid REFERENCES seo_audits(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('google-search-console', 'ubersuggest')),
  evidence_type text NOT NULL,
  subject text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  observed_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS seo_url_records_audit_idx ON seo_url_records(audit_id, recommendation);
CREATE INDEX IF NOT EXISTS search_console_oauth_expiry_idx
  ON search_console_oauth_states(expires_at) WHERE consumed_at IS NULL;
CREATE INDEX IF NOT EXISTS seo_external_evidence_audit_idx
  ON seo_external_evidence(audit_id, provider, observed_at DESC);

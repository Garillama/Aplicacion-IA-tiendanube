CREATE TABLE IF NOT EXISTS quality_audits (
  id uuid PRIMARY KEY,
  target_url text NOT NULL,
  target_fingerprint text NOT NULL CHECK (target_fingerprint ~ '^[0-9a-f]{64}$'),
  status text NOT NULL CHECK (status IN ('completed', 'failed')),
  profile jsonb NOT NULL,
  metrics jsonb NOT NULL DEFAULT '[]'::jsonb,
  network_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  accessibility_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  responsive_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  findings jsonb NOT NULL DEFAULT '[]'::jsonb,
  evidence_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  observed_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS quality_comparisons (
  id uuid PRIMARY KEY,
  before_audit_id uuid NOT NULL REFERENCES quality_audits(id) ON DELETE CASCADE,
  after_audit_id uuid NOT NULL REFERENCES quality_audits(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('comparable', 'incompatible')),
  result jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (before_audit_id <> after_audit_id),
  UNIQUE (before_audit_id, after_audit_id)
);

CREATE INDEX IF NOT EXISTS quality_audits_target_idx ON quality_audits(target_fingerprint, created_at DESC);
CREATE INDEX IF NOT EXISTS quality_comparisons_before_idx ON quality_comparisons(before_audit_id, created_at DESC);
CREATE INDEX IF NOT EXISTS quality_comparisons_after_idx ON quality_comparisons(after_audit_id, created_at DESC);

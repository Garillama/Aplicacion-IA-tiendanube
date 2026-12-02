CREATE TABLE IF NOT EXISTS workspaces (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  status text NOT NULL CHECK (status IN (
    'prepared', 'active', 'review', 'approved', 'committed', 'pushed',
    'rejected', 'failed', 'cleaned'
  )),
  branch_name text NOT NULL UNIQUE,
  base_sha text NOT NULL,
  allowed_paths jsonb NOT NULL,
  push_policy text NOT NULL CHECK (push_policy IN ('always', 'manual')),
  review_hash text,
  approved_hash text,
  commit_sha text,
  push_error jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  approved_at timestamptz,
  committed_at timestamptz,
  pushed_at timestamptz,
  cleaned_at timestamptz
);

CREATE INDEX IF NOT EXISTS workspaces_project_id_idx ON workspaces(project_id, created_at DESC);


CREATE TABLE IF NOT EXISTS schema_migrations (
  version text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS device_state (
  id text PRIMARY KEY CHECK (id = 'local'),
  device_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO device_state (id, device_id)
VALUES ('local', gen_random_uuid())
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS connections (
  id uuid PRIMARY KEY,
  provider text NOT NULL,
  label text NOT NULL,
  status text NOT NULL CHECK (status IN ('disconnected', 'configured', 'error')),
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  encrypted_secrets text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tasks (
  id uuid PRIMARY KEY,
  agent_id text NOT NULL,
  status text NOT NULL CHECK (status IN ('queued', 'running', 'completed', 'failed', 'cancelled')),
  input jsonb NOT NULL DEFAULT '{}'::jsonb,
  output jsonb,
  error jsonb,
  timeout_ms integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz
);

CREATE TABLE IF NOT EXISTS task_events (
  id bigserial PRIMARY KEY,
  task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS reports (
  id uuid PRIMARY KEY,
  task_id uuid REFERENCES tasks(id) ON DELETE SET NULL,
  report_type text NOT NULL,
  title text NOT NULL,
  summary text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  artifact_path text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS task_events_task_id_idx ON task_events(task_id, created_at);
CREATE INDEX IF NOT EXISTS reports_task_id_idx ON reports(task_id);


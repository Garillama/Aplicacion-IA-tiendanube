CREATE TABLE IF NOT EXISTS provider_profiles (
  id uuid PRIMARY KEY,
  provider text NOT NULL CHECK (provider IN ('mock', 'openai')),
  label text NOT NULL,
  model text NOT NULL,
  connection_id uuid REFERENCES connections(id) ON DELETE RESTRICT,
  enabled boolean NOT NULL DEFAULT true,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS orchestration_runs (
  id uuid PRIMARY KEY,
  idempotency_key text NOT NULL UNIQUE,
  objective text NOT NULL,
  status text NOT NULL CHECK (status IN (
    'queued', 'running', 'waiting_approval', 'completed', 'failed', 'cancelled', 'rejected'
  )),
  require_independent_review boolean NOT NULL DEFAULT false,
  max_input_tokens integer NOT NULL CHECK (max_input_tokens > 0),
  max_output_tokens integer NOT NULL CHECK (max_output_tokens > 0),
  used_input_tokens integer NOT NULL DEFAULT 0 CHECK (used_input_tokens >= 0),
  used_output_tokens integer NOT NULL DEFAULT 0 CHECK (used_output_tokens >= 0),
  cancellation_requested boolean NOT NULL DEFAULT false,
  error jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS orchestration_steps (
  id uuid PRIMARY KEY,
  run_id uuid NOT NULL REFERENCES orchestration_runs(id) ON DELETE CASCADE,
  step_key text NOT NULL,
  sequence integer NOT NULL CHECK (sequence >= 0),
  agent_id text NOT NULL,
  provider_profile_id uuid NOT NULL REFERENCES provider_profiles(id) ON DELETE RESTRICT,
  status text NOT NULL CHECK (status IN (
    'pending', 'running', 'waiting_approval', 'completed', 'failed', 'cancelled', 'rejected'
  )),
  dependencies jsonb NOT NULL DEFAULT '[]'::jsonb,
  prompt text NOT NULL,
  tool_names jsonb NOT NULL DEFAULT '[]'::jsonb,
  requires_approval boolean NOT NULL DEFAULT false,
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  max_attempts integer NOT NULL DEFAULT 2 CHECK (max_attempts BETWEEN 1 AND 5),
  timeout_ms integer NOT NULL DEFAULT 600000 CHECK (timeout_ms BETWEEN 1000 AND 600000),
  output jsonb,
  usage jsonb,
  error jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_id, step_key),
  UNIQUE (run_id, sequence)
);

CREATE TABLE IF NOT EXISTS orchestration_events (
  id bigserial PRIMARY KEY,
  run_id uuid NOT NULL REFERENCES orchestration_runs(id) ON DELETE CASCADE,
  step_id uuid REFERENCES orchestration_steps(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS orchestration_steps_run_idx ON orchestration_steps(run_id, sequence);
CREATE INDEX IF NOT EXISTS orchestration_events_run_idx ON orchestration_events(run_id, id);


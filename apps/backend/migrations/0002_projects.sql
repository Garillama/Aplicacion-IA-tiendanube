CREATE TABLE IF NOT EXISTS projects (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  relative_path text NOT NULL UNIQUE,
  remote_origin text,
  push_policy text NOT NULL DEFAULT 'always' CHECK (push_policy IN ('always', 'manual')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);


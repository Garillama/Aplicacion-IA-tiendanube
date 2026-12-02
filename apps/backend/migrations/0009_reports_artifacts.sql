ALTER TABLE reports ADD COLUMN IF NOT EXISTS source_kind text;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS source_id uuid;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'completed';
ALTER TABLE reports ADD COLUMN IF NOT EXISTS schema_version integer NOT NULL DEFAULT 1;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS provenance jsonb NOT NULL DEFAULT '[]'::jsonb;

UPDATE reports
SET source_kind = 'task', source_id = task_id
WHERE source_kind IS NULL AND task_id IS NOT NULL;

ALTER TABLE reports DROP CONSTRAINT IF EXISTS reports_source_kind_check;
ALTER TABLE reports ADD CONSTRAINT reports_source_kind_check CHECK (
  source_kind IS NULL OR source_kind IN (
    'task', 'seo', 'quality', 'workspace', 'orchestration', 'figma', 'tiendanube-change'
  )
);
ALTER TABLE reports DROP CONSTRAINT IF EXISTS reports_status_check;
ALTER TABLE reports ADD CONSTRAINT reports_status_check CHECK (status IN ('completed', 'failed'));
ALTER TABLE reports DROP CONSTRAINT IF EXISTS reports_schema_version_check;
ALTER TABLE reports ADD CONSTRAINT reports_schema_version_check CHECK (schema_version > 0);

CREATE TABLE IF NOT EXISTS report_artifacts (
  id uuid PRIMARY KEY,
  report_id uuid NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  format text NOT NULL CHECK (format IN ('json', 'markdown', 'html')),
  mime_type text NOT NULL,
  relative_path text NOT NULL,
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  byte_size integer NOT NULL CHECK (byte_size >= 0 AND byte_size <= 5000000),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (report_id, format),
  UNIQUE (relative_path)
);

CREATE INDEX IF NOT EXISTS reports_source_idx ON reports(source_kind, source_id, created_at DESC);
CREATE INDEX IF NOT EXISTS report_artifacts_report_idx ON report_artifacts(report_id, format);

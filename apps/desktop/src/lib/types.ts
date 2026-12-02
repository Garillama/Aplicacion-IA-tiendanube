export type UnknownRecord = Record<string, unknown>;

export type Privacy = {
  mode: string;
  publicApi: boolean;
  crossDeviceSync: boolean;
  credentialsExported: boolean;
  reconnectOnNewDevice: boolean;
};

export type Project = {
  id: string;
  name: string;
  localPath: string;
  remoteOrigin: string | null;
  pushPolicy: "always" | "manual";
  updatedAt: string;
};

export type Connection = {
  id: string;
  provider: string;
  label: string;
  status: string;
  has_secrets: boolean;
  updated_at: string;
};

export type Agent = {
  id: string;
  name: string;
  capabilities: string[];
  tools: string[];
};

export type Tool = { id: string; risk: string; approval: string };
export type Connector = { id: string; name: string; auth: string; capabilities: string[] };
export type Catalog = { agents: Agent[]; tools: Tool[]; connectors: Connector[] };

export type Profile = {
  id: string;
  provider: string;
  label: string;
  model: string;
  enabled: boolean;
  connection_id: string | null;
};

export type Run = {
  id: string;
  objective: string;
  status: string;
  require_independent_review: boolean;
  used_input_tokens: number;
  used_output_tokens: number;
  created_at: string;
};

export type Workspace = {
  id: string;
  projectId: string;
  status: string;
  branchName: string;
  reviewHash: string | null;
  approvedHash: string | null;
  updatedAt: string;
};

export type WorkspaceReview = {
  workspaceId: string;
  status: string;
  reviewHash: string;
  storedReviewHash: string | null;
  stale: boolean;
  files: string[];
  filesTruncated: boolean;
  visualDiff: string;
  diffTruncated: boolean;
  redacted: boolean;
};

export type Report = {
  id: string;
  source_kind: string;
  title: string;
  summary: string;
  status: string;
  created_at: string;
};

export type RecoveryImport = {
  id: string;
  status: string;
  schema_version: number;
  summary: UnknownRecord;
  created_at: string;
};

export type ProjectSelection = {
  id: string;
  import_id: string;
  name: string;
  status: string;
  remote_origin: string | null;
};

export type DashboardData = {
  privacy: Privacy | null;
  projects: Project[];
  connections: Connection[];
  catalog: Catalog;
  profiles: Profile[];
  runs: Run[];
  workspaces: Workspace[];
  reports: Report[];
  imports: RecoveryImport[];
  projectSelections: ProjectSelection[];
};

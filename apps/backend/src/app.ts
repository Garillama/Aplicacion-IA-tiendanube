import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import Fastify from "fastify";
import { z } from "zod";
import type { AppConfig } from "./config.js";
import type { Database } from "./database.js";
import { agents, connectors, tools } from "./catalog.js";
import { GitInspector, ProjectPathError } from "./git-inspector.js";
import { SecretVault } from "./security/secret-vault.js";
import { createOrchestrationQueue, createTaskQueue, createTiendanubeSyncQueue } from "./queue.js";
import { PlanValidationError, validatePlan } from "./orchestration-plan.js";
import { WorkspaceError, WorkspaceManager, validateAllowedPath } from "./workspace-manager.js";
import { buildWorkspaceReviewPayload } from "./workspace-review.js";
import { TiendanubeApiError } from "./tiendanube-client.js";
import {
  TiendanubeConnectionError,
  TiendanubeConnectionService
} from "./tiendanube-connection.js";
import {
  listResourceDefinition,
  tiendanubeCapabilities,
  type TiendanubeListResource,
  type TiendanubeWritableResource
} from "./tiendanube-catalog.js";
import { exchangeTiendanubeCode } from "./tiendanube-oauth.js";
import { analyzeSeoUrl, applyGoogleInspection, parseSitemap } from "./seo-engine.js";
import {
  SEARCH_CONSOLE_SCOPE,
  SearchConsoleClient,
  SearchConsoleError,
  createGooglePkce,
  exchangeGoogleCode,
  refreshGoogleToken
} from "./search-console-client.js";
import { UBERSUGGEST_MCP_ENDPOINT, UbersuggestMcpClient, UbersuggestMcpError } from "./ubersuggest-mcp.js";
import {
  FIGMA_CONTENT_SCOPE,
  FigmaClient,
  FigmaError,
  createFigmaPkce,
  exchangeFigmaCode,
  parseFigmaUrl,
  refreshFigmaToken
} from "./figma-client.js";
import {
  deriveFigmaContext,
  proposeIpanemaComposition,
  sanitizeFigmaNode,
  sanitizeFigmaVariables
} from "./figma-design-context.js";
import {
  analyzeQualityEvidence,
  compareQualityAudits,
  type AccessibilityIssueInput,
  type ManualAccessibilityCheck,
  type MetricInput,
  type NetworkRequestInput,
  type QualityProfile,
  type ResponsiveViewportInput
} from "./quality-engine.js";
import { ReportArtifactStore, type ReportFormat } from "./report-artifacts.js";
import {
  createReportDocument,
  renderReportArtifacts,
  reportSourceKinds
} from "./report-engine.js";
import { loadReportSnapshot, ReportSourceError } from "./report-source.js";
import {
  PortableConfigError,
  sanitizePortableRemote,
  validatePortableBundle
} from "./portable-config.js";
import {
  applyPortableBundle,
  buildPortableBundle,
  RecoveryError,
  rollbackPortableImport
} from "./recovery-service.js";

const createConnectionSchema = z.object({
  provider: z.string().min(1),
  label: z.string().min(1).max(120),
  config: z.record(z.string(), z.unknown()).default({}),
  secrets: z.record(z.string(), z.string().min(1)).default({})
});
const reconnectConnectionSchema = z.object({
  secrets: z.record(z.string(), z.string().min(1)).default({})
});

const tiendanubeManualConfigSchema = z.object({
  storeId: z.string().regex(/^[1-9]\d*$/u),
  userAgent: z.string().min(5).max(200).refine(
    (value) => !/[\r\n]/u.test(value) && /(?:https?:\/\/|[^\s()]+@[^\s()]+\.[^\s()]+)/iu.test(value),
    "userAgent debe incluir URL o email de contacto"
  ),
  authMode: z.literal("manual").default("manual")
});

const tiendanubeOauthConfigSchema = z.object({
  appId: z.string().regex(/^[1-9]\d*$/u),
  userAgent: z.string().min(5).max(200).refine(
    (value) => !/[\r\n]/u.test(value) && /(?:https?:\/\/|[^\s()]+@[^\s()]+\.[^\s()]+)/iu.test(value),
    "userAgent debe incluir URL o email de contacto"
  ),
  authMode: z.literal("oauth")
});

const tiendanubeResourceSchema = z.enum(["products", "categories", "customers", "orders", "pages"]);

const createTiendanubeSyncSchema = z.object({
  connectionId: z.string().uuid(),
  resource: tiendanubeResourceSchema,
  filters: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).default({}),
  maxPages: z.number().int().min(1).max(1000).default(10)
});

const linkTiendanubeProjectSchema = z.object({
  projectId: z.string().uuid()
});

const createTiendanubeProposalSchema = z.object({
  connectionId: z.string().uuid(),
  resource: z.enum(["products", "categories", "pages"]),
  operation: z.enum(["create", "update", "delete"]),
  resourceId: z.string().regex(/^[1-9]\d*$/u).nullable().default(null),
  payload: z.record(z.string(), z.unknown()).default({})
}).superRefine((body, context) => {
  if (body.operation === "create" && body.resourceId !== null) {
    context.addIssue({ code: "custom", message: "create no acepta resourceId", path: ["resourceId"] });
  }
  if (body.operation !== "create" && body.resourceId === null) {
    context.addIssue({ code: "custom", message: "update/delete requieren resourceId", path: ["resourceId"] });
  }
  if (body.operation === "delete" && Object.keys(body.payload).length) {
    context.addIssue({ code: "custom", message: "delete no acepta payload", path: ["payload"] });
  }
});

const updateTiendanubeProposalSchema = z.object({
  payload: z.record(z.string(), z.unknown())
});

const createSeoAuditSchema = z.object({
  baseUrl: z.string().url(),
  tiendanubeConnectionId: z.string().uuid().nullable().default(null),
  searchConsoleConnectionId: z.string().uuid().nullable().default(null),
  urls: z.array(z.object({
    url: z.string().min(1).max(2048),
    source: z.string().min(1).max(50).default("manual"),
    status: z.number().int().min(100).max(599).optional(),
    html: z.string().max(2_000_000).optional(),
    xRobotsTag: z.string().max(500).optional()
  })).max(5_000).default([]),
  sitemapXml: z.string().max(10_000_000).optional(),
  sitemapUrl: z.string().url().optional()
});

const searchConsoleConfigSchema = z.object({
  clientId: z.string().min(20).max(300),
  authMode: z.literal("oauth-pkce").default("oauth-pkce")
});

const searchAnalyticsSchema = z.object({
  siteUrl: z.string().min(1).max(500),
  startDate: z.string(),
  endDate: z.string(),
  dimensions: z.array(z.string()).max(7).optional(),
  type: z.string().max(30).optional(),
  rowLimit: z.number().int().min(1).max(25_000).optional(),
  startRow: z.number().int().min(0).max(1_000_000).optional(),
  aggregationType: z.string().max(30).optional(),
  dimensionFilterGroups: z.array(z.object({
    groupType: z.literal("and").optional(),
    filters: z.array(z.object({
      dimension: z.string().min(1).max(30),
      operator: z.string().min(1).max(30).optional(),
      expression: z.string().min(1).max(500)
    })).min(1).max(10)
  })).max(10).optional()
});

const inspectUrlSchema = z.object({
  siteUrl: z.string().min(1).max(500),
  inspectionUrl: z.string().url(),
  languageCode: z.string().default("es-MX"),
  auditId: z.string().uuid().optional()
});

const ubersuggestSessionSchema = z.object({ accessToken: z.string().min(20).max(10_000) });

const figmaManualConfigSchema = z.object({ authMode: z.literal("manual"), includeVariables: z.boolean().default(false) });
const figmaOauthConfigSchema = z.object({
  authMode: z.literal("oauth"),
  clientId: z.string().min(5).max(300),
  includeVariables: z.boolean().default(false)
});
const createFigmaInspectionSchema = z.object({
  connectionId: z.string().uuid(),
  fileUrl: z.string().url().max(2_048),
  depth: z.number().int().min(1).max(12).default(8),
  includeVariables: z.boolean().default(false)
});
const updateFigmaProposalSchema = z.object({
  proposal: z.record(z.string(), z.unknown()).refine((value) => JSON.stringify(value).length <= 500_000, "proposal_too_large")
});

const httpEvidenceUrlSchema = z.string().url().max(2_048).refine((value) => {
  const parsed = new URL(value);
  return (parsed.protocol === "http:" || parsed.protocol === "https:") && !parsed.username && !parsed.password;
}, "http_url_without_credentials_required");
const qualityProfileSchema = z.object({
  device: z.enum(["mobile", "desktop"]),
  viewportWidth: z.number().int().min(240).max(10_000),
  viewportHeight: z.number().int().min(240).max(10_000),
  networkProfile: z.string().min(1).max(100),
  cacheMode: z.enum(["cold", "warm"]),
  source: z.enum(["crux", "lighthouse", "devtools", "axe", "manual", "synthetic"]),
  runs: z.number().int().min(1).max(100)
});
const metricInputSchema = z.object({
  name: z.enum(["ttfb", "fcp", "lcp", "inp", "tbt", "cls", "speed-index"]),
  value: z.number().finite().min(0),
  scope: z.enum(["field", "lab"]),
  percentile: z.number().int().min(1).max(100).optional()
});
const networkRequestSchema = z.object({
  url: httpEvidenceUrlSchema,
  initiatorUrl: httpEvidenceUrlSchema.optional(),
  method: z.string().min(1).max(10),
  resourceType: z.enum(["document", "script", "stylesheet", "image", "font", "media", "fetch", "xhr", "other"]),
  startMs: z.number().finite().min(0).max(3_600_000),
  endMs: z.number().finite().min(0).max(3_600_000),
  encodedBytes: z.number().int().min(0).max(2_000_000_000),
  status: z.number().int().min(0).max(599),
  fromCache: z.boolean().optional(),
  redirectHops: z.number().int().min(0).max(20).optional(),
  renderBlockingMs: z.number().finite().min(0).max(600_000).optional(),
  element: z.object({
    renderedWidth: z.number().finite().positive().max(100_000).optional(),
    naturalWidth: z.number().finite().positive().max(100_000).optional(),
    loading: z.enum(["lazy", "eager", "auto"]).optional(),
    fetchPriority: z.enum(["high", "low", "auto"]).optional(),
    isLcp: z.boolean().optional()
  }).optional()
});
const accessibilityIssueSchema = z.object({
  ruleId: z.string().regex(/^[a-z0-9-]{1,100}$/u),
  impact: z.enum(["critical", "serious", "moderate", "minor"]),
  wcagTags: z.array(z.string().regex(/^[a-zA-Z0-9.-]{1,50}$/u)).max(20),
  nodeCount: z.number().int().min(1).max(100_000)
});
const manualAccessibilitySchema = z.object({
  check: z.enum(["keyboard", "focus", "zoom-200", "reflow-320", "target-size-24", "reduced-motion"]),
  status: z.enum(["passed", "failed", "pending"]),
  note: z.string().max(500).optional()
});
const responsiveViewportSchema = z.object({
  width: z.number().int().min(240).max(10_000),
  height: z.number().int().min(240).max(10_000),
  scrollWidth: z.number().int().min(0).max(100_000),
  bidirectionalException: z.boolean().optional(),
  missingAccessibleNames: z.number().int().min(0).max(100_000).optional()
});
const createQualityAuditSchema = z.object({
  targetUrl: httpEvidenceUrlSchema,
  profile: qualityProfileSchema,
  metrics: z.array(metricInputSchema).max(20).default([]),
  requests: z.array(networkRequestSchema).max(2_000).default([]),
  accessibilityIssues: z.array(accessibilityIssueSchema).max(1_000).default([]),
  manualAccessibility: z.array(manualAccessibilitySchema).max(20).default([]),
  viewports: z.array(responsiveViewportSchema).max(20).default([]),
  observedAt: z.iso.datetime()
});
const createReportSchema = z.object({
  sourceKind: z.enum(reportSourceKinds),
  sourceId: z.string().uuid(),
  title: z.string().trim().min(1).max(160).refine((value) => !/[\r\n]/u.test(value), "single_line_title_required").optional(),
  summary: z.string().trim().min(1).max(1_000).optional()
});
const reportFormatSchema = z.enum(["json", "markdown", "html"]);
const resolveRecoveryProjectSchema = z.object({
  path: z.string().min(1).max(4_096),
  confirmRemoteMismatch: z.boolean().default(false)
});

const createTaskSchema = z.object({
  agentId: z.string().min(1),
  input: z.record(z.string(), z.unknown()).default({}),
  timeoutMs: z.number().int().min(1_000).max(3_600_000).optional()
});

const createProjectSchema = z.object({
  name: z.string().min(1).max(120),
  path: z.string().min(1),
  pushPolicy: z.enum(["always", "manual"]).default("always")
});

const createWorkspaceSchema = z.object({
  projectId: z.string().uuid(),
  allowedPaths: z.array(z.string().min(1)).min(1).max(200)
});

const reviewHashSchema = z.object({
  reviewHash: z.string().regex(/^[0-9a-f]{64}$/u)
});

const commitWorkspaceSchema = z.object({
  message: z.string().min(1).max(200)
});

const cleanupWorkspaceSchema = z.object({
  confirmDiscard: z.boolean().default(false)
});

const createProviderProfileSchema = z.object({
  provider: z.enum(["mock", "openai"]),
  label: z.string().min(1).max(120),
  model: z.string().min(1).max(120),
  connectionId: z.string().uuid().nullable().default(null),
  enabled: z.boolean().default(true),
  config: z.record(z.string(), z.unknown()).default({})
});

const updateProviderProfileSchema = z.object({
  label: z.string().min(1).max(120).optional(),
  model: z.string().min(1).max(120).optional(),
  connectionId: z.string().uuid().nullable().optional(),
  enabled: z.boolean().optional(),
  config: z.record(z.string(), z.unknown()).optional()
}).refine((body) => Object.keys(body).length > 0, { message: "Se requiere al menos un cambio" });

const orchestrationStepSchema = z.object({
  key: z.string().min(1).max(64),
  agentId: z.string().min(1),
  providerProfileId: z.string().uuid(),
  dependsOn: z.array(z.string().min(1).max(64)).max(20).default([]),
  prompt: z.string().min(1).max(100_000),
  tools: z.array(z.string().min(1)).max(30).default([]),
  requiresApproval: z.boolean().default(false),
  maxAttempts: z.number().int().min(1).max(5).default(2),
  timeoutMs: z.number().int().min(1_000).max(600_000).default(600_000)
});

const createOrchestrationRunSchema = z.object({
  idempotencyKey: z.string().min(1).max(200),
  objective: z.string().min(1).max(10_000),
  requireIndependentReview: z.boolean().default(false),
  maxInputTokens: z.number().int().min(1).max(10_000_000),
  maxOutputTokens: z.number().int().min(1).max(10_000_000),
  steps: z.array(orchestrationStepSchema).min(1).max(50)
});

type ProjectRow = {
  id: string;
  name: string;
  relative_path: string;
  remote_origin: string | null;
  push_policy: "always" | "manual";
  created_at: Date;
  updated_at: Date;
};

type WorkspaceStatus =
  | "prepared" | "active" | "review" | "approved" | "committed"
  | "pushed" | "rejected" | "failed" | "cleaned";

type WorkspaceRow = {
  id: string;
  project_id: string;
  status: WorkspaceStatus;
  branch_name: string;
  base_sha: string;
  allowed_paths: string[];
  push_policy: "always" | "manual";
  review_hash: string | null;
  approved_hash: string | null;
  commit_sha: string | null;
  push_error: Record<string, unknown> | null;
  created_at: Date;
  updated_at: Date;
  reviewed_at: Date | null;
  approved_at: Date | null;
  committed_at: Date | null;
  pushed_at: Date | null;
  cleaned_at: Date | null;
};

type ProviderProfileRow = {
  id: string;
  provider: "mock" | "openai";
  label: string;
  model: string;
  connection_id: string | null;
  enabled: boolean;
  config: Record<string, unknown>;
  created_at: Date;
  updated_at: Date;
};

type OrchestrationRunRow = {
  id: string;
  idempotency_key: string;
  objective: string;
  status: "queued" | "running" | "waiting_approval" | "completed" | "failed" | "cancelled" | "rejected";
  require_independent_review: boolean;
  max_input_tokens: number;
  max_output_tokens: number;
  used_input_tokens: number;
  used_output_tokens: number;
  cancellation_requested: boolean;
  error: Record<string, unknown> | null;
  created_at: Date;
  started_at: Date | null;
  finished_at: Date | null;
  updated_at: Date;
};

type QualityAuditRow = {
  id: string;
  target_url: string;
  target_fingerprint: string;
  status: "completed" | "failed";
  profile: QualityProfile;
  metrics: ReturnType<typeof analyzeQualityEvidence>["metrics"];
  network_summary: ReturnType<typeof analyzeQualityEvidence>["network"];
  accessibility_summary: ReturnType<typeof analyzeQualityEvidence>["accessibility"];
  responsive_summary: ReturnType<typeof analyzeQualityEvidence>["responsive"];
  findings: ReturnType<typeof analyzeQualityEvidence>["findings"];
  evidence_summary: ReturnType<typeof analyzeQualityEvidence>["evidenceSummary"];
  observed_at: Date;
  created_at: Date;
  updated_at: Date;
};

function tokensMatch(actual: string | undefined, expected: string): boolean {
  if (!actual) return false;
  const actualBuffer = Buffer.from(actual);
  const expectedBuffer = Buffer.from(expected);
  return actualBuffer.byteLength === expectedBuffer.byteLength && timingSafeEqual(actualBuffer, expectedBuffer);
}

function containsSensitiveKey(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  if (Array.isArray(value)) return value.some(containsSensitiveKey);
  return Object.entries(value).some(([key, nested]) =>
    /(?:api.?key|access.?token|refresh.?token|password|secret|credential)/iu.test(key) ||
    containsSensitiveKey(nested)
  );
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, nested]) => `${JSON.stringify(key)}:${canonicalJson(nested)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function proposalHash(value: unknown): string {
  return createHash("sha256").update(canonicalJson(value)).digest("hex");
}

function safeStoreContext(store: Record<string, unknown>) {
  const allowed = [
    "id", "name", "description", "country", "plan_name", "features", "domains",
    "original_domain", "url_with_protocol", "languages", "main_language", "admin_language",
    "main_currency", "current_theme", "customer_accounts", "logo", "created_at", "updated_at"
  ];
  return Object.fromEntries(allowed.filter((key) => key in store).map((key) => [key, store[key]]));
}

export function createApp(config: AppConfig, database: Database) {
  const app = Fastify({
    logger: { level: config.appEnv === "development" ? "debug" : "info" },
    disableRequestLogging: true
  });
  const vault = new SecretVault(config.localEncryptionKey);
  const taskQueue = createTaskQueue(config.redisUrl);
  const orchestrationQueue = createOrchestrationQueue(config.redisUrl);
  const tiendanubeSyncQueue = createTiendanubeSyncQueue(config.redisUrl);
  const gitInspector = new GitInspector(config.projectsRoot, config.projectsHostRoot);
  const workspaceManager = new WorkspaceManager(config.workspacesRoot, gitInspector);
  const reportArtifacts = new ReportArtifactStore(config.artifactsDir);
  const tiendanubeConnections = new TiendanubeConnectionService(database, vault);

  const serializeProject = (project: ProjectRow) => ({
    id: project.id,
    name: project.name,
    localPath: gitInspector.displayPath(project.relative_path),
    remoteOrigin: project.remote_origin,
    pushPolicy: project.push_policy,
    createdAt: project.created_at,
    updatedAt: project.updated_at
  });

  const serializeWorkspace = (workspace: WorkspaceRow) => ({
    id: workspace.id,
    projectId: workspace.project_id,
    status: workspace.status,
    branchName: workspace.branch_name,
    baseSha: workspace.base_sha,
    allowedPaths: workspace.allowed_paths,
    pushPolicy: workspace.push_policy,
    reviewHash: workspace.review_hash,
    approvedHash: workspace.approved_hash,
    commitSha: workspace.commit_sha,
    pushError: workspace.push_error,
    createdAt: workspace.created_at,
    updatedAt: workspace.updated_at,
    reviewedAt: workspace.reviewed_at,
    approvedAt: workspace.approved_at,
    committedAt: workspace.committed_at,
    pushedAt: workspace.pushed_at,
    cleanedAt: workspace.cleaned_at
  });

  const findWorkspace = async (id: string): Promise<WorkspaceRow | null> => {
    const result = await database.query<WorkspaceRow>("SELECT * FROM workspaces WHERE id = $1", [id]);
    return result.rows[0] ?? null;
  };

  const enqueueRun = async (runId: string) => {
    await orchestrationQueue.add("execute", { runId }, {
      jobId: `${runId}-${randomUUID()}`,
      attempts: 2,
      backoff: { type: "exponential", delay: 500 },
      removeOnComplete: 100,
      removeOnFail: 100
    });
  };

  const enqueueTiendanubeSync = async (syncId: string) => {
    await tiendanubeSyncQueue.add("sync", { syncId }, {
      jobId: `${syncId}-${randomUUID()}`,
      attempts: 2,
      backoff: { type: "exponential", delay: 1_000 },
      removeOnComplete: 100,
      removeOnFail: 100
    });
  };

  const getConnectorConnection = async (id: string, provider: string) => {
    const result = await database.query<{
      id: string; provider: string; status: string; config: Record<string, unknown>; encrypted_secrets: string | null;
    }>("SELECT * FROM connections WHERE id = $1", [id]);
    const connection = result.rows[0];
    if (!connection || connection.provider !== provider) throw new TiendanubeConnectionError("connection_not_found", "Conexion inexistente");
    return connection;
  };

  const getSearchConsoleClient = async (id: string) => {
    const connection = await getConnectorConnection(id, "google-search-console");
    if (!connection.encrypted_secrets || typeof connection.config.clientId !== "string") {
      throw new SearchConsoleError("oauth_required", null);
    }
    const secrets = vault.decrypt(connection.encrypted_secrets, `connection:${id}`);
    if (!secrets.accessToken || !secrets.refreshToken) throw new SearchConsoleError("oauth_required", null);
    const expiresAt = typeof connection.config.expiresAt === "string" ? Date.parse(connection.config.expiresAt) : 0;
    if (expiresAt <= Date.now() + 60_000) {
      const refreshed = await refreshGoogleToken({
        clientId: connection.config.clientId,
        refreshToken: secrets.refreshToken,
        signal: AbortSignal.timeout(30_000)
      });
      secrets.accessToken = refreshed.accessToken;
      const nextConfig = { ...connection.config, expiresAt: new Date(Date.now() + refreshed.expiresIn * 1000).toISOString() };
      const encrypted = vault.encrypt(secrets, `connection:${id}`);
      await database.query(
        "UPDATE connections SET config = $2, encrypted_secrets = $3, status = 'connected', updated_at = now() WHERE id = $1",
        [id, nextConfig, encrypted]
      );
    }
    return new SearchConsoleClient(secrets.accessToken);
  };

  const getUbersuggestClient = async (id: string) => {
    const connection = await getConnectorConnection(id, "ubersuggest");
    if (!connection.encrypted_secrets) throw new UbersuggestMcpError("oauth_required", 401);
    const secrets = vault.decrypt(connection.encrypted_secrets, `connection:${id}`);
    if (!secrets.accessToken) throw new UbersuggestMcpError("oauth_required", 401);
    return new UbersuggestMcpClient(secrets.accessToken);
  };

  const getFigmaClient = async (id: string) => {
    const connection = await getConnectorConnection(id, "figma");
    if (!connection.encrypted_secrets) throw new FigmaError("authentication_required");
    const secrets = vault.decrypt(connection.encrypted_secrets, `connection:${id}`);
    if (!secrets.accessToken) throw new FigmaError("authentication_required");
    const expiresAt = typeof connection.config.expiresAt === "string" ? Date.parse(connection.config.expiresAt) : Number.POSITIVE_INFINITY;
    if (connection.config.authMode === "oauth" && expiresAt <= Date.now() + 60_000) {
      if (typeof connection.config.clientId !== "string" || !secrets.clientSecret || !secrets.refreshToken) {
        throw new FigmaError("oauth_refresh_unavailable");
      }
      const refreshed = await refreshFigmaToken({
        clientId: connection.config.clientId,
        clientSecret: secrets.clientSecret,
        refreshToken: secrets.refreshToken,
        signal: AbortSignal.timeout(30_000)
      });
      secrets.accessToken = refreshed.accessToken;
      if (refreshed.refreshToken) secrets.refreshToken = refreshed.refreshToken;
      const nextConfig = { ...connection.config, expiresAt: new Date(Date.now() + refreshed.expiresIn * 1000).toISOString() };
      await database.query(
        "UPDATE connections SET config = $2, encrypted_secrets = $3, status = 'connected', updated_at = now() WHERE id = $1",
        [id, nextConfig, vault.encrypt(secrets, `connection:${id}`)]
      );
    }
    const authMode = connection.config.authMode === "manual" ? "manual" : "oauth";
    return { client: new FigmaClient(secrets.accessToken, fetch, authMode), connection };
  };

  const hydrateQualityAudit = (row: QualityAuditRow): ReturnType<typeof analyzeQualityEvidence> => {
    const target = new URL(row.target_url);
    return {
      target: {
        displayUrl: row.target_url,
        origin: target.origin,
        path: target.pathname,
        queryKeys: row.target_url.includes("?") ? row.target_url.split("?")[1]!.split("&").filter(Boolean) : [],
        fingerprint: row.target_fingerprint
      },
      profile: row.profile,
      metrics: row.metrics,
      network: row.network_summary,
      accessibility: row.accessibility_summary,
      responsive: row.responsive_summary,
      findings: row.findings,
      evidenceSummary: row.evidence_summary
    };
  };

  const findRun = async (id: string): Promise<OrchestrationRunRow | null> => {
    const result = await database.query<OrchestrationRunRow>(
      "SELECT * FROM orchestration_runs WHERE id = $1",
      [id]
    );
    return result.rows[0] ?? null;
  };

  const runDetail = async (run: OrchestrationRunRow) => {
    const [stepsResult, eventsResult] = await Promise.all([
      database.query("SELECT * FROM orchestration_steps WHERE run_id = $1 ORDER BY sequence", [run.id]),
      database.query(
        "SELECT id, step_id, event_type, payload, created_at FROM orchestration_events WHERE run_id = $1 ORDER BY id",
        [run.id]
      )
    ]);
    return { run, steps: stepsResult.rows, events: eventsResult.rows };
  };

  app.addHook("onClose", async () => {
    await Promise.all([taskQueue.close(), orchestrationQueue.close(), tiendanubeSyncQueue.close()]);
  });

  app.get("/health", async () => ({ status: "ok", exposure: "localhost-only" }));

  app.addHook("onRequest", async (request, reply) => {
    if (!request.url.startsWith("/v1/")) return;
    const token = request.headers["x-local-session-token"];
    if (typeof token !== "string" || !tokensMatch(token, config.localSessionToken)) {
      return reply.code(401).send({ error: "local_session_required" });
    }
  });

  app.get("/v1/system/privacy", async () => ({
    mode: "local-only",
    publicApi: false,
    crossDeviceSync: false,
    credentialsExported: false,
    reconnectOnNewDevice: true
  }));

  app.get("/v1/catalog", async () => ({ connectors, agents, tools }));

  app.get("/v1/connections", async () => {
    const result = await database.query(`
      SELECT id, provider, label, status, config, created_at, updated_at,
             encrypted_secrets IS NOT NULL AS has_secrets
      FROM connections
      ORDER BY created_at DESC
    `);
    return { connections: result.rows };
  });

  app.post("/v1/connections", async (request, reply) => {
    const body = createConnectionSchema.parse(request.body);
    if (!connectors.some((connector) => connector.id === body.provider)) {
      return reply.code(400).send({ error: "unknown_provider" });
    }
    if (containsSensitiveKey(body.config)) {
      return reply.code(400).send({ error: "secrets_must_use_secret_fields" });
    }
    let normalizedConfig = body.config;
    if (body.provider === "tiendanube") {
      const authMode = body.config.authMode ?? "manual";
      if (authMode === "manual") {
        normalizedConfig = tiendanubeManualConfigSchema.parse(body.config);
        if (!body.secrets.accessToken || Object.keys(body.secrets).some((key) => key !== "accessToken")) {
          return reply.code(400).send({ error: "tiendanube_access_token_required" });
        }
      } else if (authMode === "oauth") {
        normalizedConfig = tiendanubeOauthConfigSchema.parse(body.config);
        if (!body.secrets.clientSecret || Object.keys(body.secrets).some((key) => key !== "clientSecret")) {
          return reply.code(400).send({ error: "tiendanube_client_secret_required" });
        }
      } else {
        return reply.code(400).send({ error: "tiendanube_auth_mode_invalid" });
      }
    } else if (body.provider === "google-search-console") {
      normalizedConfig = searchConsoleConfigSchema.parse(body.config);
      if (Object.keys(body.secrets).length) {
        return reply.code(400).send({ error: "search_console_oauth_required" });
      }
    } else if (body.provider === "ubersuggest") {
      if (Object.keys(body.secrets).length) return reply.code(400).send({ error: "ubersuggest_oauth_required" });
      normalizedConfig = { authMode: "remote-mcp-oauth", endpoint: UBERSUGGEST_MCP_ENDPOINT };
    } else if (body.provider === "figma") {
      const authMode = body.config.authMode ?? "manual";
      if (authMode === "manual") {
        normalizedConfig = figmaManualConfigSchema.parse(body.config);
        if (!body.secrets.accessToken || Object.keys(body.secrets).some((key) => key !== "accessToken")) {
          return reply.code(400).send({ error: "figma_access_token_required" });
        }
      } else if (authMode === "oauth") {
        normalizedConfig = figmaOauthConfigSchema.parse(body.config);
        if (!body.secrets.clientSecret || Object.keys(body.secrets).some((key) => key !== "clientSecret")) {
          return reply.code(400).send({ error: "figma_client_secret_required" });
        }
      } else return reply.code(400).send({ error: "figma_auth_mode_invalid" });
    }
    const id = randomUUID();
    const encryptedSecrets = Object.keys(body.secrets).length
      ? vault.encrypt(body.secrets, `connection:${id}`)
      : null;
    const status = encryptedSecrets ? "configured" : "disconnected";
    const result = await database.query(
      `INSERT INTO connections (id, provider, label, status, config, encrypted_secrets)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, provider, label, status, config, created_at, updated_at`,
      [id, body.provider, body.label, status, normalizedConfig, encryptedSecrets]
    );
    return reply.code(201).send(result.rows[0]);
  });

  app.delete("/v1/connections/:id", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    try {
      const result = await database.query("DELETE FROM connections WHERE id = $1 RETURNING id", [id]);
      if (!result.rowCount) return reply.code(404).send({ error: "connection_not_found" });
      return reply.code(204).send();
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "23503") {
        return reply.code(409).send({ error: "connection_in_use" });
      }
      throw error;
    }
  });

  app.post("/v1/connections/:id/reconnect", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = reconnectConnectionSchema.parse(request.body ?? {});
    const result = await database.query<{
      id: string; provider: string; status: string; config: Record<string, unknown>;
    }>("SELECT id, provider, status, config FROM connections WHERE id = $1", [id]);
    const connection = result.rows[0];
    if (!connection) return reply.code(404).send({ error: "connection_not_found" });
    let allowed: string[];
    if (connection.provider === "tiendanube") {
      allowed = connection.config.authMode === "oauth" ? ["clientSecret"] : ["accessToken"];
    } else if (connection.provider === "figma") {
      allowed = connection.config.authMode === "oauth" ? ["clientSecret"] : ["accessToken"];
    } else if (connection.provider === "openai") {
      allowed = ["apiKey"];
    } else {
      if (Object.keys(body.secrets).length) return reply.code(400).send({ error: "connection_uses_oauth_reconnect_flow" });
      return {
        connectionId: id,
        status: "disconnected",
        nextAction: connection.provider === "google-search-console" ? "start_google_oauth"
          : connection.provider === "ubersuggest" ? "complete_mcp_oauth_session" : "provider_reconnect_required"
      };
    }
    if (Object.keys(body.secrets).length !== allowed.length || allowed.some((key) => !body.secrets[key]) ||
        Object.keys(body.secrets).some((key) => !allowed.includes(key))) {
      return reply.code(400).send({ error: "connection_reconnect_secrets_invalid", requiredSecretFields: allowed });
    }
    await database.query(
      `UPDATE connections SET encrypted_secrets = $2, status = 'configured', updated_at = now()
       WHERE id = $1`, [id, vault.encrypt(body.secrets, `connection:${id}`)]);
    return { connectionId: id, status: "configured", secretsStoredLocally: true };
  });

  app.get("/v1/tiendanube/capabilities", async () => tiendanubeCapabilities);

  app.post("/v1/tiendanube/connections/:id/validate", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    try {
      const { client, connection } = await tiendanubeConnections.client(id);
      const store = await client.getStore(AbortSignal.timeout(30_000));
      if (String(store.id) !== String(connection.config.storeId)) {
        await database.query(
          "UPDATE connections SET status = 'error', updated_at = now() WHERE id = $1",
          [id]
        );
        return reply.code(409).send({ error: "tiendanube_store_id_mismatch" });
      }
      await database.query(
        "UPDATE connections SET status = 'connected', updated_at = now() WHERE id = $1",
        [id]
      );
      return { connectionId: id, status: "connected", store: safeStoreContext(store) };
    } catch (error) {
      await database.query(
        "UPDATE connections SET status = 'error', updated_at = now() WHERE id = $1 AND provider = 'tiendanube'",
        [id]
      );
      throw error;
    }
  });

  app.get("/v1/tiendanube/connections/:id/resources/:resource", async (request) => {
    const { id, resource } = z.object({
      id: z.string().uuid(),
      resource: tiendanubeResourceSchema
    }).parse(request.params);
    const filters = z.record(z.string(), z.string()).parse(request.query ?? {});
    const { client } = await tiendanubeConnections.client(id);
    const page = await client.list(resource, filters, AbortSignal.timeout(60_000));
    return {
      resource,
      items: page.items,
      page: {
        totalCount: page.totalCount,
        hasNext: Boolean(page.nextUrl),
        rateLimit: page.rateLimit
      }
    };
  });

  app.get("/v1/tiendanube/sync-runs", async (request) => {
    const query = z.object({ connectionId: z.string().uuid().optional() }).parse(request.query ?? {});
    const result = query.connectionId
      ? await database.query(
          "SELECT * FROM tiendanube_sync_runs WHERE connection_id = $1 ORDER BY created_at DESC",
          [query.connectionId]
        )
      : await database.query("SELECT * FROM tiendanube_sync_runs ORDER BY created_at DESC");
    return { syncRuns: result.rows };
  });

  app.get("/v1/tiendanube/sync-runs/:id", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const result = await database.query("SELECT * FROM tiendanube_sync_runs WHERE id = $1", [id]);
    if (!result.rowCount) return reply.code(404).send({ error: "tiendanube_sync_not_found" });
    return { syncRun: result.rows[0] };
  });

  app.post("/v1/tiendanube/sync-runs", async (request, reply) => {
    const body = createTiendanubeSyncSchema.parse(request.body);
    await tiendanubeConnections.get(body.connectionId);
    const definition = listResourceDefinition(body.resource);
    const invalidFilters = Object.keys(body.filters).filter((key) =>
      ![...definition.filters, "page", "per_page"].includes(key)
    );
    if (invalidFilters.length) {
      return reply.code(400).send({ error: "filter_not_allowed", filters: invalidFilters });
    }
    if (body.resource === "customers" && "q" in body.filters) {
      return reply.code(400).send({ error: "sync_filter_may_contain_pii", filter: "q" });
    }
    const id = randomUUID();
    const result = await database.query(
      `INSERT INTO tiendanube_sync_runs (id, connection_id, resource, status, filters, max_pages)
       VALUES ($1, $2, $3, 'queued', $4, $5) RETURNING *`,
      [id, body.connectionId, body.resource, body.filters, body.maxPages]
    );
    await enqueueTiendanubeSync(id);
    return reply.code(202).send({ syncRun: result.rows[0], timeoutMs: 600_000 });
  });

  app.post("/v1/tiendanube/sync-runs/:id/cancel", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const result = await database.query(
      `UPDATE tiendanube_sync_runs SET cancellation_requested = true, updated_at = now()
       WHERE id = $1 AND status IN ('queued', 'running') RETURNING *`,
      [id]
    );
    if (!result.rowCount) {
      const existing = await database.query("SELECT * FROM tiendanube_sync_runs WHERE id = $1", [id]);
      if (!existing.rowCount) return reply.code(404).send({ error: "tiendanube_sync_not_found" });
      return { syncRun: existing.rows[0] };
    }
    await enqueueTiendanubeSync(id);
    return reply.code(202).send({ syncRun: result.rows[0] });
  });

  app.delete("/v1/tiendanube/sync-runs/:id", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const result = await database.query(
      `DELETE FROM tiendanube_sync_runs WHERE id = $1
       AND status IN ('completed', 'failed', 'cancelled') RETURNING id`,
      [id]
    );
    if (!result.rowCount) return reply.code(409).send({ error: "tiendanube_sync_not_terminal" });
    return reply.code(204).send();
  });

  app.put("/v1/tiendanube/connections/:id/project-link", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = linkTiendanubeProjectSchema.parse(request.body);
    await tiendanubeConnections.get(id);
    const project = await database.query<ProjectRow>("SELECT * FROM projects WHERE id = $1", [body.projectId]);
    if (!project.rowCount) return reply.code(404).send({ error: "project_not_found" });
    const result = await database.query(
      `INSERT INTO tiendanube_project_links (connection_id, project_id)
       VALUES ($1, $2)
       ON CONFLICT (connection_id) DO UPDATE SET project_id = EXCLUDED.project_id, updated_at = now()
       RETURNING *`,
      [id, body.projectId]
    );
    return { link: result.rows[0] };
  });

  app.get("/v1/tiendanube/connections/:id/context", async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const { client } = await tiendanubeConnections.client(id);
    const store = await client.getStore(AbortSignal.timeout(30_000));
    const link = await database.query<ProjectRow & { project_id: string }>(
      `SELECT p.*, l.project_id FROM tiendanube_project_links l
       JOIN projects p ON p.id = l.project_id WHERE l.connection_id = $1`,
      [id]
    );
    const project = link.rows[0];
    const projectContext = project
      ? {
          project: serializeProject(project),
          inspection: (await gitInspector.inspectRelative(project.relative_path)).inspection
        }
      : null;
    return { store: safeStoreContext(store), project: projectContext };
  });

  app.get("/v1/tiendanube/proposals", async (request) => {
    const query = z.object({ connectionId: z.string().uuid().optional() }).parse(request.query ?? {});
    const result = query.connectionId
      ? await database.query(
          "SELECT * FROM tiendanube_change_proposals WHERE connection_id = $1 ORDER BY created_at DESC",
          [query.connectionId]
        )
      : await database.query("SELECT * FROM tiendanube_change_proposals ORDER BY created_at DESC");
    return { proposals: result.rows };
  });

  app.post("/v1/tiendanube/proposals", async (request, reply) => {
    const body = createTiendanubeProposalSchema.parse(request.body);
    await tiendanubeConnections.get(body.connectionId);
    if (containsSensitiveKey(body.payload)) {
      return reply.code(400).send({ error: "proposal_contains_sensitive_data" });
    }
    const hash = proposalHash({
      resource: body.resource,
      operation: body.operation,
      resourceId: body.resourceId,
      payload: body.payload
    });
    const result = await database.query(
      `INSERT INTO tiendanube_change_proposals (
         id, connection_id, resource, operation, resource_id, payload, status, review_hash
       ) VALUES ($1, $2, $3, $4, $5, $6, 'review', $7) RETURNING *`,
      [randomUUID(), body.connectionId, body.resource, body.operation, body.resourceId, body.payload, hash]
    );
    return reply.code(201).send({ proposal: result.rows[0] });
  });

  app.patch("/v1/tiendanube/proposals/:id", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = updateTiendanubeProposalSchema.parse(request.body);
    if (containsSensitiveKey(body.payload)) {
      return reply.code(400).send({ error: "proposal_contains_sensitive_data" });
    }
    const current = await database.query<{
      resource: TiendanubeWritableResource;
      operation: "create" | "update" | "delete";
      resource_id: string | null;
    }>(
      `SELECT resource, operation, resource_id FROM tiendanube_change_proposals
       WHERE id = $1 AND status IN ('review', 'approved')`,
      [id]
    );
    if (!current.rowCount) return reply.code(409).send({ error: "proposal_not_editable" });
    const proposal = current.rows[0]!;
    if (proposal.operation === "delete" && Object.keys(body.payload).length) {
      return reply.code(400).send({ error: "delete_payload_not_allowed" });
    }
    const hash = proposalHash({
      resource: proposal.resource,
      operation: proposal.operation,
      resourceId: proposal.resource_id,
      payload: body.payload
    });
    const result = await database.query(
      `UPDATE tiendanube_change_proposals
       SET payload = $2, status = 'review', review_hash = $3, approved_hash = NULL,
           approved_at = NULL, reviewed_at = now(), updated_at = now()
       WHERE id = $1 RETURNING *`,
      [id, body.payload, hash]
    );
    return { proposal: result.rows[0] };
  });

  app.post("/v1/tiendanube/proposals/:id/approve", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = reviewHashSchema.parse(request.body);
    const result = await database.query(
      `UPDATE tiendanube_change_proposals
       SET status = 'approved', approved_hash = review_hash, approved_at = now(), updated_at = now()
       WHERE id = $1 AND status = 'review' AND review_hash = $2 RETURNING *`,
      [id, body.reviewHash]
    );
    if (!result.rowCount) return reply.code(409).send({ error: "proposal_review_hash_mismatch" });
    return { proposal: result.rows[0] };
  });

  app.post("/v1/tiendanube/proposals/:id/reject", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const result = await database.query(
      `UPDATE tiendanube_change_proposals
       SET status = 'rejected', approved_hash = NULL, updated_at = now()
       WHERE id = $1 AND status IN ('review', 'approved') RETURNING *`,
      [id]
    );
    if (!result.rowCount) return reply.code(409).send({ error: "proposal_not_rejectable" });
    return { proposal: result.rows[0] };
  });

  app.post("/v1/tiendanube/proposals/:id/execute", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const claimed = await database.query<{
      id: string;
      connection_id: string;
      resource: TiendanubeWritableResource;
      operation: "create" | "update" | "delete";
      resource_id: string | null;
      payload: Record<string, unknown>;
      review_hash: string;
      approved_hash: string;
    }>(
      `UPDATE tiendanube_change_proposals SET status = 'executing', updated_at = now()
       WHERE id = $1 AND status = 'approved' AND approved_hash = review_hash RETURNING *`,
      [id]
    );
    if (!claimed.rowCount) return reply.code(409).send({ error: "proposal_not_approved" });
    const proposal = claimed.rows[0]!;
    try {
      const { client, connection } = await tiendanubeConnections.client(proposal.connection_id);
      if (connection.status !== "connected") {
        throw new TiendanubeConnectionError("tiendanube_connection_not_validated", "Valida la conexion antes de escribir");
      }
      const remote = await client.write(
        proposal.resource,
        proposal.operation,
        proposal.resource_id,
        proposal.payload,
        AbortSignal.timeout(60_000)
      );
      const safeResult = {
        id: typeof remote.id === "number" || typeof remote.id === "string" ? remote.id : proposal.resource_id,
        deleted: remote.deleted === true
      };
      const result = await database.query(
        `UPDATE tiendanube_change_proposals
         SET status = 'completed', result = $2, executed_at = now(), updated_at = now()
         WHERE id = $1 RETURNING *`,
        [id, safeResult]
      );
      return { proposal: result.rows[0] };
    } catch (error) {
      const sanitized = error instanceof TiendanubeApiError
        ? { code: error.code, status: error.status, retryable: error.retryable }
        : error instanceof TiendanubeConnectionError
          ? { code: error.code, retryable: false }
          : { code: "proposal_execution_failed", retryable: false };
      await database.query(
        `UPDATE tiendanube_change_proposals
         SET status = 'failed', error = $2, executed_at = now(), updated_at = now() WHERE id = $1`,
        [id, sanitized]
      );
      throw error;
    }
  });

  app.delete("/v1/tiendanube/proposals/:id", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const result = await database.query(
      `DELETE FROM tiendanube_change_proposals WHERE id = $1
       AND status IN ('completed', 'rejected', 'failed') RETURNING id`,
      [id]
    );
    if (!result.rowCount) return reply.code(409).send({ error: "proposal_not_terminal" });
    return reply.code(204).send();
  });

  app.post("/v1/tiendanube/connections/:id/oauth/start", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const connection = await tiendanubeConnections.get(id);
    if (connection.config.authMode !== "oauth" || typeof connection.config.appId !== "string") {
      return reply.code(409).send({ error: "tiendanube_oauth_not_configured" });
    }
    const state = randomBytes(32).toString("base64url");
    const stateHash = createHash("sha256").update(state).digest("hex");
    await database.query(
      `INSERT INTO tiendanube_oauth_states (id, connection_id, state_hash, expires_at)
       VALUES ($1, $2, $3, now() + interval '5 minutes')`,
      [randomUUID(), id, stateHash]
    );
    const authorizationUrl = new URL(`https://www.tiendanube.com/apps/${connection.config.appId}/authorize`);
    authorizationUrl.searchParams.set("state", state);
    return {
      authorizationUrl: authorizationUrl.toString(),
      callbackUrl: `http://127.0.0.1:${config.apiPort}/oauth/tiendanube/callback`,
      expiresInSeconds: 300
    };
  });

  app.get("/oauth/tiendanube/callback", async (request, reply) => {
    const query = z.object({
      state: z.string().min(20).max(200),
      code: z.string().min(1).max(500)
    }).parse(request.query);
    const stateHash = createHash("sha256").update(query.state).digest("hex");
    const claimed = await database.query<{ connection_id: string }>(
      `UPDATE tiendanube_oauth_states SET consumed_at = now()
       WHERE state_hash = $1 AND consumed_at IS NULL AND expires_at > now()
       RETURNING connection_id`,
      [stateHash]
    );
    if (!claimed.rowCount) return reply.code(400).send({ error: "oauth_state_invalid_or_expired" });
    const connection = await tiendanubeConnections.get(claimed.rows[0]!.connection_id);
    if (!connection.encrypted_secrets || typeof connection.config.appId !== "string") {
      return reply.code(409).send({ error: "tiendanube_oauth_not_configured" });
    }
    let localSecrets: Record<string, string>;
    try {
      localSecrets = vault.decrypt(connection.encrypted_secrets, `connection:${connection.id}`);
    } catch {
      return reply.code(409).send({ error: "tiendanube_credentials_invalid" });
    }
    if (!localSecrets.clientSecret) {
      return reply.code(409).send({ error: "tiendanube_client_secret_required" });
    }
    try {
      const token = await exchangeTiendanubeCode({
        appId: connection.config.appId,
        clientSecret: localSecrets.clientSecret,
        code: query.code,
        signal: AbortSignal.timeout(30_000)
      });
      const encrypted = vault.encrypt(
        { clientSecret: localSecrets.clientSecret, accessToken: token.accessToken },
        `connection:${connection.id}`
      );
      const nextConfig = {
        ...connection.config,
        storeId: token.userId,
        scopes: token.scopes
      };
      await database.query(
        `UPDATE connections SET status = 'connected', config = $2, encrypted_secrets = $3, updated_at = now()
         WHERE id = $1`,
        [connection.id, nextConfig, encrypted]
      );
      return { status: "connected", connectionId: connection.id, storeId: token.userId };
    } catch {
      await database.query("UPDATE connections SET status = 'error', updated_at = now() WHERE id = $1", [connection.id]);
      return reply.code(502).send({ error: "tiendanube_oauth_exchange_failed" });
    }
  });

  app.get("/v1/seo/audits", async () => {
    const result = await database.query("SELECT * FROM seo_audits ORDER BY created_at DESC");
    return { audits: result.rows };
  });

  app.post("/v1/seo/audits", async (request, reply) => {
    const body = createSeoAuditSchema.parse(request.body);
    const base = new URL(body.baseUrl);
    if (!/^https?:$/u.test(base.protocol) || base.username || base.password) {
      return reply.code(400).send({ error: "invalid_base_url" });
    }
    base.hash = "";
    base.search = "";
    base.pathname = "/";
    const candidates = [...body.urls];
    if (body.sitemapXml) {
      const sitemapUrl = body.sitemapUrl ?? new URL("sitemap.xml", base).toString();
      for (const url of parseSitemap(body.sitemapXml, sitemapUrl)) candidates.push({ url, source: "sitemap" });
    }
    if (!candidates.length) return reply.code(400).send({ error: "seo_urls_required" });
    const analyses = new Map<string, ReturnType<typeof analyzeSeoUrl>>();
    for (const candidate of candidates) {
      const analysis = analyzeSeoUrl({
        url: candidate.url,
        baseUrl: base.toString(),
        sources: [candidate.source],
        ...(candidate.status === undefined ? {} : { status: candidate.status }),
        ...(candidate.html === undefined ? {} : { html: candidate.html }),
        ...(candidate.xRobotsTag === undefined ? {} : { xRobotsTag: candidate.xRobotsTag })
      });
      const existing = analyses.get(analysis.url);
      if (existing) {
        const sources = new Set([...(existing.evidence.sources as string[]), candidate.source]);
        existing.evidence.sources = [...sources];
      } else analyses.set(analysis.url, analysis);
    }
    const id = randomUUID();
    const counts = { indexar: 0, no_indexar: 0, corregir: 0, revisar: 0 };
    for (const analysis of analyses.values()) counts[analysis.recommendation] += 1;
    const summary = { total: analyses.size, recommendations: counts, generatedAt: new Date().toISOString() };
    const client = await database.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `INSERT INTO seo_audits (
           id, tiendanube_connection_id, search_console_connection_id, base_url, status, summary, finished_at
         ) VALUES ($1, $2, $3, $4, 'completed', $5, now())`,
        [id, body.tiendanubeConnectionId, body.searchConsoleConnectionId, base.toString(), JSON.stringify(summary)]
      );
      for (const analysis of analyses.values()) {
        await client.query(
          `INSERT INTO seo_url_records (
             id, audit_id, url, page_type, sources, recommendation, certainty, reasons, evidence, metadata
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [randomUUID(), id, analysis.url, analysis.pageType, JSON.stringify(analysis.evidence.sources),
            analysis.recommendation, analysis.certainty, JSON.stringify(analysis.reasons),
            JSON.stringify(analysis.evidence), JSON.stringify(analysis.metadata)]
        );
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
    return reply.code(201).send({ audit: { id, baseUrl: base.toString(), summary }, records: [...analyses.values()] });
  });

  app.get("/v1/seo/audits/:id", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const audit = await database.query("SELECT * FROM seo_audits WHERE id = $1", [id]);
    if (!audit.rowCount) return reply.code(404).send({ error: "seo_audit_not_found" });
    const [records, evidence] = await Promise.all([
      database.query("SELECT * FROM seo_url_records WHERE audit_id = $1 ORDER BY url", [id]),
      database.query("SELECT * FROM seo_external_evidence WHERE audit_id = $1 ORDER BY observed_at DESC", [id])
    ]);
    return { audit: audit.rows[0], records: records.rows, externalEvidence: evidence.rows };
  });

  app.delete("/v1/seo/audits/:id", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const result = await database.query("DELETE FROM seo_audits WHERE id = $1 RETURNING id", [id]);
    if (!result.rowCount) return reply.code(404).send({ error: "seo_audit_not_found" });
    return reply.code(204).send();
  });

  app.post("/v1/search-console/connections/:id/oauth/start", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const connection = await getConnectorConnection(id, "google-search-console");
    if (typeof connection.config.clientId !== "string") return reply.code(409).send({ error: "search_console_client_id_missing" });
    const state = randomBytes(32).toString("base64url");
    const stateHash = createHash("sha256").update(state).digest("hex");
    const pkce = createGooglePkce();
    const stateId = randomUUID();
    const redirectUri = `http://127.0.0.1:${config.apiPort}/oauth/google-search-console/callback`;
    const encryptedVerifier = vault.encrypt({ verifier: pkce.verifier }, `gsc-oauth:${stateId}`);
    await database.query(
      `INSERT INTO search_console_oauth_states (
         id, connection_id, state_hash, encrypted_verifier, redirect_uri, expires_at
       ) VALUES ($1, $2, $3, $4, $5, now() + interval '5 minutes')`,
      [stateId, id, stateHash, encryptedVerifier, redirectUri]
    );
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.search = new URLSearchParams({
      client_id: connection.config.clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: SEARCH_CONSOLE_SCOPE,
      access_type: "offline",
      prompt: "consent",
      state,
      code_challenge: pkce.challenge,
      code_challenge_method: "S256"
    }).toString();
    return { authorizationUrl: url.toString(), redirectUri, expiresInSeconds: 300 };
  });

  app.get("/oauth/google-search-console/callback", async (request, reply) => {
    const query = z.object({ state: z.string().min(20), code: z.string().min(1).max(2000) }).parse(request.query);
    const hash = createHash("sha256").update(query.state).digest("hex");
    const state = await database.query<{
      id: string; connection_id: string; encrypted_verifier: string; redirect_uri: string;
    }>(
      `UPDATE search_console_oauth_states SET consumed_at = now()
       WHERE state_hash = $1 AND consumed_at IS NULL AND expires_at > now() RETURNING *`,
      [hash]
    );
    if (!state.rowCount) return reply.code(400).send({ error: "oauth_state_invalid_or_expired" });
    const oauth = state.rows[0]!;
    const connection = await getConnectorConnection(oauth.connection_id, "google-search-console");
    const verifier = vault.decrypt(oauth.encrypted_verifier, `gsc-oauth:${oauth.id}`).verifier;
    if (!verifier || typeof connection.config.clientId !== "string") return reply.code(409).send({ error: "oauth_state_invalid" });
    try {
      const token = await exchangeGoogleCode({
        clientId: connection.config.clientId,
        code: query.code,
        verifier,
        redirectUri: oauth.redirect_uri,
        signal: AbortSignal.timeout(30_000)
      });
      const encrypted = vault.encrypt({ accessToken: token.accessToken, refreshToken: token.refreshToken }, `connection:${connection.id}`);
      const nextConfig = {
        ...connection.config,
        scopes: token.scopes,
        expiresAt: new Date(Date.now() + token.expiresIn * 1000).toISOString()
      };
      await database.query(
        "UPDATE connections SET status = 'connected', config = $2, encrypted_secrets = $3, updated_at = now() WHERE id = $1",
        [connection.id, nextConfig, encrypted]
      );
      return { status: "connected", connectionId: connection.id, scope: SEARCH_CONSOLE_SCOPE };
    } catch {
      await database.query("UPDATE connections SET status = 'error', updated_at = now() WHERE id = $1", [connection.id]);
      return reply.code(502).send({ error: "search_console_oauth_exchange_failed" });
    }
  });

  app.get("/v1/search-console/connections/:id/sites", async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    return getSearchConsoleClient(id).then((client) => client.listSites(AbortSignal.timeout(30_000)));
  });

  app.get("/v1/search-console/connections/:id/sitemaps", async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const { siteUrl } = z.object({ siteUrl: z.string().min(1).max(500) }).parse(request.query);
    return getSearchConsoleClient(id).then((client) => client.listSitemaps(siteUrl, AbortSignal.timeout(30_000)));
  });

  app.post("/v1/search-console/connections/:id/analytics", async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = searchAnalyticsSchema.parse(request.body);
    const { siteUrl, ...query } = body;
    const normalizedQuery = {
      startDate: query.startDate,
      endDate: query.endDate,
      ...(query.dimensions === undefined ? {} : { dimensions: query.dimensions }),
      ...(query.type === undefined ? {} : { type: query.type }),
      ...(query.rowLimit === undefined ? {} : { rowLimit: query.rowLimit }),
      ...(query.startRow === undefined ? {} : { startRow: query.startRow }),
      ...(query.aggregationType === undefined ? {} : { aggregationType: query.aggregationType }),
      ...(query.dimensionFilterGroups === undefined ? {} : {
        dimensionFilterGroups: query.dimensionFilterGroups.map((group) => ({
          ...(group.groupType === undefined ? {} : { groupType: group.groupType }),
          filters: group.filters.map((filter) => ({
            dimension: filter.dimension,
            expression: filter.expression,
            ...(filter.operator === undefined ? {} : { operator: filter.operator })
          }))
        }))
      })
    };
    return getSearchConsoleClient(id).then((client) => client.searchAnalytics(siteUrl, normalizedQuery, AbortSignal.timeout(60_000)));
  });

  app.post("/v1/search-console/connections/:id/inspect", async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = inspectUrlSchema.parse(request.body);
    const client = await getSearchConsoleClient(id);
    const result = await client.inspectUrl(body.siteUrl, body.inspectionUrl, body.languageCode, AbortSignal.timeout(60_000));
    const inspection = (result.inspectionResult as Record<string, unknown> | undefined) ?? {};
    const payload = {
      inspectionResultLink: inspection.inspectionResultLink ?? null,
      indexStatusResult: inspection.indexStatusResult ?? null,
      richResultsResult: inspection.richResultsResult ?? null
    };
    if (body.auditId) {
      await database.query(
        `INSERT INTO seo_external_evidence (
           id, audit_id, provider, evidence_type, subject, payload, observed_at
         ) VALUES ($1, $2, 'google-search-console', 'url-inspection', $3, $4, now())`,
        [randomUUID(), body.auditId, body.inspectionUrl, JSON.stringify(payload)]
      );
      const record = await database.query<{
        recommendation: "indexar" | "no_indexar" | "corregir" | "revisar";
        reasons: string[];
        evidence: Record<string, unknown>;
      }>("SELECT recommendation, reasons, evidence FROM seo_url_records WHERE audit_id = $1 AND url = $2", [body.auditId, body.inspectionUrl]);
      if (record.rowCount) {
        const indexStatus = (inspection.indexStatusResult as Record<string, unknown> | undefined) ?? {};
        const googleInspection = Object.fromEntries(
          ["verdict", "coverageState", "indexingState", "pageFetchState", "googleCanonical", "userCanonical", "lastCrawlTime"]
            .filter((key) => typeof indexStatus[key] === "string")
            .map((key) => [key, indexStatus[key] as string])
        );
        const updated = applyGoogleInspection(record.rows[0]!, googleInspection);
        await database.query(
          `UPDATE seo_url_records
           SET recommendation = $3, certainty = $4, reasons = $5, evidence = $6, updated_at = now()
           WHERE audit_id = $1 AND url = $2`,
          [body.auditId, body.inspectionUrl, updated.recommendation, updated.certainty,
            JSON.stringify(updated.reasons), JSON.stringify(updated.evidence)]
        );
      }
    }
    return { evidenceLevel: "verified_by_tool", observedAt: new Date().toISOString(), result: payload };
  });

  app.post("/v1/ubersuggest/connections/:id/oauth/session", async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = ubersuggestSessionSchema.parse(request.body);
    const connection = await getConnectorConnection(id, "ubersuggest");
    const encrypted = vault.encrypt({ accessToken: body.accessToken }, `connection:${connection.id}`);
    await database.query(
      "UPDATE connections SET status = 'connected', encrypted_secrets = $2, updated_at = now() WHERE id = $1",
      [id, encrypted]
    );
    return { status: "connected", endpoint: UBERSUGGEST_MCP_ENDPOINT };
  });

  app.get("/v1/ubersuggest/connections/:id/oauth/start", async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    await getConnectorConnection(id, "ubersuggest");
    return {
      endpoint: UBERSUGGEST_MCP_ENDPOINT,
      auth: "oauth-2.0",
      instruction: "Conecta el endpoint en un cliente MCP OAuth y entrega la sesion a esta aplicacion local."
    };
  });

  app.get("/v1/ubersuggest/connections/:id/tools", async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const client = await getUbersuggestClient(id);
    await client.initialize(AbortSignal.timeout(30_000));
    return { tools: await client.listReadOnlyTools(AbortSignal.timeout(30_000)) };
  });

  app.post("/v1/ubersuggest/connections/:id/tools/call", async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = z.object({
      name: z.string().min(1).max(200),
      arguments: z.record(z.string(), z.unknown()).default({}),
      auditId: z.string().uuid().optional(),
      subject: z.string().min(1).max(500).optional()
    }).parse(request.body);
    const client = await getUbersuggestClient(id);
    await client.initialize(AbortSignal.timeout(30_000));
    await client.listReadOnlyTools(AbortSignal.timeout(30_000));
    const result = await client.callReadOnlyTool(body.name, body.arguments, AbortSignal.timeout(60_000));
    if (body.auditId) {
      await database.query(
        `INSERT INTO seo_external_evidence (
           id, audit_id, provider, evidence_type, subject, payload, observed_at
         ) VALUES ($1, $2, 'ubersuggest', $3, $4, $5, now())`,
        [randomUUID(), body.auditId, body.name, body.subject ?? body.name, JSON.stringify({ result })]
      );
    }
    return { evidenceLevel: "requires_external_verification", observedAt: new Date().toISOString(), result };
  });

  app.post("/v1/figma/connections/:id/oauth/start", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const connection = await getConnectorConnection(id, "figma");
    if (connection.config.authMode !== "oauth" || typeof connection.config.clientId !== "string" || !connection.encrypted_secrets) {
      return reply.code(409).send({ error: "figma_oauth_not_configured" });
    }
    const state = randomBytes(32).toString("base64url");
    const stateHash = createHash("sha256").update(state).digest("hex");
    const pkce = createFigmaPkce();
    const stateId = randomUUID();
    const redirectUri = `http://127.0.0.1:${config.apiPort}/oauth/figma/callback`;
    await database.query(
      `INSERT INTO figma_oauth_states (id, connection_id, state_hash, encrypted_verifier, redirect_uri, expires_at)
       VALUES ($1, $2, $3, $4, $5, now() + interval '5 minutes')`,
      [stateId, id, stateHash, vault.encrypt({ verifier: pkce.verifier }, `figma-oauth:${stateId}`), redirectUri]
    );
    const scopes = [FIGMA_CONTENT_SCOPE, ...(connection.config.includeVariables === true ? ["file_variables:read"] : [])];
    const url = new URL("https://www.figma.com/oauth");
    url.search = new URLSearchParams({
      client_id: connection.config.clientId,
      redirect_uri: redirectUri,
      scope: scopes.join(","),
      state,
      response_type: "code",
      code_challenge: pkce.challenge,
      code_challenge_method: "S256"
    }).toString();
    return { authorizationUrl: url.toString(), redirectUri, scopes, expiresInSeconds: 300, browser: "external" };
  });

  app.get("/oauth/figma/callback", async (request, reply) => {
    const query = z.object({ state: z.string().min(20), code: z.string().min(1).max(2_000) }).parse(request.query);
    const stateHash = createHash("sha256").update(query.state).digest("hex");
    const state = await database.query<{
      id: string; connection_id: string; encrypted_verifier: string; redirect_uri: string;
    }>(
      `UPDATE figma_oauth_states SET consumed_at = now()
       WHERE state_hash = $1 AND consumed_at IS NULL AND expires_at > now() RETURNING *`,
      [stateHash]
    );
    if (!state.rowCount) return reply.code(400).send({ error: "oauth_state_invalid_or_expired" });
    const oauth = state.rows[0]!;
    const connection = await getConnectorConnection(oauth.connection_id, "figma");
    const currentSecrets = connection.encrypted_secrets
      ? vault.decrypt(connection.encrypted_secrets, `connection:${connection.id}`) : {};
    const verifier = vault.decrypt(oauth.encrypted_verifier, `figma-oauth:${oauth.id}`).verifier;
    if (!verifier || !currentSecrets.clientSecret || typeof connection.config.clientId !== "string") {
      return reply.code(409).send({ error: "figma_oauth_state_invalid" });
    }
    try {
      const token = await exchangeFigmaCode({
        clientId: connection.config.clientId,
        clientSecret: currentSecrets.clientSecret,
        code: query.code,
        verifier,
        redirectUri: oauth.redirect_uri,
        signal: AbortSignal.timeout(25_000)
      });
      if (!token.refreshToken) throw new FigmaError("oauth_response_invalid");
      const encrypted = vault.encrypt({
        clientSecret: currentSecrets.clientSecret,
        accessToken: token.accessToken,
        refreshToken: token.refreshToken
      }, `connection:${connection.id}`);
      const nextConfig = {
        ...connection.config,
        expiresAt: new Date(Date.now() + token.expiresIn * 1000).toISOString(),
        userId: token.userId
      };
      await database.query(
        "UPDATE connections SET status = 'connected', config = $2, encrypted_secrets = $3, updated_at = now() WHERE id = $1",
        [connection.id, nextConfig, encrypted]
      );
      return {
        status: "connected",
        connectionId: connection.id,
        scopes: [FIGMA_CONTENT_SCOPE, ...(connection.config.includeVariables === true ? ["file_variables:read"] : [])]
      };
    } catch {
      await database.query("UPDATE connections SET status = 'error', updated_at = now() WHERE id = $1", [connection.id]);
      return reply.code(502).send({ error: "figma_oauth_exchange_failed" });
    }
  });

  app.get("/v1/figma/inspections", async (request) => {
    const query = z.object({ connectionId: z.string().uuid().optional() }).parse(request.query ?? {});
    const result = query.connectionId
      ? await database.query("SELECT * FROM figma_inspections WHERE connection_id = $1 ORDER BY created_at DESC", [query.connectionId])
      : await database.query("SELECT * FROM figma_inspections ORDER BY created_at DESC");
    return { inspections: result.rows };
  });

  app.get("/v1/figma/inspections/:id", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const result = await database.query("SELECT * FROM figma_inspections WHERE id = $1", [id]);
    if (!result.rowCount) return reply.code(404).send({ error: "figma_inspection_not_found" });
    return { inspection: result.rows[0] };
  });

  app.post("/v1/figma/inspections", async (request, reply) => {
    const body = createFigmaInspectionSchema.parse(request.body);
    const target = parseFigmaUrl(body.fileUrl);
    const { client, connection } = await getFigmaClient(body.connectionId);
    if (body.includeVariables && connection.config.includeVariables !== true) {
      return reply.code(409).send({ error: "figma_variables_scope_not_configured" });
    }
    const inspected = await client.inspect(target, body.depth, AbortSignal.timeout(60_000));
    const nodeContainer = target.nodeId && inspected.file.nodes && typeof inspected.file.nodes === "object"
      ? (inspected.file.nodes as Record<string, unknown>)[target.nodeId] : null;
    const rootSource = target.nodeId
      ? nodeContainer && typeof nodeContainer === "object" ? (nodeContainer as Record<string, unknown>).document : null
      : inspected.file.document;
    if (!rootSource) return reply.code(422).send({ error: "figma_target_node_missing" });
    const context = deriveFigmaContext(sanitizeFigmaNode(rootSource));
    const variables = body.includeVariables
      ? sanitizeFigmaVariables(await client.getVariables(target.fileKey, AbortSignal.timeout(30_000)))
      : { available: false, reason: "not_requested_or_scope_unavailable" };
    const renderImages = inspected.render?.images && typeof inspected.render.images === "object"
      ? inspected.render.images as Record<string, unknown> : {};
    const temporaryRenderUrl = target.nodeId && typeof renderImages[target.nodeId] === "string"
      && /^https:\/\//u.test(renderImages[target.nodeId] as string) ? renderImages[target.nodeId] as string : null;
    const persistedContext = {
      ...context,
      variables,
      screenshot: {
        requested: Boolean(target.nodeId),
        available: Boolean(temporaryRenderUrl),
        persistedUrl: false,
        note: "temporary_figma_render_must_be_downloaded_and_verified_before_implementation"
      }
    };
    const proposal = inspected.selectionRequired
      ? { compatibility: "selection_required", strategy: "select_a_specific_node_before_component_mapping" }
      : proposeIpanemaComposition(context);
    const metadata = {
      name: typeof inspected.file.name === "string" ? inspected.file.name.slice(0, 500) : null,
      version: typeof inspected.file.version === "string" ? inspected.file.version.slice(0, 200) : null,
      lastModified: typeof inspected.file.lastModified === "string" ? inspected.file.lastModified : null,
      editorType: typeof inspected.file.editorType === "string" ? inspected.file.editorType.slice(0, 100) : null
    };
    const reviewHash = proposalHash(proposal);
    const id = randomUUID();
    const result = await database.query(
      `INSERT INTO figma_inspections (
         id, connection_id, source_url, file_key, node_id, status, file_metadata,
         design_context, proposal, review_hash, observed_at
       ) VALUES ($1, $2, $3, $4, $5, 'review', $6, $7, $8, $9, now()) RETURNING *`,
      [id, body.connectionId, target.sourceUrl, target.fileKey, target.nodeId,
        JSON.stringify(metadata), JSON.stringify(persistedContext), JSON.stringify(proposal), reviewHash]
    );
    return reply.code(201).send({ inspection: result.rows[0], temporaryRenderUrl });
  });

  app.patch("/v1/figma/inspections/:id/proposal", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = updateFigmaProposalSchema.parse(request.body);
    if (containsSensitiveKey(body.proposal)) return reply.code(400).send({ error: "proposal_contains_secret" });
    const reviewHash = proposalHash(body.proposal);
    const result = await database.query(
      `UPDATE figma_inspections SET proposal = $2, status = 'review', review_hash = $3,
         approved_hash = NULL, approved_at = NULL, reviewed_at = now(), updated_at = now()
       WHERE id = $1 AND status IN ('review', 'approved') RETURNING *`,
      [id, JSON.stringify(body.proposal), reviewHash]
    );
    if (!result.rowCount) return reply.code(409).send({ error: "figma_inspection_not_editable" });
    return { inspection: result.rows[0] };
  });

  app.post("/v1/figma/inspections/:id/approve", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = reviewHashSchema.parse(request.body);
    const result = await database.query(
      `UPDATE figma_inspections SET status = 'approved', approved_hash = review_hash,
         approved_at = now(), updated_at = now()
       WHERE id = $1 AND status = 'review' AND review_hash = $2 RETURNING *`,
      [id, body.reviewHash]
    );
    if (!result.rowCount) return reply.code(409).send({ error: "figma_review_hash_mismatch" });
    return { inspection: result.rows[0] };
  });

  app.post("/v1/figma/inspections/:id/reject", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const result = await database.query(
      `UPDATE figma_inspections SET status = 'rejected', approved_hash = NULL, updated_at = now()
       WHERE id = $1 AND status IN ('review', 'approved') RETURNING *`, [id]
    );
    if (!result.rowCount) return reply.code(409).send({ error: "figma_inspection_not_rejectable" });
    return { inspection: result.rows[0] };
  });

  app.delete("/v1/figma/inspections/:id", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const result = await database.query("DELETE FROM figma_inspections WHERE id = $1 RETURNING id", [id]);
    if (!result.rowCount) return reply.code(404).send({ error: "figma_inspection_not_found" });
    return reply.code(204).send();
  });

  app.get("/v1/quality/audits", async (request) => {
    const query = z.object({ targetFingerprint: z.string().regex(/^[0-9a-f]{64}$/u).optional() }).parse(request.query ?? {});
    const result = query.targetFingerprint
      ? await database.query<QualityAuditRow>(
        "SELECT * FROM quality_audits WHERE target_fingerprint = $1 ORDER BY created_at DESC", [query.targetFingerprint])
      : await database.query<QualityAuditRow>("SELECT * FROM quality_audits ORDER BY created_at DESC");
    return { audits: result.rows };
  });

  app.get("/v1/quality/audits/:id", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const [audit, comparisons] = await Promise.all([
      database.query<QualityAuditRow>("SELECT * FROM quality_audits WHERE id = $1", [id]),
      database.query("SELECT * FROM quality_comparisons WHERE before_audit_id = $1 OR after_audit_id = $1 ORDER BY created_at DESC", [id])
    ]);
    if (!audit.rowCount) return reply.code(404).send({ error: "quality_audit_not_found" });
    return { audit: audit.rows[0], comparisons: comparisons.rows };
  });

  app.post("/v1/quality/audits", async (request, reply) => {
    const body = createQualityAuditSchema.parse(request.body);
    const analyzed = analyzeQualityEvidence({
      targetUrl: body.targetUrl,
      profile: body.profile as QualityProfile,
      metrics: body.metrics as MetricInput[],
      requests: body.requests as NetworkRequestInput[],
      accessibilityIssues: body.accessibilityIssues as AccessibilityIssueInput[],
      manualAccessibility: body.manualAccessibility as ManualAccessibilityCheck[],
      viewports: body.viewports as ResponsiveViewportInput[],
      observedAt: body.observedAt
    });
    const id = randomUUID();
    const result = await database.query<QualityAuditRow>(
      `INSERT INTO quality_audits (
         id, target_url, target_fingerprint, status, profile, metrics, network_summary,
         accessibility_summary, responsive_summary, findings, evidence_summary, observed_at
       ) VALUES ($1, $2, $3, 'completed', $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *`,
      [id, analyzed.target.displayUrl, analyzed.target.fingerprint,
        JSON.stringify(analyzed.profile), JSON.stringify(analyzed.metrics), JSON.stringify(analyzed.network),
        JSON.stringify(analyzed.accessibility), JSON.stringify(analyzed.responsive), JSON.stringify(analyzed.findings),
        JSON.stringify(analyzed.evidenceSummary), body.observedAt]
    );
    return reply.code(201).send({ audit: result.rows[0] });
  });

  app.post("/v1/quality/comparisons", async (request, reply) => {
    const body = z.object({ beforeAuditId: z.string().uuid(), afterAuditId: z.string().uuid() })
      .refine((value) => value.beforeAuditId !== value.afterAuditId, "audits_must_differ")
      .parse(request.body);
    const audits = await database.query<QualityAuditRow>(
      "SELECT * FROM quality_audits WHERE id = ANY($1::uuid[])", [[body.beforeAuditId, body.afterAuditId]]
    );
    if (audits.rowCount !== 2) return reply.code(404).send({ error: "quality_audit_not_found" });
    const byId = new Map(audits.rows.map((audit) => [audit.id, audit]));
    const before = hydrateQualityAudit(byId.get(body.beforeAuditId)!);
    const after = hydrateQualityAudit(byId.get(body.afterAuditId)!);
    let comparison: ReturnType<typeof compareQualityAudits>;
    try { comparison = compareQualityAudits(before, after); }
    catch (error) {
      if (error instanceof Error && error.message === "quality_profiles_incompatible") {
        return reply.code(409).send({ error: "quality_profiles_incompatible" });
      }
      throw error;
    }
    const id = randomUUID();
    const result = await database.query(
      `INSERT INTO quality_comparisons (id, before_audit_id, after_audit_id, status, result)
       VALUES ($1, $2, $3, 'comparable', $4)
       ON CONFLICT (before_audit_id, after_audit_id)
       DO UPDATE SET status = EXCLUDED.status, result = EXCLUDED.result
       RETURNING *`,
      [id, body.beforeAuditId, body.afterAuditId, JSON.stringify(comparison)]
    );
    return reply.code(201).send({ comparison: result.rows[0] });
  });

  app.delete("/v1/quality/audits/:id", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const result = await database.query("DELETE FROM quality_audits WHERE id = $1 RETURNING id", [id]);
    if (!result.rowCount) return reply.code(404).send({ error: "quality_audit_not_found" });
    return reply.code(204).send();
  });

  app.get("/v1/provider-profiles", async () => {
    const result = await database.query<ProviderProfileRow>(
      "SELECT * FROM provider_profiles ORDER BY created_at DESC"
    );
    return { profiles: result.rows };
  });

  app.post("/v1/provider-profiles", async (request, reply) => {
    const body = createProviderProfileSchema.parse(request.body);
    if (containsSensitiveKey(body.config)) {
      return reply.code(400).send({ error: "secrets_must_use_connection" });
    }
    if (body.connectionId) {
      const connection = await database.query<{ provider: string }>(
        "SELECT provider FROM connections WHERE id = $1",
        [body.connectionId]
      );
      if (!connection.rowCount) return reply.code(400).send({ error: "connection_not_found" });
      if (connection.rows[0]!.provider !== body.provider) {
        return reply.code(400).send({ error: "provider_connection_mismatch" });
      }
    }
    if (body.provider === "mock" && body.connectionId) {
      return reply.code(400).send({ error: "mock_connection_not_allowed" });
    }
    const id = randomUUID();
    const result = await database.query<ProviderProfileRow>(
      `INSERT INTO provider_profiles (id, provider, label, model, connection_id, enabled, config)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [id, body.provider, body.label, body.model, body.connectionId, body.enabled, body.config]
    );
    return reply.code(201).send({ profile: result.rows[0] });
  });

  app.patch("/v1/provider-profiles/:id", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = updateProviderProfileSchema.parse(request.body);
    if (body.config && containsSensitiveKey(body.config)) {
      return reply.code(400).send({ error: "secrets_must_use_connection" });
    }
    const currentResult = await database.query<ProviderProfileRow>(
      "SELECT * FROM provider_profiles WHERE id = $1",
      [id]
    );
    if (!currentResult.rowCount) return reply.code(404).send({ error: "provider_profile_not_found" });
    const current = currentResult.rows[0]!;
    const connectionId = body.connectionId === undefined ? current.connection_id : body.connectionId;
    if (connectionId) {
      const connection = await database.query<{ provider: string }>(
        "SELECT provider FROM connections WHERE id = $1",
        [connectionId]
      );
      if (!connection.rowCount) return reply.code(400).send({ error: "connection_not_found" });
      if (connection.rows[0]!.provider !== current.provider) {
        return reply.code(400).send({ error: "provider_connection_mismatch" });
      }
    }
    if (current.provider === "mock" && connectionId) {
      return reply.code(400).send({ error: "mock_connection_not_allowed" });
    }
    const result = await database.query<ProviderProfileRow>(
      `UPDATE provider_profiles
       SET label = $2, model = $3, connection_id = $4, enabled = $5, config = $6, updated_at = now()
       WHERE id = $1 RETURNING *`,
      [id, body.label ?? current.label, body.model ?? current.model, connectionId,
        body.enabled ?? current.enabled, body.config ?? current.config]
    );
    return { profile: result.rows[0] };
  });

  app.delete("/v1/provider-profiles/:id", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    try {
      const result = await database.query("DELETE FROM provider_profiles WHERE id = $1 RETURNING id", [id]);
      if (!result.rowCount) return reply.code(404).send({ error: "provider_profile_not_found" });
      return reply.code(204).send();
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "23503") {
        return reply.code(409).send({ error: "provider_profile_in_use" });
      }
      throw error;
    }
  });

  app.get("/v1/orchestration-runs", async () => {
    const result = await database.query<OrchestrationRunRow>(
      "SELECT * FROM orchestration_runs ORDER BY created_at DESC"
    );
    return { runs: result.rows };
  });

  app.get("/v1/orchestration-runs/:id", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const run = await findRun(id);
    if (!run) return reply.code(404).send({ error: "orchestration_run_not_found" });
    return runDetail(run);
  });

  app.post("/v1/orchestration-runs", async (request, reply) => {
    const body = createOrchestrationRunSchema.parse(request.body);
    validatePlan(body.steps, body.requireIndependentReview);

    const existing = await database.query<OrchestrationRunRow>(
      "SELECT * FROM orchestration_runs WHERE idempotency_key = $1",
      [body.idempotencyKey]
    );
    if (existing.rowCount) {
      const run = existing.rows[0]!;
      if (["queued", "running"].includes(run.status)) await enqueueRun(run.id);
      return reply.code(200).send(await runDetail(run));
    }

    const profileIds = [...new Set(body.steps.map((step) => step.providerProfileId))];
    const profileResult = await database.query<{ id: string; enabled: boolean }>(
      "SELECT id, enabled FROM provider_profiles WHERE id = ANY($1::uuid[])",
      [profileIds]
    );
    const profiles = new Map(profileResult.rows.map((profile) => [profile.id, profile]));
    const missing = profileIds.filter((id) => !profiles.has(id));
    if (missing.length) return reply.code(400).send({ error: "provider_profile_not_found", ids: missing });
    const disabled = profileIds.filter((id) => !profiles.get(id)!.enabled);
    if (disabled.length) return reply.code(400).send({ error: "provider_profile_disabled", ids: disabled });

    const runId = randomUUID();
    const client = await database.connect();
    let run!: OrchestrationRunRow;
    try {
      await client.query("BEGIN");
      const runResult = await client.query<OrchestrationRunRow>(
        `INSERT INTO orchestration_runs (
           id, idempotency_key, objective, status, require_independent_review,
           max_input_tokens, max_output_tokens
         ) VALUES ($1, $2, $3, 'queued', $4, $5, $6)
         RETURNING *`,
        [runId, body.idempotencyKey, body.objective, body.requireIndependentReview,
          body.maxInputTokens, body.maxOutputTokens]
      );
      run = runResult.rows[0]!;
      for (const [sequence, step] of body.steps.entries()) {
        await client.query(
          `INSERT INTO orchestration_steps (
             id, run_id, step_key, sequence, agent_id, provider_profile_id, status,
             dependencies, prompt, tool_names, requires_approval, max_attempts, timeout_ms
           ) VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7, $8, $9, $10, $11, $12)`,
          [randomUUID(), runId, step.key, sequence, step.agentId, step.providerProfileId,
            JSON.stringify(step.dependsOn), step.prompt, JSON.stringify(step.tools),
            step.requiresApproval, step.maxAttempts, step.timeoutMs]
        );
      }
      await client.query(
        "INSERT INTO orchestration_events (run_id, event_type, payload) VALUES ($1, 'run.queued', $2)",
        [runId, { stepCount: body.steps.length }]
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      if (typeof error === "object" && error !== null && "code" in error && error.code === "23505") {
        const raced = await database.query<OrchestrationRunRow>(
          "SELECT * FROM orchestration_runs WHERE idempotency_key = $1",
          [body.idempotencyKey]
        );
        if (raced.rowCount) return reply.code(200).send(await runDetail(raced.rows[0]!));
      }
      throw error;
    } finally {
      client.release();
    }
    await enqueueRun(run.id);
    return reply.code(202).send(await runDetail(run));
  });

  app.post("/v1/orchestration-runs/:id/cancel", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const run = await findRun(id);
    if (!run) return reply.code(404).send({ error: "orchestration_run_not_found" });
    if (["completed", "failed", "cancelled", "rejected"].includes(run.status)) {
      return { run };
    }
    const result = await database.query<OrchestrationRunRow>(
      `UPDATE orchestration_runs SET cancellation_requested = true, updated_at = now()
       WHERE id = $1 RETURNING *`,
      [id]
    );
    await database.query(
      "INSERT INTO orchestration_events (run_id, event_type) VALUES ($1, 'run.cancellation_requested')",
      [id]
    );
    await enqueueRun(id);
    return reply.code(202).send({ run: result.rows[0] });
  });

  app.post("/v1/orchestration-runs/:runId/steps/:stepKey/approve", async (request, reply) => {
    const { runId, stepKey } = z.object({
      runId: z.string().uuid(),
      stepKey: z.string().min(1).max(64)
    }).parse(request.params);
    const approved = await database.query(
      `UPDATE orchestration_steps SET status = 'completed', updated_at = now()
       WHERE run_id = $1 AND step_key = $2 AND status = 'waiting_approval'
       RETURNING id`,
      [runId, stepKey]
    );
    if (!approved.rowCount) {
      const run = await findRun(runId);
      return reply.code(run ? 409 : 404).send({
        error: run ? "step_not_waiting_approval" : "orchestration_run_not_found"
      });
    }
    await database.query(
      `UPDATE orchestration_runs SET status = 'queued', updated_at = now()
       WHERE id = $1 AND status = 'waiting_approval'`,
      [runId]
    );
    await database.query(
      `INSERT INTO orchestration_events (run_id, step_id, event_type, payload)
       VALUES ($1, $2, 'step.approved', $3)`,
      [runId, approved.rows[0]!.id, { stepKey }]
    );
    await enqueueRun(runId);
    const run = await findRun(runId);
    return reply.code(202).send(await runDetail(run!));
  });

  app.post("/v1/orchestration-runs/:runId/steps/:stepKey/reject", async (request, reply) => {
    const { runId, stepKey } = z.object({
      runId: z.string().uuid(),
      stepKey: z.string().min(1).max(64)
    }).parse(request.params);
    const client = await database.connect();
    try {
      await client.query("BEGIN");
      const rejected = await client.query(
        `UPDATE orchestration_steps SET status = 'rejected', finished_at = now(), updated_at = now()
         WHERE run_id = $1 AND step_key = $2 AND status = 'waiting_approval' RETURNING id`,
        [runId, stepKey]
      );
      if (!rejected.rowCount) {
        await client.query("ROLLBACK");
        const run = await findRun(runId);
        return reply.code(run ? 409 : 404).send({
          error: run ? "step_not_waiting_approval" : "orchestration_run_not_found"
        });
      }
      await client.query(
        `UPDATE orchestration_steps SET status = 'cancelled', finished_at = now(), updated_at = now()
         WHERE run_id = $1 AND status = 'pending'`,
        [runId]
      );
      await client.query(
        `UPDATE orchestration_runs SET status = 'rejected', finished_at = now(), updated_at = now()
         WHERE id = $1`,
        [runId]
      );
      await client.query(
        `INSERT INTO orchestration_events (run_id, step_id, event_type, payload)
         VALUES ($1, $2, 'step.rejected', $3)`,
        [runId, rejected.rows[0]!.id, { stepKey }]
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    const run = await findRun(runId);
    return runDetail(run!);
  });

  app.delete("/v1/orchestration-runs/:id", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const result = await database.query(
      `DELETE FROM orchestration_runs WHERE id = $1
       AND status IN ('completed', 'failed', 'cancelled', 'rejected') RETURNING id`,
      [id]
    );
    if (!result.rowCount) {
      const run = await findRun(id);
      return reply.code(run ? 409 : 404).send({
        error: run ? "orchestration_run_not_terminal" : "orchestration_run_not_found"
      });
    }
    return reply.code(204).send();
  });

  app.get("/v1/projects", async () => {
    const result = await database.query<ProjectRow>("SELECT * FROM projects ORDER BY created_at DESC");
    return { projects: result.rows.map(serializeProject) };
  });

  app.post("/v1/projects", async (request, reply) => {
    const body = createProjectSchema.parse(request.body);
    const resolved = await gitInspector.resolveAndInspect(body.path);
    const id = randomUUID();
    try {
      const result = await database.query<ProjectRow>(
        `INSERT INTO projects (id, name, relative_path, remote_origin, push_policy)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [id, body.name, resolved.relativePath, resolved.inspection.remoteOrigin, body.pushPolicy]
      );
      return reply.code(201).send({
        project: serializeProject(result.rows[0]!),
        inspection: resolved.inspection
      });
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "23505") {
        return reply.code(409).send({ error: "project_already_registered" });
      }
      throw error;
    }
  });

  app.get("/v1/projects/:id/inspect", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const result = await database.query<ProjectRow>("SELECT * FROM projects WHERE id = $1", [id]);
    if (!result.rowCount) return reply.code(404).send({ error: "project_not_found" });
    const project = result.rows[0]!;
    const resolved = await gitInspector.inspectRelative(project.relative_path);
    await database.query(
      "UPDATE projects SET remote_origin = $2, updated_at = now() WHERE id = $1",
      [id, resolved.inspection.remoteOrigin]
    );
    return { project: serializeProject(project), inspection: resolved.inspection };
  });

  app.delete("/v1/projects/:id", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const result = await database.query("DELETE FROM projects WHERE id = $1 RETURNING id", [id]);
    if (!result.rowCount) return reply.code(404).send({ error: "project_not_found" });
    return reply.code(204).send();
  });

  app.get("/v1/workspaces", async () => {
    const result = await database.query<WorkspaceRow>("SELECT * FROM workspaces ORDER BY created_at DESC");
    return { workspaces: result.rows.map(serializeWorkspace) };
  });

  app.get("/v1/workspaces/:id", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const workspace = await findWorkspace(id);
    if (!workspace) return reply.code(404).send({ error: "workspace_not_found" });
    return { workspace: serializeWorkspace(workspace) };
  });

  app.post("/v1/workspaces", async (request, reply) => {
    const body = createWorkspaceSchema.parse(request.body);
    const allowedPaths = [...new Set(body.allowedPaths.map(validateAllowedPath))];
    const projectResult = await database.query<ProjectRow>("SELECT * FROM projects WHERE id = $1", [body.projectId]);
    if (!projectResult.rowCount) return reply.code(404).send({ error: "project_not_found" });
    const project = projectResult.rows[0]!;
    const inspected = await gitInspector.inspectRelative(project.relative_path);
    if (!inspected.inspection.head) {
      return reply.code(400).send({ error: "project_has_no_commits" });
    }
    const id = randomUUID();
    const branchName = workspaceManager.branchName(id);
    await database.query(
      `INSERT INTO workspaces (
         id, project_id, status, branch_name, base_sha, allowed_paths, push_policy
       ) VALUES ($1, $2, 'prepared', $3, $4, $5, $6)`,
      [id, project.id, branchName, inspected.inspection.head, JSON.stringify(allowedPaths), project.push_policy]
    );
    try {
      await workspaceManager.create({
        id,
        projectRelativePath: project.relative_path,
        baseSha: inspected.inspection.head,
        remoteOrigin: inspected.inspection.remoteOrigin
      });
      const updated = await database.query<WorkspaceRow>(
        `UPDATE workspaces SET status = 'active', updated_at = now()
         WHERE id = $1 AND status = 'prepared' RETURNING *`,
        [id]
      );
      return reply.code(201).send({ workspace: serializeWorkspace(updated.rows[0]!) });
    } catch (error) {
      await database.query(
        `UPDATE workspaces SET status = 'failed', push_error = $2, updated_at = now() WHERE id = $1`,
        [id, { code: error instanceof WorkspaceError ? error.code : "workspace_creation_failed" }]
      );
      throw error;
    }
  });

  app.post("/v1/workspaces/:id/submit", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const workspace = await findWorkspace(id);
    if (!workspace) return reply.code(404).send({ error: "workspace_not_found" });
    if (!["active", "review", "approved"].includes(workspace.status)) {
      return reply.code(409).send({ error: "workspace_state_conflict", status: workspace.status });
    }
    const review = await workspaceManager.prepareReview(id, workspace.allowed_paths);
    const updated = await database.query<WorkspaceRow>(
      `UPDATE workspaces
       SET status = 'review', review_hash = $2, approved_hash = NULL,
           reviewed_at = now(), approved_at = NULL, updated_at = now()
       WHERE id = $1 AND status IN ('active', 'review', 'approved') RETURNING *`,
      [id, review.hash]
    );
    if (!updated.rowCount) return reply.code(409).send({ error: "workspace_state_conflict" });
    return { workspace: serializeWorkspace(updated.rows[0]!), review };
  });

  // Lectura de evidencia para la aprobacion humana. Solo acepta el UUID de un workspace
  // registrado y delega en WorkspaceManager, por lo que nunca recibe rutas del cliente.
  app.get("/v1/workspaces/:id/review", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const workspace = await findWorkspace(id);
    if (!workspace) return reply.code(404).send({ error: "workspace_not_found" });
    if (workspace.status !== "review") {
      return reply.code(409).send({ error: "workspace_state_conflict", status: workspace.status });
    }
    const review = await workspaceManager.prepareReview(id, workspace.allowed_paths);
    return buildWorkspaceReviewPayload({
      workspaceId: id,
      status: workspace.status,
      storedReviewHash: workspace.review_hash,
      review
    });
  });

  app.post("/v1/workspaces/:id/approve", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = reviewHashSchema.parse(request.body);
    const workspace = await findWorkspace(id);
    if (!workspace) return reply.code(404).send({ error: "workspace_not_found" });
    if (workspace.status !== "review" || workspace.review_hash !== body.reviewHash) {
      return reply.code(409).send({ error: "review_hash_mismatch" });
    }
    const current = await workspaceManager.prepareReview(id, workspace.allowed_paths);
    if (current.hash !== body.reviewHash) {
      return reply.code(409).send({ error: "approval_invalidated", currentReviewHash: current.hash });
    }
    const updated = await database.query<WorkspaceRow>(
      `UPDATE workspaces
       SET status = 'approved', approved_hash = $2, approved_at = now(), updated_at = now()
       WHERE id = $1 AND status = 'review' AND review_hash = $2 RETURNING *`,
      [id, body.reviewHash]
    );
    if (!updated.rowCount) return reply.code(409).send({ error: "workspace_state_conflict" });
    return { workspace: serializeWorkspace(updated.rows[0]!) };
  });

  app.post("/v1/workspaces/:id/reject", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const updated = await database.query<WorkspaceRow>(
      `UPDATE workspaces SET status = 'rejected', approved_hash = NULL, updated_at = now()
       WHERE id = $1 AND status IN ('active', 'review', 'approved') RETURNING *`,
      [id]
    );
    if (!updated.rowCount) {
      const existing = await findWorkspace(id);
      return reply.code(existing ? 409 : 404).send({
        error: existing ? "workspace_state_conflict" : "workspace_not_found"
      });
    }
    return { workspace: serializeWorkspace(updated.rows[0]!) };
  });

  app.post("/v1/workspaces/:id/commit", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = commitWorkspaceSchema.parse(request.body);
    const workspace = await findWorkspace(id);
    if (!workspace) return reply.code(404).send({ error: "workspace_not_found" });
    if (workspace.status !== "approved" || !workspace.approved_hash) {
      return reply.code(409).send({ error: "workspace_not_approved" });
    }
    const commitSha = await workspaceManager.commit(
      id,
      workspace.allowed_paths,
      workspace.approved_hash,
      body.message
    );
    const updated = await database.query<WorkspaceRow>(
      `UPDATE workspaces
       SET status = 'committed', commit_sha = $2, committed_at = now(), updated_at = now()
       WHERE id = $1 AND status = 'approved' AND approved_hash = $3 RETURNING *`,
      [id, commitSha, workspace.approved_hash]
    );
    if (!updated.rowCount) return reply.code(409).send({ error: "workspace_state_conflict" });
    return { workspace: serializeWorkspace(updated.rows[0]!) };
  });

  app.post("/v1/workspaces/:id/push", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const workspace = await findWorkspace(id);
    if (!workspace) return reply.code(404).send({ error: "workspace_not_found" });
    if (workspace.status !== "committed") {
      return reply.code(409).send({ error: "workspace_not_committed" });
    }
    try {
      await workspaceManager.push(id);
    } catch (error) {
      const code = error instanceof WorkspaceError ? error.code : "push_failed";
      await database.query(
        `UPDATE workspaces SET push_error = $2, updated_at = now()
         WHERE id = $1 AND status = 'committed'`,
        [id, { code }]
      );
      return reply.code(502).send({ error: code, retryable: true });
    }
    const updated = await database.query<WorkspaceRow>(
      `UPDATE workspaces
       SET status = 'pushed', push_error = NULL, pushed_at = now(), updated_at = now()
       WHERE id = $1 AND status = 'committed' RETURNING *`,
      [id]
    );
    if (!updated.rowCount) return reply.code(409).send({ error: "workspace_state_conflict" });
    return { workspace: serializeWorkspace(updated.rows[0]!) };
  });

  app.post("/v1/workspaces/:id/cleanup", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = cleanupWorkspaceSchema.parse(request.body ?? {});
    const workspace = await findWorkspace(id);
    if (!workspace) return reply.code(404).send({ error: "workspace_not_found" });
    if (["active", "review", "approved", "committed", "prepared"].includes(workspace.status) && !body.confirmDiscard) {
      return reply.code(409).send({ error: "discard_confirmation_required" });
    }
    if (workspace.status === "cleaned") return { workspace: serializeWorkspace(workspace) };
    await workspaceManager.cleanup(id);
    const updated = await database.query<WorkspaceRow>(
      `UPDATE workspaces SET status = 'cleaned', cleaned_at = now(), updated_at = now()
       WHERE id = $1 RETURNING *`,
      [id]
    );
    return { workspace: serializeWorkspace(updated.rows[0]!) };
  });

  app.delete("/v1/workspaces/:id", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const result = await database.query(
      "DELETE FROM workspaces WHERE id = $1 AND status = 'cleaned' RETURNING id",
      [id]
    );
    if (!result.rowCount) {
      const existing = await findWorkspace(id);
      return reply.code(existing ? 409 : 404).send({
        error: existing ? "workspace_must_be_cleaned" : "workspace_not_found"
      });
    }
    return reply.code(204).send();
  });

  app.get("/v1/reports", async (request) => {
    const query = z.object({
      sourceKind: z.enum(reportSourceKinds).optional(),
      sourceId: z.string().uuid().optional()
    }).parse(request.query ?? {});
    const result = query.sourceKind && query.sourceId
      ? await database.query(
        `SELECT id, source_kind, source_id, report_type, title, summary, status, schema_version,
                provenance, created_at FROM reports
         WHERE source_kind = $1 AND source_id = $2 ORDER BY created_at DESC`, [query.sourceKind, query.sourceId])
      : query.sourceKind
        ? await database.query(
          `SELECT id, source_kind, source_id, report_type, title, summary, status, schema_version,
                  provenance, created_at FROM reports
           WHERE source_kind = $1 ORDER BY created_at DESC`, [query.sourceKind])
        : await database.query(
          `SELECT id, source_kind, source_id, report_type, title, summary, status, schema_version,
                  provenance, created_at FROM reports ORDER BY created_at DESC`);
    return { reports: result.rows };
  });

  app.get("/v1/reports/:id", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const [report, artifacts] = await Promise.all([
      database.query("SELECT * FROM reports WHERE id = $1", [id]),
      database.query(
        "SELECT format, mime_type, relative_path, sha256, byte_size, created_at FROM report_artifacts WHERE report_id = $1 ORDER BY format", [id])
    ]);
    if (!report.rowCount) return reply.code(404).send({ error: "report_not_found" });
    return { report: report.rows[0], artifacts: artifacts.rows };
  });

  app.post("/v1/reports", async (request, reply) => {
    const body = createReportSchema.parse(request.body);
    const source = await loadReportSnapshot(database, body.sourceKind, body.sourceId);
    const id = randomUUID();
    const generatedAt = new Date().toISOString();
    const document = createReportDocument({
      id,
      type: body.sourceKind,
      title: body.title ?? source.defaultTitle,
      summary: body.summary ?? source.defaultSummary,
      generatedAt,
      sourceId: body.sourceId,
      snapshot: source.snapshot
    });
    const manifest = await reportArtifacts.write(id, renderReportArtifacts(document));
    const client = await database.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `INSERT INTO reports (
           id, task_id, report_type, title, summary, data, artifact_path,
           source_kind, source_id, status, schema_version, provenance
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'completed', 1, $10)`,
        [id, body.sourceKind === "task" ? body.sourceId : null, body.sourceKind, document.title,
          document.summary, JSON.stringify(document), manifest.find((item) => item.format === "json")!.relativePath,
          body.sourceKind, body.sourceId, JSON.stringify(document.provenance)]
      );
      for (const artifact of manifest) {
        await client.query(
          `INSERT INTO report_artifacts (id, report_id, format, mime_type, relative_path, sha256, byte_size)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [randomUUID(), id, artifact.format, artifact.mimeType, artifact.relativePath, artifact.sha256, artifact.byteSize]
        );
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      await reportArtifacts.remove(id);
      throw error;
    } finally {
      client.release();
    }
    return reply.code(201).send({ report: document, artifacts: manifest });
  });

  app.get("/v1/reports/:id/artifacts/:format", async (request, reply) => {
    const params = z.object({ id: z.string().uuid(), format: reportFormatSchema }).parse(request.params);
    const artifact = await database.query<{ mime_type: string; sha256: string }>(
      "SELECT mime_type, sha256 FROM report_artifacts WHERE report_id = $1 AND format = $2", [params.id, params.format]
    );
    if (!artifact.rowCount) return reply.code(404).send({ error: "report_artifact_not_found" });
    const file = await reportArtifacts.read(params.id, params.format as ReportFormat);
    return reply.header("X-Content-Type-Options", "nosniff")
      .header("ETag", `\"sha256-${artifact.rows[0]!.sha256}\"`)
      .type(file.mimeType)
      .send(file.contents);
  });

  app.delete("/v1/reports/:id", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const existing = await database.query("SELECT id FROM reports WHERE id = $1", [id]);
    if (!existing.rowCount) return reply.code(404).send({ error: "report_not_found" });
    await reportArtifacts.remove(id);
    await database.query("DELETE FROM reports WHERE id = $1", [id]);
    return reply.code(204).send();
  });

  app.get("/v1/export", async () => buildPortableBundle(database));

  app.get("/v1/recovery/imports", async () => {
    const [imports, selections] = await Promise.all([
      database.query(
        "SELECT id, bundle_hash, schema_version, status, summary, created_at, rolled_back_at FROM recovery_imports ORDER BY created_at DESC"),
      database.query(
        `SELECT id, import_id, name, remote_origin, push_policy, status, project_id, created_at, resolved_at
         FROM recovery_project_selections ORDER BY created_at`)
    ]);
    return { imports: imports.rows, projectSelections: selections.rows };
  });

  app.get("/v1/recovery/imports/:id", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const [importResult, selections] = await Promise.all([
      database.query(
        "SELECT id, bundle_hash, schema_version, status, summary, created_at, rolled_back_at FROM recovery_imports WHERE id = $1", [id]),
      database.query(
        `SELECT id, import_id, name, remote_origin, push_policy, status, project_id, created_at, resolved_at
         FROM recovery_project_selections WHERE import_id = $1 ORDER BY created_at`, [id])
    ]);
    if (!importResult.rowCount) return reply.code(404).send({ error: "recovery_import_not_found" });
    return { import: importResult.rows[0], projectSelections: selections.rows };
  });

  app.post("/v1/recovery/imports", async (request, reply) => {
    const bundle = validatePortableBundle(request.body);
    if (bundle.connections.some((connection) => !connectors.some((connector) => connector.id === connection.provider))) {
      return reply.code(400).send({ error: "portable_unknown_provider" });
    }
    const imported = await applyPortableBundle(database, bundle);
    return reply.code(imported.idempotent ? 200 : 201).send(imported);
  });

  app.post("/v1/recovery/projects/:id/select", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = resolveRecoveryProjectSchema.parse(request.body);
    const selectionResult = await database.query<{
      id: string; import_id: string; name: string; remote_origin: string | null; push_policy: "always" | "manual";
      status: "pending" | "resolved"; project_id: string | null;
    }>(
      `SELECT s.* FROM recovery_project_selections s
       JOIN recovery_imports i ON i.id = s.import_id
       WHERE s.id = $1 AND i.status = 'applied'`, [id]);
    const selection = selectionResult.rows[0];
    if (!selection) return reply.code(404).send({ error: "recovery_project_selection_not_found" });
    if (selection.status === "resolved") return { selection };
    const resolved = await gitInspector.resolveAndInspect(body.path);
    const expectedRemote = sanitizePortableRemote(selection.remote_origin);
    const observedRemote = sanitizePortableRemote(resolved.inspection.remoteOrigin);
    if (expectedRemote && expectedRemote !== observedRemote && !body.confirmRemoteMismatch) {
      return reply.code(409).send({
        error: "recovery_project_remote_mismatch",
        expectedRemote,
        observedRemote,
        confirmationRequired: true
      });
    }
    const projectId = randomUUID();
    const client = await database.connect();
    try {
      await client.query("BEGIN");
      const locked = await client.query<{ status: string; project_id: string | null }>(
        "SELECT status, project_id FROM recovery_project_selections WHERE id = $1 FOR UPDATE", [id]);
      if (!locked.rows[0]) throw new RecoveryError("recovery_project_selection_not_found");
      if (locked.rows[0]?.status === "resolved") {
        await client.query("COMMIT");
        return { selection: { id, status: "resolved", project_id: locked.rows[0].project_id } };
      }
      await client.query(
        `INSERT INTO projects (id, name, relative_path, remote_origin, push_policy)
         VALUES ($1, $2, $3, $4, $5)`,
        [projectId, selection.name, resolved.relativePath, resolved.inspection.remoteOrigin, selection.push_policy]
      );
      const updated = await client.query(
        `UPDATE recovery_project_selections
         SET status = 'resolved', project_id = $2, resolved_at = now()
         WHERE id = $1 RETURNING *`, [id, projectId]);
      await client.query("COMMIT");
      return { selection: updated.rows[0], project: { id: projectId, name: selection.name, remoteOrigin: resolved.inspection.remoteOrigin } };
    } catch (error) {
      await client.query("ROLLBACK");
      if (typeof error === "object" && error !== null && "code" in error && error.code === "23505") {
        return reply.code(409).send({ error: "project_already_registered" });
      }
      throw error;
    } finally {
      client.release();
    }
  });

  app.delete("/v1/recovery/imports/:id", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const query = z.object({ purge: z.enum(["true"]).optional() }).parse(request.query ?? {});
    const rolledBack = await rollbackPortableImport(database, id);
    if (query.purge === "true") {
      await database.query("DELETE FROM recovery_imports WHERE id = $1 AND status = 'rolled_back'", [id]);
      return reply.code(204).send();
    }
    return rolledBack;
  });

  app.post("/v1/tasks", async (request, reply) => {
    const body = createTaskSchema.parse(request.body);
    if (!agents.some((agent) => agent.id === body.agentId)) {
      return reply.code(400).send({ error: "unknown_agent" });
    }
    const id = randomUUID();
    const timeoutMs = body.timeoutMs ?? config.taskTimeoutMs;
    await database.query(
      `INSERT INTO tasks (id, agent_id, status, input, timeout_ms)
       VALUES ($1, $2, 'queued', $3, $4)`,
      [id, body.agentId, body.input, timeoutMs]
    );
    try {
      await taskQueue.add("execute", { taskId: id }, {
        jobId: id,
        attempts: 2,
        backoff: { type: "exponential", delay: 2_000 },
        removeOnComplete: 100,
        removeOnFail: 100
      });
    } catch (error) {
      await database.query(
        "UPDATE tasks SET status = 'failed', error = $2, finished_at = now() WHERE id = $1",
        [id, { code: "queue_error", message: error instanceof Error ? error.message : "Error de cola" }]
      );
      throw error;
    }
    return reply.code(202).send({ id, status: "queued", timeoutMs });
  });

  app.get("/v1/tasks/:id", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const task = await database.query("SELECT * FROM tasks WHERE id = $1", [id]);
    if (!task.rowCount) return reply.code(404).send({ error: "task_not_found" });
    const events = await database.query(
      "SELECT event_type, payload, created_at FROM task_events WHERE task_id = $1 ORDER BY id",
      [id]
    );
    return { ...task.rows[0], events: events.rows };
  });

  app.delete("/v1/tasks/:id", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const result = await database.query(
      `DELETE FROM tasks WHERE id = $1 AND status IN ('completed', 'failed', 'cancelled') RETURNING id`,
      [id]
    );
    if (!result.rowCount) return reply.code(409).send({ error: "task_not_terminal_or_missing" });
    return reply.code(204).send();
  });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof z.ZodError) {
      return reply.code(400).send({ error: "invalid_request", issues: error.issues });
    }
    if (error instanceof ProjectPathError) {
      return reply.code(400).send({ error: error.code, message: error.message });
    }
    if (error instanceof WorkspaceError) {
      const status = error.code === "approval_invalidated" ? 409 : 400;
      return reply.code(status).send({ error: error.code, message: error.message });
    }
    if (error instanceof PlanValidationError) {
      return reply.code(400).send({ error: error.code, message: error.message });
    }
    if (error instanceof ReportSourceError) {
      return reply.code(404).send({ error: error.code });
    }
    if (error instanceof RecoveryError) {
      const status = error.code.endsWith("_not_found") ? 404 : 409;
      return reply.code(status).send({ error: error.code });
    }
    if (error instanceof PortableConfigError) {
      return reply.code(400).send({ error: error.code });
    }
    if (error instanceof TiendanubeConnectionError) {
      const status = error.code.includes("connection_not_found") ? 404 : 409;
      return reply.code(status).send({ error: error.code, message: error.message });
    }
    if (error instanceof TiendanubeApiError) {
      const status = error.status && [401, 402, 403].includes(error.status) ? 424
        : error.retryable ? 502 : 400;
      return reply.code(status).send({
        error: error.code,
        upstreamStatus: error.status,
        retryable: error.retryable,
        rateLimit: error.rateLimit
      });
    }
    if (error instanceof SearchConsoleError) {
      return reply.code(error.retryable ? 502 : 400).send({
        error: error.code, upstreamStatus: error.status, retryable: error.retryable
      });
    }
    if (error instanceof UbersuggestMcpError) {
      return reply.code(error.code === "oauth_required" ? 409 : error.status && error.status >= 500 ? 502 : 400)
        .send({ error: error.code, upstreamStatus: error.status });
    }
    if (error instanceof FigmaError) {
      const status = error.code === "authentication_required" ? 409
        : error.status && [401, 403].includes(error.status) ? 424
          : error.status === 404 ? 404 : error.status === 429 || (error.status ?? 0) >= 500 ? 502 : 400;
      return reply.code(status).send({
        error: error.code,
        upstreamStatus: error.status,
        retryAfterSeconds: error.retryAfterSeconds
      });
    }
    app.log.error(error);
    return reply.code(500).send({ error: "internal_error" });
  });

  return app;
}


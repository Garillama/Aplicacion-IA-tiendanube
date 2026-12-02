import { randomUUID, timingSafeEqual } from "node:crypto";
import Fastify from "fastify";
import { z } from "zod";
import type { AppConfig } from "./config.js";
import type { Database } from "./database.js";
import { agents, connectors, tools } from "./catalog.js";
import { GitInspector, ProjectPathError } from "./git-inspector.js";
import { SecretVault } from "./security/secret-vault.js";
import { createOrchestrationQueue, createTaskQueue } from "./queue.js";
import { PlanValidationError, validatePlan } from "./orchestration-plan.js";
import { WorkspaceError, WorkspaceManager, validateAllowedPath } from "./workspace-manager.js";

const createConnectionSchema = z.object({
  provider: z.string().min(1),
  label: z.string().min(1).max(120),
  config: z.record(z.string(), z.unknown()).default({}),
  secrets: z.record(z.string(), z.string().min(1)).default({})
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

export function createApp(config: AppConfig, database: Database) {
  const app = Fastify({ logger: { level: config.appEnv === "development" ? "debug" : "info" } });
  const vault = new SecretVault(config.localEncryptionKey);
  const taskQueue = createTaskQueue(config.redisUrl);
  const orchestrationQueue = createOrchestrationQueue(config.redisUrl);
  const gitInspector = new GitInspector(config.projectsRoot, config.projectsHostRoot);
  const workspaceManager = new WorkspaceManager(config.workspacesRoot, gitInspector);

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
    await Promise.all([taskQueue.close(), orchestrationQueue.close()]);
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
    const id = randomUUID();
    const encryptedSecrets = Object.keys(body.secrets).length
      ? vault.encrypt(body.secrets, `connection:${id}`)
      : null;
    const status = encryptedSecrets ? "configured" : "disconnected";
    const result = await database.query(
      `INSERT INTO connections (id, provider, label, status, config, encrypted_secrets)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, provider, label, status, config, created_at, updated_at`,
      [id, body.provider, body.label, status, body.config, encryptedSecrets]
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

  app.get("/v1/export", async () => {
    const connections = await database.query(`
      SELECT provider, label, config, true AS reconnect_required
      FROM connections ORDER BY created_at
    `);
    const projects = await database.query<ProjectRow>(`
      SELECT * FROM projects ORDER BY created_at
    `);
    return {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      privacy: { secretsIncluded: false, deviceDataIncluded: false },
      connections: connections.rows,
      projects: projects.rows.map((project) => ({
        name: project.name,
        remoteOrigin: project.remote_origin,
        pushPolicy: project.push_policy,
        reselectPath: true
      }))
    };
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
    app.log.error(error);
    return reply.code(500).send({ error: "internal_error" });
  });

  return app;
}


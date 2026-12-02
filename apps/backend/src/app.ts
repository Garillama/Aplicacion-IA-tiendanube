import { randomUUID, timingSafeEqual } from "node:crypto";
import Fastify from "fastify";
import { z } from "zod";
import type { AppConfig } from "./config.js";
import type { Database } from "./database.js";
import { agents, connectors } from "./catalog.js";
import { GitInspector, ProjectPathError } from "./git-inspector.js";
import { SecretVault } from "./security/secret-vault.js";
import { createTaskQueue } from "./queue.js";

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

type ProjectRow = {
  id: string;
  name: string;
  relative_path: string;
  remote_origin: string | null;
  push_policy: "always" | "manual";
  created_at: Date;
  updated_at: Date;
};

function tokensMatch(actual: string | undefined, expected: string): boolean {
  if (!actual) return false;
  const actualBuffer = Buffer.from(actual);
  const expectedBuffer = Buffer.from(expected);
  return actualBuffer.byteLength === expectedBuffer.byteLength && timingSafeEqual(actualBuffer, expectedBuffer);
}

export function createApp(config: AppConfig, database: Database) {
  const app = Fastify({ logger: { level: config.appEnv === "development" ? "debug" : "info" } });
  const vault = new SecretVault(config.localEncryptionKey);
  const taskQueue = createTaskQueue(config.redisUrl);
  const gitInspector = new GitInspector(config.projectsRoot, config.projectsHostRoot);

  const serializeProject = (project: ProjectRow) => ({
    id: project.id,
    name: project.name,
    localPath: gitInspector.displayPath(project.relative_path),
    remoteOrigin: project.remote_origin,
    pushPolicy: project.push_policy,
    createdAt: project.created_at,
    updatedAt: project.updated_at
  });

  app.addHook("onClose", async () => {
    await taskQueue.close();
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

  app.get("/v1/catalog", async () => ({ connectors, agents }));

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
    const result = await database.query("DELETE FROM connections WHERE id = $1 RETURNING id", [id]);
    if (!result.rowCount) return reply.code(404).send({ error: "connection_not_found" });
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
    app.log.error(error);
    return reply.code(500).send({ error: "internal_error" });
  });

  return app;
}


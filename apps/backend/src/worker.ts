import { Worker } from "bullmq";
import { loadConfig } from "./config.js";
import { createDatabase, runMigrations } from "./database.js";
import { OrchestrationEngine } from "./orchestration-engine.js";
import { ORCHESTRATION_QUEUE, redisConnectionFromUrl, TASK_QUEUE, TIENDANUBE_SYNC_QUEUE } from "./queue.js";
import { TiendanubeSyncEngine } from "./tiendanube-sync-engine.js";

const config = loadConfig();
const database = createDatabase(config.databaseUrl);
await runMigrations(database);
const orchestrationEngine = new OrchestrationEngine(database);
const tiendanubeSyncEngine = new TiendanubeSyncEngine(database, config.localEncryptionKey);

async function executeTask(taskId: string, signal: AbortSignal) {
  const taskResult = await database.query("SELECT * FROM tasks WHERE id = $1", [taskId]);
  if (!taskResult.rowCount) throw new Error("Tarea inexistente");
  const task = taskResult.rows[0] as { agent_id: string; input: Record<string, unknown>; timeout_ms: number };

  await database.query(
    "UPDATE tasks SET status = 'running', started_at = now(), error = NULL WHERE id = $1",
    [taskId]
  );
  await database.query(
    "INSERT INTO task_events (task_id, event_type, payload) VALUES ($1, 'started', $2)",
    [taskId, { agentId: task.agent_id }]
  );

  if (signal.aborted) throw signal.reason;

  // Ejecutor de comprobacion. Los conectores reales se agregan como adaptadores aislados.
  const output = {
    executor: "foundation-check",
    agentId: task.agent_id,
    acceptedInput: task.input,
    message: "La infraestructura local proceso la tarea; el adaptador del agente se implementara en su modulo."
  };

  await database.query(
    "UPDATE tasks SET status = 'completed', output = $2, finished_at = now() WHERE id = $1",
    [taskId, output]
  );
  await database.query(
    "INSERT INTO task_events (task_id, event_type, payload) VALUES ($1, 'completed', $2)",
    [taskId, output]
  );
}

const worker = new Worker(
  TASK_QUEUE,
  async (job) => {
    const taskId = String(job.data.taskId);
    const result = await database.query("SELECT timeout_ms FROM tasks WHERE id = $1", [taskId]);
    const timeoutMs = Number(result.rows[0]?.timeout_ms ?? config.taskTimeoutMs);
    const signal = AbortSignal.timeout(timeoutMs);
    try {
      await executeTask(taskId, signal);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Error desconocido";
      await database.query(
        "UPDATE tasks SET status = 'failed', error = $2, finished_at = now() WHERE id = $1",
        [taskId, { code: signal.aborted ? "timeout" : "execution_error", message }]
      );
      await database.query(
        "INSERT INTO task_events (task_id, event_type, payload) VALUES ($1, 'failed', $2)",
        [taskId, { message }]
      );
      throw error;
    }
  },
  {
    connection: redisConnectionFromUrl(config.redisUrl),
    concurrency: 2,
    lockDuration: config.taskTimeoutMs
  }
);

worker.on("failed", (job, error) => {
  console.error(`Tarea ${job?.id ?? "desconocida"} fallo:`, error.message);
});

const orchestrationWorker = new Worker(
  ORCHESTRATION_QUEUE,
  async (job) => {
    await orchestrationEngine.execute(String(job.data.runId));
  },
  {
    connection: redisConnectionFromUrl(config.redisUrl),
    concurrency: 2,
    lockDuration: config.taskTimeoutMs
  }
);

orchestrationWorker.on("failed", (job, error) => {
  console.error(`Orquestacion ${job?.data.runId ?? "desconocida"} fallo:`, error.message);
});

const tiendanubeSyncWorker = new Worker(
  TIENDANUBE_SYNC_QUEUE,
  async (job) => {
    await tiendanubeSyncEngine.execute(String(job.data.syncId));
  },
  {
    connection: redisConnectionFromUrl(config.redisUrl),
    concurrency: 1,
    lockDuration: 600_000
  }
);

tiendanubeSyncWorker.on("failed", (job, error) => {
  console.error(`Sync Tiendanube ${job?.data.syncId ?? "desconocida"} fallo:`, error.message);
});

const shutdown = async () => {
  await Promise.all([worker.close(), orchestrationWorker.close(), tiendanubeSyncWorker.close()]);
  await database.end();
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);


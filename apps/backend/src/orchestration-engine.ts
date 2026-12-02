import type { Database } from "./database.js";
import { MockProvider, ProviderExecutionError, type ModelProvider, type ModelResult } from "./model-provider.js";

type RunRow = {
  id: string;
  objective: string;
  status: string;
  max_input_tokens: number;
  max_output_tokens: number;
  used_input_tokens: number;
  used_output_tokens: number;
  cancellation_requested: boolean;
};

type StepRow = {
  id: string;
  run_id: string;
  step_key: string;
  sequence: number;
  agent_id: string;
  provider_profile_id: string;
  status: string;
  dependencies: string[];
  prompt: string;
  tool_names: string[];
  requires_approval: boolean;
  attempt_count: number;
  max_attempts: number;
  timeout_ms: number;
  output: Record<string, unknown> | null;
};

type ProfileRow = {
  id: string;
  provider: "mock" | "openai";
  model: string;
  enabled: boolean;
  config: Record<string, unknown>;
};

/**
 * Cota de iteraciones del bucle de ejecucion derivada del plan. Cada iteracion
 * puede ejecutar como maximo un intento de un paso, de modo que la suma de
 * `max_attempts` mas un margen por paso (reclamo perdido o retorno tras una
 * aprobacion) y dos evaluaciones terminales nunca rechaza un plan valido
 * (hasta 50 pasos x 5 intentos) y aun detiene bucles sin progreso.
 */
export function executionIterationLimit(steps: ReadonlyArray<{ max_attempts: number }>): number {
  return steps.reduce((total, step) => total + Math.max(1, step.max_attempts) + 1, 2);
}

export class OrchestrationEngine {
  constructor(private readonly database: Database) {}

  private async event(runId: string, stepId: string | null, eventType: string, payload: unknown = {}) {
    await this.database.query(
      `INSERT INTO orchestration_events (run_id, step_id, event_type, payload)
       VALUES ($1, $2, $3, $4)`,
      [runId, stepId, eventType, payload]
    );
  }

  private provider(profile: ProfileRow): ModelProvider {
    if (!profile.enabled) throw new ProviderExecutionError("provider_disabled", "Proveedor deshabilitado", false);
    if (profile.provider === "mock") {
      return new MockProvider(typeof profile.config.prefix === "string" ? profile.config.prefix : "mock");
    }
    throw new ProviderExecutionError(
      "openai_execution_not_enabled",
      "El perfil OpenAI requiere conexion local y activacion explicita",
      false
    );
  }

  async execute(runId: string): Promise<void> {
    let iterationLimit = Number.POSITIVE_INFINITY;
    for (let iteration = 0; iteration < iterationLimit; iteration += 1) {
      const runResult = await this.database.query<RunRow>("SELECT * FROM orchestration_runs WHERE id = $1", [runId]);
      const run = runResult.rows[0];
      if (!run || ["completed", "failed", "cancelled", "rejected"].includes(run.status)) return;
      if (run.cancellation_requested) {
        await this.database.query(
          `UPDATE orchestration_steps SET status = 'cancelled', finished_at = now(), updated_at = now()
           WHERE run_id = $1 AND status IN ('pending', 'running', 'waiting_approval')`,
          [runId]
        );
        await this.database.query(
          `UPDATE orchestration_runs SET status = 'cancelled', finished_at = now(), updated_at = now()
           WHERE id = $1`,
          [runId]
        );
        await this.event(runId, null, "run.cancelled");
        return;
      }
      if (run.status === "queued") {
        await this.database.query(
          `UPDATE orchestration_runs SET status = 'running', started_at = COALESCE(started_at, now()), updated_at = now()
           WHERE id = $1 AND status = 'queued'`,
          [runId]
        );
        await this.event(runId, null, "run.started");
      }

      const stepsResult = await this.database.query<StepRow>(
        "SELECT * FROM orchestration_steps WHERE run_id = $1 ORDER BY sequence",
        [runId]
      );
      const steps = stepsResult.rows;
      if (iterationLimit === Number.POSITIVE_INFINITY) iterationLimit = executionIterationLimit(steps);
      if (steps.some((step) => step.status === "failed")) {
        await this.database.query(
          `UPDATE orchestration_runs SET status = 'failed', finished_at = now(), updated_at = now()
           WHERE id = $1`,
          [runId]
        );
        await this.event(runId, null, "run.failed");
        return;
      }
      if (steps.every((step) => step.status === "completed")) {
        await this.database.query(
          `UPDATE orchestration_runs SET status = 'completed', finished_at = now(), updated_at = now()
           WHERE id = $1`,
          [runId]
        );
        await this.event(runId, null, "run.completed");
        return;
      }
      if (steps.some((step) => step.status === "waiting_approval")) {
        await this.database.query(
          "UPDATE orchestration_runs SET status = 'waiting_approval', updated_at = now() WHERE id = $1",
          [runId]
        );
        return;
      }
      const byKey = new Map(steps.map((step) => [step.step_key, step]));
      const ready = steps.find((step) =>
        step.status === "pending" && step.dependencies.every((key) => byKey.get(key)?.status === "completed")
      );
      if (!ready) {
        if (steps.some((step) => step.status === "running")) return;
        await this.database.query(
          `UPDATE orchestration_runs SET status = 'failed', error = $2, finished_at = now(), updated_at = now()
           WHERE id = $1`,
          [runId, { code: "dag_deadlock" }]
        );
        await this.event(runId, null, "run.failed", { code: "dag_deadlock" });
        return;
      }
      await this.executeStep(run, ready, byKey);
    }
    await this.database.query(
      `UPDATE orchestration_runs SET status = 'failed', error = $2, finished_at = now(), updated_at = now()
       WHERE id = $1`,
      [runId, { code: "execution_iteration_limit" }]
    );
  }

  private async executeStep(run: RunRow, step: StepRow, byKey: Map<string, StepRow>): Promise<void> {
    const attempt = step.attempt_count + 1;
    const claimed = await this.database.query(
      `UPDATE orchestration_steps
       SET status = 'running', attempt_count = attempt_count + 1,
           started_at = COALESCE(started_at, now()), updated_at = now()
       WHERE id = $1 AND status = 'pending' RETURNING id`,
      [step.id]
    );
    if (!claimed.rowCount) return;
    await this.event(run.id, step.id, "step.started", { stepKey: step.step_key, attempt });
    try {
      const profileResult = await this.database.query<ProfileRow>(
        "SELECT * FROM provider_profiles WHERE id = $1",
        [step.provider_profile_id]
      );
      const profile = profileResult.rows[0];
      if (!profile) throw new ProviderExecutionError("provider_profile_missing", "Perfil inexistente", false);
      const cancellation = new AbortController();
      const cancellationPoll = setInterval(() => {
        void this.database.query<RunRow>(
          "SELECT cancellation_requested FROM orchestration_runs WHERE id = $1",
          [run.id]
        ).then((current) => {
          if (current.rows[0]?.cancellation_requested) cancellation.abort();
        }).catch(() => undefined);
      }, 250);
      cancellationPoll.unref();
      let result: ModelResult;
      try {
        result = await this.provider(profile).generate({
          model: profile.model,
          objective: run.objective,
          prompt: step.prompt,
          dependencyOutputs: step.dependencies.map((key) => ({ stepKey: key, output: byKey.get(key)?.output })),
          tools: step.tool_names,
          attempt
        }, AbortSignal.any([cancellation.signal, AbortSignal.timeout(step.timeout_ms)]));
      } finally {
        clearInterval(cancellationPoll);
      }

      const freshRun = await this.database.query<RunRow>("SELECT * FROM orchestration_runs WHERE id = $1", [run.id]);
      if (freshRun.rows[0]?.cancellation_requested) return;
      const budget = await this.database.query<{
        used_input_tokens: number;
        used_output_tokens: number;
        max_input_tokens: number;
        max_output_tokens: number;
      }>(
        `UPDATE orchestration_runs
         SET used_input_tokens = used_input_tokens + $2,
             used_output_tokens = used_output_tokens + $3,
             updated_at = now()
         WHERE id = $1
         RETURNING used_input_tokens, used_output_tokens, max_input_tokens, max_output_tokens`,
        [run.id, result.usage.inputTokens, result.usage.outputTokens]
      );
      const usage = budget.rows[0]!;
      if (usage.used_input_tokens > usage.max_input_tokens || usage.used_output_tokens > usage.max_output_tokens) {
        await this.database.query(
          `UPDATE orchestration_steps SET status = 'failed', error = $2, finished_at = now(), updated_at = now()
           WHERE id = $1`,
          [step.id, { code: "token_budget_exceeded" }]
        );
        await this.event(run.id, step.id, "step.failed", {
          code: "token_budget_exceeded",
          usage: result.usage
        });
        return;
      }
      const status = step.requires_approval ? "waiting_approval" : "completed";
      await this.database.query(
        `UPDATE orchestration_steps
         SET status = $2, output = $3, usage = $4, finished_at = now(), updated_at = now()
         WHERE id = $1`,
        [step.id, status, { text: result.text, structured: result.structured }, result.usage]
      );
      await this.event(run.id, step.id, step.requires_approval ? "step.waiting_approval" : "step.completed", {
        stepKey: step.step_key,
        usage: result.usage
      });
    } catch (error) {
      const cancellation = await this.database.query<RunRow>(
        "SELECT cancellation_requested FROM orchestration_runs WHERE id = $1",
        [run.id]
      );
      if (cancellation.rows[0]?.cancellation_requested) return;
      const providerError = error instanceof ProviderExecutionError
        ? error
        : new ProviderExecutionError("provider_error", "Fallo de proveedor", true);
      if (providerError.retryable && attempt < step.max_attempts) {
        await this.database.query(
          "UPDATE orchestration_steps SET status = 'pending', error = $2, updated_at = now() WHERE id = $1",
          [step.id, { code: providerError.code }]
        );
        await this.event(run.id, step.id, "step.retry", { attempt, code: providerError.code });
      } else {
        await this.database.query(
          `UPDATE orchestration_steps SET status = 'failed', error = $2, finished_at = now(), updated_at = now()
           WHERE id = $1`,
          [step.id, { code: providerError.code }]
        );
        await this.event(run.id, step.id, "step.failed", { attempt, code: providerError.code });
      }
    }
  }
}


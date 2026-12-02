import { describe, expect, it } from "vitest";
import type { Database } from "./database.js";
import { OrchestrationEngine, executionIterationLimit } from "./orchestration-engine.js";

describe("executionIterationLimit", () => {
  it("acepta 50 pasos x 5 intentos y crece con el plan", () => {
    const full = Array.from({ length: 50 }, () => ({ max_attempts: 5 }));
    expect(executionIterationLimit(full)).toBeGreaterThanOrEqual(50 * 5);
    expect(executionIterationLimit(full)).toBeLessThan(400);
    expect(executionIterationLimit([{ max_attempts: 1 }])).toBeLessThan(executionIterationLimit(full));
  });
});

type Step = {
  id: string; run_id: string; step_key: string; sequence: number; agent_id: string; provider_profile_id: string;
  status: string; dependencies: string[]; prompt: string; tool_names: string[]; requires_approval: boolean;
  attempt_count: number; max_attempts: number; timeout_ms: number; output: unknown;
};

function fakeDatabase(steps: Step[], opts: { claimNeverWins?: boolean } = {}) {
  const run = {
    id: "r", objective: "o", status: "queued", max_input_tokens: 1e9, max_output_tokens: 1e9,
    used_input_tokens: 0, used_output_tokens: 0, cancellation_requested: false, error: null as unknown
  };
  let queries = 0;
  const database = {
    async query(sql: string, params: unknown[] = []) {
      queries += 1;
      const q = sql.replace(/\s+/gu, " ").trim();
      if (q.startsWith("SELECT * FROM orchestration_runs")) return { rows: [{ ...run }], rowCount: 1 };
      if (q.startsWith("SELECT cancellation_requested")) return { rows: [{ cancellation_requested: false }], rowCount: 1 };
      if (q.startsWith("SELECT * FROM orchestration_steps")) return { rows: steps.map((s) => ({ ...s })), rowCount: steps.length };
      if (q.startsWith("SELECT * FROM provider_profiles")) {
        return { rows: [{ id: "p", provider: "mock", model: "m", enabled: true, config: {} }], rowCount: 1 };
      }
      if (q.startsWith("UPDATE orchestration_runs SET status = 'running'")) { run.status = "running"; return { rowCount: 1, rows: [] }; }
      if (q.startsWith("UPDATE orchestration_runs SET status = 'completed'")) { run.status = "completed"; return { rowCount: 1, rows: [] }; }
      if (q.startsWith("UPDATE orchestration_runs SET status = 'failed'")) {
        run.status = "failed"; run.error = params[1]; return { rowCount: 1, rows: [] };
      }
      if (q.startsWith("UPDATE orchestration_runs SET used_input_tokens")) {
        return { rows: [{ used_input_tokens: 1, used_output_tokens: 1, max_input_tokens: 1e9, max_output_tokens: 1e9 }], rowCount: 1 };
      }
      if (q.includes("SET status = 'running', attempt_count")) {
        if (opts.claimNeverWins) return { rowCount: 0, rows: [] };
        const s = steps.find((x) => x.id === params[0])!;
        s.status = "running"; s.attempt_count += 1; return { rowCount: 1, rows: [{ id: s.id }] };
      }
      if (q.startsWith("UPDATE orchestration_steps SET status = $2, output")) {
        const s = steps.find((x) => x.id === params[0])!; s.status = String(params[1]); return { rowCount: 1, rows: [] };
      }
      if (q.startsWith("UPDATE orchestration_steps SET status = 'pending'")) {
        steps.find((x) => x.id === params[0])!.status = "pending"; return { rowCount: 1, rows: [] };
      }
      if (q.startsWith("UPDATE orchestration_steps SET status = 'failed'")) {
        steps.find((x) => x.id === params[0])!.status = "failed"; return { rowCount: 1, rows: [] };
      }
      return { rowCount: 0, rows: [] };
    }
  } as unknown as Database;
  return { database, run, queries: () => queries };
}

function plan(count: number, maxAttempts: number, prompt: string): Step[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `s${i}`, run_id: "r", step_key: `s${i}`, sequence: i, agent_id: "orchestrator", provider_profile_id: "p",
    status: "pending", dependencies: i ? [`s${i - 1}`] : [], prompt, tool_names: [], requires_approval: false,
    attempt_count: 0, max_attempts: maxAttempts, timeout_ms: 5_000, output: null
  }));
}

describe("OrchestrationEngine.execute", () => {
  it("completa un plan valido de 50 pasos x 5 intentos aunque cada paso agote 4 reintentos", async () => {
    const steps = plan(50, 5, "[fail-until:4] trabajo");
    const { database, run } = fakeDatabase(steps);
    await new OrchestrationEngine(database).execute("r");
    expect(run.status).toBe("completed");
    expect(steps.every((s) => s.status === "completed" && s.attempt_count === 5)).toBe(true);
  }, 30_000);

  it("conserva proteccion contra bucles sin progreso", async () => {
    const steps = plan(3, 2, "x");
    const { database, run } = fakeDatabase(steps, { claimNeverWins: true });
    await new OrchestrationEngine(database).execute("r");
    expect(run.status).toBe("failed");
    expect(run.error).toEqual({ code: "execution_iteration_limit" });
  });
});

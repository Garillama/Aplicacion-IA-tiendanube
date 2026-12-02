import { describe, expect, it } from "vitest";
import { validatePlan, type PlanStep } from "./orchestration-plan.js";

const step = (overrides: Partial<PlanStep> = {}): PlanStep => ({
  key: "build",
  agentId: "tiendanube-builder",
  providerProfileId: "00000000-0000-4000-8000-000000000001",
  dependsOn: [],
  prompt: "Construir",
  tools: ["context.read"],
  requiresApproval: false,
  maxAttempts: 2,
  timeoutMs: 10_000,
  ...overrides
});

describe("validatePlan", () => {
  it("acepta un DAG con revision independiente", () => {
    expect(() => validatePlan([
      step(),
      step({
        key: "review",
        agentId: "reviewer",
        dependsOn: ["build"],
        tools: ["diff.inspect"],
        requiresApproval: true
      })
    ], true)).not.toThrow();
  });

  it("rechaza ciclos y dependencias inexistentes", () => {
    expect(() => validatePlan([
      step({ key: "a", dependsOn: ["b"] }),
      step({ key: "b", dependsOn: ["a"] })
    ], false)).toThrowError(expect.objectContaining({ code: "cyclic_plan" }));
    expect(() => validatePlan([step({ dependsOn: ["missing"] })], false)).toThrowError(
      expect.objectContaining({ code: "missing_dependency" })
    );
  });

  it("rechaza herramientas fuera del agente", () => {
    expect(() => validatePlan([step({ tools: ["seo.inspect"] })], false)).toThrowError(
      expect.objectContaining({ code: "tool_not_allowed" })
    );
  });

  it("exige gate para herramientas de escritura privada", () => {
    expect(() => validatePlan([step({ tools: ["workspace.propose"] })], false)).toThrowError(
      expect.objectContaining({ code: "approval_required" })
    );
    expect(() => validatePlan([step({ tools: ["workspace.propose"], requiresApproval: true })], false)).not.toThrow();
  });
});


import { agents, tools } from "./catalog.js";

export class PlanValidationError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = "PlanValidationError";
  }
}

export type PlanStep = {
  key: string;
  agentId: string;
  providerProfileId: string;
  dependsOn: string[];
  prompt: string;
  tools: string[];
  requiresApproval: boolean;
  maxAttempts: number;
  timeoutMs: number;
};

export function validatePlan(steps: PlanStep[], requireIndependentReview: boolean): void {
  if (!steps.length || steps.length > 50) throw new PlanValidationError("invalid_step_count", "El plan requiere entre 1 y 50 pasos");
  const byKey = new Map<string, PlanStep>();
  for (const step of steps) {
    if (!/^[a-z][a-z0-9-]{0,63}$/u.test(step.key)) throw new PlanValidationError("invalid_step_key", `Clave invalida: ${step.key}`);
    if (byKey.has(step.key)) throw new PlanValidationError("duplicate_step_key", `Clave duplicada: ${step.key}`);
    if (step.dependsOn.length > 20) throw new PlanValidationError("too_many_dependencies", `Demasiadas dependencias: ${step.key}`);
    const agent = agents.find((candidate) => candidate.id === step.agentId);
    if (!agent) throw new PlanValidationError("unknown_agent", `Agente desconocido: ${step.agentId}`);
    const deniedTools = step.tools.filter((tool) => !(agent.tools as readonly string[]).includes(tool));
    if (deniedTools.length) throw new PlanValidationError("tool_not_allowed", `Herramientas no permitidas: ${deniedTools.join(", ")}`);
    const requiresGate = step.tools.some((toolName) =>
      tools.some((tool) => tool.id === toolName && tool.approval === "step")
    );
    if (requiresGate && !step.requiresApproval) {
      throw new PlanValidationError("approval_required", `El paso ${step.key} usa una herramienta que requiere aprobacion`);
    }
    byKey.set(step.key, step);
  }
  for (const step of steps) {
    for (const dependency of step.dependsOn) {
      if (!byKey.has(dependency)) throw new PlanValidationError("missing_dependency", `Dependencia inexistente: ${dependency}`);
      if (dependency === step.key) throw new PlanValidationError("cyclic_plan", "Un paso depende de si mismo");
    }
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (key: string) => {
    if (visiting.has(key)) throw new PlanValidationError("cyclic_plan", "El plan contiene un ciclo");
    if (visited.has(key)) return;
    visiting.add(key);
    for (const dependency of byKey.get(key)!.dependsOn) visit(dependency);
    visiting.delete(key);
    visited.add(key);
  };
  for (const step of steps) visit(step.key);

  if (requireIndependentReview) {
    const validReviewer = steps.some((step) =>
      step.agentId === "reviewer" &&
      step.requiresApproval &&
      step.dependsOn.some((dependency) => byKey.get(dependency)?.agentId !== "reviewer")
    );
    if (!validReviewer) {
      throw new PlanValidationError("independent_review_required", "Falta un revisor con gate y dependencia de otro agente");
    }
  }
}


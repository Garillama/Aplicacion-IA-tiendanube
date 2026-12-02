export type ModelUsage = { inputTokens: number; outputTokens: number };

export type ModelRequest = {
  model: string;
  objective: string;
  prompt: string;
  dependencyOutputs: Array<{ stepKey: string; output: unknown }>;
  tools: string[];
  attempt: number;
};

export type ModelResult = {
  text: string;
  structured: Record<string, unknown>;
  usage: ModelUsage;
  providerRequestId?: string;
};

export interface ModelProvider {
  readonly kind: string;
  generate(request: ModelRequest, signal: AbortSignal): Promise<ModelResult>;
}

export class ProviderExecutionError extends Error {
  constructor(public readonly code: string, message: string, public readonly retryable: boolean) {
    super(message);
    this.name = "ProviderExecutionError";
  }
}

function directive(prompt: string, name: string): string | null {
  return new RegExp(`\\[${name}:([^\\]]+)\\]`, "u").exec(prompt)?.[1] ?? null;
}

export class MockProvider implements ModelProvider {
  readonly kind = "mock";

  constructor(private readonly prefix = "mock") {}

  async generate(request: ModelRequest, signal: AbortSignal): Promise<ModelResult> {
    const delayMs = Math.min(Number(directive(request.prompt, "delay") ?? 0), 60_000);
    if (delayMs > 0) {
      await new Promise<void>((resolvePromise, reject) => {
        const timer = setTimeout(resolvePromise, delayMs);
        signal.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(new ProviderExecutionError("provider_timeout", "Tiempo de proveedor agotado", true));
        }, { once: true });
      });
    }
    if (signal.aborted) throw new ProviderExecutionError("provider_timeout", "Tiempo agotado", true);

    const failUntil = Number(directive(request.prompt, "fail-until") ?? 0);
    if (request.attempt <= failUntil) {
      throw new ProviderExecutionError("mock_retryable_failure", "Fallo mock reintentable", true);
    }
    const usageDirective = directive(request.prompt, "usage")?.split(",").map(Number);
    const inputTokens = usageDirective?.[0] ?? Math.max(1, Math.ceil(request.prompt.length / 4));
    const outputTokens = usageDirective?.[1] ?? 12;
    const dependencies = Object.fromEntries(
      request.dependencyOutputs.map((dependency) => [dependency.stepKey, dependency.output])
    );
    return {
      text: `${this.prefix}:${request.prompt.replace(/\[[^\]]+\]/gu, "").trim()}`,
      structured: { objective: request.objective, dependencies, tools: request.tools },
      usage: { inputTokens, outputTokens }
    };
  }
}


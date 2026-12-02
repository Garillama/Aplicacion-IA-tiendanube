import { describe, expect, it } from "vitest";
import { MockProvider } from "./model-provider.js";

describe("MockProvider", () => {
  it("produce salida determinista, dependencias y uso", async () => {
    const provider = new MockProvider("test");
    const result = await provider.generate({
      model: "mock-v1",
      objective: "objetivo",
      prompt: "resumir [usage:7,3]",
      dependencyOutputs: [{ stepKey: "previo", output: { ok: true } }],
      tools: ["context.read"],
      attempt: 1
    }, new AbortController().signal);
    expect(result.text).toBe("test:resumir");
    expect(result.usage).toEqual({ inputTokens: 7, outputTokens: 3 });
    expect(result.structured.dependencies).toEqual({ previo: { ok: true } });
  });

  it("simula reintentos y timeout", async () => {
    const provider = new MockProvider();
    await expect(provider.generate({
      model: "mock-v1", objective: "x", prompt: "[fail-until:1]", dependencyOutputs: [], tools: [], attempt: 1
    }, new AbortController().signal)).rejects.toMatchObject({ code: "mock_retryable_failure" });

    const controller = new AbortController();
    setTimeout(() => controller.abort(), 5);
    await expect(provider.generate({
      model: "mock-v1", objective: "x", prompt: "[delay:1000]", dependencyOutputs: [], tools: [], attempt: 1
    }, controller.signal)).rejects.toMatchObject({ code: "provider_timeout" });
  });
});


import { describe, expect, it, vi } from "vitest";
import { loadDashboard, type ApiClient } from "./api";

describe("loadDashboard", () => {
  it("carga todos los modulos en paralelo y conserva respuestas parciales", async () => {
    const request = vi.fn(async (_method: string, path: string) => {
      if (path === "/v1/reports") throw new Error("reports_unavailable");
      if (path === "/v1/projects") return { projects: [{ id: "p1", name: "Tienda" }] };
      if (path === "/v1/catalog") return { agents: [], tools: [], connectors: [] };
      return {};
    });
    const api = { request } as unknown as ApiClient;

    const result = await loadDashboard(api);

    expect(request).toHaveBeenCalledTimes(9);
    expect(result.data.projects).toHaveLength(1);
    expect(result.data.reports).toEqual([]);
    expect(result.errors).toEqual(["reports_unavailable"]);
  });

  it("normaliza colecciones ausentes como listas vacias", async () => {
    const api = { request: vi.fn(async () => ({})) } as unknown as ApiClient;
    const { data } = await loadDashboard(api);
    expect(data.connections).toEqual([]);
    expect(data.projectSelections).toEqual([]);
  });
});


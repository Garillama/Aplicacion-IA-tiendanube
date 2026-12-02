import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import type { ApiClient } from "./lib/api";

const responses: Record<string, unknown> = {
  "/v1/system/privacy": { mode: "local-only", publicApi: false },
  "/v1/projects": { projects: [{ id: "11111111-1111-4111-8111-111111111111", name: "Mi tienda", localPath: "/workspace/mi-tienda", remoteOrigin: null, pushPolicy: "always", updatedAt: "2026-12-02T10:00:00Z" }] },
  "/v1/connections": { connections: [] },
  "/v1/catalog": { agents: [{ id: "orchestrator", name: "Orquestador", capabilities: [], tools: [] }], tools: [], connectors: [] },
  "/v1/provider-profiles": { profiles: [] },
  "/v1/orchestration-runs": { runs: [] },
  "/v1/workspaces": { workspaces: [] },
  "/v1/reports": { reports: [] },
  "/v1/recovery/imports": { imports: [], projectSelections: [] }
};

afterEach(cleanup);

function mockApi() {
  const request = vi.fn(async (method: string, path: string) => {
    if (method === "POST" && path === "/v1/tasks") return { id: "task-1", status: "queued", timeoutMs: 600_000 };
    return responses[path] ?? {};
  });
  return { api: { request } as unknown as ApiClient, request };
}

describe("App", () => {
  it("muestra datos reales y permite navegar con controles nombrados", async () => {
    const { api } = mockApi();
    render(<App api={api} />);
    expect(await screen.findByRole("heading", { name: "Todo listo para trabajar" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Proyectos" }));
    expect(screen.getByRole("heading", { name: "Proyectos y tiendas" })).toBeInTheDocument();
    expect(screen.getByText("/workspace/mi-tienda")).toBeInTheDocument();
  });

  it("crea una tarea con timeout de diez minutos y contexto seleccionado", async () => {
    const { api, request } = mockApi();
    render(<App api={api} />);
    await screen.findByRole("heading", { name: "Todo listo para trabajar" });
    await userEvent.click(screen.getByRole("button", { name: "Trabajo" }));
    await userEvent.type(screen.getByLabelText("Objetivo"), "Audita el SEO de la tienda");
    await userEvent.click(screen.getByRole("button", { name: "Enviar tarea" }));

    await waitFor(() => expect(request).toHaveBeenCalledWith("POST", "/v1/tasks", expect.objectContaining({
      agentId: "orchestrator",
      timeoutMs: 600_000,
      input: expect.objectContaining({ objective: "Audita el SEO de la tienda", mode: "proposal" })
    })));
  });

  it("explica como recuperar el backend sin mostrar datos ficticios", async () => {
    const api = { request: vi.fn(async () => { throw new Error("backend_unavailable"); }) } as unknown as ApiClient;
    render(<App api={api} />);
    expect(await screen.findByRole("heading", { name: "El backend local no esta disponible" })).toBeInTheDocument();
    expect(screen.getByText("pnpm dev:up")).toBeInTheDocument();
  });
});

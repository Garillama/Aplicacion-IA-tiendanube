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
  "/v1/provider-profiles": { profiles: [{ id: "22222222-2222-4222-8222-222222222222", provider: "mock", label: "Mock", model: "m", enabled: true, connection_id: null }] },
  "/v1/orchestration-runs": { runs: [] },
  "/v1/workspaces": { workspaces: [] },
  "/v1/reports": { reports: [] },
  "/v1/recovery/imports": { imports: [], projectSelections: [] }
};

afterEach(cleanup);

let review: Record<string, unknown> = {};
const reviewWorkspace = { id: "ws-1", projectId: "p", status: "review", branchName: "ia/ws1", reviewHash: "a".repeat(64), approvedHash: null, updatedAt: "2026-12-02T10:00:00Z" };

function mockApi(workspaces: unknown[] = []) {
  const request = vi.fn(async (method: string, path: string) => {
    if (method === "POST" && path === "/v1/orchestration-runs") return { run: { id: "run-1" } };
    if (method === "GET" && path === "/v1/workspaces/ws-1/review") return review;
    if (method === "POST" && path.startsWith("/v1/workspaces/ws-1/")) return { workspace: { id: "ws-1" } };
    if (path === "/v1/workspaces") return { workspaces };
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

  it("crea una ejecucion real en /v1/orchestration-runs con limites y perfil activo", async () => {
    const { api, request } = mockApi();
    render(<App api={api} />);
    await screen.findByRole("heading", { name: "Todo listo para trabajar" });
    await userEvent.click(screen.getByRole("button", { name: "Trabajo" }));
    await userEvent.type(screen.getByLabelText("Objetivo"), "Audita el SEO de la tienda");
    await userEvent.click(screen.getByRole("button", { name: "Enviar tarea" }));

    await waitFor(() => expect(request).toHaveBeenCalledWith("POST", "/v1/orchestration-runs", expect.objectContaining({
      objective: "Audita el SEO de la tienda",
      idempotencyKey: expect.any(String),
      steps: [expect.objectContaining({
        agentId: "orchestrator", providerProfileId: "22222222-2222-4222-8222-222222222222", timeoutMs: 600_000,
        prompt: expect.stringContaining("Modo: proposal")
      })]
    })));
    expect(request).not.toHaveBeenCalledWith("POST", "/v1/tasks", expect.anything());
  });

  it("exige evidencia real del diff antes de habilitar Confirmar aprobacion", async () => {
    review = { workspaceId: "ws-1", status: "review", reviewHash: "a".repeat(64), storedReviewHash: "a".repeat(64), stale: false, files: ["tema/home.liquid"], filesTruncated: false, visualDiff: "+<h1>Nuevo</h1>", diffTruncated: false, redacted: false };
    const { api, request } = mockApi([reviewWorkspace]);
    render(<App api={api} />);
    await screen.findByRole("heading", { name: "Todo listo para trabajar" });
    await userEvent.click(screen.getByRole("button", { name: "Trabajo" }));
    await userEvent.click(screen.getByRole("button", { name: "Revisar aprobacion" }));

    const dialog = await screen.findByRole("alertdialog", { name: /Confirmar aprobacion/u });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(await screen.findByText("tema/home.liquid")).toBeInTheDocument();
    expect(screen.getByLabelText("Diff del workspace")).toHaveTextContent("+<h1>Nuevo</h1>");
    await userEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    expect(request).toHaveBeenCalledWith("POST", "/v1/workspaces/ws-1/approve", { reviewHash: "a".repeat(64) });
  });

  it("mantiene Confirmar deshabilitado si el diff no carga o esta obsoleto, y Escape cierra", async () => {
    review = { workspaceId: "ws-1", status: "review", reviewHash: "b".repeat(64), storedReviewHash: "a".repeat(64), stale: true, files: ["x"], filesTruncated: false, visualDiff: "+x", diffTruncated: false, redacted: false };
    const { api, request } = mockApi([reviewWorkspace]);
    render(<App api={api} />);
    await screen.findByRole("heading", { name: "Todo listo para trabajar" });
    await userEvent.click(screen.getByRole("button", { name: "Trabajo" }));
    await userEvent.click(screen.getByRole("button", { name: "Revisar aprobacion" }));
    expect(await screen.findByText(/El diff cambio despues/u)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirmar" })).toBeDisabled();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(request).not.toHaveBeenCalledWith("POST", "/v1/workspaces/ws-1/approve", expect.anything());
  });

  it("explica como recuperar el backend sin mostrar datos ficticios", async () => {
    const api = { request: vi.fn(async () => { throw new Error("backend_unavailable"); }) } as unknown as ApiClient;
    render(<App api={api} />);
    expect(await screen.findByRole("heading", { name: "El backend local no esta disponible" })).toBeInTheDocument();
    expect(screen.getByText("pnpm dev:up")).toBeInTheDocument();
  });
});

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import type { ApiClient } from "./lib/api";
import type { LocalAgentClient } from "./lib/local-agents";
import type { TiendanubeCliClient } from "./lib/tiendanube-cli";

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

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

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

function mockCli() {
  const start = vi.fn<TiendanubeCliClient["start"]>(async ({ action }) => ({
    sessionId: `session-${action}`,
    action,
    running: action === "watch" || action === "login",
    exitCode: action === "watch" || action === "login" ? null : 0,
    lines: [`${action} iniciado`]
  }));
  const prepareWorkspace = vi.fn<TiendanubeCliClient["prepareWorkspace"]>(async ({ alias, themeId }) => ({ path: `/workspace/mi-tienda/${alias}/theme-${themeId}` }));
  const cli: TiendanubeCliClient = {
    status: vi.fn(async () => ({ installed: true, version: "3.1.0", multiStore: true })),
    stores: vi.fn(async () => [{ alias: "mi-tienda", storeId: "123", storeUrl: "https://mi-tienda.mitiendanube.com", host: "mi-tienda.mitiendanube.com", hasApi: true, hasFtp: false, isDefault: true, currentFolder: false, lastUsedAt: null }]),
    themes: vi.fn(async () => [
      { id: "14828608", title: "Ipanema publicado", baseTheme: "ipanema", variant: "Clothing", version: "3.0.0", themeType: "sections", productive: true, forked: false, archived: false, sectionable: true },
      { id: "14828609", title: "Tema clasico", baseTheme: null, variant: null, version: null, themeType: "legacy", productive: false, forked: false, archived: false, sectionable: false }
    ]),
    openPartnerPortal: vi.fn(async () => undefined),
    workspaceRoot: vi.fn(async () => "/workspace/mi-tienda"),
    openWorkspace: vi.fn(async () => undefined),
    closeWorkspace: vi.fn(async () => undefined),
    prepareWorkspace,
    files: vi.fn(async () => [
      { path: "templates", isDirectory: true },
      { path: "templates/home.tpl", isDirectory: false }
    ]),
    start,
    poll: vi.fn<TiendanubeCliClient["poll"]>(async (sessionId) => ({ sessionId, action: "watch", running: true, exitCode: null, lines: [] })),
    input: vi.fn(async () => undefined),
    stop: vi.fn<TiendanubeCliClient["stop"]>(async (sessionId) => ({ sessionId, action: "watch", running: false, exitCode: null, lines: [] }))
  };
  return { cli, start, prepareWorkspace };
}

function mockLocalAgents(): LocalAgentClient {
  return {
    statuses: vi.fn<LocalAgentClient["statuses"]>(async () => [
      { kind: "codex", installed: true, version: "codex-cli 0.174.0", authenticated: false },
      { kind: "claude", installed: true, version: "2.1.336", authenticated: true },
      { kind: "antigravity", installed: true, version: "1.5.22", authenticated: true }
    ]),
    start: vi.fn<LocalAgentClient["start"]>(async (kind) => ({ sessionId: `agent-${kind}`, kind, running: true, exitCode: null, lines: ["Opening browser for authorization"] })),
    poll: vi.fn<LocalAgentClient["poll"]>(async () => ({ sessionId: "agent-codex", kind: "codex", running: true, exitCode: null, lines: [] })),
    input: vi.fn(async () => undefined),
    stop: vi.fn<LocalAgentClient["stop"]>(async () => ({ sessionId: "agent-codex", kind: "codex", running: false, exitCode: null, lines: [] }))
  };
}

async function openClassicCli() {
  await userEvent.click(await screen.findByRole("button", { name: "CLI clasica" }));
}

describe("App", () => {
  it("muestra datos reales y abre Tiendanube en una ventana dedicada", async () => {
    const { api } = mockApi();
    const { cli } = mockCli();
    render(<App api={api} cli={cli} />);
    expect(await screen.findByRole("heading", { name: "Todo listo para trabajar" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Proyectos" }));
    expect(screen.getByRole("heading", { name: "Elige una plataforma" })).toBeInTheDocument();
    expect(document.querySelector(".platform-launcher__item--tiendanube .tiendanube-mark")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Tiendanube/u }));
    expect(cli.openWorkspace).toHaveBeenCalledOnce();
  });

  it("muestra tiendas y plantillas, mantiene Shopify deshabilitado y prepara pull aislado", async () => {
    const { api } = mockApi();
    const { cli, start, prepareWorkspace } = mockCli();
    render(<App api={api} cli={cli} standalone />);

    await openClassicCli();
    expect(screen.getByRole("heading", { name: "TIENDANUBE CLI" })).toBeInTheDocument();
    expect(await screen.findByText("Detectado: 3.1.0")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /mi-tienda/u })).toHaveAttribute("aria-pressed", "true");
    expect(await screen.findByRole("button", { name: /Ipanema publicado/u })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: /^Descargar plantilla/u }));
    expect(screen.getByRole("alertdialog", { name: "¿Descargar esta plantilla?" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Confirmar accion" }));

    await waitFor(() => expect(prepareWorkspace).toHaveBeenCalledWith({ basePath: "/workspace/mi-tienda", alias: "mi-tienda", themeId: "14828608" }));
    await waitFor(() => expect(start).toHaveBeenCalledWith({
      action: "pull",
      workspacePath: "/workspace/mi-tienda/mi-tienda/theme-14828608",
      themeId: "14828608",
      alias: "mi-tienda"
    }));
    expect(screen.getByRole("log")).toHaveTextContent("pull iniciado");
  });

  it("pide confirmacion antes de iniciar watch", async () => {
    const { api } = mockApi();
    const { cli, start } = mockCli();
    render(<App api={api} cli={cli} standalone />);
    await openClassicCli();
    await screen.findByText("Detectado: 3.1.0");
    await screen.findByRole("button", { name: /Ipanema publicado/u });
    await userEvent.click(screen.getByRole("button", { name: /^Descargar plantilla/u }));
    await userEvent.click(screen.getByRole("button", { name: "Confirmar accion" }));
    await userEvent.click(screen.getByRole("button", { name: /^Iniciar watch/u }));

    expect(screen.getByRole("alertdialog", { name: "¿Iniciar sincronizacion automatica?" })).toBeInTheDocument();
    expect(start).not.toHaveBeenCalledWith(expect.objectContaining({ action: "watch" }));
    await userEvent.click(screen.getByRole("button", { name: "Confirmar accion" }));
    await waitFor(() => expect(start).toHaveBeenCalledWith({
      action: "watch",
      workspacePath: "/workspace/mi-tienda/mi-tienda/theme-14828608",
      themeId: "14828608",
      alias: "mi-tienda"
    }));
  });

  it("explica que el CLI anterior debe actualizarse para varias tiendas", async () => {
    const { api } = mockApi();
    const { cli } = mockCli();
    cli.status = vi.fn(async () => ({ installed: true, version: "2.5.1", multiStore: false }));
    render(<App api={api} cli={cli} standalone />);
    await openClassicCli();
    expect(await screen.findByText(/necesitas CLI 3 o posterior/u)).toBeInTheDocument();
    expect(cli.stores).not.toHaveBeenCalled();
  });

  it("prepara y conserva el workspace hasta que el usuario lo cambie", async () => {
    const { api } = mockApi();
    const { cli } = mockCli();
    render(<App api={api} cli={cli} standalone />);
    await openClassicCli();
    const input = await screen.findByRole("textbox", { name: "workspace" });
    expect(input).toHaveValue("/workspace/mi-tienda");
    expect(input).toHaveAttribute("readonly");

    await userEvent.click(screen.getByRole("button", { name: /cambiar workspace/u }));
    await userEvent.clear(input);
    await userEvent.type(input, "/workspace/mi-tienda/nuevo");
    await userEvent.click(screen.getByRole("button", { name: /guardar workspace/u }));

    expect(input).toHaveAttribute("readonly");
    expect(window.localStorage.getItem("tiendanube.workspaceRoot")).toBe("/workspace/mi-tienda/nuevo");
  });

  it("muestra el error real cuando Tauri rechaza la carpeta del login", async () => {
    const { api } = mockApi();
    const { cli } = mockCli();
    cli.start = vi.fn(async () => { throw "workspace_unavailable"; });
    render(<App api={api} cli={cli} standalone />);
    await openClassicCli();
    await screen.findByText("Detectado: 3.1.0");
    await userEvent.click(screen.getByRole("button", { name: /conectar tienda actual/u }));
    expect(await screen.findByRole("alert")).toHaveTextContent("La carpeta base no existe");
  });

  it("abre el estudio de agentes con contexto de tienda, plantilla y archivos reales", async () => {
    const { api, request } = mockApi();
    const { cli } = mockCli();
    render(<App api={api} cli={cli} standalone />);

    expect(screen.getByRole("navigation", { name: "Modo de trabajo" })).toBeInTheDocument();
    expect(document.querySelector(".tn-studio__brand .tiendanube-mark")).toBeInTheDocument();
    expect(await screen.findByText("templates/home.tpl")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Ipanema publicado.*Plantilla publicada/u })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Tema clasico.*Plantilla no publicada/u })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Instruccion para Orquestador"), "Revisa el buscador movil");
    await userEvent.click(screen.getByRole("button", { name: "Enviar" }));

    await waitFor(() => expect(request).toHaveBeenCalledWith("POST", "/v1/orchestration-runs", expect.objectContaining({
      objective: "Revisa el buscador movil",
      requireIndependentReview: true,
      steps: [expect.objectContaining({
        agentId: "orchestrator",
        timeoutMs: 600_000,
        prompt: expect.stringMatching(/Tienda: mi-tienda[\s\S]*Plantilla: Ipanema publicado \(#14828608\)[\s\S]*Workspace local: \/workspace\/mi-tienda\/mi-tienda\/theme-14828608/u)
      })]
    })));
  });

  it("crea una ejecucion real en /v1/orchestration-runs con limites y perfil activo", async () => {
    const { api, request } = mockApi();
    render(<App api={api} />);
    await screen.findByRole("heading", { name: "Todo listo para trabajar" });
    await userEvent.click(screen.getByRole("button", { name: "Trabajo" }));
    fireEvent.change(screen.getByLabelText("Objetivo"), { target: { value: "Audita el SEO de la tienda" } });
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

  it("permite conectar un modelo local desde la pantalla de inicio", async () => {
    const { api, request } = mockApi();
    render(<App api={api} />);
    await screen.findByRole("heading", { name: "Todo listo para trabajar" });
    await userEvent.click(screen.getByRole("button", { name: "Conectar modelo de IA" }));

    expect(screen.getByRole("heading", { name: "Modelos locales" })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Nombre del perfil"), "Revisor local");
    await userEvent.click(screen.getByRole("button", { name: "Guardar modelo" }));

    await waitFor(() => expect(request).toHaveBeenCalledWith("POST", "/v1/provider-profiles", {
      provider: "mock",
      label: "Revisor local",
      model: "mock-local",
      connectionId: null,
      enabled: true,
      config: { prefix: "Revisor local" }
    }));
    expect(await screen.findByRole("status")).toHaveTextContent("Simulador local conectado y activo");
  });

  it("pide consentimiento antes de iniciar el login oficial de Codex", async () => {
    const { api } = mockApi();
    const localAgents = mockLocalAgents();
    render(<App api={api} localAgents={localAgents} />);
    await screen.findByRole("heading", { name: "Todo listo para trabajar" });
    await userEvent.click(screen.getByRole("button", { name: "Conectar modelo de IA" }));
    await waitFor(() => expect(localAgents.statuses).toHaveBeenCalled());

    await userEvent.click(await screen.findByRole("button", { name: "Permitir y conectar Codex" }));
    expect(screen.getByRole("alertdialog", { name: /Permitir que la aplicacion use Codex/u })).toBeInTheDocument();
    expect(localAgents.start).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Permitir uso local" }));

    await waitFor(() => expect(localAgents.start).toHaveBeenCalledWith("codex"));
    expect(await screen.findByRole("log")).toHaveTextContent("Opening browser for authorization");
    expect(window.localStorage.getItem("localAgent.permission.codex")).toBe("granted");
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
    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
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

import { invoke } from "@tauri-apps/api/core";
import type { DashboardData, UnknownRecord } from "./types";

type NativeResponse = { status: number; body: unknown };
export type ApiClient = {
  request<T>(method: "GET" | "POST" | "PATCH" | "DELETE", path: string, body?: UnknownRecord): Promise<T>;
};

export class ApiError extends Error {
  constructor(public readonly status: number, public readonly code: string) {
    super(code);
    this.name = "ApiError";
  }
}

function errorCode(body: unknown): string {
  if (body && typeof body === "object" && "error" in body && typeof body.error === "string") return body.error;
  return "backend_request_failed";
}

export const tauriApi: ApiClient = {
  async request<T>(method: "GET" | "POST" | "PATCH" | "DELETE", path: string, body?: UnknownRecord) {
    const response = await invoke<NativeResponse>("api_request", { request: { method, path, body } });
    if (response.status < 200 || response.status >= 300) {
      throw new ApiError(response.status, errorCode(response.body));
    }
    return response.body as T;
  }
};

const emptyData: DashboardData = {
  privacy: null,
  projects: [],
  connections: [],
  catalog: { agents: [], tools: [], connectors: [] },
  profiles: [],
  runs: [],
  workspaces: [],
  reports: [],
  imports: [],
  projectSelections: []
};

export async function loadDashboard(api: ApiClient): Promise<{ data: DashboardData; errors: string[]; offline: boolean }> {
  const endpoints = [
    ["privacy", "/v1/system/privacy"], ["projects", "/v1/projects"],
    ["connections", "/v1/connections"], ["catalog", "/v1/catalog"],
    ["profiles", "/v1/provider-profiles"], ["runs", "/v1/orchestration-runs"],
    ["workspaces", "/v1/workspaces"], ["reports", "/v1/reports"],
    ["recovery", "/v1/recovery/imports"]
  ] as const;
  const settled = await Promise.allSettled(endpoints.map(([, path]) => api.request<UnknownRecord>("GET", path)));
  const data = structuredClone(emptyData);
  const errors: string[] = [];

  settled.forEach((result, index) => {
    const key = endpoints[index][0];
    if (result.status === "rejected") {
      errors.push(result.reason instanceof Error ? result.reason.message : String(result.reason));
      return;
    }
    const value = result.value;
    if (key === "privacy") data.privacy = value as DashboardData["privacy"];
    if (key === "projects") data.projects = (value.projects ?? []) as DashboardData["projects"];
    if (key === "connections") data.connections = (value.connections ?? []) as DashboardData["connections"];
    if (key === "catalog") data.catalog = value as DashboardData["catalog"];
    if (key === "profiles") data.profiles = (value.profiles ?? []) as DashboardData["profiles"];
    if (key === "runs") data.runs = (value.runs ?? []) as DashboardData["runs"];
    if (key === "workspaces") data.workspaces = (value.workspaces ?? []) as DashboardData["workspaces"];
    if (key === "reports") data.reports = (value.reports ?? []) as DashboardData["reports"];
    if (key === "recovery") {
      data.imports = (value.imports ?? []) as DashboardData["imports"];
      data.projectSelections = (value.projectSelections ?? []) as DashboardData["projectSelections"];
    }
  });
  return { data, errors: [...new Set(errors)], offline: settled.every((result) => result.status === "rejected") };
}

import { invoke } from "@tauri-apps/api/core";

export type TiendanubeCliAction = "login" | "pull" | "fork" | "watch";

export type TiendanubeCliStatus = {
  installed: boolean;
  version: string | null;
  multiStore: boolean;
};

export type TiendanubeStore = {
  alias: string;
  storeId: string | null;
  storeUrl: string | null;
  host: string | null;
  hasApi: boolean;
  hasFtp: boolean;
  isDefault: boolean;
  currentFolder: boolean;
  lastUsedAt: string | null;
};

export type TiendanubeTheme = {
  id: string;
  title: string;
  baseTheme: string | null;
  variant: string | null;
  version: string | null;
  themeType: string | null;
  productive: boolean;
  forked: boolean;
  archived: boolean;
  sectionable: boolean;
};

export type TiendanubeCliSession = {
  sessionId: string;
  action: TiendanubeCliAction;
  running: boolean;
  exitCode: number | null;
  lines: string[];
};

export type WorkspaceFileEntry = { path: string; isDirectory: boolean };

export type TiendanubeCliClient = {
  status(refresh?: boolean): Promise<TiendanubeCliStatus>;
  stores(refresh?: boolean): Promise<TiendanubeStore[]>;
  themes(alias: string, refresh?: boolean): Promise<TiendanubeTheme[]>;
  openPartnerPortal(): Promise<void>;
  workspaceRoot(): Promise<string>;
  openWorkspace(): Promise<void>;
  closeWorkspace(): Promise<void>;
  prepareWorkspace(input: { basePath: string; alias: string; themeId: string }): Promise<{ path: string }>;
  files(workspacePath: string): Promise<WorkspaceFileEntry[]>;
  start(input: { action: TiendanubeCliAction; workspacePath: string; themeId?: string; alias?: string }): Promise<TiendanubeCliSession>;
  poll(sessionId: string): Promise<TiendanubeCliSession>;
  input(sessionId: string, value: string): Promise<void>;
  stop(sessionId: string): Promise<TiendanubeCliSession>;
};

let statusRequest: Promise<TiendanubeCliStatus> | null = null;
let storesRequest: Promise<TiendanubeStore[]> | null = null;
const themeRequests = new Map<string, Promise<TiendanubeTheme[]>>();

function remember<T>(request: () => Promise<T>, onFailure: () => void) {
  return request().catch((error) => {
    onFailure();
    throw error;
  });
}

export const nativeTiendanubeCli: TiendanubeCliClient = {
  status: (refresh = false) => {
    if (refresh) statusRequest = null;
    statusRequest ??= remember(() => invoke<TiendanubeCliStatus>("tiendanube_cli_status"), () => { statusRequest = null; });
    return statusRequest;
  },
  stores: (refresh = false) => {
    if (refresh) {
      storesRequest = null;
      themeRequests.clear();
    }
    storesRequest ??= remember(() => invoke<TiendanubeStore[]>("tiendanube_cli_stores"), () => { storesRequest = null; });
    return storesRequest;
  },
  themes: (alias, refresh = false) => {
    if (refresh) themeRequests.delete(alias);
    const cached = themeRequests.get(alias);
    if (cached) return cached;
    const request = remember(() => invoke<TiendanubeTheme[]>("tiendanube_cli_themes", { alias }), () => { themeRequests.delete(alias); });
    themeRequests.set(alias, request);
    return request;
  },
  openPartnerPortal: () => invoke("tiendanube_open_partner_portal"),
  workspaceRoot: () => invoke<string>("tiendanube_workspace_root"),
  openWorkspace: () => invoke("tiendanube_open_workspace"),
  closeWorkspace: () => invoke("tiendanube_close_workspace"),
  prepareWorkspace: (request) => invoke("tiendanube_prepare_theme_workspace", { request }),
  files: (workspacePath) => invoke<WorkspaceFileEntry[]>("tiendanube_workspace_files", { workspacePath }),
  start: (request) => invoke("tiendanube_cli_start", { request }),
  poll: (sessionId) => invoke("tiendanube_cli_poll", { sessionId }),
  input: (sessionId, value) => invoke("tiendanube_cli_input", { sessionId, value }),
  stop: (sessionId) => invoke("tiendanube_cli_stop", { sessionId })
};

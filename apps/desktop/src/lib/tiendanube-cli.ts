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

export type TiendanubeCliClient = {
  status(): Promise<TiendanubeCliStatus>;
  stores(): Promise<TiendanubeStore[]>;
  themes(alias: string): Promise<TiendanubeTheme[]>;
  openPartnerPortal(): Promise<void>;
  prepareWorkspace(input: { basePath: string; alias: string; themeId: string }): Promise<{ path: string }>;
  start(input: { action: TiendanubeCliAction; workspacePath: string; themeId?: string; alias?: string }): Promise<TiendanubeCliSession>;
  poll(sessionId: string): Promise<TiendanubeCliSession>;
  input(sessionId: string, value: string): Promise<void>;
  stop(sessionId: string): Promise<TiendanubeCliSession>;
};

export const nativeTiendanubeCli: TiendanubeCliClient = {
  status: () => invoke("tiendanube_cli_status"),
  stores: () => invoke("tiendanube_cli_stores"),
  themes: (alias) => invoke("tiendanube_cli_themes", { alias }),
  openPartnerPortal: () => invoke("tiendanube_open_partner_portal"),
  prepareWorkspace: (request) => invoke("tiendanube_prepare_theme_workspace", { request }),
  start: (request) => invoke("tiendanube_cli_start", { request }),
  poll: (sessionId) => invoke("tiendanube_cli_poll", { sessionId }),
  input: (sessionId, value) => invoke("tiendanube_cli_input", { sessionId, value }),
  stop: (sessionId) => invoke("tiendanube_cli_stop", { sessionId })
};

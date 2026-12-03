import { invoke } from "@tauri-apps/api/core";

export type TiendanubeCliAction = "authorize" | "pull" | "fork" | "watch";

export type TiendanubeCliStatus = {
  installed: boolean;
  version: string | null;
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
  start(input: { action: TiendanubeCliAction; workspacePath: string; themeId?: string }): Promise<TiendanubeCliSession>;
  poll(sessionId: string): Promise<TiendanubeCliSession>;
  input(sessionId: string, value: string): Promise<void>;
  stop(sessionId: string): Promise<TiendanubeCliSession>;
};

export const nativeTiendanubeCli: TiendanubeCliClient = {
  status: () => invoke("tiendanube_cli_status"),
  start: (request) => invoke("tiendanube_cli_start", { request }),
  poll: (sessionId) => invoke("tiendanube_cli_poll", { sessionId }),
  input: (sessionId, value) => invoke("tiendanube_cli_input", { sessionId, value }),
  stop: (sessionId) => invoke("tiendanube_cli_stop", { sessionId })
};

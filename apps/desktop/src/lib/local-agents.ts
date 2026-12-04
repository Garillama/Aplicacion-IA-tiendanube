import { invoke } from "@tauri-apps/api/core";

export type LocalAgentKind = "codex" | "claude" | "antigravity";

export type LocalAgentStatus = {
  kind: LocalAgentKind;
  installed: boolean;
  version: string | null;
  authenticated: boolean;
};

export type LocalAgentSession = {
  sessionId: string;
  kind: LocalAgentKind;
  running: boolean;
  exitCode: number | null;
  lines: string[];
};

export type LocalAgentClient = {
  statuses(): Promise<LocalAgentStatus[]>;
  start(kind: LocalAgentKind): Promise<LocalAgentSession>;
  poll(sessionId: string): Promise<LocalAgentSession>;
  input(sessionId: string, value: string): Promise<void>;
  stop(sessionId: string): Promise<LocalAgentSession>;
};

const isTauri = () => "__TAURI_INTERNALS__" in window;

export const nativeLocalAgents: LocalAgentClient = {
  statuses: () => isTauri() ? invoke("local_agent_statuses") : Promise.resolve([]),
  start: (kind) => invoke("local_agent_auth_start", { kind }),
  poll: (sessionId) => invoke("local_agent_auth_poll", { sessionId }),
  input: (sessionId, value) => invoke("local_agent_auth_input", { sessionId, value }),
  stop: (sessionId) => invoke("local_agent_auth_stop", { sessionId })
};

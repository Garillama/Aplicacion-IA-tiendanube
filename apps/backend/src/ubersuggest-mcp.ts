export const UBERSUGGEST_MCP_ENDPOINT = "https://ubersuggest-mcp.neilpatelapi.com/mcp";

export class UbersuggestMcpError extends Error {
  constructor(public readonly code: string, public readonly status: number | null = null) {
    super(`Ubersuggest MCP: ${code}`);
    this.name = "UbersuggestMcpError";
  }
}

type JsonRpcResponse = { jsonrpc?: string; id?: unknown; result?: unknown; error?: unknown };

function readOnlyTool(name: string): boolean {
  const normalized = name.toLowerCase();
  const useful = /(?:domain|keyword|backlink|traffic|serp|audit|volume|authority|competitor|location|language)/u.test(normalized);
  const mutating = /(?:create|update|delete|remove|write|publish|article|project|track|campaign)/u.test(normalized);
  return useful && !mutating;
}

export class UbersuggestMcpClient {
  private requestId = 0;
  private discovered = new Set<string>();

  constructor(private readonly accessToken: string, private readonly fetchImpl: typeof fetch = fetch) {
    if (!accessToken) throw new Error("accessToken requerido");
  }

  private async rpc(method: string, params: Record<string, unknown>, signal: AbortSignal): Promise<unknown> {
    this.requestId += 1;
    const response = await this.fetchImpl(UBERSUGGEST_MCP_ENDPOINT, {
      method: "POST",
      headers: {
        authorization: `Bearer ${this.accessToken}`,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2025-03-26"
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: this.requestId, method, params }),
      signal
    });
    if (response.status === 401) throw new UbersuggestMcpError("oauth_required", 401);
    if (!response.ok) throw new UbersuggestMcpError(response.status >= 500 ? "upstream_unavailable" : "request_failed", response.status);
    const length = Number(response.headers.get("content-length") ?? 0);
    if (length > 2_000_000) throw new UbersuggestMcpError("response_too_large", response.status);
    const contentType = response.headers.get("content-type") ?? "";
    const text = await response.text();
    if (text.length > 2_000_000) throw new UbersuggestMcpError("response_too_large", response.status);
    let payload: JsonRpcResponse;
    try {
      if (contentType.includes("text/event-stream")) {
        const messages = text.split(/\r?\n\r?\n/u)
          .flatMap((event) => event.split(/\r?\n/u).filter((line) => line.startsWith("data:")))
          .map((line) => line.slice(5).trim())
          .filter((data) => data && data !== "[DONE]");
        if (!messages.length) throw new Error("empty stream");
        payload = JSON.parse(messages.at(-1)!) as JsonRpcResponse;
      } else if (contentType.includes("application/json")) {
        payload = JSON.parse(text) as JsonRpcResponse;
      } else {
        throw new UbersuggestMcpError("unsupported_response_type", response.status);
      }
    } catch (error) {
      if (error instanceof UbersuggestMcpError) throw error;
      throw new UbersuggestMcpError("invalid_response", response.status);
    }
    if (payload.error) throw new UbersuggestMcpError("rpc_error", response.status);
    return payload.result;
  }

  async initialize(signal: AbortSignal) {
    return this.rpc("initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "aplicacion-ia-tiendanube", version: "0.1.0" }
    }, signal);
  }

  async listReadOnlyTools(signal: AbortSignal): Promise<Array<{ name: string; description?: string }>> {
    const result = await this.rpc("tools/list", {}, signal) as { tools?: Array<{ name?: unknown; description?: unknown }> };
    const tools = (result.tools ?? [])
      .filter((tool): tool is { name: string; description?: string } => typeof tool.name === "string")
      .filter((tool) => readOnlyTool(tool.name))
      .map((tool) => ({ name: tool.name, ...(typeof tool.description === "string" ? { description: tool.description } : {}) }));
    this.discovered = new Set(tools.map((tool) => tool.name));
    return tools;
  }

  async callReadOnlyTool(name: string, args: Record<string, unknown>, signal: AbortSignal): Promise<unknown> {
    if (!this.discovered.has(name) || !readOnlyTool(name)) throw new UbersuggestMcpError("tool_not_allowed");
    if (JSON.stringify(args).length > 100_000) throw new UbersuggestMcpError("arguments_too_large");
    return this.rpc("tools/call", { name, arguments: args }, signal);
  }
}

import { describe, expect, it, vi } from "vitest";
import { UBERSUGGEST_MCP_ENDPOINT, UbersuggestMcpClient } from "./ubersuggest-mcp.js";

describe("UbersuggestMcpClient", () => {
  it("usa endpoint oficial y descubre solo herramientas de lectura", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      jsonrpc: "2.0", id: 1, result: { tools: [
        { name: "domain_overview", description: "Read domain" },
        { name: "keyword_suggestions" },
        { name: "project_delete" },
        { name: "article_create" }
      ] }
    }), { status: 200, headers: { "content-type": "application/json" } }));
    const api = new UbersuggestMcpClient("oauth-token", fetchMock);
    const tools = await api.listReadOnlyTools(new AbortController().signal);
    expect(tools.map((tool) => tool.name)).toEqual(["domain_overview", "keyword_suggestions"]);
    expect(String(fetchMock.mock.calls[0]![0])).toBe(UBERSUGGEST_MCP_ENDPOINT);
    expect(String(fetchMock.mock.calls[0]![0])).not.toContain("oauth-token");
  });

  it("solo ejecuta herramientas descubiertas y permitidas", async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        jsonrpc: "2.0", id: 1, result: { tools: [{ name: "site_audit_overview" }] }
      }), { status: 200, headers: { "content-type": "application/json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        jsonrpc: "2.0", id: 2, result: { content: [{ type: "text", text: "external data" }] }
      }), { status: 200, headers: { "content-type": "application/json" } }));
    const api = new UbersuggestMcpClient("oauth-token", fetchMock);
    await api.listReadOnlyTools(new AbortController().signal);
    await expect(api.callReadOnlyTool("project_delete", {}, new AbortController().signal))
      .rejects.toMatchObject({ code: "tool_not_allowed" });
    const result = await api.callReadOnlyTool("site_audit_overview", { domain: "example.com" }, new AbortController().signal);
    expect(result).toBeTruthy();
  });

  it("convierte 401 en OAuth requerido sin copiar cuerpo", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response('{"token":"leak"}', { status: 401 }));
    await expect(new UbersuggestMcpClient("token", fetchMock).initialize(new AbortController().signal))
      .rejects.toMatchObject({ code: "oauth_required", status: 401 });
  });

  it("acepta respuestas MCP Streamable HTTP en formato SSE", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(
      'event: message\ndata: {"jsonrpc":"2.0","id":1,"result":{"tools":[{"name":"keyword_volume"}]}}\n\n',
      { status: 200, headers: { "content-type": "text/event-stream" } }
    ));
    const tools = await new UbersuggestMcpClient("oauth-token", fetchMock)
      .listReadOnlyTools(new AbortController().signal);
    expect(tools).toEqual([{ name: "keyword_volume" }]);
  });
});

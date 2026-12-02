import { describe, expect, it, vi } from "vitest";
import {
  FIGMA_API_ORIGIN, FigmaClient, createFigmaPkce, exchangeFigmaCode, parseFigmaUrl
} from "./figma-client.js";

describe("Figma client", () => {
  it("parsea file key y node-id solo desde www.figma.com", () => {
    expect(parseFigmaUrl("https://www.figma.com/design/AbCdEf1234567890/Store?node-id=12-34#x"))
      .toMatchObject({ fileKey: "AbCdEf1234567890", nodeId: "12:34" });
    expect(() => parseFigmaUrl("https://evil.example/design/AbCdEf1234567890/x?node-id=1-2")).toThrow("invalid_url");
    expect(() => parseFigmaUrl("https://user:pass@www.figma.com/design/AbCdEf1234567890/x")).toThrow("invalid_url");
    expect(() => parseFigmaUrl("https://www.figma.com/design/short/x?node-id=bad")).toThrow("invalid_file_key");
  });

  it("genera PKCE y canjea codigo con Basic sin poner secretos en URL", async () => {
    const pkce = createFigmaPkce();
    expect(pkce.verifier.length).toBeGreaterThanOrEqual(43);
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      access_token: "access", refresh_token: "refresh", expires_in: 3600, user_id_string: "123"
    }), { status: 200 }));
    const token = await exchangeFigmaCode({
      clientId: "client", clientSecret: "secret", code: "code", verifier: pkce.verifier,
      redirectUri: "http://127.0.0.1:4310/oauth/figma/callback", fetchImpl: fetchMock,
      signal: new AbortController().signal
    });
    expect(token.refreshToken).toBe("refresh");
    expect(String(fetchMock.mock.calls[0]![0])).toBe(`${FIGMA_API_ORIGIN}/v1/oauth/token`);
    expect(String(fetchMock.mock.calls[0]![0])).not.toContain("secret");
    expect(new Headers(fetchMock.mock.calls[0]![1]?.headers).get("authorization")).toMatch(/^Basic /u);
  });

  it("solicita contexto y captura juntos para un nodo", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = String(input);
      return new Response(JSON.stringify(url.includes("/images/")
        ? { images: { "12:34": "https://cdn.example/render.png" } }
        : { name: "Store", nodes: { "12:34": { document: { id: "12:34", name: "Hero", type: "FRAME" } } } }),
      { status: 200, headers: { "content-type": "application/json" } });
    });
    const target = parseFigmaUrl("https://www.figma.com/design/AbCdEf1234567890/Store?node-id=12-34");
    const result = await new FigmaClient("token", fetchMock).inspect(target, 8, new AbortController().signal);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.selectionRequired).toBe(false);
    expect(String(fetchMock.mock.calls[0]![0])).toContain("/nodes?ids=12%3A34&depth=8");
    expect(String(fetchMock.mock.calls[1]![0])).toContain("format=png");
  });

  it("usa X-Figma-Token exclusivamente para token manual", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ document: {
      id: "0:0", name: "Document", type: "DOCUMENT", children: []
    } }), { status: 200 }));
    const target = parseFigmaUrl("https://www.figma.com/design/AbCdEf1234567890/Store");
    await new FigmaClient("personal-token", fetchMock, "manual").inspect(target, 2, new AbortController().signal);
    const headers = new Headers(fetchMock.mock.calls[0]![1]?.headers);
    expect(headers.get("x-figma-token")).toBe("personal-token");
    expect(headers.has("authorization")).toBe(false);
  });

  it("devuelve rate limit sin copiar el cuerpo remoto", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response('{"token":"leak"}', {
      status: 429, headers: { "retry-after": "12" }
    }));
    const target = parseFigmaUrl("https://www.figma.com/design/AbCdEf1234567890/Store");
    await expect(new FigmaClient("token", fetchMock).inspect(target, 2, new AbortController().signal))
      .rejects.toMatchObject({ code: "rate_limited", retryAfterSeconds: 12 });
  });
});

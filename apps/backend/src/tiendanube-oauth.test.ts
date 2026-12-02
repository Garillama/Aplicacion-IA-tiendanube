import { describe, expect, it, vi } from "vitest";
import { exchangeTiendanubeCode } from "./tiendanube-oauth.js";

describe("exchangeTiendanubeCode", () => {
  it("envia secretos solo en POST JSON al host oficial", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      access_token: "new-access-token",
      user_id: 123456,
      scope: "read_products,read_orders"
    }), { status: 200 }));
    const result = await exchangeTiendanubeCode({
      appId: "123",
      clientSecret: "client-secret",
      code: "authorization-code",
      signal: new AbortController().signal,
      fetchImpl: fetchMock
    });
    expect(result).toEqual({
      accessToken: "new-access-token",
      userId: "123456",
      scopes: ["read_products", "read_orders"]
    });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe("https://www.tiendanube.com/apps/authorize/token");
    expect(String(url)).not.toContain("authorization-code");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toMatchObject({ grant_type: "authorization_code" });
  });

  it("sanitiza rechazo sin copiar el cuerpo remoto", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response('{"secret":"remote"}', { status: 401 }));
    let caught: unknown;
    try {
      await exchangeTiendanubeCode({
        appId: "123",
        clientSecret: "client-secret",
        code: "bad-code",
        signal: new AbortController().signal,
        fetchImpl: fetchMock
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toMatchObject({ code: "oauth_exchange_rejected" });
    expect(JSON.stringify(caught)).not.toContain("remote");
  });
});

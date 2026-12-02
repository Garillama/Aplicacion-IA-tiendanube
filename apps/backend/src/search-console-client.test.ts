import { describe, expect, it, vi } from "vitest";
import { SEARCH_CONSOLE_SCOPE, SearchConsoleClient, createGooglePkce, exchangeGoogleCode } from "./search-console-client.js";

describe("SearchConsoleClient", () => {
  it("genera PKCE S256 con entropia suficiente", () => {
    const pkce = createGooglePkce();
    expect(pkce.verifier.length).toBeGreaterThanOrEqual(43);
    expect(pkce.challenge).toMatch(/^[A-Za-z0-9_-]+$/u);
    expect(SEARCH_CONSOLE_SCOPE).toContain("readonly");
  });

  it("canjea codigo por POST form sin secretos en URL", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      access_token: "access", refresh_token: "refresh", expires_in: 3600, scope: SEARCH_CONSOLE_SCOPE
    }), { status: 200 }));
    const result = await exchangeGoogleCode({
      clientId: "desktop.apps.googleusercontent.com", code: "code", verifier: "v".repeat(48),
      redirectUri: "http://127.0.0.1:4310/oauth/google-search-console/callback",
      signal: new AbortController().signal, fetchImpl: fetchMock
    });
    expect(result.refreshToken).toBe("refresh");
    expect(String(fetchMock.mock.calls[0]![0])).not.toContain("code");
  });

  it("forma sites, sitemaps, analytics e inspection con validacion", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => new Response("{}", { status: 200 }));
    const api = new SearchConsoleClient("token", fetchMock);
    const signal = new AbortController().signal;
    await api.listSites(signal);
    await api.listSitemaps("https://shop.example/catalog/", signal);
    await api.searchAnalytics("sc-domain:shop.example", {
      startDate: "2026-10-01", endDate: "2026-10-31", dimensions: ["page"], rowLimit: 100,
      dimensionFilterGroups: [{ filters: [{ dimension: "query", operator: "contains", expression: "zapatos" }] }]
    }, signal);
    await api.inspectUrl("https://shop.example/", "https://shop.example/products/a", "es-MX", signal);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(String(fetchMock.mock.calls[3]![0])).toBe("https://searchconsole.googleapis.com/v1/urlInspection/index:inspect");
    expect(String(fetchMock.mock.calls[3]![1]?.body)).toContain("inspectionUrl");
  });

  it("rechaza propiedad, dimensiones, filas y URLs externas", async () => {
    const api = new SearchConsoleClient("token", vi.fn<typeof fetch>());
    const signal = new AbortController().signal;
    expect(() => api.listSitemaps("https://user:pass@shop.example/path", signal)).toThrow("invalid_site_url");
    expect(() => api.searchAnalytics("https://shop.example/", {
      startDate: "2026-10-31", endDate: "2026-10-01", dimensions: ["bad"]
    }, signal)).toThrow("invalid_date_range");
    expect(() => api.inspectUrl("https://shop.example/", "https://evil.example/x", "es-MX", signal))
      .toThrow("url_outside_property");
    expect(() => api.inspectUrl("https://shop.example/catalog/", "https://shop.example/products/x", "es-MX", signal))
      .toThrow("url_outside_property");
    expect(() => api.searchAnalytics("https://shop.example/", {
      startDate: "2026-02-30", endDate: "2026-03-01", type: "everything"
    }, signal)).toThrow("invalid_date_range");
    expect(() => api.searchAnalytics("https://shop.example/", {
      startDate: "2026-02-01", endDate: "2026-03-01", type: "everything"
    }, signal)).toThrow("invalid_search_type");
    expect(() => api.searchAnalytics("https://shop.example/", {
      startDate: "2026-02-01", endDate: "2026-03-01",
      dimensionFilterGroups: [{ filters: [{ dimension: "bad", expression: "x" }] }]
    }, signal)).toThrow("invalid_dimension_filter");
  });
});

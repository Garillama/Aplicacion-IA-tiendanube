import { describe, expect, it, vi } from "vitest";
import { TiendanubeApiError, TiendanubeClient } from "./tiendanube-client.js";

function client(fetchImpl: typeof fetch, sleep?: (milliseconds: number, signal: AbortSignal) => Promise<void>) {
  return new TiendanubeClient({
    storeId: "123456",
    accessToken: "local-test-token",
    userAgent: "Aplicacion IA (dev@example.test)",
    fetchImpl,
    ...(sleep ? { sleep } : {})
  });
}

describe("TiendanubeClient", () => {
  it("usa version estable y headers obligatorios sin exponer el token en URL", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ id: 123456 }), {
      status: 200,
      headers: { "content-type": "application/json" }
    }));
    const store = await client(fetchMock).getStore(new AbortController().signal);
    expect(store.id).toBe(123456);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe("https://api.tiendanube.com/2025-03/123456/store");
    expect(String(url)).not.toContain("local-test-token");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer local-test-token");
    expect(new Headers(init?.headers).get("user-agent")).toContain("dev@example.test");
  });

  it("rechaza filtros y tamanos fuera del contrato", async () => {
    const api = client(vi.fn<typeof fetch>());
    await expect(api.list("products", { password: "x" }, new AbortController().signal))
      .rejects.toMatchObject({ code: "filter_not_allowed" });
    await expect(api.list("products", { per_page: 201 }, new AbortController().signal))
      .rejects.toMatchObject({ code: "invalid_page_size" });
  });

  it("pagina siguiendo Link y entrega cada pagina sin persistir cuerpos", async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify([{ id: 1 }, { id: 2 }]), {
        status: 200,
        headers: {
          link: '<https://api.tiendanube.com/2025-03/123456/products?page=2&per_page=2>; rel="next"',
          "x-total-count": "3",
          "x-rate-limit-remaining": "38"
        }
      }))
      .mockResolvedValueOnce(new Response(JSON.stringify([{ id: 3 }]), {
        status: 200,
        headers: { "x-rate-limit-remaining": "37" }
      }));
    const seen: number[] = [];
    const result = await client(fetchMock).paginate("products", { per_page: 2 }, {
      maxPages: 10,
      maxItems: 100,
      signal: new AbortController().signal,
      onPage: async (page) => { seen.push(...page.items.map((item) => Number((item as { id: number }).id))); }
    });
    expect(result).toMatchObject({ itemCount: 3, pageCount: 2 });
    expect(seen).toEqual([1, 2, 3]);
  });

  it("bloquea Link que sale del host/version/tienda", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response("[]", {
      status: 200,
      headers: { link: '<https://evil.example/steal>; rel="next"' }
    }));
    await expect(client(fetchMock).list("products", {}, new AbortController().signal))
      .rejects.toMatchObject({ code: "unsafe_pagination_url" });
  });

  it("reintenta 429 de forma acotada y conserva rate limit", async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("{}", {
        status: 429,
        headers: { "retry-after": "1", "x-rate-limit-remaining": "0" }
      }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 123456 }), { status: 200 }));
    const sleep = vi.fn(async () => undefined);
    await client(fetchMock, sleep).getStore(new AbortController().signal);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(1000, expect.any(AbortSignal));
  });

  it("tipa 401 sin incluir la respuesta remota", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ token: "sensible" }), {
      status: 401
    }));
    let caught: unknown;
    try {
      await client(fetchMock).getStore(new AbortController().signal);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(TiendanubeApiError);
    expect(caught).toMatchObject({ code: "unauthorized", status: 401, retryable: false });
    expect(JSON.stringify(caught)).not.toContain("sensible");
  });

  it("aborta una solicitud en curso sin reintentar", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
      await new Promise<void>((_resolvePromise, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      });
      return new Response("{}");
    });
    const controller = new AbortController();
    const pending = client(fetchMock).getStore(controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: "request_cancelled", retryable: false });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("escribe solo recursos e ids permitidos con JSON explicito", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ id: 77 }), {
      status: 201,
      headers: { "content-type": "application/json" }
    }));
    await client(fetchMock).write("products", "create", null, { name: "Demo" }, new AbortController().signal);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe("https://api.tiendanube.com/2025-03/123456/products");
    expect(init?.method).toBe("POST");
    expect(init?.body).toBe('{"name":"Demo"}');
    expect(new Headers(init?.headers).get("content-type")).toBe("application/json; charset=utf-8");
  });
});

import {
  TIENDANUBE_API_ORIGIN,
  TIENDANUBE_API_VERSION,
  listResourceDefinition,
  type TiendanubeListResource,
  type TiendanubeWritableResource
} from "./tiendanube-catalog.js";

export type TiendanubeRateLimit = {
  limit: number | null;
  remaining: number | null;
  resetMs: number | null;
};

export type TiendanubePage = {
  items: unknown[];
  totalCount: number | null;
  nextUrl: string | null;
  rateLimit: TiendanubeRateLimit;
};

export class TiendanubeApiError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number | null,
    public readonly retryable: boolean,
    public readonly rateLimit: TiendanubeRateLimit | null = null
  ) {
    super(`Tiendanube API: ${code}`);
    this.name = "TiendanubeApiError";
  }
}

type FetchLike = typeof fetch;
type Sleep = (milliseconds: number, signal: AbortSignal) => Promise<void>;

type ClientOptions = {
  storeId: string;
  accessToken: string;
  userAgent: string;
  fetchImpl?: FetchLike;
  sleep?: Sleep;
};

function integerHeader(headers: Headers, name: string): number | null {
  const value = headers.get(name);
  if (value === null || !/^\d+$/u.test(value)) return null;
  return Number(value);
}

function rateLimit(headers: Headers): TiendanubeRateLimit {
  return {
    limit: integerHeader(headers, "x-rate-limit-limit"),
    remaining: integerHeader(headers, "x-rate-limit-remaining"),
    resetMs: integerHeader(headers, "x-rate-limit-reset")
  };
}

function nextLink(headers: Headers): string | null {
  const link = headers.get("link");
  if (!link) return null;
  for (const part of link.split(",")) {
    const match = /^\s*<([^>]+)>;\s*rel="([^"]+)"\s*$/u.exec(part);
    if (match?.[2] === "next") return match[1] ?? null;
  }
  return null;
}

function defaultSleep(milliseconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolvePromise, reject) => {
    const timer = setTimeout(resolvePromise, milliseconds);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new TiendanubeApiError("request_cancelled", null, false));
    }, { once: true });
  });
}

export class TiendanubeClient {
  private readonly fetchImpl: FetchLike;
  private readonly sleep: Sleep;
  private readonly baseUrl: string;

  constructor(private readonly options: ClientOptions) {
    if (!/^[1-9]\d*$/u.test(options.storeId)) throw new Error("storeId invalido");
    if (!options.accessToken) throw new Error("accessToken requerido");
    if (
      options.userAgent.trim().length < 5 ||
      /[\r\n]/u.test(options.userAgent) ||
      !/(?:https?:\/\/|[^\s()]+@[^\s()]+\.[^\s()]+)/iu.test(options.userAgent)
    ) throw new Error("userAgent con contacto requerido");
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.sleep = options.sleep ?? defaultSleep;
    this.baseUrl = `${TIENDANUBE_API_ORIGIN}/${TIENDANUBE_API_VERSION}/${options.storeId}`;
  }

  private validateUrl(rawUrl: string): URL {
    const url = new URL(rawUrl, this.baseUrl);
    const expectedPrefix = `/${TIENDANUBE_API_VERSION}/${this.options.storeId}/`;
    if (url.origin !== TIENDANUBE_API_ORIGIN || !url.pathname.startsWith(expectedPrefix)) {
      throw new TiendanubeApiError("unsafe_pagination_url", null, false);
    }
    return url;
  }

  private retryDelay(response: Response): number {
    const retryAfter = response.headers.get("retry-after");
    if (retryAfter && /^\d+$/u.test(retryAfter)) return Math.min(Number(retryAfter) * 1000, 5_000);
    return Math.min(integerHeader(response.headers, "x-rate-limit-reset") ?? 500, 5_000);
  }

  private async requestUrl(
    rawUrl: string,
    init: { method?: "GET" | "POST" | "PUT" | "DELETE"; body?: unknown; signal: AbortSignal }
  ): Promise<Response> {
    const url = this.validateUrl(rawUrl);
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      let response: Response;
      try {
        const requestInit: RequestInit = {
          method: init.method ?? "GET",
          headers: {
            authorization: `Bearer ${this.options.accessToken}`,
            "user-agent": this.options.userAgent,
            accept: "application/json",
            ...(init.body === undefined ? {} : { "content-type": "application/json; charset=utf-8" })
          },
          signal: init.signal,
          ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) })
        };
        response = await this.fetchImpl(url, requestInit);
      } catch (error) {
        if (init.signal.aborted) throw new TiendanubeApiError("request_cancelled", null, false);
        if (attempt === 3) throw new TiendanubeApiError("network_error", null, true);
        await this.sleep(250 * attempt, init.signal);
        continue;
      }
      if (response.ok) return response;
      const retryable = response.status === 429 || response.status >= 500;
      if (retryable && attempt < 3) {
        await this.sleep(this.retryDelay(response), init.signal);
        continue;
      }
      const code = response.status === 401 ? "unauthorized"
        : response.status === 402 ? "payment_required"
          : response.status === 403 ? "forbidden_scope"
            : response.status === 404 ? "not_found"
              : response.status === 422 ? "invalid_payload"
                : response.status === 429 ? "rate_limited"
                  : response.status >= 500 ? "upstream_unavailable"
                    : "request_failed";
      throw new TiendanubeApiError(code, response.status, retryable, rateLimit(response.headers));
    }
    throw new TiendanubeApiError("network_error", null, true);
  }

  async getStore(signal: AbortSignal): Promise<Record<string, unknown>> {
    const response = await this.requestUrl(`${this.baseUrl}/store`, { signal });
    return await response.json() as Record<string, unknown>;
  }

  async list(
    resource: TiendanubeListResource,
    filters: Record<string, string | number | boolean>,
    signal: AbortSignal
  ): Promise<TiendanubePage> {
    const definition = listResourceDefinition(resource);
    const url = new URL(`${this.baseUrl}${definition.path}`);
    for (const [key, value] of Object.entries(filters)) {
      if (![...definition.filters, "page", "per_page"].includes(key)) {
        throw new TiendanubeApiError("filter_not_allowed", null, false);
      }
      if (key === "per_page" && (!Number.isInteger(Number(value)) || Number(value) < 1 || Number(value) > 200)) {
        throw new TiendanubeApiError("invalid_page_size", null, false);
      }
      if (key === "page" && (!Number.isInteger(Number(value)) || Number(value) < 1)) {
        throw new TiendanubeApiError("invalid_page", null, false);
      }
      url.searchParams.set(key, String(value));
    }
    return this.readPage(url.toString(), signal);
  }

  private async readPage(url: string, signal: AbortSignal): Promise<TiendanubePage> {
    const response = await this.requestUrl(url, { signal });
    const body = await response.json();
    if (!Array.isArray(body)) throw new TiendanubeApiError("invalid_response", response.status, false);
    const nextUrl = nextLink(response.headers);
    if (nextUrl) this.validateUrl(nextUrl);
    return {
      items: body,
      totalCount: integerHeader(response.headers, "x-total-count"),
      nextUrl,
      rateLimit: rateLimit(response.headers)
    };
  }

  async paginate(
    resource: TiendanubeListResource,
    filters: Record<string, string | number | boolean>,
    options: {
      maxPages: number;
      maxItems: number;
      signal: AbortSignal;
      onPage: (page: TiendanubePage, pageNumber: number) => Promise<void>;
    }
  ): Promise<{ itemCount: number; pageCount: number; rateLimit: TiendanubeRateLimit }> {
    if (!Number.isInteger(options.maxPages) || options.maxPages < 1 || options.maxPages > 1000) {
      throw new TiendanubeApiError("invalid_max_pages", null, false);
    }
    if (!Number.isInteger(options.maxItems) || options.maxItems < 1 || options.maxItems > 1_000_000) {
      throw new TiendanubeApiError("invalid_max_items", null, false);
    }
    let page = await this.list(resource, { ...filters, page: filters.page ?? 1, per_page: filters.per_page ?? 200 }, options.signal);
    let pageCount = 0;
    let itemCount = 0;
    for (;;) {
      pageCount += 1;
      itemCount += page.items.length;
      await options.onPage(page, pageCount);
      if (!page.nextUrl || pageCount >= options.maxPages || itemCount >= options.maxItems) {
        return { itemCount, pageCount, rateLimit: page.rateLimit };
      }
      page = await this.readPage(page.nextUrl, options.signal);
    }
  }

  async write(
    resource: TiendanubeWritableResource,
    operation: "create" | "update" | "delete",
    resourceId: string | null,
    payload: Record<string, unknown>,
    signal: AbortSignal
  ): Promise<Record<string, unknown>> {
    const definition = listResourceDefinition(resource);
    if (operation !== "create" && (!resourceId || !/^[1-9]\d*$/u.test(resourceId))) {
      throw new TiendanubeApiError("invalid_resource_id", null, false);
    }
    const url = `${this.baseUrl}${definition.path}${resourceId ? `/${resourceId}` : ""}`;
    const response = await this.requestUrl(url, {
      method: operation === "create" ? "POST" : operation === "update" ? "PUT" : "DELETE",
      body: operation === "delete" ? undefined : payload,
      signal
    });
    if (response.status === 204 || operation === "delete") return { deleted: true, resourceId };
    return await response.json() as Record<string, unknown>;
  }
}

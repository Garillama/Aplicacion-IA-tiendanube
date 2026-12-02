import { createHash, randomBytes } from "node:crypto";

const WEBMASTERS_ORIGIN = "https://www.googleapis.com";
const INSPECTION_ORIGIN = "https://searchconsole.googleapis.com";
export const SEARCH_CONSOLE_SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";

export class SearchConsoleError extends Error {
  constructor(public readonly code: string, public readonly status: number | null, public readonly retryable = false) {
    super(`Search Console: ${code}`);
    this.name = "SearchConsoleError";
  }
}

export function createGooglePkce() {
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

export async function exchangeGoogleCode(options: {
  clientId: string;
  code: string;
  verifier: string;
  redirectUri: string;
  fetchImpl?: typeof fetch;
  signal: AbortSignal;
}) {
  const response = await (options.fetchImpl ?? fetch)("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: options.clientId,
      code: options.code,
      code_verifier: options.verifier,
      redirect_uri: options.redirectUri,
      grant_type: "authorization_code"
    }),
    signal: options.signal
  });
  if (!response.ok) throw new SearchConsoleError("oauth_exchange_failed", response.status, false);
  const body = await response.json() as Record<string, unknown>;
  if (typeof body.access_token !== "string" || typeof body.refresh_token !== "string") {
    throw new SearchConsoleError("oauth_response_invalid", response.status, false);
  }
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token,
    expiresIn: typeof body.expires_in === "number" ? body.expires_in : 3600,
    scopes: typeof body.scope === "string" ? body.scope.split(" ").filter(Boolean) : []
  };
}

export async function refreshGoogleToken(options: {
  clientId: string;
  refreshToken: string;
  fetchImpl?: typeof fetch;
  signal: AbortSignal;
}) {
  const response = await (options.fetchImpl ?? fetch)("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: options.clientId,
      refresh_token: options.refreshToken,
      grant_type: "refresh_token"
    }),
    signal: options.signal
  });
  if (!response.ok) throw new SearchConsoleError("oauth_refresh_failed", response.status, false);
  const body = await response.json() as Record<string, unknown>;
  if (typeof body.access_token !== "string") throw new SearchConsoleError("oauth_response_invalid", response.status);
  return { accessToken: body.access_token, expiresIn: typeof body.expires_in === "number" ? body.expires_in : 3600 };
}

function validSiteUrl(siteUrl: string): boolean {
  if (/^sc-domain:[a-z0-9.-]+$/iu.test(siteUrl)) return true;
  try {
    const url = new URL(siteUrl);
    return /^https?:$/u.test(url.protocol) && !url.username && !url.password && !url.search && !url.hash;
  } catch { return false; }
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

type SearchAnalyticsFilter = {
  dimension: string;
  operator?: string;
  expression: string;
};

export type SearchAnalyticsQuery = {
  startDate: string;
  endDate: string;
  dimensions?: string[];
  type?: string;
  rowLimit?: number;
  startRow?: number;
  aggregationType?: string;
  dimensionFilterGroups?: Array<{ groupType?: string; filters: SearchAnalyticsFilter[] }>;
};

export class SearchConsoleClient {
  constructor(private readonly accessToken: string, private readonly fetchImpl: typeof fetch = fetch) {
    if (!accessToken) throw new Error("accessToken requerido");
  }

  private async request(url: string, init: RequestInit, signal: AbortSignal): Promise<Record<string, unknown>> {
    const parsed = new URL(url);
    if (![WEBMASTERS_ORIGIN, INSPECTION_ORIGIN].includes(parsed.origin)) throw new SearchConsoleError("unsafe_url", null);
    const response = await this.fetchImpl(parsed, {
      ...init,
      headers: { authorization: `Bearer ${this.accessToken}`, accept: "application/json", ...(init.headers ?? {}) },
      signal
    });
    if (!response.ok) {
      const retryable = response.status === 429 || response.status >= 500;
      const code = response.status === 401 ? "unauthorized" : response.status === 403 ? "forbidden"
        : response.status === 429 ? "quota_exceeded" : retryable ? "upstream_unavailable" : "request_failed";
      throw new SearchConsoleError(code, response.status, retryable);
    }
    return await response.json() as Record<string, unknown>;
  }

  listSites(signal: AbortSignal) {
    return this.request(`${WEBMASTERS_ORIGIN}/webmasters/v3/sites`, { method: "GET" }, signal);
  }

  listSitemaps(siteUrl: string, signal: AbortSignal) {
    if (!validSiteUrl(siteUrl)) throw new SearchConsoleError("invalid_site_url", null);
    return this.request(`${WEBMASTERS_ORIGIN}/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/sitemaps`, { method: "GET" }, signal);
  }

  searchAnalytics(siteUrl: string, query: SearchAnalyticsQuery, signal: AbortSignal) {
    if (!validSiteUrl(siteUrl)) throw new SearchConsoleError("invalid_site_url", null);
    if (!validDate(query.startDate) || !validDate(query.endDate) || query.startDate > query.endDate) {
      throw new SearchConsoleError("invalid_date_range", null);
    }
    const allowedDimensions = new Set(["date", "hour", "query", "page", "country", "device", "searchAppearance"]);
    if (query.dimensions?.some((value) => !allowedDimensions.has(value))) throw new SearchConsoleError("invalid_dimension", null);
    const allowedTypes = new Set(["web", "image", "video", "news", "discover", "googleNews"]);
    if (query.type && !allowedTypes.has(query.type)) throw new SearchConsoleError("invalid_search_type", null);
    const allowedAggregations = new Set(["auto", "byPage", "byProperty", "byNewsShowcasePanel"]);
    if (query.aggregationType && !allowedAggregations.has(query.aggregationType)) {
      throw new SearchConsoleError("invalid_aggregation_type", null);
    }
    const allowedOperators = new Set(["equals", "notEquals", "contains", "notContains", "includingRegex", "excludingRegex"]);
    for (const group of query.dimensionFilterGroups ?? []) {
      if ((group.groupType ?? "and") !== "and" || group.filters.some((filter) =>
        !allowedDimensions.has(filter.dimension) || !allowedOperators.has(filter.operator ?? "equals") || !filter.expression)) {
        throw new SearchConsoleError("invalid_dimension_filter", null);
      }
    }
    const rowLimit = query.rowLimit ?? 1000;
    if (!Number.isInteger(rowLimit) || rowLimit < 1 || rowLimit > 25_000) throw new SearchConsoleError("invalid_row_limit", null);
    return this.request(`${WEBMASTERS_ORIGIN}/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...query, rowLimit })
    }, signal);
  }

  inspectUrl(siteUrl: string, inspectionUrl: string, languageCode: string, signal: AbortSignal) {
    if (!validSiteUrl(siteUrl)) throw new SearchConsoleError("invalid_site_url", null);
    const target = new URL(inspectionUrl);
    if (siteUrl.startsWith("sc-domain:")) {
      const domain = siteUrl.slice("sc-domain:".length);
      if (target.hostname !== domain && !target.hostname.endsWith(`.${domain}`)) throw new SearchConsoleError("url_outside_property", null);
    } else {
      const property = new URL(siteUrl);
      if (target.origin !== property.origin || !target.toString().startsWith(property.toString())) {
        throw new SearchConsoleError("url_outside_property", null);
      }
    }
    if (!/^[a-z]{2,3}(?:-[A-Z]{2})?$/u.test(languageCode)) throw new SearchConsoleError("invalid_language_code", null);
    return this.request(`${INSPECTION_ORIGIN}/v1/urlInspection/index:inspect`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ inspectionUrl: target.toString(), siteUrl, languageCode })
    }, signal);
  }
}

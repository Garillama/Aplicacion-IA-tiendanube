import { createHash, randomBytes } from "node:crypto";

export const FIGMA_API_ORIGIN = "https://api.figma.com";
export const FIGMA_OAUTH_ORIGIN = "https://www.figma.com";
export const FIGMA_CONTENT_SCOPE = "file_content:read";

export class FigmaError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number | null = null,
    public readonly retryAfterSeconds: number | null = null
  ) {
    super(`Figma: ${code}`);
    this.name = "FigmaError";
  }
}

export type FigmaTarget = { fileKey: string; nodeId: string | null; sourceUrl: string };

export function parseFigmaUrl(raw: string): FigmaTarget {
  let url: URL;
  try { url = new URL(raw); } catch { throw new FigmaError("invalid_url"); }
  if (url.protocol !== "https:" || url.hostname !== "www.figma.com" || url.username || url.password) {
    throw new FigmaError("invalid_url");
  }
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length < 2 || !/^[A-Za-z0-9-]+$/u.test(parts[0] ?? "")) throw new FigmaError("invalid_url");
  const fileKey = parts[1] ?? "";
  if (!/^[A-Za-z0-9_-]{10,128}$/u.test(fileKey)) throw new FigmaError("invalid_file_key");
  const rawNode = url.searchParams.get("node-id");
  const nodeId = rawNode?.replace(/-/gu, ":") ?? null;
  if (nodeId && !/^[0-9]+(?::[0-9]+)+$/u.test(nodeId)) throw new FigmaError("invalid_node_id");
  const canonical = new URL(`https://www.figma.com/${parts[0]}/${fileKey}`);
  if (nodeId) canonical.searchParams.set("node-id", nodeId);
  return { fileKey, nodeId, sourceUrl: canonical.toString() };
}

export function createFigmaPkce() {
  const verifier = randomBytes(48).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

function basicAuth(clientId: string, clientSecret: string) {
  return `Basic ${Buffer.from(`${clientId}:${clientSecret}`, "utf8").toString("base64")}`;
}

async function oauthRequest(path: string, options: {
  clientId: string; clientSecret: string; body: URLSearchParams; fetchImpl?: typeof fetch; signal: AbortSignal;
}) {
  const response = await (options.fetchImpl ?? fetch)(`${FIGMA_API_ORIGIN}${path}`, {
    method: "POST",
    headers: {
      authorization: basicAuth(options.clientId, options.clientSecret),
      "content-type": "application/x-www-form-urlencoded"
    },
    body: options.body,
    signal: options.signal,
    redirect: "error"
  });
  if (!response.ok) throw new FigmaError("oauth_failed", response.status);
  const payload = await response.json() as Record<string, unknown>;
  if (typeof payload.access_token !== "string") throw new FigmaError("oauth_response_invalid", response.status);
  return {
    accessToken: payload.access_token,
    refreshToken: typeof payload.refresh_token === "string" ? payload.refresh_token : null,
    expiresIn: typeof payload.expires_in === "number" ? payload.expires_in : 7_776_000,
    userId: typeof payload.user_id_string === "string" ? payload.user_id_string : null
  };
}

export function exchangeFigmaCode(options: {
  clientId: string; clientSecret: string; code: string; verifier: string; redirectUri: string;
  fetchImpl?: typeof fetch; signal: AbortSignal;
}) {
  return oauthRequest("/v1/oauth/token", {
    ...options,
    body: new URLSearchParams({
      redirect_uri: options.redirectUri,
      code: options.code,
      grant_type: "authorization_code",
      code_verifier: options.verifier
    })
  });
}

export function refreshFigmaToken(options: {
  clientId: string; clientSecret: string; refreshToken: string; fetchImpl?: typeof fetch; signal: AbortSignal;
}) {
  return oauthRequest("/v1/oauth/refresh", {
    ...options,
    body: new URLSearchParams({ refresh_token: options.refreshToken })
  });
}

export class FigmaClient {
  constructor(
    private readonly accessToken: string,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly authMode: "oauth" | "manual" = "oauth"
  ) {
    if (!accessToken) throw new Error("accessToken requerido");
  }

  private async request(path: string, signal: AbortSignal): Promise<Record<string, unknown>> {
    const url = new URL(path, FIGMA_API_ORIGIN);
    if (url.origin !== FIGMA_API_ORIGIN || !url.pathname.startsWith("/v1/")) throw new FigmaError("unsafe_url");
    const response = await this.fetchImpl(url, {
      method: "GET",
      headers: {
        ...(this.authMode === "manual" ? { "x-figma-token": this.accessToken } : { authorization: `Bearer ${this.accessToken}` }),
        accept: "application/json"
      },
      signal,
      redirect: "error"
    });
    if (!response.ok) {
      const retryAfter = response.status === 429 ? Number(response.headers.get("retry-after")) : null;
      const code = response.status === 401 ? "unauthorized" : response.status === 403 ? "forbidden"
        : response.status === 404 ? "not_found" : response.status === 429 ? "rate_limited"
          : response.status >= 500 ? "upstream_unavailable" : "request_failed";
      throw new FigmaError(code, response.status, Number.isFinite(retryAfter) ? retryAfter : null);
    }
    const declared = Number(response.headers.get("content-length") ?? 0);
    if (declared > 8_000_000) throw new FigmaError("response_too_large", response.status);
    const text = await response.text();
    if (text.length > 8_000_000) throw new FigmaError("response_too_large", response.status);
    try { return JSON.parse(text) as Record<string, unknown>; }
    catch { throw new FigmaError("invalid_response", response.status); }
  }

  async inspect(target: FigmaTarget, depth: number, signal: AbortSignal) {
    if (!Number.isInteger(depth) || depth < 1 || depth > 12) throw new FigmaError("invalid_depth");
    const key = encodeURIComponent(target.fileKey);
    if (!target.nodeId) {
      const file = await this.request(`/v1/files/${key}?depth=2`, signal);
      return { file, render: null, variables: null, selectionRequired: true };
    }
    const id = encodeURIComponent(target.nodeId);
    const [file, render] = await Promise.all([
      this.request(`/v1/files/${key}/nodes?ids=${id}&depth=${depth}`, signal),
      this.request(`/v1/images/${key}?ids=${id}&format=png&scale=1`, signal)
    ]);
    return { file, render, variables: null, selectionRequired: false };
  }

  getVariables(fileKey: string, signal: AbortSignal) {
    if (!/^[A-Za-z0-9_-]{10,128}$/u.test(fileKey)) throw new FigmaError("invalid_file_key");
    return this.request(`/v1/files/${encodeURIComponent(fileKey)}/variables/local`, signal);
  }
}

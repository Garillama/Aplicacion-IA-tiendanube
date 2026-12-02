export class TiendanubeOauthError extends Error {
  constructor(public readonly code: string) {
    super(`Tiendanube OAuth: ${code}`);
    this.name = "TiendanubeOauthError";
  }
}

export async function exchangeTiendanubeCode(options: {
  appId: string;
  clientSecret: string;
  code: string;
  signal: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<{ accessToken: string; userId: string; scopes: string[] }> {
  const fetchImpl = options.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl("https://www.tiendanube.com/apps/authorize/token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_id: options.appId,
        client_secret: options.clientSecret,
        grant_type: "authorization_code",
        code: options.code
      }),
      signal: options.signal
    });
  } catch {
    throw new TiendanubeOauthError(options.signal.aborted ? "oauth_cancelled" : "oauth_network_error");
  }
  if (!response.ok) throw new TiendanubeOauthError("oauth_exchange_rejected");
  const body = await response.json() as Record<string, unknown>;
  if (
    typeof body.access_token !== "string" || !body.access_token ||
    (typeof body.user_id !== "string" && typeof body.user_id !== "number")
  ) {
    throw new TiendanubeOauthError("oauth_response_invalid");
  }
  return {
    accessToken: body.access_token,
    userId: String(body.user_id),
    scopes: typeof body.scope === "string" ? body.scope.split(",").filter(Boolean) : []
  };
}

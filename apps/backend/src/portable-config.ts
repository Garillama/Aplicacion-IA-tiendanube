import { createHash } from "node:crypto";
import { z } from "zod";

const portableConnectionSchema = z.object({
  ref: z.string().regex(/^connection-[1-9][0-9]*$/u),
  provider: z.string().regex(/^[a-z0-9-]{1,80}$/u),
  label: z.string().min(1).max(120),
  config: z.record(z.string(), z.unknown()),
  reconnectRequired: z.literal(true)
}).strict();

const portableProjectSchema = z.object({
  name: z.string().min(1).max(120),
  remoteOrigin: z.string().max(2_048).nullable(),
  pushPolicy: z.enum(["always", "manual"]),
  reselectPath: z.literal(true)
}).strict();

const portableProfileSchema = z.object({
  provider: z.enum(["mock", "openai"]),
  label: z.string().min(1).max(120),
  model: z.string().min(1).max(200),
  connectionRef: z.string().regex(/^connection-[1-9][0-9]*$/u).nullable(),
  enabled: z.literal(false),
  config: z.record(z.string(), z.unknown()),
  reconnectRequired: z.boolean()
}).strict();

export const portableBundleSchema = z.object({
  schemaVersion: z.literal(2),
  exportedAt: z.iso.datetime(),
  privacy: z.object({
    secretsIncluded: z.literal(false),
    deviceDataIncluded: z.literal(false),
    localPathsIncluded: z.literal(false),
    reconnectOnNewDevice: z.literal(true)
  }).strict(),
  connections: z.array(portableConnectionSchema).max(100),
  projects: z.array(portableProjectSchema).max(100),
  providerProfiles: z.array(portableProfileSchema).max(100)
}).strict();

export type PortableBundle = z.infer<typeof portableBundleSchema>;

export class PortableConfigError extends Error {
  constructor(readonly code: string) { super(code); }
}

function isSensitiveKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[^a-z0-9]/gu, "");
  if (["secret", "password", "authorization", "cookie", "credential", "verifier", "encrypted", "session"]
    .some((part) => normalized.includes(part))) return true;
  return normalized === "token" || /^(?:access|refresh|api|oauth)token$/u.test(normalized);
}

export function containsPortableSecret(value: unknown, depth = 0): boolean {
  if (depth > 12) return true;
  if (typeof value === "string") return /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/iu.test(value);
  if (Array.isArray(value)) return value.some((item) => containsPortableSecret(item, depth + 1));
  if (!value || typeof value !== "object") return false;
  return Object.entries(value as Record<string, unknown>).some(([key, item]) =>
    (isSensitiveKey(key) && item !== false && item !== null) || containsPortableSecret(item, depth + 1));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, item]) => [key, sortValue(item)]));
}

export function stablePortableJson(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

export function portableBundleHash(bundle: PortableBundle): string {
  const semantic = { ...bundle, exportedAt: null };
  return createHash("sha256").update(stablePortableJson(semantic)).digest("hex");
}

export function validatePortableBundle(value: unknown): PortableBundle {
  const serialized = JSON.stringify(value);
  if (Buffer.byteLength(serialized) > 2_000_000) throw new PortableConfigError("portable_bundle_too_large");
  const parsed = portableBundleSchema.parse(value);
  if (containsPortableSecret(parsed)) throw new PortableConfigError("portable_bundle_contains_secret");
  const references = new Map<string, string>();
  for (const connection of parsed.connections) {
    if (references.has(connection.ref)) throw new PortableConfigError("portable_connection_ref_duplicate");
    references.set(connection.ref, connection.provider);
  }
  for (const profile of parsed.providerProfiles) {
    if (!profile.connectionRef) {
      if (profile.provider === "mock" && profile.reconnectRequired) throw new PortableConfigError("portable_mock_reconnect_invalid");
      if (profile.provider !== "mock" && !profile.reconnectRequired) throw new PortableConfigError("portable_profile_reconnect_required");
      continue;
    }
    const provider = references.get(profile.connectionRef);
    if (!provider) throw new PortableConfigError("portable_connection_ref_missing");
    if (provider !== profile.provider) throw new PortableConfigError("portable_connection_provider_mismatch");
    if (profile.provider === "mock") throw new PortableConfigError("portable_mock_connection_forbidden");
    if (!profile.reconnectRequired) throw new PortableConfigError("portable_profile_reconnect_required");
  }
  return parsed;
}

export function portableConnectionConfig(provider: string, config: Record<string, unknown>) {
  const keys: Record<string, string[]> = {
    tiendanube: ["authMode", "storeId", "userAgent", "appId", "scopes"],
    "google-search-console": ["clientId", "property"],
    ubersuggest: ["authMode", "endpoint"],
    figma: ["authMode", "clientId", "includeVariables"],
    openai: []
  };
  const allowed = keys[provider] ?? [];
  const result = Object.fromEntries(allowed.filter((key) => key in config).map((key) => [key, config[key]]));
  if (containsPortableSecret(result)) throw new PortableConfigError("portable_connection_config_contains_secret");
  return result;
}

export function sanitizePortableRemote(raw: string | null): string | null {
  if (!raw) return null;
  if (/^[^\s@]+@[^\s:]+:[^\s]+$/u.test(raw)) return raw.slice(0, 2_048);
  try {
    const url = new URL(raw);
    if (!["https:", "http:", "ssh:", "git:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) return null;
    return url.toString().slice(0, 2_048);
  } catch {
    return null;
  }
}

import { describe, expect, it } from "vitest";
import {
  portableBundleHash, portableConnectionConfig, sanitizePortableRemote, validatePortableBundle
} from "./portable-config.js";

function bundle(exportedAt = "2026-12-02T00:00:00.000Z") {
  return {
    schemaVersion: 2 as const,
    exportedAt,
    privacy: { secretsIncluded: false as const, deviceDataIncluded: false as const, localPathsIncluded: false as const, reconnectOnNewDevice: true as const },
    connections: [{ ref: "connection-1", provider: "openai", label: "OpenAI local", config: {}, reconnectRequired: true as const }],
    projects: [{ name: "Tema", remoteOrigin: "https://github.com/example/theme.git", pushPolicy: "always" as const, reselectPath: true as const }],
    providerProfiles: [{ provider: "openai" as const, label: "Codex", model: "gpt", connectionRef: "connection-1", enabled: false as const, config: { temperature: 0 }, reconnectRequired: true }]
  };
}

describe("portable-config", () => {
  it("valida referencias y produce hash semantico estable", () => {
    const first = validatePortableBundle(bundle());
    const second = validatePortableBundle(bundle("2026-12-03T00:00:00.000Z"));
    expect(portableBundleHash(first)).toBe(portableBundleHash(second));
    expect(portableBundleHash(first)).toMatch(/^[0-9a-f]{64}$/u);
  });

  it("rechaza secretos y referencias incompatibles", () => {
    expect(() => validatePortableBundle({ ...bundle(), connections: [{ ...bundle().connections[0], config: { accessToken: "hidden" } }] }))
      .toThrow("portable_bundle_contains_secret");
    expect(() => validatePortableBundle({ ...bundle(), providerProfiles: [{ ...bundle().providerProfiles[0], connectionRef: "connection-2" }] }))
      .toThrow("portable_connection_ref_missing");
    expect(() => validatePortableBundle({ ...bundle(), providerProfiles: [{ ...bundle().providerProfiles[0], reconnectRequired: false }] }))
      .toThrow("portable_profile_reconnect_required");
  });

  it("exporta solo configuracion permitida por conector", () => {
    expect(portableConnectionConfig("figma", {
      authMode: "oauth", clientId: "public-id", includeVariables: true, expiresAt: "tomorrow", userId: "private"
    })).toEqual({ authMode: "oauth", clientId: "public-id", includeVariables: true });
  });

  it("omite remotos con credenciales, query o rutas locales", () => {
    expect(sanitizePortableRemote("https://github.com/example/theme.git")).toBe("https://github.com/example/theme.git");
    expect(sanitizePortableRemote("git@github.com:example/theme.git")).toBe("git@github.com:example/theme.git");
    expect(sanitizePortableRemote("https://token@github.com/example/theme.git")).toBeNull();
    expect(sanitizePortableRemote("/home/user/theme")).toBeNull();
  });
});

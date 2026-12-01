import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { SecretVault } from "./secret-vault.js";

describe("SecretVault", () => {
  it("cifra y descifra secretos ligados al contexto", () => {
    const vault = new SecretVault(randomBytes(32));
    const encrypted = vault.encrypt({ token: "secreto" }, "connection:1");

    expect(encrypted).not.toContain("secreto");
    expect(vault.decrypt(encrypted, "connection:1")).toEqual({ token: "secreto" });
    expect(() => vault.decrypt(encrypted, "connection:2")).toThrow();
  });
});


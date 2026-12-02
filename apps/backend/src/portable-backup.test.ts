import { describe, expect, it } from "vitest";
import {
  decryptPortableBackup, encryptPortableBundle, isPortableBackup
} from "../../../scripts/lib/portable-backup.mjs";

describe("portable encrypted backup", () => {
  it("recupera el paquete con frase correcta sin guardar la frase", async () => {
    const bundle = { schemaVersion: 2, privacy: { secretsIncluded: false }, connections: [] };
    const envelope = await encryptPortableBundle(bundle, "frase-segura-de-prueba", "2026-12-02T00:00:00.000Z");
    expect(isPortableBackup(envelope)).toBe(true);
    expect(JSON.stringify(envelope)).not.toContain("frase-segura-de-prueba");
    await expect(decryptPortableBackup(envelope, "frase-segura-de-prueba")).resolves.toEqual(bundle);
  });

  it("rechaza frase incorrecta y ciphertext alterado", async () => {
    const envelope = await encryptPortableBundle({ schemaVersion: 2 }, "frase-segura-de-prueba");
    await expect(decryptPortableBackup(envelope, "otra-frase-segura")).rejects.toThrow("backup_authentication_failed");
    const altered = { ...envelope, payload: `${envelope.payload.slice(0, -4)}AAAA` };
    await expect(decryptPortableBackup(altered, "frase-segura-de-prueba")).rejects.toThrow("backup_authentication_failed");
  });

  it("rechaza frases cortas y formatos no soportados", async () => {
    await expect(encryptPortableBundle({}, "corta")).rejects.toThrow("backup_passphrase");
    await expect(decryptPortableBackup({ format: "otro" }, "frase-segura-de-prueba")).rejects.toThrow("backup_format_unsupported");
  });
});

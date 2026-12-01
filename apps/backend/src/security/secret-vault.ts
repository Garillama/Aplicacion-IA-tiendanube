import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

type Envelope = {
  version: 1;
  iv: string;
  tag: string;
  ciphertext: string;
};

export class SecretVault {
  constructor(private readonly key: Buffer) {
    if (key.byteLength !== 32) throw new Error("SecretVault requiere una llave de 32 bytes");
  }

  encrypt(value: Record<string, string>, context: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    cipher.setAAD(Buffer.from(context, "utf8"));
    const ciphertext = Buffer.concat([
      cipher.update(JSON.stringify(value), "utf8"),
      cipher.final()
    ]);
    const envelope: Envelope = {
      version: 1,
      iv: iv.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"),
      ciphertext: ciphertext.toString("base64")
    };
    return Buffer.from(JSON.stringify(envelope), "utf8").toString("base64url");
  }

  decrypt(serialized: string, context: string): Record<string, string> {
    const envelope = JSON.parse(
      Buffer.from(serialized, "base64url").toString("utf8")
    ) as Envelope;
    if (envelope.version !== 1) throw new Error("Version de secreto no soportada");

    const decipher = createDecipheriv(
      "aes-256-gcm",
      this.key,
      Buffer.from(envelope.iv, "base64")
    );
    decipher.setAAD(Buffer.from(context, "utf8"));
    decipher.setAuthTag(Buffer.from(envelope.tag, "base64"));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(envelope.ciphertext, "base64")),
      decipher.final()
    ]);
    return JSON.parse(plaintext.toString("utf8")) as Record<string, string>;
  }
}


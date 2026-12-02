import { createCipheriv, createDecipheriv, randomBytes, scrypt as scryptCallback } from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(scryptCallback);
const aad = Buffer.from("ia-tiendanube-backup:v1", "utf8");
const kdfOptions = { cost: 16_384, blockSize: 8, parallelization: 1, maxmem: 64 * 1024 * 1024 };

function validatePassphrase(passphrase) {
  if (typeof passphrase !== "string" || passphrase.length < 12 || passphrase.length > 1_024) {
    throw new Error("backup_passphrase_must_have_12_to_1024_characters");
  }
}

function decodeBase64(value, name, expectedBytes) {
  if (typeof value !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/u.test(value)) throw new Error(`backup_${name}_invalid`);
  const decoded = Buffer.from(value, "base64");
  if (expectedBytes !== undefined && decoded.byteLength !== expectedBytes) throw new Error(`backup_${name}_invalid`);
  return decoded;
}

export async function encryptPortableBundle(bundle, passphrase, createdAt = new Date().toISOString()) {
  validatePassphrase(passphrase);
  const plaintext = Buffer.from(JSON.stringify(bundle), "utf8");
  if (plaintext.byteLength > 2_000_000) throw new Error("backup_payload_too_large");
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = await scrypt(passphrase, salt, 32, kdfOptions);
  try {
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(aad);
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    return {
      format: "ia-tiendanube-backup",
      version: 1,
      createdAt,
      kdf: { name: "scrypt", cost: kdfOptions.cost, blockSize: kdfOptions.blockSize, parallelization: kdfOptions.parallelization, salt: salt.toString("base64") },
      cipher: { name: "aes-256-gcm", iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64") },
      payload: ciphertext.toString("base64")
    };
  } finally {
    key.fill(0);
  }
}

export async function decryptPortableBackup(envelope, passphrase) {
  validatePassphrase(passphrase);
  if (!envelope || typeof envelope !== "object" || envelope.format !== "ia-tiendanube-backup" || envelope.version !== 1 ||
      envelope.kdf?.name !== "scrypt" || envelope.cipher?.name !== "aes-256-gcm" ||
      envelope.kdf.cost !== kdfOptions.cost || envelope.kdf.blockSize !== kdfOptions.blockSize ||
      envelope.kdf.parallelization !== kdfOptions.parallelization) {
    throw new Error("backup_format_unsupported");
  }
  const salt = decodeBase64(envelope.kdf.salt, "salt", 16);
  const iv = decodeBase64(envelope.cipher.iv, "iv", 12);
  const tag = decodeBase64(envelope.cipher.tag, "tag", 16);
  const ciphertext = decodeBase64(envelope.payload, "payload");
  if (ciphertext.byteLength > 2_000_000) throw new Error("backup_payload_too_large");
  const key = await scrypt(passphrase, salt, 32, kdfOptions);
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(aad);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return JSON.parse(plaintext.toString("utf8"));
  } catch {
    throw new Error("backup_authentication_failed");
  } finally {
    key.fill(0);
  }
}

export function isPortableBackup(value) {
  return Boolean(value && typeof value === "object" && value.format === "ia-tiendanube-backup");
}

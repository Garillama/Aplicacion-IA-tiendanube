import { constants } from "node:fs";
import { access, readFile, stat, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { decryptPortableBackup, encryptPortableBundle, isPortableBackup } from "./lib/portable-backup.mjs";

function parseEnv(source) {
  return Object.fromEntries(source.split(/\r?\n/u).filter((line) => line && !line.startsWith("#")).map((line) => {
    const separator = line.indexOf("=");
    return [line.slice(0, separator), line.slice(separator + 1)];
  }));
}

function option(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function hiddenQuestion(prompt) {
  return new Promise((resolvePromise, reject) => {
    let value = "";
    const stdin = process.stdin;
    const finish = (error) => {
      stdin.removeListener("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      process.stdout.write("\n");
      if (error) reject(error); else resolvePromise(value);
    };
    const onData = (chunk) => {
      for (const character of String(chunk)) {
        if (character === "\u0003") return finish(new Error("Entrada cancelada"));
        if (character === "\r" || character === "\n") return finish();
        if (character === "\u007f" || character === "\b") value = value.slice(0, -1);
        else value += character;
      }
    };
    process.stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.setEncoding("utf8");
    stdin.resume();
    stdin.on("data", onData);
  });
}

async function passphrase(confirm = false) {
  if (process.env.LOCAL_BACKUP_PASSPHRASE) return process.env.LOCAL_BACKUP_PASSPHRASE;
  if (process.env.LOCAL_BACKUP_PASSPHRASE_FILE) {
    const path = resolve(process.env.LOCAL_BACKUP_PASSPHRASE_FILE);
    const metadata = await stat(path);
    if (process.platform !== "win32" && (metadata.mode & 0o077) !== 0) {
      throw new Error("El archivo de frase debe usar permisos 0600");
    }
    return (await readFile(path, "utf8")).replace(/[\r\n]+$/u, "");
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error("Define LOCAL_BACKUP_PASSPHRASE para ejecucion no interactiva");
  const first = await hiddenQuestion("Frase de respaldo: ");
  const second = confirm ? await hiddenQuestion("Repite la frase: ") : first;
  if (first !== second) throw new Error("Las frases no coinciden");
  return first;
}

async function apiRequest(path, method = "GET", body) {
  const environment = parseEnv(await readFile(resolve(process.cwd(), ".env.local"), "utf8"));
  const response = await fetch(`http://127.0.0.1:${environment.API_PORT ?? "4310"}${path}`, {
    method,
    headers: { "x-local-session-token": environment.LOCAL_SESSION_TOKEN, ...(body ? { "content-type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(`API ${response.status}: ${payload.error ?? "error"}`);
  return payload;
}

async function writeExclusive(path, value) {
  const target = resolve(path);
  await writeFile(target, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf8", mode: 0o600, flag: "wx" });
  return target;
}

const command = process.argv[2];
if (!["export", "backup", "restore", "inspect"].includes(command)) {
  throw new Error("Uso: pnpm local:portable <export|backup|restore|inspect> --output/--input archivo");
}

if (command === "export" || command === "backup") {
  const output = option("--output");
  if (!output) throw new Error("Falta --output");
  await access(resolve(process.cwd(), ".env.local"), constants.R_OK);
  const bundle = await apiRequest("/v1/export");
  const value = command === "backup" ? await encryptPortableBundle(bundle, await passphrase(true)) : bundle;
  const target = await writeExclusive(output, value);
  console.log(JSON.stringify({ status: "created", type: command, path: target, secretsIncluded: false }));
} else {
  const input = option("--input");
  if (!input) throw new Error("Falta --input");
  const source = await readFile(resolve(input), "utf8");
  if (Buffer.byteLength(source) > 3_000_000) throw new Error("Archivo portable demasiado grande");
  const parsed = JSON.parse(source);
  const bundle = isPortableBackup(parsed) ? await decryptPortableBackup(parsed, await passphrase(false)) : parsed;
  if (command === "inspect") {
    console.log(JSON.stringify({
      schemaVersion: bundle.schemaVersion,
      encrypted: isPortableBackup(parsed),
      counts: { connections: bundle.connections?.length ?? 0, projects: bundle.projects?.length ?? 0, providerProfiles: bundle.providerProfiles?.length ?? 0 },
      secretsIncluded: bundle.privacy?.secretsIncluded
    }));
  } else {
    const imported = await apiRequest("/v1/recovery/imports", "POST", bundle);
    console.log(JSON.stringify({ status: "imported", ...imported }));
  }
}

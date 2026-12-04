import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access, readFile, stat } from "node:fs/promises";
import { delimiter, dirname, resolve } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const checks = [];
const fail = (name, message) => checks.push({ name, status: "failed", message });
const pass = (name, message) => checks.push({ name, status: "passed", message });

const nodeMajor = Number(process.versions.node.split(".")[0]);
nodeMajor >= 24 ? pass("node", `Node ${nodeMajor}+`) : fail("node", "Se requiere Node 24+");

for (const [name, command, args] of [["pnpm", "pnpm", ["--version"]], ["docker", "docker", ["--version"]], ["compose", "docker", ["compose", "version"]]]) {
  try {
    const result = await execFileAsync(command, args, { encoding: "utf8", timeout: 10_000 });
    const version = result.stdout.trim().split("\n")[0].slice(0, 120);
    if (name === "pnpm" && Number(version.split(".")[0]) < 9) fail(name, "Se requiere pnpm 9+");
    else pass(name, version);
  } catch {
    fail(name, `${name} no disponible`);
  }
}

const envPath = resolve(process.cwd(), ".env.local");
try {
  await access(envPath, constants.R_OK);
  const metadata = await stat(envPath);
  const privateMode = process.platform === "win32" || (metadata.mode & 0o077) === 0;
  privateMode ? pass("env-permissions", "Archivo local privado") : fail("env-permissions", "Ejecuta chmod 600 .env.local");
  const source = await readFile(envPath, "utf8");
  const environment = Object.fromEntries(source.split(/\r?\n/u).filter((line) => line && !line.startsWith("#") && line.includes("=")).map((line) => { const index = line.indexOf("="); return [line.slice(0, index), line.slice(index + 1)]; }));
  const names = new Set(Object.keys(environment));
  const required = ["POSTGRES_PASSWORD", "LOCAL_SESSION_TOKEN", "LOCAL_ENCRYPTION_KEY", "PROJECTS_ROOT_HOST", "TIENDANUBE_CLI_BIN"];
  const missing = required.filter((name) => !names.has(name));
  missing.length ? fail("env-variables", `Faltan: ${missing.join(", ")}`) : pass("env-variables", "Variables requeridas presentes");
  if (environment.TIENDANUBE_CLI_BIN) {
    try {
      const cliPath = environment.TIENDANUBE_CLI_BIN;
      const cliEnv = cliPath.includes("/") ? { ...process.env, PATH: `${dirname(cliPath)}${delimiter}${process.env.PATH ?? ""}` } : process.env;
      const result = await execFileAsync(cliPath, ["--version"], { encoding: "utf8", timeout: 10_000, env: cliEnv });
      const version = result.stdout.trim();
      Number(version.split(".")[0]) >= 3 ? pass("tiendanube-cli", `CLI ${version}`) : fail("tiendanube-cli", `CLI ${version}; se requiere 3+ para varias tiendas`);
    } catch {
      fail("tiendanube-cli", "No se pudo ejecutar TIENDANUBE_CLI_BIN");
    }
  }
} catch {
  fail("env", "Falta .env.local; ejecuta pnpm local:init");
}

const compose = await readFile(resolve(process.cwd(), "docker-compose.yml"), "utf8");
/127\.0\.0\.1:\$\{API_PORT/u.test(compose) ? pass("loopback", "API limitada a 127.0.0.1") : fail("loopback", "No se comprobo enlace loopback");

try {
  await execFileAsync("git", ["check-ignore", "--quiet", ".env.local"], { cwd: process.cwd(), timeout: 5_000 });
  pass("git-ignore", ".env.local ignorado por Git");
} catch {
  fail("git-ignore", ".env.local no esta ignorado");
}

const failed = checks.filter((check) => check.status === "failed");
console.log(JSON.stringify({ status: failed.length ? "failed" : "ok", checks }, null, 2));
if (failed.length) process.exitCode = 1;

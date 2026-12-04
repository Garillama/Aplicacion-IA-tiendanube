import { randomBytes } from "node:crypto";
import { access, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import { dirname, resolve } from "node:path";

const target = resolve(process.cwd(), ".env.local");
const projectsRoot = dirname(process.cwd());

try {
  await access(target, constants.F_OK);
  console.error(".env.local ya existe; no se sobrescribio.");
  process.exitCode = 1;
} catch {
  const postgresPassword = randomBytes(24).toString("base64url");
  const sessionToken = randomBytes(32).toString("base64url");
  const encryptionKey = randomBytes(32).toString("base64");
  const contents = [
    "APP_ENV=development",
    "API_HOST=0.0.0.0",
    "API_PORT=4310",
    `POSTGRES_PASSWORD=${postgresPassword}`,
    `DATABASE_URL=postgresql://local_app:${postgresPassword}@db:5432/local_app`,
    "REDIS_URL=redis://redis:6379",
    "ARTIFACTS_DIR=/data/artifacts",
    `PROJECTS_ROOT_HOST=${projectsRoot}`,
    "TIENDANUBE_CLI_BIN=tiendanube",
    "PROJECTS_ROOT=/workspace",
    "WORKSPACES_ROOT=/data/workspaces",
    "TASK_TIMEOUT_MS=600000",
    `LOCAL_SESSION_TOKEN=${sessionToken}`,
    `LOCAL_ENCRYPTION_KEY=${encryptionKey}`,
    ""
  ].join("\n");

  await writeFile(target, contents, { encoding: "utf8", mode: 0o600, flag: "wx" });
  console.log(".env.local creado con permisos 0600.");
  console.log("Este archivo es local, esta ignorado por Git y no debe compartirse.");
}


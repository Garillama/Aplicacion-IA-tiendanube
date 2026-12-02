import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

function parseEnv(source) {
  return Object.fromEntries(
    source
      .split(/\r?\n/u)
      .filter((line) => line && !line.startsWith("#"))
      .map((line) => {
        const separator = line.indexOf("=");
        return [line.slice(0, separator), line.slice(separator + 1)];
      })
  );
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const environment = parseEnv(await readFile(resolve(process.cwd(), ".env.local"), "utf8"));
const baseUrl = `http://127.0.0.1:${environment.API_PORT ?? "4310"}`;
const authHeaders = {
  "x-local-session-token": environment.LOCAL_SESSION_TOKEN
};
const jsonHeaders = { ...authHeaders, "content-type": "application/json" };
const marker = randomUUID();
const temporarySecret = `smoke-secret-${marker}`;
let connectionId;

async function json(response) {
  const payload = await response.json();
  return { response, payload };
}

try {
  const health = await json(await fetch(`${baseUrl}/health`));
  assert(health.response.ok && health.payload.status === "ok", "Fallo /health");

  const unauthorized = await fetch(`${baseUrl}/v1/system/privacy`);
  assert(unauthorized.status === 401, "Las rutas /v1 deben rechazar solicitudes sin token");

  const privacy = await json(await fetch(`${baseUrl}/v1/system/privacy`, { headers: authHeaders }));
  assert(privacy.response.ok && privacy.payload.mode === "local-only", "Politica local invalida");

  const previousConnections = await json(await fetch(`${baseUrl}/v1/connections`, { headers: authHeaders }));
  for (const connection of previousConnections.payload.connections) {
    if (connection.label.startsWith("smoke-")) {
      await fetch(`${baseUrl}/v1/connections/${connection.id}`, { method: "DELETE", headers: authHeaders });
    }
  }

  const created = await json(await fetch(`${baseUrl}/v1/connections`, {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({
      provider: "tiendanube",
      label: `smoke-${marker}`,
      config: { storeId: "smoke-store" },
      secrets: { accessToken: temporarySecret }
    })
  }));
  assert(created.response.status === 201, "No se pudo crear la conexion temporal");
  connectionId = created.payload.id;
  assert(!JSON.stringify(created.payload).includes(temporarySecret), "El alta filtro el secreto");

  const listed = await json(await fetch(`${baseUrl}/v1/connections`, { headers: authHeaders }));
  const listedConnection = listed.payload.connections.find((item) => item.id === connectionId);
  assert(listedConnection?.has_secrets === true, "La conexion no confirma secreto cifrado");
  assert(!JSON.stringify(listed.payload).includes(temporarySecret), "El listado filtro el secreto");

  const exported = await json(await fetch(`${baseUrl}/v1/export`, { headers: authHeaders }));
  const exportedConnection = exported.payload.connections.find((item) => item.label === `smoke-${marker}`);
  assert(exported.payload.privacy.secretsIncluded === false, "La exportacion declara secretos");
  assert(exportedConnection?.reconnect_required === true, "La exportacion no exige reconexion");
  assert(!JSON.stringify(exported.payload).includes(temporarySecret), "La exportacion filtro el secreto");

  const queued = await json(await fetch(`${baseUrl}/v1/tasks`, {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({ agentId: "orchestrator", input: { smoke: true } })
  }));
  assert(queued.response.status === 202, "No se pudo encolar la tarea");

  let task;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 250));
    const current = await json(await fetch(`${baseUrl}/v1/tasks/${queued.payload.id}`, { headers: authHeaders }));
    task = current.payload;
    if (["completed", "failed", "cancelled"].includes(task.status)) break;
  }
  assert(task?.status === "completed", `La tarea termino con estado ${task?.status ?? "desconocido"}`);
  assert(task.events.some((event) => event.event_type === "completed"), "Falta evento completed");

  console.log(JSON.stringify({
    status: "ok",
    checks: ["health", "local-auth", "encrypted-connection", "secret-free-export", "queued-task"]
  }));
} finally {
  if (connectionId) {
    await fetch(`${baseUrl}/v1/connections/${connectionId}`, { method: "DELETE", headers: authHeaders });
  }
}


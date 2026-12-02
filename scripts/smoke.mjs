import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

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
let projectId;
let workspaceId;

async function gitSnapshot() {
  const [head, status] = await Promise.all([
    execFileAsync("git", ["-C", process.cwd(), "rev-parse", "HEAD"], { encoding: "utf8" }),
    execFileAsync("git", ["-C", process.cwd(), "status", "--porcelain=v2", "-z"], { encoding: "utf8" })
  ]);
  return { head: head.stdout, status: status.stdout };
}

async function writePrivateWorkspaceFile(workspaceId, contents) {
  const target = `/data/workspaces/${workspaceId}/worktree/README.md`;
  await execFileAsync(
    "docker",
    [
      "compose", "--env-file", ".env.local", "exec", "-T", "api",
      "node", "-e", "require('node:fs').writeFileSync(process.argv[1], process.argv[2])",
      target,
      contents
    ],
    { cwd: process.cwd(), encoding: "utf8" }
  );
}

async function json(response) {
  const payload = await response.json();
  return { response, payload };
}

try {
  const beforeGit = await gitSnapshot();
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

  const previousProjects = await json(await fetch(`${baseUrl}/v1/projects`, { headers: authHeaders }));
  for (const project of previousProjects.payload.projects) {
    if (project.name.startsWith("smoke-")) {
      await fetch(`${baseUrl}/v1/projects/${project.id}`, { method: "DELETE", headers: authHeaders });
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

  const createdProject = await json(await fetch(`${baseUrl}/v1/projects`, {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({ name: `smoke-${marker}`, path: process.cwd(), pushPolicy: "always" })
  }));
  assert(createdProject.response.status === 201, "No se pudo registrar el proyecto local");
  projectId = createdProject.payload.project.id;
  assert(createdProject.payload.inspection.head === beforeGit.head.trim(), "La inspeccion devolvio otro HEAD");

  const inspectedProject = await json(await fetch(`${baseUrl}/v1/projects/${projectId}/inspect`, {
    headers: authHeaders
  }));
  assert(inspectedProject.response.ok, "No se pudo reinspeccionar el proyecto");

  const createdWorkspace = await json(await fetch(`${baseUrl}/v1/workspaces`, {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({ projectId, allowedPaths: ["README.md"] })
  }));
  assert(createdWorkspace.response.status === 201, "No se pudo crear el workspace privado");
  workspaceId = createdWorkspace.payload.workspace.id;
  assert(createdWorkspace.payload.workspace.status === "active", "El workspace no quedo activo");
  assert(createdWorkspace.payload.workspace.baseSha === beforeGit.head.trim(), "Workspace con base incorrecta");

  await writePrivateWorkspaceFile(workspaceId, `# Smoke ${marker}\n\nPrimera version.\n`);
  const firstReview = await json(await fetch(`${baseUrl}/v1/workspaces/${workspaceId}/submit`, {
    method: "POST",
    headers: authHeaders
  }));
  assert(firstReview.payload.workspace.status === "review", "El workspace no entro a revision");
  assert(firstReview.payload.review.files.includes("README.md"), "La revision no incluyo README.md");

  const firstApproval = await json(await fetch(`${baseUrl}/v1/workspaces/${workspaceId}/approve`, {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({ reviewHash: firstReview.payload.review.hash })
  }));
  assert(firstApproval.payload.workspace.status === "approved", "No se aprobo el workspace");

  await writePrivateWorkspaceFile(workspaceId, `# Smoke ${marker}\n\nSegunda version.\n`);
  const invalidCommit = await fetch(`${baseUrl}/v1/workspaces/${workspaceId}/commit`, {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({ message: "smoke: invalidated approval" })
  });
  assert(invalidCommit.status === 409, "Un cambio posterior no invalido la aprobacion");

  const secondReview = await json(await fetch(`${baseUrl}/v1/workspaces/${workspaceId}/submit`, {
    method: "POST",
    headers: authHeaders
  }));
  const secondApproval = await json(await fetch(`${baseUrl}/v1/workspaces/${workspaceId}/approve`, {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({ reviewHash: secondReview.payload.review.hash })
  }));
  assert(secondApproval.payload.workspace.status === "approved", "No se reaprobó el nuevo diff");

  const committedWorkspace = await json(await fetch(`${baseUrl}/v1/workspaces/${workspaceId}/commit`, {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({ message: "smoke: isolated workspace" })
  }));
  assert(committedWorkspace.payload.workspace.status === "committed", "No se creo el commit privado");
  assert(committedWorkspace.payload.workspace.commitSha, "Falta SHA del commit privado");

  const cleanedWorkspace = await json(await fetch(`${baseUrl}/v1/workspaces/${workspaceId}/cleanup`, {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({ confirmDiscard: true })
  }));
  assert(cleanedWorkspace.payload.workspace.status === "cleaned", "No se limpio el workspace privado");
  const deletedWorkspace = await fetch(`${baseUrl}/v1/workspaces/${workspaceId}`, {
    method: "DELETE",
    headers: authHeaders
  });
  assert(deletedWorkspace.status === 204, "No se elimino el registro temporal del workspace");
  workspaceId = undefined;

  const exportWithProject = await json(await fetch(`${baseUrl}/v1/export`, { headers: authHeaders }));
  const serializedExport = JSON.stringify(exportWithProject.payload);
  assert(!serializedExport.includes(process.cwd()), "La exportacion filtro la ruta del proyecto");
  assert(!serializedExport.includes(environment.PROJECTS_ROOT_HOST), "La exportacion filtro la raiz anfitriona");
  assert(
    exportWithProject.payload.projects.some((project) => project.name === `smoke-${marker}` && project.reselectPath),
    "El proyecto exportado no exige volver a seleccionar ruta"
  );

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

  const afterGit = await gitSnapshot();
  assert(afterGit.head === beforeGit.head, "La inspeccion modifico HEAD");
  assert(afterGit.status === beforeGit.status, "La inspeccion modifico el indice o worktree");

  console.log(JSON.stringify({
    status: "ok",
    checks: [
      "health",
      "local-auth",
      "encrypted-connection",
      "secret-free-export",
      "read-only-git-project",
      "isolated-git-workspace",
      "approval-hash-invalidation",
      "private-workspace-commit",
      "queued-task"
    ]
  }));
} finally {
  if (connectionId) {
    await fetch(`${baseUrl}/v1/connections/${connectionId}`, { method: "DELETE", headers: authHeaders });
  }
  if (workspaceId) {
    await fetch(`${baseUrl}/v1/workspaces/${workspaceId}/cleanup`, {
      method: "POST",
      headers: jsonHeaders,
      body: JSON.stringify({ confirmDiscard: true })
    });
    await fetch(`${baseUrl}/v1/workspaces/${workspaceId}`, { method: "DELETE", headers: authHeaders });
  }
  if (projectId) {
    await fetch(`${baseUrl}/v1/projects/${projectId}`, { method: "DELETE", headers: authHeaders });
  }
}

